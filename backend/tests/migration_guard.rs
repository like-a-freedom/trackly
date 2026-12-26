use backend::migration_guard::{AppliedMigration, MIGRATOR, MigrationMode, validate_history};

#[test]
fn rejects_late_checksum_before_any_pending_migration() {
    let last = MIGRATOR.iter().last().unwrap();
    let applied = vec![AppliedMigration {
        version: last.version,
        checksum: vec![0],
        success: true,
    }];
    assert!(
        validate_history(&applied, false)
            .unwrap_err()
            .to_string()
            .contains("checksum")
    );
}

#[test]
fn rejects_unknown_and_dirty_history() {
    for row in [
        AppliedMigration {
            version: 1,
            checksum: vec![],
            success: true,
        },
        AppliedMigration {
            version: 1,
            checksum: vec![],
            success: false,
        },
    ] {
        assert!(validate_history(&[row], false).is_err());
    }
}

#[test]
fn check_allows_pending_but_verify_requires_current_schema() {
    assert!(validate_history(&[], false).is_ok());
    assert!(validate_history(&[], true).is_err());
    let applied = MIGRATOR
        .iter()
        .map(|m| AppliedMigration {
            version: m.version,
            checksum: m.checksum.to_vec(),
            success: true,
        })
        .collect::<Vec<_>>();
    assert!(validate_history(&applied, true).is_ok());
    let partial = &applied[..12];
    assert!(validate_history(partial, false).is_ok());
    let mut missing = applied;
    missing.remove(4);
    assert!(validate_history(&missing, false).is_err());
}

#[test]
fn mode_is_explicit_and_unknown_values_fail() {
    assert_eq!(MigrationMode::parse(None).unwrap(), MigrationMode::Auto);
    assert_eq!(
        MigrationMode::parse(Some("verify")).unwrap(),
        MigrationMode::Verify
    );
    assert!(MigrationMode::parse(Some("off")).is_err());
}

#[tokio::test]
#[ignore = "requires an isolated PostGIS DATABASE_URL"]
async fn database_preflight_never_writes_and_blocks_partial_apply() {
    use sqlx::postgres::PgPoolOptions;
    let url = std::env::var("DATABASE_URL").unwrap();
    let admin = PgPoolOptions::new().connect(&url).await.unwrap();
    let name = format!("guard_{}", uuid::Uuid::new_v4().simple());
    sqlx::query(sqlx::AssertSqlSafe(format!("CREATE DATABASE {name}")))
        .execute(&admin)
        .await
        .unwrap();
    let mut options = url.parse::<sqlx::postgres::PgConnectOptions>().unwrap();
    options = options.database(&name);
    let pool = PgPoolOptions::new().connect_with(options).await.unwrap();
    backend::migration_guard::check(&pool, false).await.unwrap();
    let exists: bool =
        sqlx::query_scalar("SELECT to_regclass('public._sqlx_migrations') IS NOT NULL")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert!(!exists, "check must not initialize a migration table");
    assert!(backend::migration_guard::check(&pool, true).await.is_err());
    sqlx::query("CREATE TABLE tracks (id INTEGER PRIMARY KEY)")
        .execute(&pool)
        .await
        .unwrap();
    for _ in 0..2 {
        let error = backend::migration_guard::check(&pool, false)
            .await
            .expect_err("an existing schema requires migration history");
        assert!(error.to_string().contains("history"));
        assert!(backend::migration_guard::apply(&pool).await.is_err());
        let exists: bool =
            sqlx::query_scalar("SELECT to_regclass('public._sqlx_migrations') IS NOT NULL")
                .fetch_one(&pool)
                .await
                .unwrap();
        if exists {
            let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM _sqlx_migrations")
                .fetch_one(&pool)
                .await
                .unwrap();
            assert_eq!(count, 0, "refusal must not add migration records");
        } else {
            sqlx::query("CREATE TABLE _sqlx_migrations (version BIGINT PRIMARY KEY, checksum BYTEA NOT NULL, success BOOLEAN NOT NULL)")
                .execute(&pool).await.unwrap();
        }
    }
    sqlx::query("DROP TABLE tracks")
        .execute(&pool)
        .await
        .unwrap();
    let late = MIGRATOR.iter().last().unwrap().version;
    sqlx::query("INSERT INTO _sqlx_migrations VALUES ($1,$2,true)")
        .bind(late)
        .bind(vec![0u8])
        .execute(&pool)
        .await
        .unwrap();
    assert!(backend::migration_guard::apply(&pool).await.is_err());
    let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM _sqlx_migrations")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(
        count, 1,
        "no pending earlier migrations may run before a checksum mismatch"
    );
    sqlx::query("DROP TABLE _sqlx_migrations")
        .execute(&pool)
        .await
        .unwrap();
    backend::migration_guard::apply(&pool).await.unwrap();
    backend::migration_guard::check(&pool, true).await.unwrap();
    backend::migration_guard::apply(&pool).await.unwrap();
    pool.close().await;
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP DATABASE {name}")))
        .execute(&admin)
        .await
        .unwrap();
}
