//! A lead's activity log (Duncit's `activity_log` and `manualLog` module): the team's manual logs (NOTE entries with
//! rich text and @mentions), their Created / Updated / Deleted history (NOTE_CREATED / NOTE_UPDATED / NOTE_DELETED
//! audit entries) and an entry for every email and call sent from the lead page.
//!
//! - A deleted log is only stamped deleted: its words are no longer served and the page shows "This log was deleted".
//! - Only its author (or an owner, an admin or the MCP operator) may edit or delete a log.
//! - Each newly @mentioned colleague is emailed once ("<author> mentioned you on <lead>"); a failed email never fails
//!   the save.
//! - A change whose version moved meanwhile is retried on fresh data (three attempts).

use crate::leads::service;
use crate::rules::text;
use crate::store;
use futures::TryStreamExt;
use mongodb::bson::{Bson, DateTime, Document, doc};
use portal_engine::auth::User;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::mail::{Mention, mentions_in, plain_text};
use portal_engine::records::Records;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashSet};

pub const ACTIVITY: &str = "crm_lead_activity";
pub const SUMMARY_MAX: usize = 200;
pub const BODY_MAX: usize = 100_000;
const SAVE_ATTEMPTS: usize = 3;
pub const NOTE: &str = "NOTE";
pub const NOTE_CREATED: &str = "NOTE_CREATED";
pub const NOTE_UPDATED: &str = "NOTE_UPDATED";
pub const NOTE_DELETED: &str = "NOTE_DELETED";

/// Who changes a log, and whether they may change anybody's (owners, admins, the MCP operator).
#[derive(Debug, Clone)]
pub struct Author {
    pub email: String,
    pub name: String,
    pub manager: bool,
}

impl Author {
    fn user(&self) -> User {
        User {
            email: self.email.clone(),
            name: self.name.clone(),
            admin: false,
        }
    }
}

/// What a person writes: an optional title and the rich-text body (its plain text is worked out when absent).
#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
#[serde(default, rename_all = "camelCase")]
pub struct NoteInput {
    /// Optional title, at most 200 characters.
    pub summary: String,
    /// The log as HTML (rich text; `<span data-type="mention" data-id="email">` tags a colleague).
    pub body_html: String,
    /// The same as plain text (worked out from the HTML when left out).
    pub body_text: String,
}

fn field_error(field: &str, message: &str) -> ApiError {
    let mut f = BTreeMap::new();
    f.insert(field.to_owned(), message.to_owned());
    service::invalid(f)
}

/// The HTML a log keeps: the editor's formatting and mention tags, nothing that runs.
pub fn sanitize(html: &str) -> String {
    let tags: HashSet<&str> = [
        "p",
        "br",
        "strong",
        "b",
        "em",
        "i",
        "u",
        "s",
        "strike",
        "ul",
        "ol",
        "li",
        "blockquote",
        "a",
        "span",
        "h1",
        "h2",
        "h3",
        "code",
        "pre",
    ]
    .into_iter()
    .collect();
    ammonia::Builder::default()
        .tags(tags)
        .add_tag_attributes("span", &["data-type", "data-id", "data-label", "class"])
        .add_tag_attributes("a", &["href", "target"])
        .link_rel(Some("noopener noreferrer"))
        .clean(html)
        .to_string()
}

/// Checks and tidies a log: Duncit's limits and messages.
pub fn clean(input: &NoteInput) -> ApiResult<(String, String, String)> {
    let html = input.body_html.trim();
    if html.is_empty()
        || (plain_text(html).trim().is_empty() && !html.contains("data-type=\"mention\""))
    {
        return Err(field_error(
            "bodyHtml",
            "Write something in the log before saving.",
        ));
    }
    if html.chars().count() > BODY_MAX {
        return Err(field_error(
            "bodyHtml",
            "This log is too long. Split it into two logs.",
        ));
    }
    let summary: String = input.summary.trim().chars().take(SUMMARY_MAX).collect();
    let body = sanitize(html);
    let given = input.body_text.trim();
    let text: String = if given.is_empty() {
        plain_text(&body)
    } else {
        given.to_owned()
    }
    .trim()
    .chars()
    .take(BODY_MAX)
    .collect();
    Ok((summary, body, text))
}

fn coll(records: &Records) -> mongodb::Collection<Document> {
    store::coll(&records.db, ACTIVITY)
}

pub async fn ensure_indexes(db: &mongodb::Database) -> Result<(), mongodb::error::Error> {
    store::coll(db, ACTIVITY)
        .create_index(
            mongodb::IndexModel::builder()
                .keys(doc! { "org": 1, "lead": 1, "createdAt": -1 })
                .build(),
        )
        .await?;
    Ok(())
}

fn iso(d: &Document, k: &str) -> Value {
    match d.get(k) {
        Some(Bson::DateTime(t)) => json!(t.try_to_rfc3339_string().unwrap_or_default()),
        _ => Value::Null,
    }
}

fn s(d: &Document, k: &str) -> String {
    d.get_str(k).unwrap_or_default().to_owned()
}

/// May `who` change this log?
fn may_change(note: &Document, who: &Author) -> bool {
    who.manager || s(note, "createdBy") == who.email
}

/// A log as the page reads it; a deleted one without its words.
pub fn note_view(d: &Document, viewer: &Author) -> Value {
    let deleted = matches!(d.get("deletedAt"), Some(Bson::DateTime(_)));
    json!({
        "id": s(d, "_id"),
        "type": NOTE,
        "summary": if deleted { String::new() } else { s(d, "summary") },
        "bodyHtml": if deleted { String::new() } else { s(d, "bodyHtml") },
        "bodyText": if deleted { String::new() } else { s(d, "bodyText") },
        "mentions": if deleted { Vec::new() } else { d.get_array("mentions").map(|a| a.iter().filter_map(|m| m.as_str().map(str::to_owned)).collect()).unwrap_or_default() },
        "createdBy": s(d, "createdBy"),
        "createdAt": iso(d, "createdAt"),
        "updatedBy": d.get_str("updatedBy").ok(),
        "updatedAt": iso(d, "updatedAt"),
        "deleted": deleted,
        "deletedBy": d.get_str("deletedBy").ok(),
        "deletedAt": iso(d, "deletedAt"),
        "canChange": !deleted && may_change(d, viewer),
        "version": d.get_i64("version").unwrap_or(0),
    })
}

fn entry_view(d: &Document) -> Value {
    json!({
        "id": s(d, "_id"),
        "type": s(d, "type"),
        "target": s(d, "target"),
        "summary": s(d, "summary"),
        "createdBy": s(d, "createdBy"),
        "createdAt": iso(d, "createdAt"),
    })
}

/// A lead's manual logs (deleted ones as placeholders) and their history, newest first, plus the other activity
/// entries (emails and calls sent from the page).
pub async fn list(records: &Records, org: &str, lead: &str, viewer: &Author) -> ApiResult<Value> {
    service::lead(records, org, lead).await?;
    let docs: Vec<Document> = coll(records)
        .find(doc! { "org": org, "lead": lead })
        .sort(doc! { "createdAt": -1, "_id": -1 })
        .await?
        .try_collect()
        .await?;
    let mut logs = Vec::new();
    let mut history = Vec::new();
    let mut activity = Vec::new();
    for d in &docs {
        match d.get_str("type").unwrap_or_default() {
            NOTE => logs.push(note_view(d, viewer)),
            NOTE_CREATED | NOTE_UPDATED | NOTE_DELETED => history.push(entry_view(d)),
            _ => activity.push(entry_view(d)),
        }
    }
    Ok(json!({ "logs": logs, "history": history, "activity": activity }))
}

fn audit(org: &str, lead: &str, kind: &str, target: &str, by: &str) -> Document {
    doc! {
        "_id": uuid::Uuid::new_v4().simple().to_string(), "org": org, "lead": lead, "type": kind, "target": target,
        "summary": "", "createdBy": by, "createdAt": DateTime::now(),
    }
}

/// Writes an activity entry of another kind (EMAIL, CALL) for the lead.
pub async fn record_activity(
    records: &Records,
    org: &str,
    lead: &str,
    kind: &str,
    target: &str,
    summary: &str,
    by: &str,
) -> ApiResult<()> {
    let mut d = audit(org, lead, kind, target, by);
    d.insert(
        "summary",
        summary.chars().take(SUMMARY_MAX).collect::<String>(),
    );
    coll(records).insert_one(d).await?;
    Ok(())
}

/// The colleagues mentioned in the HTML; anyone else in it is ignored.
async fn staff_mentions(records: &Records, org: &str, html: &str) -> ApiResult<Vec<String>> {
    let mut out = Vec::new();
    for email in mentions_in(html) {
        if records.staff().is_staff(org, &email).await? {
            out.push(email);
        }
    }
    Ok(out)
}

fn lead_link(org: &str, lead: &str) -> String {
    format!(
        "{}/o/{org}/leads/{lead}?selectedtab=manual-logs",
        portal_engine::config::portal_url("crm")
    )
}

async fn tell(
    records: &Records,
    org: &str,
    lead: &str,
    who: &Author,
    before: Option<&str>,
    after: &str,
) -> Vec<String> {
    let name = match service::lead(records, org, lead).await {
        Ok(l) => text(&l.values, "name").unwrap_or_else(|| "a lead".into()),
        Err(_) => "a lead".into(),
    };
    let user = who.user();
    records
        .mail()
        .notify_mentions(
            org,
            &Mention {
                by: &user,
                before,
                after,
                about: &name,
                link: &lead_link(org, lead),
            },
        )
        .await
}

/// Adds a log (and its Created entry), then emails who it mentions.
pub async fn create(
    records: &Records,
    org: &str,
    lead: &str,
    input: &NoteInput,
    who: &Author,
) -> ApiResult<Value> {
    service::lead(records, org, lead).await?;
    let (summary, html, body_text) = clean(input)?;
    let mentions = staff_mentions(records, org, &html).await?;
    let id = uuid::Uuid::new_v4().simple().to_string();
    let note = doc! {
        "_id": &id, "org": org, "lead": lead, "type": NOTE, "summary": &summary, "bodyHtml": &html, "bodyText": &body_text,
        "mentions": &mentions, "createdBy": &who.email, "createdAt": DateTime::now(), "version": 1_i64,
    };
    coll(records)
        .insert_many([
            note.clone(),
            audit(org, lead, NOTE_CREATED, &id, &who.email),
        ])
        .await?;
    let emailed = tell(records, org, lead, who, None, &html).await;
    let mut v = note_view(&note, who);
    v["emailed"] = json!(emailed);
    Ok(v)
}

async fn find_note(records: &Records, org: &str, lead: &str, id: &str) -> ApiResult<Document> {
    coll(records)
        .find_one(doc! { "_id": id, "org": org, "lead": lead, "type": NOTE })
        .await?
        .ok_or_else(|| ApiError::not_found("That log no longer exists. Refresh the page."))
}

fn check_change(note: &Document, who: &Author) -> ApiResult<()> {
    if matches!(note.get("deletedAt"), Some(Bson::DateTime(_))) {
        return Err(ApiError::bad_request(
            "This log was deleted, so it can no longer be changed.",
        ));
    }
    if !may_change(note, who) {
        return Err(ApiError::forbidden(
            "Only the person who wrote this log can change it.",
        ));
    }
    Ok(())
}

/// Changes a log (and adds an Updated entry); only people the edit adds are emailed.
pub async fn update(
    records: &Records,
    org: &str,
    lead: &str,
    id: &str,
    input: &NoteInput,
    who: &Author,
) -> ApiResult<Value> {
    let (summary, html, body_text) = clean(input)?;
    let mentions = staff_mentions(records, org, &html).await?;
    for attempt in 1..=SAVE_ATTEMPTS {
        let note = find_note(records, org, lead, id).await?;
        check_change(&note, who)?;
        let version = note.get_i64("version").unwrap_or(0);
        let before = s(&note, "bodyHtml");
        let res = coll(records)
            .update_one(
                doc! { "_id": id, "org": org, "version": version },
                doc! { "$set": { "summary": &summary, "bodyHtml": &html, "bodyText": &body_text, "mentions": &mentions,
                    "updatedBy": &who.email, "updatedAt": DateTime::now(), "version": version + 1 } },
            )
            .await?;
        if res.matched_count == 0 {
            if attempt == SAVE_ATTEMPTS {
                return Err(ApiError::new(
                    axum::http::StatusCode::CONFLICT,
                    "Someone else changed this log meanwhile. Refresh the page and try again.",
                ));
            }
            continue;
        }
        coll(records)
            .insert_one(audit(org, lead, NOTE_UPDATED, id, &who.email))
            .await?;
        let emailed = tell(records, org, lead, who, Some(&before), &html).await;
        let saved = find_note(records, org, lead, id).await?;
        let mut v = note_view(&saved, who);
        v["emailed"] = json!(emailed);
        return Ok(v);
    }
    unreachable!("the loop returns")
}

/// Stamps a log deleted (its place stays) and adds a Deleted entry.
pub async fn delete(
    records: &Records,
    org: &str,
    lead: &str,
    id: &str,
    who: &Author,
) -> ApiResult<Value> {
    for attempt in 1..=SAVE_ATTEMPTS {
        let note = find_note(records, org, lead, id).await?;
        check_change(&note, who)?;
        let version = note.get_i64("version").unwrap_or(0);
        let res = coll(records)
            .update_one(
                doc! { "_id": id, "org": org, "version": version },
                doc! { "$set": { "deletedBy": &who.email, "deletedAt": DateTime::now(), "version": version + 1 } },
            )
            .await?;
        if res.matched_count == 0 && attempt < SAVE_ATTEMPTS {
            continue;
        }
        if res.matched_count == 0 {
            return Err(ApiError::new(
                axum::http::StatusCode::CONFLICT,
                "Someone else changed this log meanwhile. Refresh the page and try again.",
            ));
        }
        coll(records)
            .insert_one(audit(org, lead, NOTE_DELETED, id, &who.email))
            .await?;
        let saved = find_note(records, org, lead, id).await?;
        return Ok(note_view(&saved, who));
    }
    unreachable!("the loop returns")
}

/// How many logs a lead has that are not deleted (the tab's count).
pub async fn count(records: &Records, org: &str, lead: &str) -> ApiResult<u64> {
    Ok(coll(records)
        .count_documents(
            doc! { "org": org, "lead": lead, "type": NOTE, "deletedAt": { "$exists": false } },
        )
        .await?)
}

#[cfg(test)]
mod unit {
    use super::*;

    #[test]
    fn a_log_needs_words_and_keeps_its_mentions() {
        let empty = NoteInput {
            body_html: "<p> </p>".into(),
            ..NoteInput::default()
        };
        assert_eq!(
            clean(&empty).unwrap_err().message,
            "Write something in the log before saving."
        );
        let long = NoteInput {
            body_html: format!("<p>{}</p>", "a".repeat(BODY_MAX)),
            ..NoteInput::default()
        };
        assert_eq!(
            clean(&long).unwrap_err().message,
            "This log is too long. Split it into two logs."
        );
        let ok = NoteInput {
            summary: format!("  {}", "t".repeat(250)),
            body_html: r#"<p>Hi <span data-type="mention" data-id="sam@acme.com">@Sam</span><script>x()</script></p>"#.into(),
            body_text: String::new(),
        };
        let (summary, html, text) = clean(&ok).unwrap();
        assert_eq!(summary.chars().count(), SUMMARY_MAX);
        assert!(html.contains(r#"data-id="sam@acme.com""#), "{html}");
        assert!(!html.contains("script"), "{html}");
        assert!(text.contains("Hi"), "{text}");
    }

    #[test]
    fn only_the_author_or_a_manager_changes_a_log() {
        let note = doc! { "createdBy": "sam@acme.com" };
        let sam = Author {
            email: "sam@acme.com".into(),
            name: "Sam".into(),
            manager: false,
        };
        let ria = Author {
            email: "ria@acme.com".into(),
            name: "Ria".into(),
            manager: false,
        };
        let boss = Author {
            email: "owner@acme.com".into(),
            name: "O".into(),
            manager: true,
        };
        assert!(may_change(&note, &sam));
        assert!(!may_change(&note, &ria));
        assert!(may_change(&note, &boss));
        assert_eq!(
            check_change(&note, &ria).unwrap_err().message,
            "Only the person who wrote this log can change it."
        );
        let gone = doc! { "createdBy": "sam@acme.com", "deletedAt": DateTime::now() };
        assert_eq!(
            check_change(&gone, &sam).unwrap_err().message,
            "This log was deleted, so it can no longer be changed."
        );
        let v = note_view(
            &doc! { "_id": "n1", "createdBy": "sam@acme.com", "bodyHtml": "<p>x</p>", "deletedAt": DateTime::now() },
            &sam,
        );
        assert_eq!(v["bodyHtml"], "");
        assert_eq!(v["deleted"], true);
        assert_eq!(v["canChange"], false);
    }
}
