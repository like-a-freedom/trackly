use axum::{
    Json, Router,
    body::{Body, to_bytes},
    http::Request,
    routing::{get, post},
};
use backend::{auth::OptionalAuthUser, handlers};
use sqlx::postgres::PgPoolOptions;
use std::sync::Arc;
use tower::ServiceExt;

#[tokio::test]
async fn disabled_auth_rejects_credentials_without_panicking_or_blocking_public_routes() {
    temp_env::async_with_vars(
        [
            ("GOOGLE_CLIENT_ID", None::<&str>),
            ("GOOGLE_CLIENT_SECRET", None),
            ("GOOGLE_REDIRECT_URI", None),
            ("JWT_SECRET", None),
        ],
        async {
            let pool = PgPoolOptions::new()
                .acquire_timeout(std::time::Duration::from_millis(10))
                .connect_lazy("postgres://invalid:invalid@127.0.0.1:1/invalid")
                .unwrap();
            let app = Router::new()
                .route(
                    "/public",
                    get(|user: OptionalAuthUser| async move {
                        Json(serde_json::json!({ "authenticated": user.user().is_some() }))
                    }),
                )
                .route("/api/account/me", get(handlers::get_current_user))
                .route("/api/auth/google", get(handlers::google_login))
                .route("/api/auth/google/callback", post(handlers::google_callback))
                .route("/api/auth/refresh", post(handlers::refresh_token))
                .route("/api/auth/logout", post(handlers::logout))
                .with_state(Arc::new(pool));
            let mut outcomes = Vec::new();
            for (header, credential) in [
                ("authorization", "Bearer stale-token"),
                ("cookie", "access_token=stale-token"),
            ] {
                for (path, expected) in [
                    ("/public", 200),
                    ("/api/account/me", 503),
                    ("/api/auth/logout", 204),
                ] {
                    let request = Request::builder()
                        .method(if path.ends_with("logout") {
                            "POST"
                        } else {
                            "GET"
                        })
                        .uri(path)
                        .header(header, credential)
                        .body(Body::empty())
                        .unwrap();
                    let router = app.clone();
                    let response = tokio::spawn(async move { router.oneshot(request).await }).await;
                    outcomes.push((format!("{path} with {header}"), expected, response));
                }
            }
            for (path, body) in [
                ("/api/auth/google", None),
                (
                    "/api/auth/google/callback",
                    Some(r#"{"code":"unused","state":"unused"}"#),
                ),
                ("/api/auth/refresh", Some("{}")),
            ] {
                let request = Request::builder()
                    .method(if body.is_some() { "POST" } else { "GET" })
                    .uri(path)
                    .header("content-type", "application/json")
                    .body(body.map(Body::from).unwrap_or_else(Body::empty))
                    .unwrap();
                let router = app.clone();
                let response = tokio::spawn(async move { router.oneshot(request).await }).await;
                outcomes.push((path.to_owned(), 500, response));
            }
            for (description, expected, outcome) in outcomes {
                let response = outcome
                    .unwrap_or_else(|error| panic!("{description} panicked: {error}"))
                    .unwrap();
                assert_eq!(response.status().as_u16(), expected, "{description}");
                if description.starts_with("/public") {
                    let body = to_bytes(response.into_body(), 1024).await.unwrap();
                    assert_eq!(
                        serde_json::from_slice::<serde_json::Value>(&body).unwrap(),
                        serde_json::json!({"authenticated": false})
                    );
                }
            }
        },
    )
    .await;
}
