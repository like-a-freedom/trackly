use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Request, StatusCode},
    routing::{post, put},
};
use backend::{auth, handlers};
use serde_json::{Value, json};
use sqlx::PgPool;
use std::sync::Arc;
use tower::ServiceExt;
use uuid::Uuid;

async fn send_json(
    app: &Router,
    user_id: Uuid,
    method: &str,
    path: &str,
    body: Value,
) -> (StatusCode, Value) {
    let token = auth::create_access_token(&auth::TokenUser {
        user_id,
        email: "test@example.com".into(),
        name: "test".into(),
        nickname: None,
        avatar_url: None,
    })
    .unwrap();
    let response = app
        .clone()
        .oneshot(
            Request::builder()
                .method(method)
                .uri(path)
                .header("authorization", format!("Bearer {token}"))
                .header("content-type", "application/json")
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status();
    let bytes = to_bytes(response.into_body(), 10_000).await.unwrap();
    (status, serde_json::from_slice(&bytes).unwrap())
}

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
            let app = Router::new()
                .route("/api/tracks/create", post(handlers::create_track_from_editor))
                .route("/api/tracks/{id}/geometry", put(handlers::update_track_geometry))
                .with_state(pool.clone());
            // Use identical JSON decoding for both requests. The second longitude
            // changes by one ULP if only the update goes through the HTTP parser.
            let lat = 55.0 + (owner.as_u128() % 10_000_000_000) as f64 / 1e12;
            let geometry = |shift: f64| json!({
                "type": "MultiLineString",
                "coordinates": [[[37.000000000005 + shift, lat], [37.100000000005004 + shift, lat + 0.1]]]
            });
            let target_geometry = geometry(0.);
            let mut tracks = Vec::new();
            for (user, shift) in [(owner, 0.), (owner, 1.), (other, 2.)] {
                let (status, body) = send_json(&app, user, "POST", "/api/tracks/create", json!({
                    "request_id": Uuid::new_v4(), "name": "Duplicate visibility regression",
                    "geometry": geometry(shift), "categories": ["walking"], "waypoints": []
                })).await;
                assert_eq!(status, StatusCode::CREATED, "{body}");
                tracks.push(serde_json::from_value::<Uuid>(body["id"].clone()).unwrap());
            }
            sqlx::query("UPDATE tracks SET is_public=false WHERE id=$1").bind(tracks[0]).execute(&*pool).await.unwrap();
            let mut results = Vec::new();
            for (user, track) in [(owner, tracks[1]), (other, tracks[2])] {
                let path = format!("/api/tracks/{track}/geometry");
                results.push(send_json(&app, user, "PUT", &path, json!({
                    "geometry": target_geometry, "waypoints": []
                })).await);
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
