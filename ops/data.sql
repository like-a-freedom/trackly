-- Compare the same data across supported schemas without printing user content.
SELECT count(*), sum(hashtextextended(ROW(id, name, ST_AsEWKB(geom), session_id,
    is_public, hr_data, elevation_profile, to_jsonb(t)->>'user_id')::text, 0)) FROM tracks t;
SELECT count(*), sum(hashtextextended(ROW(id, name, ST_AsEWKB(geom::geometry),
    session_id, to_jsonb(p)->>'user_id')::text, 0)) FROM pois p;
SELECT count(*), sum(hashtextextended(ROW(track_id, poi_id)::text, 0)) FROM track_pois;
