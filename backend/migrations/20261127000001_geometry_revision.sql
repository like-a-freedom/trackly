-- A monotonic revision prevents in-flight enrichment from surviving A -> B -> A edits.
ALTER TABLE tracks ADD COLUMN geometry_revision BIGINT NOT NULL DEFAULT 0;
CREATE FUNCTION advance_track_geometry_revision() RETURNS trigger AS $$
BEGIN
    IF ST_AsEWKB(OLD.geom) IS DISTINCT FROM ST_AsEWKB(NEW.geom) THEN
        NEW.geometry_revision := OLD.geometry_revision + 1;
    ELSE
        NEW.geometry_revision := OLD.geometry_revision;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER tracks_geometry_revision BEFORE UPDATE OF geom ON tracks
FOR EACH ROW EXECUTE FUNCTION advance_track_geometry_revision();
