//! An organization's own font files: uploaded by its owners and admins, shown to every site at a public address
//! (`/media/{org}/fonts/{id}`).

use crate::public::open_org;
use crate::routes::{manager, member};
use crate::rules;
use axum::Json;
use axum::body::{Body, Bytes};
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, HeaderName, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use futures::TryStreamExt;
use mongodb::bson::spec::BinarySubtype;
use mongodb::bson::{Binary, Document, doc};
use mongodb::{Collection, Database};
use portal_engine::config::portal_url;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::files;
use portal_engine::http::AppState;
use portal_engine::records::Records;
use portal_engine::seal;
use serde::Deserialize;
use serde_json::{Value, json};

const FONTS: &str = "_fonts";
/// The engine takes requests of at most 256 KB. A WOFF2 file of one weight is well below it.
const MAX_BYTES: usize = 250 * 1024;
const MOST: u64 = 60;

fn fonts(db: &Database) -> Collection<Document> {
    db.collection(FONTS)
}

/// What the file is, by its first bytes.
fn mime_of(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    match bytes.get(..4)? {
        b"wOF2" => Some(("font/woff2", "woff2")),
        b"wOFF" => Some(("font/woff", "woff")),
        b"\0\x01\0\0" | b"true" => Some(("font/ttf", "ttf")),
        b"OTTO" => Some(("font/otf", "otf")),
        _ => None,
    }
}

fn view(d: &Document) -> Value {
    let of = |k: &str| d.get_str(k).unwrap_or_default();
    json!({
        "id": of("_id"), "name": of("name"), "url": of("url"), "size": d.get_i64("size").unwrap_or_default(),
        "addedBy": of("addedBy"), "addedAt": of("addedAt"),
    })
}

pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    member(&state, &headers, &org).await?;
    Ok(Json(all(&state.records, &org).await?))
}

pub async fn all(records: &Records, org: &str) -> ApiResult<Value> {
    let found: Vec<Document> = fonts(&records.db)
        .find(doc! { "org": org })
        .projection(doc! { "data": 0 })
        .sort(doc! { "addedAt": -1 })
        .await?
        .try_collect()
        .await?;
    let items: Vec<Value> = found.iter().map(view).collect();
    Ok(json!({ "fonts": items }))
}

#[derive(Deserialize)]
pub struct Named {
    #[serde(default)]
    name: String,
}

/// `POST fonts?name=Acme Sans Bold.woff2` with the file itself as the body.
pub async fn add(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<Named>,
    bytes: Bytes,
) -> ApiResult<Response> {
    let user = manager(&state, &headers, &org).await?;
    let wrong = |m: &str| ApiError::invalid([("font".to_owned(), m.to_owned())].into());
    let (mime, ending) = mime_of(&bytes)
        .ok_or_else(|| wrong("This is not a font file. Use WOFF2, WOFF, TTF or OTF."))?;
    if bytes.len() > MAX_BYTES {
        return Err(wrong(
            "A font file is at most 250 KB. A WOFF2 file is the smallest.",
        ));
    }
    let coll = fonts(&state.records.db);
    if coll.count_documents(doc! { "org": &org }).await? >= MOST {
        return Err(wrong("Delete a font first: at most 60 are kept."));
    }
    let id = seal::token(18);
    let url = format!("{}/media/{org}/fonts/{id}.{ending}", portal_url("website"));
    let row = doc! {
        "_id": &id, "org": &org, "name": files::clean_name(&q.name), "mime": mime, "url": url,
        "size": i64::try_from(bytes.len()).unwrap_or_default(), "addedBy": &user.email, "addedAt": rules::now_rfc3339(),
        "data": Binary { subtype: BinarySubtype::Generic, bytes: bytes.to_vec() },
    };
    coll.insert_one(&row).await?;
    Ok((StatusCode::CREATED, Json(view(&row))).into_response())
}

pub async fn remove(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    manager(&state, &headers, &org).await?;
    Ok(Json(delete(&state.records, &org, &id).await?))
}

pub async fn delete(records: &Records, org: &str, id: &str) -> ApiResult<Value> {
    let gone = fonts(&records.db)
        .delete_one(doc! { "_id": id, "org": org })
        .await?;
    if gone.deleted_count == 0 {
        return Err(ApiError::not_found("This font no longer exists."));
    }
    Ok(json!({ "ok": true }))
}

/// The file, for the live sites. Browsers load a font of another domain only when it says they may.
pub async fn show(
    State(state): State<AppState>,
    Path((org, file)): Path<(String, String)>,
) -> ApiResult<Response> {
    let missing = || ApiError::not_found("This font does not exist.");
    open_org(&state.records, &org)
        .await
        .map_err(|_| missing())?;
    let id = file.split('.').next().unwrap_or_default();
    let found = fonts(&state.records.db)
        .find_one(doc! { "_id": id, "org": &org })
        .await?
        .ok_or_else(missing)?;
    let bytes = found.get_binary_generic("data").map_err(|_| missing())?;
    let mime = found.get_str("mime").unwrap_or("font/woff2");
    let mut res = Body::from(bytes.clone()).into_response();
    for (name, value) in [
        (header::CONTENT_TYPE, mime),
        (header::CACHE_CONTROL, "public, max-age=31536000, immutable"),
        (header::ACCESS_CONTROL_ALLOW_ORIGIN, "*"),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        (
            HeaderName::from_static("cross-origin-resource-policy"),
            "cross-origin",
        ),
    ] {
        if let Ok(value) = HeaderValue::from_str(value) {
            res.headers_mut().insert(name, value);
        }
    }
    Ok(res)
}
