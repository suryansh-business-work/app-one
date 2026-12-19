//! Messages between a person and those who manage their time, and notices to many people at once (DEVICE_API.md,
//! "Messages and notices"). They stay in this portal.

use crate::people::{self, Grant, Viewer};
use crate::store::{
    BROADCASTS, DAY, MESSAGES, MINUTE, THREADS, all, coll, insert_once, int, key, now, text, texts,
};
use crate::{mail, sync};
use mongodb::bson::{Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::live::Audience;
use portal_engine::records::Records;
use portal_engine::seal::token;
use portal_engine::values::FieldErrors;
use serde::Deserialize;
use serde_json::{Value, json};

const MOST: i64 = 200;
/// How long a notice waits in the app for somebody who is away.
const NOTICE_DAYS: i64 = 30;

/// Which end of the conversation somebody is at.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Side {
    Person,
    Manager,
}

impl Side {
    fn name(self) -> &'static str {
        if self == Self::Person {
            "person"
        } else {
            "manager"
        }
    }

    fn read_key(self) -> &'static str {
        if self == Self::Person {
            "personRead"
        } else {
            "managerRead"
        }
    }
}

fn view(d: &Document, reader: Side) -> Value {
    let from = if text(d, "side") == reader.name() {
        "me"
    } else if reader == Side::Person {
        "manager"
    } else {
        "person"
    };
    json!({
        "id": text(d, "id"), "at": int(d, "at"), "from": from, "name": text(d, "name"), "text": text(d, "text"),
    })
}

/// Something in the conversation changed: open pages of both ends load it again.
async fn tell(records: &Records, org: &str, g: &Grant) {
    let people = [g.email.as_str(), g.manager.as_str()]
        .into_iter()
        .filter(|e| !e.is_empty());
    records
        .live()
        .publish(
            org,
            "message",
            json!({ "email": g.email }),
            Audience::people(people),
        )
        .await;
}

pub struct Writer<'a> {
    pub side: Side,
    pub email: &'a str,
    pub name: &'a str,
}

/// One message, stored once by its id.
pub async fn write(
    records: &Records,
    org: &str,
    g: &Grant,
    by: &Writer<'_>,
    id: &str,
    words: &str,
) -> ApiResult<Value> {
    let words = words.trim();
    let mut wrong = FieldErrors::new();
    if words.is_empty() || words.chars().count() > 2000 {
        wrong.insert("text".into(), "Write 1 to 2000 characters.".into());
    }
    if !id.is_empty() && !sync::is_uuid(id) {
        wrong.insert("id".into(), "Use a lowercase UUID.".into());
    }
    if !wrong.is_empty() {
        return Err(ApiError::invalid(wrong));
    }
    let id = if id.is_empty() {
        token(16)
    } else {
        id.to_owned()
    };
    let name = key(org, &g.email, &id);
    let at = now();
    let row = doc! {
        "_id": &name, "org": org, "email": &g.email, "id": id, "at": at, "side": by.side.name(), "by": by.email, "name": by.name,
        "text": words,
    };
    if insert_once(&records.db, MESSAGES, row).await? {
        read(records, org, g, by.side, at).await?;
    }
    let stored = coll(&records.db, MESSAGES)
        .find_one(doc! { "_id": name })
        .await?
        .unwrap_or_default();
    Ok(view(&stored, by.side))
}

/// A manager writes to somebody. Who is not at the app gets an email, once until they read it.
pub async fn to_person(
    records: &Records,
    origin: &str,
    v: &Viewer,
    g: &Grant,
    words: &str,
) -> ApiResult<Value> {
    if !v.manages(&g.email) || v.email == g.email {
        return Err(ApiError::forbidden(
            "You can write to the people whose time you manage.",
        ));
    }
    let waiting = unread(records, &v.org, &g.email, Side::Person).await?;
    let by = Writer {
        side: Side::Manager,
        email: &v.email,
        name: &v.name,
    };
    let sent = write(records, &v.org, g, &by, "", words).await?;
    let seen = people::seen_at(&people::last_seen(records, &v.org).await?, &g.email);
    if waiting == 0 && seen.is_none_or(|at| at < now() - 3 * MINUTE) {
        let letter = mail::Letter {
            kind: "message",
            to: g.email.clone(),
            name: g.called(),
            subject: format!("{} wrote to you in the Time Tracker", v.name),
            lines: vec!["Read and answer the message on your page or in the app.".into()],
            button: Some(("Read it", format!("{origin}/o/{}/messages", v.org))),
            ..mail::Letter::default()
        };
        mail::send(records, &v.org, letter, &v.email).await?;
    }
    Ok(sent)
}

/// The newest messages, oldest first; only those after a moment when it is given.
pub async fn list(
    records: &Records,
    org: &str,
    email: &str,
    reader: Side,
    after: Option<i64>,
) -> ApiResult<Vec<Value>> {
    let mut filter = doc! { "org": org, "email": email };
    if let Some(after) = after {
        filter.insert("at", doc! { "$gt": after });
    }
    let mut rows = all(
        &records.db,
        MESSAGES,
        filter,
        doc! { "at": -1, "_id": -1 },
        MOST,
    )
    .await?;
    rows.reverse();
    Ok(rows.iter().map(|d| view(d, reader)).collect())
}

pub async fn unread(records: &Records, org: &str, email: &str, reader: Side) -> ApiResult<u64> {
    let thread = coll(&records.db, THREADS)
        .find_one(doc! { "_id": key(org, email, "") })
        .await?
        .unwrap_or_default();
    let filter = doc! {
        "org": org, "email": email, "side": { "$ne": reader.name() }, "at": { "$gt": int(&thread, reader.read_key()) },
    };
    Ok(coll(&records.db, MESSAGES).count_documents(filter).await?)
}

/// This end read everything up to a moment.
pub async fn read(
    records: &Records,
    org: &str,
    g: &Grant,
    reader: Side,
    up_to: i64,
) -> ApiResult<u64> {
    let set = doc! { "$set": { "org": org, "email": &g.email }, "$max": { reader.read_key(): up_to.min(now()) } };
    coll(&records.db, THREADS)
        .update_one(doc! { "_id": key(org, &g.email, "") }, set)
        .upsert(true)
        .await?;
    tell(records, org, g).await;
    unread(records, org, &g.email, reader).await
}

/// The conversations of everybody a viewer manages: those with news first, then by their last message.
pub async fn threads(records: &Records, v: &Viewer) -> ApiResult<Vec<Value>> {
    let mut out = Vec::new();
    for g in people::list(records, &v.org, v.team())
        .await?
        .iter()
        .filter(|g| g.email != v.email)
    {
        let of = doc! { "org": &v.org, "email": &g.email };
        let last = coll(&records.db, MESSAGES)
            .find_one(of)
            .sort(doc! { "at": -1, "_id": -1 })
            .await?;
        if last.is_none() && !g.active {
            continue;
        }
        out.push(json!({
            "email": g.email, "name": g.called(), "last": last.as_ref().map(|d| view(d, Side::Manager)),
            "unread": unread(records, &v.org, &g.email, Side::Manager).await?,
        }));
    }
    let rank = |t: &Value| {
        (
            t["unread"].as_u64() == Some(0),
            -t["last"]["at"].as_i64().unwrap_or(0),
        )
    };
    out.sort_by_key(rank);
    Ok(out)
}

// ── Notices ──────────────────────────────────────────────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct NoticeInput {
    pub title: String,
    pub text: String,
    /// Addresses; empty for everybody the sender manages.
    pub to: Vec<String>,
}

/// Tells many people something, in their app and on their page.
pub async fn announce(records: &Records, v: &Viewer, input: &NoticeInput) -> ApiResult<Value> {
    v.must_lead()?;
    let mut wrong = FieldErrors::new();
    let (title, words) = (input.title.trim(), input.text.trim());
    if !(1..=120).contains(&title.chars().count()) {
        wrong.insert("title".into(), "Use 1 to 120 characters.".into());
    }
    if !(1..=2000).contains(&words.chars().count()) {
        wrong.insert("text".into(), "Use 1 to 2000 characters.".into());
    }
    let team: Vec<String> = people::list(records, &v.org, v.team())
        .await?
        .into_iter()
        .filter(|g| g.active)
        .map(|g| g.email)
        .collect();
    let mut to: Vec<String> = input.to.iter().map(|e| e.trim().to_lowercase()).collect();
    if to.iter().any(|e| !team.contains(e)) {
        wrong.insert("to".into(), "Choose people whose time you manage.".into());
    }
    if !wrong.is_empty() {
        return Err(ApiError::invalid(wrong));
    }
    if to.is_empty() {
        to = team;
    }
    let none: Vec<String> = Vec::new();
    let row = doc! {
        "_id": token(12), "org": &v.org, "title": title, "text": words, "by": &v.email, "from": &v.name, "at": now(),
        "to": &to, "seen": none,
    };
    coll(&records.db, BROADCASTS).insert_one(&row).await?;
    for email in &to {
        let who = Audience::people([email.as_str()]);
        records
            .live()
            .publish(&v.org, "notice", json!({ "email": email }), who)
            .await;
    }
    Ok(sent(&row))
}

fn sent(d: &Document) -> Value {
    json!({
        "id": text(d, "_id"), "title": text(d, "title"), "text": text(d, "text"), "from": text(d, "from"), "by": text(d, "by"),
        "at": int(d, "at"), "to": texts(d, "to"), "seen": texts(d, "seen"),
    })
}

/// The notices a viewer sent; owners and admins see all.
pub async fn notices(records: &Records, v: &Viewer) -> ApiResult<Vec<Value>> {
    v.must_lead()?;
    let mut filter = doc! { "org": &v.org };
    if !v.all {
        filter.insert("by", &v.email);
    }
    let rows = all(
        &records.db,
        BROADCASTS,
        filter,
        doc! { "at": -1, "_id": 1 },
        MOST,
    )
    .await?;
    Ok(rows.iter().map(sent).collect())
}

/// What somebody has not seen yet.
pub async fn unseen(records: &Records, org: &str, email: &str) -> ApiResult<Vec<Value>> {
    let filter = doc! { "org": org, "to": email, "seen": { "$ne": email }, "at": { "$gt": now() - NOTICE_DAYS * DAY } };
    let rows = all(
        &records.db,
        BROADCASTS,
        filter,
        doc! { "at": 1, "_id": 1 },
        20,
    )
    .await?;
    Ok(rows.iter().map(told).collect())
}

fn told(d: &Document) -> Value {
    json!({ "id": text(d, "_id"), "title": text(d, "title"), "text": text(d, "text"), "from": text(d, "from"), "at": int(d, "at") })
}

/// Every notice to somebody, the newest first, 50 at a time: those older than `before`.
pub async fn past(
    records: &Records,
    org: &str,
    email: &str,
    before: Option<i64>,
) -> ApiResult<Vec<Value>> {
    let older = before.unwrap_or_else(|| now() + DAY);
    let filter = doc! { "org": org, "to": email, "at": { "$lt": older } };
    let newest = doc! { "at": -1, "_id": 1 };
    let rows = all(&records.db, BROADCASTS, filter, newest, 50).await?;
    let row = |d: &Document| {
        let mut out = told(d);
        out["seen"] = json!(texts(d, "seen").iter().any(|e| e == email));
        out
    };
    Ok(rows.iter().map(row).collect())
}

pub async fn seen(records: &Records, org: &str, email: &str, id: &str) -> ApiResult<()> {
    let mine = doc! { "_id": id, "org": org, "to": email };
    coll(&records.db, BROADCASTS)
        .update_one(mine, doc! { "$addToSet": { "seen": email } })
        .await?;
    Ok(())
}

/// Takes a notice back: nobody who has not seen it will.
pub async fn take_back(records: &Records, v: &Viewer, id: &str) -> ApiResult<()> {
    v.must_lead()?;
    let mut filter = doc! { "_id": id, "org": &v.org };
    if !v.all {
        filter.insert("by", &v.email);
    }
    let gone = coll(&records.db, BROADCASTS).delete_one(filter).await?;
    if gone.deleted_count == 0 {
        Err(ApiError::not_found("This notice was taken back already."))
    } else {
        Ok(())
    }
}
