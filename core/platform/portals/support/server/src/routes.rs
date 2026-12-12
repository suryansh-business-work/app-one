//! The Support API (under /api, behind the engine's write guard). Every route works on the organization's own
//! records through the engine, so events, the outbox and the audit fields are the engine's; this adds the steps a
//! plain record save cannot: numbering, response times, status moves, threads, alerts and checks.

use crate::Support;
use crate::rules::{
    self, Activity, LearningFacts, LearningInput, ReplyContext, Settings, SettingsInput,
    TicketInput, TranscriptLine, flag, iso, now_ms, number, parse_ms, text,
};
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::{AppState, limited};
use portal_engine::records::{Actor, Outcome, RecordView, Records};
use portal_engine::values::{FieldErrors, is_email};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::HashMap;
use std::sync::Arc;

type Values = Map<String, Value>;

pub fn router(_ext: Arc<Support>) -> Router<AppState> {
    Router::new()
        .route(
            "/o/{org}/support/settings",
            get(settings_get).put(settings_put),
        )
        .route("/o/{org}/support/tickets", post(open_ticket_route))
        .route("/o/{org}/support/tickets/{id}", get(ticket_detail))
        .route("/o/{org}/support/tickets/{id}/replies", post(ticket_reply))
        .route("/o/{org}/support/tickets/{id}/status", post(ticket_status))
        .route("/o/{org}/support/tickets/{id}/triage", post(ticket_triage))
        .route("/o/{org}/support/tickets/{id}/reopen", post(ticket_reopen))
        .route(
            "/o/{org}/support/tickets/{id}/feedback",
            post(ticket_feedback),
        )
        .route(
            "/o/{org}/support/tickets/{id}/transcript",
            get(ticket_transcript),
        )
        .route("/o/{org}/support/callbacks", post(request_callback))
        .route(
            "/o/{org}/support/callbacks/{id}/outcome",
            post(callback_outcome),
        )
        .route("/o/{org}/support/chats", post(start_chat))
        .route("/o/{org}/support/chats/{id}", get(chat_detail))
        .route("/o/{org}/support/chats/{id}/messages", post(chat_message))
        .route("/o/{org}/support/chats/{id}/claim", post(chat_claim))
        .route("/o/{org}/support/chats/{id}/close", post(chat_close))
        .route("/o/{org}/support/chats/{id}/reopen", post(chat_reopen))
        .route("/o/{org}/support/chats/{id}/read", post(chat_read))
        .route("/o/{org}/support/chats/{id}/ticket", post(chat_escalate))
        .route(
            "/o/{org}/support/chats/{id}/transcript",
            get(chat_transcript),
        )
        .route("/o/{org}/support/faq-submissions", post(submit_question))
        .route(
            "/o/{org}/support/faq-submissions/{id}/convert",
            post(convert_question),
        )
        .route(
            "/o/{org}/support/faq-submissions/{id}/ignore",
            post(ignore_question),
        )
        .route("/o/{org}/support/problems", post(report_problem))
        .route("/o/{org}/support/learnings", post(create_learning))
        .route("/o/{org}/support/learnings/{id}", put(update_learning))
        .route(
            "/o/{org}/support/learnings/{id}/activity",
            post(learning_activity),
        )
        .route("/o/{org}/support/insights", get(learning_insights))
        .route("/o/{org}/support/mailboxes/{id}/rule", put(save_mail_rule))
        .route("/o/{org}/support/mail/preview", post(mail_preview))
        .route("/o/{org}/support/mail/inbound", post(mail_inbound))
}

// ---------- shared steps ----------

fn refuse(message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, message)
}

fn field_error(key: &str, message: impl Into<String>) -> ApiError {
    let mut e = FieldErrors::new();
    e.insert(key.into(), message.into());
    ApiError::invalid(e)
}

fn check(errors: FieldErrors) -> ApiResult<()> {
    if errors.is_empty() {
        Ok(())
    } else {
        Err(ApiError::invalid(errors))
    }
}

fn obj(v: Value) -> Values {
    v.as_object().cloned().unwrap_or_default()
}

fn view(r: &RecordView) -> Value {
    r.json()
}

/// The signed-in person's email, and whether they manage the organization (owner, admin or platform admin).
async fn person(state: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<(String, bool)> {
    let (user, access) = state.org(headers, org).await?;
    let manager = !limited(&user, &access);
    Ok((user.email, manager))
}

async fn live(records: &Records, org: &str, module: &str, id: &str) -> ApiResult<RecordView> {
    let singular = records.module(module)?.singular.clone();
    records
        .get(org, module, id)
        .await?
        .filter(|r| r.deleted_at.is_none())
        .ok_or_else(|| ApiError::not_found(format!("{singular} not found")))
}

async fn create(
    records: &Records,
    org: &str,
    module: &str,
    values: Values,
    email: &str,
) -> ApiResult<RecordView> {
    records
        .create(org, module, &values, None, &Actor::person(email))
        .await
}

/// `current` with `set` merged in, saved at its version.
pub async fn save(
    records: &Records,
    org: &str,
    module: &str,
    current: &RecordView,
    set: Values,
    email: &str,
) -> ApiResult<RecordView> {
    let mut values = current.values.clone();
    values.extend(set);
    match records
        .update(
            org,
            module,
            &current.id,
            &values,
            current.version,
            &Actor::person(email),
        )
        .await?
    {
        Outcome::Done(v) => Ok(v),
        Outcome::Conflict(_) => Err(ApiError::new(
            StatusCode::CONFLICT,
            "This record was changed a moment ago. Reload it and try again.",
        )),
        Outcome::NotFound => Err(ApiError::not_found("That record no longer exists.")),
    }
}

async fn settings_record(records: &Records, org: &str) -> ApiResult<Option<RecordView>> {
    Ok(records
        .all(org, "settings", &Map::new())
        .await?
        .into_iter()
        .next())
}

pub async fn settings(records: &Records, org: &str) -> ApiResult<Settings> {
    let r = settings_record(records, org).await?;
    Ok(Settings::from_values(r.as_ref().map(|r| &r.values)))
}

/// Queues an outgoing message for Communications to send.
async fn queue(records: &Records, org: &str, values: Value, email: &str) -> ApiResult<RecordView> {
    let mut v = obj(values);
    v.entry("status").or_insert(json!("queued"));
    if let Some(Value::String(s)) = v.get_mut("subject") {
        *s = s.chars().take(500).collect();
    }
    create(records, org, "outbox", v, email).await
}

/// One alert per active rule for `event`, linked to the record it is about.
async fn alert(
    records: &Records,
    org: &str,
    event: &str,
    title: &str,
    detail: &str,
    link: (&str, &str),
    email: &str,
) -> ApiResult<()> {
    if !rules::ALERT_EVENTS.contains(&event) {
        return Ok(());
    }
    let mut matching = Map::new();
    matching.insert("event".into(), json!(event));
    for rule in records.all(org, "alert-rules", &matching).await? {
        if flag(&rule.values, "active") == Some(false) {
            continue;
        }
        let (subject, body) = rules::alert_message(event, title, detail);
        let mut v = json!({
            "subject": subject, "kind": "alert", "event": event, "body": body,
            "channel": text(&rule.values, "channel").unwrap_or_else(|| "slack".into()),
            "to": text(&rule.values, "destination").unwrap_or_default(),
        });
        if !link.0.is_empty() {
            v[link.0] = json!(link.1);
        }
        queue(records, org, v, email).await?;
    }
    Ok(())
}

fn text_file(name: &str, body: String) -> Response {
    (
        [
            (header::CONTENT_TYPE, "text/plain; charset=utf-8".to_owned()),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"{name}\""),
            ),
        ],
        body,
    )
        .into_response()
}

fn file_ids(list: &[Value]) -> Value {
    Value::Array(
        list.iter()
            .filter_map(|f| match f {
                Value::String(id) => Some(json!({ "id": id })),
                Value::Object(o) => o.get("id").map(|id| json!({ "id": id })),
                _ => None,
            })
            .collect(),
    )
}

fn label_of(status: &str) -> &str {
    match status {
        "open" => "Open",
        "waiting-on-customer" => "Waiting on customer",
        "resolved" => "Resolved",
        "closed" => "Closed",
        other => other,
    }
}

// ---------- settings ----------

async fn settings_get(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let (_, manager) = person(&state, &headers, &org).await?;
    let s = settings(&state.records, &org).await?;
    let mut out = s.json();
    out["canEdit"] = json!(manager);
    Ok(Json(out))
}

async fn settings_put(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<SettingsInput>,
) -> ApiResult<Json<Value>> {
    let (email, manager) = person(&state, &headers, &org).await?;
    if !manager {
        return Err(ApiError::forbidden(
            "Only owners and admins change Support settings.",
        ));
    }
    let records = &state.records;
    let current = settings_record(records, &org).await?;
    let now = Settings::from_values(current.as_ref().map(|r| &r.values));
    let next = rules::apply_settings(&now, &input).map_err(ApiError::invalid)?;
    match current {
        Some(r) => save(records, &org, "settings", &r, next.values(), &email).await?,
        None => create(records, &org, "settings", next.values(), &email).await?,
    };
    let mut out = next.json();
    out["canEdit"] = json!(true);
    Ok(Json(out))
}

// ---------- tickets ----------

pub struct FirstMessage {
    pub author: String,
    pub author_email: String,
    pub role: &'static str,
    pub body: String,
    pub attachments: Value,
}

/// Numbers a ticket, sets its response time and writes its first message. `ticket` already exists (a reaction or
/// [`open_ticket`] made it).
pub async fn start_ticket(
    records: &Records,
    org: &str,
    ticket: RecordView,
    first: Option<FirstMessage>,
    email: &str,
) -> ApiResult<RecordView> {
    let s = settings(records, org).await?;
    let opened = parse_ms(&ticket.created_at).unwrap_or_else(now_ms);
    let priority = text(&ticket.values, "priority").unwrap_or_else(|| "medium".into());
    let due = rules::first_reply_due(opened, s.sla.hours(&priority));
    let no = rules::ticket_no("ST", &ticket.id);
    let mut set = obj(json!({
        "ticketNo": no,
        "firstResponseDue": iso(due),
        "dueBy": rules::day_at(due, s.utc_offset_minutes),
        "lastMessageAt": iso(opened),
    }));
    if text(&ticket.values, "status").is_none() {
        set.insert("status".into(), json!("open"));
    }
    let ticket = save(records, org, "tickets", &ticket, set, email).await?;
    if let Some(m) = first
        .filter(|m| !m.body.is_empty() || m.attachments.as_array().is_some_and(|a| !a.is_empty()))
    {
        let mut v = obj(json!({
            "ticket": ticket.id, "author": m.author, "role": m.role, "body": if m.body.is_empty() { "(attachment)".to_owned() } else { m.body },
            "attachments": m.attachments,
        }));
        if !m.author_email.is_empty() {
            v.insert("authorEmail".into(), json!(m.author_email));
        }
        create(records, org, "ticket-replies", v, email).await?;
    }
    let who = text(&ticket.values, "customer")
        .or_else(|| text(&ticket.values, "email"))
        .unwrap_or_default();
    alert(
        records,
        org,
        "ticket-created",
        &format!(
            "{no} {}",
            text(&ticket.values, "subject").unwrap_or_default()
        ),
        &who,
        ("ticket", &ticket.id),
        email,
    )
    .await?;
    Ok(ticket)
}

/// Opens a ticket from `input`, numbered and with its first message.
pub async fn open_ticket(
    records: &Records,
    org: &str,
    input: &TicketInput,
    email: &str,
) -> ApiResult<RecordView> {
    check(rules::check_ticket(input))?;
    let mut v = obj(json!({
        "subject": input.subject.trim(),
        "category": input.category.clone().unwrap_or_else(|| "question".into()),
        "priority": input.priority.clone().unwrap_or_else(|| "medium".into()),
        "status": "open",
        "description": input.description.trim(),
        "attachments": file_ids(&input.attachments),
    }));
    for (k, val) in [
        ("customer", &input.customer),
        ("email", &input.email),
        ("phone", &input.phone),
        ("assignee", &input.assignee),
    ] {
        if !val.trim().is_empty() {
            v.insert(k.into(), json!(val.trim()));
        }
    }
    if let Some(c) = &input.channel {
        v.insert("channel".into(), json!(c));
    }
    let ticket = create(records, org, "tickets", v, email).await?;
    let author = if input.customer.trim().is_empty() {
        if input.email.trim().is_empty() {
            "Customer".to_owned()
        } else {
            input.email.trim().to_owned()
        }
    } else {
        input.customer.trim().to_owned()
    };
    start_ticket(
        records,
        org,
        ticket,
        Some(FirstMessage {
            author,
            author_email: input.email.trim().to_owned(),
            role: "customer",
            body: input.description.trim().to_owned(),
            attachments: file_ids(&input.attachments),
        }),
        email,
    )
    .await
}

async fn open_ticket_route(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<TicketInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let (email, _) = person(&state, &headers, &org).await?;
    let ticket = open_ticket(&state.records, &org, &input, &email).await?;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "ticket": view(&ticket) })),
    ))
}

async fn replies_of(records: &Records, org: &str, ticket: &str) -> ApiResult<Vec<RecordView>> {
    let mut m = Map::new();
    m.insert("ticket".into(), json!(ticket));
    records.all(org, "ticket-replies", &m).await
}

async fn ticket_answer(records: &Records, org: &str, ticket: RecordView) -> ApiResult<Value> {
    let s = settings(records, org).await?;
    let mut t = vec![ticket];
    records
        .with_refs(org, records.module("tickets")?, &mut t)
        .await?;
    let ticket = t.remove(0);
    let replies = replies_of(records, org, &ticket.id).await?;
    let v = &ticket.values;
    let now = now_ms();
    let resolved = text(v, "resolvedAt").and_then(|r| parse_ms(&r));
    let status = text(v, "status").unwrap_or_default();
    let deadline = resolved
        .filter(|_| rules::is_done(&status))
        .map(|r| rules::reopen_deadline(r, s.reopen_days, s.utc_offset_minutes));
    Ok(json!({
        "ticket": view(&ticket),
        "ticketNo": text(v, "ticketNo").unwrap_or_else(|| rules::ticket_no("ST", &ticket.id)),
        "replies": replies.iter().map(view).collect::<Vec<_>>(),
        "sla": {
            "state": rules::sla_state(
                parse_ms(&ticket.created_at),
                text(v, "firstResponseDue").and_then(|d| parse_ms(&d)),
                text(v, "firstResponseAt").and_then(|d| parse_ms(&d)),
                now,
            ),
            "dueAt": text(v, "firstResponseDue"),
            "firstResponseAt": text(v, "firstResponseAt"),
            "hours": s.sla.hours(&text(v, "priority").unwrap_or_default()),
        },
        "reopen": {
            "days": s.reopen_days,
            "deadline": deadline.map(iso),
            "expired": deadline.is_some_and(|d| now >= d),
        },
    }))
}

async fn ticket_detail(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    person(&state, &headers, &org).await?;
    let ticket = live(&state.records, &org, "tickets", &id).await?;
    Ok(Json(ticket_answer(&state.records, &org, ticket).await?))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReplyInput {
    #[serde(default)]
    body: String,
    #[serde(default)]
    role: Option<String>,
    #[serde(default)]
    attachments: Vec<Value>,
    /// Who wrote it, when an agent logs a customer's message.
    #[serde(default)]
    author: Option<String>,
}

/// Whether a customer's message may still open `ticket` again.
fn customer_may_reply(ticket: &RecordView, s: &Settings) -> ApiResult<()> {
    let status = text(&ticket.values, "status").unwrap_or_default();
    let resolved = text(&ticket.values, "resolvedAt").and_then(|r| parse_ms(&r));
    if rules::is_done(&status)
        && rules::reopen_expired(resolved, now_ms(), s.reopen_days, s.utc_offset_minutes)
    {
        return Err(refuse(rules::reopen_expired_message(s.reopen_days)));
    }
    Ok(())
}

/// Adds a message to a ticket and moves it on: an agent's reply waits on the customer (and is the first response),
/// a customer's message opens it again, an internal note changes nothing.
#[allow(clippy::too_many_arguments)]
pub async fn add_reply(
    records: &Records,
    org: &str,
    ticket: &RecordView,
    role: &str,
    author: &str,
    body: &str,
    attachments: &[Value],
    email: &str,
) -> ApiResult<RecordView> {
    let s = settings(records, org).await?;
    let body = rules::check_body(body, attachments.len()).map_err(|m| field_error("body", m))?;
    if role == "customer" {
        customer_may_reply(ticket, &s)?;
    }
    let mut reply = obj(json!({
        "ticket": ticket.id, "author": author, "role": role,
        "body": if body.is_empty() { "(attachment)".to_owned() } else { body.clone() },
        "attachments": file_ids(attachments),
    }));
    if role != "customer" {
        reply.insert("authorEmail".into(), json!(email));
    } else if let Some(e) = text(&ticket.values, "email") {
        reply.insert("authorEmail".into(), json!(e));
    }
    create(records, org, "ticket-replies", reply, email).await?;
    let now = iso(now_ms());
    let status = text(&ticket.values, "status").unwrap_or_else(|| "open".into());
    let mut set = Map::new();
    match role {
        "agent" => {
            set.insert("status".into(), json!(rules::after_agent_reply(&status)));
            set.insert("lastMessageAt".into(), json!(now));
            if text(&ticket.values, "firstResponseAt").is_none() {
                set.insert("firstResponseAt".into(), json!(now));
            }
            if text(&ticket.values, "assignee").is_none() {
                set.insert("assignee".into(), json!(email));
            }
        }
        "customer" => {
            let next = rules::after_customer_reply(&status);
            set.insert("status".into(), json!(next));
            set.insert("lastMessageAt".into(), json!(now));
            if rules::is_done(&status) && !rules::is_done(next) {
                set.insert("resolvedAt".into(), Value::Null);
            }
        }
        _ => {}
    }
    let saved = if set.is_empty() {
        ticket.clone()
    } else {
        save(records, org, "tickets", ticket, set, email).await?
    };
    if role == "agent"
        && let Some(to) = text(&ticket.values, "email")
    {
        let no =
            text(&ticket.values, "ticketNo").unwrap_or_else(|| rules::ticket_no("ST", &ticket.id));
        let subject = text(&ticket.values, "subject").unwrap_or_default();
        let by_email = text(&ticket.values, "channel").as_deref() == Some("email");
        queue(
            records,
            org,
            json!({
                "subject": format!("Re: {subject} [{no}]"),
                "kind": if by_email { "agent-reply" } else { "update" },
                "channel": "email", "to": to, "ticketNo": no, "ticket": ticket.id,
                "body": if by_email { body } else { format!("There is a new reply on your ticket {no}:\n\n{body}") },
            }),
            email,
        )
        .await?;
    }
    Ok(saved)
}

async fn ticket_reply(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<ReplyInput>,
) -> ApiResult<Json<Value>> {
    let (email, _) = person(&state, &headers, &org).await?;
    let records = &state.records;
    let ticket = live(records, &org, "tickets", &id).await?;
    let role = match input.role.as_deref().unwrap_or("agent") {
        "agent" => "agent",
        "note" => "note",
        "customer" => "customer",
        _ => return Err(field_error("role", "Choose agent, note or customer")),
    };
    let author = if role == "customer" {
        input
            .author
            .clone()
            .filter(|a| !a.trim().is_empty())
            .or_else(|| text(&ticket.values, "customer"))
            .or_else(|| text(&ticket.values, "email"))
            .unwrap_or_else(|| "Customer".into())
    } else {
        email.clone()
    };
    let saved = add_reply(
        records,
        &org,
        &ticket,
        role,
        &author,
        &input.body,
        &input.attachments,
        &email,
    )
    .await?;
    Ok(Json(ticket_answer(records, &org, saved).await?))
}

async fn system_note(
    records: &Records,
    org: &str,
    ticket: &str,
    body: String,
    email: &str,
) -> ApiResult<()> {
    create(
        records,
        org,
        "ticket-replies",
        obj(json!({ "ticket": ticket, "author": "System", "role": "system", "body": body })),
        email,
    )
    .await?;
    Ok(())
}

#[derive(Deserialize)]
struct StatusInput {
    status: String,
}

async fn ticket_status(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<StatusInput>,
) -> ApiResult<Json<Value>> {
    let (email, _) = person(&state, &headers, &org).await?;
    let records = &state.records;
    let ticket = live(records, &org, "tickets", &id).await?;
    let status = input.status.as_str();
    if !rules::TICKET_STATUSES.contains(&status) {
        return Err(field_error("status", "Choose one of the options."));
    }
    let was = text(&ticket.values, "status").unwrap_or_default();
    if was == status {
        return Ok(Json(ticket_answer(records, &org, ticket).await?));
    }
    let mut set = Map::new();
    set.insert("status".into(), json!(status));
    set.insert(
        "resolvedAt".into(),
        if rules::is_done(status) {
            json!(iso(now_ms()))
        } else {
            Value::Null
        },
    );
    let saved = save(records, &org, "tickets", &ticket, set, &email).await?;
    system_note(
        records,
        &org,
        &id,
        format!("Status changed to {} by {email}.", label_of(status)),
        &email,
    )
    .await?;
    if let Some(to) = text(&ticket.values, "email") {
        let no =
            text(&ticket.values, "ticketNo").unwrap_or_else(|| rules::ticket_no("ST", &ticket.id));
        let subject = text(&ticket.values, "subject").unwrap_or_default();
        let message = match status {
            "resolved" => Some((
                "Resolved",
                format!(
                    "Your ticket {no} ({subject}) is resolved. If something is still wrong, reply and we will pick it up again."
                ),
            )),
            "closed" => Some((
                "How did we do",
                format!(
                    "Your ticket {no} ({subject}) is closed. How did we do? Rate us from 1 to 5 by replying to this message."
                ),
            )),
            _ => None,
        };
        if let Some((what, body)) = message {
            queue(
                records,
                &org,
                json!({ "subject": format!("{what}: {subject} [{no}]"), "kind": "update", "channel": "email", "to": to,
                        "body": body, "ticketNo": no, "ticket": ticket.id }),
                &email,
            )
            .await?;
        }
    }
    Ok(Json(ticket_answer(records, &org, saved).await?))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TriageInput {
    priority: Option<String>,
    category: Option<String>,
    /// An email, or "" to unassign.
    assignee: Option<String>,
}

async fn ticket_triage(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<TriageInput>,
) -> ApiResult<Json<Value>> {
    let (email, _) = person(&state, &headers, &org).await?;
    let records = &state.records;
    let ticket = live(records, &org, "tickets", &id).await?;
    let mut set = Map::new();
    if let Some(p) = &input.priority {
        if !rules::PRIORITIES.contains(&p.as_str()) {
            return Err(field_error("priority", "Choose one of the options."));
        }
        set.insert("priority".into(), json!(p));
        // A new priority sets a new response time while nobody has answered yet.
        if text(&ticket.values, "firstResponseAt").is_none() {
            let s = settings(records, &org).await?;
            let opened = parse_ms(&ticket.created_at).unwrap_or_else(now_ms);
            let due = rules::first_reply_due(opened, s.sla.hours(p));
            set.insert("firstResponseDue".into(), json!(iso(due)));
            set.insert(
                "dueBy".into(),
                json!(rules::day_at(due, s.utc_offset_minutes)),
            );
        }
    }
    if let Some(c) = &input.category {
        set.insert("category".into(), json!(c));
    }
    if let Some(a) = &input.assignee {
        let a = a.trim();
        if a.is_empty() {
            set.insert("assignee".into(), Value::Null);
        } else if is_email(a) {
            set.insert("assignee".into(), json!(a));
        } else {
            return Err(field_error("assignee", "Enter a valid email"));
        }
    }
    let saved = save(records, &org, "tickets", &ticket, set, &email).await?;
    Ok(Json(ticket_answer(records, &org, saved).await?))
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct ReasonInput {
    reason: String,
}

async fn ticket_reopen(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<ReasonInput>,
) -> ApiResult<Json<Value>> {
    let (email, _) = person(&state, &headers, &org).await?;
    let records = &state.records;
    let ticket = live(records, &org, "tickets", &id).await?;
    let reason = input.reason.trim();
    if reason.chars().count() > 500 {
        return Err(field_error("reason", "Use at most 500 characters"));
    }
    let body = if reason.is_empty() {
        "Re-opened this ticket.".to_owned()
    } else {
        format!("Re-opened this ticket. Reason: {reason}")
    };
    create(
        records,
        &org,
        "ticket-replies",
        obj(json!({ "ticket": id, "author": email, "authorEmail": email, "role": "agent", "body": body })),
        &email,
    )
    .await?;
    let count = number(&ticket.values, "reopenCount").unwrap_or(0.0) + 1.0;
    let saved = save(
        records,
        &org,
        "tickets",
        &ticket,
        obj(json!({ "status": "open", "resolvedAt": null, "lastMessageAt": iso(now_ms()), "reopenCount": count })),
        &email,
    )
    .await?;
    let no = text(&ticket.values, "ticketNo").unwrap_or_else(|| rules::ticket_no("ST", &ticket.id));
    alert(
        records,
        &org,
        "ticket-reopened",
        &format!(
            "{no} {}",
            text(&ticket.values, "subject").unwrap_or_default()
        ),
        reason,
        ("ticket", &ticket.id),
        &email,
    )
    .await?;
    Ok(Json(ticket_answer(records, &org, saved).await?))
}

#[derive(Deserialize)]
struct FeedbackInput {
    rating: f64,
    #[serde(default)]
    comment: String,
}

async fn ticket_feedback(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<FeedbackInput>,
) -> ApiResult<Json<Value>> {
    let (email, _) = person(&state, &headers, &org).await?;
    let records = &state.records;
    let ticket = live(records, &org, "tickets", &id).await?;
    let rating = rules::check_feedback(
        &text(&ticket.values, "status").unwrap_or_default(),
        number(&ticket.values, "rating"),
        input.rating,
    )
    .map_err(|m| field_error("rating", m))?;
    let comment: String = input.comment.trim().chars().take(1000).collect();
    let saved = save(
        records,
        &org,
        "tickets",
        &ticket,
        obj(json!({ "rating": rating, "feedback": comment })),
        &email,
    )
    .await?;
    if rating <= 2 {
        let no =
            text(&ticket.values, "ticketNo").unwrap_or_else(|| rules::ticket_no("ST", &ticket.id));
        alert(
            records,
            &org,
            "low-rating",
            &format!("{no} rated {rating}/5"),
            &comment,
            ("ticket", &ticket.id),
            &email,
        )
        .await?;
    }
    Ok(Json(ticket_answer(records, &org, saved).await?))
}

async fn ticket_transcript(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Response> {
    person(&state, &headers, &org).await?;
    let records = &state.records;
    let ticket = live(records, &org, "tickets", &id).await?;
    let v = &ticket.values;
    let no = text(v, "ticketNo").unwrap_or_else(|| rules::ticket_no("ST", &ticket.id));
    let customer = text(v, "customer").unwrap_or_else(|| "Customer".into());
    let lines: Vec<TranscriptLine> = replies_of(records, &org, &id)
        .await?
        .into_iter()
        .filter(|r| text(&r.values, "role").as_deref() != Some("note"))
        .map(|r| TranscriptLine {
            who: match text(&r.values, "role").as_deref() {
                Some("customer") => customer.clone(),
                Some("system") => "System".into(),
                _ => text(&r.values, "author").unwrap_or_else(|| "Support".into()),
            },
            when: r.created_at.clone(),
            body: text(&r.values, "body").unwrap_or_default(),
        })
        .collect();
    let mut header = vec![
        ("Ticket".to_owned(), no.clone()),
        ("Subject".to_owned(), text(v, "subject").unwrap_or_default()),
        (
            "Status".to_owned(),
            label_of(&text(v, "status").unwrap_or_default()).to_owned(),
        ),
        ("Customer".to_owned(), customer.clone()),
    ];
    if let Some(e) = text(v, "email") {
        header.push(("Email".into(), e));
    }
    let body = rules::transcript_text("Support ticket transcript", &header, &lines);
    Ok(text_file(&format!("support-{no}.txt"), body))
}

// ---------- callbacks ----------

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct CallbackInput {
    name: String,
    phone: String,
    email: String,
    reason: String,
    preferred_time: Option<String>,
    ticket: Option<String>,
}

async fn request_callback(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<CallbackInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let (email, _) = person(&state, &headers, &org).await?;
    let records = &state.records;
    let mut e = FieldErrors::new();
    if input.name.trim().is_empty() {
        e.insert("name".into(), "Enter the customer's name".into());
    }
    if input.phone.trim().is_empty() {
        e.insert("phone".into(), "No phone number to call".into());
    }
    if input.reason.trim().chars().count() > 500 {
        e.insert("reason".into(), "Use at most 500 characters".into());
    }
    check(e)?;
    let mut v = obj(
        json!({ "name": input.name.trim(), "phone": input.phone.trim(), "reason": input.reason.trim(), "status": "pending" }),
    );
    if !input.email.trim().is_empty() {
        v.insert("email".into(), json!(input.email.trim()));
    }
    if let Some(t) = input.preferred_time.filter(|t| !t.trim().is_empty()) {
        v.insert("preferredTime".into(), json!(t));
    }
    if let Some(t) = input.ticket.filter(|t| !t.trim().is_empty()) {
        v.insert("ticket".into(), json!(t));
    }
    let made = create(records, &org, "callbacks", v, &email).await?;
    let no = rules::ticket_no("CB", &made.id);
    let made = save(
        records,
        &org,
        "callbacks",
        &made,
        obj(json!({ "requestNo": no })),
        &email,
    )
    .await?;
    alert(
        records,
        &org,
        "callback-requested",
        &format!("{no} {}", input.name.trim()),
        &format!("{} {}", input.phone.trim(), input.reason.trim()),
        ("", ""),
        &email,
    )
    .await?;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "callback": view(&made) })),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OutcomeInput {
    action: String,
    duration_minutes: Option<f64>,
    conclusion: Option<String>,
}

async fn callback_outcome(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<OutcomeInput>,
) -> ApiResult<Json<Value>> {
    let (email, _) = person(&state, &headers, &org).await?;
    let records = &state.records;
    let cb = live(records, &org, "callbacks", &id).await?;
    let status = text(&cb.values, "status").unwrap_or_else(|| "pending".into());
    let next = rules::callback_after(&status, &input.action).map_err(refuse)?;
    let mut set = Map::new();
    set.insert("status".into(), json!(next));
    if next == "contacted" || text(&cb.values, "contactedAt").is_none() {
        set.insert("contactedBy".into(), json!(email));
        set.insert("contactedAt".into(), json!(iso(now_ms())));
    }
    if let Some(secs) = rules::duration_seconds(input.duration_minutes) {
        set.insert("durationSeconds".into(), json!(secs));
    }
    if let Some(c) = input.conclusion {
        let c = c.trim();
        if c.chars().count() > 1000 {
            return Err(field_error("conclusion", "Use at most 1000 characters"));
        }
        if !c.is_empty() {
            set.insert("conclusion".into(), json!(c));
        }
    }
    let saved = save(records, &org, "callbacks", &cb, set, &email).await?;
    Ok(Json(json!({ "callback": view(&saved) })))
}

// ---------- chats ----------

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct ChatInput {
    visitor: String,
    email: String,
    phone: String,
    message: String,
    page_url: String,
}

async fn messages_of(records: &Records, org: &str, chat: &str) -> ApiResult<Vec<RecordView>> {
    let mut m = Map::new();
    m.insert("chat".into(), json!(chat));
    records.all(org, "chat-messages", &m).await
}

async fn chat_answer(records: &Records, org: &str, chat: RecordView) -> ApiResult<Value> {
    let mut c = vec![chat];
    records
        .with_refs(org, records.module("chats")?, &mut c)
        .await?;
    let chat = c.remove(0);
    let messages = messages_of(records, org, &chat.id).await?;
    Ok(json!({ "chat": view(&chat), "messages": messages.iter().map(view).collect::<Vec<_>>() }))
}

#[allow(clippy::too_many_arguments)]
async fn post_message(
    records: &Records,
    org: &str,
    chat: &str,
    author: &str,
    role: &str,
    body: &str,
    attachments: &[Value],
    email: &str,
) -> ApiResult<()> {
    let mut v = obj(
        json!({ "chat": chat, "author": author, "role": role, "body": body, "attachments": file_ids(attachments) }),
    );
    if role == "agent" {
        v.insert("authorEmail".into(), json!(email));
    }
    create(records, org, "chat-messages", v, email).await?;
    Ok(())
}

async fn start_chat(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<ChatInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let (email, _) = person(&state, &headers, &org).await?;
    let records = &state.records;
    let mut e = FieldErrors::new();
    if input.visitor.trim().is_empty() {
        e.insert("visitor".into(), "Enter the visitor's name".into());
    }
    if input.message.trim().is_empty() {
        e.insert(
            "message".into(),
            "Message text or attachment required".into(),
        );
    }
    check(e)?;
    let now = iso(now_ms());
    let mut v = obj(json!({
        "visitor": input.visitor.trim(), "status": "waiting", "lastMessageAt": now,
        "lastMessage": rules::preview_of(&input.message), "unread": 1,
    }));
    for (k, val) in [
        ("email", &input.email),
        ("phone", &input.phone),
        ("pageUrl", &input.page_url),
    ] {
        if !val.trim().is_empty() {
            v.insert(k.into(), json!(val.trim()));
        }
    }
    let chat = create(records, &org, "chats", v, &email).await?;
    let no = rules::ticket_no("CH", &chat.id);
    let chat = save(
        records,
        &org,
        "chats",
        &chat,
        obj(json!({ "chatNo": no })),
        &email,
    )
    .await?;
    post_message(
        records,
        &org,
        &chat.id,
        input.visitor.trim(),
        "visitor",
        input.message.trim(),
        &[],
        &email,
    )
    .await?;
    alert(
        records,
        &org,
        "chat-started",
        &format!("{no} {}", input.visitor.trim()),
        &rules::preview_of(&input.message),
        ("", ""),
        &email,
    )
    .await?;
    Ok((
        StatusCode::CREATED,
        Json(chat_answer(records, &org, chat).await?),
    ))
}

async fn chat_detail(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    person(&state, &headers, &org).await?;
    let chat = live(&state.records, &org, "chats", &id).await?;
    Ok(Json(chat_answer(&state.records, &org, chat).await?))
}

/// Puts `email` on a chat nobody has picked up, with the notice the visitor sees.
async fn claim(
    records: &Records,
    org: &str,
    chat: RecordView,
    email: &str,
) -> ApiResult<RecordView> {
    if text(&chat.values, "agent").is_some() {
        return Ok(chat);
    }
    let notice = rules::claim_notice(email);
    post_message(
        records,
        org,
        &chat.id,
        "System",
        "system",
        &notice,
        &[],
        email,
    )
    .await?;
    let status = if text(&chat.values, "status").as_deref() == Some("closed") {
        "closed"
    } else {
        "active"
    };
    save(
        records,
        org,
        "chats",
        &chat,
        obj(json!({ "agent": email, "status": status, "lastMessageAt": iso(now_ms()), "lastMessage": notice })),
        email,
    )
    .await
}

async fn chat_message(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<ReplyInput>,
) -> ApiResult<Json<Value>> {
    let (email, _) = person(&state, &headers, &org).await?;
    let records = &state.records;
    let mut chat = live(records, &org, "chats", &id).await?;
    let role = match input.role.as_deref().unwrap_or("agent") {
        "agent" => "agent",
        "visitor" => "visitor",
        _ => return Err(field_error("role", "Choose agent or visitor")),
    };
    let body = rules::check_body(&input.body, input.attachments.len())
        .map_err(|_| field_error("body", "Message text or attachment required"))?;
    let status = text(&chat.values, "status").unwrap_or_else(|| "waiting".into());
    let mut set = Map::new();
    if role == "agent" {
        chat = claim(records, &org, chat, &email).await?;
        post_message(
            records,
            &org,
            &id,
            &email,
            "agent",
            &body,
            &input.attachments,
            &email,
        )
        .await?;
        set.insert("unread".into(), json!(0));
        if status == "waiting" {
            set.insert("status".into(), json!("active"));
        }
    } else {
        if status == "closed" {
            let s = settings(records, &org).await?;
            let closed = text(&chat.values, "closedAt").and_then(|c| parse_ms(&c));
            if rules::reopen_expired(closed, now_ms(), s.reopen_days, s.utc_offset_minutes) {
                return Err(refuse(format!(
                    "This chat can no longer be reopened — the {}-day window has passed. Please start a new chat.",
                    s.reopen_days
                )));
            }
            set.insert(
                "status".into(),
                json!(if text(&chat.values, "agent").is_some() {
                    "active"
                } else {
                    "waiting"
                }),
            );
            set.insert("closedAt".into(), Value::Null);
        }
        let visitor = text(&chat.values, "visitor").unwrap_or_else(|| "Visitor".into());
        post_message(
            records,
            &org,
            &id,
            &visitor,
            "visitor",
            &body,
            &input.attachments,
            &email,
        )
        .await?;
        set.insert(
            "unread".into(),
            json!(number(&chat.values, "unread").unwrap_or(0.0) + 1.0),
        );
    }
    set.insert("lastMessageAt".into(), json!(iso(now_ms())));
    set.insert("lastMessage".into(), json!(rules::preview_of(&body)));
    let chat = save(records, &org, "chats", &chat, set, &email).await?;
    Ok(Json(chat_answer(records, &org, chat).await?))
}

async fn chat_claim(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let (email, _) = person(&state, &headers, &org).await?;
    let records = &state.records;
    let chat = live(records, &org, "chats", &id).await?;
    let chat = claim(records, &org, chat, &email).await?;
    Ok(Json(chat_answer(records, &org, chat).await?))
}

async fn chat_close(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let (email, _) = person(&state, &headers, &org).await?;
    let records = &state.records;
    let chat = live(records, &org, "chats", &id).await?;
    if text(&chat.values, "status").as_deref() == Some("closed") {
        return Ok(Json(chat_answer(records, &org, chat).await?));
    }
    post_message(
        records,
        &org,
        &id,
        "System",
        "system",
        &format!("Chat closed by {email}."),
        &[],
        &email,
    )
    .await?;
    let chat = save(
        records,
        &org,
        "chats",
        &chat,
        obj(json!({ "status": "closed", "closedAt": iso(now_ms()), "unread": 0 })),
        &email,
    )
    .await?;
    Ok(Json(chat_answer(records, &org, chat).await?))
}

async fn chat_reopen(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<ReasonInput>,
) -> ApiResult<Json<Value>> {
    let (email, _) = person(&state, &headers, &org).await?;
    let records = &state.records;
    let chat = live(records, &org, "chats", &id).await?;
    let reason = input.reason.trim();
    let notice = if reason.is_empty() {
        format!("Chat re-opened by {email}.")
    } else {
        format!("Chat re-opened by {email}. Reason: {reason}")
    };
    post_message(records, &org, &id, "System", "system", &notice, &[], &email).await?;
    let status = if text(&chat.values, "agent").is_some() {
        "active"
    } else {
        "waiting"
    };
    let chat = save(
        records,
        &org,
        "chats",
        &chat,
        obj(json!({ "status": status, "closedAt": null, "lastMessageAt": iso(now_ms()), "lastMessage": notice })),
        &email,
    )
    .await?;
    Ok(Json(chat_answer(records, &org, chat).await?))
}

async fn chat_read(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let (email, _) = person(&state, &headers, &org).await?;
    let records = &state.records;
    let chat = live(records, &org, "chats", &id).await?;
    let chat = if number(&chat.values, "unread").unwrap_or(0.0) > 0.0 {
        save(
            records,
            &org,
            "chats",
            &chat,
            obj(json!({ "unread": 0 })),
            &email,
        )
        .await?
    } else {
        chat
    };
    Ok(Json(json!({ "chat": view(&chat) })))
}

fn chat_lines(chat: &RecordView, messages: &[RecordView]) -> (String, Vec<TranscriptLine>) {
    let visitor = text(&chat.values, "visitor").unwrap_or_else(|| "Visitor".into());
    let lines = messages
        .iter()
        .map(|m| TranscriptLine {
            who: match text(&m.values, "role").as_deref() {
                Some("visitor") => visitor.clone(),
                Some("system") => "System".into(),
                _ => text(&m.values, "author").unwrap_or_else(|| "Support".into()),
            },
            when: m.created_at.clone(),
            body: text(&m.values, "body").unwrap_or_else(|| "[attachment]".into()),
        })
        .collect();
    (visitor, lines)
}

async fn chat_escalate(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let (email, _) = person(&state, &headers, &org).await?;
    let records = &state.records;
    let chat = live(records, &org, "chats", &id).await?;
    if let Some(t) = text(&chat.values, "ticket") {
        return Err(ApiError::new(
            StatusCode::CONFLICT,
            format!("This chat already has a ticket ({t})."),
        ));
    }
    let messages = messages_of(records, &org, &id).await?;
    let (visitor, lines) = chat_lines(&chat, &messages);
    let no = text(&chat.values, "chatNo").unwrap_or_else(|| rules::ticket_no("CH", &chat.id));
    let transcript = rules::transcript_text(&format!("Chat {no}"), &[], &lines);
    let input = TicketInput {
        subject: format!("Chat {no} with {visitor}")
            .chars()
            .take(200)
            .collect(),
        customer: visitor,
        email: text(&chat.values, "email").unwrap_or_default(),
        phone: text(&chat.values, "phone").unwrap_or_default(),
        channel: Some("chat".into()),
        description: transcript.chars().take(10_000).collect(),
        assignee: text(&chat.values, "agent").unwrap_or_default(),
        ..TicketInput::default()
    };
    let ticket = open_ticket(records, &org, &input, &email).await?;
    let chat = save(
        records,
        &org,
        "chats",
        &chat,
        obj(json!({ "ticket": ticket.id })),
        &email,
    )
    .await?;
    let mut answer = chat_answer(records, &org, chat).await?;
    answer["ticket"] = view(&ticket);
    Ok((StatusCode::CREATED, Json(answer)))
}

async fn chat_transcript(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Response> {
    person(&state, &headers, &org).await?;
    let records = &state.records;
    let chat = live(records, &org, "chats", &id).await?;
    let messages = messages_of(records, &org, &id).await?;
    let (visitor, lines) = chat_lines(&chat, &messages);
    let no = text(&chat.values, "chatNo").unwrap_or_else(|| rules::ticket_no("CH", &chat.id));
    let header = vec![
        ("Chat".to_owned(), no.clone()),
        ("Visitor".to_owned(), visitor),
        (
            "Status".to_owned(),
            text(&chat.values, "status").unwrap_or_default(),
        ),
    ];
    Ok(text_file(
        &format!("support-{no}.txt"),
        rules::transcript_text("Support chat transcript", &header, &lines),
    ))
}

// ---------- FAQ submissions ----------

#[derive(Deserialize, Default)]
#[serde(default)]
struct QuestionInput {
    question: String,
    email: String,
    page: String,
}

async fn submit_question(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<QuestionInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let (email, _) = person(&state, &headers, &org).await?;
    let records = &state.records;
    check(rules::check_question(&input.question, &input.email))?;
    let mut v = obj(json!({ "question": input.question.trim(), "status": "new" }));
    if !input.email.trim().is_empty() {
        v.insert("email".into(), json!(input.email.trim().to_lowercase()));
    }
    if !input.page.trim().is_empty() {
        v.insert(
            "page".into(),
            json!(
                input
                    .page
                    .trim()
                    .chars()
                    .take(80)
                    .collect::<String>()
                    .to_lowercase()
            ),
        );
    }
    let made = create(records, &org, "faq-submissions", v, &email).await?;
    alert(
        records,
        &org,
        "faq-submitted",
        input.question.trim(),
        input.email.trim(),
        ("", ""),
        &email,
    )
    .await?;
    if !input.email.trim().is_empty() {
        queue(
            records,
            &org,
            json!({ "subject": "We received your question", "kind": "update", "channel": "email", "to": input.email.trim(),
                    "body": format!("Thanks! We will look into your question:\n\n{}", input.question.trim()) }),
            &email,
        )
        .await?;
    }
    Ok((
        StatusCode::CREATED,
        Json(
            json!({ "submission": view(&made), "message": "Thanks! We will look into your question." }),
        ),
    ))
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct FaqInput {
    question: String,
    answer: String,
    category: Option<String>,
    active: Option<bool>,
    sort_order: Option<f64>,
}

async fn convert_question(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<FaqInput>,
) -> ApiResult<Json<Value>> {
    let (email, _) = person(&state, &headers, &org).await?;
    let records = &state.records;
    let sub = live(records, &org, "faq-submissions", &id).await?;
    if text(&sub.values, "status").as_deref() == Some("converted") {
        return Err(ApiError::new(
            StatusCode::CONFLICT,
            "This question is already an FAQ.",
        ));
    }
    check(rules::check_faq(&input.question, &input.answer))?;
    let faq = create(
        records,
        &org,
        "faqs",
        obj(json!({
            "question": input.question.trim(), "answer": input.answer.trim(),
            "category": input.category.unwrap_or_else(|| "general".into()),
            "active": input.active.unwrap_or(true), "sortOrder": input.sort_order.unwrap_or(0.0),
        })),
        &email,
    )
    .await?;
    let sub = save(
        records,
        &org,
        "faq-submissions",
        &sub,
        obj(json!({ "status": "converted", "faq": faq.id })),
        &email,
    )
    .await?;
    Ok(Json(json!({ "submission": view(&sub), "faq": view(&faq) })))
}

async fn ignore_question(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let (email, _) = person(&state, &headers, &org).await?;
    let records = &state.records;
    let sub = live(records, &org, "faq-submissions", &id).await?;
    if text(&sub.values, "status").as_deref() == Some("converted") {
        return Err(ApiError::new(
            StatusCode::CONFLICT,
            "This question is already an FAQ.",
        ));
    }
    let sub = save(
        records,
        &org,
        "faq-submissions",
        &sub,
        obj(json!({ "status": "ignored" })),
        &email,
    )
    .await?;
    Ok(Json(json!({ "submission": view(&sub) })))
}

// ---------- reported problems ----------

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct ProblemInput {
    reporter: String,
    email: String,
    phone: String,
    category: String,
    message: String,
    screenshots: Vec<Value>,
    platform: Option<String>,
    app_version: String,
    device_os: String,
    device_model: String,
    source_screen: String,
    city: String,
}

pub async fn file_problem(
    records: &Records,
    org: &str,
    mut values: Values,
    category: &str,
    message: &str,
    screenshots: &[Value],
    email: &str,
) -> ApiResult<RecordView> {
    let s = settings(records, org).await?;
    let (label, keep) = rules::check_report(&s.problem, category, message, screenshots.len())
        .map_err(ApiError::invalid)?;
    let existing = records.all(org, "problems", &Map::new()).await?;
    let seq = rules::next_report_seq(
        existing
            .iter()
            .filter_map(|r| r.values.get("reportNo").and_then(Value::as_str)),
    );
    let no = rules::report_no(seq);
    values.insert("reportNo".into(), json!(no));
    values.insert("category".into(), json!(label));
    values.insert("message".into(), json!(message.trim()));
    values.insert("status".into(), json!("open"));
    values.insert("screenshots".into(), file_ids(&screenshots[..keep]));
    let made = create(records, org, "problems", values, email).await?;
    let who = text(&made.values, "reporter").unwrap_or_default();
    alert(
        records,
        org,
        "problem-reported",
        &format!("{no} {label}"),
        &format!("{who}: {}", message.trim()),
        ("problem", &made.id),
        email,
    )
    .await?;
    Ok(made)
}

async fn report_problem(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<ProblemInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let (email, _) = person(&state, &headers, &org).await?;
    let reporter = if input.reporter.trim().is_empty() {
        input.email.trim()
    } else {
        input.reporter.trim()
    };
    if reporter.is_empty() {
        return Err(field_error("reporter", "Say who reported it"));
    }
    let mut v = obj(
        json!({ "reporter": reporter, "platform": input.platform.unwrap_or_else(|| "web".into()) }),
    );
    for (k, val) in [
        ("email", &input.email),
        ("phone", &input.phone),
        ("appVersion", &input.app_version),
        ("deviceOs", &input.device_os),
        ("deviceModel", &input.device_model),
        ("sourceScreen", &input.source_screen),
        ("city", &input.city),
    ] {
        if !val.trim().is_empty() {
            v.insert(k.into(), json!(val.trim()));
        }
    }
    let made = file_problem(
        &state.records,
        &org,
        v,
        &input.category,
        &input.message,
        &input.screenshots,
        &email,
    )
    .await?;
    Ok((StatusCode::CREATED, Json(json!({ "problem": view(&made) }))))
}

// ---------- learnings ----------

fn learning_values(input: &LearningInput) -> Values {
    let mut v = obj(json!({
        "title": input.title.trim(), "description": input.description.trim(), "topic": input.topic.trim(),
        "language": input.language.clone().unwrap_or_else(|| "en".into()), "videoUrl": input.video_url.trim(),
        "durationSec": input.duration_sec.unwrap_or(0.0), "status": input.status.clone().unwrap_or_else(|| "draft".into()),
        "sortOrder": input.sort_order.unwrap_or(0.0),
    }));
    v.insert(
        "thumbnail".into(),
        match &input.thumbnail {
            Some(Value::String(id)) => json!({ "id": id }),
            Some(Value::Object(o)) => o.get("id").map_or(Value::Null, |id| json!({ "id": id })),
            _ => Value::Null,
        },
    );
    v
}

async fn create_learning(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<LearningInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let (email, _) = person(&state, &headers, &org).await?;
    let records = &state.records;
    let s = settings(records, &org).await?;
    check(rules::check_learning(&input, &s.learning, None))?;
    let mut v = learning_values(&input);
    for m in rules::METRICS {
        v.insert(m.into(), json!(0));
    }
    let made = create(records, &org, "learnings", v, &email).await?;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "learning": view(&made) })),
    ))
}

#[derive(Deserialize)]
struct LearningUpdate {
    #[serde(flatten)]
    input: LearningInput,
    version: i64,
}

async fn update_learning(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(body): Json<LearningUpdate>,
) -> ApiResult<Json<Value>> {
    let (email, _) = person(&state, &headers, &org).await?;
    let records = &state.records;
    let current = live(records, &org, "learnings", &id).await?;
    if current.version != body.version {
        return Err(ApiError::conflict(view(&current)));
    }
    let s = settings(records, &org).await?;
    let previous = text(&current.values, "videoUrl");
    check(rules::check_learning(
        &body.input,
        &s.learning,
        previous.as_deref(),
    ))?;
    let saved = save(
        records,
        &org,
        "learnings",
        &current,
        learning_values(&body.input),
        &email,
    )
    .await?;
    Ok(Json(json!({ "learning": view(&saved) })))
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct ActivityInput {
    kind: String,
    viewer: String,
    completed: Option<bool>,
    comment: String,
}

async fn learning_activity(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<ActivityInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let (email, _) = person(&state, &headers, &org).await?;
    let records = &state.records;
    let s = settings(records, &org).await?;
    rules::check_activity(&input.kind, &input.comment, &s.learning)
        .map_err(|m| field_error("kind", m))?;
    let viewer = if input.viewer.trim().is_empty() {
        email.clone()
    } else {
        input.viewer.trim().to_owned()
    };
    if !is_email(&viewer) {
        return Err(field_error("viewer", "Enter a valid email"));
    }
    let learning = live(records, &org, "learnings", &id).await?;
    let mut v = obj(
        json!({ "viewer": viewer, "learning": id, "kind": input.kind, "day": rules::day_at(now_ms(), s.utc_offset_minutes) }),
    );
    if let Some(c) = input.completed {
        v.insert("completed".into(), json!(c));
    }
    if input.kind == "comment" {
        v.insert("comment".into(), json!(input.comment.trim()));
    }
    let made = create(records, &org, "learning-activity", v, &email).await?;
    // The counter on the learning; another write in between is read again, up to three times.
    let metric = rules::metric_of(&input.kind).unwrap_or("views");
    let mut current = learning;
    for _ in 0..3 {
        let n = number(&current.values, metric).unwrap_or(0.0) + 1.0;
        let mut values = current.values.clone();
        values.insert(metric.into(), json!(n));
        match records
            .update(
                &org,
                "learnings",
                &id,
                &values,
                current.version,
                &Actor::person(&email),
            )
            .await?
        {
            Outcome::Conflict(fresh) => current = fresh,
            Outcome::Done(_) | Outcome::NotFound => break,
        }
    }
    Ok((
        StatusCode::CREATED,
        Json(json!({ "activity": view(&made) })),
    ))
}

async fn learning_insights(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<HashMap<String, String>>,
) -> ApiResult<Json<Value>> {
    person(&state, &headers, &org).await?;
    let records = &state.records;
    let days = rules::window(
        q.get("from").map_or("", String::as_str),
        q.get("to").map_or("", String::as_str),
    )
    .map_err(ApiError::bad_request)?;
    let topics: HashMap<String, String> = records
        .all(&org, "learning-topics", &Map::new())
        .await?
        .into_iter()
        .map(|t| (t.id.clone(), text(&t.values, "label").unwrap_or_default()))
        .collect();
    let only = q
        .get("learning")
        .map(|s| s.trim())
        .filter(|s| !s.is_empty());
    let all = records.all(&org, "learnings", &Map::new()).await?;
    if let Some(id) = only
        && !all.iter().any(|l| l.id == id)
    {
        return Err(ApiError::not_found("Learning not found"));
    }
    let learnings: Vec<LearningFacts> = all
        .iter()
        .filter(|l| only.is_none_or(|id| l.id == id))
        .map(|l| {
            let topic = text(&l.values, "topic").unwrap_or_default();
            LearningFacts {
                id: l.id.clone(),
                title: text(&l.values, "title").unwrap_or_default(),
                topic_label: topics.get(&topic).cloned().unwrap_or_else(|| topic.clone()),
                topic,
                language: text(&l.values, "language").unwrap_or_default(),
                status: text(&l.values, "status").unwrap_or_default(),
            }
        })
        .collect();
    let activity: Vec<Activity> = records
        .all(&org, "learning-activity", &Map::new())
        .await?
        .into_iter()
        .map(|a| Activity {
            learning: text(&a.values, "learning").unwrap_or_default(),
            kind: text(&a.values, "kind").unwrap_or_default(),
            day: text(&a.values, "day").unwrap_or_default(),
            viewer: text(&a.values, "viewer").unwrap_or_default(),
            completed: flag(&a.values, "completed"),
        })
        .collect();
    Ok(Json(rules::insights(&days, &learnings, &activity)))
}

// ---------- mail automation ----------

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RuleInput {
    reply_template: String,
    #[serde(default)]
    ai_enabled: bool,
    ticket_type: String,
    #[serde(default = "yes")]
    active: bool,
    sla_min_hours: f64,
    sla_max_hours: f64,
    version: i64,
}

fn yes() -> bool {
    true
}

async fn save_mail_rule(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<RuleInput>,
) -> ApiResult<Json<Value>> {
    let (email, manager) = person(&state, &headers, &org).await?;
    if !manager {
        return Err(ApiError::forbidden(
            "Only owners and admins change a mailbox's rule.",
        ));
    }
    let records = &state.records;
    let current = live(records, &org, "mailboxes", &id).await?;
    if current.version != input.version {
        return Err(ApiError::conflict(view(&current)));
    }
    let mut e = rules::check_mail_rule(
        &input.reply_template,
        input.sla_min_hours,
        input.sla_max_hours,
    );
    if !matches!(input.ticket_type.as_str(), "support" | "problem") {
        e.insert("ticketType".into(), "Choose one of the options.".into());
    }
    check(e)?;
    let saved = save(
        records,
        &org,
        "mailboxes",
        &current,
        obj(json!({
            "replyTemplate": input.reply_template.trim(), "aiEnabled": input.ai_enabled, "ticketType": input.ticket_type,
            "active": input.active, "slaMinHours": input.sla_min_hours, "slaMaxHours": input.sla_max_hours,
        })),
        &email,
    )
    .await?;
    Ok(Json(json!({ "mailbox": view(&saved) })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PreviewInput {
    #[serde(default)]
    mailbox: String,
    reply_template: String,
    sla_min_hours: f64,
    sla_max_hours: f64,
}

#[allow(clippy::cast_possible_truncation)]
fn hours(n: f64) -> i64 {
    n.round() as i64
}

async fn mail_preview(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<PreviewInput>,
) -> ApiResult<Json<Value>> {
    person(&state, &headers, &org).await?;
    let mailbox = if input.mailbox.trim().is_empty() {
        "support@example.com"
    } else {
        input.mailbox.trim()
    };
    let vars = rules::template_variables(
        mailbox,
        hours(input.sla_min_hours),
        hours(input.sla_max_hours),
        &rules::preview_context(),
    );
    Ok(Json(
        json!({ "text": rules::render_template(&input.reply_template, &vars), "byAi": false }),
    ))
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct InboundInput {
    pub mailbox: String,
    pub from_email: String,
    pub from_name: String,
    pub subject: String,
    pub body: String,
    pub thread_id: String,
}

/// An email that arrived in a support mailbox: the first one of a thread opens a ticket (or a problem report) and
/// is answered with the mailbox's reply; a later one on the same thread is added to that ticket.
pub async fn receive_mail(
    records: &Records,
    org: &str,
    input: &InboundInput,
    email: &str,
) -> ApiResult<Value> {
    let mut e = FieldErrors::new();
    if !is_email(input.from_email.trim()) {
        e.insert("fromEmail".into(), "Enter the sender's email".into());
    }
    if input.body.trim().is_empty() {
        e.insert("body".into(), "The email has no text".into());
    }
    check(e)?;
    let mailbox = records
        .all(org, "mailboxes", &Map::new())
        .await?
        .into_iter()
        .find(|m| {
            text(&m.values, "mailbox").is_some_and(|x| x.eq_ignore_ascii_case(input.mailbox.trim()))
        })
        .ok_or_else(|| ApiError::not_found("No support mailbox has that address"))?;
    if flag(&mailbox.values, "active") == Some(false) {
        return Ok(json!({ "skipped": "This mailbox is paused." }));
    }
    let thread = input.thread_id.trim();
    if !thread.is_empty() {
        let mut m = Map::new();
        m.insert("threadId".into(), json!(thread));
        let seen =
            records.all(org, "outbox", &m).await?.into_iter().find(|o| {
                text(&o.values, "ticket").is_some() || text(&o.values, "problem").is_some()
            });
        if let Some(earlier) = seen {
            if let Some(t) = text(&earlier.values, "ticket")
                && let Some(ticket) = records
                    .get(org, "tickets", &t)
                    .await?
                    .filter(|r| r.deleted_at.is_none())
            {
                let author = if input.from_name.trim().is_empty() {
                    input.from_email.trim()
                } else {
                    input.from_name.trim()
                };
                let saved = add_reply(
                    records,
                    org,
                    &ticket,
                    "customer",
                    author,
                    &input.body,
                    &[],
                    email,
                )
                .await?;
                return Ok(json!({ "ticket": view(&saved), "threaded": true }));
            }
            return Ok(json!({ "skipped": "This thread was answered already.", "threaded": true }));
        }
    }
    let subject = if input.subject.trim().is_empty() {
        "Email to support".to_owned()
    } else {
        input.subject.trim().chars().take(200).collect()
    };
    let sender = input.from_name.trim().to_owned();
    let (no, link): (String, (&str, String)) = if text(&mailbox.values, "ticketType").as_deref()
        == Some("problem")
    {
        let s = settings(records, org).await?;
        let category = s
            .problem
            .categories
            .iter()
            .find(|c| c.active)
            .map(|c| c.label.clone())
            .unwrap_or_default();
        let mut v = obj(
            json!({ "reporter": if sender.is_empty() { input.from_email.trim() } else { sender.as_str() }, "email": input.from_email.trim(), "platform": "email", "sourceScreen": subject }),
        );
        v.retain(|_, x| !x.is_null());
        let made = file_problem(records, org, v, &category, &input.body, &[], email).await?;
        (
            text(&made.values, "reportNo").unwrap_or_default(),
            ("problem", made.id),
        )
    } else {
        let t = TicketInput {
            subject: subject.clone(),
            customer: sender.clone(),
            email: input.from_email.trim().to_owned(),
            channel: Some("email".into()),
            description: input.body.trim().chars().take(10_000).collect(),
            ..TicketInput::default()
        };
        let made = open_ticket(records, org, &t, email).await?;
        (
            text(&made.values, "ticketNo").unwrap_or_default(),
            ("ticket", made.id),
        )
    };
    let address = text(&mailbox.values, "mailbox").unwrap_or_default();
    let min = number(&mailbox.values, "slaMinHours").map_or(24, hours);
    let max = number(&mailbox.values, "slaMaxHours").map_or(48, hours);
    let ctx = ReplyContext {
        ticket_no: no.clone(),
        sender_name: sender.clone(),
        sender_email: input.from_email.trim().to_owned(),
        subject: subject.clone(),
    };
    let template = text(&mailbox.values, "replyTemplate").unwrap_or_default();
    let reply = rules::render_template(
        &template,
        &rules::template_variables(&address, min, max, &ctx),
    );
    let mut out = json!({
        "subject": format!("Re: {subject}"), "kind": "auto-reply", "channel": "email", "to": input.from_email.trim(),
        "body": reply, "mailbox": mailbox.id, "fromEmail": input.from_email.trim(), "ticketNo": no, "byAi": false,
    });
    out[link.0] = json!(link.1);
    if !sender.is_empty() {
        out["fromName"] = json!(sender);
    }
    if !thread.is_empty() {
        out["threadId"] = json!(thread);
    }
    let queued = queue(records, org, out, email).await?;
    save(
        records,
        org,
        "mailboxes",
        &mailbox,
        obj(json!({ "lastReceivedAt": iso(now_ms()) })),
        email,
    )
    .await?;
    Ok(json!({ "reply": view(&queued), "reference": no, link.0: link.1 }))
}

async fn mail_inbound(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<InboundInput>,
) -> ApiResult<Json<Value>> {
    let (email, _) = person(&state, &headers, &org).await?;
    Ok(Json(
        receive_mail(&state.records, &org, &input, &email).await?,
    ))
}
