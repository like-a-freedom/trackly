use axum::{
    Router,
    body::{Body, to_bytes},
    http::Request,
    routing::{get, put},
};
use backend::{auth, handlers};
use serde_json::{Value, json};
use sqlx::PgPool;
use std::sync::Arc;
use tower::ServiceExt;
use uuid::Uuid;

#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn detached_private_editor_snapshots_stay_hidden_after_rename_and_removal() {
    temp_env::async_with_vars(
        [
            ("GOOGLE_CLIENT_ID", Some("test")),
            ("GOOGLE_CLIENT_SECRET", Some("test")),
            ("GOOGLE_REDIRECT_URI", Some("http://localhost/callback")),
            ("JWT_SECRET", Some("test-secret-at-least-thirty-two-bytes-long")),
        ],
        async {
            let pool = Arc::new(PgPool::connect(&std::env::var("DATABASE_URL").unwrap()).await.unwrap());
            let user = Uuid::new_v4();
            let track = Uuid::new_v4();
            let prefix = format!("snapshot-{track}");
            sqlx::query("INSERT INTO users(user_id,google_sub,email) VALUES($1,$2,$2)")
                .bind(user).bind(user.to_string()).execute(&*pool).await.unwrap();
            let geometry = json!({"type":"MultiLineString","coordinates":[[[37.,55.],[38.,56.]]]});
            sqlx::query("INSERT INTO tracks(id,name,categories,geom,length_km,hash,user_id,is_public) VALUES($1,'private snapshot fixture',ARRAY['walking'],ST_SetSRID(ST_GeomFromGeoJSON($2),4326),1,$3,$4,false)")
                .bind(track).bind(&geometry).bind(track.to_string()).bind(user).execute(&*pool).await.unwrap();
            let token = auth::create_access_token(&auth::TokenUser {
                user_id:user, email:"fixture@example.com".into(), name:"fixture".into(), nickname:None, avatar_url:None,
            }).unwrap();
            let app = Router::new()
                .route("/api/tracks/{id}/geometry", put(handlers::update_track_geometry))
                .route("/api/pois", get(handlers::get_pois))
                .route("/api/pois/{id}", get(handlers::get_poi))
                .with_state(pool.clone());
            let mut checks = Vec::new();
            // First save creates a snapshot, renaming creates a replacement, removal detaches it.
            for name in [Some(format!("{prefix}-original")), Some(format!("{prefix}-renamed")), None] {
                let pois = name.map(|name| vec![json!({"name":name,"lat":55.,"lon":37.})]).unwrap_or_default();
                let response = app.clone().oneshot(Request::builder()
                    .method("PUT").uri(format!("/api/tracks/{track}/geometry"))
                    .header("authorization",format!("Bearer {token}"))
                    .header("content-type","application/json")
                    .body(Body::from(json!({"geometry":geometry,"pois":pois}).to_string())).unwrap()).await.unwrap();
                checks.push(("authenticated geometry save".to_owned(), response.status().is_success()));
                let ids: Vec<i32> = sqlx::query_scalar("SELECT id FROM pois WHERE name LIKE $1")
                    .bind(format!("{prefix}%")).fetch_all(&*pool).await.unwrap();
                let response = app.clone().oneshot(Request::builder().uri(format!("/api/pois?search={prefix}"))
                    .body(Body::empty()).unwrap()).await.unwrap();
                let body:Value = serde_json::from_slice(&to_bytes(response.into_body(),10000).await.unwrap()).unwrap();
                checks.push((format!("anonymous list/count: {body}"), body["total"]==0 && body["pois"]==json!([])));
                for id in ids {
                    let response = app.clone().oneshot(Request::builder().uri(format!("/api/pois/{id}"))
                        .body(Body::empty()).unwrap()).await.unwrap();
                    checks.push((format!("anonymous detail {id}: {}",response.status()),response.status()==404));
                }
            }
            sqlx::query("DELETE FROM tracks WHERE id=$1").bind(track).execute(&*pool).await.unwrap();
            sqlx::query("DELETE FROM pois WHERE name LIKE $1").bind(format!("{prefix}%")).execute(&*pool).await.unwrap();
            sqlx::query("DELETE FROM users WHERE user_id=$1").bind(user).execute(&*pool).await.unwrap();
            for (description, passed) in checks { assert!(passed,"{description}"); }
        },
    ).await;
}
