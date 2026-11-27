use backend::{db, models::TrackGeoJsonQuery};
use sqlx::PgPool;
use std::sync::Arc;
use uuid::Uuid;

#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn migrated_private_tracks_are_not_listed_for_the_previous_session() {
    let pool = Arc::new(
        PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
            .await
            .unwrap(),
    );
    let user = Uuid::new_v4();
    let session = Uuid::new_v4();
    let migrated = Uuid::new_v4();
    let anonymous = Uuid::new_v4();
    sqlx::query("INSERT INTO sessions(id) VALUES($1)")
        .bind(session)
        .execute(&*pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO users(user_id,google_sub,email) VALUES($1,$2,$2)")
        .bind(user)
        .bind(user.to_string())
        .execute(&*pool)
        .await
        .unwrap();
    for (id, owner) in [(migrated, Some(user)), (anonymous, None)] {
        sqlx::query("INSERT INTO tracks(id,name,categories,geom,length_km,hash,session_id,user_id,is_public) VALUES($1,'visibility',ARRAY['walking'],ST_GeomFromText('LINESTRING(37 55,38 56)',4326),1,$2,$3,$4,false)")
            .bind(id).bind(id.to_string()).bind(session).bind(owner).execute(&*pool).await.unwrap();
    }
    for mine in [false, true] {
        let query: TrackGeoJsonQuery =
            serde_json::from_value(serde_json::json!({"owner_session_id":session,"mine":mine}))
                .unwrap();
        let result = db::list_tracks_geojson(&pool, None, None, None, &query)
            .await
            .unwrap();
        let ids: Vec<_> = result
            .features
            .iter()
            .filter_map(|f| f.properties.get("id").and_then(|id| id.as_str()))
            .collect();
        assert!(
            ids.contains(&anonymous.to_string().as_str()),
            "anonymous track remains visible"
        );
        assert!(
            !ids.contains(&migrated.to_string().as_str()),
            "account-owned track leaked to its previous session (mine={mine})"
        );
    }
    let query: TrackGeoJsonQuery =
        serde_json::from_value(serde_json::json!({"owner_user_id":user,"mine":true})).unwrap();
    let result = db::list_tracks_geojson(&pool, None, None, None, &query)
        .await
        .unwrap();
    assert!(
        result
            .features
            .iter()
            .any(|f| f.properties.get("id").and_then(|id| id.as_str())
                == Some(migrated.to_string().as_str()))
    );
    sqlx::query("DELETE FROM tracks WHERE id = ANY($1)")
        .bind(&[migrated, anonymous][..])
        .execute(&*pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM users WHERE user_id=$1")
        .bind(user)
        .execute(&*pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM sessions WHERE id=$1")
        .bind(session)
        .execute(&*pool)
        .await
        .unwrap();
}

#[tokio::test]
#[ignore = "requires migrated PostGIS"]
async fn previous_session_cannot_change_visibility_of_account_track() {
    let pool = Arc::new(
        PgPool::connect(&std::env::var("DATABASE_URL").unwrap())
            .await
            .unwrap(),
    );
    let user = Uuid::new_v4();
    let session = Uuid::new_v4();
    let track = Uuid::new_v4();
    sqlx::query("INSERT INTO sessions(id) VALUES($1)")
        .bind(session)
        .execute(&*pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO users(user_id,google_sub,email) VALUES($1,$2,$2)")
        .bind(user)
        .bind(user.to_string())
        .execute(&*pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO tracks(id,name,categories,geom,length_km,hash,session_id,user_id,is_public) VALUES($1,'visibility',ARRAY['walking'],ST_GeomFromText('LINESTRING(37 55,38 56)',4326),1,$2,$3,$4,false)")
        .bind(track).bind(track.to_string()).bind(session).bind(user).execute(&*pool).await.unwrap();
    let old_session = db::update_track_visibility(&pool, track, None, Some(session), true).await;
    assert!(matches!(
        old_session,
        Err(backend::error::AppError::Forbidden)
    ));
    assert!(
        db::update_track_visibility(&pool, track, Some(user), None, true)
            .await
            .unwrap()
    );
    sqlx::query("DELETE FROM tracks WHERE id=$1")
        .bind(track)
        .execute(&*pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM users WHERE user_id=$1")
        .bind(user)
        .execute(&*pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM sessions WHERE id=$1")
        .bind(session)
        .execute(&*pool)
        .await
        .unwrap();
}
