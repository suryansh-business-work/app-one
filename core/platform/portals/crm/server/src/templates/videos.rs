//! Video attachments of email templates: Duncit's `AttachmentsSection` takes image or video files up to 25 MB each.
//! The engine's file store keeps images and documents only, so the CRM keeps videos itself, in its own GridFS bucket
//! (`crm_email_videos`, one file per video, `metadata { orgId, templateId, mime, uploadedBy }`), out of reach of the
//! engine's orphan sweep. A JSON request body is at most 256 KB, so a video arrives in base64 chunks:
//! `POST …/videos` (name, size) opens an upload, `PUT …/videos/uploads/{upload}/{n}` stores chunk n and
//! `POST …/videos/uploads/{upload}/finish` checks the bytes are a video and files it. Mail apps cannot take a video
//! through the outbox (images only), so every email of the template carries a link to each video instead
//! ([`links_html`]); the link is served without a session at `/api/crm-email/{org}/videos/{id}`.

use super::service::{MAX_FILES, TEMPLATES, invalid_one, refuse, template};
use axum::body::{Body, Bytes};
use axum::response::{IntoResponse, Response};
use base64::Engine as _;
use futures::TryStreamExt;
use futures::io::{AsyncReadExt, AsyncWriteExt};
use mongodb::bson::{Bson, DateTime, Document, doc, spec::BinarySubtype};
use mongodb::options::GridFsBucketOptions;
use mongodb::{Collection, Database, gridfs::GridFsBucket};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::files;
use portal_engine::http::AppState;
use serde_json::{Value, json};

pub const BUCKET: &str = "crm_email_videos";
/// The largest video, like Duncit's attachments.
pub const MAX_VIDEO_MB: u64 = 25;
const MAX_BYTES: u64 = MAX_VIDEO_MB * 1024 * 1024;
/// Raw bytes per chunk: base64 of it fits a JSON body under the 256 KB request limit.
pub const CHUNK_BYTES: usize = 160 * 1024;
const UPLOADS: &str = "crm_email_video_uploads";
const CHUNKS: &str = "crm_email_video_chunks";
/// An unfinished upload older than this is dropped.
const STALE_MS: i64 = 3_600_000;

pub const NOT_VIDEO: &str = "Only image or video files are allowed.";
pub const TOO_LARGE: &str = "Max 25MB per attachment.";

/// The video type from the file's first bytes: MP4 / M4V / MOV (`ftyp`), WebM / Matroska (EBML), Ogg, AVI.
pub fn sniff(b: &[u8]) -> Option<&'static str> {
    if b.len() >= 12 && &b[4..8] == b"ftyp" {
        let brand = &b[8..12];
        if brand == b"qt  " {
            return Some("video/quicktime");
        }
        // Audio-only and image brands of the same container are not videos.
        let not_video: [&[u8]; 8] = [
            b"M4A ", b"M4B ", b"M4P ", b"heic", b"heix", b"mif1", b"msf1", b"avif",
        ];
        if not_video.contains(&brand) {
            return None;
        }
        return Some("video/mp4");
    }
    if b.starts_with(&[0x1A, 0x45, 0xDF, 0xA3]) {
        let head = &b[..b.len().min(64)];
        return Some(if head.windows(4).any(|w| w == b"webm") {
            "video/webm"
        } else {
            "video/x-matroska"
        });
    }
    if b.starts_with(b"OggS") {
        return Some("video/ogg");
    }
    if b.len() >= 12 && &b[..4] == b"RIFF" && &b[8..12] == b"AVI " {
        return Some("video/x-msvideo");
    }
    None
}

fn bucket(db: &Database) -> GridFsBucket {
    db.gridfs_bucket(
        GridFsBucketOptions::builder()
            .bucket_name(BUCKET.to_owned())
            .build(),
    )
}

fn files_coll(db: &Database) -> Collection<Document> {
    db.collection(&format!("{BUCKET}.files"))
}

fn uploads(db: &Database) -> Collection<Document> {
    db.collection(UPLOADS)
}

fn chunks(db: &Database) -> Collection<Document> {
    db.collection(CHUNKS)
}

pub fn video_url(state: &AppState, org: &str, id: &str) -> String {
    format!(
        "{}/api/crm-email/{org}/videos/{id}",
        state.cfg.public_origin
    )
}

fn view(state: &AppState, org: &str, d: &Document) -> Option<Value> {
    let id = d.get_str("_id").ok()?;
    let meta = d.get_document("metadata").ok()?;
    let size = match d.get("length") {
        Some(Bson::Int64(n)) => *n,
        Some(Bson::Int32(n)) => i64::from(*n),
        _ => 0,
    };
    Some(json!({
        "id": id,
        "name": d.get_str("filename").unwrap_or("video"),
        "mime": meta.get_str("mime").unwrap_or("video/mp4"),
        "size": size,
        "url": video_url(state, org, id),
        "kind": "video",
    }))
}

/// A template's videos, oldest first, as `{ id, name, mime, size, url, kind: "video" }`.
pub async fn list(state: &AppState, org: &str, template_id: &str) -> ApiResult<Vec<Value>> {
    let docs: Vec<Document> = files_coll(&state.records.db)
        .find(doc! { "metadata.orgId": org, "metadata.templateId": template_id })
        .sort(doc! { "uploadDate": 1 })
        .await?
        .try_collect()
        .await?;
    Ok(docs.iter().filter_map(|d| view(state, org, d)).collect())
}

pub async fn count(state: &AppState, org: &str, template_id: &str) -> ApiResult<usize> {
    let n = files_coll(&state.records.db)
        .count_documents(doc! { "metadata.orgId": org, "metadata.templateId": template_id })
        .await?;
    Ok(usize::try_from(n).unwrap_or(usize::MAX))
}

/// The image attachments a template holds now.
async fn image_count(state: &AppState, org: &str, template_id: &str) -> ApiResult<usize> {
    let r = template(state, org, template_id).await?;
    Ok(r.values
        .get("attachments")
        .and_then(Value::as_array)
        .map_or(0, Vec::len))
}

fn room_error() -> ApiError {
    invalid_one(
        "attachments",
        format!("A template sends at most {MAX_FILES} attachments."),
    )
}

/// Opens an upload of a video of `size` bytes for template `template_id`. Answers `{ uploadId, chunkSize, chunks }`.
pub async fn start(
    state: &AppState,
    org: &str,
    template_id: &str,
    name: &str,
    size: u64,
    by: &str,
) -> ApiResult<Value> {
    if size == 0 {
        return Err(invalid_one("file", "This file is empty."));
    }
    if size > MAX_BYTES {
        return Err(invalid_one("file", TOO_LARGE));
    }
    let held = image_count(state, org, template_id).await? + count(state, org, template_id).await?;
    if held >= MAX_FILES {
        return Err(room_error());
    }
    let db = &state.records.db;
    let stale = DateTime::from_millis(DateTime::now().timestamp_millis() - STALE_MS);
    let old: Vec<Document> = uploads(db)
        .find(doc! { "createdAt": { "$lt": stale } })
        .projection(doc! { "_id": 1 })
        .await?
        .try_collect()
        .await?;
    let old_ids: Vec<Bson> = old.iter().filter_map(|d| d.get("_id").cloned()).collect();
    if !old_ids.is_empty() {
        chunks(db)
            .delete_many(doc! { "upload": { "$in": &old_ids } })
            .await?;
        uploads(db)
            .delete_many(doc! { "_id": { "$in": &old_ids } })
            .await?;
    }
    let id = uuid::Uuid::new_v4().simple().to_string();
    #[allow(clippy::cast_possible_wrap)]
    let size_i = size as i64;
    uploads(db)
        .insert_one(doc! {
            "_id": &id, "orgId": org, "templateId": template_id, "name": files::clean_name(name),
            "size": size_i, "by": by, "createdAt": DateTime::now(),
        })
        .await?;
    Ok(json!({ "uploadId": id, "chunkSize": CHUNK_BYTES, "chunks": parts(size) }))
}

fn parts(size: u64) -> u64 {
    size.div_ceil(CHUNK_BYTES as u64)
}

async fn upload_doc(
    state: &AppState,
    org: &str,
    template_id: &str,
    upload: &str,
) -> ApiResult<(Document, u64)> {
    let d = uploads(&state.records.db)
        .find_one(doc! { "_id": upload, "orgId": org, "templateId": template_id })
        .await?
        .ok_or_else(|| ApiError::not_found("This upload is over. Add the file again."))?;
    let size = u64::try_from(d.get_i64("size").unwrap_or(0)).unwrap_or(0);
    Ok((d, size))
}

/// Stores chunk `n` (base64) of an upload.
pub async fn put_chunk(
    state: &AppState,
    org: &str,
    template_id: &str,
    upload: &str,
    n: u64,
    data: &str,
) -> ApiResult<Value> {
    let (_, size) = upload_doc(state, org, template_id, upload).await?;
    let total = parts(size);
    if n >= total {
        return Err(ApiError::bad_request(format!(
            "This upload has {total} chunks."
        )));
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.trim())
        .map_err(|_| ApiError::bad_request("A chunk is base64 data."))?;
    let expected = if n + 1 == total {
        size - n * CHUNK_BYTES as u64
    } else {
        CHUNK_BYTES as u64
    };
    if bytes.len() as u64 != expected {
        return Err(ApiError::bad_request(format!(
            "Chunk {n} must be {expected} bytes."
        )));
    }
    #[allow(clippy::cast_possible_wrap)]
    let n_i = n as i64;
    chunks(&state.records.db)
        .replace_one(
            doc! { "_id": format!("{upload}:{n}") },
            doc! {
                "_id": format!("{upload}:{n}"), "upload": upload, "n": n_i,
                "data": Bson::Binary(mongodb::bson::Binary { subtype: BinarySubtype::Generic, bytes }),
            },
        )
        .upsert(true)
        .await?;
    Ok(json!({ "received": n }))
}

async fn drop_upload(db: &Database, upload: &str) -> ApiResult<()> {
    chunks(db).delete_many(doc! { "upload": upload }).await?;
    uploads(db).delete_one(doc! { "_id": upload }).await?;
    Ok(())
}

/// Puts the chunks together, checks the bytes are a video and files it on the template. Answers the video.
pub async fn finish(
    state: &AppState,
    org: &str,
    template_id: &str,
    upload: &str,
    by: &str,
) -> ApiResult<Value> {
    let db = &state.records.db;
    let (d, size) = upload_doc(state, org, template_id, upload).await?;
    let list: Vec<Document> = chunks(db)
        .find(doc! { "upload": upload })
        .sort(doc! { "n": 1 })
        .await?
        .try_collect()
        .await?;
    if list.len() as u64 != parts(size) {
        return Err(refuse(format!(
            "{} of {} parts arrived. Add the file again.",
            list.len(),
            parts(size)
        )));
    }
    let mut bytes = Vec::with_capacity(usize::try_from(size).unwrap_or(0));
    for c in &list {
        if let Ok(b) = c.get_binary_generic("data") {
            bytes.extend_from_slice(b);
        }
    }
    if bytes.len() as u64 != size {
        drop_upload(db, upload).await?;
        return Err(refuse("The file did not arrive whole. Add it again."));
    }
    let Some(mime) = sniff(&bytes) else {
        drop_upload(db, upload).await?;
        return Err(invalid_one("file", NOT_VIDEO));
    };
    let held = image_count(state, org, template_id).await? + count(state, org, template_id).await?;
    if held >= MAX_FILES {
        drop_upload(db, upload).await?;
        return Err(room_error());
    }
    let name = d.get_str("name").unwrap_or("video").to_owned();
    let id = uuid::Uuid::new_v4().simple().to_string();
    let mut up = bucket(db)
        .open_upload_stream(&name)
        .id(Bson::String(id.clone()))
        .metadata(doc! { "orgId": org, "templateId": template_id, "mime": mime, "uploadedBy": by })
        .await?;
    let written = async {
        up.write_all(&bytes).await?;
        up.close().await
    }
    .await;
    if let Err(e) = written {
        let _ = up.abort().await;
        return Err(ApiError::internal(&e));
    }
    drop_upload(db, upload).await?;
    Ok(json!({
        "id": id, "name": name, "mime": mime, "size": size, "url": video_url(state, org, &id), "kind": "video",
    }))
}

/// Takes a video off a template (and deletes it: no other template holds it).
pub async fn remove(state: &AppState, org: &str, template_id: &str, id: &str) -> ApiResult<()> {
    template(state, org, template_id).await?;
    let found = files_coll(&state.records.db)
        .find_one(doc! { "_id": id, "metadata.orgId": org, "metadata.templateId": template_id })
        .await?;
    if found.is_none() {
        return Err(ApiError::not_found("That video is not on this template."));
    }
    bucket(&state.records.db)
        .delete(Bson::String(id.to_owned()))
        .await?;
    Ok(())
}

/// The block every email of a template ends with: a link to each of its videos (mail apps get no video file).
pub fn links_html(videos: &[Value]) -> String {
    if videos.is_empty() {
        return String::new();
    }
    let esc = portal_engine::mail::escape;
    let rows: String = videos
        .iter()
        .map(|v| {
            let size = v["size"].as_u64().unwrap_or(0);
            #[allow(clippy::cast_precision_loss)]
            let mb = size as f64 / (1024.0 * 1024.0);
            format!(
                r#"<p style="margin:0 0 4px"><a href="{}" style="color:inherit">{}</a> ({mb:.1} MB)</p>"#,
                esc(v["url"].as_str().unwrap_or_default()),
                esc(v["name"].as_str().unwrap_or("video")),
            )
        })
        .collect();
    format!(
        r#"<div style="max-width:600px;margin:16px auto;padding:0 16px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5"><p style="margin:0 0 6px;font-weight:bold">Videos</p>{rows}</div>"#
    )
}

/// `html` with the video block placed before `</body>` (or at the end).
pub fn with_links(html: &str, block: &str) -> String {
    if block.is_empty() {
        return html.to_owned();
    }
    match html.rfind("</body>") {
        Some(at) => format!("{}{block}{}", &html[..at], &html[at..]),
        None => format!("{html}{block}"),
    }
}

/// A rendered email of template `template_id` with its video links added: what every send of it should carry.
pub async fn add_links(
    state: &AppState,
    org: &str,
    template_id: &str,
    html: &str,
) -> ApiResult<String> {
    let videos = list(state, org, template_id).await?;
    Ok(with_links(html, &links_html(&videos)))
}

/// `GET /api/crm-email/{org}/videos/{id}`: a video of a live template, without a session (the link in the email).
pub async fn serve(state: &AppState, org: &str, id: &str) -> ApiResult<Response> {
    let missing = || ApiError::not_found("This video does not exist.");
    if id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(missing());
    }
    let db = &state.records.db;
    let d = files_coll(db)
        .find_one(doc! { "_id": id, "metadata.orgId": org })
        .await?
        .ok_or_else(missing)?;
    let meta = d.get_document("metadata").map_err(|_| missing())?;
    let template_id = meta.get_str("templateId").unwrap_or_default();
    let live = state
        .records
        .coll(TEMPLATES)
        .find_one(doc! { "_id": template_id, "orgId": org, "deletedAt": Bson::Null })
        .await?;
    if live.is_none() {
        return Err(missing());
    }
    let mime = meta.get_str("mime").unwrap_or("video/mp4").to_owned();
    let name = d.get_str("filename").unwrap_or("video").to_owned();
    let mut reader = bucket(db)
        .open_download_stream(Bson::String(id.to_owned()))
        .await?;
    let mut bytes = Vec::new();
    reader
        .read_to_end(&mut bytes)
        .await
        .map_err(|e| ApiError::internal(&e))?;
    let mut res = Body::from(Bytes::from(bytes)).into_response();
    let h = res.headers_mut();
    let value = |v: &str| {
        axum::http::HeaderValue::from_str(v).unwrap_or(axum::http::HeaderValue::from_static(
            "application/octet-stream",
        ))
    };
    use axum::http::header;
    h.insert(header::CONTENT_TYPE, value(&mime));
    h.insert(
        header::CONTENT_DISPOSITION,
        value(&files::content_disposition(&mime, &name)),
    );
    h.insert(
        header::CACHE_CONTROL,
        axum::http::HeaderValue::from_static("public, max-age=86400"),
    );
    h.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        axum::http::HeaderValue::from_static("nosniff"),
    );
    h.insert(
        header::CONTENT_SECURITY_POLICY,
        axum::http::HeaderValue::from_static("default-src 'none'; media-src 'self'; sandbox"),
    );
    Ok(res)
}

#[cfg(test)]
mod unit {
    use super::*;

    #[test]
    fn sniffs_videos() {
        assert_eq!(sniff(b"\0\0\0\x18ftypisom\0\0\0\0"), Some("video/mp4"));
        assert_eq!(
            sniff(b"\0\0\0\x14ftypqt  \0\0\0\0"),
            Some("video/quicktime")
        );
        assert_eq!(sniff(b"\0\0\0\x1cftypM4A \0\0\0\0"), None);
        assert_eq!(sniff(b"\0\0\0\x1cftypheic\0\0\0\0"), None);
        assert_eq!(
            sniff(b"\x1a\x45\xdf\xa3\x9f\x42\x86\x81\x01\x42\x82\x84webm"),
            Some("video/webm")
        );
        assert_eq!(
            sniff(b"\x1a\x45\xdf\xa3\x42\x82\x88matroska"),
            Some("video/x-matroska")
        );
        assert_eq!(sniff(b"OggS\0\x02"), Some("video/ogg"));
        assert_eq!(sniff(b"RIFF\0\0\0\0AVI LIST"), Some("video/x-msvideo"));
        assert_eq!(sniff(b"\x89PNG\r\n\x1a\n"), None);
        assert_eq!(sniff(b"%PDF-1.7"), None);
    }

    #[test]
    fn counts_parts() {
        assert_eq!(parts(1), 1);
        assert_eq!(parts(CHUNK_BYTES as u64), 1);
        assert_eq!(parts(CHUNK_BYTES as u64 + 1), 2);
        assert_eq!(parts(MAX_BYTES), 160);
    }

    #[test]
    fn adds_links_before_the_body_end() {
        let v =
            vec![json!({ "url": "https://x/a?b=1&c=2", "name": "<Tour>.mp4", "size": 1_572_864 })];
        let block = links_html(&v);
        assert!(block.contains(r#"href="https://x/a?b=1&amp;c=2""#));
        assert!(block.contains("&lt;Tour&gt;.mp4</a> (1.5 MB)"));
        assert_eq!(links_html(&[]), "");
        let html = with_links("<html><body><p>Hi</p></body></html>", &block);
        assert!(html.ends_with(&format!("<p>Hi</p>{block}</body></html>")));
        assert_eq!(with_links("<p>Hi</p>", "X"), "<p>Hi</p>X");
        assert_eq!(with_links("<p>Hi</p>", ""), "<p>Hi</p>");
    }
}
