//! Notices: what happened with a person's leave, salary, bank account, targets and claims, for the Notices page.
//! Those kinds are queued for an email too (`channel`, `status` and `body` of the record, for Communications); requests,
//! growth, records, checklists and news stay in the portal. Texts never carry an amount or an account: an email is not
//! a private place.

use crate::rules::{self, same_email, text};
use crate::store::{self, Me};
use mongodb::IndexModel;
use mongodb::bson::{DateTime, Document, doc};
use mongodb::options::IndexOptions;
use portal_engine::config::portal_url;
use portal_engine::error::ApiResult;
use portal_engine::records::{Actor, RecordView, Records};
use portal_engine::tenancy;
use serde_json::{Map, Value, json};
use std::time::Duration;

/// Who writes what nobody in the portal wrote.
pub const SYSTEM: &str = "employee@events";
/// The kinds that Communications sends by email.
const BY_EMAIL: [&str; 5] = ["leave", "salary", "bank", "target", "expense"];
/// One key per notice and person, so that an event that arrives twice tells them once.
const KEYS: &str = "_notice_keys";
/// Keys are kept longer than any event may be sent again.
const KEEP_KEYS: Duration = Duration::from_secs(120 * 24 * 3600);

pub async fn ensure_indexes(records: &Records) -> Result<(), mongodb::error::Error> {
    let ttl = IndexOptions::builder().expire_after(KEEP_KEYS).build();
    records
        .db
        .collection::<Document>(KEYS)
        .create_index(
            IndexModel::builder()
                .keys(doc! { "createdAt": 1 })
                .options(ttl)
                .build(),
        )
        .await
        .map(|_| ())
}

/// Where a section of a portal opens for this organization.
pub fn link(portal: &str, org: &str, section: &str) -> String {
    format!("{}/o/{org}/{section}", portal_url(portal))
}

#[derive(Debug, Clone)]
pub struct Notice {
    /// leave, salary, bank, target, expense, request, growth, record, checklist or news.
    pub kind: &'static str,
    pub subject: String,
    pub text: String,
    pub link: String,
}

/// Tells each of `to` once per `key`.
pub async fn tell(
    records: &Records,
    org: &str,
    key: &str,
    to: &[String],
    n: &Notice,
    hops: u32,
) -> ApiResult<()> {
    let keys = records.db.collection::<Document>(KEYS);
    let actor = Actor {
        email: SYSTEM.into(),
        hops,
    };
    for person in to {
        let person = person.trim().to_lowercase();
        let id = format!("{org}|{key}|{person}");
        match keys
            .insert_one(doc! { "_id": &id, "createdAt": DateTime::now() })
            .await
        {
            Err(e) if store::duplicate(&e) => continue,
            other => other?,
        };
        let (channel, status) = if BY_EMAIL.contains(&n.kind) {
            ("email", "queued")
        } else {
            ("none", "none")
        };
        let values = store::set([
            ("channel", json!(channel)),
            ("status", json!(status)),
            ("subject", json!(n.subject)),
            ("to", json!(person)),
            ("kind", json!(n.kind)),
            ("text", json!(n.text)),
            ("link", json!(n.link)),
            ("body", json!(format!("{}\n\n{}", n.text, n.link))),
        ]);
        if let Err(e) = records.create(org, "notices", &values, None, &actor).await {
            // The next try of the same event may tell them.
            keys.delete_one(doc! { "_id": &id }).await?;
            return Err(e);
        }
    }
    Ok(())
}

/// [`tell`] after something was saved: the saving stands when the notice fails.
pub async fn tell_after(me: &Me<'_>, key: &str, to: &[String], n: &Notice) {
    if let Err(e) = tell(me.records, me.org, key, to, n, 0).await {
        tracing::warn!(
            org = me.org,
            kind = n.kind,
            "notice not saved: {}",
            e.message
        );
    }
}

/// The organization's owners and admins, who run HR, without `except`.
pub async fn admins(records: &Records, org: &str, except: &str) -> ApiResult<Vec<String>> {
    Ok(tenancy::members(&records.db, org)
        .await?
        .into_iter()
        .filter(|m| m.role != "member" && !same_email(&m.email, except))
        .map(|m| m.email)
        .collect())
}

/// The note of whoever decided, as a sentence of its own.
pub fn said(values: &Map<String, Value>, key: &str) -> String {
    text(values, key).map_or(String::new(), |n| format!(" Note: {n}"))
}

/// The manager of a person, while that manager works here.
pub fn manager_of<'a>(profiles: &'a [RecordView], person: &RecordView) -> Option<&'a RecordView> {
    let email = text(&person.values, "managerEmail")?;
    profiles.iter().find(|p| {
        !store::exited(p) && text(&p.values, "email").is_some_and(|e| same_email(&e, &email))
    })
}

/// How a record names its person: the name, else the email.
pub fn name_of(values: &Map<String, Value>, name: &str, email: &str) -> String {
    text(values, name)
        .or_else(|| text(values, email))
        .unwrap_or_default()
}

/// "2026-12-14" or "2026-12-14 to 2026-12-16".
pub fn days_text(values: &Map<String, Value>) -> String {
    let (from, to) = (
        text(values, "startDate").unwrap_or_default(),
        text(values, "endDate").unwrap_or_default(),
    );
    if from == to {
        rules::day_name(&from)
    } else {
        format!("{} to {}", rules::day_name(&from), rules::day_name(&to))
    }
}

/// The person's notices, newest first, and how many they have not read.
pub async fn list(me: &Me<'_>) -> ApiResult<(Vec<RecordView>, usize)> {
    let all = me.mine("notices").await?;
    let unread = all.iter().filter(|n| is_unread(n)).count();
    Ok((all, unread))
}

pub fn is_unread(n: &RecordView) -> bool {
    text(&n.values, "readAt").is_none()
}

/// Marks one notice as read, or every one. Answers how many are still unread.
pub async fn mark_read(me: &Me<'_>, id: Option<&str>) -> ApiResult<usize> {
    let unread: Vec<RecordView> = match id {
        Some(id) => vec![me.own_record("notices", id, "Notice not found").await?],
        None => me.mine("notices").await?,
    }
    .into_iter()
    .filter(is_unread)
    .collect();
    for n in &unread {
        let set = store::set([("readAt", json!(rules::now_rfc3339()))]);
        me.save("notices", n, set).await?;
    }
    Ok(list(me).await?.1)
}
