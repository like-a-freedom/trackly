use axum::{Router, body::Body, http::Request, routing::get};
use std::sync::Arc;
use tower::ServiceExt;
#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn https_oauth_redirect_requires_secure_cookie_even_with_default_frontend_url() {
    temp_env::async_with_vars(
        [
            ("GOOGLE_CLIENT_ID", Some("test")),
            ("GOOGLE_CLIENT_SECRET", Some("test")),
            (
                "GOOGLE_REDIRECT_URI",
                Some("https://trackly.example/auth/callback"),
            ),
            ("JWT_SECRET", Some("01234567890123456789012345678901")),
            ("FRONTEND_BASE_URL", None),
        ],
        async {
            let pool = Arc::new(
                sqlx::PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
                    .await
                    .unwrap(),
            );
            let app = Router::new()
                .route("/login", get(backend::handlers::google_login))
                .with_state(pool.clone());
            let response = app
                .oneshot(
                    Request::builder()
                        .uri("/login")
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(response.status(), 200);
            let secure = response
                .headers()
                .get("set-cookie")
                .unwrap()
                .to_str()
                .unwrap()
                .contains("Secure");
            let body = axum::body::to_bytes(response.into_body(), 4096)
                .await
                .unwrap();
            let flow: serde_json::Value = serde_json::from_slice(&body).unwrap();
            backend::db::consume_oauth_flow(&pool, flow["state"].as_str().unwrap())
                .await
                .unwrap();
            assert!(
                secure,
                "HTTPS OAuth redirect requires a Secure binding cookie"
            );
        },
    )
    .await;
}
