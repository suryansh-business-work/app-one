//! Campaigns: one message to a list of up to 10 000 people, each with their own values from the list, now, at a set
//! time, or again every so many days. A person writes it like any message ([`compose`]), checks it, and starts it; a
//! schedule then writes the messages in batches through the outbox, so opt-outs, pauses, limits and costs hold for
//! every person alone. It can be paused, resumed and cancelled, and nobody gets a run's message twice.

use crate::compose::{self, Columns, Compose, Written};
use crate::roster::{self, Person};
use crate::rules::{self, number, text};
use crate::{logs, outbox, routes, secrets};
use axum::http::StatusCode;
use mongodb::bson::{Bson, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::{Actor, Outcome, RecordView, Records};
use portal_engine::values::FieldErrors;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;
use std::time::{Duration, Instant};

pub const MODULE: &str = "campaigns";
/// More people than one message may go to needs an owner or admin, like the sending rules do.
const BIG: usize = compose::PEOPLE_MAX;
const REPEAT_MAX: i64 = 90;
/// How long one round of the schedule, or the first batch of a start, writes messages.
const ROUND: Duration = Duration::from_secs(20);
const FIRST: Duration = Duration::from_secs(if cfg!(test) { 60 } else { 4 });
/// After how many people a sender looks whether someone paused the campaign.
const LOOK_AGAIN: usize = 25;
/// How many people and lines an answer names.
const SOME: usize = 20;
const NO_CODES: &str = "A sign-in code goes to one person, never to a list";

#[derive(Debug, Default, Deserialize, portal_engine::mcp::schemars::JsonSchema)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
#[schemars(crate = "portal_engine::mcp::schemars")]
pub struct Draft {
    /// What the team calls it; nobody who gets it sees it.
    pub name: String,
    /// The message. `to` and `sendAt` in it are not used. `{{city}}` in its texts or values takes the column `city` of
    /// the list; a template's variable without a value takes the column of the same name. Its category is marketing
    /// unless a category or a template says otherwise.
    pub message: Compose,
    /// The people: addresses or numbers by lines or commas, or a CSV whose first line names the columns. Empty keeps
    /// the people who are there.
    pub people: String,
    /// true adds `people` to those who are there; false puts them in their place.
    pub add_people: bool,
    /// When it starts (RFC 3339); empty to start it by hand.
    pub send_at: String,
    /// Sends it again every so many days (1 to 90); 0 for once.
    pub repeat_days: i64,
}

fn missing() -> ApiError {
    ApiError::not_found("This campaign no longer exists.")
}

async fn get(records: &Records, org: &str, id: &str) -> ApiResult<RecordView> {
    records
        .get(org, MODULE, id)
        .await?
        .filter(|r| r.deleted_at.is_none())
        .ok_or_else(missing)
}

fn status(r: &RecordView) -> String {
    text(&r.values, "status")
}

#[allow(clippy::cast_possible_truncation)]
fn whole(r: &RecordView, key: &str) -> i64 {
    number(&r.values, key).unwrap_or(0.0) as i64
}

/// What the campaign sends. One without a readable message still says its channel, so that its page can tell what is
/// missing.
fn message_of(r: &RecordView) -> Compose {
    serde_json::from_str(&text(&r.values, "message")).unwrap_or_else(|_| Compose {
        channel: text(&r.values, "channel"),
        category: text(&r.values, "category"),
        ..Compose::default()
    })
}

/// Saves a change of a campaign as it was read.
async fn put(
    records: &Records,
    org: &str,
    r: &RecordView,
    change: Value,
    actor: &Actor,
) -> ApiResult<RecordView> {
    let mut values = r.values.clone();
    values.extend(change.as_object().cloned().unwrap_or_default());
    match records
        .update(org, MODULE, &r.id, &values, r.version, actor)
        .await?
    {
        Outcome::Done(r) => Ok(r),
        Outcome::Conflict(now) => Err(ApiError::conflict(now.json())),
        Outcome::NotFound => Err(missing()),
    }
}

// ---- Writing one ----

/// A draft's own fields, checked. Its message is checked by [`check`], so half a campaign can be kept.
async fn fields(
    records: &Records,
    org: &str,
    d: &Draft,
) -> ApiResult<(Map<String, Value>, Compose)> {
    let mut b = d.message.clone();
    b.to.clear();
    b.send_at.clear();
    if b.category.trim().is_empty() {
        "marketing".clone_into(&mut b.category);
    }
    let mut errors = FieldErrors::new();
    let mut wrong = |key: &str, why: &str| {
        errors
            .entry(key.to_owned())
            .or_insert_with(|| why.to_owned());
    };
    let name = d.name.trim();
    if name.is_empty() || name.chars().count() > 120 {
        wrong("name", "Give it a name of at most 120 characters");
    }
    if !(0..=REPEAT_MAX).contains(&d.repeat_days) {
        wrong("repeatDays", "0 to 90 days");
    }
    for (key, v) in [("cc", &b.cc), ("bcc", &b.bcc)] {
        if !v.trim().is_empty() {
            wrong(key, "Copies go with an email to one person");
        }
    }
    let send_at = compose::moment(&d.send_at, routes::now_ms()).unwrap_or_else(|why| {
        wrong("sendAt", &why);
        None
    });
    let w = compose::write(records, org, &b, Some(&Columns::new())).await?;
    let category = text(&w.values, "category");
    if category == "authentication" {
        wrong("category", NO_CODES);
    }
    if !errors.is_empty() {
        return Err(ApiError::invalid(errors));
    }
    let message = serde_json::to_string(&b).map_err(|e| ApiError::internal(&e))?;
    let values = json!({
        "name": name, "channel": b.channel, "message": message, "template": text(&w.values, "template"),
        "category": category, "sendAt": send_at, "repeatDays": d.repeat_days,
    });
    Ok((values.as_object().cloned().unwrap_or_default(), b))
}

/// Reads the people typed or pasted, or says why they cannot be used.
fn list_of(channel: &str, raw: &str) -> ApiResult<roster::Roster> {
    let list = roster::read(channel, raw);
    let why = if !raw.trim().is_empty() && list.people.is_empty() {
        format!("Nobody in this list can be written to by {channel}")
    } else if list.people.len() > roster::PEOPLE_MAX {
        format!("At most {} people in one campaign", roster::PEOPLE_MAX)
    } else {
        return Ok(list);
    };
    Err(routes::invalid(&[("people", why)]))
}

/// The campaign that is changed, when it still can be.
async fn editable(
    records: &Records,
    org: &str,
    id: &str,
    version: Option<i64>,
) -> ApiResult<RecordView> {
    let r = get(records, org, id).await?;
    if version.is_some_and(|v| v != r.version) {
        return Err(ApiError::conflict(r.json()));
    }
    if matches!(status(&r).as_str(), "draft" | "scheduled") {
        return Ok(r);
    }
    Err(routes::refuse(
        "This campaign has started. Copy it to change it.",
    ))
}

/// Saves a campaign: a new draft, or (`id`, with the version that was read) one that has not started yet.
pub async fn save(
    records: &Records,
    org: &str,
    id: Option<(&str, Option<i64>)>,
    d: &Draft,
    actor: &Actor,
) -> ApiResult<Value> {
    let current = match id {
        None => None,
        Some((id, version)) => Some(editable(records, org, id, version).await?),
    };
    let (mut values, b) = fields(records, org, d).await?;
    let list = list_of(&b.channel, &d.people)?;
    let brings = !list.people.is_empty();
    let before = current.as_ref().map_or(0, |r| whole(r, "people"));
    let wrong = |key: &str, why: String| Err(routes::invalid(&[(key, why)]));
    if let Some(r) = &current {
        let moved = text(&r.values, "channel") != b.channel;
        if moved && before > 0 && (!brings || d.add_people) {
            return wrong(
                "people",
                "These people are for another channel. Give a new list".into(),
            );
        }
        if status(r) == "scheduled" && values["sendAt"].is_null() {
            return wrong(
                "sendAt",
                "It is planned: choose when it goes, or cancel it".into(),
            );
        }
    }
    let there = if d.add_people { before } else { 0 };
    if list.people.len() + usize::try_from(there).unwrap_or(0) > roster::PEOPLE_MAX {
        return wrong(
            "people",
            format!("At most {} people in one campaign", roster::PEOPLE_MAX),
        );
    }
    let saved = if let Some(r) = current {
        put(records, org, &r, Value::Object(values), actor).await?
    } else {
        for (key, v) in [
            ("status", json!("draft")),
            ("people", json!(0)),
            ("run", json!(0)),
        ] {
            values.insert(key.into(), v);
        }
        records.create(org, MODULE, &values, None, actor).await?
    };
    let mut twice = list.twice;
    if brings {
        twice += roster::save(records, org, &saved.id, &b.channel, &list, d.add_people).await?;
        count_people(records, org, &saved, actor).await?;
    }
    let mut out = detail(records, org, &saved.id).await?;
    out["list"] = json!({
        "read": list.people.len(), "duplicates": twice, "wrongCount": list.wrong.len(),
        "wrong": list.wrong.iter().take(SOME).collect::<Vec<_>>(),
    });
    Ok(out)
}

async fn count_people(
    records: &Records,
    org: &str,
    r: &RecordView,
    actor: &Actor,
) -> ApiResult<()> {
    let total = roster::left(records, org, &r.id, i64::MAX).await?;
    if i64::try_from(total).unwrap_or(i64::MAX) != whole(r, "people") {
        put(records, org, r, json!({ "people": total }), actor).await?;
    }
    Ok(())
}

/// A new draft with the same message and people.
async fn copy(records: &Records, org: &str, id: &str, actor: &Actor) -> ApiResult<Value> {
    let r = get(records, org, id).await?;
    let mut values = r.values.clone();
    let name: String = text(&values, "name").chars().take(110).collect();
    for (key, v) in [
        ("name", json!(format!("{name} (copy)"))),
        ("status", json!("draft")),
        ("run", json!(0)),
        ("error", json!("")),
        ("sendAt", Value::Null),
        ("startedAt", Value::Null),
        ("finishedAt", Value::Null),
    ] {
        values.insert(key.into(), v);
    }
    let made = records.create(org, MODULE, &values, None, actor).await?;
    let people = roster::Roster {
        people: roster::everyone(records, org, id).await?,
        ..roster::Roster::default()
    };
    let channel = text(&values, "channel");
    roster::save(records, org, &made.id, &channel, &people, false).await?;
    detail(records, org, &made.id).await
}

/// Deletes a campaign that sends nothing any more, with its list. Its messages stay in the log.
pub async fn delete(
    records: &Records,
    org: &str,
    id: &str,
    version: Option<i64>,
    actor: &Actor,
) -> ApiResult<Value> {
    let r = get(records, org, id).await?;
    let stopping = status(&r) == "cancelled" && text(&r.values, "finishedAt").is_empty();
    if stopping || matches!(status(&r).as_str(), "scheduled" | "sending") {
        return Err(routes::refuse("Cancel it before you delete it."));
    }
    match records
        .set_deleted(org, MODULE, id, true, version, actor)
        .await?
    {
        Outcome::Done(_) => {}
        Outcome::Conflict(now) => return Err(ApiError::conflict(now.json())),
        Outcome::NotFound => return Err(missing()),
    }
    roster::remove(records, org, id).await?;
    Ok(json!({ "deleted": true }))
}

// ---- Reading ----

/// The messages of one campaign: how many have each status, and what they cost.
#[derive(Default)]
struct Counts {
    by: BTreeMap<String, i64>,
    cost: f64,
}

fn number_of(b: &Bson) -> Option<f64> {
    b.as_f64().or_else(|| b.as_i32().map(f64::from))
}

async fn counted(
    records: &Records,
    org: &str,
    id: Option<&str>,
) -> ApiResult<BTreeMap<String, Counts>> {
    let of = id.map_or(doc! { "$type": "string" }, |id| doc! { "$eq": id });
    let mut groups = records
        .coll("messages")
        .aggregate([
            doc! { "$match": { "orgId": org, "values.campaign": of, "deletedAt": Bson::Null } },
            doc! { "$group": {
                "_id": { "campaign": "$values.campaign", "status": "$values.status" },
                "n": { "$sum": 1_i64 }, "cost": { "$sum": { "$toDouble": "$values.cost" } },
            } },
        ])
        .await?;
    let mut out: BTreeMap<String, Counts> = BTreeMap::new();
    while groups.advance().await? {
        let g: Document = groups.deserialize_current()?;
        let key = g.get_document("_id").cloned().unwrap_or_default();
        let campaign = key.get_str("campaign").unwrap_or_default();
        let one = out.entry(campaign.to_owned()).or_default();
        let status = secrets::told(key.get_str("status").unwrap_or_default());
        *one.by.entry(status.to_owned()).or_default() += g.get_i64("n").unwrap_or(0);
        one.cost += g.get("cost").and_then(number_of).unwrap_or(0.0);
    }
    Ok(out)
}

/// A campaign as the pages read it, without its message.
fn view(r: &RecordView, counts: Option<&Counts>) -> Value {
    let mut values = r.values.clone();
    values.remove("message");
    let cost = counts.map_or(0.0, |c| c.cost);
    json!({
        "id": r.id, "version": r.version, "values": values, "createdBy": r.created_by, "createdAt": r.created_at,
        "updatedAt": r.updated_at, "counts": counts.map(|c| c.by.clone()).unwrap_or_default(),
        "cost": (cost * 100.0).round() / 100.0,
    })
}

/// Every campaign with how far it is, the newest first.
pub async fn list(records: &Records, org: &str) -> ApiResult<Value> {
    let counts = counted(records, org, None).await?;
    let all = records.all(org, MODULE, &Map::new()).await?;
    let items: Vec<Value> = all
        .iter()
        .rev()
        .map(|r| view(r, counts.get(&r.id)))
        .collect();
    Ok(json!({ "items": items }))
}

/// One campaign: its message, the first people of its list with the columns, and how far it is.
pub async fn detail(records: &Records, org: &str, id: &str) -> ApiResult<Value> {
    let r = get(records, org, id).await?;
    let people = roster::everyone(records, org, id).await?;
    let counts = counted(records, org, Some(id)).await?;
    let run = whole(&r, "run");
    let mut out = view(&r, counts.get(id));
    out["message"] = json!(message_of(&r));
    out["people"] = json!({
        "total": people.len(), "left": roster::left(records, org, id, run).await?,
        "columns": roster::columns(&people), "some": people.iter().take(SOME).collect::<Vec<_>>(),
    });
    Ok(out)
}

// ---- Before it goes ----

struct Look {
    errors: FieldErrors,
    answer: Value,
}

fn names<'a>(people: impl Iterator<Item = &'a Person>) -> Vec<&'a str> {
    people.take(SOME).map(|p| p.to.as_str()).collect()
}

/// Goes through the whole list: who is reached, who opted out, who has no value for something the message uses.
async fn look(records: &Records, org: &str, r: &RecordView) -> ApiResult<Look> {
    let b = message_of(r);
    let nobody = Columns::new();
    let people = roster::everyone(records, org, &r.id).await?;
    let needs = compose::write(records, org, &b, Some(&nobody)).await?.open;
    let complete = |p: &Person| needs.iter().all(|k| p.values.contains_key(k));
    let sample = people
        .iter()
        .find(|p| complete(p))
        .or_else(|| people.first());
    let shown = sample.map_or(&nobody, |p| &p.values);
    let mut w = compose::write(records, org, &b, Some(shown)).await?;
    if !w.open.is_empty() {
        w.errors.remove("vars");
    }
    let columns = roster::columns(&people);
    let unknown: Vec<&str> = needs
        .iter()
        .map(String::as_str)
        .filter(|k| !columns.contains_key(k))
        .collect();
    if people.is_empty() {
        let why = "Add the people it goes to";
        w.errors.insert("people".into(), why.into());
    } else if !unknown.is_empty() {
        let names = unknown.join(", ");
        let why = format!("No value and no column of the list for {names}");
        w.errors.insert("vars".into(), why);
    }
    let category = text(&w.values, "category");
    if category == "authentication" {
        w.errors.insert("category".into(), NO_CODES.into());
    }
    let changes = routes::changes(records, org).await?;
    let blocked = |p: &Person| rules::blocked(&changes, &b.channel, &p.to, &category);
    let (out, wanted): (Vec<&Person>, Vec<&Person>) = people.iter().partition(|p| blocked(p));
    let without: Vec<&Person> = wanted.iter().copied().filter(|p| !complete(p)).collect();
    let reach = i64::try_from(wanted.len() - without.len()).unwrap_or(i64::MAX);
    let mut warnings = w.warnings;
    warnings.retain(|w| !w.starts_with("No value for"));
    let outlook =
        compose::outlook(records, org, &b.channel, &category, reach, &mut warnings).await?;
    if !without.is_empty() && unknown.is_empty() {
        warnings.push(format!(
            "{} of the people have no value for something the message uses and are skipped.",
            without.len()
        ));
    }
    Ok(Look {
        answer: json!({
            "ready": w.errors.is_empty(), "errors": w.errors, "warnings": warnings, "people": people.len(),
            "reach": reach, "optedOut": { "count": out.len(), "some": names(out.into_iter()) },
            "missing": { "count": without.len(), "some": names(without.into_iter()) }, "uses": needs,
            "category": category, "cost": outlook.cost, "room": outlook.room, "days": outlook.days,
            "needsAdmin": people.len() > BIG, "preview": w.preview, "sample": sample,
        }),
        errors: w.errors,
    })
}

/// What would happen if it started now. Nothing is saved or sent.
pub async fn check(records: &Records, org: &str, id: &str) -> ApiResult<Value> {
    let r = get(records, org, id).await?;
    Ok(look(records, org, &r).await?.answer)
}

fn no_value(open: &[String]) -> String {
    format!("No value for {}", open.join(", "))
}

/// Sends what one person of the list would get to another address or number, as a test.
pub async fn test(
    records: &Records,
    org: &str,
    id: &str,
    to: &str,
    actor: &Actor,
) -> ApiResult<Value> {
    let r = get(records, org, id).await?;
    let b = message_of(&r);
    if compose::person_key(&b.channel, to).is_none() {
        let why = if b.channel == "email" {
            rules::TEST_REFUSED
        } else {
            "Enter one number with its country code, for example +91 98765 43210"
        };
        return Err(routes::invalid(&[("to", why.to_owned())]));
    }
    let nobody = Columns::new();
    let needs = compose::write(records, org, &b, Some(&nobody)).await?.open;
    let people = roster::everyone(records, org, id).await?;
    let sample = people
        .iter()
        .find(|p| needs.iter().all(|k| p.values.contains_key(k)))
        .map_or(&nobody, |p| &p.values);
    let mut w = compose::write(records, org, &b, Some(sample)).await?;
    if !w.open.is_empty() {
        w.errors.insert("vars".into(), no_value(&w.open));
    }
    if !w.errors.is_empty() {
        return Err(ApiError::invalid(w.errors));
    }
    let mut values = w.values;
    if b.channel == "email" {
        let subject = format!("[Test] {}", text(&values, "subject"));
        values.insert("subject".into(), json!(subject));
    }
    for (key, v) in [
        ("recipient", to.trim()),
        ("status", "queued"),
        ("origin", "test"),
    ] {
        values.insert(key.into(), json!(v));
    }
    let made = outbox::create(records, org, values, actor).await?;
    let status = text(&made.values, "status");
    Ok(json!({
        "id": made.id, "status": secrets::told(&status), "error": text(&made.values, "error"),
    }))
}

// ---- Starting and stopping ----

fn guard_size(r: &RecordView, boss: bool) -> ApiResult<()> {
    if boss || usize::try_from(whole(r, "people")).unwrap_or(0) <= BIG {
        return Ok(());
    }
    Err(ApiError::forbidden(format!(
        "Only an owner or admin starts a campaign to more than {BIG} people."
    )))
}

/// Starts a run: from here the schedule writes to everyone on the list. The first batch goes at once.
async fn begin(
    records: &Records,
    org: &str,
    r: &RecordView,
    until: Instant,
    actor: &Actor,
) -> ApiResult<()> {
    let change = json!({
        "status": "sending", "run": whole(r, "run") + 1, "startedAt": rules::iso(routes::now_ms()),
        "finishedAt": Value::Null, "error": "",
    });
    put(records, org, r, change, actor).await?;
    work(records, org, &r.id, until).await
}

fn later(r: &RecordView) -> bool {
    rules::millis(&text(&r.values, "sendAt")).is_some_and(|at| at > routes::now_ms())
}

/// Starts a draft: now, or at its moment.
async fn start(
    records: &Records,
    org: &str,
    id: &str,
    boss: bool,
    actor: &Actor,
) -> ApiResult<Value> {
    let r = get(records, org, id).await?;
    if status(&r) != "draft" {
        return Err(routes::refuse("Only a draft can be started."));
    }
    guard_size(&r, boss)?;
    let mut errors = look(records, org, &r).await?.errors;
    if !later(&r) && !text(&r.values, "sendAt").is_empty() {
        let why = "This moment has passed. Choose another one, or none to send it now";
        errors.insert("sendAt".into(), why.into());
    }
    if !errors.is_empty() {
        return Err(ApiError::invalid(errors));
    }
    if later(&r) {
        put(records, org, &r, json!({ "status": "scheduled" }), actor).await?;
    } else {
        begin(records, org, &r, Instant::now() + FIRST, actor).await?;
    }
    detail(records, org, id).await
}

async fn pause(records: &Records, org: &str, id: &str, actor: &Actor) -> ApiResult<Value> {
    let r = get(records, org, id).await?;
    if !matches!(status(&r).as_str(), "scheduled" | "sending") {
        return Err(routes::refuse(
            "Only a planned or running campaign can be paused.",
        ));
    }
    put(records, org, &r, json!({ "status": "paused" }), actor).await?;
    detail(records, org, id).await
}

/// Goes on where a paused campaign stopped: with the people left, at its moment, or with its next run.
async fn resume(
    records: &Records,
    org: &str,
    id: &str,
    boss: bool,
    actor: &Actor,
) -> ApiResult<Value> {
    let r = get(records, org, id).await?;
    if status(&r) != "paused" {
        return Err(routes::refuse("Only a paused campaign can go on."));
    }
    guard_size(&r, boss)?;
    let until = Instant::now() + FIRST;
    let run = whole(&r, "run");
    let halfway = run > 0 && roster::left(records, org, id, run).await? > 0;
    if halfway || later(&r) {
        let status = if halfway { "sending" } else { "scheduled" };
        let change = json!({ "status": status, "error": "" });
        put(records, org, &r, change, actor).await?;
        work(records, org, id, until).await?;
    } else {
        begin(records, org, &r, until, actor).await?;
    }
    detail(records, org, id).await
}

/// Stops a campaign for good, also its messages that did not go out yet.
async fn cancel(records: &Records, org: &str, id: &str, actor: &Actor) -> ApiResult<Value> {
    let r = get(records, org, id).await?;
    if !matches!(status(&r).as_str(), "scheduled" | "sending" | "paused") {
        return Err(routes::refuse(
            "Only a planned, running or paused campaign can be cancelled.",
        ));
    }
    let change = json!({ "status": "cancelled", "finishedAt": Value::Null });
    put(records, org, &r, change, actor).await?;
    stop_waiting(records, org, id, Instant::now() + FIRST, actor).await?;
    detail(records, org, id).await
}

/// Cancels the messages of a cancelled campaign that still wait; it is finished when none is left.
async fn stop_waiting(
    records: &Records,
    org: &str,
    id: &str,
    until: Instant,
    actor: &Actor,
) -> ApiResult<()> {
    let filter = doc! {
        "orgId": org, "deletedAt": Bson::Null, "values.campaign": id,
        "values.status": { "$in": ["held", "queued", secrets::SENDING] },
    };
    let mut rows = records.coll("messages").find(filter).await?;
    while rows.advance().await? {
        if Instant::now() >= until {
            return Ok(());
        }
        let m = RecordView::from_doc(&rows.deserialize_current()?);
        outbox::cancel(records, org, &m, actor).await?;
    }
    let r = get(records, org, id).await?;
    let change = json!({ "finishedAt": rules::iso(routes::now_ms()) });
    put(records, org, &r, change, actor).await?;
    Ok(())
}

/// Sends the failed messages of a campaign again, at most [`logs::BATCH`] at a time.
async fn retry(records: &Records, org: &str, id: &str, actor: &Actor) -> ApiResult<Value> {
    get(records, org, id).await?;
    let filter = doc! { "orgId": org, "deletedAt": Bson::Null, "values.campaign": id, "values.status": "failed" };
    let mut rows = records
        .coll("messages")
        .find(filter.clone())
        .sort(doc! { "updatedAt": 1, "_id": 1 })
        .limit(i64::try_from(logs::BATCH).unwrap_or(200))
        .await?;
    let mut ids = Vec::new();
    while rows.advance().await? {
        ids.push(RecordView::from_doc(&rows.deserialize_current()?).id);
    }
    if ids.is_empty() {
        return Err(routes::refuse("No message of this campaign failed."));
    }
    let done = logs::retry(records, org, &ids, actor).await?;
    let mut out = detail(records, org, id).await?;
    let left = records.coll("messages").count_documents(filter).await?;
    out["retried"] = json!({
        "queued": done["queued"], "held": done["held"], "refused": done["refused"], "left": left,
    });
    Ok(out)
}

/// What a person does with a campaign, by the name of the action. `boss`: an owner or admin asks.
pub async fn act(
    records: &Records,
    org: &str,
    id: &str,
    action: &str,
    boss: bool,
    actor: &Actor,
) -> ApiResult<Value> {
    match action {
        "start" => start(records, org, id, boss, actor).await,
        "pause" => pause(records, org, id, actor).await,
        "resume" => resume(records, org, id, boss, actor).await,
        "cancel" => cancel(records, org, id, actor).await,
        "retry" => retry(records, org, id, actor).await,
        "copy" => copy(records, org, id, actor).await,
        _ => Err(ApiError::not_found(
            "A campaign can start, pause, resume, cancel, retry or copy.",
        )),
    }
}

// ---- The schedule ----

/// Writes one person's message, once per run however often it is tried. Answers why nobody can be written to, when
/// the message itself is wrong.
async fn write_to(
    records: &Records,
    org: &str,
    r: &RecordView,
    n: i64,
    p: &Person,
    actor: &Actor,
) -> ApiResult<Option<String>> {
    let source = format!("communications.campaigns:{}:{}:{n}", r.id, whole(r, "run"));
    let known = records.find_by_source(org, "messages", &source).await?;
    if known.is_some() {
        return Ok(None);
    }
    let w: Written = match compose::write(records, org, &message_of(r), Some(&p.values)).await {
        Ok(w) => w,
        Err(e) if e.status.is_client_error() => return Ok(Some(e.message)),
        Err(e) => return Err(e),
    };
    let own = |key: &str| key == "vars" && !w.open.is_empty();
    if let Some((_, why)) = w.errors.iter().find(|(k, _)| !own(k)) {
        return Ok(Some(why.clone()));
    }
    let mut values = w.values;
    let (status, error) = if w.open.is_empty() {
        ("queued", String::new())
    } else {
        ("skipped", no_value(&w.open))
    };
    for (key, v) in [
        ("recipient", p.to.as_str()),
        ("campaign", r.id.as_str()),
        ("origin", "campaign"),
        ("status", status),
        ("error", error.as_str()),
    ] {
        values.insert(key.into(), json!(v));
    }
    outbox::prepare(records, org, None, &mut values).await?;
    records
        .create(org, "messages", &values, Some(source), actor)
        .await?;
    Ok(None)
}

/// Writes messages of a running campaign until the list ends, someone stops it or the time is over.
async fn work(records: &Records, org: &str, id: &str, until: Instant) -> ApiResult<()> {
    let actor = Actor::person("campaigns@communications");
    loop {
        let r = get(records, org, id).await?;
        if status(&r) != "sending" {
            return Ok(());
        }
        let run = whole(&r, "run");
        for _ in 0..LOOK_AGAIN {
            if Instant::now() >= until {
                return Ok(());
            }
            let Some((n, p)) = roster::take(records, org, id, run).await? else {
                // Another sender may still be writing to the last ones.
                if roster::left(records, org, id, run).await? == 0 {
                    finish(records, org, &r, &actor).await?;
                }
                return Ok(());
            };
            let told = write_to(records, org, &r, n, &p, &actor).await;
            let done = matches!(told, Ok(None)).then_some(run);
            roster::put_back(records, id, n, done).await?;
            if let Some(why) = told? {
                let change = json!({ "status": "paused", "error": why });
                return unless_changed(put(records, org, &r, change, &actor).await);
            }
        }
    }
}

/// Somebody else changed the campaign at the same moment: what they did holds.
fn unless_changed(done: ApiResult<RecordView>) -> ApiResult<()> {
    match done {
        Err(e) if e.status != StatusCode::CONFLICT => Err(e),
        _ => Ok(()),
    }
}

/// The run is over: the next one is planned, or the campaign is done.
async fn finish(records: &Records, org: &str, r: &RecordView, actor: &Actor) -> ApiResult<()> {
    let now = routes::now_ms();
    let mut change = json!({ "status": "sent", "finishedAt": rules::iso(now) });
    let days = whole(r, "repeatDays");
    if days > 0 {
        let from = rules::millis(&text(&r.values, "sendAt"))
            .or_else(|| rules::millis(&text(&r.values, "startedAt")))
            .unwrap_or(now);
        change["status"] = json!("scheduled");
        change["sendAt"] = json!(rules::iso(next_run(from, days, now)));
    }
    unless_changed(put(records, org, r, change, actor).await)
}

/// The first moment after `now` that is a whole number of periods after `from`.
fn next_run(from: i64, days: i64, now: i64) -> i64 {
    let period = days * rules::DAY_MS;
    from + period * ((now - from).div_euclid(period) + 1).max(1)
}

/// One round for an organization: starts what is due, writes messages, and finishes what was cancelled.
pub async fn round(records: &Records, org: &str) -> ApiResult<()> {
    let until = Instant::now() + ROUND;
    let actor = Actor::person("campaigns@communications");
    let filter = doc! {
        "orgId": org, "deletedAt": Bson::Null,
        "$or": [
            { "values.status": "sending" },
            { "values.status": "scheduled", "values.sendAt": { "$lte": rules::iso(routes::now_ms()) } },
            { "values.status": "cancelled", "values.finishedAt": Bson::Null },
        ],
    };
    let mut rows = records
        .coll(MODULE)
        .find(filter)
        .sort(doc! { "updatedAt": 1, "_id": 1 })
        .await?;
    let mut due = Vec::new();
    while rows.advance().await? {
        due.push(RecordView::from_doc(&rows.deserialize_current()?));
    }
    for r in due {
        let done = match status(&r).as_str() {
            "cancelled" => stop_waiting(records, org, &r.id, until, &actor).await,
            "scheduled" => begin(records, org, &r, until, &actor).await,
            _ => work(records, org, &r.id, until).await,
        };
        unless_changed(done.map(|()| r))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_next_run_keeps_its_hour_and_is_never_in_the_past() {
        let day = rules::DAY_MS;
        assert_eq!(next_run(1_000, 7, 2_000), 1_000 + 7 * day);
        assert_eq!(next_run(1_000, 7, 1_000 + 7 * day), 1_000 + 14 * day);
        assert_eq!(next_run(1_000, 1, 1_000 + 30 * day + 5), 1_000 + 31 * day);
        assert_eq!(next_run(5 * day, 2, 0), 7 * day);
    }
}
