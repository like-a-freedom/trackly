use backend::db;
use serde_json::json;
use sqlx::PgPool;
use std::sync::Arc;
use uuid::Uuid;
#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn changing_geometry_invalidates_derived_measurements_but_metadata_save_preserves_them() {
    let pool = Arc::new(
        PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
            .await
            .unwrap(),
    );
    let id = Uuid::new_v4();
    let geometry = json!({"type":"MultiLineString","coordinates":[[[37.0,55.0],[37.1,55.1]]]});
    sqlx::query("INSERT INTO tracks(id,name,categories,geom,length_km,hash,elevation_profile,elevation_gain,elevation_enriched,slope_avg) VALUES($1,'revision fixture',ARRAY['walking'],ST_SetSRID(ST_GeomFromGeoJSON($2),4326),1,$3,'[10,20]',10,true,2)").bind(id).bind(&geometry).bind(id.to_string()).execute(&*pool).await.unwrap();
    let options = || db::GeometryUpdateOptions {
        waypoints: None,
        segment_meta: None,
        pois: None,
        session_id: None,
    };
    db::update_track_geometry(&pool, id, &geometry, 1., options(), &id.to_string())
        .await
        .unwrap();
    let same = db::get_track_detail(&pool, id).await.unwrap().unwrap();
    let changed = json!({"type":"MultiLineString","coordinates":[[[37.0,55.0],[37.2,55.2]]]});
    db::update_track_geometry(&pool, id, &changed, 2., options(), &format!("changed-{id}"))
        .await
        .unwrap();
    let edited = db::get_track_detail(&pool, id).await.unwrap().unwrap();
    db::delete_track(&pool, id).await.unwrap();
    assert_eq!(same.elevation_gain, Some(10.));
    assert_eq!(edited.elevation_profile, None);
    assert_eq!(edited.elevation_gain, None);
    assert_eq!(edited.slope_avg, None);
    assert_eq!(edited.elevation_enriched, Some(false));
}

#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn enrichment_for_old_coordinates_cannot_overwrite_changed_geometry() {
    let pool = Arc::new(
        PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
            .await
            .unwrap(),
    );
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO tracks(id,name,categories,geom,length_km,hash) VALUES($1,'stale fixture',ARRAY['walking'],ST_GeomFromText('MULTILINESTRING((37 55,38 56))',4326),1,$2)").bind(id).bind(id.to_string()).execute(&*pool).await.unwrap();
    let mut server = mockito::Server::new_async().await;
    let mock=server.mock("GET",mockito::Matcher::Any).with_status(200).with_body(r#"{"results":[{"dataset":"srtm90m","elevation":10,"location":{"lat":55,"lng":37}},{"dataset":"srtm90m","elevation":20,"location":{"lat":55.1,"lng":37.1}}]}"#).expect(2).create_async().await;
    temp_env::async_with_vars(
        [
            ("ELEVATION_API_URL", Some(server.url())),
            ("ELEVATION_SERVICE", Some("opentopodata".into())),
        ],
        async {
            let result = run_enrichment(&pool, id, vec![(55., 37.), (55.1, 37.1)]).await;
            let detail = db::get_track_detail(&pool, id).await.unwrap().unwrap();
            let slope_before = slope_observations().await;
            let current = run_enrichment(&pool, id, vec![(55., 37.), (56., 38.)]).await;
            assert_eq!(
                slope_observations().await,
                slope_before + 1.,
                "successful enrichment records slope timing"
            );
            let fresh = db::get_track_detail(&pool, id).await.unwrap().unwrap();
            db::delete_track(&pool, id).await.unwrap();
            assert!(
                matches!(
                    current,
                    backend::services::enrichment::EnrichmentOutcome::Success { .. }
                ),
                "current geometry should commit: {current:?}"
            );
            assert_eq!(fresh.elevation_profile, Some(json!([10., 20.])));

            assert_eq!(
                detail.elevation_profile, None,
                "stale coordinates must not commit elevation"
            );
            assert_ne!(
                result,
                backend::services::enrichment::EnrichmentOutcome::Success {
                    gain: Some(10.),
                    loss: Some(0.)
                }
            );
        },
    )
    .await;
    mock.assert_async().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
#[ignore = "requires migrated PostGIS"]
async fn enrichment_started_before_geometry_aba_cannot_commit() {
    let pool = Arc::new(
        PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
            .await
            .unwrap(),
    );
    let id = Uuid::new_v4();
    let original = json!({"type":"MultiLineString","coordinates":[[[37.,55.],[38.,56.]]]});
    let changed = json!({"type":"MultiLineString","coordinates":[[[37.,55.],[39.,57.]]]});
    sqlx::query("INSERT INTO tracks(id,name,categories,geom,length_km,hash) VALUES($1,'ABA fixture',ARRAY['walking'],ST_SetSRID(ST_GeomFromGeoJSON($2),4326),1,$3)").bind(id).bind(&original).bind(id.to_string()).execute(&*pool).await.unwrap();
    let mut server = mockito::Server::new_async().await;
    let (started, ready) = tokio::sync::oneshot::channel();
    let started = std::sync::Mutex::new(Some(started));
    let (release, wait) = std::sync::mpsc::channel();
    let wait = std::sync::Mutex::new(wait);
    let mock = server
        .mock("GET", mockito::Matcher::Any)
        .with_status(200)
        .with_chunked_body(move |writer| {
            if let Some(started) = started.lock().unwrap().take() {
                let _ = started.send(());
            }
            wait.lock().unwrap().recv().unwrap();
            writer.write_all(br#"{"results":[{"dataset":"srtm90m","elevation":10,"location":{"lat":55,"lng":37}},{"dataset":"srtm90m","elevation":20,"location":{"lat":56,"lng":38}}]}"#)
        })
        .create_async()
        .await;
    temp_env::async_with_vars(
        [
            ("ELEVATION_API_URL", Some(server.url())),
            ("ELEVATION_SERVICE", Some("opentopodata".into())),
        ],
        async {
            let task = tokio::spawn({
                let pool = pool.clone();
                async move { run_enrichment(&pool, id, vec![(55., 37.), (56., 38.)]).await }
            });
            ready.await.unwrap();
            let options = || db::GeometryUpdateOptions {
                waypoints: None,
                segment_meta: None,
                pois: None,
                session_id: None,
            };
            db::update_track_geometry(&pool, id, &changed, 2., options(), &format!("changed-{id}"))
                .await
                .unwrap();
            db::update_track_geometry(&pool, id, &original, 1., options(), &id.to_string())
                .await
                .unwrap();
            release.send(()).unwrap();
            let result = task.await.unwrap();
            let detail = db::get_track_detail(&pool, id).await.unwrap().unwrap();
            db::delete_track(&pool, id).await.unwrap();
            assert_eq!(
                detail.elevation_profile, None,
                "result from before geometry edits must not commit: {result:?}"
            );
        },
    )
    .await;
    mock.assert_async().await;
}

async fn slope_observations() -> f64 {
    use axum::response::IntoResponse;
    let response = backend::metrics::serve_metrics().await.into_response();
    let body = axum::body::to_bytes(response.into_body(), 1_000_000)
        .await
        .unwrap();
    String::from_utf8(body.to_vec())
        .unwrap()
        .lines()
        .filter(|line| {
            line.starts_with("track_slope_recalc_duration_seconds_count{")
                && line.contains("result=\"success\"")
        })
        .filter_map(|line| line.split_whitespace().last()?.parse::<f64>().ok())
        .sum()
}

async fn run_enrichment(
    pool: &Arc<PgPool>,
    id: Uuid,
    coordinates: Vec<(f64, f64)>,
) -> backend::services::enrichment::EnrichmentOutcome {
    let revision = db::track_geometry_revision(pool, id).await.unwrap();
    backend::services::enrichment::run_enrichment(pool, id, coordinates, revision).await
}

#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn enrichment_accepts_current_coordinates_serialized_from_high_precision_geometry() {
    let pool = Arc::new(
        PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
            .await
            .unwrap(),
    );
    let id = Uuid::new_v4();
    let geometry = json!({"type":"MultiLineString","coordinates":[[[37.123456789123,55.123456789123],[38.234567891234,56.234567891234]]]});
    sqlx::query("INSERT INTO tracks(id,name,categories,geom,length_km,hash) VALUES($1,'precision fixture',ARRAY['walking'],ST_SetSRID(ST_GeomFromGeoJSON($2),4326),1,$3)").bind(id).bind(&geometry).bind(id.to_string()).execute(&*pool).await.unwrap();
    let track = db::get_track_by_id(&pool, id).await.unwrap().unwrap();
    let coordinates =
        backend::track_utils::extract_coordinates_from_geojson(&track.geom_geojson).unwrap();
    let mut server = mockito::Server::new_async().await;
    let mock=server.mock("GET",mockito::Matcher::Any).with_status(200).with_body(r#"{"results":[{"dataset":"srtm90m","elevation":10,"location":{"lat":55,"lng":37}},{"dataset":"srtm90m","elevation":20,"location":{"lat":56,"lng":38}}]}"#).create_async().await;
    let outcome = temp_env::async_with_vars(
        [
            ("ELEVATION_API_URL", Some(server.url())),
            ("ELEVATION_SERVICE", Some("opentopodata".into())),
        ],
        async { run_enrichment(&pool, id, coordinates).await },
    )
    .await;
    let detail = db::get_track_detail(&pool, id).await.unwrap().unwrap();
    db::delete_track(&pool, id).await.unwrap();
    mock.assert_async().await;
    assert!(
        matches!(
            outcome,
            backend::services::enrichment::EnrichmentOutcome::Success { .. }
        ),
        "current high-precision geometry must enrich: {outcome:?}"
    );
    assert_eq!(detail.elevation_profile, Some(json!([10., 20.])));
}
