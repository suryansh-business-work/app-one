//! Image groups per record (README "Image groups per record"): a record's pictures in named groups (a lead's `logo`
//! and `image`s), each with a name and an order, on top of the engine's files. Whoever may see the record may
//! manage its images, and the images are as private as the record (`files::member_may_read`).
//!
//! ```ignore
//! fn media(&self) -> Vec<MediaSpec> {
//!     vec![MediaSpec::new("leads").group("logo", "Logo", 1).group("image", "Images", 20)]
//! }
//! let groups = records.media().list(&org, "leads", &lead_id).await?;
//! ```

use crate::def::PortalDef;
use crate::error::{ApiError, ApiResult};
use crate::file_events::{self, Place};
use crate::files::{self, FileMeta};
use crate::http::AppState;
use crate::records::Records;
use crate::values::FieldErrors;
use axum::extract::{Multipart, Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures::TryStreamExt;
use mongodb::bson::{DateTime, Document, doc};
use mongodb::options::ReturnDocument;
use mongodb::{Collection, IndexModel};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;

pub const MEDIA: &str = "_media";
pub const DEFAULT_SIZE_MB: u32 = 8;
/// Image types a group takes (SVG never: it can carry script).
pub const IMAGE_TYPES: [&str; 4] = ["image/png", "image/jpeg", "image/gif", "image/webp"];

/// One group of a module's images.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct MediaGroup {
    pub id: String,
    pub label: String,
    /// The most images in the group.
    pub max: u32,
}

/// The image groups of one module (`Extension::media`).
#[derive(Debug, Clone)]
pub struct MediaSpec {
    pub(crate) module: String,
    groups: Vec<MediaGroup>,
    max_size_mb: u32,
}

impl MediaSpec {
    pub fn new(module: &str) -> Self {
        Self {
            module: module.to_owned(),
            groups: Vec::new(),
            max_size_mb: DEFAULT_SIZE_MB,
        }
    }

    /// A group of at most `max` images.
    pub fn group(mut self, id: &str, label: &str, max: u32) -> Self {
        self.groups.push(MediaGroup {
            id: id.to_owned(),
            label: label.to_owned(),
            max: max.max(1),
        });
        self
    }

    /// The largest image, in MB (default 8, at most 25).
    pub fn max_size_mb(mut self, n: u32) -> Self {
        self.max_size_mb = n.clamp(1, files::MAX_SIZE_MB);
        self
    }

    fn group_of(&self, id: &str) -> ApiResult<&MediaGroup> {
        self.groups
            .iter()
            .find(|g| g.id == id)
            .ok_or_else(|| ApiError::bad_request(format!("No image group {id}.")))
    }
}

pub(crate) fn check(def: &PortalDef, specs: &[MediaSpec]) -> Result<(), String> {
    let mut seen = std::collections::HashSet::new();
    for s in specs {
        if def.module(&s.module).is_none() {
            return Err(format!("media: no module {}", s.module));
        }
        if !seen.insert(s.module.as_str()) {
            return Err(format!("media: module {} is declared twice", s.module));
        }
        if s.groups.is_empty() {
            return Err(format!("media: module {} has no groups", s.module));
        }
        let mut ids = std::collections::HashSet::new();
        for g in &s.groups {
            if !crate::extension::valid_name(&g.id) {
                return Err(format!(
                    "media: group \"{}\" of {}: use lowercase words joined by -",
                    g.id, s.module
                ));
            }
            if !ids.insert(g.id.as_str()) {
                return Err(format!(
                    "media: group {} of {} is declared twice",
                    g.id, s.module
                ));
            }
        }
    }
    Ok(())
}

pub(crate) async fn ensure_indexes(db: &mongodb::Database) -> Result<(), mongodb::error::Error> {
    db.collection::<Document>(MEDIA)
        .create_indexes([
            IndexModel::builder()
                .keys(doc! { "orgId": 1, "module": 1, "record": 1, "group": 1, "position": 1 })
                .build(),
            IndexModel::builder()
                .keys(doc! { "orgId": 1, "fileId": 1 })
                .build(),
        ])
        .await?;
    Ok(())
}

/// One image (README `MediaItem`).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaItem {
    pub id: String,
    pub group: String,
    pub name: String,
    /// `{ id, name, mime, size }`.
    pub file: Value,
    /// Where the browser loads it.
    pub url: String,
    pub created_by: String,
    pub created_at: String,
    pub updated_at: String,
}

impl MediaItem {
    fn from_doc(d: &Document) -> Self {
        let org = d.get_str("orgId").unwrap_or_default();
        let file_id = d.get_str("fileId").unwrap_or_default();
        #[allow(clippy::cast_sign_loss)]
        let file = json!({
            "id": file_id, "name": d.get_str("fileName").unwrap_or_default(),
            "mime": d.get_str("mime").unwrap_or_default(), "size": d.get_i64("size").unwrap_or(0).max(0) as u64,
        });
        let iso = |k: &str| {
            d.get_datetime(k)
                .ok()
                .and_then(|t| t.try_to_rfc3339_string().ok())
                .unwrap_or_default()
        };
        Self {
            id: d.get_str("_id").unwrap_or_default().to_owned(),
            group: d.get_str("group").unwrap_or_default().to_owned(),
            name: d.get_str("name").unwrap_or_default().to_owned(),
            file,
            url: format!("/api/o/{org}/files/{file_id}"),
            created_by: d.get_str("createdBy").unwrap_or_default().to_owned(),
            created_at: iso("createdAt"),
            updated_at: iso("updatedAt"),
        }
    }
}

/// A group with its images.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct GroupView {
    pub id: String,
    pub label: String,
    pub max: u32,
    pub items: Vec<MediaItem>,
}

/// Records' images: `records.media()`.
pub struct Media<'a> {
    records: &'a Records,
}

impl Records {
    /// Image groups of records (`Extension::media`).
    pub fn media(&self) -> Media<'_> {
        Media { records: self }
    }
}

fn file_error(message: impl Into<String>) -> ApiError {
    let mut fields = FieldErrors::new();
    fields.insert("file".into(), message.into());
    ApiError::invalid(fields)
}

fn clean(name: &str) -> String {
    name.chars()
        .filter(|c| !c.is_control())
        .take(200)
        .collect::<String>()
        .trim()
        .to_owned()
}

impl Media<'_> {
    fn coll(&self) -> Collection<Document> {
        self.records.db.collection(MEDIA)
    }

    fn spec(&self, module: &str) -> ApiResult<&MediaSpec> {
        self.records
            .hooks
            .media_of(module)
            .ok_or_else(|| ApiError::not_found("This module has no images."))
    }

    /// The record's groups with their images, in order.
    pub async fn list(&self, org: &str, module: &str, record: &str) -> ApiResult<Vec<GroupView>> {
        let spec = self.spec(module)?;
        let rows: Vec<Document> = self
            .coll()
            .find(doc! { "orgId": org, "module": module, "record": record })
            .sort(doc! { "position": 1, "createdAt": 1 })
            .await?
            .try_collect()
            .await?;
        Ok(spec
            .groups
            .iter()
            .map(|g| GroupView {
                id: g.id.clone(),
                label: g.label.clone(),
                max: g.max,
                items: rows
                    .iter()
                    .filter(|r| r.get_str("group").ok() == Some(g.id.as_str()))
                    .map(MediaItem::from_doc)
                    .collect(),
            })
            .collect())
    }

    /// Checks a stored file fits the module's groups: an image, not too large.
    fn check_file(spec: &MediaSpec, f: &FileMeta) -> ApiResult<()> {
        if !IMAGE_TYPES.contains(&f.mime.as_str()) {
            return Err(file_error("Use a PNG, JPEG, GIF or WebP image."));
        }
        if f.size > u64::from(spec.max_size_mb) * 1024 * 1024 {
            return Err(file_error(format!(
                "Use an image of at most {} MB.",
                spec.max_size_mb
            )));
        }
        Ok(())
    }

    async fn room(&self, org: &str, module: &str, record: &str, g: &MediaGroup) -> ApiResult<i64> {
        let n = self
            .coll()
            .count_documents(
                doc! { "orgId": org, "module": module, "record": record, "group": &g.id },
            )
            .await?;
        if n >= u64::from(g.max) {
            return Err(file_error(format!(
                "{} holds at most {} image{}. Remove one first.",
                g.label,
                g.max,
                if g.max == 1 { "" } else { "s" }
            )));
        }
        #[allow(clippy::cast_possible_wrap)]
        Ok(n as i64)
    }

    /// Adds an uploaded file (from `POST /files`) to a group.
    #[allow(clippy::too_many_arguments)]
    pub async fn attach(
        &self,
        org: &str,
        module: &str,
        record: &str,
        group: &str,
        file_id: &str,
        name: Option<&str>,
        by: &str,
    ) -> ApiResult<MediaItem> {
        let spec = self.spec(module)?;
        let g = spec.group_of(group)?;
        let file = files::lookup(&self.records.db, org, &[file_id.to_owned()])
            .await?
            .remove(file_id)
            .ok_or_else(|| file_error("The image is missing: upload it again."))?;
        Self::check_file(spec, &file)?;
        let position = self.room(org, module, record, g).await?;
        let now = DateTime::now();
        let name = name
            .map(clean)
            .filter(|n| !n.is_empty())
            .unwrap_or_else(|| file.name.clone());
        #[allow(clippy::cast_possible_wrap)]
        let row = doc! {
            "_id": uuid::Uuid::new_v4().simple().to_string(), "orgId": org, "module": module, "record": record,
            "group": &g.id, "name": name, "fileId": &file.id, "fileName": &file.name, "mime": &file.mime,
            "size": file.size as i64, "position": position, "createdBy": by, "createdAt": now, "updatedAt": now,
        };
        self.coll().insert_one(&row).await?;
        let at = Place::at(module, &g.id, record);
        file_events::moved(self.records, org, &[(file.id.clone(), at)], by).await;
        Ok(MediaItem::from_doc(&row))
    }

    /// Renames an image or moves it to another group (which must have room).
    pub async fn update(
        &self,
        org: &str,
        module: &str,
        record: &str,
        item: &str,
        name: Option<&str>,
        group: Option<&str>,
    ) -> ApiResult<MediaItem> {
        let spec = self.spec(module)?;
        let key = doc! { "_id": item, "orgId": org, "module": module, "record": record };
        let current = self
            .coll()
            .find_one(key.clone())
            .await?
            .ok_or_else(|| ApiError::not_found("This image does not exist."))?;
        let mut set = doc! { "updatedAt": DateTime::now() };
        if let Some(n) = name {
            let n = clean(n);
            if n.is_empty() {
                let mut f = FieldErrors::new();
                f.insert("name".into(), "Name the image.".into());
                return Err(ApiError::invalid(f));
            }
            set.insert("name", n);
        }
        if let Some(gid) = group.filter(|g| current.get_str("group").ok() != Some(*g)) {
            let g = spec.group_of(gid)?;
            let position = self.room(org, module, record, g).await?;
            set.insert("group", gid);
            set.insert("position", position);
        }
        let row = self
            .coll()
            .find_one_and_update(key, doc! { "$set": set })
            .return_document(ReturnDocument::After)
            .await?
            .ok_or_else(|| ApiError::not_found("This image does not exist."))?;
        Ok(MediaItem::from_doc(&row))
    }

    /// Puts another stored file in an image's place (the old file goes once nothing uses it).
    pub async fn replace(
        &self,
        org: &str,
        module: &str,
        record: &str,
        item: &str,
        file: &FileMeta,
    ) -> ApiResult<MediaItem> {
        let spec = self.spec(module)?;
        Self::check_file(spec, file)?;
        #[allow(clippy::cast_possible_wrap)]
        let old = self
            .coll()
            .find_one_and_update(
                doc! { "_id": item, "orgId": org, "module": module, "record": record },
                doc! { "$set": {
                    "fileId": &file.id, "fileName": &file.name, "mime": &file.mime, "size": file.size as i64,
                    "updatedAt": DateTime::now(),
                } },
            )
            .await?
            .ok_or_else(|| ApiError::not_found("This image does not exist."))?;
        let row = self
            .coll()
            .find_one(doc! { "_id": item })
            .await?
            .ok_or_else(|| ApiError::not_found("This image does not exist."))?;
        let text = |k| old.get_str(k).unwrap_or_default().to_owned();
        let places = [
            (text("fileId"), Place::default()),
            (file.id.clone(), Place::at(module, &text("group"), record)),
        ];
        file_events::moved(
            self.records,
            org,
            &places,
            &format!("files@{}", self.records.def.id),
        )
        .await;
        Ok(MediaItem::from_doc(&row))
    }

    /// Removes an image (its file goes once nothing uses it).
    pub async fn remove(&self, org: &str, module: &str, record: &str, item: &str) -> ApiResult<()> {
        self.spec(module)?;
        let gone = self
            .coll()
            .find_one_and_delete(
                doc! { "_id": item, "orgId": org, "module": module, "record": record },
            )
            .await?
            .ok_or_else(|| ApiError::not_found("This image does not exist."))?;
        let file = gone.get_str("fileId").unwrap_or_default().to_owned();
        let by = format!("files@{}", self.records.def.id);
        file_events::moved(self.records, org, &[(file, Place::default())], &by).await;
        Ok(())
    }
}

/// Is file `id` an image of some record? `Some(true)` when `email` may see one of those records (or `email` is
/// `None`: anyone in the organization may), `Some(false)` when it is only on others' records of owned modules,
/// `None` when no record has it as an image.
pub(crate) async fn reader(
    records: &Records,
    org: &str,
    id: &str,
    email: &str,
) -> Result<Option<bool>, mongodb::error::Error> {
    let rows: Vec<Document> = records
        .db
        .collection::<Document>(MEDIA)
        .find(doc! { "orgId": org, "fileId": id })
        .projection(doc! { "module": 1, "record": 1 })
        .limit(50)
        .await?
        .try_collect()
        .await?;
    if rows.is_empty() {
        return Ok(None);
    }
    for r in &rows {
        let (module, record) = (
            r.get_str("module").unwrap_or_default(),
            r.get_str("record").unwrap_or_default(),
        );
        let Some(m) = records.def.module(module) else {
            continue;
        };
        let Some(owner) = &m.owner else {
            return Ok(Some(true));
        };
        let mine = records
            .coll(module)
            .count_documents(doc! { "_id": record, "orgId": org, format!("values.{owner}"): email })
            .await?;
        if mine > 0 {
            return Ok(Some(true));
        }
    }
    Ok(Some(false))
}

/// File ids among `ids` that are some record's image.
pub(crate) async fn used(
    db: &mongodb::Database,
    org: &str,
    ids: &[String],
) -> Result<Vec<String>, mongodb::error::Error> {
    let found = db
        .collection::<Document>(MEDIA)
        .distinct("fileId", doc! { "orgId": org, "fileId": { "$in": ids } })
        .await?;
    Ok(found
        .iter()
        .filter_map(|b| b.as_str().map(str::to_owned))
        .collect())
}

/// Is file `id` a picture of a record of one of `modules`?
pub(crate) async fn held_in(
    db: &mongodb::Database,
    org: &str,
    id: &str,
    modules: &[String],
) -> Result<bool, mongodb::error::Error> {
    let mine = doc! { "orgId": org, "fileId": id, "module": { "$in": modules } };
    let found = db.collection::<Document>(MEDIA).find_one(mine).await?;
    Ok(found.is_some())
}

// HTTP routes

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/media/{module}/{id}", get(list))
        .route("/o/{org}/media/{module}/{id}/attach", post(attach))
        .route(
            "/o/{org}/media/{module}/{id}/{item}",
            axum::routing::put(update).delete(remove),
        )
}

pub(crate) fn upload_routes() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/media/{module}/{id}/upload", post(upload))
        .route("/o/{org}/media/{module}/{id}/{item}/replace", post(replace))
}

/// The viewer, if they may see the record (404 otherwise).
async fn viewer(
    s: &AppState,
    headers: &HeaderMap,
    org: &str,
    module: &str,
    id: &str,
) -> ApiResult<String> {
    s.records.media().spec(module)?;
    let (user, _, owner) = s.scoped(headers, org, module).await?;
    let m = s.records.module(module)?;
    s.records
        .get(org, module, id)
        .await?
        .filter(|r| Records::owns(m, owner.as_deref(), r))
        .ok_or_else(|| ApiError::not_found("This record does not exist."))?;
    Ok(user.email)
}

async fn list(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, module, id)): Path<(String, String, String)>,
) -> ApiResult<Json<Value>> {
    viewer(&s, &headers, &org, &module, &id).await?;
    Ok(Json(
        json!({ "groups": s.records.media().list(&org, &module, &id).await? }),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AttachBody {
    group: String,
    file_id: String,
    name: Option<String>,
}

async fn attach(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, module, id)): Path<(String, String, String)>,
    Json(b): Json<AttachBody>,
) -> ApiResult<(StatusCode, Json<MediaItem>)> {
    let email = viewer(&s, &headers, &org, &module, &id).await?;
    let item = s
        .records
        .media()
        .attach(
            &org,
            &module,
            &id,
            &b.group,
            &b.file_id,
            b.name.as_deref(),
            &email,
        )
        .await?;
    Ok((StatusCode::CREATED, Json(item)))
}

#[derive(Deserialize)]
struct UpdateBody {
    name: Option<String>,
    group: Option<String>,
}

async fn update(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, module, id, item)): Path<(String, String, String, String)>,
    Json(b): Json<UpdateBody>,
) -> ApiResult<Json<MediaItem>> {
    viewer(&s, &headers, &org, &module, &id).await?;
    Ok(Json(
        s.records
            .media()
            .update(
                &org,
                &module,
                &id,
                &item,
                b.name.as_deref(),
                b.group.as_deref(),
            )
            .await?,
    ))
}

async fn remove(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, module, id, item)): Path<(String, String, String, String)>,
) -> ApiResult<StatusCode> {
    viewer(&s, &headers, &org, &module, &id).await?;
    s.records.media().remove(&org, &module, &id, &item).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Reads the multipart part `file` and stores it as an image of `spec`.
async fn store_image(
    s: &AppState,
    org: &str,
    by: &str,
    spec: &MediaSpec,
    mut multipart: Multipart,
) -> ApiResult<FileMeta> {
    let max = u64::from(spec.max_size_mb) * 1024 * 1024;
    let bad = |e: axum::extract::multipart::MultipartError| ApiError::bad_request(e.body_text());
    while let Some(mut part) = multipart.next_field().await.map_err(bad)? {
        if part.name() != Some("file") {
            continue;
        }
        let name = files::clean_name(part.file_name().unwrap_or("image"));
        let mut bytes: Vec<u8> = Vec::new();
        while let Some(chunk) = part.chunk().await.map_err(bad)? {
            if (bytes.len() + chunk.len()) as u64 > max {
                return Err(file_error(format!(
                    "Use an image of at most {} MB.",
                    spec.max_size_mb
                )));
            }
            bytes.extend_from_slice(&chunk);
        }
        let mime = files::sniff(&bytes, &name)
            .filter(|m| IMAGE_TYPES.contains(m))
            .ok_or_else(|| file_error("Use a PNG, JPEG, GIF or WebP image."))?;
        return Ok(files::save(&s.records, org, by, &name, mime, &bytes).await?);
    }
    Err(ApiError::bad_request(
        "Send the image in a part named file.",
    ))
}

async fn upload(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, module, id)): Path<(String, String, String)>,
    Query(q): Query<HashMap<String, String>>,
    multipart: Multipart,
) -> ApiResult<(StatusCode, Json<MediaItem>)> {
    let email = viewer(&s, &headers, &org, &module, &id).await?;
    let media = s.records.media();
    let spec = media.spec(&module)?.clone();
    let group = q
        .get("group")
        .ok_or_else(|| ApiError::bad_request("Say which group: ?group=…"))?;
    let g = spec.group_of(group)?.clone();
    media.room(&org, &module, &id, &g).await?;
    let file = store_image(&s, &org, &email, &spec, multipart).await?;
    let item = media
        .attach(
            &org,
            &module,
            &id,
            group,
            &file.id,
            q.get("name").map(String::as_str),
            &email,
        )
        .await?;
    Ok((StatusCode::CREATED, Json(item)))
}

async fn replace(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, module, id, item)): Path<(String, String, String, String)>,
    multipart: Multipart,
) -> ApiResult<Json<MediaItem>> {
    let email = viewer(&s, &headers, &org, &module, &id).await?;
    let media = s.records.media();
    let spec = media.spec(&module)?.clone();
    if media
        .coll()
        .count_documents(doc! { "_id": &item, "orgId": &org, "module": &module, "record": &id })
        .await?
        == 0
    {
        return Err(ApiError::not_found("This image does not exist."));
    }
    let file = store_image(&s, &org, &email, &spec, multipart).await?;
    Ok(Json(media.replace(&org, &module, &id, &item, &file).await?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_specs() {
        let def = PortalDef::parse(crate::testdata::SAMPLE).unwrap();
        let ok = MediaSpec::new("deals")
            .group("logo", "Logo", 1)
            .group("image", "Images", 0);
        assert!(check(&def, std::slice::from_ref(&ok)).is_ok());
        assert_eq!(ok.groups[1].max, 1, "a group holds at least one image");
        assert!(check(&def, &[MediaSpec::new("nope").group("logo", "Logo", 1)]).is_err());
        assert!(check(&def, &[MediaSpec::new("deals")]).is_err());
        assert!(
            check(
                &def,
                &[MediaSpec::new("deals")
                    .group("ab", "A", 1)
                    .group("ab", "B", 1)]
            )
            .is_err()
        );
        assert_eq!(
            MediaSpec::new("deals").max_size_mb(99).max_size_mb,
            files::MAX_SIZE_MB
        );
    }
}
