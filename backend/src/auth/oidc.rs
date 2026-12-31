//! ID token verification with separate trust and key caches per issuer.
use super::config::GOOGLE_ISSUER;
use std::time::{Duration, Instant};

use jsonwebtoken::{Algorithm, DecodingKey, Validation, decode, decode_header, jwk::JwkSet};
use serde::Deserialize;
use std::sync::LazyLock;
use tokio::sync::Mutex;

use super::{errors::AuthError, oauth::OAuthUser};

static CUSTOM_KEYS: Mutex<Option<CachedKeys>> = Mutex::const_new(None);
static GOOGLE_KEYS: LazyLock<Mutex<Option<CachedKeys>>> = LazyLock::new(|| Mutex::new(None));

struct CachedKeys {
    keys: JwkSet,
    expires: Instant,
}

#[derive(Clone, Deserialize)]
#[serde(untagged)]
enum Audience {
    Single(String),
    Multiple(Vec<String>),
}

#[derive(Clone, Deserialize)]
struct IdClaims {
    sub: String,
    aud: Audience,
    azp: Option<String>,
    exp: u64,
    iat: u64,
    nonce: String,
    email: String,
    email_verified: bool,
    name: Option<String>,
    given_name: Option<String>,
    family_name: Option<String>,
    picture: Option<String>,
}

#[cfg(test)]
fn validate_id_token(
    token: &str,
    keys: &JwkSet,
    client_id: &str,
    nonce: &str,
) -> Result<OAuthUser, AuthError> {
    validate_for_issuer(token, keys, client_id, nonce, GOOGLE_ISSUER)
}

fn supported_algorithm(alg: Algorithm, issuer: &str) -> bool {
    alg == Algorithm::RS256 || (issuer != GOOGLE_ISSUER && alg == Algorithm::EdDSA)
}

fn validate_for_issuer(
    token: &str,
    keys: &JwkSet,
    client_id: &str,
    nonce: &str,
    issuer: &str,
) -> Result<OAuthUser, AuthError> {
    let header = decode_header(token).map_err(|_| AuthError::InvalidIdToken)?;
    if !supported_algorithm(header.alg, issuer) {
        return Err(AuthError::InvalidIdToken);
    }
    let key = header
        .kid
        .as_deref()
        .and_then(|kid| keys.find(kid))
        .ok_or(AuthError::InvalidIdToken)?;
    use jsonwebtoken::jwk::{AlgorithmParameters, EllipticCurve, PublicKeyUse};
    if key
        .common
        .key_algorithm
        .is_some_and(|alg| alg != header.alg.into())
        || key
            .common
            .public_key_use
            .as_ref()
            .is_some_and(|usage| *usage != PublicKeyUse::Signature)
        || !match (&key.algorithm, header.alg) {
            (AlgorithmParameters::RSA(_), Algorithm::RS256) => true,
            (AlgorithmParameters::OctetKeyPair(pair), Algorithm::EdDSA) => {
                pair.curve == EllipticCurve::Ed25519
            }
            _ => false,
        }
    {
        return Err(AuthError::InvalidIdToken);
    }
    let key = DecodingKey::from_jwk(key).map_err(|_| AuthError::InvalidIdToken)?;
    let mut validation = Validation::new(header.alg);
    if issuer == GOOGLE_ISSUER {
        validation.set_issuer(&[GOOGLE_ISSUER, "accounts.google.com"]);
    } else {
        validation.set_issuer(&[issuer]);
    }
    validation.set_audience(&[client_id]);
    validation.set_required_spec_claims(&["iss", "aud", "sub", "exp", "iat"]);
    validation.leeway = 0;
    validation.validate_nbf = true;
    let claims = decode::<IdClaims>(token, &key, &validation)
        .map_err(|_| AuthError::InvalidIdToken)?
        .claims;
    let now = jsonwebtoken::get_current_timestamp();
    let multiple_audiences =
        matches!(&claims.aud, Audience::Multiple(audiences) if audiences.len() > 1);
    // This web application trusts only its configured client, with no sibling audiences.
    let untrusted_audience = match &claims.aud {
        Audience::Single(audience) => audience != client_id,
        Audience::Multiple(audiences) => {
            audiences.is_empty() || audiences.iter().any(|audience| audience != client_id)
        }
    };
    if untrusted_audience
        || claims.exp <= now
        || claims.iat > now.saturating_add(60)
        || claims.iat >= claims.exp
        || claims.sub.is_empty()
        || claims.sub.len() > 255
        || nonce.is_empty()
        || claims.nonce != nonce
        || claims.azp.as_deref().is_some_and(|azp| azp != client_id)
        || (multiple_audiences && claims.azp.as_deref() != Some(client_id))
    {
        return Err(AuthError::InvalidIdToken);
    }
    if !claims.email_verified {
        return Err(AuthError::EmailNotVerified);
    }
    if claims.email.trim().is_empty() {
        return Err(AuthError::MissingEmail);
    }
    Ok(OAuthUser {
        google_sub: claims.sub,
        email: claims.email,
        email_verified: true,
        name: claims.name,
        given_name: claims.given_name,
        family_name: claims.family_name,
        picture: claims.picture,
    })
}

async fn verify_with_cache(
    token: &str,
    client_id: &str,
    nonce: &str,
    http: &reqwest::Client,
    endpoint: &str,
    issuer: &str,
    cache: &Mutex<Option<CachedKeys>>,
) -> Result<OAuthUser, AuthError> {
    let header = decode_header(token).map_err(|_| AuthError::InvalidIdToken)?;
    if !supported_algorithm(header.alg, issuer) {
        return Err(AuthError::InvalidIdToken);
    }
    let kid = header.kid.as_deref().ok_or(AuthError::InvalidIdToken)?;
    // Serialize refreshes. An unknown kid refreshes even a fresh set to support rotation.
    let mut cached = cache.lock().await;
    let needs_refresh = cached
        .as_ref()
        .is_none_or(|entry| entry.expires <= Instant::now() || entry.keys.find(kid).is_none());
    if needs_refresh {
        let response = http
            .get(endpoint)
            .send()
            .await
            .map_err(|_| AuthError::InvalidIdToken)?
            .error_for_status()
            .map_err(|_| AuthError::InvalidIdToken)?;
        let max_age = response
            .headers()
            .get(reqwest::header::CACHE_CONTROL)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| {
                value.split(',').find_map(|part| {
                    part.trim()
                        .strip_prefix("max-age=")?
                        .trim_matches('"')
                        .parse::<u64>()
                        .ok()
                })
            })
            .unwrap_or(300)
            .min(3600);
        let keys: JwkSet = response
            .json()
            .await
            .map_err(|_| AuthError::InvalidIdToken)?;
        *cached = Some(CachedKeys {
            keys,
            expires: Instant::now() + Duration::from_secs(max_age),
        });
    }
    let entry = cached.as_ref().ok_or(AuthError::InvalidIdToken)?;
    validate_for_issuer(token, &entry.keys, client_id, nonce, issuer)
}

pub(super) async fn verify_id_token(
    metadata: &super::discovery::Metadata,
    token: &str,
    client_id: &str,
    nonce: &str,
    http: &reqwest::Client,
) -> Result<OAuthUser, AuthError> {
    let cache = if metadata.issuer == GOOGLE_ISSUER {
        &*GOOGLE_KEYS
    } else {
        &CUSTOM_KEYS
    };
    verify_with_cache(
        token,
        client_id,
        nonce,
        http,
        &metadata.jwks_uri,
        &metadata.issuer,
        cache,
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use jsonwebtoken::{EncodingKey, Header, encode};
    use serde_json::{Value, json};

    fn claims() -> Value {
        let now = chrono::Utc::now().timestamp();
        json!({"iss":"https://accounts.google.com", "aud":"client", "sub":"subject",
            "exp":now+300, "iat":now, "nonce":"nonce", "email":"test@example.invalid",
            "email_verified":true, "name":"Test"})
    }

    fn token(claims: &Value) -> String {
        let mut header = Header::new(jsonwebtoken::Algorithm::RS256);
        header.kid = Some("test-key".into());
        encode(
            &header,
            claims,
            &EncodingKey::from_rsa_pem(include_bytes!("testdata/oidc-test-private.pem")).unwrap(),
        )
        .unwrap()
    }

    fn verify(
        claims: &Value,
    ) -> Result<super::super::oauth::OAuthUser, super::super::errors::AuthError> {
        let keys = serde_json::from_str(include_str!("testdata/oidc-test-jwks.json")).unwrap();
        validate_id_token(&token(claims), &keys, "client", "nonce")
    }

    #[tokio::test]
    async fn custom_exchange_uses_basic_auth_pkce_and_signed_claims_without_google() {
        use crate::auth::{config::Provider, discovery::Metadata};
        let mut server = mockito::Server::new_async().await;
        let issuer = "https://id.example.org/realms/trails";
        let provider = Provider {
            issuer: issuer.into(),
            client_id: "client".into(),
            client_secret: "secret".into(),
            redirect_uri: "https://trackly.test/auth/oidc/callback".into(),
            name: "Example ID".into(),
        };
        let metadata = Metadata {
            issuer: issuer.into(),
            authorization_endpoint: format!("{issuer}/authorize"),
            token_endpoint: format!("{}/token", server.url()),
            jwks_uri: format!("{}/keys", server.url()),
        };
        let mut c = claims();
        c["iss"] = json!(issuer);
        let token_response = server
            .mock("POST", "/token")
            .match_header("authorization", "Basic Y2xpZW50OnNlY3JldA==")
            .match_body(mockito::Matcher::AllOf(vec![
                mockito::Matcher::UrlEncoded("code_verifier".into(), "verifier".into()),
                mockito::Matcher::UrlEncoded("redirect_uri".into(), provider.redirect_uri.clone()),
                mockito::Matcher::UrlEncoded("code".into(), "code".into()),
            ]))
            .with_header("content-type", "application/json")
            .with_body(
                json!({"access_token":"fixture","token_type":"Bearer","id_token":token(&c)})
                    .to_string(),
            )
            .create_async()
            .await;
        let keys = server
            .mock("GET", "/keys")
            .with_body(include_str!("testdata/oidc-test-jwks.json"))
            .create_async()
            .await;
        let user = super::super::oauth::exchange(
            &provider,
            &metadata,
            reqwest::Client::new(),
            "code",
            "nonce",
            "verifier",
        )
        .await
        .unwrap();
        assert_eq!(user.google_sub, "subject");
        token_response.assert_async().await;
        keys.assert_async().await;
    }

    #[test]
    fn rauthy_ed25519_is_accepted_only_for_custom_issuers() {
        let keys =
            serde_json::from_value(json!({"keys":[{"kty":"OKP","alg":"EdDSA","crv":"Ed25519",
            "x":"sMhmnWJlgCV-7iT2-ARLFWXKiY5gP6mDCLWSDp_vQMI","use":"sig","kid":"test-ed"}]}))
            .unwrap();
        let mut header = Header::new(Algorithm::EdDSA);
        header.kid = Some("test-ed".into());
        let key =
            EncodingKey::from_ed_pem(include_bytes!("testdata/oidc-test-ed25519.pem")).unwrap();
        let mut c = claims();
        assert!(
            validate_id_token(
                &encode(&header, &c, &key).unwrap(),
                &keys,
                "client",
                "nonce"
            )
            .is_err()
        );
        let issuer = "https://id.example.org/auth/v1";
        c["iss"] = json!(issuer);
        let signed = encode(&header, &c, &key).unwrap();
        assert!(validate_for_issuer(&signed, &keys, "client", "nonce", issuer).is_ok());
        assert!(validate_for_issuer(&signed, &keys, "client", "wrong", issuer).is_err());
    }

    #[test]
    fn custom_tokens_require_the_exact_configured_issuer() {
        let keys = serde_json::from_str(include_str!("testdata/oidc-test-jwks.json")).unwrap();
        let mut c = claims();
        let issuer = "https://id.example.org/auth/v1";
        assert!(validate_for_issuer(&token(&c), &keys, "client", "nonce", issuer).is_err());
        c["iss"] = json!(issuer);
        assert!(validate_for_issuer(&token(&c), &keys, "client", "nonce", issuer).is_ok());
        assert!(verify(&c).is_err());
    }

    #[test]
    fn accepts_signed_google_identity_and_both_google_issuers() {
        let mut c = claims();
        assert_eq!(verify(&c).unwrap().google_sub, "subject");
        c["iss"] = json!("accounts.google.com");
        assert!(verify(&c).is_ok());
    }

    #[test]
    fn rejects_invalid_identity_claims() {
        for (claim, value) in [
            ("iss", json!("https://evil.invalid")),
            ("aud", json!("another-client")),
            ("azp", json!("another-client")),
            ("nonce", json!("another-login")),
            ("exp", json!(0)),
            ("nbf", json!(chrono::Utc::now().timestamp() + 300)),
            ("iat", json!(chrono::Utc::now().timestamp() + 300)),
            ("sub", json!("")),
            ("email", json!("")),
            ("email_verified", json!(false)),
        ] {
            let mut c = claims();
            c[claim] = value;
            assert!(verify(&c).is_err(), "accepted invalid {claim}");
        }
        for claim in [
            "iss",
            "aud",
            "sub",
            "exp",
            "iat",
            "nonce",
            "email",
            "email_verified",
        ] {
            let mut c = claims();
            c.as_object_mut().unwrap().remove(claim);
            assert!(verify(&c).is_err(), "accepted missing {claim}");
        }
    }

    #[test]
    fn rejects_additional_untrusted_audiences_even_with_matching_authorized_party() {
        let mut c = claims();
        c["aud"] = json!(["client", "other"]);
        assert!(verify(&c).is_err());
        c["azp"] = json!("client");
        assert!(verify(&c).is_err());
        c["aud"] = json!(["client"]);
        assert!(verify(&c).is_ok());
    }

    #[test]
    fn rejects_unknown_keys_and_wrong_signing_algorithm() {
        let keys = serde_json::from_str(include_str!("testdata/oidc-test-jwks.json")).unwrap();
        let unsigned = encode(
            &Header::default(),
            &claims(),
            &EncodingKey::from_secret(b"untrusted").unwrap(),
        )
        .unwrap();
        assert!(validate_id_token(&unsigned, &keys, "client", "nonce").is_err());
        assert!(
            validate_id_token(
                &token(&claims()),
                &jsonwebtoken::jwk::JwkSet { keys: vec![] },
                "client",
                "nonce"
            )
            .is_err()
        );
    }
    #[test]
    fn rejects_tampered_signature_and_missing_nonce_binding() {
        let keys = serde_json::from_str(include_str!("testdata/oidc-test-jwks.json")).unwrap();
        let valid = token(&claims());
        let mut parts: Vec<_> = valid.split('.').map(str::to_owned).collect();
        let replacement = if parts[2].starts_with('A') { "B" } else { "A" };
        parts[2].replace_range(..1, replacement);
        assert!(validate_id_token(&parts.join("."), &keys, "client", "nonce").is_err());
        assert!(validate_id_token(&valid, &keys, "client", "").is_err());
    }

    #[tokio::test]
    async fn caches_keys_and_refreshes_for_rotation_and_expiry() {
        let mut server = mockito::Server::new_async().await;
        let keys = include_str!("testdata/oidc-test-jwks.json");
        let cache = Mutex::new(None);
        let http = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .unwrap();
        let first = server
            .mock("GET", "/keys")
            .with_header("cache-control", "public, max-age=3600")
            .with_body(keys)
            .expect(1)
            .create_async()
            .await;
        let endpoint = format!("{}/keys", server.url());
        for _ in 0..2 {
            assert!(
                verify_with_cache(
                    &token(&claims()),
                    "client",
                    "nonce",
                    &http,
                    &endpoint,
                    GOOGLE_ISSUER,
                    &cache
                )
                .await
                .is_ok()
            );
        }
        first.assert_async().await;
        first.remove_async().await;
        // A newly introduced signing kid must refresh the still-valid cache.
        cache.lock().await.as_mut().unwrap().keys.keys[0]
            .common
            .key_id = Some("old-key".into());
        let rotation = server
            .mock("GET", "/keys")
            .with_body(keys)
            .expect(1)
            .create_async()
            .await;
        assert!(
            verify_with_cache(
                &token(&claims()),
                "client",
                "nonce",
                &http,
                &endpoint,
                GOOGLE_ISSUER,
                &cache
            )
            .await
            .is_ok()
        );
        rotation.assert_async().await;
        rotation.remove_async().await;
        cache.lock().await.as_mut().unwrap().expires = Instant::now();
        let expired = server
            .mock("GET", "/keys")
            .with_body(keys)
            .expect(1)
            .create_async()
            .await;
        assert!(
            verify_with_cache(
                &token(&claims()),
                "client",
                "nonce",
                &http,
                &endpoint,
                GOOGLE_ISSUER,
                &cache
            )
            .await
            .is_ok()
        );
        expired.assert_async().await;
    }

    #[tokio::test]
    async fn rejects_failed_or_malformed_key_refresh_without_stale_fallback() {
        for (status, body) in [(503, "unavailable"), (200, "not-json")] {
            let mut server = mockito::Server::new_async().await;
            let failed = server
                .mock("GET", "/keys")
                .with_status(status)
                .with_body(body)
                .create_async()
                .await;
            let cache = Mutex::new(Some(CachedKeys {
                keys: serde_json::from_str(include_str!("testdata/oidc-test-jwks.json")).unwrap(),
                expires: Instant::now(),
            }));
            assert!(
                verify_with_cache(
                    &token(&claims()),
                    "client",
                    "nonce",
                    &reqwest::Client::new(),
                    &format!("{}/keys", server.url()),
                    GOOGLE_ISSUER,
                    &cache
                )
                .await
                .is_err()
            );
            failed.assert_async().await;
        }
    }
}
