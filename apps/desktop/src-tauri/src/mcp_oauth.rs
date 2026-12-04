use axum::{
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use reqwest::{Client, Url};
use serde_json::{json, Value};
use std::{env, time::Duration};
use zeroize::Zeroizing;

pub(crate) const METADATA_PATH: &str = "/.well-known/oauth-protected-resource/mcp";
const SCOPE: &str = "remotedesk:diagnostics";
const CONFIG_ERROR: &str = "Configuração HTTPS/OAuth incompleta ou inválida.";

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct OAuthPrincipal {
    pub(crate) subject: String,
    pub(crate) client_id: Option<String>,
}

pub(crate) struct WebAccess {
    pub(crate) url: Url,
    pub(crate) port: u16,
    issuer: String,
    introspection: Url,
    client_id: String,
    secret: Zeroizing<String>,
    subject: String,
    client: Client,
}

fn https(value: &str) -> Result<Url, &'static str> {
    let url = Url::parse(value).map_err(|_| CONFIG_ERROR)?;
    // This validates configuration, rather than accepting URLs from requests.
    if url.scheme() != "https"
        || url.host_str().is_none()
        || url.fragment().is_some()
        || url.query().is_some()
        || url.password().is_some()
        || !url.username().is_empty()
    {
        return Err(CONFIG_ERROR);
    }
    Ok(url)
}

impl WebAccess {
    pub(crate) fn resume_client(&self, principal: &OAuthPrincipal) -> Option<crate::mcp_resume::ResumeClient> {
        let client_id = principal.client_id.as_ref().filter(|id| !id.is_empty())?;
        Some(crate::mcp_resume::ResumeClient {
            issuer: self.issuer.clone(),
            resource: self.url.as_str().to_owned(),
            subject: principal.subject.clone(),
            client_id: client_id.clone(),
        })
    }

    #[cfg(test)]
    pub(crate) fn fixture() -> Self {
        Self {
            url: Url::parse("https://desk.example.invalid/mcp").unwrap(),
            port: 0,
            issuer: "https://auth.example.invalid".into(),
            introspection: Url::parse("https://auth.example.invalid/introspect").unwrap(),
            client_id: "fixture".into(),
            secret: Zeroizing::new(String::new()),
            subject: "fixture-owner".into(),
            client: Client::new(),
        }
    }

    pub(crate) fn new_builtin(
        public_url: &str,
        port: u16,
        issuer: &str,
        introspection_url: &str,
        client_id: &str,
        secret: &str,
        subject: &str,
    ) -> Result<Self, &'static str> {
        let url = https(public_url)?;
        if url.path() != "/mcp" {
            return Err(CONFIG_ERROR);
        }
        let introspection = Url::parse(introspection_url).map_err(|_| CONFIG_ERROR)?;
        Ok(Self {
            url,
            port,
            issuer: issuer.to_owned(),
            introspection,
            client_id: client_id.to_owned(),
            secret: Zeroizing::new(secret.to_owned()),
            subject: subject.to_owned(),
            client: Client::builder()
                .no_proxy()
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_secs(4))
                .build()
                .map_err(|_| CONFIG_ERROR)?,
        })
    }

    pub(crate) fn configured() -> Result<Option<Self>, &'static str> {
        let setting = |key| {
            env::var(key)
                .ok()
                .filter(|value| !value.trim().is_empty())
                .ok_or(CONFIG_ERROR)
        };
        let raw = match env::var("REMOTEDESK_MCP_PUBLIC_URL") {
            Ok(raw) => raw,
            Err(env::VarError::NotPresent) => return Ok(None),
            Err(_) => return Err(CONFIG_ERROR),
        };
        let url = https(&raw)?;
        if url.path() != "/mcp" {
            return Err(CONFIG_ERROR);
        }
        let issuer = setting("REMOTEDESK_MCP_ISSUER")?;
        let issuer_origin = https(&issuer)?.origin();
        let raw_introspection = setting("REMOTEDESK_MCP_INTROSPECTION_URL")?;
        let introspection = Url::parse(&raw_introspection).map_err(|_| CONFIG_ERROR)?;
        let local_pilot = introspection.scheme() == "http"
            && introspection.host_str() == Some("127.0.0.1")
            && introspection.port().is_some_and(|port| port >= 1024)
            && introspection.path() == "/introspect"
            && introspection.query().is_none()
            && introspection.fragment().is_none()
            && introspection.username().is_empty()
            && introspection.password().is_none()
            && env::var_os("REMOTEDESK_MCP_PILOT_APPROVAL_CODE").is_some();
        if !local_pilot && https(&raw_introspection)?.origin() != issuer_origin {
            return Err(CONFIG_ERROR);
        }
        let port = env::var("REMOTEDESK_MCP_PORT")
            .unwrap_or_else(|_| "40124".into())
            .parse::<u16>()
            .ok()
            .filter(|port| *port >= 1024)
            .ok_or(CONFIG_ERROR)?;
        Ok(Some(Self {
            url,
            port,
            issuer,
            introspection,
            client_id: setting("REMOTEDESK_MCP_OAUTH_CLIENT_ID")?,
            secret: Zeroizing::new(setting("REMOTEDESK_MCP_OAUTH_CLIENT_SECRET")?),
            subject: setting("REMOTEDESK_MCP_OAUTH_SUBJECT")?,
            client: Client::builder()
                .https_only(!local_pilot)
                .no_proxy()
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_secs(4))
                .build()
                .map_err(|_| CONFIG_ERROR)?,
        }))
    }

    pub(crate) fn metadata(&self) -> Response {
        (
            [(header::CACHE_CONTROL, "no-store")],
            Json(json!({
                "resource": self.url.as_str(),
                "authorization_servers": [self.issuer.as_str()],
                "scopes_supported": [SCOPE],
                "bearer_methods_supported": ["header"]
            })),
        )
            .into_response()
    }

    pub(crate) fn challenge(&self) -> Response {
        let metadata = self
            .url
            .join(METADATA_PATH)
            .expect("absolute metadata path");
        let challenge = format!(r#"Bearer resource_metadata="{metadata}", scope="{SCOPE}""#);
        (
            StatusCode::UNAUTHORIZED,
            [(header::WWW_AUTHENTICATE, challenge)],
        )
            .into_response()
    }

    pub(crate) async fn authorizes(&self, headers: &HeaderMap) -> Option<OAuthPrincipal> {
        let token = headers
            .get(header::AUTHORIZATION)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.split_once(' '))
            .filter(|(scheme, token)| {
                scheme.eq_ignore_ascii_case("Bearer")
                    && !token.is_empty()
                    && token.len() <= 4096
                    && token.bytes().all(|c| c.is_ascii_graphic())
            })
            .map(|(_, token)| token)?;
        let mut response = self
            .client
            .post(self.introspection.clone())
            .basic_auth(&self.client_id, Some(self.secret.as_str()))
            .form(&[("token", token), ("token_type_hint", "access_token")])
            .send()
            .await
            .and_then(|response| response.error_for_status())
            .ok()?;
        // Bound the issuer response even when Content-Length is absent.
        let mut response_body = Vec::new();
        loop {
            match response.chunk().await {
                Ok(Some(chunk)) if response_body.len() + chunk.len() <= 8192 => {
                    response_body.extend_from_slice(&chunk);
                }
                Ok(None) => break,
                _ => return None,
            }
        }
        let claims = serde_json::from_slice::<Value>(&response_body).ok()?;
        if !valid_claims(
            &claims,
            self.url.as_str(),
            self.issuer.as_str(),
            &self.subject,
        ) {
            return None;
        }
        Some(OAuthPrincipal {
            subject: self.subject.clone(),
            client_id: claims["client_id"].as_str().map(str::to_owned),
        })
    }
}

fn valid_claims(claims: &Value, resource: &str, issuer: &str, subject: &str) -> bool {
    let audience = &claims["aud"];
    claims["active"] == true
        && claims["iss"] == issuer
        && claims["sub"] == subject
        && (audience == resource
            || audience
                .as_array()
                .is_some_and(|values| values.iter().any(|value| value == resource)))
        && claims["scope"]
            .as_str()
            .is_some_and(|scope| scope.split_ascii_whitespace().any(|value| value == SCOPE))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requires_audience_scope_issuer_and_explicit_owner() {
        let resource = "https://desk.example.invalid/mcp";
        let issuer = "https://auth.example.invalid/";
        let claims =
            json!({"active":true,"sub":"owner","iss":issuer,"aud":[resource],"scope":SCOPE});
        assert!(valid_claims(&claims, resource, issuer, "owner"));
        assert!(!valid_claims(&claims, resource, issuer, "other"));
        assert!(!valid_claims(
            &claims,
            "https://other.example.invalid/mcp",
            issuer,
            "owner"
        ));
        assert!(!valid_claims(
            &claims,
            resource,
            "https://other.example.invalid/",
            "owner"
        ));
        assert!(!valid_claims(
            &json!({"active":true,"sub":"owner","iss":issuer,"aud":resource}),
            resource,
            issuer,
            "owner"
        ));
    }
}
