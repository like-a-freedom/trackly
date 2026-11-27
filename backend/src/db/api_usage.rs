use sqlx::PgPool;

/// Record API usage for elevation service
pub async fn record_api_usage(
    pool: &PgPool,
    service_name: &str,
    api_calls: u32,
) -> Result<(), sqlx::Error> {
    let today = chrono::Utc::now().date_naive();

    sqlx::query(
        r#"
        INSERT INTO elevation_api_usage (date, service_name, api_calls_count)
        VALUES ($1, $2, $3)
        ON CONFLICT (date, service_name)
        DO UPDATE SET api_calls_count = elevation_api_usage.api_calls_count + $3
        "#,
    )
    .bind(today)
    .bind(service_name)
    .bind(i32::try_from(api_calls).unwrap_or(i32::MAX))
    .execute(pool)
    .await?;

    Ok(())
}

/// Get today's API usage for a service
pub async fn get_today_api_usage(pool: &PgPool, service_name: &str) -> Result<i32, sqlx::Error> {
    let today = chrono::Utc::now().date_naive();

    let result = sqlx::query_scalar(
        r#"
        SELECT COALESCE(api_calls_count, 0)
        FROM elevation_api_usage
        WHERE date = $1 AND service_name = $2
        "#,
    )
    .bind(today)
    .bind(service_name)
    .fetch_optional(pool)
    .await?;

    Ok(result.unwrap_or(0))
}

/// Check if daily API limit is exceeded
pub async fn is_daily_limit_exceeded(
    pool: &PgPool,
    service_name: &str,
    daily_limit: u32,
) -> Result<bool, sqlx::Error> {
    let usage = get_today_api_usage(pool, service_name).await?;
    Ok(usage >= i32::try_from(daily_limit).unwrap_or(i32::MAX))
}

#[cfg(test)]
mod tests {
    #[tokio::test]
    #[ignore] // Requires database setup
    async fn test_track_api_usage_tracking() {
        let url =
            std::env::var("DATABASE_URL").expect("DATABASE_URL must be set for database tests");
        let pool = sqlx::PgPool::connect(&url)
            .await
            .expect("connect test database");
        let service = format!("integration-{}", uuid::Uuid::new_v4());
        assert_eq!(
            super::get_today_api_usage(&pool, &service)
                .await
                .expect("initial usage"),
            0
        );
        super::record_api_usage(&pool, &service, 2)
            .await
            .expect("record usage");
        super::record_api_usage(&pool, &service, 3)
            .await
            .expect("accumulate usage");
        let usage = super::get_today_api_usage(&pool, &service).await;
        let exceeded = super::is_daily_limit_exceeded(&pool, &service, 5).await;
        let under = super::is_daily_limit_exceeded(&pool, &service, 6).await;
        sqlx::query("DELETE FROM elevation_api_usage WHERE service_name=$1")
            .bind(&service)
            .execute(&pool)
            .await
            .expect("remove fixture");
        assert_eq!(usage.expect("read usage"), 5);
        assert!(exceeded.expect("limit reached"));
        assert!(!under.expect("below limit"));
    }
}
