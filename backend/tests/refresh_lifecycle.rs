use backend::{auth, db};
use std::sync::Arc;

async fn setup() -> (Arc<sqlx::PgPool>, uuid::Uuid) {
    let pool = Arc::new(
        sqlx::PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
            .await
            .unwrap(),
    );
    let suffix = uuid::Uuid::new_v4();
    let (user, _) = db::upsert_identity(
        &pool,
        backend::auth::config::GOOGLE_ISSUER,
        &auth::OAuthUser {
            google_sub: suffix.to_string(),
            email: format!("{suffix}@example.invalid"),
            email_verified: true,
            name: Some("Test".into()),
            given_name: None,
            family_name: None,
            picture: None,
        },
    )
    .await
    .unwrap();
    (pool, user.id)
}
fn env() -> [(&'static str, Option<&'static str>); 4] {
    [
        ("GOOGLE_CLIENT_ID", Some("test")),
        ("GOOGLE_CLIENT_SECRET", Some("test")),
        ("GOOGLE_REDIRECT_URI", Some("http://localhost/callback")),
        ("JWT_SECRET", Some("01234567890123456789012345678901")),
    ]
}
async fn cleanup(pool: &sqlx::PgPool, user: uuid::Uuid) {
    sqlx::query("DELETE FROM users WHERE user_id=$1")
        .bind(user)
        .execute(pool)
        .await
        .unwrap();
}

#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn concurrent_rotation_consumes_once_and_replay_revokes_the_winning_descendant() {
    temp_env::async_with_vars(env(), async {
        let (pool, user) = setup().await;
        let (plain, _) = auth::create_refresh_token(&pool, user, None).await.unwrap();
        let old = auth::validate_refresh_token(&pool, &plain).await.unwrap();
        let (a, b) = tokio::join!(
            auth::rotate_refresh_token(&pool, &old),
            auth::rotate_refresh_token(&pool, &old)
        );
        let successes = usize::from(a.is_ok()) + usize::from(b.is_ok());
        let winner = a.or(b);
        let revoked = match &winner {
            Ok(token) => auth::validate_refresh_token(&pool, token).await.is_err(),
            Err(_) => false,
        };
        cleanup(&pool, user).await;
        assert_eq!(successes, 1);
        assert!(revoked);
    })
    .await;
}

#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn absolute_family_deadline_survives_rotation_and_ancestor_cleanup() {
    temp_env::async_with_vars(env(), async {
    let (pool,user)=setup().await;
    let (plain,family)=auth::create_refresh_token(&pool,user,None).await.unwrap();
    let started=chrono::Utc::now()-chrono::Duration::days(29);
    sqlx::query("UPDATE user_refresh_tokens SET family_started_at=$1 WHERE family_id=$2").bind(started).bind(family).execute(&*pool).await.unwrap();
    let old=auth::validate_refresh_token(&pool,&plain).await.unwrap();
    let next=auth::rotate_refresh_token(&pool,&old).await.unwrap();
    sqlx::query("DELETE FROM user_refresh_tokens WHERE id=$1").bind(old.id).execute(&*pool).await.unwrap();
    let record=auth::validate_refresh_token(&pool,&next).await.unwrap();
    assert_eq!(record.family_started_at,old.family_started_at);
    assert!(record.expires_at <= record.family_started_at + chrono::Duration::seconds(auth::get_config().refresh_token_absolute_secs as i64));
    sqlx::query("UPDATE user_refresh_tokens SET family_started_at=NOW()-INTERVAL '31 days' WHERE family_id=$1").bind(family).execute(&*pool).await.unwrap();
    let expired=auth::validate_refresh_token(&pool,&next).await.is_err();
    let stale_rotation=auth::rotate_refresh_token(&pool,&record).await.is_err();
    cleanup(&pool,user).await;
    assert!(expired && stale_rotation);
 }).await;
}

#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn logout_and_logout_all_cannot_leave_a_concurrently_rotated_descendant_active() {
    temp_env::async_with_vars(env(), async {
        let (pool, user) = setup().await;
        for all in [false, true] {
            let (plain, _) = auth::create_refresh_token(&pool, user, None).await.unwrap();
            let old = auth::validate_refresh_token(&pool, &plain).await.unwrap();
            let logout = async {
                if all {
                    auth::revoke_all_user_tokens(&pool, user).await
                } else {
                    auth::revoke_refresh_token(&pool, &auth::hash_token(&plain)).await
                }
            };
            let (rotated, revoked) = tokio::join!(auth::rotate_refresh_token(&pool, &old), logout);
            revoked.unwrap();
            if let Ok(next) = rotated {
                assert!(auth::validate_refresh_token(&pool, &next).await.is_err());
            }
            let count: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM user_refresh_tokens WHERE user_id=$1 AND revoked_at IS NULL",
            )
            .bind(user)
            .fetch_one(&*pool)
            .await
            .unwrap();
            assert_eq!(count, 0);
        }
        // Also force logout to finish after validation but before rotation begins.
        let (plain, _) = auth::create_refresh_token(&pool, user, None).await.unwrap();
        let stale = auth::validate_refresh_token(&pool, &plain).await.unwrap();
        auth::revoke_refresh_token(&pool, &auth::hash_token(&plain))
            .await
            .unwrap();
        assert!(auth::rotate_refresh_token(&pool, &stale).await.is_err());
        cleanup(&pool, user).await;
    })
    .await;
}

#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn migration_preserves_legacy_sessions_and_backfills_earliest_surviving_family_time() {
    let pool = sqlx::PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
        .await
        .unwrap();
    let mut tx = pool.begin().await.unwrap();
    sqlx::raw_sql("CREATE TEMP TABLE user_refresh_tokens (family_id uuid, created_at timestamptz, revoked_at timestamptz) ON COMMIT DROP; INSERT INTO user_refresh_tokens VALUES ('00000000-0000-0000-0000-000000000001', NOW()-INTERVAL '10 days',NULL),('00000000-0000-0000-0000-000000000001',NOW()-INTERVAL '1 day',NULL)")
        .execute(&mut *tx).await.unwrap();
    sqlx::raw_sql(include_str!(
        "../migrations/20261225000000_refresh_family_lifetime.sql"
    ))
    .execute(&mut *tx)
    .await
    .unwrap();
    let matching:i64=sqlx::query_scalar("SELECT COUNT(*) FROM pg_temp.user_refresh_tokens WHERE family_started_at=(SELECT MIN(created_at) FROM pg_temp.user_refresh_tokens) AND revoked_at IS NULL").fetch_one(&mut *tx).await.unwrap();
    assert_eq!(matching, 2);
    tx.rollback().await.unwrap();
}

#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn account_deletion_waits_for_the_user_before_locking_refresh_tokens() {
    temp_env::async_with_vars(env(), async {
        let (pool, user) = setup().await;
        auth::create_refresh_token(&pool, user, None).await.unwrap();
        let mut rotation = pool.begin().await.unwrap();
        sqlx::query("SELECT user_id FROM users WHERE user_id = $1 FOR UPDATE")
            .bind(user).execute(&mut *rotation).await.unwrap();
        let deleting = pool.clone();
        let deletion = tokio::spawn(async move { db::delete_user_account(&deleting, user).await });
        // Wait for the actual lock dependency instead of relying on scheduling delays.
        tokio::time::timeout(std::time::Duration::from_secs(5), async {
            loop {
                let blocked: bool = sqlx::query_scalar(
                    "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid)))"
                ).fetch_one(&mut *rotation).await.unwrap();
                if blocked { break; }
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            }
        }).await.unwrap();
        let token = sqlx::query("SELECT id FROM user_refresh_tokens WHERE user_id = $1 FOR UPDATE NOWAIT")
            .bind(user).fetch_one(&mut *rotation).await;
        rotation.rollback().await.unwrap();
        deletion.await.unwrap().unwrap();
        token.expect("account deletion must follow the user → token lock order");
    }).await;
}

#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn refresh_delivers_json_and_only_the_cookie_contains_the_new_refresh_secret() {
    use axum::{
        Router,
        body::{Body, to_bytes},
        http::Request,
        routing::post,
    };
    use tower::ServiceExt;
    temp_env::async_with_vars(env(), async {
        let (pool, user) = setup().await;
        let (token, _) = auth::create_refresh_token(&pool, user, None).await.unwrap();
        let response = Router::new()
            .route("/refresh", post(backend::handlers::refresh_token))
            .with_state(pool.clone())
            .oneshot(
                Request::post("/refresh")
                    .header("Cookie", format!("refresh_token={token}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        cleanup(&pool, user).await;
        assert_eq!(response.status(), 200);
        assert_eq!(response.headers()["content-type"], "application/json");
        assert_eq!(response.headers()["cache-control"], "no-store");
        let cookie = response
            .headers()
            .get_all("set-cookie")
            .iter()
            .filter_map(|h| h.to_str().ok())
            .find(|v| v.starts_with("refresh_token="))
            .unwrap();
        assert!(
            cookie.contains("HttpOnly")
                && cookie.contains("Secure")
                && cookie.contains("SameSite=Strict")
        );
        let body: serde_json::Value =
            serde_json::from_slice(&to_bytes(response.into_body(), 65536).await.unwrap()).unwrap();
        assert!(body.get("access_token").is_some());
        assert!(body.get("expires_in").is_some());
        assert!(body.get("refresh_token").is_none());
    })
    .await;
}
