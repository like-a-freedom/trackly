//! Validate the complete migration history before schema changes.
use sqlx::{
    PgConnection, PgPool, Row,
    migrate::{Migrate, Migrator},
};
use std::collections::BTreeMap;

/// Migrations embedded in the running image.
pub static MIGRATOR: Migrator = sqlx::migrate!("./migrations");

/// Persisted SQLx history used by the compatibility check.
pub struct AppliedMigration {
    pub version: i64,
    pub checksum: Vec<u8>,
    pub success: bool,
}

/// Startup policy for schema changes.
#[derive(Debug, PartialEq, Eq)]
pub enum MigrationMode {
    Auto,
    Verify,
}

impl MigrationMode {
    /// Parse the configured policy, failing closed on unknown values.
    pub fn parse(value: Option<&str>) -> anyhow::Result<Self> {
        match value {
            None | Some("auto") => Ok(Self::Auto),
            Some("verify") => Ok(Self::Verify),
            Some(_) => anyhow::bail!("TRACKLY_MIGRATION_MODE must be auto or verify"),
        }
    }
}

/// Validate every historical checksum before considering pending migrations.
pub fn validate_history(applied: &[AppliedMigration], require_current: bool) -> anyhow::Result<()> {
    let expected: BTreeMap<_, _> = MIGRATOR
        .iter()
        .filter(|m| !m.migration_type.is_down_migration())
        .map(|m| (m.version, m))
        .collect();
    for row in applied {
        anyhow::ensure!(row.success, "migration {} is dirty", row.version);
        let migration = expected
            .get(&row.version)
            .ok_or_else(|| anyhow::anyhow!("migration {} is unknown to this image", row.version))?;
        anyhow::ensure!(
            migration.checksum.as_ref() == row.checksum,
            "migration {} checksum differs",
            row.version
        );
    }
    anyhow::ensure!(
        expected
            .keys()
            .take(applied.len())
            .copied()
            .eq(applied.iter().map(|m| m.version)),
        "SQLx history has gaps"
    );
    if require_current {
        anyhow::ensure!(
            expected.len() == applied.len(),
            "pending migrations require backend --migrate"
        );
    }
    Ok(())
}

async fn inspect(connection: &mut PgConnection, require_current: bool) -> anyhow::Result<()> {
    let exists: bool =
        sqlx::query_scalar("SELECT to_regclass('public._sqlx_migrations') IS NOT NULL")
            .fetch_one(&mut *connection)
            .await?;
    let rows = if exists {
        sqlx::query(
            "SELECT version, checksum, success FROM public._sqlx_migrations ORDER BY version",
        )
        .fetch_all(&mut *connection)
        .await?
    } else {
        Vec::new()
    };
    if rows.is_empty() {
        let has_tracks: bool =
            sqlx::query_scalar("SELECT to_regclass('public.tracks') IS NOT NULL")
                .fetch_one(&mut *connection)
                .await?;
        anyhow::ensure!(
            !has_tracks,
            "existing tracks schema has no SQLx migration history"
        );
    }
    let applied = rows
        .into_iter()
        .map(|row| {
            Ok(AppliedMigration {
                version: row.try_get("version")?,
                checksum: row.try_get("checksum")?,
                success: row.try_get("success")?,
            })
        })
        .collect::<Result<Vec<_>, sqlx::Error>>()?;
    validate_history(&applied, require_current)
}

/// Inspect without creating SQLx metadata or modifying the database.
pub async fn check(pool: &PgPool, require_current: bool) -> anyhow::Result<()> {
    inspect(&mut *pool.acquire().await?, require_current).await
}

/// Validate and apply while holding the same advisory lock as SQLx.
pub async fn apply(pool: &PgPool) -> anyhow::Result<()> {
    let mut connection = pool.acquire().await?;
    connection.lock().await?;
    let result: anyhow::Result<()> = async {
        inspect(&mut connection, false).await?;
        let mut migrator = Migrator::with_migrations(MIGRATOR.iter().cloned().collect());
        migrator.set_locking(false);
        migrator.run_direct(None, &mut *connection, false).await?;
        Ok(())
    }
    .await;
    let unlock = connection.unlock().await;
    result?;
    unlock?;
    Ok(())
}
