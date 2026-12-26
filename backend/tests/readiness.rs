use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Request, StatusCode},
    routing::get,
};
use sqlx::postgres::PgPoolOptions;
use std::sync::Arc;
use tower::ServiceExt;

#[tokio::test]
async fn health_fails_when_main_process_database_is_unavailable() {
    let pool = PgPoolOptions::new()
        .acquire_timeout(std::time::Duration::from_millis(50))
        .connect_lazy("postgres://fixture:fixture@127.0.0.1:1/fixture")
        .unwrap();
    let app = Router::new()
        .route("/health", get(backend::handlers::health))
        .with_state(Arc::new(pool));
    let response = app
        .oneshot(
            Request::builder()
                .uri("/health")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert!(
        !String::from_utf8_lossy(&to_bytes(response.into_body(), 1024).await.unwrap())
            .contains("fixture")
    );
}

#[test]
fn unknown_cli_is_rejected_before_connection_or_migrations() {
    let output = std::process::Command::new(env!("CARGO_BIN_EXE_backend"))
        .arg("--check-migration")
        .env(
            "DATABASE_URL",
            "postgres://fixture:fixture@127.0.0.1:1/fixture",
        )
        .output()
        .unwrap();
    assert!(!output.status.success());
    assert!(String::from_utf8_lossy(&output.stderr).contains("Unknown argument"));
}
