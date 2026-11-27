use backend::{
    db,
    services::enrichment_queue::{self, EnrichmentJob},
};
use serde_json::json;
use sqlx::PgPool;
use std::sync::{Arc, Mutex};
use uuid::Uuid;
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
#[ignore = "requires migrated PostGIS"]
async fn queued_work_keeps_the_geometry_version_at_submission() {
    let pool = Arc::new(
        PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
            .await
            .unwrap(),
    );
    let id = Uuid::new_v4();
    let a = json!({"type":"MultiLineString","coordinates":[[[37.,55.],[38.,56.]]]});
    let b = json!({"type":"MultiLineString","coordinates":[[[37.,55.],[39.,57.]]]});
    sqlx::query("INSERT INTO tracks(id,name,categories,geom,length_km,hash) VALUES($1,'queue revision',ARRAY['walking'],ST_SetSRID(ST_GeomFromGeoJSON($2),4326),1,$3)").bind(id).bind(&a).bind(id.to_string()).execute(&*pool).await.unwrap();
    let mut server = mockito::Server::new_async().await;
    let (first_tx, first_rx) = tokio::sync::oneshot::channel();
    let first = Mutex::new(Some(first_tx));
    let (third_tx, third_rx) = tokio::sync::oneshot::channel();
    let third = Mutex::new(Some(third_tx));
    let (release_tx, release_rx) = std::sync::mpsc::channel();
    let release = Mutex::new(release_rx);
    let count = std::sync::atomic::AtomicUsize::new(0);
    let mock=server.mock("GET",mockito::Matcher::Any).with_status(200).with_chunked_body(move |writer|{
 let n=count.fetch_add(1,std::sync::atomic::Ordering::SeqCst);
 if n==0 { first.lock().unwrap().take().unwrap().send(()).unwrap();release.lock().unwrap().recv().unwrap(); }
 if n==2 {third.lock().unwrap().take().unwrap().send(()).unwrap();release.lock().unwrap().recv().unwrap();}
 writer.write_all(br#"{"results":[{"dataset":"srtm90m","elevation":10,"location":{"lat":55,"lng":37}},{"dataset":"srtm90m","elevation":20,"location":{"lat":56,"lng":38}}]}"#)
 }).expect(3).create_async().await;
    let profile = temp_env::async_with_vars(
        [
            ("ELEVATION_API_URL", Some(server.url())),
            ("ELEVATION_SERVICE", Some("opentopodata".into())),
        ],
        async {
            enrichment_queue::init_enrichment_queue(pool.clone());
            let job = || EnrichmentJob {
                geometry_revision: 0,
                track_id: id,
                coordinates: vec![(55., 37.), (56., 38.)],
            };
            enrichment_queue::enqueue(job()).await.unwrap();
            first_rx.await.unwrap();
            enrichment_queue::enqueue(job()).await.unwrap();
            enrichment_queue::enqueue(job()).await.unwrap();
            let options = || db::GeometryUpdateOptions {
                waypoints: None,
                segment_meta: None,
                pois: None,
                session_id: None,
            };
            db::update_track_geometry(&pool, id, &b, 1., options(), &id.to_string())
                .await
                .unwrap();
            db::update_track_geometry(&pool, id, &a, 1., options(), &id.to_string())
                .await
                .unwrap();
            release_tx.send(()).unwrap();
            tokio::time::timeout(std::time::Duration::from_secs(10), third_rx)
                .await
                .unwrap()
                .unwrap();
            let profile = db::get_track_detail(&pool, id)
                .await
                .unwrap()
                .unwrap()
                .elevation_profile;
            release_tx.send(()).unwrap();
            profile
        },
    )
    .await;
    mock.assert_async().await;
    db::delete_track(&pool, id).await.unwrap();
    assert_eq!(profile, None, "queued work from before ABA must not commit");
}
