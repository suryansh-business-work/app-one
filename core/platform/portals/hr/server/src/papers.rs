//! A document's file for the employee it is about. Files open only on the portal that stores them, and employees do
//! not use this one: the Employee portal sends its person here with a short-lived grant, sealed with the key that only
//! the two portals hold. The grant names the document, the person and until when it works.

use crate::Hr;
use crate::routes::care::is_shared;
use crate::store::s;
use axum::Extension;
use axum::extract::{Path, State};
use axum::response::Response;
use futures::AsyncReadExt;
use mongodb::bson::{Bson, DateTime};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::files;
use portal_engine::http::AppState;
use portal_engine::records::Records;
use portal_engine::seal::Sealer;
use serde::Deserialize;
use std::sync::Arc;

/// What a grant is sealed for; the Employee portal uses the same words.
pub const PLACE: &str = "hr.document-grant";
const GONE: &str = "This link has expired. Open the document again from the Employee portal.";

#[derive(Deserialize)]
struct Grant {
    org: String,
    id: String,
    email: String,
    /// Unix seconds.
    until: i64,
}

pub async fn open(
    State(st): State<AppState>,
    Extension(ext): Extension<Arc<Hr>>,
    Path(grant): Path<String>,
) -> ApiResult<Response> {
    file_of(&st.records, &ext.transit, &grant).await
}

async fn file_of(records: &Records, transit: &Sealer, grant: &str) -> ApiResult<Response> {
    let gone = || ApiError::not_found(GONE);
    let text = transit.open_text(grant, PLACE).map_err(|_| gone())?;
    let g: Grant = serde_json::from_str(&text).map_err(|_| gone())?;
    if g.until < DateTime::now().timestamp_millis() / 1000 {
        return Err(gone());
    }
    let doc = records
        .get(&g.org, "documents", &g.id)
        .await?
        .filter(|d| d.deleted_at.is_none() && is_shared(&d.values))
        .filter(|d| s(&d.values, "employee").eq_ignore_ascii_case(&g.email))
        .ok_or_else(gone)?;
    let file = doc.values.get("file").and_then(|f| f.get("id"));
    let id = file.and_then(|i| i.as_str()).ok_or_else(gone)?;
    let meta = files::lookup(&records.db, &g.org, &[id.to_owned()])
        .await?
        .remove(id)
        .ok_or_else(gone)?;
    let mut bytes = Vec::new();
    files::bucket(&records.db)
        .open_download_stream(Bson::String(id.to_owned()))
        .await?
        .read_to_end(&mut bytes)
        .await
        .map_err(|e| ApiError::internal(&e))?;
    Ok(files::made(&meta.name, &meta.mime, bytes))
}
