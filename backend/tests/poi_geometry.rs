use backend::{db, models::CreatePoiRequest};
use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn created_poi_retains_its_coordinates_when_read() {
    let pool = PgPool::connect(&std::env::var("DATABASE_URL").expect("DATABASE_URL required"))
        .await
        .expect("PostGIS connection");
    let name = format!("geometry fixture {}", Uuid::new_v4());
    let poi = db::create(
        &pool,
        &CreatePoiRequest {
            name,
            description: None,
            category: None,
            elevation: None,
            lon: 37.1,
            lat: 55.2,
            session_id: None,
        },
    )
    .await
    .expect("create POI");
    let read = db::get(&pool, poi.id)
        .await
        .expect("read POI")
        .expect("POI exists");
    db::delete(&pool, poi.id).await.expect("remove fixture");
    assert_eq!(read.geom, json!({"type":"Point","coordinates":[37.1,55.2]}));
}
