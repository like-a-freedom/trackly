CREATE TABLE oauth_login_flows (
    state TEXT PRIMARY KEY,
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX oauth_login_flows_expiry_idx ON oauth_login_flows(expires_at);
