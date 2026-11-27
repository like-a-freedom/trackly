// Database operations module
// Split into focused submodules for better maintainability

mod api_usage;
mod pois;
mod tracks;
mod users;

// Re-export API usage functions
pub use api_usage::{get_today_api_usage, is_daily_limit_exceeded, record_api_usage};

// Re-export track-related functions and types
pub use tracks::{
    GeometryUpdateOptions, InsertTrackFromEditorParams, InsertTrackParams, TrackVisibility,
    UpdateElevationParams, UpdateSlopeParams, delete_track, duplicate_track, get_track_by_id,
    get_track_detail, get_track_detail_adaptive, get_track_ownership, get_track_visibility,
    insert_track, insert_track_from_editor, list_public_tracks_for_sitemap, list_tracks_geojson,
    list_tracks_heatmap, publish_track, search_tracks, track_exists, track_geometry_revision,
    update_track_categories, update_track_description, update_track_distance_markers,
    update_track_elevation, update_track_enrichment, update_track_geometry, update_track_name,
    update_track_slope,
};

// Re-export user-related functions and types
pub use users::{
    BulkVisibilityResult, DeleteAccountResult, User, UserTrackSummary, bulk_delete_tracks,
    bulk_toggle_track_visibility, delete_user_account, get_user_by_google_sub, get_user_by_id,
    list_user_tracks, migrate_session_pois, migrate_session_tracks, update_track_visibility,
    update_user_name, update_user_nickname, upsert_user,
};

// Re-export POI-related functions
pub use pois::{
    PoiFilter, bulk_link_to_track, count_all, count_filtered, create, create_owned, delete,
    find_by_bbox, find_by_track_with_distance, get, list_filtered, poi_ownership,
    track_ids_for_poi, unlink_from_track, update, usage_count,
};

mod oauth_flows;
pub use oauth_flows::{consume_oauth_flow, register_oauth_flow};
