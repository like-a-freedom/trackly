use fast_paths::{FastGraph32, create_calculator};
use wasm_bindgen::prelude::*;

fn decode_fast_graph(graph_bytes: &[u8]) -> Result<FastGraph32, JsValue> {
    bincode::serde::decode_from_slice(graph_bytes, bincode::config::standard())
        .map(|(graph, _)| graph)
        .map_err(|e| JsValue::from_str(&format!("failed to deserialize graph: {e}")))
}

#[wasm_bindgen]
pub struct FastPathsRouter {
    fast_graph: fast_paths::FastGraph,
    calculator: fast_paths::PathCalculator,
}

#[wasm_bindgen]
impl FastPathsRouter {
    #[wasm_bindgen(constructor)]
    pub fn new(graph_bytes: &[u8]) -> Result<FastPathsRouter, JsValue> {
        let fg32 = decode_fast_graph(graph_bytes)?;
        let fast_graph = fg32.convert_to_usize();
        let calculator = create_calculator(&fast_graph);
        Ok(FastPathsRouter {
            fast_graph,
            calculator,
        })
    }

    pub fn calc_path(&mut self, source: u32, target: u32) -> Vec<u32> {
        let source = source as usize;
        let target = target as usize;
        match self.calculator.calc_path(&self.fast_graph, source, target) {
            Some(path) => path.get_nodes().iter().map(|n| *n as u32).collect(),
            None => Vec::new(),
        }
    }

    pub fn calc_path_weight(&mut self, source: u32, target: u32) -> i64 {
        let source = source as usize;
        let target = target as usize;
        match self.calculator.calc_path(&self.fast_graph, source, target) {
            Some(path) => path.get_weight() as i64,
            None => -1,
        }
    }
}

#[wasm_bindgen]
pub fn validate_graph_bytes(graph_bytes: &[u8]) -> Result<bool, JsValue> {
    let fg32 = decode_fast_graph(graph_bytes)?;
    let _fast_graph = fg32.convert_to_usize();
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn builds_a_directed_road_and_respects_access() {
        let data = serde_json::json!([{"tags":{"highway":"residential","oneway":"yes","foot":"no"},"nodes":[1,2],"geometry":[{"lat":50.0,"lon":30.0},{"lat":50.01,"lon":30.01}]}]);
        let ways = data.as_array().unwrap();
        let mut walking = builder::Network::default();
        walking.add(ways, "walking").unwrap();
        assert!(walking.pack().is_err());
        let mut driving = builder::Network::default();
        driving.add(ways, "driving").unwrap();
        let (bytes, coords) = driving.pack().unwrap();
        assert_eq!(coords.len(), 32);
        let mut router = FastPathsRouter::new(&bytes).unwrap();
        assert_eq!(router.calc_path(0, 1), vec![0, 1]);
        assert!(router.calc_path(1, 0).is_empty());
    }
}

mod builder;

/// Build the same routing pack as the offline generator in a browser worker.
#[wasm_bindgen]
pub struct RoadPack {
    #[wasm_bindgen(getter_with_clone)]
    pub graph: Vec<u8>,
    #[wasm_bindgen(getter_with_clone)]
    pub nodes: Vec<u8>,
}

/// Incrementally merge extracts before preparing a single Fast Paths graph.
#[wasm_bindgen]
pub struct RoadNetwork {
    network: builder::Network,
    profile: String,
}

#[wasm_bindgen]
impl RoadNetwork {
    #[wasm_bindgen(constructor)]
    pub fn new(profile: String) -> Self {
        Self {
            network: builder::Network::default(),
            profile,
        }
    }

    pub fn add(&mut self, extract: &str) -> Result<(), JsValue> {
        let source: serde_json::Value =
            serde_json::from_str(extract).map_err(|_| JsValue::from_str("Invalid extract"))?;
        let ways = source["elements"]
            .as_array()
            .filter(|_| source.get("remark").is_none())
            .ok_or_else(|| JsValue::from_str("Incomplete extract"))?;
        self.network
            .add(ways, &self.profile)
            .map_err(|e| JsValue::from_str(&e.to_string()))
    }

    pub fn pack(self) -> Result<RoadPack, JsValue> {
        let (graph, nodes) = self
            .network
            .pack()
            .map_err(|e| JsValue::from_str(&e.to_string()))?;
        Ok(RoadPack { graph, nodes })
    }
}

#[cfg(test)]
mod merge_tests {
    use super::*;
    #[test]
    fn connects_shared_osm_ids_but_not_coincident_bridges() {
        let mut roads = builder::Network::default();
        for (a, b) in [(1, 2), (2, 3), (2, 3), (4, 5)] {
            let way = serde_json::json!({"tags":{"highway":"residential","oneway":"yes"},"nodes":[a,b],"geometry":[{"lat":50.0,"lon":30.0},{"lat":50.0,"lon":30.01}]});
            roads.add(&[way], "driving").unwrap();
        }
        let (bytes, nodes) = roads.pack().unwrap();
        assert_eq!(nodes.len(), 80);
        let mut router = FastPathsRouter::new(&bytes).unwrap();
        assert_eq!(router.calc_path(0, 2), vec![0, 1, 2]);
        assert!(router.calc_path(2, 0).is_empty());
        assert!(router.calc_path(0, 4).is_empty());
    }
}
