use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Request, StatusCode},
    routing::put,
};
use backend::{auth, handlers, services::track_editor};
use serde_json::{Value, json};
use sqlx::PgPool;
use std::sync::Arc;
use tower::ServiceExt;
use uuid::Uuid;

#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn editor_duplicate_id_is_visible_to_account_owner_but_not_another_account() {
    temp_env::async_with_vars(
        [
            ("GOOGLE_CLIENT_ID", Some("test")),
            ("GOOGLE_CLIENT_SECRET", Some("test")),
            ("GOOGLE_REDIRECT_URI", Some("http://localhost/callback")),
            ("JWT_SECRET", Some("test-secret-at-least-thirty-two-bytes-long")),
        ],
        async {
            let pool = Arc::new(PgPool::connect(&std::env::var("DATABASE_URL").unwrap()).await.unwrap());
            let owner = Uuid::new_v4();
            let other = Uuid::new_v4();
            for user in [owner, other] {
                sqlx::query("INSERT INTO users(user_id,google_sub,email) VALUES($1,$2,$2)")
                    .bind(user).bind(user.to_string()).execute(&*pool).await.unwrap();
            }
            let offset = (owner.as_u128() % 10_000_000_000) as f64 / 1_000_000_000_000.;
            let geometry = |shift: f64| json!({"type":"MultiLineString","coordinates":[[[37.+offset+shift,55.],[37.1+offset+shift,55.1]]]});
            let target_geometry = geometry(0.);
            let mut tracks = Vec::new();
            for (user, shift) in [(owner, 0.), (owner, 1.), (other, 2.)] {
                let created = track_editor::create_track(&pool, serde_json::from_value(json!({
                    "request_id":Uuid::new_v4(), "name":"Duplicate visibility regression", "geometry":geometry(shift),
                    "categories":["walking"], "waypoints":[]
                })).unwrap(), Some(user)).await.unwrap();
                tracks.push(created.id);
            }
            sqlx::query("UPDATE tracks SET is_public=false WHERE id=$1").bind(tracks[0]).execute(&*pool).await.unwrap();
            let app = Router::new().route("/api/tracks/{id}/geometry", put(handlers::update_track_geometry)).with_state(pool.clone());
            let mut results = Vec::new();
            for (user, track) in [(owner, tracks[1]), (other, tracks[2])] {
                let token = auth::create_access_token(&auth::TokenUser {user_id:user, email:"test@example.com".into(), name:"test".into(), nickname:None, avatar_url:None}).unwrap();
                let response = app.clone().oneshot(Request::builder().method("PUT")
                    .uri(format!("/api/tracks/{track}/geometry"))
                    .header("authorization", format!("Bearer {token}"))
                    .header("content-type", "application/json")
                    .body(Body::from(json!({"geometry":target_geometry,"waypoints":[]}).to_string())).unwrap()).await.unwrap();
                let status = response.status();
                let body:Value = serde_json::from_slice(&to_bytes(response.into_body(), 10000).await.unwrap()).unwrap();
                results.push((status, body));
            }
            sqlx::query("DELETE FROM tracks WHERE id=ANY($1)").bind(&tracks).execute(&*pool).await.unwrap();
            sqlx::query("DELETE FROM users WHERE user_id=ANY($1)").bind([owner,other]).execute(&*pool).await.unwrap();
            assert_eq!(results[0].0, StatusCode::CONFLICT, "{}", results[0].1);
            assert_eq!(results[1].0, StatusCode::CONFLICT, "{}", results[1].1);
            assert_eq!(results[0].1["existing_track_id"], tracks[0].to_string(), "owner must receive the accessible duplicate link");
            assert!(results[1].1["existing_track_id"].is_null(), "foreign private duplicate must not disclose its id: {}", results[1].1);
        },
    ).await;
}
