//! The images CRM emails show, served without a session so a mail app can load them: `GET
//! /api/crm-email/{org}/files/{id}` (only a file the brand library or a template holds) and `GET
//! /api/crm-email/{org}/logo` (the organization's logo), and `GET /api/crm-email/{org}/videos/{id}` (a video of a live template,
//! linked from its emails). Nothing else of the organization is reachable here.

use super::service::{ASSETS, TEMPLATES};
use super::videos;
use axum::Router;
use axum::body::Body;
use axum::extract::{Path, State};
use axum::http::{HeaderValue, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use futures::io::AsyncReadExt;
use mongodb::bson::{Bson, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::files;
use portal_engine::http::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/crm-email/{org}/files/{id}", get(file))
        .route("/crm-email/{org}/logo", get(logo))
        .route("/crm-email/{org}/videos/{id}", get(video))
}

fn missing() -> ApiError {
    ApiError::not_found("This image does not exist.")
}

/// Whether a live brand image or template of `org` holds file `id`.
pub async fn held(state: &AppState, org: &str, id: &str) -> ApiResult<bool> {
    let checks = [
        (ASSETS, "values.file.id"),
        (TEMPLATES, "values.images.id"),
        (TEMPLATES, "values.attachments.id"),
    ];
    for (module, path) in checks {
        let found = state
            .records
            .coll(module)
            .find_one(doc! { "orgId": org, "deletedAt": Bson::Null, path: id })
            .await?;
        if found.is_some() {
            return Ok(true);
        }
    }
    Ok(false)
}

fn image(mime: &str, bytes: Vec<u8>) -> Response {
    let mut res = Body::from(bytes).into_response();
    let h = res.headers_mut();
    h.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_str(mime).unwrap_or(HeaderValue::from_static("application/octet-stream")),
    );
    h.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=86400"),
    );
    h.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    h.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static("default-src 'none'; sandbox"),
    );
    res
}

async fn file(
    State(state): State<AppState>,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Response> {
    if id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(missing());
    }
    if !held(&state, &org, &id).await? {
        return Err(missing());
    }
    let meta = files::lookup(&state.records.db, &org, std::slice::from_ref(&id))
        .await?
        .remove(&id)
        .ok_or_else(missing)?;
    if !meta.mime.starts_with("image/") {
        return Err(missing());
    }
    let mut reader = files::bucket(&state.records.db)
        .open_download_stream(Bson::String(id))
        .await?;
    let mut bytes = Vec::new();
    reader
        .read_to_end(&mut bytes)
        .await
        .map_err(|e| ApiError::internal(&e))?;
    Ok(image(&meta.mime, bytes))
}

async fn logo(State(state): State<AppState>, Path(org): Path<String>) -> ApiResult<Response> {
    let (mime, bytes) = portal_engine::tenancy::logo(&state.records.db, &org)
        .await?
        .ok_or_else(missing)?;
    Ok(image(&mime, bytes))
}

async fn video(
    State(state): State<AppState>,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Response> {
    videos::serve(&state, &org, &id).await
}
