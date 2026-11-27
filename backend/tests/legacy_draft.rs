use axum::{Router, body::Body, http::Request, routing::post};
use backend::handlers;
use sqlx::PgPool;
use std::sync::Arc;
use tower::ServiceExt;
use uuid::Uuid;

#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn owner_can_publish_a_legacy_draft_but_other_sessions_cannot() {
    let pool = Arc::new(
        PgPool::connect(&std::env::var("DATABASE_URL").expect("DATABASE_URL"))
            .await
            .expect("PostGIS"),
    );
    let session = Uuid::new_v4();
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO sessions(id) VALUES ($1)")
        .bind(session)
        .execute(&*pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO tracks(id,name,categories,geom,length_km,hash,session_id,is_public,is_draft) VALUES($1,'legacy draft',ARRAY['walking'],ST_GeomFromText('LINESTRING(37 55,38 56)',4326),1,$2,$3,false,true)")
        .bind(id).bind(id.to_string()).bind(session).execute(&*pool).await.unwrap();
    let app = Router::new()
        .route("/tracks/{id}/publish", post(handlers::publish_track))
        .with_state(pool.clone());
    let request = |owner: Uuid| {
        Request::post(format!("/tracks/{id}/publish"))
            .header("x-session-id", owner.to_string())
            .body(Body::empty())
            .unwrap()
    };
    let rejected = app.clone().oneshot(request(Uuid::new_v4())).await.unwrap();
    let before = backend::db::get_track_visibility(&pool, id)
        .await
        .unwrap()
        .unwrap();
    let accepted = app.oneshot(request(session)).await.unwrap();
    let after = backend::db::get_track_visibility(&pool, id)
        .await
        .unwrap()
        .unwrap();
    sqlx::query("DELETE FROM tracks WHERE id=$1")
        .bind(id)
        .execute(&*pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM sessions WHERE id=$1")
        .bind(session)
        .execute(&*pool)
        .await
        .unwrap();
    assert_eq!(rejected.status(), 403);
    assert!(!before.is_public);
    assert_eq!(accepted.status(), 200);
    assert!(after.is_public);
}
