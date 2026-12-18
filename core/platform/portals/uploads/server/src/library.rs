//! The files themselves: finding them, and renaming, moving, sharing, deleting and bringing them back. Every change is
//! written in the file's history and told to the other portals. Reading the bytes is `content`.

use crate::folders::{Tree, field};
use crate::model::{self, FileRow, KINDS, LIBRARY, Version, Viewer, iso};
use crate::rules;
use crate::store::{self, Entry};
use axum::http::StatusCode;
use futures::TryStreamExt;
use mongodb::bson::{self, Bson, DateTime, Document, doc};
use mongodb::options::ReturnDocument;
use portal_engine::config::portal_url;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::files::clean_name;
use portal_engine::records::Records;
use portal_engine::seal;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

pub const VISIBILITIES: &[&str] = &["private", "team", "public"];
/// At most this many files in one bulk action.
pub const BULK_MAX: usize = 200;

pub fn missing() -> ApiError {
    ApiError::not_found("This file does not exist.")
}

/// The file, if the viewer may see it (in the trash or not).
pub async fn find(records: &Records, org: &str, id: &str, who: &Viewer) -> ApiResult<FileRow> {
    store::files(&records.db)
        .find_one(doc! { "_id": id, "org": org })
        .await?
        .filter(|f| who.sees(f))
        .ok_or_else(missing)
}

/// The file, if the viewer may change it.
async fn mine(records: &Records, org: &str, id: &str, who: &Viewer) -> ApiResult<FileRow> {
    let f = find(records, org, id, who).await?;
    if !f.own() {
        return Err(ApiError::forbidden(format!(
            "This file belongs to another portal ({}). Change it there.",
            f.portal
        )));
    }
    if !who.changes(&f) {
        return Err(ApiError::forbidden(
            "Only the person who uploaded this file or an admin can change it.",
        ));
    }
    Ok(f)
}

/// [`mine`], and not in the trash.
pub async fn live(records: &Records, org: &str, id: &str, who: &Viewer) -> ApiResult<FileRow> {
    let f = mine(records, org, id, who).await?;
    if f.deleted_at.is_some() {
        return Err(ApiError::bad_request(
            "This file is in the trash. Restore it first.",
        ));
    }
    Ok(f)
}

/// Writes `set` if nobody changed the file since it was read; the file after.
async fn write(records: &Records, f: &FileRow, mut set: Document) -> ApiResult<FileRow> {
    set.insert("updatedAt", DateTime::now());
    set.insert("rev", f.rev + 1);
    store::files(&records.db)
        .find_one_and_update(
            doc! { "_id": &f.id, "org": &f.org, "rev": f.rev },
            doc! { "$set": set },
        )
        .return_document(ReturnDocument::After)
        .await?
        .ok_or_else(|| {
            ApiError::new(
                StatusCode::CONFLICT,
                "Someone else changed this file a moment ago. Look at it again and retry.",
            )
        })
}

// Finding

/// What a list asks for.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Query {
    /// `live` (default) or `trash`.
    pub view: Option<String>,
    pub q: Option<String>,
    /// A folder's id, or `top` for the files in no folder. Left out: every folder and every portal.
    pub folder: Option<String>,
    /// One or more kinds, separated by commas.
    pub kind: Option<String>,
    /// One or more portals, separated by commas (`uploads` is the library itself).
    pub portal: Option<String>,
    pub person: Option<String>,
    pub visibility: Option<String>,
    pub min_size: Option<i64>,
    pub max_size: Option<i64>,
    /// `2026-12-31`, both days included.
    pub from: Option<String>,
    pub to: Option<String>,
    /// `name`, `size`, `kind`, `portal`, `owner`, `deletedAt` or `createdAt` (default).
    pub sort: Option<String>,
    /// `asc` or `desc` (default).
    pub dir: Option<String>,
    pub page: Option<u64>,
    pub page_size: Option<i64>,
}

/// The text as a pattern that matches only itself.
fn literal(q: &str) -> String {
    q.chars().fold(String::new(), |mut out, c| {
        if !c.is_alphanumeric() && c != ' ' {
            out.push('\\');
        }
        out.push(c);
        out
    })
}

fn day(value: &str, key: &str, end: bool) -> ApiResult<DateTime> {
    let at = if end { "23:59:59.999" } else { "00:00:00.000" };
    DateTime::parse_rfc3339_str(format!("{value}T{at}Z"))
        .map_err(|_| ApiError::bad_request(format!("{key} must be a date like 2026-12-31.")))
}

fn one_of(value: &str, allowed: &[&str], key: &str) -> ApiResult<()> {
    if allowed.contains(&value) {
        Ok(())
    } else {
        Err(ApiError::bad_request(format!(
            "{key} must be one of: {}.",
            allowed.join(", ")
        )))
    }
}

fn words(v: &Option<String>) -> &str {
    v.as_deref().map(str::trim).unwrap_or_default()
}

fn filter(org: &str, q: &Query, who: &Viewer) -> ApiResult<Document> {
    let mut and = vec![doc! { "org": org }, who.filter()];
    match words(&q.view) {
        "" | "live" => and.push(doc! { "deletedAt": Bson::Null }),
        // Other portals' files are brought back there, not here.
        "trash" => {
            and.push(doc! { "deletedAt": { "$ne": Bson::Null }, "portal": LIBRARY });
            if !who.admin {
                and.push(doc! { "owner": &who.email });
            }
        }
        _ => return Err(ApiError::bad_request("view must be live or trash.")),
    }
    let text = words(&q.q);
    if !text.is_empty() {
        let rx = doc! { "$regex": literal(text), "$options": "i" };
        and.push(doc! { "$or": [
            { "name": rx.clone() }, { "note": rx.clone() }, { "owner": rx.clone() }, { "sender": rx },
        ] });
    }
    match words(&q.folder) {
        "" => {}
        "top" => and.push(doc! { "portal": LIBRARY, "folder": Bson::Null }),
        id => and.push(doc! { "portal": LIBRARY, "folder": id }),
    }
    let kind = words(&q.kind);
    if !kind.is_empty() {
        let kinds: Vec<&str> = kind.split(',').collect();
        for k in &kinds {
            one_of(k, KINDS, "kind")?;
        }
        and.push(doc! { "kind": { "$in": kinds } });
    }
    let portal = words(&q.portal);
    if !portal.is_empty() {
        and.push(doc! { "portal": { "$in": portal.split(',').collect::<Vec<_>>() } });
    }
    let person = words(&q.person).to_lowercase();
    if !person.is_empty() {
        and.push(doc! { "owner": person });
    }
    let visibility = words(&q.visibility);
    if !visibility.is_empty() {
        one_of(visibility, VISIBILITIES, "visibility")?;
        and.push(doc! { "portal": LIBRARY, "visibility": visibility });
    }
    if let Some(n) = q.min_size {
        and.push(doc! { "size": { "$gte": n } });
    }
    if let Some(n) = q.max_size {
        and.push(doc! { "size": { "$lte": n } });
    }
    for (value, key, op, end) in [
        (&q.from, "from", "$gte", false),
        (&q.to, "to", "$lte", true),
    ] {
        let v = words(value);
        if !v.is_empty() {
            and.push(doc! { "createdAt": { op: day(v, key, end)? } });
        }
    }
    Ok(doc! { "$and": and })
}

/// The names of people, by email (the email itself for someone who never signed in here).
pub async fn names(
    records: &Records,
    emails: impl IntoIterator<Item = String>,
) -> ApiResult<BTreeMap<String, String>> {
    let mut out = BTreeMap::new();
    for email in emails.into_iter().collect::<BTreeSet<_>>() {
        let name = records.staff().name_of(&email).await?;
        out.insert(email, name);
    }
    Ok(out)
}

/// A file as a viewer gets it: with the name of its folder and whether they may change it.
pub fn shown(f: &FileRow, tree: &Tree, who: &Viewer) -> Value {
    let mut v = f.view();
    v["canChange"] = json!(who.changes(f));
    v["folderPath"] = json!(tree.path_text(f.folder.as_deref()));
    v
}

/// One page of files: `{ rows, total, people }`.
pub async fn list(records: &Records, org: &str, q: &Query, who: &Viewer) -> ApiResult<Value> {
    let filter = filter(org, q, who)?;
    let size = q.page_size.unwrap_or(50);
    if !(1..=100).contains(&size) {
        return Err(ApiError::bad_request("pageSize must be 1 to 100."));
    }
    let page = q.page.unwrap_or(1).clamp(1, 10_000);
    let sort = match q.sort.as_deref().unwrap_or("createdAt") {
        "name" => "nameKey",
        s @ ("size" | "kind" | "createdAt" | "deletedAt" | "portal" | "owner") => s,
        _ => return Err(ApiError::bad_request("Files cannot be sorted by this.")),
    };
    let dir = if q.dir.as_deref() == Some("asc") {
        1
    } else {
        -1
    };
    let coll = store::files(&records.db);
    let total = coll.count_documents(filter.clone()).await?;
    let rows: Vec<FileRow> = coll
        .find(filter)
        .sort(doc! { sort: dir, "_id": 1 })
        .skip((page - 1) * size.unsigned_abs())
        .limit(size)
        .await?
        .try_collect()
        .await?;
    let people = names(records, rows.iter().map(|f| f.owner.clone())).await?;
    let tree = Tree::load(records, org).await?;
    let rows: Vec<Value> = rows.iter().map(|f| shown(f, &tree, who)).collect();
    Ok(json!({ "rows": rows, "total": total, "people": people }))
}

/// The address anyone can open a public file at.
pub fn public_url(f: &FileRow) -> Option<String> {
    let key = f.public_key.as_ref()?;
    (f.visibility == "public" && f.deleted_at.is_none())
        .then(|| format!("{}/api/f/{key}", portal_url(LIBRARY)))
}

/// Everything about one file: where it is, where it is used, its versions, copies and history.
pub async fn detail(records: &Records, org: &str, id: &str, who: &Viewer) -> ApiResult<Value> {
    let f = find(records, org, id, who).await?;
    let tree = Tree::load(records, org).await?;
    let mut same = vec![doc! { "size": f.size, "mime": &f.mime, "nameKey": &f.name_key }];
    if let Some(hash) = &f.sha256 {
        same.push(doc! { "sha256": hash });
    }
    let copies: Vec<FileRow> = store::files(&records.db)
        .find(doc! {
            "org": org, "_id": { "$ne": id }, "deletedAt": Bson::Null,
            "$and": [{ "$or": same }, who.filter()],
        })
        .limit(10)
        .await?
        .try_collect()
        .await?;
    let history = store::history(&records.db, org, id).await?;
    let emails = std::iter::once(f.owner.clone())
        .chain(f.deleted_by.clone())
        .chain(f.versions.iter().map(|v| v.by.clone()))
        .chain(
            history
                .iter()
                .filter_map(|h| h["by"].as_str().map(str::to_owned)),
        );
    let people = names(records, emails).await?;
    let versions: Vec<Value> = f
        .versions
        .iter()
        .rev()
        .map(|o| {
            json!({ "n": o.n, "mime": o.mime, "size": o.size, "width": o.width, "height": o.height,
                "at": iso(o.at), "by": o.by })
        })
        .collect();
    let copies: Vec<Value> = copies.iter().map(|c| shown(c, &tree, who)).collect();
    let mut v = shown(&f, &tree, who);
    v["publicUrl"] = json!(public_url(&f));
    v["versions"] = json!(versions);
    v["copies"] = json!(copies);
    v["history"] = json!(history);
    v["people"] = json!(people);
    Ok(v)
}

// Changing

/// What to change about a file. `folder` and `note`: None keeps it, Some(None) clears it.
#[derive(Debug, Clone, Default)]
pub struct Change {
    pub name: Option<String>,
    pub folder: Option<Option<String>>,
    pub visibility: Option<String>,
    pub note: Option<Option<String>>,
    pub reason: Option<String>,
}

/// A new name keeps the file's extension: without it nobody could open the file.
fn rename(f: &FileRow, raw: &str) -> ApiResult<String> {
    if raw.trim().is_empty() {
        return Err(field("name", "Enter a name."));
    }
    let name = clean_name(raw);
    let Some((_, old)) = f.name.rsplit_once('.') else {
        return Ok(name);
    };
    if name
        .rsplit_once('.')
        .is_some_and(|(_, ext)| ext.eq_ignore_ascii_case(old))
    {
        return Ok(name);
    }
    let stem: String = name.chars().take(190).collect();
    Ok(clean_name(&format!("{stem}.{old}")))
}

pub async fn change(
    records: &Records,
    org: &str,
    id: &str,
    c: &Change,
    who: &Viewer,
) -> ApiResult<FileRow> {
    let f = live(records, org, id, who).await?;
    let mut set = Document::new();
    let mut notes: Vec<(&str, String)> = Vec::new();
    if let Some(raw) = &c.name {
        let name = rename(&f, raw)?;
        if name != f.name {
            notes.push(("renamed", format!("{} → {name}", f.name)));
            set.insert("nameKey", name.to_lowercase());
            set.insert("name", name);
        }
    }
    if let Some(folder) = &c.folder {
        let tree = Tree::load(records, org).await?;
        let target = tree.target(folder.as_deref())?;
        if target != f.folder {
            let text = |id: Option<&str>| tree.path_text(id).unwrap_or_else(|| "Library".into());
            notes.push((
                "moved",
                format!(
                    "{} → {}",
                    text(f.folder.as_deref()),
                    text(target.as_deref())
                ),
            ));
            set.insert("folder", target);
        }
    }
    if let Some(v) = c.visibility.as_deref().filter(|v| *v != f.visibility) {
        visible_as(v)?;
        notes.push(("visibility", format!("{} → {v}", f.visibility)));
        set.insert("visibility", v);
        // A new address every time it becomes public: the old one stays dead.
        set.insert("publicKey", (v == "public").then(|| seal::token(24)));
    }
    if let Some(text) = &c.note {
        let text = text
            .as_deref()
            .map(str::trim)
            .filter(|n| !n.is_empty())
            .map(str::to_owned);
        if text.as_ref().is_some_and(|n| n.chars().count() > 1000) {
            return Err(field("note", "Use at most 1000 characters."));
        }
        if text != f.note {
            notes.push(("noted", text.clone().unwrap_or_default()));
            set.insert("note", text);
        }
    }
    if notes.is_empty() {
        return Ok(f);
    }
    let why = c.reason.as_deref();
    let after = write(records, &f, set).await?;
    let changed: Vec<&str> = notes
        .iter()
        .map(|(action, _)| match *action {
            "renamed" => "name",
            "moved" => "folder",
            "noted" => "note",
            other => other,
        })
        .collect();
    for (action, detail) in &notes {
        let e = Entry::new(action, &who.email)
            .detail(detail.as_str())
            .reason(why);
        store::note(&records.db, org, id, e).await?;
    }
    // Whoever heard its name before it became private forgets it.
    let hidden = after.visibility == "private" && f.visibility != "private";
    let action = if hidden { "deleted" } else { "updated" };
    store::tell(records, action, &after, &who.email, &changed, why).await;
    Ok(after)
}

pub fn visible_as(v: &str) -> ApiResult<()> {
    if VISIBILITIES.contains(&v) {
        Ok(())
    } else {
        Err(field("visibility", "Choose private, team or public."))
    }
}

fn reason_of(raw: &str) -> ApiResult<String> {
    let why = raw.trim();
    if why.chars().count() < 3 {
        return Err(field("reason", "Say why in a few words."));
    }
    if why.chars().count() > 500 {
        return Err(field("reason", "Use at most 500 characters."));
    }
    Ok(why.to_owned())
}

/// Puts a file in the trash.
pub async fn delete(
    records: &Records,
    org: &str,
    id: &str,
    why: &str,
    who: &Viewer,
) -> ApiResult<FileRow> {
    let why = reason_of(why)?;
    let f = live(records, org, id, who).await?;
    let set = doc! { "deletedAt": DateTime::now(), "deletedBy": &who.email, "deleteReason": &why };
    let after = write(records, &f, set).await?;
    let e = Entry::new("deleted", &who.email).reason(Some(&why));
    store::note(&records.db, org, id, e).await?;
    store::tell(records, "deleted", &after, &who.email, &[], Some(&why)).await;
    Ok(after)
}

/// Takes a file out of the trash; into the library's top if its folder is gone.
pub async fn restore(records: &Records, org: &str, id: &str, who: &Viewer) -> ApiResult<FileRow> {
    let f = mine(records, org, id, who).await?;
    if f.deleted_at.is_none() {
        return Err(ApiError::bad_request("This file is not in the trash."));
    }
    let tree = Tree::load(records, org).await?;
    let folder = f.folder.clone().filter(|id| tree.get(id).is_some());
    let set = doc! { "deletedAt": Bson::Null, "deletedBy": Bson::Null, "deleteReason": Bson::Null, "folder": folder };
    let after = write(records, &f, set).await?;
    let e = Entry::new("restored", &who.email);
    store::note(&records.db, org, id, e).await?;
    store::tell(records, "updated", &after, &who.email, &["deletedAt"], None).await;
    Ok(after)
}

/// Removes files for good, with their bytes, versions and history.
async fn erase(records: &Records, org: &str, files: &[FileRow]) -> ApiResult<()> {
    let ids: Vec<String> = files.iter().map(|f| f.id.clone()).collect();
    let blobs: Vec<String> = files
        .iter()
        .flat_map(|f| f.blob.iter().chain(f.versions.iter().map(|v| &v.blob)))
        .cloned()
        .collect();
    store::files(&records.db)
        .delete_many(doc! { "org": org, "_id": { "$in": &ids } })
        .await?;
    store::drop_blobs(&records.db, &blobs).await?;
    store::forget_history(&records.db, org, &ids).await
}

/// Removes a file of the trash for good (admins). Nothing is left of it here; the event says why.
pub async fn purge(
    records: &Records,
    org: &str,
    id: &str,
    why: &str,
    who: &Viewer,
) -> ApiResult<()> {
    let why = reason_of(why)?;
    if !who.admin {
        return Err(ApiError::forbidden(
            "Only owners and admins can delete a file for good.",
        ));
    }
    let f = mine(records, org, id, who).await?;
    if f.deleted_at.is_none() {
        return Err(ApiError::bad_request("Put the file in the trash first."));
    }
    erase(records, org, std::slice::from_ref(&f)).await?;
    store::tell(records, "deleted", &f, &who.email, &[], Some(&why)).await;
    Ok(())
}

/// Empties what stayed in the trash longer than the rules say, and forgets other portals' files gone as long.
pub async fn sweep(records: &Records, org: &str) -> ApiResult<u64> {
    let days = rules::load(records, org, "portals")
        .await?
        .number("trashDays")
        .max(1);
    let before = DateTime::from_millis(DateTime::now().timestamp_millis() - days * 86_400_000);
    let mut removed = 0;
    loop {
        let old: Vec<FileRow> = store::files(&records.db)
            .find(doc! { "org": org, "deletedAt": { "$lt": before } })
            .limit(200)
            .await?
            .try_collect()
            .await?;
        if old.is_empty() {
            return Ok(removed);
        }
        removed += old.len() as u64;
        erase(records, org, &old).await?;
    }
}

// Versions

/// The bytes a file gets: a new upload, or an older version coming back.
#[derive(Debug, Clone)]
pub struct Stored {
    pub blob: String,
    pub mime: String,
    pub size: i64,
    pub sides: Option<(i64, i64)>,
    pub sha256: String,
    pub by: String,
}

/// Puts new bytes in a file. What it held becomes an older version; the rules say how many of those stay.
async fn put_bytes(
    records: &Records,
    f: &FileRow,
    b: &Stored,
    mut versions: Vec<Version>,
) -> ApiResult<FileRow> {
    let keep = rules::load(records, &f.org, "portals")
        .await?
        .number("keepVersions");
    versions.push(Version {
        n: f.version,
        blob: f.blob.clone().unwrap_or_default(),
        mime: f.mime.clone(),
        size: f.size,
        width: f.width,
        height: f.height,
        sha256: f.sha256.clone().unwrap_or_default(),
        at: f.bytes_at,
        by: f.bytes_by.clone(),
    });
    let extra = versions
        .len()
        .saturating_sub(usize::try_from(keep).unwrap_or(0));
    let gone: Vec<String> = versions.drain(..extra).map(|v| v.blob).collect();
    let (width, height) = b.sides.unzip();
    // A new type brings its own extension; the words of the name stay.
    let name = match model::format_of(&b.mime) {
        Some(ext) if b.mime != f.mime => {
            let stem = f.name.rsplit_once('.').map_or(f.name.as_str(), |(s, _)| s);
            format!("{stem}.{ext}")
        }
        _ => f.name.clone(),
    };
    let set = doc! {
        "blob": &b.blob, "mime": &b.mime, "kind": model::kind_of(&b.mime), "size": b.size,
        "width": width, "height": height, "sha256": &b.sha256, "version": f.version + 1,
        "bytesAt": DateTime::now(), "bytesBy": &b.by, "name": &name, "nameKey": name.to_lowercase(),
        "versions": bson::to_bson(&versions).map_err(|e| ApiError::internal(&e))?,
    };
    let after = write(records, f, set).await?;
    store::drop_blobs(&records.db, &gone).await?;
    Ok(after)
}

/// New bytes for a file (`action`: `replaced`, or `edited` with the image tools).
pub async fn replace(
    records: &Records,
    f: &FileRow,
    b: &Stored,
    action: &str,
) -> ApiResult<FileRow> {
    let after = put_bytes(records, f, b, f.versions.clone()).await?;
    let text = format!("Version {}, {}", after.version, rules::size_text(b.size));
    let e = Entry::new(action, &b.by).detail(text);
    store::note(&records.db, &f.org, &f.id, e).await?;
    store::tell(records, "updated", &after, &b.by, &["file"], None).await;
    Ok(after)
}

/// Brings an older version back: it becomes the newest one, and what was there stays as an older version.
pub async fn restore_version(
    records: &Records,
    org: &str,
    id: &str,
    n: i64,
    who: &Viewer,
) -> ApiResult<FileRow> {
    let f = live(records, org, id, who).await?;
    let mut rest = f.versions.clone();
    let at = rest
        .iter()
        .position(|v| v.n == n)
        .ok_or_else(|| ApiError::not_found("This version is not kept any more."))?;
    let v = rest.remove(at);
    let b = Stored {
        blob: v.blob,
        mime: v.mime,
        size: v.size,
        sides: v.width.zip(v.height),
        sha256: v.sha256,
        by: who.email.clone(),
    };
    let after = put_bytes(records, &f, &b, rest).await?;
    let e = Entry::new("version-restored", &who.email).detail(format!("Version {n}"));
    store::note(&records.db, org, id, e).await?;
    store::tell(records, "updated", &after, &who.email, &["file"], None).await;
    Ok(after)
}

// Many at once

/// One thing done to many files.
#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase", tag = "action")]
pub enum Bulk {
    /// Into a folder (its id), or null for the library's top.
    Move { folder: Option<String> },
    /// `private`, `team` or `public`.
    Share { visibility: String },
    /// Into the trash.
    Delete { reason: String },
    /// Out of the trash.
    Restore {},
    /// Out of the trash for good.
    Purge { reason: String },
}

async fn act(records: &Records, org: &str, id: &str, what: &Bulk, who: &Viewer) -> ApiResult<()> {
    let mut c = Change::default();
    match what {
        Bulk::Move { folder } => c.folder = Some(folder.clone()),
        Bulk::Share { visibility } => c.visibility = Some(visibility.clone()),
        Bulk::Delete { reason } => return delete(records, org, id, reason, who).await.map(|_| ()),
        Bulk::Restore {} => return restore(records, org, id, who).await.map(|_| ()),
        Bulk::Purge { reason } => return purge(records, org, id, reason, who).await,
    }
    change(records, org, id, &c, who).await.map(|_| ())
}

/// Does it file by file: how many worked, and why the others did not.
pub async fn bulk(
    records: &Records,
    org: &str,
    ids: &[String],
    what: &Bulk,
    who: &Viewer,
) -> ApiResult<Value> {
    if ids.is_empty() || ids.len() > BULK_MAX {
        return Err(ApiError::bad_request(format!(
            "Choose 1 to {BULK_MAX} files."
        )));
    }
    if let Bulk::Delete { reason } | Bulk::Purge { reason } = what {
        reason_of(reason)?;
    }
    let mut done = 0;
    let mut failed: Vec<Value> = Vec::new();
    for id in ids.iter().collect::<BTreeSet<_>>() {
        match act(records, org, id, what, who).await {
            Ok(()) => done += 1,
            Err(e) if e.status.is_server_error() => return Err(e),
            Err(e) => failed.push(json!({ "id": id, "error": words_of(&e) })),
        }
    }
    Ok(json!({ "done": done, "failed": failed }))
}

/// What an error says to a person: the first field's words when it is about fields.
fn words_of(e: &ApiError) -> String {
    match &e.extra {
        Some(("fields", Value::Object(m))) => m.values().find_map(Value::as_str),
        _ => None,
    }
    .unwrap_or(&e.message)
    .to_owned()
}

/// How many live files sit in each folder the viewer sees (`top` for none).
pub async fn folder_counts(
    records: &Records,
    org: &str,
    who: &Viewer,
) -> ApiResult<BTreeMap<String, i64>> {
    let rows: Vec<Document> = store::files(&records.db)
        .aggregate([
            doc! { "$match": { "org": org, "portal": LIBRARY, "deletedAt": Bson::Null, "$and": [who.filter()] } },
            doc! { "$group": { "_id": "$folder", "n": { "$sum": 1_i64 } } },
        ])
        .with_type::<Document>()
        .await?
        .try_collect()
        .await?;
    Ok(rows
        .iter()
        .map(|d| {
            let id = d.get_str("_id").unwrap_or("top").to_owned();
            (id, d.get_i64("n").unwrap_or(0))
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn searched_text_matches_only_itself() {
        assert_eq!(literal("a.b (1)"), "a\\.b \\(1\\)");
        assert_eq!(literal("é"), "é");
    }
}
