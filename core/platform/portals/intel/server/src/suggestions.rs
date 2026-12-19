//! Changes of the library that wait for a second person: a new note or other words for one, often from an answer. An
//! owner or admin who did not suggest it decides; what nobody decides ends after 14 days.

use crate::audit;
use crate::notes::{self, NoteInput};
use crate::reach::{Reach, managers_only, viewer};
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures::TryStreamExt;
use mongodb::bson::{DateTime, Document, doc};
use mongodb::options::ReturnDocument;
use mongodb::{Collection, Database, IndexModel};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use serde::Deserialize;
use serde_json::{Value, json};

pub const STORE: &str = "_suggestions";
const WAITS_MS: i64 = 14 * 86_400_000;
/// How many of one person may wait at a time.
const MAX_WAITING: u64 = 30;
const WAITING: &str = "waiting";
const STATUSES: [&str; 5] = [WAITING, "approved", "declined", "withdrawn", "expired"];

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
    let keys = doc! { "org": 1, "status": 1, "at": -1 };
    store(db)
        .create_index(IndexModel::builder().keys(keys).build())
        .await
        .map(|_| ())
}

#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Suggest {
    /// The note to change, with the version you read in `note.version`; a new note without it.
    #[serde(default)]
    pub id: Option<String>,
    /// The note as it should be, for everyone or for admins.
    pub note: NoteInput,
    /// Why, for the person who decides. At most 500 characters.
    #[serde(default)]
    pub why: String,
}

fn conflict(message: &str) -> ApiError {
    ApiError::new(StatusCode::CONFLICT, message)
}

fn short(words: &str) -> ApiResult<&str> {
    let words = words.trim();
    if words.chars().count() > 500 {
        return Err(ApiError::bad_request("Use at most 500 characters."));
    }
    Ok(words)
}

fn json_of(reach: &Reach, d: &Document) -> Value {
    let mine = text(d, "by") == reach.email;
    let waits = text(d, "status") == WAITING;
    json!({
        "id": text(d, "_id"), "note": text(d, "note"), "title": text(d, "title"), "body": text(d, "body"),
        "folder": text(d, "folder"), "tags": notes::tags_of(d), "visibility": text(d, "visibility"),
        "was": text(d, "was"), "why": text(d, "why"), "by": text(d, "by"), "at": d.get_i64("at").ok(),
        "expiresAt": d.get_i64("expiresAt").ok(), "status": text(d, "status"), "decidedBy": text(d, "decidedBy"),
        "decidedAt": d.get_i64("decidedAt").ok(), "reason": text(d, "reason"),
        "mayDecide": waits && reach.manager && !mine, "mayWithdraw": waits && mine,
    })
}

/// What nobody decided in time has ended.
async fn expire(db: &Database, org: &str) -> ApiResult<()> {
    let late = doc! { "org": org, "status": WAITING, "expiresAt": { "$lt": now() } };
    store(db)
        .update_many(late, doc! { "$set": { "status": "expired" } })
        .await?;
    Ok(())
}

/// Suggests a note, or other words for one the person can read.
pub async fn make(db: &Database, reach: &Reach, input: Suggest) -> ApiResult<Value> {
    let note = notes::checked(reach, input.note)?;
    let why = short(&input.why)?;
    if note.visibility == notes::ME {
        return Err(ApiError::bad_request(
            "A note for yourself needs nobody's approval: write it in the library.",
        ));
    }
    let id = input.id.unwrap_or_default();
    let mut was = String::new();
    if !id.is_empty() {
        let found = notes::note_of(db, reach, &id).await?;
        if text(&found, "visibility") == notes::ME || found.get_i64("deletedAt").is_ok() {
            return Err(ApiError::bad_request(
                "A private note or one in the trash takes no suggestions.",
            ));
        }
        if found.get_i64("version").unwrap_or(0) != note.version {
            return Err(ApiError::conflict(notes::json_of(reach, &found, true)));
        }
        text(&found, "body").clone_into(&mut was);
    }
    expire(db, &reach.org).await?;
    let waiting = doc! { "org": &reach.org, "by": &reach.email, "status": WAITING };
    if store(db).count_documents(waiting).await? >= MAX_WAITING {
        return Err(conflict(
            "30 of your suggestions wait already. Withdraw one first.",
        ));
    }
    let at = now();
    let d = doc! {
        "_id": uuid::Uuid::new_v4().simple().to_string(), "org": &reach.org, "note": id, "title": note.title,
        "body": note.body, "folder": note.folder, "tags": note.tags, "visibility": note.visibility,
        "version": note.version, "was": was, "why": why, "by": &reach.email, "at": at, "expiresAt": at + WAITS_MS,
        "status": WAITING,
    };
    store(db).insert_one(&d).await?;
    audit::note(db, reach, "suggested", text(&d, "title")).await;
    Ok(json_of(reach, &d))
}

/// Owners and admins see every suggestion, the others their own. Those that wait come first.
pub async fn list(db: &Database, reach: &Reach, status: &str) -> ApiResult<Value> {
    expire(db, &reach.org).await?;
    let mut filter = doc! { "org": &reach.org };
    if !reach.manager {
        filter.insert("by", &reach.email);
    }
    let mut waits = filter.clone();
    waits.insert("status", WAITING);
    let waiting = store(db).count_documents(waits).await?;
    if STATUSES.contains(&status) {
        filter.insert("status", status);
    }
    let mut rows: Vec<Document> = store(db)
        .find(filter)
        .sort(doc! { "at": -1, "_id": 1 })
        .limit(200)
        .await?
        .try_collect()
        .await?;
    rows.sort_by_key(|d| text(d, "status") != WAITING);
    let items: Vec<Value> = rows.iter().map(|d| json_of(reach, d)).collect();
    Ok(json!({ "items": items, "waiting": waiting, "manager": reach.manager }))
}

/// Ends a suggestion that still waits; whoever comes second finds it decided.
async fn end(
    db: &Database,
    reach: &Reach,
    mut one: Document,
    set: Document,
) -> ApiResult<Document> {
    expire(db, &reach.org).await?;
    one.insert("org", &reach.org);
    one.insert("status", WAITING);
    store(db)
        .find_one_and_update(one, doc! { "$set": set })
        .return_document(ReturnDocument::After)
        .await?
        .ok_or_else(|| {
            conflict("This suggestion does not wait any more, or it is not yours to end.")
        })
}

#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Decision {
    /// true writes the note, false declines it.
    pub approve: bool,
    /// A word to the person who suggested it. At most 500 characters.
    #[serde(default)]
    pub reason: String,
}

/// An owner or admin who did not suggest it says yes or no. Yes writes the note.
pub async fn decide(db: &Database, reach: &Reach, id: &str, d: &Decision) -> ApiResult<Value> {
    managers_only(reach)?;
    let reason = short(&d.reason)?;
    let mine = doc! { "_id": id, "org": &reach.org, "by": &reach.email };
    if store(db).find_one(mine).await?.is_some() {
        return Err(ApiError::forbidden(
            "Somebody else decides about your own suggestion.",
        ));
    }
    let status = if d.approve { "approved" } else { "declined" };
    let set =
        doc! { "status": status, "decidedBy": &reach.email, "decidedAt": now(), "reason": reason };
    let mut row = end(db, reach, doc! { "_id": id }, set).await?;
    if d.approve {
        match write(db, reach, &row).await {
            Ok(note) => {
                let made = note["id"].as_str().unwrap_or_default();
                row.insert("note", made);
                store(db)
                    .update_one(doc! { "_id": id }, doc! { "$set": { "note": made } })
                    .await?;
            }
            Err(e) => {
                // It was not written, so nothing was decided.
                let back = doc! {
                    "$set": { "status": WAITING }, "$unset": { "decidedBy": "", "decidedAt": "", "reason": "" },
                };
                store(db).update_one(doc! { "_id": id }, back).await?;
                return Err(if e.status == StatusCode::CONFLICT {
                    conflict(
                        "The note was changed after this suggestion. Decline it, or change the note yourself.",
                    )
                } else {
                    e
                });
            }
        }
    }
    let what = format!("{} ({})", text(&row, "title"), text(&row, "by"));
    audit::note(db, reach, &format!("suggestion-{status}"), &what).await;
    Ok(json_of(reach, &row))
}

async fn write(db: &Database, reach: &Reach, d: &Document) -> ApiResult<Value> {
    let input = NoteInput {
        title: text(d, "title").to_owned(),
        body: text(d, "body").to_owned(),
        folder: text(d, "folder").to_owned(),
        tags: notes::tags_of(d),
        visibility: text(d, "visibility").to_owned(),
        version: d.get_i64("version").unwrap_or(0),
    };
    match text(d, "note") {
        "" => notes::write(db, reach, input, text(d, "by")).await,
        id => notes::update(db, reach, id, input).await,
    }
}

pub async fn withdraw(db: &Database, reach: &Reach, id: &str) -> ApiResult<Value> {
    let mine = doc! { "_id": id, "by": &reach.email };
    let row = end(db, reach, mine, doc! { "status": "withdrawn" }).await?;
    audit::note(db, reach, "suggestion-withdrawn", text(&row, "title")).await;
    Ok(json_of(reach, &row))
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/o/{org}/intel/suggestions",
            get(list_route).post(make_route),
        )
        .route("/o/{org}/intel/suggestions/{id}/decide", post(decide_route))
        .route(
            "/o/{org}/intel/suggestions/{id}/withdraw",
            post(withdraw_route),
        )
}

type At = Path<(String, String)>;

#[derive(Debug, Default, Deserialize)]
struct Which {
    #[serde(default)]
    status: String,
}

async fn list_route(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(w): Query<Which>,
) -> ApiResult<Json<Value>> {
    let reach = viewer(&s, &headers, &org).await?;
    Ok(Json(list(&s.records.db, &reach, &w.status).await?))
}

async fn make_route(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(body): Json<Suggest>,
) -> ApiResult<Json<Value>> {
    let reach = viewer(&s, &headers, &org).await?;
    Ok(Json(make(&s.records.db, &reach, body).await?))
}

async fn decide_route(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): At,
    Json(body): Json<Decision>,
) -> ApiResult<Json<Value>> {
    let reach = viewer(&s, &headers, &org).await?;
    Ok(Json(decide(&s.records.db, &reach, &id, &body).await?))
}

async fn withdraw_route(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): At,
) -> ApiResult<Json<Value>> {
    let reach = viewer(&s, &headers, &org).await?;
    Ok(Json(withdraw(&s.records.db, &reach, &id).await?))
}
