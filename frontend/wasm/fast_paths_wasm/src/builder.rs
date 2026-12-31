use fast_paths::InputGraph;
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet},
    error::Error,
};

fn tag<'a>(way: &'a Value, key: &str) -> &'a str {
    way["tags"][key].as_str().unwrap_or("")
}

fn allowed(way: &Value, profile: &str) -> bool {
    let key = match profile {
        "driving" => "motor_vehicle",
        "cycling" | "mtb" => "bicycle",
        _ => "foot",
    };
    let explicit = tag(way, key);
    if matches!(explicit, "no" | "private") {
        return false;
    }
    if matches!(tag(way, "access"), "no" | "private")
        && !matches!(explicit, "yes" | "designated" | "permissive")
    {
        return false;
    }
    let highway = tag(way, "highway");
    if matches!(
        highway,
        "construction" | "proposed" | "abandoned" | "raceway"
    ) {
        return false;
    }
    if matches!(explicit, "yes" | "designated" | "permissive") {
        return true;
    }
    match profile {
        "driving" => !matches!(
            highway,
            "path" | "footway" | "pedestrian" | "steps" | "cycleway" | "bridleway" | "corridor"
        ),
        "cycling" | "mtb" => !matches!(
            highway,
            "motorway" | "motorway_link" | "trunk" | "trunk_link" | "steps" | "corridor"
        ),
        _ => !matches!(
            highway,
            "motorway" | "motorway_link" | "trunk" | "trunk_link"
        ),
    }
}

fn distance(a: [f64; 2], b: [f64; 2]) -> usize {
    let lat = (b[0] - a[0]).to_radians();
    let lon = (b[1] - a[1]).to_radians();
    let h = (lat / 2.).sin().powi(2)
        + a[0].to_radians().cos() * b[0].to_radians().cos() * (lon / 2.).sin().powi(2);
    (12_742_000. * h.clamp(0., 1.).sqrt().asin())
        .round()
        .max(1.) as usize
}

type PackedGraph = (Vec<u8>, Vec<u8>);

#[derive(Default)]
pub struct Network {
    nodes: BTreeMap<u64, [f64; 2]>,
    edges: Vec<(u64, u64)>,
    seen_ways: BTreeSet<u64>,
}

impl Network {
    // Drop each extract after ingestion. The same OSM node can appear in
    // different windows. Intersecting lines without a common ID stay separate.
    pub fn add(&mut self, ways: &[Value], profile: &str) -> Result<(), Box<dyn Error>> {
        let nodes = &mut self.nodes;
        for way in ways.iter().filter(|way| allowed(way, profile)) {
            if let Some(id) = way["id"].as_u64()
                && !self.seen_ways.insert(id)
            {
                continue;
            }
            let ids = way["nodes"].as_array().ok_or("Missing OSM node IDs")?;
            let coordinates = way["geometry"].as_array().ok_or("Missing OSM geometry")?;
            if ids.len() < 2 || ids.len() != coordinates.len() {
                return Err("OSM geometry count mismatch".into());
            }
            for (id, point) in ids.iter().zip(coordinates) {
                let position = [
                    point["lat"].as_f64().ok_or("Invalid latitude")?,
                    point["lon"].as_f64().ok_or("Invalid longitude")?,
                ];
                if !position[0].is_finite()
                    || !position[1].is_finite()
                    || position[0].abs() > 90.
                    || position[1].abs() > 180.
                {
                    return Err("Invalid OSM coordinates".into());
                }
                nodes.insert(id.as_u64().ok_or("Invalid OSM node identity")?, position);
                if cfg!(target_arch = "wasm32") && nodes.len() > 600_000 {
                    return Err("Area too dense".into());
                }
            }
            let oneway = if matches!(profile, "hiking" | "walking" | "running")
                || (profile != "driving" && tag(way, "oneway:bicycle") == "no")
            {
                "no"
            } else {
                tag(way, "oneway")
            };
            for pair in ids.array_windows::<2>() {
                let a = pair[0].as_u64().ok_or("Invalid node")?;
                let b = pair[1].as_u64().ok_or("Invalid node")?;
                let forward = oneway != "-1";
                let backward = !matches!(oneway, "yes" | "1" | "true")
                    && !(oneway.is_empty()
                        && tag(way, "junction") == "roundabout"
                        && profile == "driving");
                if forward {
                    self.edges.push((a, b));
                }
                if backward {
                    self.edges.push((b, a));
                }
                if cfg!(target_arch = "wasm32") && self.edges.len() > 2_000_000 {
                    return Err("Area too dense".into());
                }
            }
        }

        Ok(())
    }

    pub fn pack(self) -> Result<PackedGraph, Box<dyn Error>> {
        let Self {
            nodes,
            edges,
            seen_ways,
        } = self;
        drop(seen_ways);
        let indices: BTreeMap<u64, usize> = nodes
            .keys()
            .enumerate()
            .map(|(index, id)| (*id, index))
            .collect();
        let mut graph = InputGraph::new();
        for (a, b) in edges {
            graph.add_edge(indices[&a], indices[&b], distance(nodes[&a], nodes[&b]));
        }
        drop(indices);
        // Fast Paths sorts and deduplicates edges shared by overlapping extracts.
        graph.freeze();
        if graph.get_num_nodes() == 0 {
            return Err("No routing network".into());
        }
        if graph.get_num_nodes() != nodes.len() {
            return Err("Node index mismatch; extract includes isolated nodes".into());
        }
        let prepared = fast_paths::prepare(&graph);
        // On wasm32 FastGraph already has 32-bit indices. FastGraph32::new
        // recursively converts usize::MAX to u32::MAX, identical on that target.
        #[cfg(target_pointer_width = "64")]
        let prepared = fast_paths::FastGraph32::new(&prepared);
        let packed = bincode::serde::encode_to_vec(prepared, bincode::config::standard())?;
        let coordinates: Vec<u8> = nodes
            .values()
            .flat_map(|position| position.iter().flat_map(|value| value.to_le_bytes()))
            .collect();
        Ok((packed, coordinates))
    }
}

#[cfg(test)]
mod duplicate_tests {
    use super::*;
    #[test]
    fn overlapping_extracts_only_ingest_a_way_once() {
        let mut network = Network::default();
        let data = serde_json::json!([{"id":18,"tags":{"highway":"residential"},"nodes":[1,2],"geometry":[{"lat":50.0,"lon":30.0},{"lat":50.01,"lon":30.01}]}]);
        for _ in 0..3 {
            network.add(data.as_array().unwrap(), "walking").unwrap();
        }
        assert_eq!(network.edges.len(), 2);
    }
}
