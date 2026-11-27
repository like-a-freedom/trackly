use axum::{
    Router,
    body::{Body, to_bytes},
    http::Request,
    routing::{patch, post},
};
use backend::{auth, db, handlers};
use serde_json::{Value, json};
use sqlx::PgPool;
use std::sync::Arc;
use tower::ServiceExt;
use uuid::Uuid;
#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn account_can_create_and_edit_place_without_anonymous_session() {
    temp_env::async_with_vars(
        [
            ("GOOGLE_CLIENT_ID", Some("test")),
            ("GOOGLE_CLIENT_SECRET", Some("test")),
            ("GOOGLE_REDIRECT_URI", Some("http://localhost/callback")),
            (
                "JWT_SECRET",
                Some("test-secret-at-least-thirty-two-bytes-long"),
            ),
        ],
        async {
            let pool = Arc::new(
                PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
                    .await
                    .unwrap(),
            );
            let user = Uuid::new_v4();
            sqlx::query("INSERT INTO users(user_id,google_sub,email) VALUES($1,$2,$2)")
                .bind(user)
                .bind(user.to_string())
                .execute(&*pool)
                .await
                .unwrap();
            let token = auth::create_access_token(&auth::TokenUser {
                user_id: user,
                email: "test@example.com".into(),
                name: "test".into(),
                nickname: None,
                avatar_url: None,
            })
            .unwrap();
            let app = Router::new()
                .route("/pois", post(handlers::create_poi))
                .route("/pois/{id}", patch(handlers::update_poi))
                .with_state(pool.clone());
            let response = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method("POST")
                        .uri("/pois")
                        .header("authorization", format!("Bearer {token}"))
                        .header("content-type", "application/json")
                        .body(Body::from(
                            json!({"name":format!("account-{user}"),"lat":55,"lon":37}).to_string(),
                        ))
                        .unwrap(),
                )
                .await
                .unwrap();
            let status = response.status();
            let body: Value =
                serde_json::from_slice(&to_bytes(response.into_body(), 10000).await.unwrap())
                    .unwrap();
            let mut edit_status = None;
            if let Some(id) = body["id"].as_i64() {
                let response = app
                    .oneshot(
                        Request::builder()
                            .method("PATCH")
                            .uri(format!("/pois/{id}"))
                            .header("authorization", format!("Bearer {token}"))
                            .header("content-type", "application/json")
                            .body(Body::from(json!({"name":"edited"}).to_string()))
                            .unwrap(),
                    )
                    .await
                    .unwrap();
                edit_status = Some(response.status());
                db::delete(&pool, id as i32).await.unwrap();
            }
            sqlx::query("DELETE FROM users WHERE user_id=$1")
                .bind(user)
                .execute(&*pool)
                .await
                .unwrap();
            assert!(status.is_success(), "create status={status} {body}");
            assert!(edit_status.unwrap().is_success());
        },
    )
    .await;
}
