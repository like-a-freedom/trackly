//! KML export service.
//!
//! Generates KML (Keyhole Markup Language) from track data for use with
//! Google Earth and other geospatial applications.

use super::gpx_export::aligned_numeric_sample;
use crate::models::TrackDetail;
use crate::track_utils::extract_segments_from_geojson;

/// Generate KML content from track data.
pub fn generate_kml(track: &TrackDetail) -> String {
    let segments = extract_segments_from_geojson(&track.geom_geojson).unwrap_or_default();
    let point_count = segments.iter().map(Vec::len).sum();
    let track_name = xml_escape(&track.name);
    let track_description = track
        .description
        .as_ref()
        .map(|d| xml_escape(d))
        .unwrap_or_default();

    let mut geometry = String::new();
    if segments.len() > 1 {
        geometry.push_str("<MultiGeometry>\n");
    }
    let mut point_index = 0;
    for segment in &segments {
        let mut coordinates = Vec::with_capacity(segment.len());
        let mut all_elevations = true;
        for &(lat, lon) in segment {
            let elevation = aligned_numeric_sample(
                track.elevation_profile.as_ref(),
                point_index,
                point_count,
                &["ele", "elevation"],
            );
            coordinates.push(match elevation {
                Some(height) => format!("{lon},{lat},{height}"),
                None => {
                    all_elevations = false;
                    format!("{lon},{lat}")
                }
            });
            point_index += 1;
        }
        // KML defaults to ground clamping. Only use absolute heights for a complete segment.
        let altitude_mode = if all_elevations {
            "<altitudeMode>absolute</altitudeMode>"
        } else {
            ""
        };
        geometry.push_str(&format!(
            "<LineString>{altitude_mode}<coordinates>{}</coordinates></LineString>\n",
            coordinates.join(" ")
        ));
    }
    if segments.len() > 1 {
        geometry.push_str("</MultiGeometry>");
    }

    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>{track_name}</name>
    <description>{track_description}</description>
    <Placemark>
      <name>{track_name}</name>
      <description>{track_description}</description>
      {geometry}
    </Placemark>
  </Document>
</kml>"#
    )
}

fn xml_escape(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_test_track(name: &str, coords: serde_json::Value) -> TrackDetail {
        TrackDetail {
            id: uuid::Uuid::new_v4(),
            name: name.to_string(),
            description: Some("A test track".to_string()),
            categories: vec!["hiking".to_string()],
            distance_markers_enabled: None,
            geom_geojson: coords,
            segment_meta: None,
            waypoints: None,
            segment_gaps: None,
            pause_gaps: None,
            length_km: 1.0,
            elevation_profile: None,
            hr_data: None,
            temp_data: None,
            time_data: None,
            elevation_gain: None,
            elevation_loss: None,
            elevation_min: None,
            elevation_max: None,
            elevation_enriched: None,
            elevation_enriched_at: None,
            elevation_dataset: None,
            slope_min: None,
            slope_max: None,
            slope_avg: None,
            slope_histogram: None,
            slope_segments: None,
            avg_speed: None,
            avg_hr: None,
            hr_min: None,
            hr_max: None,
            moving_time: None,
            pause_time: None,
            moving_avg_speed: None,
            moving_avg_pace: None,
            duration_seconds: None,
            recorded_at: None,
            created_at: None,
            updated_at: None,
            session_id: None,
            user_id: None,
            is_public: false,
            is_owner: false,
            speed_data: None,
            pace_data: None,
        }
    }

    #[test]
    fn test_generate_kml_contains_name_and_geometry() {
        let track = make_test_track(
            "Test Track",
            serde_json::json!({
                "type": "MultiLineString",
                "coordinates": [[[37.61, 55.75], [37.62, 55.76], [37.63, 55.77]]]
            }),
        );

        let kml = generate_kml(&track);
        assert!(kml.contains("Test Track"));
        assert!(kml.contains("kml"));
        assert!(kml.contains("LineString"));
        assert!(kml.contains("37.61,55.75"));
    }

    #[test]
    fn test_generate_kml_escapes_xml() {
        let track = make_test_track(
            "Track <script> & \"test\"",
            serde_json::json!({
                "type": "MultiLineString",
                "coordinates": [[[37.61, 55.75]]]
            }),
        );

        let kml = generate_kml(&track);
        assert!(!kml.contains("<script>"));
        assert!(kml.contains("&lt;script&gt;"));
        assert!(kml.contains("&amp;"));
        assert!(kml.contains("&quot;"));
    }
    #[test]
    fn export_preserves_segments_and_only_known_elevations() {
        let mut track = make_test_track(
            "Two segments",
            serde_json::json!({"type":"MultiLineString","coordinates":[
                [[37.0,55.0],[37.01,55.01]],[[38.0,56.0],[38.01,56.01]]
            ]}),
        );
        track.elevation_profile = Some(serde_json::json!([100.0,null,{"ele":250.0},[2.0,300.0]]));
        let kml = generate_kml(&track);
        assert_eq!(kml.matches("<LineString>").count(), 2);
        assert!(kml.contains("<MultiGeometry>"));
        let coords: Vec<_> = kml
            .split("<coordinates>")
            .skip(1)
            .map(|p| p.split("</coordinates>").next().unwrap())
            .collect();
        assert_eq!(
            coords,
            vec!["37,55,100 37.01,55.01", "38,56,250 38.01,56.01,300"]
        );
    }

    #[test]
    fn export_omits_unaligned_elevation_and_uses_ground_geometry() {
        let mut track = make_test_track(
            "Sparse",
            serde_json::json!({"type":"LineString","coordinates":[[37.0,55.0],[37.01,55.01]]}),
        );
        track.elevation_profile = Some(serde_json::json!([999.0]));
        let kml = generate_kml(&track);
        assert!(kml.contains("<coordinates>37,55 37.01,55.01</coordinates>"));
        assert!(!kml.contains("999"));
    }
    #[test]
    fn export_uses_absolute_altitude_only_for_complete_segments() {
        let mut track = make_test_track(
            "Height",
            serde_json::json!({"type":"LineString","coordinates":[[37.0,55.0],[37.01,55.01]]}),
        );
        track.elevation_profile = Some(serde_json::json!([0.0, -10.0]));
        let kml = generate_kml(&track);
        assert!(kml.contains("<altitudeMode>absolute</altitudeMode>"));
        assert!(kml.contains("<coordinates>37,55,0 37.01,55.01,-10</coordinates>"));
        let parsed: kml::Kml<f64> = kml.parse().unwrap();
        assert!(matches!(parsed, kml::Kml::KmlDocument(_)));
    }
}
