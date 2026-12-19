//! API errors: `{ error, fields?, ... }` with an HTTP status (README "HTTP API").

use crate::values::FieldErrors;
use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};

#[derive(Debug)]
pub struct ApiError {
    pub status: StatusCode,
    pub message: String,
    pub extra: Option<(&'static str, Value)>,
}

pub type ApiResult<T> = Result<T, ApiError>;

impl ApiError {
    pub fn new(status: StatusCode, message: impl Into<String>) -> Self {
        Self {
            status,
            message: message.into(),
            extra: None,
        }
    }
    pub fn bad_request(message: impl Into<String>) -> Self {
        Self::new(StatusCode::BAD_REQUEST, message)
    }
    pub fn forbidden(message: impl Into<String>) -> Self {
        Self::new(StatusCode::FORBIDDEN, message)
    }
    pub fn not_found(message: impl Into<String>) -> Self {
        Self::new(StatusCode::NOT_FOUND, message)
    }
    pub fn unauthorized(login: String) -> Self {
        Self {
            extra: Some(("login", Value::String(login))),
            ..Self::new(StatusCode::UNAUTHORIZED, "Sign in to continue.")
        }
    }
    pub fn conflict(current: Value) -> Self {
        Self {
            extra: Some(("current", current)),
            ..Self::new(
                StatusCode::CONFLICT,
                "Someone else changed this record. Review the latest version and try again.",
            )
        }
    }
    pub fn invalid(fields: FieldErrors) -> Self {
        Self {
            extra: Some(("fields", json!(fields))),
            ..Self::new(
                StatusCode::UNPROCESSABLE_ENTITY,
                "Check the highlighted fields.",
            )
        }
    }
    pub fn internal(e: &dyn std::fmt::Display) -> Self {
        tracing::error!(error = %e, "request failed");
        crate::screen_errors::because(&e.to_string());
        Self::new(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Something went wrong on our side. Try again.",
        )
    }
}

impl From<mongodb::error::Error> for ApiError {
    fn from(e: mongodb::error::Error) -> Self {
        Self::internal(&e)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let mut body = json!({ "error": self.message });
        if let Some((k, v)) = self.extra {
            body[k] = v;
        }
        (self.status, Json(body)).into_response()
    }
}
