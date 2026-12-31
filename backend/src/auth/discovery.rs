//! Discovery is anchored to the operator's issuer, never to a token or request.
use super::{
    config::{GOOGLE_ISSUER, Provider, https_url},
    errors::AuthError,
};
use serde::Deserialize;

#[derive(Deserialize)]
pub(super) struct Metadata {
    pub issuer: String,
    pub authorization_endpoint: String,
    pub token_endpoint: String,
    pub jwks_uri: String,
}

impl Metadata {
    fn validate(self, expected: &str) -> Result<Self, AuthError> {
        let origin = https_url(expected)
            .ok_or(AuthError::AuthNotConfigured)?
            .origin();
        if self.issuer != expected
            || [
                &self.authorization_endpoint,
                &self.token_endpoint,
                &self.jwks_uri,
            ]
            .iter()
            .any(|value| !https_url(value).is_some_and(|url| url.origin() == origin))
        {
            return Err(AuthError::OAuth2Error(
                "Untrusted OIDC discovery metadata".into(),
            ));
        }
        Ok(self)
    }
}

pub(super) fn http_client() -> Result<reqwest::Client, AuthError> {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|_| AuthError::OAuth2Error("Cannot initialize OIDC client".into()))
}

pub(super) async fn discover(
    provider: &Provider,
    http: &reqwest::Client,
) -> Result<Metadata, AuthError> {
    if provider.issuer == GOOGLE_ISSUER {
        return Ok(Metadata {
            issuer: GOOGLE_ISSUER.into(),
            authorization_endpoint: "https://accounts.google.com/o/oauth2/v2/auth".into(),
            token_endpoint: "https://oauth2.googleapis.com/token".into(),
            jwks_uri: "https://www.googleapis.com/oauth2/v3/certs".into(),
        });
    }
    let url = format!(
        "{}/.well-known/openid-configuration",
        provider.issuer.trim_end_matches('/')
    );
    let failure = |_| AuthError::OAuth2Error("OIDC discovery failed".into());
    http.get(url)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(failure)?
        .json::<Metadata>()
        .await
        .map_err(failure)?
        .validate(&provider.issuer)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn accepts_independent_endpoint_paths_from_discovery() {
        for issuer in [
            "https://login.example.org",
            "https://login.example.org/realms/trails/",
        ] {
            let metadata: Metadata = serde_json::from_value(serde_json::json!({
                "issuer": issuer,
                "authorization_endpoint": "https://login.example.org/connect/authorize",
                "token_endpoint": "https://login.example.org/oauth2/token",
                "jwks_uri": "https://login.example.org/signing-keys.json",
                "scopes_supported": ["openid", "email", "profile"]
            }))
            .unwrap();
            assert!(metadata.validate(issuer).is_ok());
        }
    }

    #[test]
    fn rejects_discovery_issuer_or_endpoint_substitution() {
        let issuer = "https://id.example.org/auth/v1";
        let metadata = || Metadata {
            issuer: issuer.into(),
            authorization_endpoint: format!("{issuer}/oidc/authorize"),
            token_endpoint: format!("{issuer}/oidc/token"),
            jwks_uri: format!("{issuer}/oidc/certs"),
        };
        assert!(metadata().validate(issuer).is_ok());
        assert!(metadata().validate("https://id.example.org").is_err());
        for url in [
            "https://evil.example.org/token",
            "http://id.example.org/token",
            "https://id.example.org/token#bad",
        ] {
            let mut bad = metadata();
            bad.token_endpoint = url.into();
            assert!(bad.validate(issuer).is_err());
        }
    }
}
