use sqlx::PgPool;
/// Register a short-lived OAuth flow, pruning expired initiations.
pub async fn register_oauth_flow(pool: &PgPool, state: &str) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM oauth_login_flows WHERE expires_at <= NOW()")
        .execute(pool)
        .await?;
    sqlx::query(
        "INSERT INTO oauth_login_flows(state,expires_at) VALUES($1,NOW()+INTERVAL '10 minutes')",
    )
    .bind(state)
    .execute(pool)
    .await?;
    Ok(())
}
/// Consume a flow exactly once, including when its subsequent token exchange fails.
pub async fn consume_oauth_flow(pool: &PgPool, state: &str) -> Result<bool, sqlx::Error> {
    let result = sqlx::query("DELETE FROM oauth_login_flows WHERE state=$1 AND expires_at>NOW()")
        .bind(state)
        .execute(pool)
        .await?;
    Ok(result.rows_affected() == 1)
}
