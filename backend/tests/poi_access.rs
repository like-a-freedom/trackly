use axum::{
    Router,
    body::{Body, to_bytes},
    http::Request,
    routing::get,
};
use backend::{db, handlers};
use serde_json::{Value, json};
use sqlx::PgPool;
use std::sync::Arc;
use tower::ServiceExt;
use uuid::Uuid;

#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn private_track_places_are_hidden_from_search_counts_and_direct_reads() {
    let pool = Arc::new(
        PgPool::connect(&std::env::var("DATABASE_URL").expect("DATABASE_URL"))
            .await
            .unwrap(),
    );
    let id = Uuid::new_v4();
    let session = Uuid::new_v4();
    sqlx::query("INSERT INTO sessions(id) VALUES($1)")
        .bind(session)
        .execute(&*pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO tracks(id,name,categories,geom,length_km,hash,session_id,is_public) VALUES($1,'private',ARRAY['walking'],ST_GeomFromText('LINESTRING(37 55,38 56)',4326),1,$2,$3,false)").bind(id).bind(id.to_string()).bind(session).execute(&*pool).await.unwrap();
    let poi = db::create(
        &pool,
        &serde_json::from_value(
            json!({"name":format!("private-{id}"),"lat":55,"lon":37,"session_id":session}),
        )
        .unwrap(),
    )
    .await
    .unwrap();
    sqlx::query("INSERT INTO track_pois(track_id,poi_id) VALUES($1,$2)")
        .bind(id)
        .bind(poi.id)
        .execute(&*pool)
        .await
        .unwrap();
    let app = Router::new()
        .route("/pois", get(handlers::get_pois))
        .route("/pois/{id}", get(handlers::get_poi))
        .with_state(pool.clone());
    let response = app
        .clone()
        .oneshot(
            Request::builder()
                .uri(format!("/pois?search=private-{id}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let body: Value =
        serde_json::from_slice(&to_bytes(response.into_body(), 10000).await.unwrap()).unwrap();
    let response = app
        .oneshot(
            Request::builder()
                .uri(format!("/pois/{}", poi.id))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    db::delete(&pool, poi.id).await.unwrap();
    sqlx::query("DELETE FROM tracks WHERE id=$1")
        .bind(id)
        .execute(&*pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM sessions WHERE id=$1")
        .bind(session)
        .execute(&*pool)
        .await
        .unwrap();
    assert_eq!(body["total"], 0);
    assert_eq!(body["pois"], json!([]));
    assert_eq!(response.status(), 404);
}

#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn previous_session_cannot_edit_migrated_account_place() {
    let pool = Arc::new(
        PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
            .await
            .unwrap(),
    );
    let user = Uuid::new_v4();
    let session = Uuid::new_v4();
    sqlx::query("INSERT INTO sessions(id) VALUES($1)")
        .bind(session)
        .execute(&*pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO users(user_id,google_sub,email) VALUES($1,$2,$2)")
        .bind(user)
        .bind(user.to_string())
        .execute(&*pool)
        .await
        .unwrap();
    let poi = db::create(
        &pool,
        &serde_json::from_value(
            json!({"name":format!("migrated-{user}"),"lat":55,"lon":37,"session_id":session}),
        )
        .unwrap(),
    )
    .await
    .unwrap();
    db::migrate_session_data(&pool, user, session)
        .await
        .unwrap();
    let app = Router::new()
        .route("/pois/{id}", axum::routing::patch(handlers::update_poi))
        .with_state(pool.clone());
    let response = app
        .oneshot(
            Request::builder()
                .method("PATCH")
                .uri(format!("/pois/{}", poi.id))
                .header("content-type", "application/json")
                .body(Body::from(
                    json!({"name":"unauthorized","session_id":session}).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    db::delete(&pool, poi.id).await.unwrap();
    sqlx::query("DELETE FROM users WHERE user_id=$1")
        .bind(user)
        .execute(&*pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM sessions WHERE id=$1")
        .bind(session)
        .execute(&*pool)
        .await
        .unwrap();
    assert_eq!(response.status(), 403);
}

#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn editor_conflict_does_not_disclose_private_track_id() {
    let pool = Arc::new(
        PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
            .await
            .unwrap(),
    );
    let owner = Uuid::new_v4();
    let id = Uuid::new_v4();
    let request = json!({"name":"duplicate privacy","session_id":owner,"request_id":id,"geometry":{"type":"LineString","coordinates":[[39.12345,55.12345],[39.23456,55.23456]]}});
    backend::services::track_editor::create_track(
        &pool,
        serde_json::from_value(request.clone()).unwrap(),
        None,
    )
    .await
    .unwrap();
    sqlx::query("UPDATE tracks SET is_public=false WHERE id=$1")
        .bind(id)
        .execute(&*pool)
        .await
        .unwrap();
    let mut duplicate = request;
    duplicate["request_id"] = json!(Uuid::new_v4());
    duplicate["session_id"] = json!(Uuid::new_v4());
    let result = backend::services::track_editor::create_track(
        &pool,
        serde_json::from_value(duplicate).unwrap(),
        None,
    )
    .await;
    sqlx::query("DELETE FROM tracks WHERE id=$1")
        .bind(id)
        .execute(&*pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM sessions WHERE id=$1")
        .bind(owner)
        .execute(&*pool)
        .await
        .unwrap();
    std::assert_matches!(
        result.err(),
        Some(backend::error::AppError::DuplicateTrack(None))
    );
}

#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn migrated_editor_request_cannot_be_replayed_by_previous_session() {
    let pool = Arc::new(
        PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
            .await
            .unwrap(),
    );
    let owner = Uuid::new_v4();
    let user = Uuid::new_v4();
    let id = Uuid::new_v4();
    let request = json!({"name":"replay privacy","session_id":owner,"request_id":id,"geometry":{"type":"LineString","coordinates":[[40.12345,55.12345],[40.23456,55.23456]]}});
    backend::services::track_editor::create_track(
        &pool,
        serde_json::from_value(request.clone()).unwrap(),
        None,
    )
    .await
    .unwrap();
    sqlx::query("INSERT INTO users(user_id,google_sub,email) VALUES($1,$2,$2)")
        .bind(user)
        .bind(user.to_string())
        .execute(&*pool)
        .await
        .unwrap();
    db::migrate_session_data(&pool, user, owner).await.unwrap();
    let result = backend::services::track_editor::create_track(
        &pool,
        serde_json::from_value(request).unwrap(),
        None,
    )
    .await;
    sqlx::query("DELETE FROM users WHERE user_id=$1")
        .bind(user)
        .execute(&*pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM sessions WHERE id=$1")
        .bind(owner)
        .execute(&*pool)
        .await
        .unwrap();
    assert!(result.is_err(), "previous session replay must be denied");
}

#[tokio::test]
#[ignore = "requires migrated isolated PostGIS"]
async fn session_migration_rolls_back_tracks_if_places_fail() {
    let pool = Arc::new(
        PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
            .await
            .unwrap(),
    );
    let session = Uuid::new_v4();
    let user = Uuid::new_v4();
    let track = Uuid::new_v4();
    sqlx::query("INSERT INTO sessions(id) VALUES($1)")
        .bind(session)
        .execute(&*pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO users(user_id,google_sub,email) VALUES($1,$2,$2)")
        .bind(user)
        .bind(user.to_string())
        .execute(&*pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO tracks(id,name,categories,geom,length_km,hash,session_id,is_public) VALUES($1,'atomic',ARRAY['walking'],ST_GeomFromText('MULTILINESTRING((37 55,38 56))',4326),1,$2,$3,false)")
        .bind(track).bind(track.to_string()).bind(session).execute(&*pool).await.unwrap();
    let poi = db::create(
        &pool,
        &serde_json::from_value(
            json!({"name":format!("atomic-{user}"),"lat":55,"lon":37,"session_id":session}),
        )
        .unwrap(),
    )
    .await
    .unwrap();
    // A check constraint emulates a write failure without changing any production behavior.
    sqlx::query(
        "ALTER TABLE pois ADD CONSTRAINT test_migration_failure CHECK (user_id IS NULL) NOT VALID",
    )
    .execute(&*pool)
    .await
    .unwrap();
    let result = db::migrate_session_data(&pool, user, session).await;
    sqlx::query("ALTER TABLE pois DROP CONSTRAINT test_migration_failure")
        .execute(&*pool)
        .await
        .unwrap();
    assert!(result.is_err());
    let owner: Option<Uuid> = sqlx::query_scalar("SELECT user_id FROM tracks WHERE id=$1")
        .bind(track)
        .fetch_one(&*pool)
        .await
        .unwrap();
    assert_eq!(owner, None);
    assert_eq!(
        db::migrate_session_data(&pool, user, session)
            .await
            .unwrap(),
        (1, 1)
    );
    assert_eq!(
        db::migrate_session_data(&pool, user, session)
            .await
            .unwrap(),
        (0, 0)
    );
    sqlx::query("DELETE FROM tracks WHERE id=$1")
        .bind(track)
        .execute(&*pool)
        .await
        .unwrap();
    db::delete(&pool, poi.id).await.unwrap();
    sqlx::query("DELETE FROM users WHERE user_id=$1")
        .bind(user)
        .execute(&*pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM sessions WHERE id=$1")
        .bind(session)
        .execute(&*pool)
        .await
        .unwrap();
}
