use crate::models::TrackDetail;
use crate::track_utils::extract_segments_from_geojson;
use chrono::Utc;

/// Generate GPX XML from track data
pub fn generate_gpx(track: &TrackDetail) -> String {
    let created_at = track
        .created_at
        .unwrap_or(Utc::now())
        .format("%Y-%m-%dT%H:%M:%SZ");

    let segments = extract_segments_from_geojson(&track.geom_geojson).unwrap_or_default();
    let point_count = segments.iter().map(Vec::len).sum();
    let mut point_index = 0;
    let mut track_segments = String::new();
    for segment in segments {
        track_segments.push_str("    <trkseg>\n");
        for (lat, lon) in segment {
            let elevation = get_elevation_xml(track, point_index, point_count);
            let sensors = get_sensor_xml(track, point_index, point_count);
            let time = get_time_xml(track, point_index, point_count);
            track_segments.push_str(&format!(
                "      <trkpt lat=\"{lat:.7}\" lon=\"{lon:.7}\">{elevation}{time}{sensors}</trkpt>\n"
            ));
            point_index += 1;
        }
        track_segments.push_str("    </trkseg>\n");
    }

    let track_name = xml_escape(&track.name);
    let track_description = track
        .description
        .as_ref()
        .map(|d| xml_escape(d))
        .unwrap_or_default();

    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Trackly" 
     xmlns="http://www.topografix.com/GPX/1/1"
     xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"
     xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" 
     xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">
  <metadata>
    <name>{track_name}</name>
    <desc>{track_description}</desc>
    <time>{created_at}</time>
  </metadata>
  <trk>
    <name>{track_name}</name>
    <desc>{track_description}</desc>
{track_segments}
  </trk>
</gpx>"#
    )
}

/// Sanitize filename for safe file system usage
pub fn sanitize_filename(name: &str) -> String {
    name.chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' || c == ' ' {
                c
            } else {
                '_'
            }
        })
        .collect::<String>()
        .trim()
        .to_string()
        .replace(' ', "_")
}

/// Read a sensor value only when the complete series aligns with geometry vertices.
/// Nulls retain their original indices; sparse/distance-only series are not resampled.
pub(crate) fn aligned_numeric_sample(
    series: Option<&serde_json::Value>,
    index: usize,
    point_count: usize,
    keys: &[&str],
) -> Option<f64> {
    let samples = series?.as_array()?;
    if samples.len() != point_count {
        return None;
    }
    let sample = samples.get(index)?;
    let value = if let Some(pair) = sample.as_array() {
        pair.get(1)?.as_f64()?
    } else if sample.is_object() {
        keys.iter()
            .find_map(|key| sample.get(key).and_then(serde_json::Value::as_f64))?
    } else {
        sample.as_f64()?
    };
    value.is_finite().then_some(value)
}

fn get_elevation_xml(track: &TrackDetail, index: usize, count: usize) -> String {
    aligned_numeric_sample(
        track.elevation_profile.as_ref(),
        index,
        count,
        &["ele", "elevation"],
    )
    .map(|value| format!("<ele>{value:.1}</ele>"))
    .unwrap_or_default()
}

fn get_sensor_xml(track: &TrackDetail, index: usize, count: usize) -> String {
    let mut sensors = String::new();
    if let Some(hr) = aligned_numeric_sample(track.hr_data.as_ref(), index, count, &["hr", "pulse"])
        .filter(|value| *value > 0.0 && *value <= u8::MAX as f64 && value.fract() == 0.0)
    {
        sensors.push_str(&format!("<gpxtpx:hr>{hr:.0}</gpxtpx:hr>"));
    }
    if let Some(temp) = aligned_numeric_sample(
        track.temp_data.as_ref(),
        index,
        count,
        &["temp", "temperature"],
    ) {
        sensors.push_str(&format!("<gpxtpx:atemp>{temp}</gpxtpx:atemp>"));
    }
    if sensors.is_empty() {
        return sensors;
    }
    format!(
        "<extensions><gpxtpx:TrackPointExtension>{sensors}</gpxtpx:TrackPointExtension></extensions>"
    )
}

fn get_time_xml(track: &TrackDetail, index: usize, count: usize) -> String {
    let Some(times) = track
        .time_data
        .as_ref()
        .and_then(serde_json::Value::as_array)
    else {
        return String::new();
    };
    if times.len() != count {
        return String::new();
    }
    times
        .get(index)
        .and_then(serde_json::Value::as_str)
        .map(|time| format!("<time>{}</time>", xml_escape(time)))
        .unwrap_or_default()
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
    use serde_json::json;
    use uuid::Uuid;

    #[test]
    fn test_sanitize_filename() {
        assert_eq!(sanitize_filename("My Track"), "My_Track");
        assert_eq!(sanitize_filename("Track/Name"), "Track_Name");
        assert_eq!(sanitize_filename("Track<>Name"), "Track__Name");
        assert_eq!(sanitize_filename("  Track  "), "Track");
    }

    #[test]
    fn test_xml_escape() {
        assert_eq!(xml_escape("Test & Track"), "Test &amp; Track");
        assert_eq!(xml_escape("Track <name>"), "Track &lt;name&gt;");
        assert_eq!(xml_escape("Track \"quoted\""), "Track &quot;quoted&quot;");
    }

    fn make_test_track() -> TrackDetail {
        TrackDetail {
            id: Uuid::new_v4(),
            name: "Test Track".to_string(),
            description: Some("Test Description".to_string()),
            categories: vec!["running".to_string()],
            distance_markers_enabled: Some(true),
            geom_geojson: json!({
                "type": "LineString",
                "coordinates": [[37.6176, 55.7558], [37.6177, 55.7559]]
            }),
            segment_meta: None,
            waypoints: None,
            segment_gaps: None,
            pause_gaps: None,
            length_km: 0.1,
            elevation_profile: Some(json!([200.0, 210.0])),
            hr_data: Some(json!([120, 125])),
            temp_data: None,
            time_data: None,
            elevation_gain: Some(10.0),
            elevation_loss: Some(0.0),
            elevation_min: Some(200.0),
            elevation_max: Some(210.0),
            elevation_enriched: Some(false),
            elevation_enriched_at: None,
            elevation_dataset: None,
            slope_min: None,
            slope_max: None,
            slope_avg: None,
            slope_histogram: None,
            slope_segments: None,
            avg_speed: None,
            avg_hr: Some(122),
            hr_min: Some(120),
            hr_max: Some(125),
            moving_time: None,
            pause_time: None,
            moving_avg_speed: None,
            moving_avg_pace: None,
            duration_seconds: None,
            created_at: Some(Utc::now()),
            updated_at: Some(Utc::now()),
            recorded_at: None,
            session_id: None,
            user_id: None,
            is_public: false,
            is_owner: false,
            speed_data: None,
            pace_data: None,
        }
    }

    #[test]
    fn test_generate_gpx_from_track() {
        let track = make_test_track();
        let gpx = generate_gpx(&track);
        assert!(gpx.contains("<?xml version=\"1.0\" encoding=\"UTF-8\"?>"));
        assert!(gpx.contains("<name>Test Track</name>"));
        assert!(gpx.contains("<desc>Test Description</desc>"));
        assert!(gpx.contains("lat=\"55.7558000\" lon=\"37.6176000\""));
        assert!(gpx.contains("<ele>200.0</ele>"));
        assert!(gpx.contains("<gpxtpx:hr>120</gpxtpx:hr>"));
    }
    #[test]
    fn export_preserves_segment_boundaries_and_sensor_indices() {
        let mut track = make_test_track();
        track.geom_geojson = json!({"type":"MultiLineString","coordinates":[
            [[37.0,55.0],[37.01,55.01]],[[38.0,56.0],[38.01,56.01]]
        ]});
        track.elevation_profile = Some(json!([100.0,null,{"elevation":250.0},[2.0,300.0]]));
        track.hr_data = Some(json!([null,{"hr":121},[2.0,133],{"pulse":144}]));
        track.time_data = Some(json!([
            "2026-12-25T10:00:00Z",
            null,
            "2026-12-25T10:02:00Z",
            null
        ]));
        let gpx = generate_gpx(&track);
        assert_eq!(gpx.matches("<trkseg>").count(), 2);
        let points: Vec<_> = gpx
            .split("<trkpt ")
            .skip(1)
            .map(|p| p.split("</trkpt>").next().unwrap())
            .collect();
        assert_eq!(points.len(), 4);
        assert!(points[0].contains("<ele>100.0</ele>"));
        assert!(!points[1].contains("<ele>"));
        assert!(points[2].contains("<ele>250.0</ele>"));
        assert!(points[3].contains("<ele>300.0</ele>"));
        assert!(points[1].contains("<gpxtpx:hr>121</gpxtpx:hr>"));
        assert!(points[2].contains("<gpxtpx:hr>133</gpxtpx:hr>"));
        assert!(points[3].contains("<gpxtpx:hr>144</gpxtpx:hr>"));
        assert!(points[2].contains("<time>2026-12-25T10:02:00Z</time>"));
    }

    #[test]
    fn export_does_not_assign_sparse_measurements_to_vertices() {
        let mut track = make_test_track();
        track.elevation_profile = Some(json!([{"distance":0.05,"elevation":900.0}]));
        track.hr_data = Some(json!([180]));
        track.time_data = Some(json!(["2026-12-25T10:00:00Z"]));
        let gpx = generate_gpx(&track);
        assert!(!gpx.contains("<ele>"));
        assert!(!gpx.contains("<gpxtpx:hr>"));
        assert_eq!(gpx.matches("<time>").count(), 1); // Metadata only.
    }
    #[test]
    fn export_roundtrips_nullable_recorded_samples() {
        let mut track = make_test_track();
        track.hr_data = Some(json!([null,{"hr":125}]));
        track.temp_data = Some(json!([{"temperature":-5.0},null]));
        track.time_data = Some(json!(["2026-12-25T10:00:00Z", "2026-12-25T10:01:00Z"]));
        let gpx = generate_gpx(&track);
        let parsed = crate::track_utils::parse_gpx(gpx.as_bytes()).unwrap();
        assert_eq!(parsed.hr_data, Some(vec![None, Some(125)]));
        assert_eq!(parsed.temp_data, Some(vec![Some(-5.0), None]));
        assert_eq!(
            parsed.elevation_profile,
            Some(vec![Some(200.0), Some(210.0)])
        );
        assert_eq!(parsed.time_data.as_ref().unwrap().len(), 2);
    }

    #[test]
    fn export_omits_invalid_pulse_without_losing_valid_zero_altitude() {
        let mut track = make_test_track();
        track.hr_data = Some(json!([0, 256]));
        track.elevation_profile = Some(json!([0, -10]));
        let gpx = generate_gpx(&track);
        assert!(!gpx.contains("<gpxtpx:hr>"));
        assert!(gpx.contains("<ele>0.0</ele>"));
        assert!(gpx.contains("<ele>-10.0</ele>"));
    }
}
