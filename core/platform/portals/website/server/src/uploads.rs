//! Files visitors send with a form. A public request may hold 256 KB, so a browser sends a file in pieces: it asks
//! for an upload (name and size), sends the pieces, and names the upload in the form. Pieces nobody uses are gone
//! after an hour. What is not an image, a PDF or an office file without macros is held back: it never becomes a file
//! of the portal, only owners and admins can download it, and it is deleted after 30 days.

use crate::public::{FORM_LIMIT, limit, open_org};
use crate::routes::{can_manage, live, member};
use crate::rules;
use axum::Json;
use axum::body::{Body, Bytes};
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use futures::{AsyncReadExt, AsyncWriteExt, TryStreamExt};
use mongodb::bson::spec::BinarySubtype;
use mongodb::bson::{Binary, Bson, DateTime, Document, doc};
use mongodb::gridfs::GridFsBucket;
use mongodb::options::{GridFsBucketOptions, IndexOptions};
use mongodb::{Collection, Database, IndexModel};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::files;
use portal_engine::http::AppState;
use portal_engine::links::token_hash;
use portal_engine::ratelimit::Limit;
use portal_engine::records::Records;
use portal_engine::seal;
use serde::Deserialize;
use serde_json::{Value, json};
use std::time::Duration;

const UPLOADS: &str = "_uploads";
const PARTS: &str = "_upload_parts";
const HELD: &str = "_quarantine";
/// The most one piece holds.
pub const PART_BYTES: usize = 200 * 1024;
pub const MAX_BYTES: i64 = 10 * 1024 * 1024;
/// What all unfinished uploads of one organization may hold together.
const ORG_BYTES: i64 = 500 * 1024 * 1024;
const KEEP_MS: i64 = 3_600_000;
const HELD_DAYS: i64 = 30;
/// Pieces per minute, per visitor and per organization.
const PART_LIMIT: Limit = Limit::per_minute(300, 6000);

fn uploads(db: &Database) -> Collection<Document> {
    db.collection(UPLOADS)
}

fn parts(db: &Database) -> Collection<Document> {
    db.collection(PARTS)
}

fn held_files(db: &Database) -> Collection<Document> {
    db.collection(&format!("{HELD}.files"))
}

fn held_bucket(db: &Database) -> GridFsBucket {
    db.gridfs_bucket(
        GridFsBucketOptions::builder()
            .bucket_name(HELD.to_owned())
            .build(),
    )
}

pub async fn ensure_indexes(db: &Database) -> Result<(), mongodb::error::Error> {
    for coll in [uploads(db), parts(db)] {
        coll.create_index(
            IndexModel::builder()
                .keys(doc! { "expireAt": 1 })
                .options(
                    IndexOptions::builder()
                        .expire_after(Duration::from_secs(0))
                        .build(),
                )
                .build(),
        )
        .await?;
    }
    parts(db)
        .create_index(IndexModel::builder().keys(doc! { "upload": 1 }).build())
        .await?;
    uploads(db)
        .create_index(IndexModel::builder().keys(doc! { "org": 1 }).build())
        .await?;
    held_files(db)
        .create_index(
            IndexModel::builder()
                .keys(doc! { "metadata.orgId": 1, "metadata.submission": 1 })
                .build(),
        )
        .await?;
    Ok(())
}

fn refuse(message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, message)
}

#[derive(Deserialize)]
pub struct NewUpload {
    name: String,
    size: i64,
}

/// A visitor is about to send a file.
pub async fn begin(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(body): Json<NewUpload>,
) -> ApiResult<Response> {
    let files = Limit::per_minute(FORM_LIMIT.per_ip * 4, FORM_LIMIT.per_org);
    limit(&state, &headers, "website-files", &org, files)?;
    let records = &state.records;
    open_org(records, &org).await?;
    if body.size < 1 {
        return Err(refuse("This file is empty."));
    }
    if body.size > MAX_BYTES {
        return Err(refuse("Use a file of at most 10 MB."));
    }
    let now = rules::now_millis();
    let mut waiting = uploads(&records.db)
        .aggregate([
            doc! { "$match": { "org": &org, "expireAt": { "$gt": DateTime::from_millis(now) } } },
            doc! { "$group": { "_id": Bson::Null, "bytes": { "$sum": "$size" } } },
        ])
        .await?;
    let bytes = waiting
        .try_next()
        .await?
        .and_then(|d| d.get_i64("bytes").ok())
        .unwrap_or(0);
    if bytes + body.size > ORG_BYTES {
        return Err(ApiError::new(
            StatusCode::TOO_MANY_REQUESTS,
            "Too many files are being sent right now. Try again in a while.",
        ));
    }
    let token = seal::token(24);
    uploads(&records.db)
        .insert_one(doc! {
            "_id": token_hash(&token), "org": &org, "name": files::clean_name(&body.name), "size": body.size,
            "expireAt": DateTime::from_millis(now + KEEP_MS),
        })
        .await?;
    let made = json!({ "upload": token, "partBytes": PART_BYTES });
    Ok((StatusCode::CREATED, Json(made)).into_response())
}

async fn find(records: &Records, org: &str, token: &str) -> ApiResult<Document> {
    let alive = doc! { "$gt": DateTime::from_millis(rules::now_millis()) };
    uploads(&records.db)
        .find_one(doc! { "_id": token_hash(token), "org": org, "expireAt": alive })
        .await?
        .ok_or_else(|| ApiError::not_found("This upload has ended. Send the file again."))
}

/// One piece of it, counted from 0. Sending a piece again replaces it.
pub async fn part(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, token, n)): Path<(String, String, i64)>,
    bytes: Bytes,
) -> ApiResult<Json<Value>> {
    limit(&state, &headers, "website-file-parts", &org, PART_LIMIT)?;
    let records = &state.records;
    let upload = find(records, &org, &token).await?;
    // Never more than the size it was announced with: that is what the organization's limit counts.
    let size = upload.get_i64("size").unwrap_or(0);
    let room = (size - n.clamp(0, MAX_BYTES) * PART_BYTES as i64).clamp(0, PART_BYTES as i64);
    if n < 0 || bytes.is_empty() || bytes.len() as i64 > room {
        return Err(refuse(
            "Send the file in pieces of at most 200 KB, and no more than its size.",
        ));
    }
    let id = upload.get_str("_id").unwrap_or_default();
    let data = Binary {
        subtype: BinarySubtype::Generic,
        bytes: bytes.to_vec(),
    };
    parts(&records.db)
        .replace_one(
            doc! { "_id": format!("{id}:{n}") },
            doc! { "upload": id, "n": n, "data": data, "expireAt": upload.get_datetime("expireAt").ok() },
        )
        .upsert(true)
        .await?;
    Ok(Json(json!({ "ok": true })))
}

/// A whole file a visitor sent.
pub struct Sent {
    pub name: String,
    pub bytes: Vec<u8>,
}

/// The file of one upload, put together; the upload ends.
pub async fn take(records: &Records, org: &str, token: &str) -> ApiResult<Sent> {
    let upload = find(records, org, token).await?;
    let id = upload.get_str("_id").unwrap_or_default().to_owned();
    let pieces: Vec<Document> = parts(&records.db)
        .find(doc! { "upload": &id })
        .sort(doc! { "n": 1 })
        .await?
        .try_collect()
        .await?;
    let mut bytes = Vec::new();
    for p in &pieces {
        bytes.extend(p.get_binary_generic("data").ok().into_iter().flatten());
    }
    if i64::try_from(bytes.len()).ok() != upload.get_i64("size").ok() {
        return Err(refuse(
            "A file did not arrive completely. Attach it again, then send the form.",
        ));
    }
    uploads(&records.db).delete_one(doc! { "_id": &id }).await?;
    parts(&records.db)
        .delete_many(doc! { "upload": &id })
        .await?;
    Ok(Sent {
        name: upload.get_str("name").unwrap_or("file").to_owned(),
        bytes,
    })
}

fn holds(bytes: &[u8], part: &[u8]) -> bool {
    bytes.windows(part.len()).any(|w| w == part)
}

/// What a file is, when it may be kept: an image, a PDF or an office file without macros. Else why it is held back.
pub fn judge(f: &Sent) -> Result<&'static str, &'static str> {
    let mime = files::sniff(&f.bytes, &f.name)
        .filter(|m| !m.starts_with("text/"))
        .ok_or("Not an image, a PDF or an office file")?;
    // Office files name their macro project: as it is in the new formats, two bytes a letter in the old ones.
    let old: Vec<u8> = "_VBA_PROJECT".bytes().flat_map(|b| [b, 0]).collect();
    let office = !mime.starts_with("image/") && mime != "application/pdf";
    if office && (holds(&f.bytes, b"vbaProject") || holds(&f.bytes, &old)) {
        return Err("An office file with macros");
    }
    Ok(mime)
}

/// Keeps a file that may not be opened, next to the submission it came with.
pub async fn hold(
    records: &Records,
    org: &str,
    submission: &str,
    f: &Sent,
    reason: &str,
) -> ApiResult<()> {
    let metadata = doc! { "orgId": org, "submission": submission, "reason": reason };
    let mut up = held_bucket(&records.db)
        .open_upload_stream(&f.name)
        .id(Bson::String(seal::token(16)))
        .metadata(metadata)
        .await?;
    let written = async {
        up.write_all(&f.bytes).await?;
        up.close().await
    };
    written.await.map_err(|e| ApiError::internal(&e))
}

/// The files held back from a submission.
pub async fn held_of(records: &Records, org: &str, submission: &str) -> ApiResult<Value> {
    live(
        records,
        org,
        "submissions",
        submission,
        "Submission not found",
    )
    .await?;
    let docs: Vec<Document> = held_files(&records.db)
        .find(doc! { "metadata.orgId": org, "metadata.submission": submission })
        .sort(doc! { "uploadDate": 1 })
        .await?
        .try_collect()
        .await?;
    let size = |d: &Document| {
        d.get_i64("length")
            .or_else(|_| d.get_i32("length").map(i64::from))
            .unwrap_or(0)
    };
    let list: Vec<Value> = docs
        .iter()
        .map(|d| {
            let at = d.get_datetime("uploadDate").map_or(0, |t| t.timestamp_millis());
            let reason = d.get_document("metadata").and_then(|m| m.get_str("reason"));
            json!({
                "id": d.get_str("_id").ok(), "name": d.get_str("filename").ok(), "size": size(d), "reason": reason.ok(),
                "deletedOn": rules::rfc3339(at + HELD_DAYS * 24 * KEEP_MS),
            })
        })
        .collect();
    Ok(json!({ "files": list }))
}

pub async fn held(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let (user, access) = member(&state, &headers, &org).await?;
    let mut out = held_of(&state.records, &org, &id).await?;
    out["canOpen"] = json!(can_manage(&user, &access));
    Ok(Json(out))
}

#[derive(Deserialize)]
pub struct HeldQuery {
    submission: String,
}

/// The id of a held file this person may touch.
async fn held_id(
    state: &AppState,
    headers: &HeaderMap,
    org: &str,
    submission: &str,
    id: &str,
) -> ApiResult<(String, String)> {
    let (user, access) = member(state, headers, org).await?;
    if !can_manage(&user, &access) {
        return Err(ApiError::forbidden(
            "Only the organization's owners and admins can open a file that was held back.",
        ));
    }
    let found = held_files(&state.records.db)
        .find_one(doc! { "_id": id, "metadata.orgId": org, "metadata.submission": submission })
        .await?
        .ok_or_else(|| ApiError::not_found("This file is gone."))?;
    let name = found.get_str("filename").unwrap_or("file").to_owned();
    Ok((id.to_owned(), name))
}

/// Downloads it, never opens it in the browser.
pub async fn download_held(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Query(q): Query<HeldQuery>,
) -> ApiResult<Response> {
    let (id, name) = held_id(&state, &headers, &org, &q.submission, &id).await?;
    let mut bytes = Vec::new();
    held_bucket(&state.records.db)
        .open_download_stream(Bson::String(id))
        .await?
        .read_to_end(&mut bytes)
        .await
        .map_err(|e| ApiError::internal(&e))?;
    let mut res = Body::from(bytes).into_response();
    let mime = "application/octet-stream";
    let h = res.headers_mut();
    h.insert(header::CONTENT_TYPE, HeaderValue::from_static(mime));
    if let Ok(v) = HeaderValue::from_str(&files::content_disposition(mime, &name)) {
        h.insert(header::CONTENT_DISPOSITION, v);
    }
    Ok(res)
}

pub async fn delete_held(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Query(q): Query<HeldQuery>,
) -> ApiResult<Json<Value>> {
    let (id, _) = held_id(&state, &headers, &org, &q.submission, &id).await?;
    held_bucket(&state.records.db)
        .delete(Bson::String(id))
        .await?;
    Ok(Json(json!({ "ok": true })))
}

/// Deletes held files after 30 days.
pub async fn sweep(records: &Records) -> Result<(), String> {
    drop_before(records, rules::now_millis() - HELD_DAYS * 24 * KEEP_MS)
        .await
        .map_err(|e| e.to_string())
}

pub async fn drop_before(records: &Records, millis: i64) -> Result<(), mongodb::error::Error> {
    let old: Vec<Document> = held_files(&records.db)
        .find(doc! { "uploadDate": { "$lt": DateTime::from_millis(millis) } })
        .limit(500)
        .await?
        .try_collect()
        .await?;
    for d in old {
        if let Some(id) = d.get("_id") {
            held_bucket(&records.db).delete(id.clone()).await?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod unit {
    use super::*;

    fn sent(name: &str, bytes: &[u8]) -> Sent {
        Sent {
            name: name.into(),
            bytes: bytes.to_vec(),
        }
    }

    #[test]
    fn only_images_pdfs_and_plain_office_files_are_kept() {
        let ok = sent("a.png", b"\x89PNG\r\n\x1a\nxx");
        assert_eq!(judge(&ok), Ok("image/png"));
        assert_eq!(judge(&sent("a.pdf", b"%PDF-1.7")), Ok("application/pdf"));
        let docx = b"PK\x03\x04[Content_Types].xml word/document.xml";
        assert!(judge(&sent("a.docx", docx)).is_ok());
        let macros = b"PK\x03\x04[Content_Types].xml word/vbaProject.bin";
        assert_eq!(
            judge(&sent("a.docm", macros)),
            Err("An office file with macros")
        );
        let mut old = b"\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1 ".to_vec();
        assert!(judge(&sent("a.doc", &old)).is_ok());
        old.extend("_VBA_PROJECT".bytes().flat_map(|b| [b, 0]));
        assert!(judge(&sent("a.doc", &old)).is_err());
        for (name, bytes) in [
            ("a.exe", &b"MZ\x90"[..]),
            ("a.html", b"<script>"),
            ("a.txt", b"hi"),
            ("a.pdf", b"MZ"),
        ] {
            assert!(judge(&sent(name, bytes)).is_err(), "{name}");
        }
    }
}
