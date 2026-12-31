use axum::{
    Router,
    extract::DefaultBodyLimit,
    http::{HeaderValue, Method, header},
    routing::{get, post},
};
use backend::{handlers, logging, metrics, services};
use mimalloc::MiMalloc;
use sqlx::postgres::PgPoolOptions;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use tower_http::cors::CorsLayer;
use tower_http::services::ServeDir;
use tracing::info;

#[global_allocator]
static GLOBAL: MiMalloc = MiMalloc;

#[tokio::main]
async fn main() {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    if let Some(argument) = arguments.iter().find(|argument| {
        !matches!(
            argument.as_str(),
            "--health-check" | "--check-migrations" | "--migrate"
        )
    }) {
        eprintln!("Unknown argument: {argument}");
        std::process::exit(1);
    }
    if arguments.len() > 1 {
        eprintln!("Use only one command flag");
        std::process::exit(1);
    }
    let command = arguments.first().map(String::as_str);
    // Load environment variables from `.env` during local development
    // dotenvy will silently ignore if no .env file exists.
    dotenvy::dotenv().ok();

    // The container healthcheck runs `/app/backend --health-check`. Without
    // this branch the flag was ignored and the probe booted a second full
    // server, which then failed to bind :8080 and reported the container
    // unhealthy even though the real server was serving fine.
    if command == Some("--health-check") {
        std::process::exit(run_health_check().await);
    }

    logging::init();

    // Log whether authentication is configured (helpful in local dev)
    info!(auth_configured = %backend::auth::is_auth_configured(), "auth configuration status");

    let db_url = std::env::var("DATABASE_URL").expect("DATABASE_URL must be set");

    let max_body_size = std::env::var("MAX_HTTP_BODY_SIZE")
        .ok()
        .and_then(|s| s.parse::<usize>().ok())
        .unwrap_or(50 * 1024 * 1024); // Default 50MB

    let max_connections = std::env::var("DATABASE_MAX_CONNECTIONS")
        .ok()
        .and_then(|s| s.parse::<u32>().ok())
        .unwrap_or(5);

    let pool = Arc::new(
        PgPoolOptions::new()
            .max_connections(max_connections)
            .connect(&db_url)
            .await
            .expect("DB connect"),
    );

    let policy = backend::migration_guard::MigrationMode::parse(
        std::env::var("TRACKLY_MIGRATION_MODE").ok().as_deref(),
    )
    .unwrap_or_else(|error| {
        eprintln!("{error}");
        std::process::exit(1);
    });
    let check_only = command == Some("--check-migrations");
    let migrate_only = command == Some("--migrate");
    let result = if check_only {
        backend::migration_guard::check(&pool, false).await
    } else if migrate_only || policy == backend::migration_guard::MigrationMode::Auto {
        backend::migration_guard::apply(&pool).await
    } else {
        backend::migration_guard::check(&pool, true).await
    };
    if let Err(error) = result {
        eprintln!("Migration compatibility check failed: {error}");
        std::process::exit(1);
    }
    if check_only || migrate_only {
        println!("migration compatibility check passed");
        return;
    }
    info!("database migrations finished");
    metrics::set_db_pool(Arc::clone(&pool), max_connections as i64);
    metrics::initialize_metrics_baseline();
    services::enrichment_queue::init_enrichment_queue(Arc::clone(&pool));

    // CORS configuration
    let cors_allowed_origins = std::env::var("CORS_ALLOWED_ORIGINS")
        .unwrap_or_else(|_| "http://localhost:5173,http://localhost:81".to_string());

    let allowed_origins: Vec<HeaderValue> = cors_allowed_origins
        .split(',')
        .filter_map(|origin| origin.trim().parse().ok())
        .collect();

    let cors = CorsLayer::new()
        .allow_origin(allowed_origins)
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::PATCH,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([
            header::AUTHORIZATION,
            header::CONTENT_TYPE,
            header::ACCEPT,
            // Anonymous session id sent by the frontend so read-only endpoints
            // (view / search / export) can attribute engagement heartbeats.
            header::HeaderName::from_static("x-session-id"),
        ])
        .allow_credentials(true)
        .max_age(std::time::Duration::from_hours(1));

    info!(
        cors_origins = %cors_allowed_origins,
        "CORS configured"
    );

    let graph_dir = std::env::var("FAST_PATHS_GRAPH_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("data/graphs"));

    let editor_enabled = std::env::var("FEATURE_EDITOR")
        .ok()
        .is_none_or(|value| value != "false");
    let debug_enabled = std::env::var("DEBUG_ENDPOINTS")
        .ok()
        .is_some_and(|value| value == "true");

    let mut app = Router::new()
        .route("/health", get(handlers::health))
        .route("/api/feature-flags", get(handlers::get_feature_flags))
        .route("/metrics", get(metrics::serve_metrics))
        .nest_service("/graphs", ServeDir::new(graph_dir))
        .route("/api/tracks/upload", post(handlers::upload_track))
        .route("/api/tracks", get(handlers::list_tracks_geojson))
        .route("/api/tracks/heatmap", get(handlers::list_tracks_heatmap))
        .route("/api/tracks/search", get(handlers::search_tracks))
        .route("/api/tracks/{id}", get(handlers::get_track))
        .route(
            "/api/tracks/{id}/simplified",
            get(handlers::get_track_simplified),
        )
        .route(
            "/api/tracks/simplify-preview",
            post(handlers::simplify_track_preview),
        )
        .route(
            "/api/tracks/{id}/description",
            axum::routing::patch(handlers::update_track_description),
        )
        .route(
            "/api/tracks/{id}/name",
            axum::routing::patch(handlers::update_track_name),
        )
        .route(
            "/api/tracks/{id}/categories",
            axum::routing::patch(handlers::update_track_categories),
        )
        .route(
            "/api/tracks/{id}/distance-markers",
            axum::routing::patch(handlers::update_track_distance_markers),
        )
        .route("/api/tracks/{id}/export", get(handlers::export_track))
        .route(
            "/api/tracks/{id}/enrich-elevation",
            post(handlers::enrich_elevation),
        )
        .route("/api/elevation/preview", post(handlers::preview_elevation))
        .route(
            "/api/tracks/{id}/slope-profile",
            get(handlers::get_track_slope_profile),
        )
        .route(
            "/api/tracks/{id}/recalculate-slopes",
            post(handlers::recalculate_track_slopes),
        )
        .route(
            "/api/tracks/{id}",
            axum::routing::delete(handlers::delete_track),
        );

    // Editor routes are part of the FEATURE_EDITOR surface: registering them
    // unconditionally while the UI was disabled made them reachable anyway.
    if editor_enabled {
        app = app
            .route(
                "/api/tracks/create",
                post(handlers::create_track_from_editor),
            )
            .route(
                "/api/tracks/{id}/geometry",
                axum::routing::put(handlers::update_track_geometry),
            )
            .route(
                "/api/tracks/{id}/duplicate",
                post(handlers::duplicate_track),
            )
            .route("/api/tracks/{id}/publish", post(handlers::publish_track));
    }

    app = app
        .route(
            "/observability/map-interactions",
            post(handlers::record_map_interaction),
        )
        // POI routes
        .route(
            "/api/pois",
            get(handlers::get_pois).post(handlers::create_poi),
        )
        .route(
            "/api/pois/{id}",
            get(handlers::get_poi)
                .patch(handlers::update_poi)
                .delete(handlers::delete_poi),
        )
        .route("/api/tracks/{track_id}/pois", get(handlers::get_track_pois))
        .route(
            "/api/tracks/{track_id}/pois/{poi_id}",
            axum::routing::delete(handlers::unlink_track_poi),
        )
        // Auth routes
        .route("/api/auth/oidc/login", get(handlers::oidc_login))
        .route("/api/auth/oidc/callback", post(handlers::oidc_callback))
        .route("/api/auth/google/login", get(handlers::google_login))
        .route("/api/auth/google/callback", post(handlers::google_callback))
        .route("/api/auth/refresh", post(handlers::refresh_token))
        .route("/api/auth/logout", post(handlers::logout))
        .route("/api/auth/logout-all", post(handlers::logout_all))
        .route(
            "/api/auth/me/nickname",
            axum::routing::patch(handlers::update_nickname),
        )
        .route(
            "/api/account/profile",
            axum::routing::patch(handlers::update_profile),
        )
        .route(
            "/api/auth/migrate-session-tracks",
            post(handlers::migrate_session_tracks),
        )
        // Account routes
        .route(
            "/api/account",
            axum::routing::delete(handlers::delete_account),
        )
        .route("/api/account/me", get(handlers::get_current_user))
        .route("/api/account/tracks", get(handlers::list_account_tracks))
        .route(
            "/api/account/tracks/bulk",
            axum::routing::delete(handlers::bulk_delete_tracks),
        )
        .route(
            "/api/account/tracks/bulk/visibility",
            axum::routing::patch(handlers::bulk_toggle_visibility),
        )
        // Track visibility route
        .route(
            "/api/tracks/{id}/visibility",
            axum::routing::patch(handlers::update_track_visibility),
        )
        .route("/sitemap.xml", get(handlers::sitemap));

    // Debug endpoints are opt-in; a static OK handler should not be exposed
    // in normal deployments.
    if debug_enabled {
        app = app.route(
            "/debug/background_task",
            get(handlers::debug_background_task),
        );
    }

    let app = app
        .layer(DefaultBodyLimit::max(max_body_size))
        .layer(metrics::HttpMetricsLayer::new())
        .layer(cors)
        .with_state(pool);
    // 12-factor: bind address comes from the environment, not from source.
    // Invalid values abort at startup with a clear message instead of panicking
    // mid-serve.
    let host = std::env::var("HOST").unwrap_or_else(|_| "0.0.0.0".to_string());
    let port = std::env::var("PORT")
        .ok()
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(8080);
    let addr: SocketAddr = match format!("{host}:{port}").parse() {
        Ok(addr) => addr,
        Err(e) => {
            eprintln!("Invalid bind address from HOST/PORT ({host}:{port}): {e}");
            std::process::exit(1);
        }
    };
    info!(address = %addr, "listening");
    info!(
        max_body_bytes = max_body_size,
        max_body_mb = max_body_size / (1024 * 1024),
        "configured http body size limit"
    );
    let listener = match tokio::net::TcpListener::bind(addr).await {
        Ok(l) => l,
        Err(e) => {
            eprintln!("Failed to bind to address {addr}: {e}");
            std::process::exit(1);
        }
    };

    if let Err(e) = axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await
    {
        eprintln!("Server error: {e}");
        std::process::exit(1);
    }
}

/// Probe the HTTP listener that starts only after successful migration checks.
async fn run_health_check() -> i32 {
    let host = std::env::var("HOST").unwrap_or_else(|_| "0.0.0.0".into());
    let host = match host.as_str() {
        "0.0.0.0" => "127.0.0.1",
        "::" | "[::]" => "[::1]",
        value => value,
    };
    let port = std::env::var("PORT").unwrap_or_else(|_| "8080".into());
    let url = format!("http://{host}:{port}/health");
    if probe_health(&url).await { 0 } else { 1 }
}

async fn probe_health(url: &str) -> bool {
    let Ok(client) = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(5))
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy()
        .build()
    else {
        return false;
    };
    match client.get(url).send().await {
        Ok(response) if response.status().is_success() => {
            response.text().await.is_ok_and(|body| body == "ok")
        }
        _ => false,
    }
}

#[cfg(test)]
mod health_check_tests {
    use super::*;
    #[tokio::test]
    async fn absent_listener_is_unhealthy() {
        assert!(!probe_health("http://127.0.0.1:1/health").await);
    }
    #[tokio::test]
    async fn running_http_process_is_healthy() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let task = tokio::spawn(async move {
            axum::serve(
                listener,
                Router::new().route("/health", get(|| async { "ok" })),
            )
            .await
            .unwrap();
        });
        assert!(probe_health(&format!("http://{addr}/health")).await);
        task.abort();
    }
}
