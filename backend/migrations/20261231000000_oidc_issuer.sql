-- Existing accounts retain their UUID and all ownership links.
ALTER TABLE users
    ADD COLUMN oidc_issuer TEXT NOT NULL DEFAULT 'https://accounts.google.com',
    DROP CONSTRAINT users_google_sub_key,
    DROP CONSTRAINT users_email_key,
    ADD UNIQUE (oidc_issuer, google_sub),
    ADD UNIQUE (oidc_issuer, email);

COMMENT ON TABLE users IS 'User accounts identified by OIDC issuer and subject';
COMMENT ON COLUMN users.google_sub IS 'OIDC subject, unique within oidc_issuer';
