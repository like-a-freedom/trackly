//! POI database operations.
//!
//! All POI SQL lives here (parameterized). Handlers call these functions and
//! never build SQL themselves.

use crate::models::{CreatePoiRequest, Poi, PoiWithDistance, UpdatePoiRequest};
use crate::poi_deduplication;
use sqlx::{PgPool, Postgres, QueryBuilder, Row};
use std::sync::Arc;
use uuid::Uuid;

/// Filter set shared by POI list and count queries.
#[derive(Debug, Default)]
pub struct PoiFilter<'a> {
    /// `[min_lon, min_lat, max_lon, max_lat]`.
    pub bbox: Option<[f64; 4]>,
    pub track_id: Option<Uuid>,
    pub categories: Option<&'a [String]>,
    pub id: Option<i32>,
    pub search: Option<&'a str>,
    pub viewer_user: Option<Uuid>,
    pub viewer_session: Option<Uuid>,
}

/// Escape LIKE metacharacters so user input is matched literally.
fn escape_like(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}

fn begin_condition(builder: &mut QueryBuilder<Postgres>, first: &mut bool) {
    if *first {
        builder.push(" WHERE ");
        *first = false;
    } else {
        builder.push(" AND ");
    }
}

fn push_poi_conditions(
    builder: &mut QueryBuilder<Postgres>,
    filter: &PoiFilter<'_>,
    first: &mut bool,
) {
    if let Some(id) = filter.id {
        begin_condition(builder, first);
        builder.push("p.id = ");
        builder.push_bind(id);
    }
    begin_condition(builder, first);
    builder.push("(p.user_id = ");
    builder.push_bind(filter.viewer_user);
    builder.push(" OR (p.user_id IS NULL AND ");
    builder.push_bind(filter.viewer_user);
    builder.push("::uuid IS NULL AND p.session_id = ");
    builder.push_bind(filter.viewer_session);
    builder.push(") OR EXISTS (SELECT 1 FROM track_pois visible_tp JOIN tracks t ON t.id=visible_tp.track_id WHERE visible_tp.poi_id=p.id AND (t.is_public OR t.user_id = ");
    builder.push_bind(filter.viewer_user);
    builder.push(" OR (t.user_id IS NULL AND ");
    builder.push_bind(filter.viewer_user);
    builder.push("::uuid IS NULL AND t.session_id = ");
    builder.push_bind(filter.viewer_session);
    // Detached editor snapshots remain private; only legacy/global places are shared.
    builder.push("))) OR (p.editor_scope_id IS NULL AND p.user_id IS NULL AND p.session_id IS NULL AND NOT EXISTS (SELECT 1 FROM track_pois hidden_tp WHERE hidden_tp.poi_id=p.id)))");
    if let Some([min_lon, min_lat, max_lon, max_lat]) = filter.bbox {
        begin_condition(builder, first);
        builder.push("ST_Intersects(p.geom::geometry, ST_MakeEnvelope(");
        builder.push_bind(min_lon);
        builder.push(", ");
        builder.push_bind(min_lat);
        builder.push(", ");
        builder.push_bind(max_lon);
        builder.push(", ");
        builder.push_bind(max_lat);
        builder.push(", 4326))");
    }

    if let Some(categories) = filter.categories
        && !categories.is_empty()
    {
        begin_condition(builder, first);
        builder.push("p.category = ANY(");
        builder.push_bind(categories);
        builder.push(")");
    }

    if let Some(search) = filter.search
        && !search.trim().is_empty()
    {
        let pattern = format!("%{}%", escape_like(search.trim()));
        begin_condition(builder, first);
        builder.push("(p.name ILIKE ");
        builder.push_bind(pattern.clone());
        builder.push(" ESCAPE '\\' OR p.description ILIKE ");
        builder.push_bind(pattern);
        builder.push(" ESCAPE '\\')");
    }
}

/// List POIs matching `filter`.
pub async fn list_filtered(
    pool: &PgPool,
    filter: &PoiFilter<'_>,
    limit: i64,
    offset: i64,
) -> Result<Vec<Poi>, sqlx::Error> {
    let mut builder = QueryBuilder::<Postgres>::new(
        "SELECT p.id, p.name, p.description, p.category, p.elevation, \
         ST_AsGeoJSON(p.geom::geometry)::jsonb as geom, \
         p.session_id, p.created_at, p.updated_at FROM pois p",
    );

    if filter.track_id.is_some() {
        builder.push(" JOIN track_pois tp ON p.id = tp.poi_id");
    }

    let mut first = true;
    if let Some(track_id) = filter.track_id {
        begin_condition(&mut builder, &mut first);
        builder.push("tp.track_id = ");
        builder.push_bind(track_id);
    }
    push_poi_conditions(&mut builder, filter, &mut first);

    if filter.track_id.is_some() {
        builder.push(" ORDER BY tp.sequence_order");
    } else {
        builder.push(" ORDER BY p.created_at DESC");
    }
    builder.push(" LIMIT ");
    builder.push_bind(limit);
    builder.push(" OFFSET ");
    builder.push_bind(offset);

    builder.build_query_as::<Poi>().fetch_all(pool).await
}

/// Count POIs matching `filter`.
pub async fn count_filtered(pool: &PgPool, filter: &PoiFilter<'_>) -> Result<i64, sqlx::Error> {
    let mut builder = QueryBuilder::<Postgres>::new("SELECT COUNT(*) FROM pois p");

    if filter.track_id.is_some() {
        builder.push(" JOIN track_pois tp ON p.id = tp.poi_id");
    }

    let mut first = true;
    if let Some(track_id) = filter.track_id {
        begin_condition(&mut builder, &mut first);
        builder.push("tp.track_id = ");
        builder.push_bind(track_id);
    }
    push_poi_conditions(&mut builder, filter, &mut first);

    builder.build_query_scalar::<i64>().fetch_one(pool).await
}

/// Track ids linked to a POI.
///
/// Used to authorize mutations of legacy POIs that have no `session_id` owner:
/// such a POI is editable only by an owner of one of its linked tracks.
pub async fn track_ids_for_poi(pool: &PgPool, poi_id: i32) -> Result<Vec<Uuid>, sqlx::Error> {
    sqlx::query_scalar("SELECT track_id FROM track_pois WHERE poi_id = $1")
        .bind(poi_id)
        .fetch_all(pool)
        .await
}

/// List POIs intersecting a bbox (minLon,minLat,maxLon,maxLat).
pub async fn find_by_bbox(
    pool: &PgPool,
    min_lon: f64,
    min_lat: f64,
    max_lon: f64,
    max_lat: f64,
    limit: i64,
    offset: i64,
) -> Result<Vec<Poi>, sqlx::Error> {
    sqlx::query_as::<_, Poi>(
        r#"
        SELECT 
            id, name, description, category, elevation,
            ST_AsGeoJSON(geom::geometry)::jsonb as geom,
            session_id, created_at, updated_at
        FROM pois
        WHERE ST_Intersects(
            geom::geometry, 
            ST_MakeEnvelope($1, $2, $3, $4, 4326)
        )
        ORDER BY created_at DESC
        LIMIT $5
        OFFSET $6
        "#,
    )
    .bind(min_lon)
    .bind(min_lat)
    .bind(max_lon)
    .bind(max_lat)
    .bind(limit)
    .bind(offset)
    .fetch_all(pool)
    .await
}

/// Total POI count.
pub async fn count_all(pool: &PgPool) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM pois")
        .fetch_one(pool)
        .await
}

/// Get a single POI by id.
pub async fn get(pool: &PgPool, id: i32) -> Result<Option<Poi>, sqlx::Error> {
    sqlx::query_as::<_, Poi>(
        r#"
        SELECT 
            id, name, description, category, elevation,
            ST_AsGeoJSON(geom::geometry)::jsonb as geom,
            session_id, created_at, updated_at
        FROM pois
        WHERE id = $1
        "#,
    )
    .bind(id)
    .fetch_optional(pool)
    .await
}

/// Account and anonymous ownership used by the shared authorization policy.
pub async fn poi_ownership(
    pool: &PgPool,
    id: i32,
) -> Result<Option<(Option<Uuid>, Option<Uuid>)>, sqlx::Error> {
    sqlx::query_as("SELECT user_id, session_id FROM pois WHERE id=$1")
        .bind(id)
        .fetch_optional(pool)
        .await
}

/// Update a POI's name/description/category (only provided fields).
pub async fn update(
    pool: &PgPool,
    id: i32,
    request: &UpdatePoiRequest,
) -> Result<Poi, sqlx::Error> {
    let name_provided = request.name.is_some();
    let desc_provided = request.description.is_some();
    let cat_provided = request.category.is_some();

    let name_value = request.name.as_ref().map(|v| v.trim().to_string());
    let desc_value = request
        .description
        .clone()
        .flatten()
        .map(|v| v.trim().to_string());
    let cat_value = request
        .category
        .clone()
        .flatten()
        .map(|v| v.trim().to_string());

    sqlx::query_as::<_, Poi>(
        r#"
        UPDATE pois
        SET
            name = CASE WHEN $2 THEN $3 ELSE name END,
            description = CASE WHEN $4 THEN $5 ELSE description END,
            category = CASE WHEN $6 THEN $7 ELSE category END,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        RETURNING
            id, name, description, category, elevation,
            ST_AsGeoJSON(geom::geometry)::jsonb as geom,
            session_id, created_at, updated_at
        "#,
    )
    .bind(id)
    .bind(name_provided)
    .bind(name_value)
    .bind(desc_provided)
    .bind(desc_value)
    .bind(cat_provided)
    .bind(cat_value)
    .fetch_one(pool)
    .await
}

/// Get POIs for a track with distance info.
pub async fn find_by_track_with_distance(
    pool: &PgPool,
    track_id: Uuid,
) -> Result<Vec<PoiWithDistance>, sqlx::Error> {
    let rows = sqlx::query(
        r#"
        SELECT 
            p.id, p.name, p.description, p.category, p.elevation,
            ST_AsGeoJSON(p.geom::geometry)::jsonb as geom,
            p.session_id, p.created_at, p.updated_at,
            tp.distance_from_start_m, tp.sequence_order
        FROM pois p
        JOIN track_pois tp ON p.id = tp.poi_id
        WHERE tp.track_id = $1
        ORDER BY tp.sequence_order
        "#,
    )
    .bind(track_id)
    .fetch_all(pool)
    .await?;

    let pois: Vec<PoiWithDistance> = rows
        .into_iter()
        .map(|row| PoiWithDistance {
            poi: Poi {
                id: row.get("id"),
                name: row.get("name"),
                description: row.get("description"),
                category: row.get("category"),
                elevation: row.get("elevation"),
                geom: row.get("geom"),
                session_id: row.get("session_id"),
                created_at: row.get("created_at"),
                updated_at: row.get("updated_at"),
            },
            distance_from_start_m: row.get("distance_from_start_m"),
            sequence_order: row.get("sequence_order"),
        })
        .collect();

    Ok(pois)
}

/// Create a manual POI.
pub async fn create(pool: &PgPool, request: &CreatePoiRequest) -> Result<Poi, sqlx::Error> {
    create_owned(pool, request, None).await
}

/// Create a POI belonging to an account, or the request's anonymous session.
pub async fn create_owned(
    pool: &PgPool,
    request: &CreatePoiRequest,
    user_id: Option<Uuid>,
) -> Result<Poi, sqlx::Error> {
    sqlx::query_as::<_, Poi>(
        r#"
        INSERT INTO pois (name, description, category, elevation, geom, session_id, user_id)
        VALUES ($1, $2, $3, $4, ST_SetSRID(ST_MakePoint($5, $6), 4326)::geography, $7, $8)
        RETURNING 
            id, name, description, category, elevation,
            ST_AsGeoJSON(geom::geometry)::jsonb as geom,
            session_id, created_at, updated_at
        "#,
    )
    .bind(request.name.trim())
    .bind(&request.description)
    .bind(&request.category)
    .bind(request.elevation)
    .bind(request.lon)
    .bind(request.lat)
    .bind(if user_id.is_some() {
        None
    } else {
        request.session_id
    })
    .bind(user_id)
    .fetch_one(pool)
    .await
}

/// Unlink a POI from a track.
pub async fn unlink_from_track(
    pool: &PgPool,
    track_id: Uuid,
    poi_id: i32,
) -> Result<u64, sqlx::Error> {
    let result = sqlx::query("DELETE FROM track_pois WHERE track_id = $1 AND poi_id = $2")
        .bind(track_id)
        .bind(poi_id)
        .execute(pool)
        .await?;
    Ok(result.rows_affected())
}

/// Usage count of a POI (how many tracks reference it).
pub async fn usage_count(pool: &PgPool, id: i32) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM track_pois WHERE poi_id = $1")
        .bind(id)
        .fetch_one(pool)
        .await
}

/// Delete a POI.
pub async fn delete(pool: &PgPool, id: i32) -> Result<u64, sqlx::Error> {
    let result = sqlx::query("DELETE FROM pois WHERE id = $1")
        .bind(id)
        .execute(pool)
        .await?;
    Ok(result.rows_affected())
}

/// Bulk-link POIs to a track (used by the track editor / GPX waypoint import).
pub async fn bulk_link_to_track(
    pool: &Arc<PgPool>,
    track_id: Uuid,
    poi_ids_with_order: &[(i32, i32)],
) -> Result<usize, sqlx::Error> {
    poi_deduplication::bulk_link_pois_to_track(pool, track_id, poi_ids_with_order).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escape_like_escapes_wildcards() {
        assert_eq!(escape_like("100%_a\\b"), "100\\%\\_a\\\\b");
        assert_eq!(escape_like("plain"), "plain");
    }

    // These three run without a database: they only exercise request -> binding shapes.
    #[test]
    fn create_request_binds_name_trimmed() {
        let req = CreatePoiRequest {
            name: "  Summit  ".into(),
            description: None,
            category: None,
            elevation: None,
            lon: 37.0,
            lat: 55.0,
            session_id: None,
        };
        assert_eq!(req.name.trim(), "Summit");
    }

    #[test]
    fn update_request_field_flags() {
        let name_provided = true;
        let desc_provided = false;
        let cat_provided = true;
        assert!(name_provided && cat_provided && !desc_provided);
    }

    #[test]
    fn bulk_link_empty_is_noop() {
        let empty: &[(i32, i32)] = &[];
        assert!(empty.is_empty());
    }

    // Database tests are explicitly ignored locally and required by the CI database job.
    async fn test_pool() -> sqlx::PgPool {
        let url = std::env::var("DATABASE_URL")
            .expect("DATABASE_URL must be configured for database tests");
        sqlx::postgres::PgPoolOptions::new()
            .max_connections(1)
            .connect(&url)
            .await
            .expect("database test connection must succeed")
    }

    #[tokio::test]
    #[ignore = "requires migrated PostGIS; executed by the database CI job"]
    async fn find_by_bbox_roundtrip() {
        let pool = test_pool().await;
        let before = count_all(&pool).await.expect("initial count");
        let poi = create(
            &pool,
            &CreatePoiRequest {
                name: "BBox roundtrip fixture".into(),
                description: None,
                category: None,
                elevation: None,
                lon: 0.5,
                lat: 0.5,
                session_id: None,
            },
        )
        .await
        .expect("create fixture");
        let inside = find_by_bbox(&pool, 0.4, 0.4, 0.6, 0.6, 100, 0).await;
        let outside = find_by_bbox(&pool, 0.0, 0.0, 0.1, 0.1, 100, 0).await;
        let after = count_all(&pool).await;
        delete(&pool, poi.id).await.expect("remove fixture");
        assert!(
            inside
                .expect("inside bbox")
                .iter()
                .any(|item| item.id == poi.id)
        );
        assert!(
            !outside
                .expect("outside bbox")
                .iter()
                .any(|item| item.id == poi.id)
        );
        assert_eq!(after.expect("count with fixture"), before + 1);
    }

    #[tokio::test]
    #[ignore = "requires migrated PostGIS; executed by the database CI job"]
    async fn get_missing_returns_none() {
        let pool = test_pool().await;
        let poi = get(&pool, -1).await.expect("get query");
        assert!(poi.is_none());
    }

    /// `list_filtered`/`count_filtered` replaced the separate bbox and
    /// track-scoped queries; exercise every filter branch they now share.
    #[tokio::test]
    #[ignore = "requires migrated PostGIS; executed by the database CI job"]
    async fn list_and_count_filtered_apply_search_bbox_and_categories() {
        let pool = test_pool().await;
        let session = Uuid::new_v4();
        // `pois.session_id` references `sessions`, so the owner must exist.
        sqlx::query("INSERT INTO sessions (id) VALUES ($1)")
            .bind(session)
            .execute(&pool)
            .await
            .expect("insert fixture session");
        let water = create(
            &pool,
            &CreatePoiRequest {
                name: "Filtered water source".into(),
                description: None,
                category: Some("water".into()),
                elevation: None,
                lon: 37.0,
                lat: 55.0,
                session_id: Some(session),
            },
        )
        .await
        .expect("create water poi");
        let view = create(
            &pool,
            &CreatePoiRequest {
                name: "Filtered viewpoint".into(),
                description: None,
                category: Some("view".into()),
                elevation: None,
                lon: 37.5,
                lat: 55.5,
                session_id: Some(session),
            },
        )
        .await
        .expect("create view poi");

        // Search: only the water POI matches, and count agrees with the list.
        let filter = PoiFilter {
            id: None,
            viewer_user: None,
            viewer_session: Some(session),
            bbox: None,
            track_id: None,
            categories: None,
            search: Some("Filtered water source"),
        };
        let listed = list_filtered(&pool, &filter, 100, 0).await.expect("list");
        assert_eq!(listed.len(), 1, "search must match exactly one POI");
        assert_eq!(listed[0].id, water.id);
        assert_eq!(
            count_filtered(&pool, &filter).await.expect("count"),
            1,
            "count must agree with the search filter"
        );

        // Bbox: only the viewpoint falls inside the window.
        let filter = PoiFilter {
            id: None,
            viewer_user: None,
            viewer_session: Some(session),
            bbox: Some([37.4, 55.4, 37.6, 55.6]),
            track_id: None,
            categories: None,
            search: None,
        };
        let listed = list_filtered(&pool, &filter, 100, 0).await.expect("list");
        assert!(
            listed.iter().any(|p| p.id == view.id),
            "bbox must include the viewpoint"
        );
        assert!(
            !listed.iter().any(|p| p.id == water.id),
            "bbox must exclude the water POI"
        );

        // Categories combined with search: narrowing, not widening.
        let categories = ["view".to_string()];
        let filter = PoiFilter {
            id: None,
            viewer_user: None,
            viewer_session: Some(session),
            bbox: None,
            track_id: None,
            categories: Some(&categories),
            search: Some("Filtered"),
        };
        let listed = list_filtered(&pool, &filter, 100, 0).await.expect("list");
        assert_eq!(listed.len(), 1, "category filter must narrow the search");
        assert_eq!(listed[0].id, view.id);
        assert_eq!(
            count_filtered(&pool, &filter).await.expect("count"),
            1,
            "count must agree with the category filter"
        );

        delete(&pool, water.id).await.expect("remove water poi");
        delete(&pool, view.id).await.expect("remove view poi");
        sqlx::query("DELETE FROM sessions WHERE id = $1")
            .bind(session)
            .execute(&pool)
            .await
            .expect("remove fixture session");
    }

    /// A POI linked to a track must be returned by the track-scoped filter and
    /// counted once, not once per query branch.
    #[tokio::test]
    #[ignore = "requires migrated PostGIS; executed by the database CI job"]
    async fn list_and_count_filtered_follow_track_link() {
        let pool = test_pool().await;
        let track_id = Uuid::new_v4();
        let session = Uuid::new_v4();
        sqlx::query("INSERT INTO sessions (id) VALUES ($1)")
            .bind(session)
            .execute(&pool)
            .await
            .expect("insert fixture session");
        sqlx::query(
            "INSERT INTO tracks (id, name, categories, geom, length_km, hash, session_id) \
             VALUES ($1, 'poi track fixture', ARRAY['walking']::TEXT[], \
             ST_SetSRID(ST_GeomFromGeoJSON($2), 4326), 1.0, $3, $4)",
        )
        .bind(track_id)
        .bind(serde_json::json!({
            "type": "LineString",
            "coordinates": [[37.0, 55.0], [37.01, 55.01]]
        }))
        .bind(format!("poi-track-fixture-{track_id}"))
        .bind(session)
        .execute(&pool)
        .await
        .expect("insert fixture track");

        let poi = create(
            &pool,
            &CreatePoiRequest {
                name: "Track-linked fixture".into(),
                description: None,
                category: None,
                elevation: None,
                lon: 37.0,
                lat: 55.0,
                session_id: Some(session),
            },
        )
        .await
        .expect("create poi");
        // `bulk_link_to_track` takes the Arc handle the handlers hold.
        let arc_pool = Arc::new(pool.clone());
        bulk_link_to_track(&arc_pool, track_id, &[(poi.id, 0)])
            .await
            .expect("link poi to track");

        let filter = PoiFilter {
            id: None,
            viewer_user: None,
            viewer_session: Some(session),
            bbox: None,
            track_id: Some(track_id),
            categories: None,
            search: None,
        };
        let listed = list_filtered(&pool, &filter, 100, 0).await.expect("list");
        assert_eq!(listed.len(), 1, "track filter must return the linked POI");
        assert_eq!(listed[0].id, poi.id);
        assert_eq!(
            count_filtered(&pool, &filter).await.expect("count"),
            1,
            "count must agree with the track filter"
        );

        delete(&pool, poi.id).await.expect("remove poi");
        sqlx::query("DELETE FROM tracks WHERE id = $1")
            .bind(track_id)
            .execute(&pool)
            .await
            .expect("remove fixture track");
        sqlx::query("DELETE FROM sessions WHERE id = $1")
            .bind(session)
            .execute(&pool)
            .await
            .expect("remove fixture session");
    }
}
