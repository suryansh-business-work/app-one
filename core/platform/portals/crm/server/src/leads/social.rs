//! Social chats and form responses on a lead, read only. The CRM keeps its own copy of two other portals' records
//! from their events (no call into them): Marketing's social inbox (`marketing.inbox.*`, direct messages and their
//! replies) and Website's form submissions (`website.submissions.*`).
//!
//! - A social thread is one participant on one network and account. It matches a lead by HANDLE (the lead's handle or
//!   a social link ends in the participant's handle), PHONE or EMAIL (one of the lead's contacts appears in a message)
//!   or MARKETING_LEAD (the inbox item links to the lead).
//! - Its label comes from the inbox: spam is SPAM, a negative message COMPLAINT, a flagged one SUPPORT, a positive one
//!   from a linked lead HOT_LEAD, a positive one INTERESTED, else GENERAL. Marketing has no AI score, so score is null.
//! - A form response matches a lead when its email is one of the lead's contact emails.

use crate::leads::{model, service};
use crate::store;
use futures::TryStreamExt;
use mongodb::bson::{Bson, DateTime, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::events::Envelope;
use portal_engine::records::Records;
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;

pub const MESSAGES: &str = "crm_social_messages";
pub const RESPONSES: &str = "crm_form_responses";
pub const INBOX_EVENTS: &str = "marketing.inbox.*";
pub const FORM_EVENTS: &str = "website.submissions.*";
pub const NETWORKS: [&str; 6] = [
    "instagram",
    "facebook",
    "threads",
    "youtube",
    "linkedin",
    "x",
];
/// The most messages read when matching.
const SCAN_MAX: i64 = 5000;

pub async fn ensure_indexes(db: &mongodb::Database) -> Result<(), mongodb::error::Error> {
    store::coll(db, MESSAGES)
        .create_index(
            mongodb::IndexModel::builder()
                .keys(doc! { "org": 1, "receivedAt": -1 })
                .build(),
        )
        .await?;
    store::coll(db, RESPONSES)
        .create_index(
            mongodb::IndexModel::builder()
                .keys(doc! { "org": 1, "email": 1 })
                .build(),
        )
        .await?;
    Ok(())
}

fn vs(values: &Map<String, Value>, k: &str) -> String {
    match values.get(k) {
        Some(Value::String(s)) => s.trim().to_owned(),
        Some(Value::Bool(b)) => b.to_string(),
        Some(v) if !v.is_null() => v.to_string(),
        _ => String::new(),
    }
}

fn when(raw: &str) -> Bson {
    DateTime::parse_rfc3339_str(raw).map_or(Bson::DateTime(DateTime::now()), Bson::DateTime)
}

/// Keeps the CRM's copy of an inbox item or a form submission up to date. Other events are ignored.
pub async fn on_event(records: &Records, ev: &Envelope) -> Result<(), String> {
    let (coll, removed) = match ev.kind.as_str() {
        "marketing.inbox.created" | "marketing.inbox.updated" => (MESSAGES, false),
        "marketing.inbox.deleted" => (MESSAGES, true),
        "website.submissions.created" | "website.submissions.updated" => (RESPONSES, false),
        "website.submissions.deleted" => (RESPONSES, true),
        _ => return Ok(()),
    };
    let Some(id) = ev.data.get("id").and_then(Value::as_str) else {
        return Ok(());
    };
    let c = store::coll(&records.db, coll);
    let key = doc! { "_id": format!("{}:{id}", ev.org_id) };
    if removed {
        c.delete_one(key).await.map_err(|e| e.to_string())?;
        return Ok(());
    }
    let empty = Map::new();
    let v = ev
        .data
        .get("values")
        .and_then(Value::as_object)
        .unwrap_or(&empty);
    let at = if ev.occurred_at.is_empty() {
        store::now_iso()
    } else {
        ev.occurred_at.clone()
    };
    let set = if coll == MESSAGES {
        doc! {
            "org": &ev.org_id, "source": id, "message": vs(v, "message"), "kind": vs(v, "kind"),
            "network": vs(v, "network").to_lowercase(), "account": vs(v, "account"), "author": vs(v, "author"),
            "authorHandle": vs(v, "authorHandle"), "postText": vs(v, "postText"), "postUrl": vs(v, "postUrl"),
            "sentiment": vs(v, "sentiment").to_lowercase(), "severity": vs(v, "severity"),
            "flagged": v.get("flagged").and_then(Value::as_bool).unwrap_or(false), "flagReason": vs(v, "flagReason"),
            "status": vs(v, "status").to_lowercase(), "reply": vs(v, "reply"), "repliedBy": vs(v, "repliedBy"),
            "repliedAt": vs(v, "repliedAt"), "lead": vs(v, "lead"),
            "receivedAt": when(&{ let r = vs(v, "receivedAt"); if r.is_empty() { at.clone() } else { r } }),
            "updatedAt": DateTime::now(),
        }
    } else {
        doc! {
            "org": &ev.org_id, "source": id, "name": vs(v, "name"), "email": vs(v, "email").to_lowercase(),
            "phone": vs(v, "phone"), "company": vs(v, "company"), "subject": vs(v, "subject"),
            "formType": vs(v, "formType"), "message": vs(v, "message"), "pageUrl": vs(v, "pageUrl"),
            "status": vs(v, "status"), "attachments": v.get("attachments").map(|a| a.to_string()).unwrap_or_default(),
            "receivedAt": when(&at), "updatedAt": DateTime::now(),
        }
    };
    c.update_one(key, doc! { "$set": set })
        .upsert(true)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// The keys a lead is matched by.
#[derive(Debug, Default, Clone)]
pub struct Keys {
    pub id: String,
    pub handles: Vec<String>,
    pub phones: Vec<String>,
    pub emails: Vec<String>,
}

fn handle_of(raw: &str) -> Option<String> {
    let t = raw.trim().trim_end_matches('/');
    let last = t.rsplit('/').next().unwrap_or(t);
    let h = last
        .split('?')
        .next()
        .unwrap_or(last)
        .trim_start_matches('@')
        .to_lowercase();
    (h.chars().count() >= 2).then_some(h)
}

fn digits(s: &str) -> String {
    s.chars().filter(char::is_ascii_digit).collect()
}

pub fn keys_of(id: &str, values: &Map<String, Value>) -> Keys {
    let p = model::profile_of(values);
    let mut handles: Vec<String> = Vec::new();
    for raw in std::iter::once(p.handle.clone())
        .chain(p.social_links.iter().map(|l| l.url.clone()))
        .chain(p.profile_links.iter().cloned())
    {
        if let Some(h) = handle_of(&raw).filter(|h| !handles.contains(h)) {
            handles.push(h);
        }
    }
    let mut phones = Vec::new();
    let mut emails = Vec::new();
    for c in model::contacts_of(values) {
        for ph in [&c.phone, &c.whatsapp] {
            let d = digits(ph);
            if d.len() >= 8 {
                let tail = d[d.len().saturating_sub(10)..].to_owned();
                if !phones.contains(&tail) {
                    phones.push(tail);
                }
            }
        }
        let e = c.email.trim().to_lowercase();
        if e.contains('@') && !emails.contains(&e) {
            emails.push(e);
        }
    }
    Keys {
        id: id.to_owned(),
        handles,
        phones,
        emails,
    }
}

/// Why a message belongs to the lead, if it does.
pub fn matched_on(k: &Keys, d: &Document) -> Option<&'static str> {
    if !k.id.is_empty() && d.get_str("lead").is_ok_and(|l| l == k.id) {
        return Some("MARKETING_LEAD");
    }
    let handle = d
        .get_str("authorHandle")
        .unwrap_or_default()
        .trim_start_matches('@')
        .to_lowercase();
    if !handle.is_empty() && k.handles.contains(&handle) {
        return Some("HANDLE");
    }
    let text = format!(
        "{} {}",
        d.get_str("message").unwrap_or_default(),
        d.get_str("reply").unwrap_or_default()
    );
    let nums = digits(&text);
    if k.phones.iter().any(|p| nums.contains(p.as_str())) {
        return Some("PHONE");
    }
    let lower = text.to_lowercase();
    if k.emails.iter().any(|e| lower.contains(e.as_str())) {
        return Some("EMAIL");
    }
    None
}

/// The chat label of one inbox item.
pub fn label_of(d: &Document) -> &'static str {
    let sentiment = d.get_str("sentiment").unwrap_or_default();
    if d.get_str("status").unwrap_or_default() == "spam" {
        "SPAM"
    } else if sentiment == "negative" {
        "COMPLAINT"
    } else if d.get_bool("flagged").unwrap_or(false) {
        "SUPPORT"
    } else if sentiment == "positive" && !d.get_str("lead").unwrap_or_default().is_empty() {
        "HOT_LEAD"
    } else if sentiment == "positive" {
        "INTERESTED"
    } else {
        "GENERAL"
    }
}

fn s(d: &Document, k: &str) -> String {
    d.get_str(k).unwrap_or_default().to_owned()
}

fn iso(d: &Document, k: &str) -> Value {
    match d.get(k) {
        Some(Bson::DateTime(t)) => json!(t.try_to_rfc3339_string().unwrap_or_default()),
        _ => Value::Null,
    }
}

fn thread_key(d: &Document) -> String {
    let who = d
        .get_str("authorHandle")
        .ok()
        .filter(|h| !h.is_empty())
        .unwrap_or_else(|| d.get_str("author").unwrap_or_default());
    format!(
        "{}~{}~{}",
        s(d, "network"),
        s(d, "account"),
        who.trim_start_matches('@').to_lowercase()
    )
}

async fn matched(
    records: &Records,
    org: &str,
    lead: &str,
) -> ApiResult<Vec<(Document, &'static str)>> {
    let l = service::lead(records, org, lead).await?;
    let keys = keys_of(lead, &l.values);
    let docs: Vec<Document> = store::coll(&records.db, MESSAGES)
        .find(doc! { "org": org, "kind": "dm" })
        .sort(doc! { "receivedAt": -1 })
        .limit(SCAN_MAX)
        .await?
        .try_collect()
        .await?;
    Ok(docs
        .into_iter()
        .filter_map(|d| matched_on(&keys, &d).map(|m| (d, m)))
        .collect())
}

/// The lead's social direct-message threads, newest first.
pub async fn threads(records: &Records, org: &str, lead: &str) -> ApiResult<Value> {
    let rows = matched(records, org, lead).await?;
    let mut by: BTreeMap<String, Vec<(Document, &'static str)>> = BTreeMap::new();
    for (d, m) in rows {
        by.entry(thread_key(&d)).or_default().push((d, m));
    }
    let mut list: Vec<Value> = by
        .into_iter()
        .map(|(key, items)| {
            let (last, _) = &items[0];
            let mut on: Vec<&str> = items.iter().map(|(_, m)| *m).collect();
            on.sort_unstable();
            on.dedup();
            json!({
                "id": key,
                "network": s(last, "network"),
                "account": s(last, "account"),
                "participant": s(last, "author"),
                "participantHandle": s(last, "authorHandle"),
                "lastMessage": if s(last, "reply").is_empty() { s(last, "message") } else { s(last, "reply") },
                "lastAt": iso(last, "receivedAt"),
                "messages": items.len(),
                "label": label_of(last),
                "score": Value::Null,
                "matchedOn": on,
            })
        })
        .collect();
    list.sort_by(|a, b| b["lastAt"].as_str().cmp(&a["lastAt"].as_str()));
    Ok(json!({ "threads": list, "networks": NETWORKS }))
}

/// One thread's messages, oldest first: theirs and the team's replies.
pub async fn thread(records: &Records, org: &str, lead: &str, id: &str) -> ApiResult<Value> {
    let mut items: Vec<Document> = matched(records, org, lead)
        .await?
        .into_iter()
        .map(|(d, _)| d)
        .filter(|d| thread_key(d) == id)
        .collect();
    if items.is_empty() {
        return Err(ApiError::not_found("This chat is not linked to the lead."));
    }
    items.reverse();
    let mut messages = Vec::new();
    for d in &items {
        messages.push(json!({ "id": s(d, "source"), "fromUs": false, "text": s(d, "message"), "at": iso(d, "receivedAt"), "label": label_of(d), "status": s(d, "status") }));
        if !s(d, "reply").is_empty() {
            messages.push(json!({ "id": format!("{}-reply", s(d, "source")), "fromUs": true, "text": s(d, "reply"), "at": d.get_str("repliedAt").ok().filter(|x| !x.is_empty()), "by": s(d, "repliedBy"), "status": "sent" }));
        }
    }
    let last = items.last().expect("not empty");
    Ok(json!({
        "id": id, "network": s(last, "network"), "account": s(last, "account"), "participant": s(last, "author"),
        "participantHandle": s(last, "authorHandle"), "label": label_of(last), "score": Value::Null, "messages": messages,
    }))
}

/// Form responses matched to the lead by its contact emails, newest first.
pub async fn form_responses(records: &Records, org: &str, lead: &str) -> ApiResult<Value> {
    let l = service::lead(records, org, lead).await?;
    let keys = keys_of(lead, &l.values);
    if keys.emails.is_empty() {
        return Ok(json!({ "responses": [], "emails": [] }));
    }
    let docs: Vec<Document> = store::coll(&records.db, RESPONSES)
        .find(doc! { "org": org, "email": { "$in": &keys.emails } })
        .sort(doc! { "receivedAt": -1 })
        .limit(500)
        .await?
        .try_collect()
        .await?;
    let list: Vec<Value> = docs
        .iter()
        .map(|d| json!({
            "id": s(d, "source"), "name": s(d, "name"), "email": s(d, "email"), "phone": s(d, "phone"),
            "company": s(d, "company"), "subject": s(d, "subject"), "formType": s(d, "formType"),
            "message": s(d, "message"), "pageUrl": s(d, "pageUrl"), "status": s(d, "status"), "receivedAt": iso(d, "receivedAt"),
        }))
        .collect();
    Ok(json!({ "responses": list, "emails": keys.emails }))
}

/// How many social threads and form responses match (for the tab counts).
pub async fn counts(records: &Records, org: &str, lead: &str) -> ApiResult<(usize, usize)> {
    let t = threads(records, org, lead).await?["threads"]
        .as_array()
        .map_or(0, Vec::len);
    let f = form_responses(records, org, lead).await?["responses"]
        .as_array()
        .map_or(0, Vec::len);
    Ok((t, f))
}

#[cfg(test)]
mod unit {
    use super::*;

    #[test]
    fn matching_and_labels() {
        let mut v = Map::new();
        v.insert("profile".into(), json!({ "handle": "@BlueCafe", "socialLinks": [{ "name": "Instagram", "url": "https://instagram.com/blue.brews/" }] }).to_string().into());
        v.insert(
            "contacts".into(),
            json!([{ "name": "A", "phone": "+91 98765 43210", "email": "Owner@Blue.in" }])
                .to_string()
                .into(),
        );
        let k = keys_of("L1", &v);
        assert_eq!(k.handles, vec!["bluecafe", "blue.brews"]);
        assert_eq!(k.phones, vec!["9876543210"]);
        assert_eq!(k.emails, vec!["owner@blue.in"]);
        assert_eq!(
            matched_on(&k, &doc! { "authorHandle": "@bluecafe" }),
            Some("HANDLE")
        );
        assert_eq!(
            matched_on(&k, &doc! { "message": "call me 98765-43210" }),
            Some("PHONE")
        );
        assert_eq!(
            matched_on(&k, &doc! { "message": "mail OWNER@blue.in" }),
            Some("EMAIL")
        );
        assert_eq!(
            matched_on(&k, &doc! { "lead": "L1" }),
            Some("MARKETING_LEAD")
        );
        assert_eq!(matched_on(&k, &doc! { "message": "hi" }), None);
        assert_eq!(label_of(&doc! { "status": "spam" }), "SPAM");
        assert_eq!(label_of(&doc! { "sentiment": "negative" }), "COMPLAINT");
        assert_eq!(label_of(&doc! { "flagged": true }), "SUPPORT");
        assert_eq!(
            label_of(&doc! { "sentiment": "positive", "lead": "L1" }),
            "HOT_LEAD"
        );
        assert_eq!(label_of(&doc! { "sentiment": "positive" }), "INTERESTED");
        assert_eq!(label_of(&doc! {}), "GENERAL");
    }
}
