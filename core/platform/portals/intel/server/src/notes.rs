//! The library: texts people write or load from a file so that answers can use them (how refunds work, opening hours, a
//! price list). Each note is for everyone with Intel, for owners and admins, or for its writer alone, and can be taken
//! back from the trash for 30 days.

use crate::audit;
use crate::index::{self, Entry};
use crate::known::{INTEL, NOTE_POLICY, NOTES};
use crate::reach::{Reach, viewer};
use crate::rules;
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::routing::{get, post};
use axum::{Json, Router};
use futures::TryStreamExt;
use mongodb::bson::{Bson, DateTime, Document, doc};
use mongodb::{Collection, Database, IndexModel};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::values::FieldErrors;
use serde::Deserialize;
use serde_json::{Value, json};

pub const STORE: &str = "_notes";
const BODY_MAX: usize = 40_000;
const TRASH_MS: i64 = 30 * 86_400_000;
const EVERYONE: &str = "everyone";
const ADMINS: &str = "admins";
pub const ME: &str = "me";

fn store(db: &Database) -> Collection<Document> {
    db.collection(STORE)
}

fn text<'a>(d: &'a Document, key: &str) -> &'a str {
    d.get_str(key).unwrap_or_default()
}

fn now() -> i64 {
    DateTime::now().timestamp_millis()
}

pub async fn ensure_indexes(db: &Database) -> Result<(), mongodb::error::Error> {
    store(db)
        .create_index(
            IndexModel::builder()
                .keys(doc! { "org": 1, "deletedAt": 1, "updatedAt": -1 })
                .build(),
        )
        .await
        .map(|_| ())
}

#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct NoteInput {
    /// 1 to 160 characters.
    pub title: String,
    /// Plain text of at most 40000 characters.
    pub body: String,
    /// A folder name, or empty.
    #[serde(default)]
    pub folder: String,
    /// At most 10 tags.
    #[serde(default)]
    pub tags: Vec<String>,
    /// Who finds it: everyone, admins or me.
    pub visibility: String,
    /// The version read, when changing a note.
    #[serde(default)]
    pub version: i64,
}

pub fn checked(reach: &Reach, mut n: NoteInput) -> ApiResult<NoteInput> {
    let mut wrong = FieldErrors::new();
    n.title = n.title.split_whitespace().collect::<Vec<_>>().join(" ");
    n.body = n.body.trim().to_owned();
    n.folder = n.folder.trim().to_owned();
    n.tags = n
        .tags
        .iter()
        .map(|t| t.trim().to_lowercase())
        .filter(|t| !t.is_empty())
        .collect();
    n.tags.sort();
    n.tags.dedup();
    if !(1..=160).contains(&n.title.chars().count()) {
        wrong.insert("title".into(), "Use 1 to 160 characters.".into());
    }
    if !(1..=BODY_MAX).contains(&n.body.chars().count()) {
        wrong.insert(
            "body".into(),
            "Write at least one word and at most 40,000 characters.".into(),
        );
    }
    if n.folder.chars().count() > 60 {
        wrong.insert("folder".into(), "Use at most 60 characters.".into());
    }
    if n.tags.len() > 10 || n.tags.iter().any(|t| t.chars().count() > 40) {
        wrong.insert(
            "tags".into(),
            "Use at most 10 tags of at most 40 characters.".into(),
        );
    }
    if ![EVERYONE, ADMINS, ME].contains(&n.visibility.as_str()) {
        wrong.insert(
            "visibility".into(),
            "Choose everyone, admins or only me.".into(),
        );
    } else if n.visibility == ADMINS && !reach.manager {
        wrong.insert(
            "visibility".into(),
            "Only owners and admins write notes for admins.".into(),
        );
    }
    if wrong.is_empty() {
        Ok(n)
    } else {
        Err(ApiError::invalid(wrong))
    }
}

/// May the person write for everyone, or do their notes wait for an owner or admin?
pub fn may_publish(reach: &Reach) -> bool {
    reach.manager || reach.settings.members_publish
}

/// [`checked`], for a note that is written at once.
fn publishable(reach: &Reach, n: NoteInput) -> ApiResult<NoteInput> {
    let n = checked(reach, n)?;
    if n.visibility == EVERYONE && !may_publish(reach) {
        return Err(ApiError::forbidden(
            "In this organization an owner or admin approves notes for everyone: suggest it instead.",
        ));
    }
    Ok(n)
}

/// The notes the person may read.
fn readable(reach: &Reach) -> Document {
    let mut open = vec![EVERYONE];
    if reach.manager {
        open.push(ADMINS);
    }
    doc! {
        "org": &reach.org,
        "$or": [{ "visibility": { "$in": open } }, { "by": &reach.email }],
    }
}

/// Writers change their own notes; owners and admins every note they can read.
fn editable(reach: &Reach, d: &Document) -> bool {
    reach.manager || text(d, "by") == reach.email
}

pub fn tags_of(d: &Document) -> Vec<String> {
    d.get_array("tags")
        .map(|a| {
            a.iter()
                .filter_map(|t| t.as_str().map(str::to_owned))
                .collect()
        })
        .unwrap_or_default()
}

pub fn json_of(reach: &Reach, d: &Document, whole: bool) -> Value {
    let body = text(d, "body");
    json!({
        "id": text(d, "_id"), "title": text(d, "title"), "folder": text(d, "folder"),
        "tags": tags_of(d),
        "visibility": text(d, "visibility"), "by": text(d, "by"), "updatedBy": text(d, "updatedBy"),
        "updatedAt": d.get_i64("updatedAt").ok(), "deletedAt": d.get_i64("deletedAt").ok(),
        "version": d.get_i64("version").unwrap_or(0), "mayChange": editable(reach, d),
        "body": if whole { body.to_owned() } else { rules::snippet(body, &[], 200) },
    })
}

async fn into_index(db: &Database, d: &Document) -> ApiResult<()> {
    let (org, id, at) = (text(d, "org"), text(d, "_id"), now());
    if d.get_i64("deletedAt").is_ok() {
        index::remove(db, org, INTEL, NOTES, id, at).await?;
        return Ok(());
    }
    let mut fields = vec![(
        "body".to_owned(),
        "Note".to_owned(),
        rules::scrub(&rules::plain(text(d, "body"))),
    )];
    for (key, label, value) in [
        ("folder", "Folder", text(d, "folder").to_owned()),
        ("tags", "Tags", tags_of(d).join(", ")),
    ] {
        if !value.is_empty() {
            fields.push((key.into(), label.into(), rules::scrub(&value)));
        }
    }
    let visibility = text(d, "visibility");
    let entry = Entry {
        org: org.to_owned(),
        portal: INTEL.into(),
        module: NOTES.into(),
        record: id.to_owned(),
        title: rules::scrub(text(d, "title")),
        where_text: "Library Notes Note".into(),
        owner: None,
        only: (visibility == ME).then(|| text(d, "by").to_owned()),
        admins_only: visibility == ADMINS,
        policy: NOTE_POLICY.into(),
        fields,
        at,
    };
    index::put(db, &entry).await?;
    Ok(())
}

pub async fn note_of(db: &Database, reach: &Reach, id: &str) -> ApiResult<Document> {
    let mut filter = readable(reach);
    filter.insert("_id", id);
    store(db)
        .find_one(filter)
        .await?
        .ok_or_else(|| ApiError::not_found("This note does not exist, or it is not for you."))
}

/// Like [`note_of`], for a change.
async fn own(db: &Database, reach: &Reach, id: &str) -> ApiResult<Document> {
    let d = note_of(db, reach, id).await?;
    if editable(reach, &d) {
        Ok(d)
    } else {
        Err(ApiError::forbidden(
            "Only its writer, an owner or an admin can change this note.",
        ))
    }
}

/// A line in the audit. The title of a private note stays its writer's.
async fn log(db: &Database, reach: &Reach, action: &str, note: &Value) {
    let what = if note["visibility"] == ME {
        "A private note"
    } else {
        note["title"].as_str().unwrap_or_default()
    };
    audit::note(db, reach, action, what).await;
}

pub async fn create(db: &Database, reach: &Reach, input: NoteInput) -> ApiResult<Value> {
    let note = write(db, reach, publishable(reach, input)?, &reach.email).await?;
    log(db, reach, "note-created", &note).await;
    Ok(note)
}

/// Writes a new note in the name of `by`.
pub async fn write(db: &Database, reach: &Reach, input: NoteInput, by: &str) -> ApiResult<Value> {
    let n = checked(reach, input)?;
    let d = doc! {
        "_id": uuid::Uuid::new_v4().simple().to_string(), "org": &reach.org, "title": n.title, "body": n.body,
        "folder": n.folder, "tags": n.tags, "visibility": n.visibility, "by": by, "updatedBy": &reach.email,
        "createdAt": now(), "updatedAt": now(), "deletedAt": Bson::Null, "version": 1_i64,
    };
    store(db).insert_one(&d).await?;
    into_index(db, &d).await?;
    Ok(json_of(reach, &d, true))
}

async fn save(
    db: &Database,
    reach: &Reach,
    d: &Document,
    version: i64,
    mut set: Document,
) -> ApiResult<Value> {
    let id = text(d, "_id");
    set.insert("version", version + 1);
    set.insert("updatedAt", now());
    set.insert("updatedBy", &reach.email);
    let res = store(db)
        .update_one(doc! { "_id": id, "version": version }, doc! { "$set": set })
        .await?;
    let saved = note_of(db, reach, id).await?;
    if res.matched_count == 0 {
        return Err(ApiError::conflict(json_of(reach, &saved, true)));
    }
    into_index(db, &saved).await?;
    Ok(json_of(reach, &saved, true))
}

pub async fn update(db: &Database, reach: &Reach, id: &str, input: NoteInput) -> ApiResult<Value> {
    let d = own(db, reach, id).await?;
    if d.get_i64("deletedAt").is_ok() {
        return Err(ApiError::bad_request(
            "This note is in the trash. Restore it first.",
        ));
    }
    let n = publishable(reach, input)?;
    if n.visibility == ME && text(&d, "by") != reach.email {
        let mut wrong = FieldErrors::new();
        wrong.insert(
            "visibility".into(),
            "Only its writer can keep a note to themselves.".into(),
        );
        return Err(ApiError::invalid(wrong));
    }
    let set = doc! {
        "title": n.title, "body": n.body, "folder": n.folder, "tags": n.tags, "visibility": n.visibility,
    };
    let note = save(db, reach, &d, n.version, set).await?;
    log(db, reach, "note-changed", &note).await;
    Ok(note)
}

/// Puts a note in the trash, or takes it back.
pub async fn trash(db: &Database, reach: &Reach, id: &str, deleted: bool) -> ApiResult<Value> {
    let d = own(db, reach, id).await?;
    if d.get_i64("deletedAt").is_ok() == deleted {
        return Ok(json_of(reach, &d, true));
    }
    let at = if deleted {
        Bson::Int64(now())
    } else {
        Bson::Null
    };
    let version = d.get_i64("version").unwrap_or(0);
    let note = save(db, reach, &d, version, doc! { "deletedAt": at }).await?;
    let action = if deleted {
        "note-deleted"
    } else {
        "note-restored"
    };
    log(db, reach, action, &note).await;
    Ok(note)
}

/// Deletes what has been in the trash for 30 days.
pub async fn empty_trash(db: &Database) -> Result<(), mongodb::error::Error> {
    store(db)
        .delete_many(doc! { "deletedAt": { "$type": "long", "$lt": now() - TRASH_MS } })
        .await
        .map(|_| ())
}

#[derive(Debug, Default, Deserialize)]
pub struct Filter {
    #[serde(default)]
    pub q: String,
    #[serde(default)]
    pub folder: String,
    #[serde(default)]
    pub tag: String,
    #[serde(default)]
    pub trash: bool,
}

/// The notes that fit, last changed first, and the folders and tags there are.
pub async fn list(db: &Database, reach: &Reach, f: &Filter) -> ApiResult<Value> {
    let mut filter = readable(reach);
    filter.insert(
        "deletedAt",
        if f.trash {
            doc! { "$type": "long" }
        } else {
            doc! { "$type": "null" }
        },
    );
    let folders = store(db).distinct("folder", filter.clone()).await?;
    let tags = store(db).distinct("tags", filter.clone()).await?;
    if !f.folder.is_empty() {
        filter.insert("folder", &f.folder);
    }
    if !f.tag.is_empty() {
        filter.insert("tags", &f.tag);
    }
    if !f.q.trim().is_empty() {
        let like = doc! { "$regex": regex::escape(f.q.trim()), "$options": "i" };
        filter.insert(
            "$and",
            vec![doc! { "$or": [{ "title": &like }, { "body": &like }, { "tags": &like }] }],
        );
    }
    let rows: Vec<Document> = store(db)
        .find(filter)
        .sort(doc! { "updatedAt": -1 })
        .limit(500)
        .await?
        .try_collect()
        .await?;
    let names = |v: Vec<Bson>| -> Vec<String> {
        v.iter()
            .filter_map(Bson::as_str)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .collect()
    };
    Ok(json!({
        "items": rows.iter().map(|d| json_of(reach, d, false)).collect::<Vec<_>>(),
        "folders": names(folders), "tags": names(tags), "mayPublish": may_publish(reach),
    }))
}

pub async fn show(db: &Database, reach: &Reach, id: &str) -> ApiResult<Value> {
    Ok(json_of(reach, &note_of(db, reach, id).await?, true))
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/intel/notes", get(list_route).post(create_route))
        .route(
            "/o/{org}/intel/notes/{id}",
            get(show_route).put(update_route).delete(delete_route),
        )
        .route("/o/{org}/intel/notes/{id}/restore", post(restore_route))
}

type At = Path<(String, String)>;

async fn list_route(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(f): Query<Filter>,
) -> ApiResult<Json<Value>> {
    let reach = viewer(&s, &headers, &org).await?;
    Ok(Json(list(&s.records.db, &reach, &f).await?))
}

async fn create_route(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(body): Json<NoteInput>,
) -> ApiResult<Json<Value>> {
    let reach = viewer(&s, &headers, &org).await?;
    Ok(Json(create(&s.records.db, &reach, body).await?))
}

async fn show_route(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): At,
) -> ApiResult<Json<Value>> {
    let reach = viewer(&s, &headers, &org).await?;
    Ok(Json(show(&s.records.db, &reach, &id).await?))
}

async fn update_route(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): At,
    Json(body): Json<NoteInput>,
) -> ApiResult<Json<Value>> {
    let reach = viewer(&s, &headers, &org).await?;
    Ok(Json(update(&s.records.db, &reach, &id, body).await?))
}

async fn delete_route(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): At,
) -> ApiResult<Json<Value>> {
    let reach = viewer(&s, &headers, &org).await?;
    Ok(Json(trash(&s.records.db, &reach, &id, true).await?))
}

async fn restore_route(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): At,
) -> ApiResult<Json<Value>> {
    let reach = viewer(&s, &headers, &org).await?;
    Ok(Json(trash(&s.records.db, &reach, &id, false).await?))
}
