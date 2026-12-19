//! Upload links: a page someone outside opens without an account to send files into a folder. The engine makes the
//! link and its token (`links.rs`); this portal keeps what may come through it: how many files, how large, which
//! kinds, until when. What arrives belongs to whoever made the link and carries the sender's name.

use crate::folders::{Tree, field};
use crate::model::{KINDS, Viewer, iso};
use crate::rules;
use crate::store;
use crate::upload::{self, NewUpload, Session};
use futures::TryStreamExt;
use mongodb::Collection;
use mongodb::bson::{Bson, DateTime, Document, doc};
use mongodb::options::ReturnDocument;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::links::{LINKS as ENGINE_LINKS, NewLink, PageCtx, PublicPage, token_hash};
use portal_engine::records::Records;
use portal_engine::seal;
use portal_engine::values::{FieldErrors, is_email};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::time::Duration;

pub const LINKS: &str = "upload_links";
/// The engine's name for the page (`/s/<token>`).
const PAGE: &str = "upload";
const DAY: u64 = 86_400;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LinkRow {
    #[serde(rename = "_id")]
    id: String,
    org: String,
    title: String,
    message: Option<String>,
    folder: Option<String>,
    visibility: String,
    kinds: Vec<String>,
    max_files: i64,
    max_mb: i64,
    ask_name: bool,
    expires_at: DateTime,
    /// The engine's link.
    link: String,
    /// Places taken: files that arrived and files on their way.
    taken: i64,
    files: i64,
    bytes: i64,
    created_by: String,
    created_at: DateTime,
    revoked_at: Option<DateTime>,
    /// When the last file came.
    #[serde(default)]
    last_at: Option<DateTime>,
}

impl LinkRow {
    fn status(&self) -> &'static str {
        if self.revoked_at.is_some() {
            "revoked"
        } else if self.files >= self.max_files {
            "full"
        } else if self.expires_at <= DateTime::now() {
            "expired"
        } else {
            "active"
        }
    }

    fn view(&self) -> Value {
        json!({
            "id": self.id, "title": self.title, "message": self.message, "folder": self.folder,
            "visibility": self.visibility, "kinds": self.kinds, "maxFiles": self.max_files, "maxMb": self.max_mb,
            "askName": self.ask_name, "expiresAt": iso(self.expires_at), "files": self.files, "bytes": self.bytes,
            "createdBy": self.created_by, "createdAt": iso(self.created_at), "status": self.status(),
            "lastAt": self.last_at.and_then(iso),
        })
    }
}

fn rows(records: &Records) -> Collection<LinkRow> {
    records.db.collection(LINKS)
}

/// What a person chooses for an upload link.
#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LinkInput {
    /// What the page asks for, such as "Photos of the event".
    pub title: String,
    /// More words for the person who opens it.
    #[serde(default)]
    pub message: Option<String>,
    /// The folder's id the files go to; null for the library's top.
    #[serde(default)]
    pub folder: Option<String>,
    /// Who sees what arrives: `team` or `private`.
    pub visibility: String,
    /// What may be sent: image, video, audio, document, archive.
    pub kinds: Vec<String>,
    /// How many files it takes in all, 1 to 100.
    pub max_files: i64,
    /// The largest file, in MB.
    pub max_mb: i64,
    /// Days it works, 1 to 90.
    pub days: i64,
    /// Ask the sender for a name and an email address.
    pub ask_name: bool,
}

fn check(input: &LinkInput) -> ApiResult<()> {
    let mut errors = FieldErrors::new();
    let mut put = |key: &str, why: &str| {
        errors.insert(key.to_owned(), why.to_owned());
    };
    let title = input.title.trim().chars().count();
    if !(2..=120).contains(&title) {
        put("title", "Use 2 to 120 characters.");
    }
    if input
        .message
        .as_ref()
        .is_some_and(|m| m.chars().count() > 1000)
    {
        put("message", "Use at most 1000 characters.");
    }
    if !["team", "private"].contains(&input.visibility.as_str()) {
        put("visibility", "Choose team or private.");
    }
    if input.kinds.is_empty() || input.kinds.iter().any(|k| !KINDS.contains(&k.as_str())) {
        put("kinds", "Choose what may be sent.");
    }
    if !(1..=100).contains(&input.max_files) {
        put("maxFiles", "Enter a whole number from 1 to 100.");
    }
    if !(1..=200).contains(&input.max_mb) {
        put("maxMb", "Enter a whole number from 1 to 200.");
    }
    if !(1..=90).contains(&input.days) {
        put("days", "Enter a whole number from 1 to 90.");
    }
    if errors.is_empty() {
        Ok(())
    } else {
        Err(ApiError::invalid(errors))
    }
}

/// Makes an upload link. The answer's `url` is the only time the whole address is shown.
pub async fn create(records: &Records, org: &str, input: &LinkInput, by: &str) -> ApiResult<Value> {
    check(input)?;
    let tree = Tree::load(records, org).await?;
    let folder = tree.target(input.folder.as_deref())?;
    let rules = rules::load(records, org, "website").await?;
    if input.kinds.iter().all(|k| rules.formats(k).is_empty()) {
        return Err(field(
            "kinds",
            "The upload rules for the website allow none of these.",
        ));
    }
    let id = store::new_id();
    let lasts = Duration::from_secs(input.days.unsigned_abs() * DAY);
    let made = records
        .links()
        .create(org, NewLink::new(PAGE, &id, by).expires_in(lasts))
        .await?;
    let now = DateTime::now();
    let row = LinkRow {
        id,
        org: org.into(),
        title: input.title.trim().into(),
        message: input
            .message
            .as_deref()
            .map(str::trim)
            .filter(|m| !m.is_empty())
            .map(str::to_owned),
        folder,
        visibility: input.visibility.clone(),
        kinds: input.kinds.clone(),
        max_files: input.max_files,
        max_mb: input.max_mb,
        ask_name: input.ask_name,
        expires_at: DateTime::from_millis(now.timestamp_millis() + input.days * 86_400_000),
        link: made.id,
        taken: 0,
        files: 0,
        bytes: 0,
        created_by: by.into(),
        created_at: now,
        revoked_at: None,
        last_at: None,
    };
    rows(records).insert_one(&row).await?;
    let mut v = row.view();
    v["url"] = json!(made.url);
    Ok(v)
}

/// The upload links a viewer made (an admin sees everyone's), newest first.
pub async fn list(records: &Records, org: &str, who: &Viewer) -> ApiResult<Value> {
    let mut filter = doc! { "org": org };
    if !who.admin {
        filter.insert("createdBy", &who.email);
    }
    let found: Vec<LinkRow> = rows(records)
        .find(filter)
        .sort(doc! { "createdAt": -1 })
        .limit(200)
        .await?
        .try_collect()
        .await?;
    let tree = Tree::load(records, org).await?;
    let people = crate::library::names(records, found.iter().map(|l| l.created_by.clone())).await?;
    let items: Vec<Value> = found
        .iter()
        .map(|l| {
            let mut v = l.view();
            v["folderPath"] = json!(tree.path_text(l.folder.as_deref()));
            v
        })
        .collect();
    Ok(json!({ "items": items, "people": people }))
}

/// Stops an upload link. What already arrived stays.
pub async fn revoke(records: &Records, org: &str, id: &str, who: &Viewer) -> ApiResult<Value> {
    let missing = || ApiError::not_found("This upload link does not exist.");
    let row = rows(records)
        .find_one(doc! { "_id": id, "org": org })
        .await?
        .filter(|l| who.admin || l.created_by == who.email)
        .ok_or_else(missing)?;
    records.links().revoke(org, &row.link).await?;
    let after = rows(records)
        .find_one_and_update(
            doc! { "_id": id, "org": org },
            doc! { "$set": { "revokedAt": DateTime::now() } },
        )
        .return_document(ReturnDocument::After)
        .await?
        .ok_or_else(missing)?;
    Ok(after.view())
}

// The page outside

/// The kinds a link takes that the website's rules still allow.
async fn offered(records: &Records, row: &LinkRow) -> ApiResult<(rules::Rules, Vec<String>)> {
    let rules = rules::load(records, &row.org, "website").await?;
    let kinds = row
        .kinds
        .iter()
        .filter(|k| !rules.formats(k).is_empty())
        .cloned()
        .collect();
    Ok((rules, kinds))
}

/// What the page at `/s/<token>` shows.
pub fn page() -> PublicPage {
    PublicPage::new(PAGE, |ctx: PageCtx| async move {
        let row = rows(&ctx.records)
            .find_one(doc! { "_id": &ctx.link.subject, "org": &ctx.org })
            .await?
            .ok_or_else(|| ApiError::not_found("This link does not exist."))?;
        let (rules, kinds) = offered(&ctx.records, &row).await?;
        let formats: Vec<&str> = kinds.iter().flat_map(|k| rules.formats(k)).collect();
        // The sender's browser makes pictures smaller with these before it sends them.
        let shrink: Map<String, Value> =
            ["compressImages", "imageQuality", "shrinkTo", "convertTo"]
                .iter()
                .filter_map(|k| Some(((*k).to_owned(), rules.values.get(*k)?.clone())))
                .collect();
        Ok(json!({
            "shrink": shrink,
            "title": row.title, "message": row.message, "askName": row.ask_name, "status": row.status(),
            "maxFiles": row.max_files, "left": (row.max_files - row.taken).max(0), "maxMb": row.max_mb,
            "kinds": kinds, "formats": formats, "expiresAt": iso(row.expires_at),
        }))
    })
}

/// What someone outside says before sending a file.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OutsideStart {
    token: String,
    name: String,
    size: i64,
    #[serde(default)]
    sender_name: String,
    #[serde(default)]
    sender_email: String,
}

fn sender_of(row: &LinkRow, b: &OutsideStart) -> ApiResult<Option<String>> {
    let (name, email) = (b.sender_name.trim(), b.sender_email.trim());
    if !row.ask_name {
        return Ok(None);
    }
    let mut errors = FieldErrors::new();
    if !(2..=80).contains(&name.chars().count()) || name.chars().any(char::is_control) {
        errors.insert("senderName".into(), "Enter your name.".into());
    }
    if !is_email(email) {
        errors.insert("senderEmail".into(), "Enter your email address.".into());
    }
    if errors.is_empty() {
        Ok(Some(format!("{name} <{email}>")))
    } else {
        Err(ApiError::invalid(errors))
    }
}

/// Starts a file sent through a link. Answers the session and the key its parts must carry.
pub async fn start(records: &Records, b: &OutsideStart) -> ApiResult<Value> {
    let closed = || ApiError::not_found("This link does not work any more.");
    let link = records
        .db
        .collection::<Document>(ENGINE_LINKS)
        .find_one(doc! { "tokenHash": token_hash(&b.token), "kind": PAGE, "revokedAt": Bson::Null })
        .await?
        .ok_or_else(closed)?;
    let row = rows(records)
        .find_one(doc! { "_id": link.get_str("subject").unwrap_or_default() })
        .await?
        .ok_or_else(closed)?;
    match row.status() {
        "active" => {}
        "full" => return Err(full()),
        _ => return Err(closed()),
    }
    let sender = sender_of(&row, b)?;
    if b.size < 1 {
        return Err(ApiError::bad_request("This file is empty."));
    }
    let (rules, _) = offered(records, &row).await?;
    rules
        .check_promise(&b.name, b.size)
        .map_err(ApiError::bad_request)?;
    if let Some(mime) = crate::model::promised(&b.name) {
        fits(&row, crate::model::kind_of(mime), b.size)?;
    }
    let taken = rows(records)
        .update_one(
            doc! { "_id": &row.id, "$expr": { "$lt": ["$taken", "$maxFiles"] } },
            doc! { "$inc": { "taken": 1_i64 } },
        )
        .await?;
    if taken.matched_count == 0 {
        return Err(full());
    }
    let key = seal::token(32);
    let mut s = Session::new(
        &row.org,
        &row.created_by,
        NewUpload {
            name: b.name.clone(),
            size: b.size,
            folder: row.folder.clone(),
            visibility: Some(row.visibility.clone()),
            source: "link",
            ..NewUpload::default()
        },
    );
    s.surface = "website".into();
    s.link = Some(row.id.clone());
    s.sender = sender;
    s.key_hash = Some(token_hash(&key));
    if let Err(e) = upload::open(records, &s).await {
        give_back(records, &row.id).await?;
        return Err(e);
    }
    let mut v = s.view();
    v["key"] = json!(key);
    Ok(v)
}

fn full() -> ApiError {
    ApiError::bad_request("This link has taken all the files it can.")
}

fn fits(row: &LinkRow, kind: &str, size: i64) -> ApiResult<()> {
    if !row.kinds.iter().any(|k| k == kind) {
        return Err(ApiError::bad_request(format!(
            "This link does not take this kind of file ({kind})."
        )));
    }
    if size > row.max_mb * 1_048_576 {
        return Err(ApiError::bad_request(format!(
            "This file is {}; the largest this link takes is {}.",
            rules::size_text(size),
            rules::size_text(row.max_mb * 1_048_576)
        )));
    }
    Ok(())
}

/// Holds what arrived to the link: its kind and size, and that nobody stopped it meanwhile.
pub async fn check_kind(records: &Records, link: &str, kind: &str, size: i64) -> ApiResult<()> {
    let row = rows(records)
        .find_one(doc! { "_id": link })
        .await?
        .filter(|l| l.revoked_at.is_none())
        .ok_or_else(|| ApiError::bad_request("This link was stopped."))?;
    fits(&row, kind, size)
}

/// A file that did not make it frees its place.
pub async fn give_back(records: &Records, link: &str) -> ApiResult<()> {
    rows(records)
        .update_one(
            doc! { "_id": link, "taken": { "$gt": 0 } },
            doc! { "$inc": { "taken": -1_i64 } },
        )
        .await?;
    Ok(())
}

pub async fn received(records: &Records, link: &str, bytes: i64) -> ApiResult<()> {
    rows(records)
        .update_one(
            doc! { "_id": link },
            doc! { "$inc": { "files": 1_i64, "bytes": bytes }, "$set": { "lastAt": DateTime::now() } },
        )
        .await?;
    Ok(())
}

/// Who a file sent through a link is finished as: whoever made the link.
pub fn maker(s: &Session) -> Viewer {
    Viewer {
        email: s.by.clone(),
        admin: false,
    }
}
