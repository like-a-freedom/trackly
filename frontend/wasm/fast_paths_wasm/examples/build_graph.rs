//! Build browser-compatible routing packs from an Overpass highway extract.
#[path = "../src/builder.rs"]
mod builder;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{error::Error, fs, path::Path};

fn main() -> Result<(), Box<dyn Error>> {
    let args: Vec<String> = std::env::args().collect();
    if args.len() != 3 {
        return Err("Usage: build_graph <overpass.json> <output-directory>".into());
    }
    let source: Value = serde_json::from_slice(&fs::read(&args[1])?)?;
    if source.get("remark").is_some() {
        return Err("Overpass returned an incomplete extract".into());
    }
    let ways = source["elements"]
        .as_array()
        .ok_or("Missing OSM elements")?;
    let output = Path::new(&args[2]);
    fs::create_dir_all(output)?;
    let mut profiles = serde_json::Map::new();
    for profile in ["hiking", "walking", "running", "cycling", "mtb", "driving"] {
        let mut network = builder::Network::default();
        network.add(ways, profile)?;
        let (packed, coordinates) = network.pack()?;
        let mut digest = Sha256::new();
        digest.update(&packed);
        digest.update(&coordinates);
        let version = format!(
            "sha256-{}",
            digest
                .finalize()
                .iter()
                .map(|byte| format!("{byte:02x}"))
                .collect::<String>()
        );
        let name = format!("default_{profile}_{version}");
        fs::write(output.join(format!("{name}.bin")), &packed)?;
        fs::write(output.join(format!("{name}_nodes.bin")), &coordinates)?;
        println!(
            "{profile}: {} nodes, {} packed bytes",
            coordinates.len() / 16,
            packed.len()
        );
        profiles.insert(profile.into(), json!({"graph":format!("{name}.bin"),"nodes":format!("{name}_nodes.bin"),"nodes_format":"f64","version":version,"surfaces":null,"surfaces_format":"u8"}));
    }
    let manifest = json!({"graphs":{"default":profiles},"coverage":{"name":"Dmitrov–Pravdinsky, Moscow region","bounds":[55.95,37.30,56.48,38.03]},"source":{"provider":"OpenStreetMap contributors","license":"ODbL-1.0","attribution_url":"https://www.openstreetmap.org/copyright","timestamp":source["osm3s"]["timestamp_osm_base"]},"routing_model":"Shortest distance with profile access and way direction; turn restrictions are not modelled."});
    fs::write(
        output.join("manifest.json"),
        serde_json::to_vec_pretty(&manifest)?,
    )?;
    Ok(())
}
