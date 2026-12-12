//! The outbound HTTP client. Tests point every provider URL at a local mock server with `base`.

use serde_json::Value;
use std::time::Duration;

#[derive(Clone)]
pub struct Ctx {
    pub http: reqwest::Client,
    /// Replaces scheme, host and port of every provider URL (tests only).
    pub base: Option<String>,
}

impl Ctx {
    pub fn new() -> Self {
        Self {
            http: reqwest::Client::builder()
                .user_agent("dashapp-integrations/1.0 (+https://dashapp.cloud)")
                .connect_timeout(Duration::from_secs(10))
                .timeout(Duration::from_secs(60))
                .build()
                .expect("HTTP client"),
            base: None,
        }
    }

    pub fn url(&self, u: &str) -> String {
        match (&self.base, url::Url::parse(u)) {
            (Some(base), Ok(parsed)) => {
                let tail = &u[parsed.origin().ascii_serialization().len()..];
                format!("{}{tail}", base.trim_end_matches('/'))
            }
            _ => u.to_owned(),
        }
    }
}

/// The JSON body of a successful response, or the provider's own error message.
pub async fn json_or_error(res: reqwest::Response) -> Result<Value, String> {
    let status = res.status();
    let text = res.text().await.map_err(|e| e.to_string())?;
    let body: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    if status.is_success() {
        return Ok(if body.is_null() && !text.is_empty() {
            Value::String(text)
        } else {
            body
        });
    }
    Err(format!(
        "{} {}",
        status.as_u16(),
        provider_message(&body).unwrap_or_else(|| truncate(&text, 300))
    ))
}

pub fn provider_message(body: &Value) -> Option<String> {
    let pick = |v: &Value| -> Option<String> {
        match v {
            Value::String(s) if !s.is_empty() => Some(s.clone()),
            Value::Object(o) => [
                "message",
                "error_description",
                "detail",
                "title",
                "error_message",
            ]
            .iter()
            .find_map(|k| o.get(*k).and_then(Value::as_str).map(str::to_owned)),
            Value::Array(a) => a
                .first()
                .and_then(|x| x.get("message").and_then(Value::as_str).map(str::to_owned)),
            _ => None,
        }
    };
    [
        "error",
        "errors",
        "message",
        "error_description",
        "detail",
        "errorMessage",
        "msg",
    ]
    .iter()
    .find_map(|k| body.get(*k).and_then(pick))
    .or_else(|| pick(body))
}

pub fn truncate(s: &str, n: usize) -> String {
    let t: String = s.chars().take(n).collect();
    if t.len() < s.len() {
        format!("{t}…")
    } else {
        t
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn rewrites_hosts_and_reads_errors() {
        let ctx = Ctx {
            base: Some("http://127.0.0.1:9".into()),
            ..Ctx::new()
        };
        assert_eq!(
            ctx.url("https://api.twilio.com/2010-04-01/Accounts/AC1.json?x=1"),
            "http://127.0.0.1:9/2010-04-01/Accounts/AC1.json?x=1"
        );
        assert_eq!(Ctx::new().url("https://a.b/c"), "https://a.b/c");
        assert_eq!(
            provider_message(&json!({ "error": { "message": "Invalid token" } })).unwrap(),
            "Invalid token"
        );
        assert_eq!(
            provider_message(&json!({ "errors": [{ "message": "bad from" }] })).unwrap(),
            "bad from"
        );
        assert_eq!(
            provider_message(&json!({ "message": "nope" })).unwrap(),
            "nope"
        );
        assert_eq!(
            provider_message(&json!({ "error": "invalid_grant", "error_description": "expired" }))
                .unwrap(),
            "invalid_grant"
        );
    }
}
