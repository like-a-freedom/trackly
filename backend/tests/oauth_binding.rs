use axum::{Router, body::Body, http::Request, routing::post};
use backend::handlers::google_callback;
use sqlx::postgres::PgPoolOptions;
use std::sync::Arc;
use tower::ServiceExt;
#[tokio::test]
async fn callback_without_a_server_bound_login_is_rejected_before_database_or_google_access() {
    temp_env::async_with_vars(auth_env(), async {
        let pool = PgPoolOptions::new()
            .acquire_timeout(std::time::Duration::from_millis(10))
            .connect_lazy("postgres://invalid:invalid@127.0.0.1:1/invalid")
            .unwrap();
        let app = Router::new()
            .route("/callback", post(google_callback))
            .with_state(Arc::new(pool));
        let response = app
            .oneshot(
                Request::builder()
                    .uri("/callback")
                    .method("POST")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"code":"untrusted","state":"untrusted","pkce_verifier":"untrusted"}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), 400);
    })
    .await;
}

fn auth_env() -> [(&'static str, Option<&'static str>); 5] {
    [
        ("GOOGLE_CLIENT_ID", Some("test")),
        ("GOOGLE_CLIENT_SECRET", Some("test")),
        ("GOOGLE_REDIRECT_URI", Some("http://localhost/callback")),
        ("JWT_SECRET", Some("01234567890123456789012345678901")),
        ("FRONTEND_BASE_URL", Some("https://trackly.test")),
    ]
}

#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn login_binds_state_to_a_cookie_and_rejects_mismatch_replay_and_expiration() {
    temp_env::async_with_vars(auth_env(), async {
        let pool = Arc::new(
            sqlx::PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
                .await
                .unwrap(),
        );
        let app = Router::new()
            .route(
                "/login",
                axum::routing::get(backend::handlers::google_login),
            )
            .route("/callback", post(google_callback))
            .with_state(pool.clone());
        let response = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/login")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), 200);
        let cookie = response
            .headers()
            .get("set-cookie")
            .unwrap()
            .to_str()
            .unwrap()
            .to_owned();
        assert!(
            cookie.contains("HttpOnly")
                && cookie.contains("SameSite=Lax")
                && cookie.contains("Secure")
        );
        let cookie_pair = cookie.split(';').next().unwrap().to_owned();
        let bytes = axum::body::to_bytes(response.into_body(), 4096)
            .await
            .unwrap();
        let flow: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert!(flow.get("pkce_verifier").is_none());
        let state = flow["state"].as_str().unwrap();
        let callback = |state: &str, cookie: &str| {
            Request::builder()
                .uri("/callback")
                .method("POST")
                .header("content-type", "application/json")
                .header("cookie", cookie)
                .body(Body::from(
                    serde_json::json!({"code":"unused","state":state}).to_string(),
                ))
                .unwrap()
        };
        let mismatch = app
            .clone()
            .oneshot(callback("wrong", &cookie_pair))
            .await
            .unwrap();
        assert_eq!(mismatch.status(), 400);
        assert!(
            mismatch
                .headers()
                .get("set-cookie")
                .unwrap()
                .to_str()
                .unwrap()
                .contains("Max-Age=0")
        );
        assert!(backend::db::consume_oauth_flow(&pool, state).await.unwrap());
        let replay = app
            .clone()
            .oneshot(callback(state, &cookie_pair))
            .await
            .unwrap();
        assert_eq!(replay.status(), 400);
        backend::db::register_oauth_flow(&pool, state)
            .await
            .unwrap();
        sqlx::query(
            "UPDATE oauth_login_flows SET expires_at=NOW()-INTERVAL '1 second' WHERE state=$1",
        )
        .bind(state)
        .execute(&*pool)
        .await
        .unwrap();
        let expired = app
            .clone()
            .oneshot(callback(state, &cookie_pair))
            .await
            .unwrap();
        assert_eq!(expired.status(), 400);
        let tampered = app
            .oneshot(callback(state, "oauth_flow=not-signed"))
            .await
            .unwrap();
        assert_eq!(tampered.status(), 400);
        sqlx::query("DELETE FROM oauth_login_flows WHERE state=$1")
            .bind(state)
            .execute(&*pool)
            .await
            .unwrap();
    })
    .await;
}
