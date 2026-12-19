//! What a mailbox does with an email beyond answering it: word rules, which sort its ticket (category, priority,
//! colleague) by what the email says, and its incoming address, which a mail provider forwards emails to.
//!
//! Rules are kept on the mailbox as JSON and read top down: the first one with a word in the subject or the text wins.
//! A rule that sets the category `grievance` is how a complaint reaches Legal: the category is a value of the ticket,
//! so `support.tickets.created` carries it.
//!
//! An incoming address holds a key. It is shown once, when it is made; only its SHA-256 is kept.

use crate::mail_in::{InboundInput, receive_mail};
use crate::routes::{self, check_assignee, field_error, live, person};
use crate::rules::{self, text};
use crate::{SYSTEM, help, inbox};
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use mongodb::bson::{DateTime, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::links::token_hash;
use portal_engine::mcp::schemars;
use portal_engine::ratelimit::{Limit, client_ip};
use portal_engine::records::{RecordView, Records};
use portal_engine::values::is_email;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::sync::LazyLock;

const MOST_RULES: usize = 20;
const MOST_WORDS: usize = 30;
/// The incoming addresses: `_id` is the key's hash.
const ADDRESSES: &str = "_mail_addresses";
const MAIL: Limit = Limit::per_minute(120, 600);

/// "When an email says one of these words, file its ticket like this."
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(default, deny_unknown_fields)]
pub struct WordRule {
    /// Words or short phrases, in any case.
    pub words: Vec<String>,
    /// One of the ticket categories, or empty to leave it.
    pub category: String,
    /// low, medium, high or urgent, or empty to leave it.
    pub priority: String,
    /// The email of a colleague who can open Support, or empty.
    pub assignee: String,
}

/// The rules as saved: trimmed, words once each in lower case. The message says which rule is wrong.
pub fn clean(rules: &[WordRule], categories: &[(String, String)]) -> Result<Vec<WordRule>, String> {
    if rules.len() > MOST_RULES {
        return Err(format!("Use at most {MOST_RULES} rules"));
    }
    let mut out = Vec::new();
    for (i, rule) in rules.iter().enumerate() {
        let wrong = |why: &str| Err(format!("Rule {}: {why}", i + 1));
        let mut words: Vec<String> = Vec::new();
        for w in &rule.words {
            let w = w.trim().to_lowercase();
            if w.chars().count() > 60 {
                return wrong("use at most 60 characters for a word");
            }
            if !w.is_empty() && !words.contains(&w) {
                words.push(w);
            }
        }
        let next = WordRule {
            words,
            category: rule.category.trim().to_owned(),
            priority: rule.priority.trim().to_owned(),
            assignee: rule.assignee.trim().to_lowercase(),
        };
        if next.words.is_empty() {
            return wrong("add a word to look for");
        }
        if next.words.len() > MOST_WORDS {
            return wrong("use at most 30 words");
        }
        if next.category.is_empty() && next.priority.is_empty() && next.assignee.is_empty() {
            return wrong("choose a category, a priority or a colleague");
        }
        if !next.category.is_empty() && !categories.iter().any(|(v, _)| *v == next.category) {
            return wrong("choose one of the ticket categories");
        }
        if !next.priority.is_empty() && !rules::PRIORITIES.contains(&next.priority.as_str()) {
            return wrong("choose one of the priorities");
        }
        if !next.assignee.is_empty() && !is_email(&next.assignee) {
            return wrong("enter a valid email");
        }
        out.push(next);
    }
    Ok(out)
}

/// The rules a mailbox keeps.
pub fn of(mailbox: &RecordView) -> Vec<WordRule> {
    text(&mailbox.values, "sortingRules")
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

/// Whether `said` (lower case) has `word` on its own, not inside a longer one.
fn has_word(said: &str, word: &str) -> bool {
    let edge = |c: Option<char>| c.is_none_or(|c| !c.is_alphanumeric());
    said.match_indices(word).any(|(at, _)| {
        edge(said[..at].chars().next_back()) && edge(said[at + word.len()..].chars().next())
    })
}

/// The first rule an email matches, and the word it matched by.
pub fn first_match<'a>(
    rules: &'a [WordRule],
    subject: &str,
    body: &str,
) -> Option<(&'a WordRule, &'a str)> {
    let said = format!("{subject}\n{body}").to_lowercase();
    rules.iter().find_map(|r| {
        r.words
            .iter()
            .find(|w| has_word(&said, w))
            .map(|w| (r, w.as_str()))
    })
}

/// The ticket number someone quotes in a subject: `Re: Refund [ST-1A2B3C]`.
pub fn quoted_number(subject: &str) -> Option<String> {
    static NO: LazyLock<regex::Regex> =
        LazyLock::new(|| regex::Regex::new(r"\b(?i:ST)-([A-Za-z0-9]{6})\b").expect("regex"));
    NO.captures(subject)
        .map(|c| format!("ST-{}", c[1].to_uppercase()))
}

/// Saves a mailbox's rules.
pub async fn save_rules(
    records: &Records,
    org: &str,
    id: &str,
    rules: &[WordRule],
    by: &str,
) -> ApiResult<RecordView> {
    let mailbox = live(records, org, "mailboxes", id).await?;
    let categories = help::labels(records, org, "tickets", "category");
    let next = clean(rules, &categories).map_err(|m| field_error("rules", m))?;
    let before = of(&mailbox);
    for rule in next.iter().filter(|r| !r.assignee.is_empty()) {
        // A colleague who was already in the rules stays, even after leaving the team; such a rule assigns nobody.
        if !before.iter().any(|b| b.assignee == rule.assignee) {
            check_assignee(records, org, &rule.assignee, by).await?;
        }
    }
    let kept = if next.is_empty() {
        Value::Null
    } else {
        json!(serde_json::to_string(&next).unwrap_or_default())
    };
    let set = routes::obj(json!({ "sortingRules": kept }));
    routes::save(records, org, "mailboxes", &mailbox, set, by).await
}

pub fn managers(manager: bool) -> ApiResult<()> {
    if manager {
        Ok(())
    } else {
        Err(ApiError::forbidden(
            "Only owners and admins change a mailbox's rule.",
        ))
    }
}

#[derive(Deserialize)]
struct RulesInput {
    rules: Vec<WordRule>,
}

async fn rules_route(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<RulesInput>,
) -> ApiResult<Json<Value>> {
    let (email, manager) = person(&state, &headers, &org).await?;
    managers(manager)?;
    let saved = save_rules(&state.records, &org, &id, &input.rules, &email).await?;
    Ok(Json(json!({ "mailbox": routes::view(&saved) })))
}

// ---------- the incoming address ----------

/// Which mailboxes have an incoming address, since when, and when it last took an email (never the address itself);
/// and the inboxes connected in Integrations that mails were told of.
pub async fn addresses(records: &Records, org: &str) -> ApiResult<Value> {
    let mut rows = records
        .db
        .collection::<Document>(ADDRESSES)
        .find(doc! { "orgId": org })
        .sort(doc! { "createdAt": 1 })
        .await?;
    let iso = |d: &Document, k: &str| {
        d.get_datetime(k)
            .ok()
            .map(|t| rules::iso(t.timestamp_millis()))
    };
    let mut items = Vec::new();
    while rows.advance().await? {
        let d = rows.deserialize_current()?;
        items.push(json!({
            "mailbox": d.get_str("mailbox").unwrap_or_default(), "since": iso(&d, "createdAt"),
            "lastUsedAt": iso(&d, "lastUsedAt"),
        }));
    }
    Ok(json!({ "items": items, "inboxes": inbox::inboxes(records, org).await? }))
}

/// A new incoming address for a mailbox; the one before stops working. The answer is the only time it is shown.
pub async fn new_address(records: &Records, org: &str, id: &str, by: &str) -> ApiResult<String> {
    let mailbox = live(records, org, "mailboxes", id).await?;
    close_address(records, org, &mailbox.id).await?;
    let key = portal_engine::seal::token(32);
    records
        .db
        .collection::<Document>(ADDRESSES)
        .insert_one(doc! {
            "_id": token_hash(&key), "orgId": org, "mailbox": &mailbox.id, "createdBy": by,
            "createdAt": DateTime::now(),
        })
        .await?;
    Ok(format!(
        "{}/api/public/support/mail/{key}",
        portal_engine::config::portal_url("support")
    ))
}

pub async fn close_address(records: &Records, org: &str, id: &str) -> ApiResult<()> {
    records
        .db
        .collection::<Document>(ADDRESSES)
        .delete_many(doc! { "orgId": org, "mailbox": id })
        .await?;
    Ok(())
}

async fn addresses_route(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    person(&state, &headers, &org).await?;
    Ok(Json(addresses(&state.records, &org).await?))
}

async fn new_address_route(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let (email, manager) = person(&state, &headers, &org).await?;
    managers(manager)?;
    let url = new_address(&state.records, &org, &id, &email).await?;
    Ok((StatusCode::CREATED, Json(json!({ "url": url }))))
}

async fn close_address_route(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let (_, manager) = person(&state, &headers, &org).await?;
    managers(manager)?;
    live(&state.records, &org, "mailboxes", &id).await?;
    close_address(&state.records, &org, &id).await?;
    Ok(Json(json!({ "closed": true })))
}

/// The first text among `keys`, in the names mail providers use.
fn said<'a>(body: &'a Value, keys: &[&str]) -> &'a str {
    keys.iter()
        .find_map(|k| body[*k].as_str().map(str::trim).filter(|s| !s.is_empty()))
        .unwrap_or_default()
}

/// `Asha Rao <asha@example.com>` as name and address; an address alone has no name.
pub fn split_sender(from: &str) -> (String, String) {
    match from.rsplit_once('<') {
        Some((name, rest)) => (
            name.trim().trim_matches('"').trim().to_owned(),
            rest.trim().trim_end_matches('>').trim().to_owned(),
        ),
        None => (String::new(), from.trim().to_owned()),
    }
}

/// An email as a provider posts it: `from` (or `fromEmail` and `fromName`), `subject`, `text` (or `body`) and
/// `threadId` (or `inReplyTo`, `messageId`).
fn email_of(body: &Value, mailbox: &str) -> InboundInput {
    let (name, address) = split_sender(said(body, &["fromEmail", "from", "sender"]));
    let named = said(body, &["fromName"]);
    InboundInput {
        mailbox: mailbox.to_owned(),
        from_email: address.to_lowercase(),
        from_name: if named.is_empty() {
            name
        } else {
            named.to_owned()
        },
        subject: said(body, &["subject"]).to_owned(),
        body: said(body, &["text", "body", "plain"]).to_owned(),
        thread_id: said(body, &["threadId", "inReplyTo", "messageId"]).to_owned(),
        ..InboundInput::default()
    }
}

async fn inbound(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(key): Path<String>,
    Json(body): Json<Value>,
) -> ApiResult<Json<Value>> {
    let ip = client_ip(&headers);
    state.limiter.check("mail-in", ip.as_deref(), "-", MAIL)?;
    let records = &state.records;
    let missing = || ApiError::not_found("This address does not take emails.");
    let row = records
        .db
        .collection::<Document>(ADDRESSES)
        .find_one_and_update(
            doc! { "_id": token_hash(&key) },
            doc! { "$set": { "lastUsedAt": DateTime::now() } },
        )
        .await?
        .ok_or_else(missing)?;
    let org = row.get_str("orgId").unwrap_or_default();
    state.limiter.check("mail-in-org", None, org, MAIL)?;
    help::running(records, org).await?.ok_or_else(missing)?;
    let mailbox = live(
        records,
        org,
        "mailboxes",
        row.get_str("mailbox").unwrap_or_default(),
    )
    .await
    .map_err(|_| missing())?;
    let email = email_of(&body, &text(&mailbox.values, "mailbox").unwrap_or_default());
    let done = receive_mail(records, org, &email, SYSTEM).await?;
    // The provider only learns that it arrived: what it opened is the team's.
    Ok(Json(match done.get("skipped") {
        Some(why) => json!({ "received": false, "why": why }),
        None => json!({ "received": true }),
    }))
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/support/mailboxes/{id}/words", put(rules_route))
        .route(
            "/o/{org}/support/mailboxes/{id}/address",
            post(new_address_route).delete(close_address_route),
        )
        .route("/o/{org}/support/mail/addresses", get(addresses_route))
}

pub fn public_router() -> Router<AppState> {
    Router::new().route("/public/support/mail/{key}", post(inbound))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rule(words: &[&str], category: &str, priority: &str, assignee: &str) -> WordRule {
        WordRule {
            words: words.iter().map(|w| (*w).to_owned()).collect(),
            category: category.into(),
            priority: priority.into(),
            assignee: assignee.into(),
        }
    }

    #[test]
    fn rules_are_cleaned_and_say_what_is_wrong() {
        let cats = [("grievance".to_owned(), "Grievance".to_owned())];
        let made = clean(
            &[rule(
                &[" Complaint", "complaint", "", "legal notice"],
                "grievance",
                "high",
                " Asha@Acme.com ",
            )],
            &cats,
        )
        .unwrap();
        let words = ["complaint", "legal notice"];
        assert_eq!(made, [rule(&words, "grievance", "high", "asha@acme.com")]);
        let many: Vec<String> = (0..31).map(|i| format!("w{i}")).collect();
        let many: Vec<&str> = many.iter().map(String::as_str).collect();
        let long = "x".repeat(61);
        for (bad, why) in [
            (rule(&[" "], "grievance", "", ""), "add a word"),
            (rule(&many, "grievance", "", ""), "at most 30 words"),
            (rule(&[&long], "grievance", "", ""), "at most 60 characters"),
            (rule(&["a"], "", "", ""), "choose a category, a priority"),
            (rule(&["a"], "nope", "", ""), "one of the ticket categories"),
            (rule(&["a"], "", "soon", ""), "one of the priorities"),
            (rule(&["a"], "", "", "asha"), "valid email"),
        ] {
            let said = clean(&[bad], &cats).unwrap_err();
            assert!(said.starts_with("Rule 1: ") && said.contains(why), "{said}");
        }
        assert!(clean(&vec![rule(&["a"], "", "low", ""); 21], &cats).is_err());
    }

    #[test]
    fn the_first_rule_with_a_whole_word_wins() {
        let rules = [
            rule(&["legal notice", "complaint"], "grievance", "", ""),
            rule(&["refund"], "billing", "", ""),
        ];
        let found = |s: &str, b: &str| first_match(&rules, s, b).map(|(_, w)| w.to_owned());
        let complaint = Some("complaint".to_owned());
        assert_eq!(found("My COMPLAINT", ""), complaint);
        assert_eq!(found("Refund and a complaint", ""), complaint);
        assert_eq!(found("Hello", "A refund, please"), Some("refund".into()));
        assert_eq!(found("Complaints", "refunds"), None);
    }

    #[test]
    fn numbers_and_senders_are_read_from_emails() {
        let no = quoted_number("Re: Refund [st-1a2b3c]");
        assert_eq!(no.as_deref(), Some("ST-1A2B3C"));
        assert_eq!(quoted_number("BEST-1A2B3C or ST-1A"), None);
        let (name, email) = split_sender("\"Asha Rao\" <asha@example.com>");
        assert_eq!((&*name, &*email), ("Asha Rao", "asha@example.com"));
        let (name, email) = split_sender(" asha@example.com ");
        assert_eq!((&*name, &*email), ("", "asha@example.com"));
    }
}
