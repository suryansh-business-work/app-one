//! The website's pictures at a public address (`/media/{org}/{id}`): the file of an `images` record, for as long as
//! the record exists. Nothing else that is stored in this portal can be read there.

use crate::public::open_org;
use axum::body::Body;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, HeaderName, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use futures::AsyncReadExt;
use mongodb::bson::Bson;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::files;
use portal_engine::http::AppState;
use portal_engine::values::is_id;

pub async fn show(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Response> {
    let records = &state.records;
    let missing = || ApiError::not_found("This image does not exist.");
    if !is_id(&id) {
        return Err(missing());
    }
    open_org(records, &org).await.map_err(|_| missing())?;
    let file = records
        .get(&org, "images", &id)
        .await?
        .filter(|r| r.deleted_at.is_none())
        .and_then(|r| Some(r.values.get("file")?.get("id")?.as_str()?.to_owned()))
        .ok_or_else(missing)?;
    let meta = files::lookup(&records.db, &org, std::slice::from_ref(&file))
        .await?
        .remove(&file)
        .filter(|m| m.mime.starts_with("image/"))
        .ok_or_else(missing)?;
    // A replaced picture keeps its address, so browsers ask again after five minutes; the tag makes that cheap.
    let tag = format!("\"{file}\"");
    let known = headers
        .get(header::IF_NONE_MATCH)
        .map(HeaderValue::as_bytes);
    let mut res = if known == Some(tag.as_bytes()) {
        StatusCode::NOT_MODIFIED.into_response()
    } else {
        let mut bytes = Vec::new();
        files::bucket(&records.db)
            .open_download_stream(Bson::String(file))
            .await?
            .read_to_end(&mut bytes)
            .await
            .map_err(|e| ApiError::internal(&e))?;
        Body::from(bytes).into_response()
    };
    let h = res.headers_mut();
    for (name, value) in [(header::CONTENT_TYPE, meta.mime), (header::ETAG, tag)] {
        if let Ok(v) = HeaderValue::from_str(&value) {
            h.insert(name, v);
        }
    }
    for (name, value) in [
        (header::CACHE_CONTROL, "public, max-age=300"),
        // An SVG opened on its own runs nothing.
        (
            header::CONTENT_SECURITY_POLICY,
            "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        ),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        (
            HeaderName::from_static("cross-origin-resource-policy"),
            "cross-origin",
        ),
    ] {
        h.insert(name, HeaderValue::from_static(value));
    }
    Ok(res)
}
