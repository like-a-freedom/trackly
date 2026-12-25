-- Preserve the earliest surviving family timestamp for legacy sessions.
-- Historical ancestors already removed before this migration cannot be recovered.
ALTER TABLE user_refresh_tokens ADD COLUMN family_started_at TIMESTAMPTZ;
UPDATE user_refresh_tokens AS token
SET family_started_at = family.started_at
FROM (SELECT family_id, MIN(created_at) AS started_at FROM user_refresh_tokens GROUP BY family_id) AS family
WHERE token.family_id = family.family_id;
ALTER TABLE user_refresh_tokens ALTER COLUMN family_started_at SET DEFAULT NOW();
ALTER TABLE user_refresh_tokens ALTER COLUMN family_started_at SET NOT NULL;
