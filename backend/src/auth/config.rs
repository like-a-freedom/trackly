//! Authentication configuration from environment variables.

use std::env;
use std::sync::LazyLock;
use tracing::warn;

/// Minimum signing key size for HS256.
const MIN_JWT_SECRET_BYTES: usize = 32;

/// Blank values are the Compose defaults for an unused provider.
fn non_blank_env(name: &str) -> Option<String> {
    env::var(name).ok().filter(|value| !value.trim().is_empty())
}

pub const GOOGLE_ISSUER: &str = "https://accounts.google.com";

#[derive(Clone)]
pub struct Provider {
    pub issuer: String,
    pub client_id: String,
    pub client_secret: String,
    pub redirect_uri: String,
    pub name: String,
}

pub(super) fn https_url(value: &str) -> Option<reqwest::Url> {
    let url = reqwest::Url::parse(value).ok()?;
    (url.scheme() == "https"
        && url.username().is_empty()
        && url.password().is_none()
        && url.fragment().is_none()
        && url.query().is_none())
    .then_some(url)
}

impl Provider {
    fn google() -> Option<Self> {
        Some(Self {
            issuer: GOOGLE_ISSUER.into(),
            name: "Google".into(),
            client_id: non_blank_env("GOOGLE_CLIENT_ID")?,
            client_secret: non_blank_env("GOOGLE_CLIENT_SECRET")?,
            redirect_uri: non_blank_env("GOOGLE_REDIRECT_URI")?,
        })
    }

    fn custom() -> Option<Self> {
        let issuer = non_blank_env("OIDC_ISSUER")?;
        let redirect_uri = non_blank_env("OIDC_REDIRECT_URI")?;
        if https_url(&issuer)?.host_str() == Some("accounts.google.com")
            || https_url(&redirect_uri)?.path() != "/auth/oidc/callback"
        {
            return None;
        }
        Some(Self {
            issuer,
            redirect_uri,
            name: non_blank_env("OIDC_DISPLAY_NAME")
                .map(|name| name.trim().to_owned())
                .filter(|name| !name.eq_ignore_ascii_case("Google"))
                .unwrap_or_else(|| "SSO".into()),
            client_id: non_blank_env("OIDC_CLIENT_ID")?,
            client_secret: non_blank_env("OIDC_CLIENT_SECRET")?,
        })
    }

    pub fn key(&self) -> &'static str {
        if self.issuer == GOOGLE_ISSUER {
            "google"
        } else {
            "oidc"
        }
    }
}

/// Authentication configuration loaded from environment variables.
#[derive(Clone)]
pub struct AuthConfig {
    pub google: Option<Provider>,
    pub oidc: Option<Provider>,
    /// JWT secret key for signing tokens (min 32 bytes)
    pub jwt_secret: String,
    /// JWT expiry in seconds (default: 1800 = 30 minutes)
    pub jwt_expiry_secs: u64,
    /// Access token expiry (same as JWT for convenience)
    pub access_token_expiry_secs: u64,
    /// Refresh token expiry in seconds (default: 604800 = 7 days)
    pub refresh_token_expiry_secs: u64,
    /// Refresh token absolute lifetime in seconds (default: 2592000 = 30 days)
    pub refresh_token_absolute_secs: u64,
    /// Frontend base URL for CORS and redirects
    pub frontend_base_url: String,
    /// Login attempts retention in days (default: 90)
    pub login_attempts_retention_days: u32,
    /// Max login attempts per IP in 15 minutes (default: 10)
    pub max_login_attempts_per_ip: u32,
}

impl AuthConfig {
    fn from_env(google: Option<Provider>, oidc: Option<Provider>, jwt_secret: String) -> Self {
        let jwt_expiry = env::var("JWT_EXPIRY_SECS")
            .ok()
            .and_then(|s| s.parse().ok())
            .unwrap_or(1800); // 30 minutes
        Self {
            google,
            oidc,
            jwt_secret,
            jwt_expiry_secs: jwt_expiry,
            access_token_expiry_secs: jwt_expiry, // Same as JWT expiry
            refresh_token_expiry_secs: env::var("REFRESH_TOKEN_EXPIRY_SECS")
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(604800), // 7 days
            refresh_token_absolute_secs: env::var("REFRESH_TOKEN_ABSOLUTE_SECS")
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(2592000), // 30 days
            frontend_base_url: env::var("FRONTEND_BASE_URL")
                .unwrap_or_else(|_| "http://localhost:81".to_string()),
            login_attempts_retention_days: env::var("LOGIN_ATTEMPTS_RETENTION_DAYS")
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(90),
            max_login_attempts_per_ip: env::var("MAX_LOGIN_ATTEMPTS_PER_IP")
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(10),
        }
    }

    /// Each provider needs a complete configuration. Both use the same Trackly signing key.
    pub fn try_from_env() -> Option<Self> {
        let google = Provider::google();
        let oidc = Provider::custom();
        if oidc.is_none() && env::var("OIDC_ISSUER").is_ok_and(|v| !v.is_empty()) {
            warn!("Invalid or incomplete custom OIDC configuration, custom login disabled");
        }
        if google.is_none() && oidc.is_none() {
            return None;
        }

        // The signing key must be at least as long as the HMAC-SHA256 digest.
        let jwt_secret = non_blank_env("JWT_SECRET")?;
        if jwt_secret.len() < MIN_JWT_SECRET_BYTES {
            warn!(
                variable = "JWT_SECRET",
                min_bytes = MIN_JWT_SECRET_BYTES,
                "auth credential too short; authentication stays disabled"
            );
            return None;
        }

        Some(Self::from_env(google, oidc, jwt_secret))
    }
}

/// Global auth configuration (lazy-loaded).
pub static AUTH_CONFIG: LazyLock<Option<AuthConfig>> = LazyLock::new(AuthConfig::try_from_env);

/// Get the auth configuration, panicking if not configured.
pub fn get_config() -> &'static AuthConfig {
    AUTH_CONFIG.as_ref().expect("Auth not configured")
}

/// Check if authentication is configured.
pub fn is_auth_configured() -> bool {
    AUTH_CONFIG.is_some()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A complete, valid set of auth credentials.
    const VALID_VARS: [(&str, &str); 4] = [
        ("GOOGLE_CLIENT_ID", "test-client-id"),
        ("GOOGLE_CLIENT_SECRET", "test-client-secret"),
        ("GOOGLE_REDIRECT_URI", "http://localhost/callback"),
        ("JWT_SECRET", "a-very-secure-secret-key-32-bytes!"),
    ];

    /// Run `f` with valid credentials in place, except for `name` set to `value`.
    fn with_override<T>(name: &str, value: &str, f: impl FnOnce() -> T) -> T {
        let vars: Vec<(&str, Option<&str>)> = VALID_VARS
            .iter()
            .map(|(key, valid)| (*key, Some(if *key == name { value } else { *valid })))
            .collect();
        temp_env::with_vars(vars, f)
    }

    #[test]
    fn test_default_values() {
        // When env vars are not set, try_from_env returns None
        temp_env::with_vars_unset(
            vec![
                "GOOGLE_CLIENT_ID",
                "GOOGLE_CLIENT_SECRET",
                "GOOGLE_REDIRECT_URI",
                "JWT_SECRET",
            ],
            || {
                assert!(AuthConfig::try_from_env().is_none());
            },
        );
    }

    #[test]
    fn test_config_from_env() {
        temp_env::with_vars(
            vec![
                ("GOOGLE_CLIENT_ID", Some("test-client-id")),
                ("GOOGLE_CLIENT_SECRET", Some("test-secret")),
                ("GOOGLE_REDIRECT_URI", Some("http://localhost/callback")),
                ("JWT_SECRET", Some("a-very-secure-secret-key-32-bytes!")),
                ("JWT_EXPIRY_SECS", Some("3600")),
            ],
            || {
                let config = AuthConfig::try_from_env().unwrap();
                assert_eq!(config.google.as_ref().unwrap().client_id, "test-client-id");
                assert_eq!(config.jwt_expiry_secs, 3600);
                assert_eq!(config.refresh_token_expiry_secs, 604800); // default
            },
        );
    }

    /// Regression: a blank value is *present* (`env::var` yields `Ok("")`), not
    /// missing, so gating on `env::var(..).is_err()` used to *enable* auth with an
    /// empty client id and an empty signing key.
    #[test]
    fn blank_credentials_do_not_configure_auth() {
        for name in [
            "GOOGLE_CLIENT_ID",
            "GOOGLE_CLIENT_SECRET",
            "GOOGLE_REDIRECT_URI",
            "JWT_SECRET",
        ] {
            let configured = with_override(name, "", || AuthConfig::try_from_env().is_some());
            assert!(!configured, "{name} = \"\" must not enable authentication");
        }
    }

    #[test]
    fn whitespace_only_credentials_do_not_configure_auth() {
        for name in [
            "GOOGLE_CLIENT_ID",
            "GOOGLE_CLIENT_SECRET",
            "GOOGLE_REDIRECT_URI",
            "JWT_SECRET",
        ] {
            let configured = with_override(name, "   ", || AuthConfig::try_from_env().is_some());
            assert!(
                !configured,
                "{name} = \"   \" must not enable authentication"
            );
        }
    }

    /// The documented requirement is a 32-byte minimum, so 31 bytes must be refused.
    #[test]
    fn short_jwt_secret_does_not_configure_auth() {
        let secret = "a".repeat(31);
        assert!(!with_override("JWT_SECRET", &secret, || {
            AuthConfig::try_from_env().is_some()
        }));
    }

    /// Regression: a partial configuration (client id + signing key, no secret or
    /// redirect URI) used to pass `try_from_env` and then panic inside `from_env`,
    /// aborting startup instead of disabling authentication.
    #[test]
    fn partial_credentials_do_not_configure_auth() {
        temp_env::with_vars(
            vec![
                ("GOOGLE_CLIENT_ID", Some("test-client-id")),
                ("GOOGLE_CLIENT_SECRET", None),
                ("GOOGLE_REDIRECT_URI", None),
                ("JWT_SECRET", Some("a-very-secure-secret-key-32-bytes!")),
            ],
            || assert!(AuthConfig::try_from_env().is_none()),
        );
    }

    #[test]
    fn minimum_length_secret_configures_auth() {
        let secret = "a".repeat(32);
        let config = with_override("JWT_SECRET", &secret, AuthConfig::try_from_env)
            .expect("a 32-byte secret must configure auth");

        assert_eq!(config.google.as_ref().unwrap().client_id, "test-client-id");
        assert_eq!(config.jwt_secret, secret);
    }
}

#[cfg(test)]
mod provider_tests {
    use super::*;
    #[test]
    fn configures_oidc_alone_or_alongside_google() {
        temp_env::with_vars(
            [
                ("JWT_SECRET", Some("01234567890123456789012345678901")),
                ("GOOGLE_CLIENT_ID", None),
                ("OIDC_ISSUER", Some("https://id.example.org/auth/v1")),
                ("OIDC_CLIENT_ID", Some("trackly")),
                ("OIDC_CLIENT_SECRET", Some("secret")),
                (
                    "OIDC_REDIRECT_URI",
                    Some("https://tracks.example.org/auth/oidc/callback"),
                ),
            ],
            || {
                let config = AuthConfig::try_from_env().unwrap();
                for (value, label) in [
                    ("  Rauthy  ", "Rauthy"),
                    ("google", "SSO"),
                    ("Google", "SSO"),
                    (" ", "SSO"),
                ] {
                    temp_env::with_var("OIDC_DISPLAY_NAME", Some(value), || {
                        assert_eq!(Provider::custom().unwrap().name, label)
                    });
                }
                assert!(config.google.is_none());
                assert_eq!(config.oidc.unwrap().client_id, "trackly");
                temp_env::with_vars(
                    [
                        ("GOOGLE_CLIENT_ID", Some("g")),
                        ("GOOGLE_CLIENT_SECRET", Some("s")),
                        (
                            "GOOGLE_REDIRECT_URI",
                            Some("https://tracks.example.org/auth/callback"),
                        ),
                    ],
                    || {
                        let both = AuthConfig::try_from_env().unwrap();
                        assert!(both.oidc.is_some() && both.google.is_some());
                        for bad in [
                            "http://id.example.org",
                            "https://id.example.org?x=1",
                            "https://a@id.example.org",
                            "https://accounts.google.com",
                        ] {
                            temp_env::with_var("OIDC_ISSUER", Some(bad), || {
                                assert!(AuthConfig::try_from_env().unwrap().oidc.is_none())
                            });
                        }
                    },
                );
            },
        );
    }
}
