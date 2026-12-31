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
        assert_eq!(response.headers()["cache-control"], "no-store");
    })
    .await;
}

#[tokio::test]
async fn malformed_callback_clears_the_flow_cookie_and_cannot_be_cached() {
    temp_env::async_with_vars(auth_env(), async {
        let pool = PgPoolOptions::new()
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
                    .body(Body::from("invalid-json"))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), 400);
        assert_eq!(response.headers()["cache-control"], "no-store");
        assert!(
            response.headers()["set-cookie"]
                .to_str()
                .unwrap()
                .contains("Max-Age=0")
        );
    })
    .await;
}

fn auth_env() -> [(&'static str, Option<&'static str>); 9] {
    [
        ("OIDC_ISSUER", Some("https://id.example.org/auth/v1")),
        ("OIDC_CLIENT_ID", Some("trackly")),
        ("OIDC_CLIENT_SECRET", Some("private-fixture")),
        (
            "OIDC_REDIRECT_URI",
            Some("https://trackly.test/auth/oidc/callback"),
        ),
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
        assert_eq!(response.headers()["cache-control"], "no-store");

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
        let url = reqwest::Url::parse(flow["authorization_url"].as_str().unwrap()).unwrap();
        let params: std::collections::HashMap<_, _> = url.query_pairs().collect();
        assert!(params.get("nonce").is_some_and(|nonce| !nonce.is_empty()));
        assert_eq!(params.get("code_challenge_method").unwrap(), "S256");
        let mut validation = jsonwebtoken::Validation::new(jsonwebtoken::Algorithm::HS256);
        validation.set_audience(&["trackly-oauth"]);
        let binding = jsonwebtoken::decode::<serde_json::Value>(
            cookie_pair.strip_prefix("oauth_flow=").unwrap(),
            &jsonwebtoken::DecodingKey::from_secret(b"01234567890123456789012345678901").unwrap(),
            &validation,
        )
        .unwrap()
        .claims;
        assert_eq!(binding["nonce"].as_str().unwrap(), params["nonce"]);
        assert_ne!(params["nonce"], params["state"]);
        let verifier = oauth2::PkceCodeVerifier::new(binding["verifier"].as_str().unwrap().into());
        let expected = oauth2::PkceCodeChallenge::from_code_verifier_sha256(&verifier);
        assert_eq!(params["code_challenge"], expected.as_str());
        assert!(flow.get("nonce").is_none());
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
        let wrong_provider = Router::new()
            .route("/callback", post(backend::handlers::oidc_callback))
            .with_state(pool.clone())
            .oneshot(callback(state, &cookie_pair))
            .await
            .unwrap();
        assert_eq!(wrong_provider.status(), 400);
        assert!(
            wrong_provider.headers()["set-cookie"]
                .to_str()
                .unwrap()
                .contains("Path=/api/auth/oidc")
        );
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

#[tokio::test]
async fn refresh_without_cookie_has_no_store_headers() {
    temp_env::async_with_vars(auth_env(), async {
        let pool = PgPoolOptions::new()
            .connect_lazy("postgres://invalid:invalid@127.0.0.1:1/invalid")
            .unwrap();
        let app = Router::new()
            .route("/refresh", post(backend::handlers::refresh_token))
            .with_state(Arc::new(pool));
        let response = app
            .oneshot(
                Request::builder()
                    .uri("/refresh")
                    .method("POST")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), 204);
        assert_eq!(response.headers()["cache-control"], "no-store");
    })
    .await;
}

#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn oauth_state_is_consumed_atomically_under_concurrent_callbacks() {
    let pool = sqlx::PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
        .await
        .unwrap();
    let state = uuid::Uuid::new_v4().to_string();
    backend::db::register_oauth_flow(&pool, &state)
        .await
        .unwrap();
    let (first, second) = tokio::join!(
        backend::db::consume_oauth_flow(&pool, &state),
        backend::db::consume_oauth_flow(&pool, &state)
    );
    assert_ne!(first.unwrap(), second.unwrap());
}

#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn account_identity_is_google_subject_and_never_automatically_linked_by_email() {
    let pool = Arc::new(
        sqlx::PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
            .await
            .unwrap(),
    );
    let suffix = uuid::Uuid::new_v4();
    let mut identity = backend::auth::OAuthUser {
        google_sub: format!("oidc-{suffix}"),
        email: format!("oidc-{suffix}@example.invalid"),
        email_verified: true,
        name: None,
        given_name: None,
        family_name: None,
        picture: None,
    };
    let (created, is_new) =
        backend::db::upsert_identity(&pool, backend::auth::config::GOOGLE_ISSUER, &identity)
            .await
            .unwrap();
    assert!(is_new);
    identity.email = format!("oidc-updated-{suffix}@example.invalid");
    let (updated, is_new) =
        backend::db::upsert_identity(&pool, backend::auth::config::GOOGLE_ISSUER, &identity)
            .await
            .unwrap();
    assert!(!is_new);
    assert_eq!(created.id, updated.id);
    assert_eq!(updated.email, identity.email);
    let (other, new) =
        backend::db::upsert_identity(&pool, "https://id.example.org/auth/v1", &identity)
            .await
            .unwrap();
    assert!(new);
    assert_ne!(other.id, created.id);
    let (same_google, is_new) =
        backend::db::upsert_identity(&pool, backend::auth::config::GOOGLE_ISSUER, &identity)
            .await
            .unwrap();
    assert!(!is_new);
    assert_eq!(same_google.id, created.id);
    sqlx::query("DELETE FROM users WHERE user_id=$1")
        .bind(other.id)
        .execute(&*pool)
        .await
        .unwrap();
    identity.google_sub = format!("different-{suffix}");
    let cannot_link =
        backend::db::upsert_identity(&pool, backend::auth::config::GOOGLE_ISSUER, &identity).await;
    sqlx::query("DELETE FROM users WHERE user_id=$1")
        .bind(created.id)
        .execute(&*pool)
        .await
        .unwrap();
    assert!(cannot_link.is_err());
}

#[tokio::test]
async fn flags_expose_only_public_provider_metadata() {
    temp_env::async_with_vars(auth_env(), async {
        let flags = serde_json::to_value(backend::handlers::get_feature_flags().await.0).unwrap();
        assert_eq!(flags["google"], true);
        assert_eq!(flags["auth"], true);
        assert_eq!(flags["oidc"]["issuer"], "https://id.example.org/auth/v1");
        assert_eq!(flags["oidc"].as_object().unwrap().len(), 2);
        assert!(!flags.to_string().contains("private-fixture"));
    })
    .await;
}
