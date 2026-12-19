//! What a record cannot hold: the design of each page and component (a draft the designer saves into, the
//! published copy the live site reads, and a snapshot at every publish), and each site's design system and code
//! with a revision at every save. All of it lives in this portal's own database, keyed by organization.

use crate::rules::{Design, Part, SiteCode};
use futures::TryStreamExt;
use mongodb::Database;
use mongodb::IndexModel;
use mongodb::bson::{Bson, doc};
use mongodb::options::IndexOptions;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

pub const DOCUMENTS: &str = "_documents";
pub const VERSIONS: &str = "_versions";
pub const SITES: &str = "_site_state";
pub const REVISIONS: &str = "_site_revisions";
pub const PREVIEWS: &str = "_previews";
pub const SETTINGS: &str = "_site_settings";
/// Published versions kept per page or component, for rollback.
pub const VERSIONS_KEPT: u64 = 30;
/// Site revisions listed (all are kept).
pub const REVISIONS_LISTED: i64 = 50;

pub type StoreResult<T> = Result<T, mongodb::error::Error>;

/// What the designer saves: its own block list (JSON, so it round-trips exactly) and what it rendered.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Draft {
    pub blocks: String,
    pub html: String,
    pub css: String,
    pub js: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Published {
    pub html: String,
    pub css: String,
    pub js: String,
    pub version: i64,
    pub published_at: Option<String>,
    pub published_by: String,
}

impl Published {
    pub fn part(&self) -> Part {
        Part {
            html: self.html.clone(),
            css: self.css.clone(),
            js: self.js.clone(),
        }
    }
}

/// The design of one page (`kind` "page") or component ("fragment").
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DesignDoc {
    #[serde(rename = "_id")]
    pub id: String,
    pub org: String,
    pub kind: String,
    pub owner: String,
    pub draft: Draft,
    pub published: Published,
    /// Changes at every save: a save based on an older one is refused.
    pub updated_at: String,
    pub updated_by: String,
    /// A page's own code for `<head>` (owners and admins), live as soon as it is saved.
    pub head_html: String,
}

/// A link that shows a draft or an earlier version to someone without an account, until it expires.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Preview {
    /// The token's hash: the link itself is shown once, when it is made.
    #[serde(rename = "_id")]
    pub id: String,
    pub org: String,
    pub kind: String,
    pub owner: String,
    /// The version it shows; none shows the draft as it is when the link is opened.
    pub version: Option<i64>,
    pub created_by: String,
    pub created_at: String,
    /// Milliseconds since the epoch.
    pub expires_at: i64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Version {
    pub org: String,
    pub kind: String,
    pub owner: String,
    pub version: i64,
    pub draft: Draft,
    pub published_at: String,
    pub published_by: String,
}

/// A site's design system and code.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SiteState {
    #[serde(rename = "_id")]
    pub id: String,
    pub org: String,
    pub site: String,
    pub design: Design,
    pub code: SiteCode,
    pub updated_at: String,
}

/// One saved state of a site's design or code.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Revision {
    pub org: String,
    pub site: String,
    pub revision: i64,
    /// `design` or `code`.
    pub section: String,
    /// The section exactly as saved, as JSON: a restore replays it through the same checked save.
    pub data: String,
    pub restored_from: Option<i64>,
    pub saved_by: String,
    pub saved_at: String,
}

/// A site's settings as they were before a change.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SiteSettings {
    #[serde(rename = "_id")]
    pub id: String,
    pub org: String,
    pub site: String,
    pub version: i64,
    /// The record's values, as JSON.
    pub values: String,
    pub saved_by: String,
    pub saved_at: String,
}

fn doc_id(org: &str, kind: &str, owner: &str) -> String {
    format!("{org}:{kind}:{owner}")
}

pub async fn ensure_indexes(db: &Database) -> StoreResult<()> {
    let unique = || IndexOptions::builder().unique(true).build();
    db.collection::<Version>(VERSIONS)
        .create_index(
            IndexModel::builder()
                .keys(doc! { "org": 1, "kind": 1, "owner": 1, "version": -1 })
                .options(unique())
                .build(),
        )
        .await?;
    db.collection::<Revision>(REVISIONS)
        .create_index(
            IndexModel::builder()
                .keys(doc! { "org": 1, "site": 1, "revision": -1 })
                .options(unique())
                .build(),
        )
        .await?;
    db.collection::<DesignDoc>(DOCUMENTS)
        .create_index(
            IndexModel::builder()
                .keys(doc! { "org": 1, "kind": 1, "owner": 1 })
                .build(),
        )
        .await?;
    db.collection::<Preview>(PREVIEWS)
        .create_index(
            IndexModel::builder()
                .keys(doc! { "org": 1, "kind": 1, "owner": 1 })
                .build(),
        )
        .await?;
    db.collection::<SiteSettings>(SETTINGS)
        .create_index(
            IndexModel::builder()
                .keys(doc! { "org": 1, "site": 1, "version": -1 })
                .build(),
        )
        .await?;
    for module in SCHEDULED {
        db.collection::<mongodb::bson::Document>(module)
            .create_index(
                IndexModel::builder()
                    .keys(doc! { "values.status": 1, "values.publishAt": 1 })
                    .build(),
            )
            .await?;
    }
    Ok(())
}

/// The modules whose records can go live by themselves at a set time.
pub const SCHEDULED: [&str; 3] = ["posts", "entries", "press-releases"];

/// The designs of `owners` that were ever saved.
pub async fn designs(
    db: &Database,
    org: &str,
    kind: &str,
    owners: &[String],
) -> StoreResult<Vec<DesignDoc>> {
    db.collection::<DesignDoc>(DOCUMENTS)
        .find(doc! { "org": org, "kind": kind, "owner": { "$in": owners } })
        .await?
        .try_collect()
        .await
}

/// Has the page or component a published design?
pub async fn is_live(db: &Database, org: &str, kind: &str, owner: &str) -> StoreResult<bool> {
    Ok(load(db, org, kind, owner)
        .await?
        .is_some_and(|d| d.published.published_at.is_some()))
}

/// Saves a page's own head code. It is no part of the design, so an open design screen stays up to date.
pub async fn save_head(
    db: &Database,
    org: &str,
    kind: &str,
    owner: &str,
    head_html: &str,
) -> StoreResult<()> {
    // Only this field: someone may be saving the design at the same moment.
    db.collection::<DesignDoc>(DOCUMENTS)
        .update_one(
            doc! { "_id": doc_id(org, kind, owner) },
            doc! {
                "$set": { "headHtml": head_html },
                "$setOnInsert": { "org": org, "kind": kind, "owner": owner },
            },
        )
        .upsert(true)
        .await?;
    Ok(())
}

// ---- Preview links ----

pub async fn add_preview(db: &Database, p: &Preview) -> StoreResult<()> {
    db.collection::<Preview>(PREVIEWS).insert_one(p).await?;
    Ok(())
}

/// The links of one design that still work, newest first; those that expired are removed.
pub async fn previews(
    db: &Database,
    org: &str,
    kind: &str,
    owner: &str,
    now: i64,
) -> StoreResult<Vec<Preview>> {
    let coll = db.collection::<Preview>(PREVIEWS);
    coll.delete_many(doc! { "org": org, "expiresAt": { "$lte": now } })
        .await?;
    coll.find(doc! { "org": org, "kind": kind, "owner": owner })
        .sort(doc! { "createdAt": -1 })
        .await?
        .try_collect()
        .await
}

pub async fn preview(db: &Database, org: &str, id: &str, now: i64) -> StoreResult<Option<Preview>> {
    db.collection::<Preview>(PREVIEWS)
        .find_one(doc! { "_id": id, "org": org, "expiresAt": { "$gt": now } })
        .await
}

pub async fn remove_preview(db: &Database, org: &str, id: &str) -> StoreResult<bool> {
    Ok(db
        .collection::<Preview>(PREVIEWS)
        .delete_one(doc! { "_id": id, "org": org })
        .await?
        .deleted_count
        > 0)
}

pub async fn load(
    db: &Database,
    org: &str,
    kind: &str,
    owner: &str,
) -> StoreResult<Option<DesignDoc>> {
    db.collection::<DesignDoc>(DOCUMENTS)
        .find_one(doc! { "_id": doc_id(org, kind, owner) })
        .await
}

/// A document, or an empty one (never saved yet).
pub async fn load_or_new(
    db: &Database,
    org: &str,
    kind: &str,
    owner: &str,
) -> StoreResult<DesignDoc> {
    Ok(load(db, org, kind, owner)
        .await?
        .unwrap_or_else(|| DesignDoc {
            id: doc_id(org, kind, owner),
            org: org.into(),
            kind: kind.into(),
            owner: owner.into(),
            ..DesignDoc::default()
        }))
}

async fn put(db: &Database, d: &DesignDoc) -> StoreResult<()> {
    db.collection::<DesignDoc>(DOCUMENTS)
        .replace_one(doc! { "_id": &d.id }, d)
        .upsert(true)
        .await?;
    Ok(())
}

pub enum Saved {
    Done(DesignDoc),
    /// Someone saved since `base`: the current document.
    Stale(DesignDoc),
}

/// Saves the draft. `base` is the `updatedAt` the designer loaded: a save after someone else's is refused instead of
/// throwing their work away. `now` must differ from the last save's (the caller's clock, to the millisecond).
#[allow(clippy::too_many_arguments)]
pub async fn save_draft(
    db: &Database,
    org: &str,
    kind: &str,
    owner: &str,
    draft: Draft,
    base: Option<&str>,
    by: &str,
    now: String,
) -> StoreResult<Saved> {
    let mut d = load_or_new(db, org, kind, owner).await?;
    if !d.updated_at.is_empty() && base != Some(d.updated_at.as_str()) {
        return Ok(Saved::Stale(d));
    }
    d.draft = draft;
    d.updated_at = now;
    d.updated_by = by.into();
    put(db, &d).await?;
    Ok(Saved::Done(d))
}

/// Publishes the draft: it becomes the live copy, numbered one past the last, with a snapshot for rollback.
/// Snapshots beyond the newest [`VERSIONS_KEPT`] are dropped.
pub async fn publish(
    db: &Database,
    org: &str,
    kind: &str,
    owner: &str,
    by: &str,
    now: String,
) -> StoreResult<DesignDoc> {
    let mut d = load_or_new(db, org, kind, owner).await?;
    let version = d.published.version + 1;
    d.published = Published {
        html: d.draft.html.clone(),
        css: d.draft.css.clone(),
        js: d.draft.js.clone(),
        version,
        published_at: Some(now.clone()),
        published_by: by.into(),
    };
    d.updated_at.clone_from(&now);
    d.updated_by = by.into();
    put(db, &d).await?;
    let versions = db.collection::<Version>(VERSIONS);
    versions
        .insert_one(Version {
            org: org.into(),
            kind: kind.into(),
            owner: owner.into(),
            version,
            draft: d.draft.clone(),
            published_at: now,
            published_by: by.into(),
        })
        .await?;
    let old: Vec<Version> = versions
        .find(doc! { "org": org, "kind": kind, "owner": owner })
        .sort(doc! { "version": -1 })
        .skip(VERSIONS_KEPT)
        .await?
        .try_collect()
        .await?;
    if let Some(oldest_kept) = old.first().map(|v| v.version) {
        versions
            .delete_many(doc! { "org": org, "kind": kind, "owner": owner, "version": { "$lte": oldest_kept } })
            .await?;
    }
    Ok(d)
}

/// Takes the live copy down (a page set back to draft): the design stays, the site stops serving it.
pub async fn unpublish(
    db: &Database,
    org: &str,
    kind: &str,
    owner: &str,
    by: &str,
    now: String,
) -> StoreResult<Option<DesignDoc>> {
    let Some(mut d) = load(db, org, kind, owner).await? else {
        return Ok(None);
    };
    d.published.published_at = None;
    d.published.html.clear();
    d.published.css.clear();
    d.published.js.clear();
    d.updated_at = now;
    d.updated_by = by.into();
    put(db, &d).await?;
    Ok(Some(d))
}

pub async fn versions(
    db: &Database,
    org: &str,
    kind: &str,
    owner: &str,
) -> StoreResult<Vec<Version>> {
    db.collection::<Version>(VERSIONS)
        .find(doc! { "org": org, "kind": kind, "owner": owner })
        .sort(doc! { "version": -1 })
        .limit(i64::try_from(VERSIONS_KEPT).unwrap_or(30))
        .await?
        .try_collect()
        .await
}

pub async fn version(
    db: &Database,
    org: &str,
    kind: &str,
    owner: &str,
    n: i64,
) -> StoreResult<Option<Version>> {
    db.collection::<Version>(VERSIONS)
        .find_one(doc! { "org": org, "kind": kind, "owner": owner, "version": n })
        .await
}

/// Copies one document's draft to another (a duplicated page starts as the original's draft).
pub async fn copy_draft(
    db: &Database,
    org: &str,
    kind: &str,
    from: &str,
    to: &str,
    by: &str,
    now: String,
) -> StoreResult<()> {
    let Some(source) = load(db, org, kind, from).await? else {
        return Ok(());
    };
    let mut d = load_or_new(db, org, kind, to).await?;
    d.draft = source.draft;
    d.head_html = source.head_html;
    d.updated_at = now;
    d.updated_by = by.into();
    put(db, &d).await
}

/// The live copies of `owners` that have been published, by owner.
pub async fn published_parts(
    db: &Database,
    org: &str,
    kind: &str,
    owners: &[String],
) -> StoreResult<HashMap<String, Part>> {
    let docs: Vec<DesignDoc> = db
        .collection::<DesignDoc>(DOCUMENTS)
        .find(doc! { "org": org, "kind": kind, "owner": { "$in": owners }, "published.publishedAt": { "$ne": Bson::Null } })
        .await?
        .try_collect()
        .await?;
    Ok(docs
        .into_iter()
        .map(|d| (d.owner.clone(), d.published.part()))
        .collect())
}

// ---- Sites ----

pub async fn site_state(db: &Database, org: &str, site: &str) -> StoreResult<SiteState> {
    let id = format!("{org}:{site}");
    Ok(db
        .collection::<SiteState>(SITES)
        .find_one(doc! { "_id": &id })
        .await?
        .unwrap_or(SiteState {
            id,
            org: org.into(),
            site: site.into(),
            ..SiteState::default()
        }))
}

/// Saves one section of a site (`design` or `code`) and records it as the next revision. Returns the revision.
#[allow(clippy::too_many_arguments)]
pub async fn save_site(
    db: &Database,
    org: &str,
    site: &str,
    section: &str,
    state: &SiteState,
    restored_from: Option<i64>,
    by: &str,
    now: String,
) -> StoreResult<i64> {
    let data = match section {
        "design" => serde_json::to_string(&state.design),
        _ => serde_json::to_string(&state.code),
    }
    .unwrap_or_default();
    let mut s = state.clone();
    s.updated_at.clone_from(&now);
    db.collection::<SiteState>(SITES)
        .replace_one(doc! { "_id": &s.id }, &s)
        .upsert(true)
        .await?;
    let revisions = db.collection::<Revision>(REVISIONS);
    // Numbers are per site; two saves at once make the unique index refuse one, which then takes the next number.
    for _ in 0..5 {
        let last = revisions
            .find_one(doc! { "org": org, "site": site })
            .sort(doc! { "revision": -1 })
            .await?
            .map_or(0, |r| r.revision);
        let row = Revision {
            org: org.into(),
            site: site.into(),
            revision: last + 1,
            section: section.into(),
            data: data.clone(),
            restored_from,
            saved_by: by.into(),
            saved_at: now.clone(),
        };
        match revisions.insert_one(&row).await {
            Ok(_) => return Ok(row.revision),
            Err(e) if is_duplicate(&e) => {}
            Err(e) => return Err(e),
        }
    }
    Ok(0)
}

fn is_duplicate(e: &mongodb::error::Error) -> bool {
    use mongodb::error::{ErrorKind, WriteFailure};
    matches!(&*e.kind, ErrorKind::Write(WriteFailure::WriteError(w)) if w.code == 11000)
}

pub async fn revisions(db: &Database, org: &str, site: &str) -> StoreResult<Vec<Revision>> {
    db.collection::<Revision>(REVISIONS)
        .find(doc! { "org": org, "site": site })
        .sort(doc! { "revision": -1 })
        .limit(REVISIONS_LISTED)
        .await?
        .try_collect()
        .await
}

/// Keeps what a site's settings were at `version`; keeping them twice changes nothing.
pub async fn keep_site_settings(db: &Database, s: &SiteSettings) -> StoreResult<()> {
    let coll = db.collection::<SiteSettings>(SETTINGS);
    coll.replace_one(doc! { "_id": &s.id }, s)
        .upsert(true)
        .await?;
    let oldest = s.version - REVISIONS_LISTED;
    coll.delete_many(doc! { "org": &s.org, "site": &s.site, "version": { "$lte": oldest } })
        .await?;
    Ok(())
}

pub async fn site_settings(db: &Database, org: &str, site: &str) -> StoreResult<Vec<SiteSettings>> {
    db.collection::<SiteSettings>(SETTINGS)
        .find(doc! { "org": org, "site": site })
        .sort(doc! { "version": -1 })
        .limit(REVISIONS_LISTED)
        .await?
        .try_collect()
        .await
}

pub async fn revision(
    db: &Database,
    org: &str,
    site: &str,
    n: i64,
) -> StoreResult<Option<Revision>> {
    db.collection::<Revision>(REVISIONS)
        .find_one(doc! { "org": org, "site": site, "revision": n })
        .await
}
