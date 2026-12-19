//! Answers to the desktop app: a sentence for the person and a code for the app (DEVICE_API.md, "Errors"), and reading
//! what it sends.

use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use portal_engine::error::ApiError;
use portal_engine::values::FieldErrors;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

#[derive(Debug)]
pub struct Refusal {
    pub status: StatusCode,
    pub code: &'static str,
    pub message: String,
    pub fields: Option<Value>,
}

pub type Answer<T = Json<Value>> = Result<T, Refusal>;

pub fn refuse(status: u16, code: &'static str, message: impl Into<String>) -> Refusal {
    Refusal {
        status: StatusCode::from_u16(status).unwrap_or(StatusCode::BAD_REQUEST),
        code,
        message: message.into(),
        fields: None,
    }
}

impl From<ApiError> for Refusal {
    fn from(e: ApiError) -> Self {
        let code = match e.status.as_u16() {
            400 => "bad-request",
            401 => "signed-out",
            403 => "not-allowed",
            404 => "not-found",
            409 => "decided",
            413 => "too-large",
            422 => "invalid",
            429 => "slow-down",
            _ => "server-error",
        };
        let fields = e.extra.filter(|(k, _)| *k == "fields").map(|(_, v)| v);
        Self {
            status: e.status,
            code,
            message: e.message,
            fields,
        }
    }
}

impl From<mongodb::error::Error> for Refusal {
    fn from(e: mongodb::error::Error) -> Self {
        ApiError::internal(&e).into()
    }
}

impl IntoResponse for Refusal {
    fn into_response(self) -> Response {
        let mut body = json!({ "error": self.message, "code": self.code });
        if let Some(fields) = self.fields {
            body["fields"] = fields;
        }
        (self.status, Json(body)).into_response()
    }
}

pub fn invalid(field: &str, why: &str) -> Refusal {
    let mut fields = FieldErrors::new();
    fields.insert(field.into(), why.into());
    ApiError::invalid(fields).into()
}

/// The JSON object the app sent. Unknown fields are refused by the types themselves.
pub fn read<T: DeserializeOwned>(body: &[u8]) -> Answer<T> {
    let body = if body.is_empty() { b"{}" } else { body };
    let value: Value = serde_json::from_slice(body)
        .map_err(|_| refuse(400, "bad-request", "This is not JSON."))?;
    take(value)
}

pub fn take<T: DeserializeOwned>(value: Value) -> Answer<T> {
    serde_json::from_value(value).map_err(|e| {
        refuse(
            422,
            "invalid",
            format!("Not as the app's API wants it: {e}"),
        )
    })
}

/// Names a field of typed text could have. None of them exists in this API, and none ever will.
const TYPED: [&str; 15] = [
    "text",
    "typed",
    "typedtext",
    "content",
    "input",
    "inputs",
    "keystrokes",
    "keystroke",
    "keylog",
    "characters",
    "chars",
    "clipboard",
    "password",
    "pressed",
    "keynames",
];

/// Does a body of activity hold something that looks like what a person typed: a field with such a name, or anything but
/// a whole number where keys and clicks are counted?
pub fn typed_content(v: &Value) -> bool {
    match v {
        Value::Array(list) => list.iter().any(typed_content),
        Value::Object(map) => map.iter().any(|(k, v)| {
            let name: String = k
                .chars()
                .filter(char::is_ascii_alphanumeric)
                .collect::<String>()
                .to_lowercase();
            let counted = matches!(name.as_str(), "keys" | "clicks") && !v.is_u64();
            counted || TYPED.contains(&name.as_str()) || typed_content(v)
        }),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_typed_content_anywhere() {
        for bad in [
            json!({ "intervals": [{ "keys": "hello" }] }),
            json!({ "intervals": [{ "keys": ["h", "i"] }] }),
            json!({ "intervals": [{ "clicks": -1 }] }),
            json!({ "intervals": [{ "apps": [{ "name": "Mail", "typed_text": "dear" }] }] }),
            json!({ "key-strokes": [] }),
            json!([{ "Clipboard": null }]),
        ] {
            assert!(typed_content(&bad), "{bad}");
        }
        assert!(!typed_content(
            &json!({ "intervals": [{ "keys": 3, "clicks": 0, "apps": [{ "name": "Text", "title": "input" }] }] })
        ));
    }

    #[test]
    fn every_status_has_a_code() {
        for (status, code) in [
            (400, "bad-request"),
            (401, "signed-out"),
            (403, "not-allowed"),
            (404, "not-found"),
            (409, "decided"),
            (413, "too-large"),
            (422, "invalid"),
            (429, "slow-down"),
            (500, "server-error"),
        ] {
            let e = ApiError::new(StatusCode::from_u16(status).unwrap(), "x");
            assert_eq!(Refusal::from(e).code, code);
        }
        assert!(invalid("note", "Write more.").fields.unwrap()["note"].is_string());
        assert!(read::<Value>(b"nope").is_err() && read::<Value>(b"").is_ok());
    }
}
