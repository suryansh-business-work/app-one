//! Email through the Postal HTTP API (standards/EMAIL.md). No feature sends email yet; the client is ready and tested.
//! Sending is not retried automatically: a retry after a timeout could deliver the message twice.

use crate::config::PostalConfig;
use serde::{Deserialize, Serialize};
use std::time::Duration;

/// One plain-text message.
#[derive(Debug, Clone, Serialize)]
pub struct Message {
    pub to: Vec<String>,
    pub from: String,
    pub subject: String,
    pub plain_body: String,
}

#[derive(Debug, thiserror::Error)]
pub enum EmailError {
    #[error("Postal request failed: {0}")]
    Request(#[from] reqwest::Error),
    #[error("Postal refused the message: {0}")]
    Refused(String),
}

#[derive(Deserialize)]
struct PostalResponse {
    status: String,
    #[serde(default)]
    data: serde_json::Value,
}

pub struct Mailer {
    http: reqwest::Client,
    config: PostalConfig,
}

impl Mailer {
    /// A client that gives up after `timeout`.
    pub fn new(config: PostalConfig, timeout: Duration) -> Result<Self, EmailError> {
        let http = reqwest::Client::builder().timeout(timeout).build()?;
        Ok(Self { http, config })
    }

    /// Sends `message` and returns Postal's message id.
    pub async fn send(&self, message: &Message) -> Result<String, EmailError> {
        let response: PostalResponse = self
            .http
            .post(format!("{}/api/v1/send/message", self.config.api_url))
            .header("X-Server-API-Key", &self.config.api_key)
            .json(message)
            .send()
            .await?
            .json()
            .await?;
        if response.status == "success" {
            Ok(response.data["message_id"]
                .as_str()
                .unwrap_or_default()
                .to_owned())
        } else {
            Err(EmailError::Refused(
                response.data["message"]
                    .as_str()
                    .unwrap_or("unknown error")
                    .to_owned(),
            ))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::Json;
    use axum::http::HeaderMap;
    use axum::routing::post;
    use serde_json::{Value, json};

    /// A Postal stand-in on a random port that answers with `reply` after `delay`.
    async fn mock_postal(reply: Value, delay: Duration) -> String {
        let app = axum::Router::new().route(
            "/api/v1/send/message",
            post(move |headers: HeaderMap, Json(body): Json<Value>| {
                let reply = reply.clone();
                async move {
                    tokio::time::sleep(delay).await;
                    assert_eq!(headers["x-server-api-key"], "test-key");
                    assert_eq!(body["subject"], "Hi");
                    Json(reply)
                }
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        format!("http://{addr}")
    }

    fn mailer(url: String, timeout: Duration) -> Mailer {
        Mailer::new(
            PostalConfig {
                api_url: url,
                api_key: "test-key".into(),
            },
            timeout,
        )
        .unwrap()
    }

    fn message() -> Message {
        Message {
            to: vec!["asha@example.com".into()],
            from: "hello@example.com".into(),
            subject: "Hi".into(),
            plain_body: "Hello, Asha!".into(),
        }
    }

    #[tokio::test]
    async fn sends_and_returns_the_message_id() {
        let url = mock_postal(
            json!({ "status": "success", "data": { "message_id": "m-1" } }),
            Duration::ZERO,
        )
        .await;
        let id = mailer(url, Duration::from_secs(5))
            .send(&message())
            .await
            .unwrap();
        assert_eq!(id, "m-1");
    }

    #[tokio::test]
    async fn reports_a_refusal() {
        let url = mock_postal(
            json!({ "status": "error", "data": { "message": "Invalid API key" } }),
            Duration::ZERO,
        )
        .await;
        let err = mailer(url.clone(), Duration::from_secs(5))
            .send(&message())
            .await
            .unwrap_err();
        assert_eq!(
            err.to_string(),
            "Postal refused the message: Invalid API key"
        );
        let url = mock_postal(json!({ "status": "error" }), Duration::ZERO).await;
        let err = mailer(url, Duration::from_secs(5))
            .send(&message())
            .await
            .unwrap_err();
        assert!(err.to_string().ends_with("unknown error"));
    }

    #[tokio::test]
    async fn gives_up_after_the_timeout() {
        let url = mock_postal(json!({ "status": "success" }), Duration::from_secs(5)).await;
        let err = mailer(url, Duration::from_millis(200))
            .send(&message())
            .await
            .unwrap_err();
        assert!(matches!(err, EmailError::Request(_)));
    }
}
