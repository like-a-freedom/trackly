//! Google OpenID Connect authorization-code integration using oauth2.
//!
//! Implements FR-AUTH-002: OAuth2/OIDC Flow (Google Provider)
//!
//! Identity comes from a verified Google ID token; UserInfo enriches the same subject.

use oauth2::{
    AuthUrl, AuthorizationCode, ClientId, ClientSecret, CsrfToken, PkceCodeChallenge,
    PkceCodeVerifier, RedirectUrl, Scope, TokenResponse, TokenUrl, basic::BasicClient,
};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use std::sync::Arc;

use super::config::get_config;
use super::errors::AuthError;

/// Google OAuth endpoints.
const GOOGLE_AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
#[derive(Debug, Deserialize, Serialize)]
struct GoogleTokenFields {
    id_token: Option<String>,
}
impl oauth2::ExtraTokenFields for GoogleTokenFields {}
type GoogleClient = oauth2::Client<
    oauth2::basic::BasicErrorResponse,
    oauth2::StandardTokenResponse<GoogleTokenFields, oauth2::basic::BasicTokenType>,
    oauth2::basic::BasicTokenIntrospectionResponse,
    oauth2::StandardRevocableToken,
    oauth2::basic::BasicRevocationErrorResponse,
>;

/// OAuth authorization URL with PKCE.
#[derive(Debug, Serialize)]
pub struct AuthorizationUrl {
    pub url: String,
    pub state: String,
    pub pkce_verifier: String,
    pub nonce: String,
}

/// Generate an authorization URL for Google OAuth.
///
/// Returns the URL to redirect the user to, plus PKCE and state values
/// that must be stored (e.g., in session or cookie) for verification.
pub fn generate_authorization_url() -> Result<AuthorizationUrl, AuthError> {
    let config = get_config();

    let auth_url = AuthUrl::new(GOOGLE_AUTH_URL.to_string())
        .map_err(|e| AuthError::OAuth2Error(e.to_string()))?;
    let redirect_url = RedirectUrl::new(config.google_redirect_uri.clone())
        .map_err(|e| AuthError::OAuth2Error(e.to_string()))?;

    let client = BasicClient::new(ClientId::new(config.google_client_id.clone()))
        .set_auth_uri(auth_url)
        .set_redirect_uri(redirect_url);

    // Generate PKCE challenge
    let (pkce_challenge, pkce_verifier) = PkceCodeChallenge::new_random_sha256();

    let nonce = CsrfToken::new_random().secret().clone();
    // Build authorization URL
    let (auth_url, csrf_token) = client
        .authorize_url(CsrfToken::new_random)
        .add_scope(Scope::new("openid".to_string()))
        .add_scope(Scope::new("email".to_string()))
        .add_scope(Scope::new("profile".to_string()))
        .add_extra_param("nonce", nonce.clone())
        .set_pkce_challenge(pkce_challenge)
        .url();

    Ok(AuthorizationUrl {
        url: auth_url.to_string(),
        state: csrf_token.secret().clone(),
        pkce_verifier: pkce_verifier.secret().clone(),
        nonce,
    })
}

/// Verified user info from OAuth callback.
#[derive(Debug, Clone)]
pub struct OAuthUser {
    pub google_sub: String,
    pub email: String,
    pub email_verified: bool,
    pub name: Option<String>,
    pub given_name: Option<String>,
    pub family_name: Option<String>,
    pub picture: Option<String>,
}

/// Profile enrichment is trusted only after matching the verified ID token identity.
#[derive(Deserialize)]
struct GoogleUserInfo {
    sub: String,
    email: String,
    email_verified: bool,
    name: Option<String>,
    given_name: Option<String>,
    family_name: Option<String>,
    picture: Option<String>,
}

fn apply_user_info(mut user: OAuthUser, profile: GoogleUserInfo) -> Result<OAuthUser, AuthError> {
    if profile.sub != user.google_sub || profile.email != user.email {
        return Err(AuthError::InvalidIdToken);
    }
    if !profile.email_verified {
        return Err(AuthError::EmailNotVerified);
    }
    user.name = profile.name.or(user.name);
    user.given_name = profile.given_name.or(user.given_name);
    user.family_name = profile.family_name.or(user.family_name);
    user.picture = profile.picture.or(user.picture);
    Ok(user)
}

/// Exchange authorization code for tokens and verify user identity.
///
/// # Arguments
/// * `code` - Authorization code from OAuth callback
/// * `pkce_verifier` - PKCE code verifier
///
/// # Returns
/// * `OAuthUser` - Verified user information
pub async fn exchange_code_for_user(
    code: &str,
    nonce: &str,
    pkce_verifier: &str,
) -> Result<OAuthUser, AuthError> {
    let config = get_config();

    let auth_url = AuthUrl::new(GOOGLE_AUTH_URL.to_string())
        .map_err(|e| AuthError::OAuth2Error(e.to_string()))?;
    let token_url = TokenUrl::new(GOOGLE_TOKEN_URL.to_string())
        .map_err(|e| AuthError::OAuth2Error(e.to_string()))?;
    let redirect_url = RedirectUrl::new(config.google_redirect_uri.clone())
        .map_err(|e| AuthError::OAuth2Error(e.to_string()))?;

    let client = GoogleClient::new(ClientId::new(config.google_client_id.clone()))
        .set_client_secret(ClientSecret::new(config.google_client_secret.clone()))
        .set_auth_uri(auth_url)
        .set_token_uri(token_url)
        .set_redirect_uri(redirect_url);

    let pkce_verifier = PkceCodeVerifier::new(pkce_verifier.to_string());

    // Create HTTP client for oauth2
    let http_client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| AuthError::OAuth2Error(format!("HTTP client error: {}", e)))?;

    // Exchange authorization code for tokens
    let token_result = client
        .exchange_code(AuthorizationCode::new(code.to_string()))
        .set_pkce_verifier(pkce_verifier)
        .request_async(&http_client)
        .await
        .map_err(|_| AuthError::OAuth2Error("Token exchange failed".into()))?;

    if token_result.token_type() != &oauth2::basic::BasicTokenType::Bearer {
        return Err(AuthError::OAuth2Error("Unsupported token type".into()));
    }
    let id_token = token_result
        .extra_fields()
        .id_token
        .as_deref()
        .ok_or(AuthError::MissingIdToken)?;
    let user = super::oidc::verify_google_id_token(
        id_token,
        &config.google_client_id,
        nonce,
        &http_client,
    )
    .await?;
    let profile = http_client
        .get("https://openidconnect.googleapis.com/v1/userinfo")
        .bearer_auth(token_result.access_token().secret())
        .send()
        .await
        .map_err(|_| AuthError::OAuth2Error("Profile request failed".into()))?
        .error_for_status()
        .map_err(|_| AuthError::OAuth2Error("Profile request failed".into()))?
        .json::<GoogleUserInfo>()
        .await
        .map_err(|_| AuthError::OAuth2Error("Invalid profile response".into()))?;
    apply_user_info(user, profile)
}

/// Track login attempt for rate limiting.
pub async fn record_login_attempt(
    pool: &Arc<PgPool>,
    ip_address: Option<&str>,
    user_id: Option<uuid::Uuid>,
    success: bool,
    failure_reason: Option<&str>,
) -> Result<(), AuthError> {
    sqlx::query(
        r#"
        INSERT INTO login_attempts (ip_address, user_id, success, failure_reason)
        VALUES ($1::inet, $2, $3, $4)
        "#,
    )
    .bind(ip_address)
    .bind(user_id)
    .bind(success)
    .bind(failure_reason)
    .execute(&**pool)
    .await?;

    Ok(())
}

/// Check if an IP address is rate limited.
///
/// Returns true if the IP has exceeded the rate limit (too many failed attempts).
pub async fn is_rate_limited(
    pool: &Arc<PgPool>,
    ip_address: Option<&str>,
) -> Result<bool, AuthError> {
    let config = get_config();

    // If IP not available, cannot be rate limited by IP
    let ip = match ip_address {
        Some(v) => v,
        None => return Ok(false),
    };

    // Count failed attempts in the last 15 minutes
    let count: i64 = sqlx::query_scalar(
        r#"
        SELECT COUNT(*)::bigint
        FROM login_attempts
        WHERE ip_address = $1::inet
          AND success = false
          AND timestamp > NOW() - INTERVAL '15 minutes'
        "#,
    )
    .bind(ip)
    .fetch_one(&**pool)
    .await?;

    let is_limited = count >= config.max_login_attempts_per_ip as i64;

    if is_limited {
        tracing::warn!(
            ip_address = %ip,
            failed_attempts = count,
            "IP address rate limited"
        );
    }

    Ok(is_limited)
}

/// FR-AUTH-006: Check for suspicious activity patterns and log alerts.
/// This function should be called after each login attempt.
pub async fn check_suspicious_activity(
    pool: &Arc<PgPool>,
    ip_address: Option<&str>,
    user_id: Option<uuid::Uuid>,
    is_new_ip_for_user: bool,
) -> Result<(), AuthError> {
    // Threshold for failed attempts per IP (configurable via env)
    let ip_threshold: i64 = std::env::var("SUSPICIOUS_FAILED_ATTEMPTS_IP")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(5);

    // Threshold for failed attempts per user (configurable via env)
    let user_threshold: i64 = std::env::var("SUSPICIOUS_FAILED_ATTEMPTS_USER")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(3);

    // Check failed attempts from IP in last 15 minutes
    if let Some(ip) = ip_address {
        let ip_failed_count: i64 = sqlx::query_scalar(
            r#"
            SELECT COUNT(*)::bigint
            FROM login_attempts
            WHERE ip_address = $1::inet
              AND success = false
              AND timestamp > NOW() - INTERVAL '15 minutes'
            "#,
        )
        .bind(ip)
        .fetch_one(&**pool)
        .await?;

        if ip_failed_count > ip_threshold {
            tracing::warn!(
                target: "security",
                ip_address = %ip,
                failed_attempts = ip_failed_count,
                threshold = ip_threshold,
                alert_type = "suspicious_ip_activity",
                "SECURITY ALERT: High number of failed login attempts from IP"
            );
        }
    }

    // Check failed attempts for user in last 15 minutes
    if let Some(uid) = user_id {
        let user_failed_count: i64 = sqlx::query_scalar(
            r#"
            SELECT COUNT(*)::bigint
            FROM login_attempts
            WHERE user_id = $1
              AND success = false
              AND timestamp > NOW() - INTERVAL '15 minutes'
            "#,
        )
        .bind(uid)
        .fetch_one(&**pool)
        .await?;

        if user_failed_count > user_threshold {
            tracing::warn!(
                target: "security",
                user_id = %uid,
                failed_attempts = user_failed_count,
                threshold = user_threshold,
                alert_type = "suspicious_user_activity",
                "SECURITY ALERT: High number of failed login attempts for user"
            );
        }

        // Log successful login from new IP (informational)
        if is_new_ip_for_user {
            tracing::info!(
                target: "security",
                user_id = %uid,
                ip_address = %ip_address.unwrap_or("unknown"),
                alert_type = "new_ip_login",
                "User logged in from a new IP address"
            );
        }
    }

    Ok(())
}

/// Check if this is a new IP for a given user.
pub async fn is_new_ip_for_user(
    pool: &Arc<PgPool>,
    user_id: uuid::Uuid,
    ip_address: Option<&str>,
) -> Result<bool, AuthError> {
    // If no IP is available, we cannot consider it a new IP
    let ip = match ip_address {
        Some(v) => v,
        None => return Ok(false),
    };
    let exists: bool = sqlx::query_scalar(
        r#"
        SELECT EXISTS(
            SELECT 1 FROM login_attempts
            WHERE user_id = $1
              AND ip_address = $2::inet
              AND success = true
        )
        "#,
    )
    .bind(user_id)
    .bind(ip)
    .fetch_one(&**pool)
    .await?;

    Ok(!exists)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_oauth_user_fields() {
        let user = OAuthUser {
            google_sub: "123456".to_string(),
            email: "test@example.com".to_string(),
            email_verified: true,
            name: Some("Test User".to_string()),
            given_name: Some("Test".to_string()),
            family_name: Some("User".to_string()),
            picture: Some("https://example.com/pic.jpg".to_string()),
        };

        assert_eq!(user.google_sub, "123456");
        assert_eq!(user.email, "test@example.com");
        assert!(user.email_verified);
        assert_eq!(user.name, Some("Test User".to_string()));
    }

    #[test]
    fn test_authorization_url_serialization() {
        let auth_url = AuthorizationUrl {
            url: "https://accounts.google.com/o/oauth2/v2/auth?client_id=test".to_string(),
            state: "random_state_123".to_string(),
            pkce_verifier: "random_verifier_456".to_string(),
            nonce: "random_nonce".into(),
        };

        let json = serde_json::to_string(&auth_url).unwrap();
        assert!(json.contains("accounts.google.com"));
        assert!(json.contains("random_state_123"));
        assert!(json.contains("random_verifier_456"));
    }

    #[test]
    fn test_oauth_user_with_empty_optional_fields() {
        let user = OAuthUser {
            google_sub: "123456".to_string(),
            email: "test@example.com".to_string(),
            email_verified: false,
            name: None,
            given_name: None,
            family_name: None,
            picture: None,
        };

        assert_eq!(user.google_sub, "123456");
        assert_eq!(user.email, "test@example.com");
        assert!(!user.email_verified);
        assert!(user.name.is_none());
        assert!(user.given_name.is_none());
        assert!(user.family_name.is_none());
        assert!(user.picture.is_none());
    }
    #[test]
    fn userinfo_must_match_verified_identity_and_email() {
        let user = OAuthUser {
            google_sub: "subject".into(),
            email: "test@example.invalid".into(),
            email_verified: true,
            name: None,
            given_name: None,
            family_name: None,
            picture: None,
        };
        let profile = |sub: &str, email: &str, verified: bool| GoogleUserInfo {
            sub: sub.into(),
            email: email.into(),
            email_verified: verified,
            name: Some("Test".into()),
            given_name: None,
            family_name: None,
            picture: None,
        };
        assert!(apply_user_info(user.clone(), profile("other", &user.email, true)).is_err());
        assert!(
            apply_user_info(
                user.clone(),
                profile(&user.google_sub, "other@example.invalid", true)
            )
            .is_err()
        );
        assert!(
            apply_user_info(user.clone(), profile(&user.google_sub, &user.email, false)).is_err()
        );
        assert_eq!(
            apply_user_info(user.clone(), profile(&user.google_sub, &user.email, true))
                .unwrap()
                .name
                .as_deref(),
            Some("Test")
        );
    }

    #[test]
    fn token_response_preserves_id_token_and_supports_missing_token_rejection() {
        type Response =
            oauth2::StandardTokenResponse<GoogleTokenFields, oauth2::basic::BasicTokenType>;
        let response: Response = serde_json::from_str(
            r#"{"access_token":"access","token_type":"Bearer","id_token":"signed-id"}"#,
        )
        .unwrap();
        assert_eq!(
            response.extra_fields().id_token.as_deref(),
            Some("signed-id")
        );
        let response: Response =
            serde_json::from_str(r#"{"access_token":"access","token_type":"Bearer"}"#).unwrap();
        assert!(response.extra_fields().id_token.is_none());
    }
}
