//! Authentication API handlers.
//!
//! Implements the authentication REST API endpoints:
//! - GET /api/auth/{google,oidc}/login - Get OAuth authorization URL
//! - POST /api/auth/{google,oidc}/callback - Exchange auth code for tokens
//! - POST /api/auth/refresh - Refresh access token
//! - POST /api/auth/logout - Revoke refresh token
//! - POST /api/auth/logout-all - Revoke all refresh tokens
//! - GET /api/account/me - Get current user info
//! - PATCH /api/account/profile - Update profile
//! - PATCH /api/auth/me/nickname - Update nickname
//! - POST /api/auth/migrate-session-tracks - Migrate anonymous tracks
//! - DELETE /api/account - Delete user account

use axum::{
    Extension, Json,
    extract::{ConnectInfo, State},
    http::{HeaderMap, StatusCode, header::SET_COOKIE},
    response::IntoResponse,
};

use cookie::{Cookie, SameSite};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;
use tracing::info;

use crate::auth::config::{AUTH_CONFIG, Provider};
use crate::auth::{
    self, AuthError, AuthUser, OptionalAuthUser, TokenUser, check_suspicious_activity,
    create_access_token, create_refresh_token, exchange_code_for_user, generate_authorization_url,
    get_config, is_auth_configured, is_new_ip_for_user, is_rate_limited, record_login_attempt,
    revoke_all_user_tokens, revoke_refresh_token, rotate_refresh_token, validate_refresh_token,
};
use crate::db::{self, User};
use crate::error::{AppError, Result};
use crate::metrics;

/// Response for OAuth login initiation.
#[derive(Debug, Serialize)]
pub struct LoginResponse {
    pub authorization_url: String,
    pub state: String,
}

/// Response for successful authentication.
#[derive(Debug, Serialize)]
pub struct AuthResponse {
    pub user: UserResponse,
    pub access_token: String,
    pub expires_in: u64,
    pub is_new_user: bool,
}

/// User information response.
#[derive(Debug, Serialize)]
pub struct UserResponse {
    pub id: String,
    pub email: String,
    // Frontend expects name as a required string; default to empty string if None
    pub name: String,
    pub nickname: Option<String>,
    pub avatar_url: Option<String>,
    pub roles: Vec<String>,
}

impl From<User> for UserResponse {
    fn from(user: User) -> Self {
        Self {
            id: user.id.to_string(),
            email: user.email,
            name: user.name.unwrap_or_default(),
            nickname: user.nickname,
            avatar_url: user.avatar_url,
            roles: user.roles,
        }
    }
}

/// Set access and refresh token cookies on the response headers.
fn set_auth_cookies(
    headers: &mut HeaderMap,
    access_token: &str,
    refresh_token: &str,
    config: &crate::auth::AuthConfig,
) {
    let refresh_cookie = Cookie::build(("refresh_token", refresh_token.to_owned()))
        .http_only(true)
        .secure(true)
        .same_site(SameSite::Strict)
        .path("/api/auth")
        .max_age(cookie::time::Duration::seconds(
            config.refresh_token_expiry_secs as i64,
        ))
        .build();
    headers.insert(
        SET_COOKIE,
        refresh_cookie
            .to_string()
            .parse()
            .expect("valid cookie header"),
    );

    let access_cookie = Cookie::build(("access_token", access_token.to_owned()))
        .http_only(true)
        .secure(true)
        .same_site(SameSite::Strict)
        .path("/")
        .max_age(cookie::time::Duration::seconds(
            config.access_token_expiry_secs as i64,
        ))
        .build();
    headers.append(
        SET_COOKIE,
        access_cookie
            .to_string()
            .parse()
            .expect("valid cookie header"),
    );
}

/// Clear access and refresh token cookies (set to empty with ZERO max-age).
fn clear_auth_cookies(headers: &mut HeaderMap) {
    let clear_refresh = Cookie::build(("refresh_token", ""))
        .http_only(true)
        .secure(true)
        .same_site(SameSite::Strict)
        .path("/api/auth")
        .max_age(cookie::time::Duration::ZERO)
        .build();
    headers.insert(
        SET_COOKIE,
        clear_refresh
            .to_string()
            .parse()
            .expect("valid cookie header"),
    );

    let clear_access = Cookie::build(("access_token", ""))
        .http_only(true)
        .secure(true)
        .same_site(SameSite::Strict)
        .path("/")
        .max_age(cookie::time::Duration::ZERO)
        .build();
    headers.append(
        SET_COOKIE,
        clear_access
            .to_string()
            .parse()
            .expect("valid cookie header"),
    );
}

/// Request for OAuth callback.
#[derive(Debug, Deserialize)]
pub struct CallbackRequest {
    pub code: String,
    pub state: String,
}

/// Response for token refresh.
#[derive(Debug, Serialize)]
pub struct RefreshResponse {
    pub access_token: String,
    pub expires_in: u64,
}

#[derive(Serialize, Deserialize)]
struct OAuthFlowClaims {
    issuer: String,
    client_id: String,
    redirect_uri: String,
    state: String,
    verifier: String,
    nonce: String,
    exp: usize,
    aud: String,
}

fn oauth_cookie(provider: &Provider, value: String, expires: bool) -> Cookie<'static> {
    Cookie::build(("oauth_flow", value))
        .path(format!("/api/auth/{}", provider.key()))
        .http_only(true)
        .same_site(SameSite::Lax)
        .secure(
            get_config().frontend_base_url.starts_with("https://")
                || provider.redirect_uri.starts_with("https://"),
        )
        .max_age(if expires {
            cookie::time::Duration::ZERO
        } else {
            cookie::time::Duration::minutes(10)
        })
        .build()
}

fn no_store(response: impl IntoResponse) -> axum::response::Response {
    let mut response = response.into_response();
    response.headers_mut().insert(
        axum::http::header::CACHE_CONTROL,
        axum::http::HeaderValue::from_static("no-store"),
    );
    response.headers_mut().insert(
        axum::http::header::PRAGMA,
        axum::http::HeaderValue::from_static("no-cache"),
    );
    response
}

pub async fn google_login(pool: State<Arc<PgPool>>) -> axum::response::Response {
    no_store(complete_login(pool, AUTH_CONFIG.as_ref().and_then(|c| c.google.as_ref())).await)
}

pub async fn oidc_login(pool: State<Arc<PgPool>>) -> axum::response::Response {
    no_store(complete_login(pool, AUTH_CONFIG.as_ref().and_then(|c| c.oidc.as_ref())).await)
}

async fn complete_login(
    State(pool): State<Arc<PgPool>>,
    provider: Option<&Provider>,
) -> Result<impl IntoResponse> {
    let provider = provider.ok_or(AuthError::AuthNotConfigured)?;
    let auth_url = generate_authorization_url(provider).await?;
    db::register_oauth_flow(&pool, &auth_url.state).await?;
    let claims = OAuthFlowClaims {
        issuer: provider.issuer.clone(),
        client_id: provider.client_id.clone(),
        redirect_uri: provider.redirect_uri.clone(),
        state: auth_url.state.clone(),
        verifier: auth_url.pkce_verifier,
        nonce: auth_url.nonce,
        exp: (chrono::Utc::now().timestamp() + 600) as usize,
        aud: "trackly-oauth".into(),
    };
    let key = jsonwebtoken::EncodingKey::from_secret(get_config().jwt_secret.as_bytes())
        .map_err(|_| AppError::BadRequest("OAuth initiation failed".into()))?;
    let token = jsonwebtoken::encode(&jsonwebtoken::Header::default(), &claims, &key)
        .map_err(|_| AppError::BadRequest("OAuth initiation failed".into()))?;
    let mut headers = HeaderMap::new();
    headers.append(
        SET_COOKIE,
        oauth_cookie(provider, token, false)
            .to_string()
            .parse()
            .map_err(|_| AppError::BadRequest("OAuth initiation failed".into()))?,
    );
    Ok((
        headers,
        Json(LoginResponse {
            authorization_url: auth_url.url,
            state: auth_url.state,
        }),
    ))
}

/// Handle Google OAuth callback.
///
/// POST /api/auth/google/callback
///
/// Exchanges authorization code for tokens, creates/updates user,
/// and sets both cookies. Only the access token is exposed in JSON.
pub async fn google_callback(
    pool: State<Arc<PgPool>>,
    headers: HeaderMap,
    peer: Option<Extension<ConnectInfo<SocketAddr>>>,
    request: std::result::Result<Json<CallbackRequest>, axum::extract::rejection::JsonRejection>,
) -> axum::response::Response {
    callback(
        AUTH_CONFIG.as_ref().and_then(|c| c.google.as_ref()),
        pool,
        headers,
        peer,
        request,
    )
    .await
}

pub async fn oidc_callback(
    pool: State<Arc<PgPool>>,
    headers: HeaderMap,
    peer: Option<Extension<ConnectInfo<SocketAddr>>>,
    request: std::result::Result<Json<CallbackRequest>, axum::extract::rejection::JsonRejection>,
) -> axum::response::Response {
    callback(
        AUTH_CONFIG.as_ref().and_then(|c| c.oidc.as_ref()),
        pool,
        headers,
        peer,
        request,
    )
    .await
}

async fn callback(
    provider: Option<&Provider>,
    pool: State<Arc<PgPool>>,
    headers: HeaderMap,
    peer: Option<Extension<ConnectInfo<SocketAddr>>>,
    request: std::result::Result<Json<CallbackRequest>, axum::extract::rejection::JsonRejection>,
) -> axum::response::Response {
    let Some(provider) = provider else {
        return no_store(AppError::from(AuthError::AuthNotConfigured));
    };
    let peer = peer.map(|Extension(ConnectInfo(address))| address);
    let mut response = match request {
        Ok(request) => complete_callback(provider, pool, headers, peer, request)
            .await
            .into_response(),
        Err(rejection) => rejection.into_response(),
    };
    // Always clear the browser binding, including rejected or failed exchanges.
    if let Ok(value) = oauth_cookie(provider, String::new(), true)
        .to_string()
        .parse()
    {
        response.headers_mut().append(SET_COOKIE, value);
    }
    no_store(response)
}

async fn complete_callback(
    provider: &Provider,
    State(pool): State<Arc<PgPool>>,
    headers: HeaderMap,
    peer: Option<SocketAddr>,
    Json(request): Json<CallbackRequest>,
) -> Result<impl IntoResponse> {
    let token = headers
        .get(axum::http::header::COOKIE)
        .and_then(|h| h.to_str().ok())
        .and_then(|raw| {
            raw.split(';')
                .filter_map(|part| Cookie::parse(part.trim()).ok())
                .find(|cookie| cookie.name() == "oauth_flow")
                .map(|cookie| cookie.value().to_owned())
        })
        .ok_or_else(|| AppError::BadRequest("Missing OAuth login flow".into()))?;
    let mut validation = jsonwebtoken::Validation::new(jsonwebtoken::Algorithm::HS256);
    validation.set_audience(&["trackly-oauth"]);
    validation.leeway = 0;
    let key = jsonwebtoken::DecodingKey::from_secret(get_config().jwt_secret.as_bytes())
        .map_err(|_| AppError::BadRequest("Invalid or expired OAuth login flow".into()))?;
    let flow = jsonwebtoken::decode::<OAuthFlowClaims>(&token, &key, &validation)
        .map_err(|_| AppError::BadRequest("Invalid or expired OAuth login flow".into()))?
        .claims;
    if flow.state != request.state
        || flow.issuer != provider.issuer
        || flow.client_id != provider.client_id
        || flow.redirect_uri != provider.redirect_uri
    {
        return Err(AppError::BadRequest("OAuth state mismatch".into()));
    }
    if !db::consume_oauth_flow(&pool, &flow.state).await? {
        return Err(AppError::BadRequest(
            "OAuth flow already consumed or expired".into(),
        ));
    }
    let client_ip = request_client_ip(&headers, peer);

    // Check rate limiting
    if is_rate_limited(&pool, client_ip.as_deref()).await? {
        record_login_attempt(
            provider,
            &pool,
            client_ip.as_deref(),
            None,
            false,
            Some("rate_limited"),
        )
        .await?;
        metrics::record_auth_rate_limit("login");
        metrics::record_auth_login_attempt(provider.key(), false);
        return Err(AppError::from(AuthError::RateLimited));
    }

    // Exchange code for user info
    let oauth_user =
        match exchange_code_for_user(provider, &request.code, &flow.nonce, &flow.verifier).await {
            Ok(user) => user,
            Err(e) => {
                record_login_attempt(
                    provider,
                    &pool,
                    client_ip.as_deref(),
                    None,
                    false,
                    Some(&e.to_string()),
                )
                .await?;
                metrics::record_auth_login_attempt(provider.key(), false);
                // Check suspicious activity even for failed attempts
                check_suspicious_activity(&pool, client_ip.as_deref(), None, false).await?;
                return Err(AppError::from(e));
            }
        };

    // Upsert user in database
    let (user, is_new_user) = db::upsert_identity(&pool, &provider.issuer, &oauth_user).await?;

    // Check if this is a new IP for the user
    let is_new_ip =
        !is_new_user && is_new_ip_for_user(&pool, user.id, client_ip.as_deref()).await?;

    // Record successful login
    record_login_attempt(
        provider,
        &pool,
        client_ip.as_deref(),
        Some(user.id),
        true,
        None,
    )
    .await?;
    metrics::record_auth_login_attempt(provider.key(), true);
    metrics::inc_auth_active_sessions();

    // Check for suspicious activity patterns
    check_suspicious_activity(&pool, client_ip.as_deref(), Some(user.id), is_new_ip).await?;

    // Track new user registration
    if is_new_user {
        metrics::record_auth_user_registration(provider.key());
    }

    // Generate tokens
    let token_user = TokenUser {
        user_id: user.id,
        email: user.email.clone(),
        name: user.name.clone().unwrap_or_default(),
        nickname: user.nickname.clone(),
        avatar_url: user.avatar_url.clone(),
    };

    let access_token = create_access_token(&token_user)?;
    let (refresh_token, _family_id) = create_refresh_token(&pool, user.id, None).await?;

    let config = get_config();

    // Build response with cookies
    let mut headers = HeaderMap::new();
    set_auth_cookies(&mut headers, &access_token, &refresh_token, config);

    info!(
        user_id = %user.id,
        is_new_user = is_new_user,
        provider = provider.key(),
        "User authenticated via OIDC"
    );

    let response = AuthResponse {
        user: user.into(),
        access_token,
        expires_in: config.access_token_expiry_secs,
        is_new_user,
    };

    Ok((headers, Json(response)))
}

/// Refresh access token.
///
/// POST /api/auth/refresh
///
/// Uses refresh token from HttpOnly cookie to get a new access token.
/// Implements token rotation for security.
pub async fn refresh_token(
    pool: State<Arc<PgPool>>,
    headers: HeaderMap,
) -> axum::response::Response {
    no_store(complete_refresh_token(pool, headers).await)
}

async fn complete_refresh_token(
    State(pool): State<Arc<PgPool>>,
    headers: HeaderMap,
) -> Result<impl IntoResponse> {
    if !is_auth_configured() {
        return Err(AppError::from(AuthError::AuthNotConfigured));
    }
    let start = std::time::Instant::now();

    // Extract refresh token from cookie
    let Some(refresh_token) = extract_refresh_token_from_cookie(&headers) else {
        let resp = StatusCode::NO_CONTENT.into_response();
        return Ok(resp);
    };

    // Validate refresh token
    let token = match validate_refresh_token(&pool, &refresh_token).await {
        Ok(t) => {
            metrics::observe_auth_token_validation("success", start.elapsed().as_secs_f64());
            t
        }
        Err(AuthError::TokenExpired) => {
            metrics::observe_auth_token_validation("expired", start.elapsed().as_secs_f64());
            metrics::record_auth_token_refresh("expired");
            return Err(AppError::from(AuthError::TokenExpired));
        }
        Err(AuthError::RefreshTokenRevoked) | Err(AuthError::TokenFamilyRevoked) => {
            metrics::observe_auth_token_validation("invalid", start.elapsed().as_secs_f64());
            metrics::record_auth_token_refresh("revoked");
            return Err(AppError::from(AuthError::RefreshTokenRevoked));
        }
        Err(e) => {
            metrics::observe_auth_token_validation("invalid", start.elapsed().as_secs_f64());
            metrics::record_auth_token_refresh("invalid");
            return Err(AppError::from(e));
        }
    };

    // Rotate the token
    let new_refresh_token = rotate_refresh_token(&pool, &token).await?;
    metrics::record_auth_token_refresh("success");

    // Get user info for new access token
    let user = db::get_user_by_id(&pool, token.user_id)
        .await?
        .ok_or(AppError::from(AuthError::UserNotFound))?;

    let token_user = TokenUser {
        user_id: user.id,
        email: user.email,
        name: user.name.unwrap_or_default(),
        nickname: user.nickname,
        avatar_url: user.avatar_url,
    };

    let access_token = create_access_token(&token_user)?;
    let config = get_config();

    // Set cookies
    let mut headers = HeaderMap::new();
    set_auth_cookies(&mut headers, &access_token, &new_refresh_token, config);

    let response = RefreshResponse {
        access_token,
        expires_in: config.access_token_expiry_secs,
    };

    Ok((headers, Json(response)).into_response())
}

/// Logout - revoke refresh token.
///
/// POST /api/auth/logout
pub async fn logout(
    State(pool): State<Arc<PgPool>>,
    auth_user: OptionalAuthUser,
    headers: HeaderMap,
) -> Result<impl IntoResponse> {
    // Extract refresh token from cookie (optional, user might not have one)
    if let Some(refresh_token) = extract_refresh_token_from_cookie(&headers) {
        // Revoke the entire family, including descendants from a concurrent refresh
        let token_hash = auth::hash_token(&refresh_token);
        revoke_refresh_token(&pool, &token_hash).await?;
        metrics::dec_auth_active_sessions();
    }

    if let Some(user) = auth_user.user() {
        info!(user_id = %user.user_id, "User logged out");
    }

    // Clear cookies
    let mut headers = HeaderMap::new();
    clear_auth_cookies(&mut headers);

    Ok((headers, StatusCode::NO_CONTENT))
}

/// Logout from all devices - revoke all refresh tokens.
///
/// POST /api/auth/logout-all
pub async fn logout_all(
    State(pool): State<Arc<PgPool>>,
    auth_user: AuthUser,
) -> Result<impl IntoResponse> {
    revoke_all_user_tokens(&pool, auth_user.user_id).await?;

    info!(user_id = %auth_user.user_id, "User logged out from all devices");

    // Clear cookies
    let mut headers = HeaderMap::new();
    clear_auth_cookies(&mut headers);

    Ok((headers, StatusCode::NO_CONTENT))
}

/// Get current user info.
///
/// GET /api/account/me
pub async fn get_current_user(
    State(pool): State<Arc<PgPool>>,
    auth_user: AuthUser,
) -> Result<Json<UserResponse>> {
    let user = db::get_user_by_id(&pool, auth_user.user_id)
        .await?
        .ok_or(AppError::from(AuthError::UserNotFound))?;

    Ok(Json(user.into()))
}

/// Update current user's nickname.
///
/// PATCH /api/auth/me/nickname
#[derive(Debug, Deserialize)]
pub struct UpdateNicknameRequest {
    pub nickname: Option<String>,
}

pub async fn update_nickname(
    State(pool): State<Arc<PgPool>>,
    auth_user: AuthUser,
    Json(request): Json<UpdateNicknameRequest>,
) -> Result<Json<UserResponse>> {
    // Validate nickname
    if let Some(ref nickname) = request.nickname {
        if nickname.len() > 50 {
            return Err(AppError::from(AuthError::InvalidInput(
                "Nickname too long (max 50 chars)".into(),
            )));
        }
        if nickname.trim().is_empty() {
            return Err(AppError::from(AuthError::InvalidInput(
                "Nickname cannot be empty".into(),
            )));
        }
    }

    let user =
        db::update_user_nickname(&pool, auth_user.user_id, request.nickname.as_deref()).await?;

    Ok(Json(user.into()))
}

/// Request for profile update.
#[derive(Debug, Deserialize)]
pub struct UpdateProfileRequest {
    pub name: Option<String>,
    pub nickname: Option<String>,
}

/// Update user profile.
///
/// PATCH /api/account/profile
///
/// Allows updating name and nickname fields.
pub async fn update_profile(
    State(pool): State<Arc<PgPool>>,
    auth_user: AuthUser,
    Json(request): Json<UpdateProfileRequest>,
) -> Result<Json<UserResponse>> {
    // Validate name if provided
    if let Some(ref name) = request.name {
        if name.trim().is_empty() {
            return Err(AppError::from(AuthError::InvalidInput(
                "Name cannot be empty".into(),
            )));
        }
        if name.len() > 100 {
            return Err(AppError::from(AuthError::InvalidInput(
                "Name too long (max 100 chars)".into(),
            )));
        }
    }

    // Validate nickname if provided
    if let Some(ref nickname) = request.nickname {
        if nickname.len() > 50 {
            return Err(AppError::from(AuthError::InvalidInput(
                "Nickname too long (max 50 chars)".into(),
            )));
        }
        if nickname.trim().is_empty() {
            return Err(AppError::from(AuthError::InvalidInput(
                "Nickname cannot be empty".into(),
            )));
        }
    }

    // Update name if provided
    if let Some(name) = &request.name {
        db::update_user_name(&pool, auth_user.user_id, name).await?;
    }

    // Update nickname if provided
    if request.nickname.is_some() {
        db::update_user_nickname(&pool, auth_user.user_id, request.nickname.as_deref()).await?;
    }

    // Fetch updated user
    let user = db::get_user_by_id(&pool, auth_user.user_id)
        .await?
        .ok_or(AppError::from(AuthError::UserNotFound))?;

    info!(user_id = %auth_user.user_id, "User profile updated");

    Ok(Json(user.into()))
}

/// Request for session track migration.
#[derive(Debug, Deserialize)]
pub struct MigrateSessionRequest {
    pub session_id: String,
}

/// Response for session track migration.
#[derive(Debug, Serialize)]
pub struct MigrateSessionResponse {
    pub tracks_migrated: u64,
    pub pois_migrated: u64,
}

/// Migrate anonymous session tracks to user account.
///
/// POST /api/auth/migrate-session-tracks
///
/// Implements FR-TRACK-001: Session track migration
pub async fn migrate_session_tracks(
    State(pool): State<Arc<PgPool>>,
    auth_user: AuthUser,
    Json(request): Json<MigrateSessionRequest>,
) -> Result<Json<MigrateSessionResponse>> {
    // Parse session_id
    let session_id = uuid::Uuid::parse_str(&request.session_id).map_err(|_| {
        metrics::record_auth_session_migration("failed");
        AppError::from(AuthError::InvalidInput(
            "Invalid session_id format (expected UUID)".into(),
        ))
    })?;

    let (tracks_migrated, pois_migrated) =
        db::migrate_session_data(&pool, auth_user.user_id, session_id).await?;

    metrics::record_auth_session_migration("success");

    info!(
        user_id = %auth_user.user_id,
        tracks_migrated = tracks_migrated,
        pois_migrated = pois_migrated,
        "Session data migrated to user account"
    );

    Ok(Json(MigrateSessionResponse {
        tracks_migrated,
        pois_migrated,
    }))
}

/// Response for account deletion.
#[derive(Debug, Serialize)]
pub struct DeleteAccountResponse {
    pub message: String,
    pub tracks_deleted: u64,
    pub pois_deleted: u64,
}

/// Delete user account.
///
/// DELETE /api/account
///
/// Implements FR-DELETE-001: Account Deletion Flow
pub async fn delete_account(
    State(pool): State<Arc<PgPool>>,
    auth_user: AuthUser,
) -> Result<impl IntoResponse> {
    let result = match db::delete_user_account(&pool, auth_user.user_id).await {
        Ok(r) => {
            metrics::record_auth_account_deletion("success");
            r
        }
        Err(e) => {
            metrics::record_auth_account_deletion("failed");
            return Err(e);
        }
    };

    info!(
        user_id = %auth_user.user_id,
        tracks_deleted = result.tracks_deleted,
        pois_deleted = result.pois_deleted,
        "User account deleted"
    );

    // Clear cookies
    let mut headers = HeaderMap::new();
    clear_auth_cookies(&mut headers);

    let response = DeleteAccountResponse {
        message: "Account deleted successfully".to_string(),
        tracks_deleted: result.tracks_deleted,
        pois_deleted: result.pois_deleted,
    };

    Ok((headers, Json(response)))
}

/// Helper to extract refresh token from HttpOnly cookie.
fn extract_refresh_token_from_cookie(headers: &HeaderMap) -> Option<String> {
    headers
        .get(axum::http::header::COOKIE)
        .and_then(|value| value.to_str().ok())
        .and_then(|cookies| {
            cookies.split(';').find_map(|cookie| {
                let cookie = cookie.trim();
                if cookie.starts_with("refresh_token=") {
                    Some(cookie.trim_start_matches("refresh_token=").to_string())
                } else {
                    None
                }
            })
        })
}

fn request_client_ip(headers: &HeaderMap, peer: Option<SocketAddr>) -> Option<String> {
    extract_client_ip_from_headers(headers).or_else(|| peer.map(|address| address.ip().to_string()))
}

/// Use forwarding headers only when a sanitizing reverse proxy is explicitly trusted.
fn extract_client_ip_from_headers(headers: &HeaderMap) -> Option<String> {
    if std::env::var("TRUST_PROXY_HEADERS").as_deref() != Ok("true") {
        return None;
    }
    // Check X-Forwarded-For
    if let Some(forwarded) = headers.get("X-Forwarded-For")
        && let Ok(value) = forwarded.to_str()
        && let Some(ip) = value.split(',').next()
    {
        let ip = ip.trim();
        if let Ok(ip) = ip.parse::<IpAddr>() {
            return Some(ip.to_string());
        }
    }

    // Check X-Real-IP
    if let Some(real_ip) = headers.get("X-Real-IP")
        && let Ok(value) = real_ip.to_str()
    {
        let ip = value.trim();
        if let Ok(ip) = ip.parse::<IpAddr>() {
            return Some(ip.to_string());
        }
    }

    None
}

#[cfg(test)]
mod tests;
