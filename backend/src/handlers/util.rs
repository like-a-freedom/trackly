//! Shared handler helpers: ownership checks and DB error mapping.

use crate::auth::OptionalAuthUser;
use crate::error::AppError;
use axum::http::{HeaderMap, StatusCode};
use uuid::Uuid;

/// Extract the anonymous session UUID from the `x-session-id` header.
///
/// Returns `None` when the header is missing, not valid UTF-8, or not a valid
/// UUID. Used by read-only handlers (view / search / export) that receive the
/// session via header instead of a request body.
pub fn session_id_from_headers(headers: &HeaderMap) -> Option<Uuid> {
    headers
        .get("x-session-id")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| Uuid::parse_str(s).ok())
}

/// Map a database error to a safe, generic `AppError`.
/// Internal details are never exposed to the client.
pub fn handle_db_error(err: sqlx::Error) -> AppError {
    match err {
        sqlx::Error::RowNotFound => AppError::NotFound,
        _ => AppError::Database(err),
    }
}

/// Check if the request has ownership of a track.
///
/// Ownership check priority:
/// 1. If user is authenticated (JWT), check user_id matches track.user_id
/// 2. Otherwise, check session_id matches track.session_id (anonymous ownership)
///
/// Returns Ok(()) if ownership is confirmed, Err(FORBIDDEN) otherwise.
pub fn check_track_ownership(
    track_user_id: Option<Uuid>,
    track_session_id: Option<Uuid>,
    auth_user: &OptionalAuthUser,
    request_session_id: Option<Uuid>,
) -> Result<(), StatusCode> {
    // Authenticated user check - takes priority
    if let Some(user) = auth_user.user() {
        if track_user_id == Some(user.user_id) {
            return Ok(());
        }
        // User is authenticated but doesn't own the track
        return Err(StatusCode::FORBIDDEN);
    }

    // Anonymous session check
    if let Some(req_session) = request_session_id
        && track_user_id.is_none()
        && track_session_id == Some(req_session)
    {
        return Ok(());
    }

    Err(StatusCode::FORBIDDEN)
}

/// Verify that the caller owns the track (async convenience wrapper).
///
/// Fetches ownership from the database, then delegates to
/// [`check_track_ownership`]. Returns `Ok(())` on success or
/// `Err(AppError::Forbidden)` on failure.
pub async fn verify_track_owner(
    pool: &std::sync::Arc<sqlx::PgPool>,
    track_id: uuid::Uuid,
    auth_user: &OptionalAuthUser,
    session_id: Option<uuid::Uuid>,
) -> Result<(), AppError> {
    let (track_session_id, track_user_id) = crate::db::get_track_ownership(pool, track_id)
        .await
        .map_err(handle_db_error)?;
    check_track_ownership(track_user_id, track_session_id, auth_user, session_id)
        .map_err(|_| AppError::Forbidden)?;
    Ok(())
}

/// Whether the request identity owns the track.
///
/// Uses the same precedence as [`check_track_ownership`]: an authenticated
/// request is evaluated against `user_id` only.
pub fn viewer_owns_track(
    track_user_id: Option<Uuid>,
    track_session_id: Option<Uuid>,
    auth_user: &OptionalAuthUser,
    request_session_id: Option<Uuid>,
) -> bool {
    check_track_ownership(
        track_user_id,
        track_session_id,
        auth_user,
        request_session_id,
    )
    .is_ok()
}

/// Ensure the caller may read a track.
///
/// Public tracks are visible to everyone. Private tracks are visible only to
/// their owner. Non-owners get `NotFound` rather than `Forbidden` so private
/// track ids cannot be probed for existence.
pub async fn ensure_track_visible(
    pool: &std::sync::Arc<sqlx::PgPool>,
    track_id: uuid::Uuid,
    auth_user: &OptionalAuthUser,
    request_session_id: Option<Uuid>,
) -> Result<(), AppError> {
    let visibility = crate::db::get_track_visibility(pool, track_id)
        .await
        .map_err(handle_db_error)?
        .ok_or(AppError::NotFound)?;

    if visibility.is_public
        || viewer_owns_track(
            visibility.user_id,
            visibility.session_id,
            auth_user,
            request_session_id,
        )
    {
        return Ok(());
    }

    Err(AppError::NotFound)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::AuthUser;

    fn make_auth_user(user_id: Uuid) -> OptionalAuthUser {
        OptionalAuthUser(Some(AuthUser {
            user_id,
            email: "test@example.com".to_string(),
            name: Some("Test".to_string()),
            nickname: None,
            avatar_url: None,
            roles: vec!["user".to_string()],
            claims: crate::auth::Claims {
                sub: user_id.to_string(),
                email: "test@example.com".to_string(),
                name: "Test".to_string(),
                nickname: None,
                avatar_url: None,
                roles: vec!["user".to_string()],
                exp: 0,
                iat: 0,
                iss: "trackly-app".to_string(),
                aud: "trackly-web".to_string(),
            },
        }))
    }

    #[test]
    fn account_owned_track_rejects_the_previous_anonymous_session() {
        let session_id = Uuid::new_v4();
        assert_eq!(
            check_track_ownership(
                Some(Uuid::new_v4()),
                Some(session_id),
                &OptionalAuthUser(None),
                Some(session_id),
            ),
            Err(StatusCode::FORBIDDEN)
        );
    }

    #[test]
    fn test_check_track_ownership_with_authenticated_user() {
        let user_id = Uuid::new_v4();
        let track_user_id = Some(user_id);
        let track_session_id = Some(Uuid::new_v4());

        let auth_user = make_auth_user(user_id);
        let result = check_track_ownership(track_user_id, track_session_id, &auth_user, None);
        assert_eq!(result, Ok(()));
    }

    #[test]
    fn test_check_track_ownership_wrong_user() {
        let user_id = Uuid::new_v4();
        let other_user = Uuid::new_v4();
        let track_session_id = Some(Uuid::new_v4());

        let auth_user = make_auth_user(other_user);
        let result = check_track_ownership(
            Some(user_id),
            track_session_id,
            &auth_user,
            Some(Uuid::new_v4()),
        );
        assert_eq!(result, Err(StatusCode::FORBIDDEN));
    }

    #[test]
    fn test_check_track_ownership_with_session() {
        let session_id = Uuid::new_v4();

        let auth_user = OptionalAuthUser(None);
        let result = check_track_ownership(None, Some(session_id), &auth_user, Some(session_id));
        assert_eq!(result, Ok(()));
    }

    #[test]
    fn test_check_track_ownership_wrong_session() {
        let session_id = Uuid::new_v4();

        let auth_user = OptionalAuthUser(None);
        let result =
            check_track_ownership(None, Some(session_id), &auth_user, Some(Uuid::new_v4()));
        assert_eq!(result, Err(StatusCode::FORBIDDEN));
    }

    #[test]
    fn test_check_track_ownership_no_auth() {
        let auth_user = OptionalAuthUser(None);
        let result =
            check_track_ownership(Some(Uuid::new_v4()), Some(Uuid::new_v4()), &auth_user, None);
        assert_eq!(result, Err(StatusCode::FORBIDDEN));
    }

    #[test]
    fn test_handle_db_error_not_found() {
        let error = sqlx::Error::RowNotFound;
        std::assert_matches!(handle_db_error(error), AppError::NotFound);
    }

    #[test]
    fn test_session_id_from_headers_parses_valid_uuid() {
        let uuid = Uuid::new_v4();
        let mut headers = HeaderMap::new();
        headers.insert("x-session-id", uuid.to_string().parse().unwrap());
        assert_eq!(session_id_from_headers(&headers), Some(uuid));
    }

    #[test]
    fn test_session_id_from_headers_missing_or_invalid() {
        // Missing header
        assert_eq!(session_id_from_headers(&HeaderMap::new()), None);
        // Present but not a UUID
        let mut headers = HeaderMap::new();
        headers.insert("x-session-id", "not-a-uuid".parse().unwrap());
        assert_eq!(session_id_from_headers(&headers), None);
    }

    #[test]
    fn test_viewer_owns_track_session_owner() {
        let session_id = Uuid::new_v4();
        let auth_user = OptionalAuthUser(None);
        assert!(viewer_owns_track(
            None,
            Some(session_id),
            &auth_user,
            Some(session_id)
        ));
    }

    #[test]
    fn test_viewer_does_not_own_track_with_another_session() {
        let auth_user = OptionalAuthUser(None);
        assert!(!viewer_owns_track(
            None,
            Some(Uuid::new_v4()),
            &auth_user,
            Some(Uuid::new_v4())
        ));
    }

    #[test]
    fn test_authenticated_user_ignores_matching_session_id() {
        // An authenticated request must match user_id only. A stale/forged
        // x-session-id matching the track must not grant ownership.
        let track_session_id = Uuid::new_v4();
        let auth_user = make_auth_user(Uuid::new_v4());
        assert!(!viewer_owns_track(
            Some(Uuid::new_v4()),
            Some(track_session_id),
            &auth_user,
            Some(track_session_id)
        ));
    }

    #[test]
    fn test_authenticated_user_owns_track_by_user_id() {
        let user_id = Uuid::new_v4();
        let auth_user = make_auth_user(user_id);
        assert!(viewer_owns_track(
            Some(user_id),
            Some(Uuid::new_v4()),
            &auth_user,
            None
        ));
    }
}
