//! Webhook deliveries. An event that a webhook wants becomes one row (one per event and webhook, however often the
//! event arrives), and a run every few seconds sends what is due: signed, with ten seconds to answer. A failure is
//! tried again later and later, at most [`TRIES`] times; then it is given up and waits for a person's Retry.

use crate::catalogue::{event_module, wanted};
use crate::common::{
    DELIVERIES, FEED, HOOKS, KEYS, iso, line, live, now, put, stamp, text, whole, words,
};
use crate::hooks;
use crate::logs::{self, Line};
use crate::mask;
use crate::net::{Net, Reply};
use futures::{StreamExt, TryStreamExt};
use mongodb::bson::{Bson, DateTime, Document, doc};
use mongodb::options::ReturnDocument;
use portal_engine::definitions::Book;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::events::Envelope;
use portal_engine::links::token_hash;
use portal_engine::records::{RecordView, Records};
use portal_engine::seal;
use serde_json::{Map, Value, json};

/// How often one delivery is tried before it is given up.
pub const TRIES: i64 = 8;
/// So many failures in a row make a webhook "failing".
const FAILING: i64 = 3;
/// Deliveries taken at once, how many of them go out at the same time, and rounds of one run.
const BATCH: usize = 30;
const AT_ONCE: usize = 10;
const ROUNDS: usize = 5;
/// A delivery being sent is out of reach of other runs for so long: longer than a batch can take.
const HOLD_MS: i64 = 60_000;
pub const TEST_EVENT: &str = "developers.webhooks.test";

/// Seconds to wait after the `n`th failure: a minute, doubled every time, at most six hours.
pub fn wait(n: i64) -> i64 {
    let doubled = 60_i64.saturating_mul(1 << (n - 1).clamp(0, 20));
    doubled.min(6 * 3600)
}

fn later(ms: i64) -> DateTime {
    DateTime::from_millis(DateTime::now().timestamp_millis() + ms)
}

/// What a webhook and the event feed say about an event: only fields their own portal does not call private.
pub fn envelope(book: &Book, ev: &Envelope) -> Option<Value> {
    event_module(book, &ev.kind)?;
    let mut parts = ev.kind.split('.');
    let (portal, module) = (parts.next()?, parts.next()?);
    let all = ev.data["values"].as_object().cloned().unwrap_or_default();
    let values = book.shareable(portal, module, &all);
    let changed: Vec<&Value> = ev.data["changed"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|k| k.as_str().is_some_and(|k| values.contains_key(k)))
        .collect();
    let title = match book.title_shareable(portal, module) {
        true => ev.data["title"].clone(),
        false => Value::Null,
    };
    Some(json!({
        "id": ev.id, "type": ev.kind, "organization": ev.org_id, "occurredAt": ev.occurred_at, "actor": ev.actor,
        "data": { "id": ev.data["id"], "title": title, "values": values, "changed": changed },
    }))
}

/// An event of a portal: into the feed when someone reads it, and one delivery for every webhook that wants it.
pub async fn on_event(records: &Records, ev: &Envelope) -> ApiResult<()> {
    let org = ev.org_id.as_str();
    let book = records.definitions();
    if org.is_empty() || event_module(&book, &ev.kind).is_none() {
        return Ok(());
    }
    let reads = doc! { "orgId": org, "deletedAt": Bson::Null, "values.status": "active", "values.scopes": "events" };
    let feed = records.coll(KEYS).find_one(reads).await?.is_some();
    let hooks: Vec<RecordView> = hooks::all(records, org)
        .await?
        .into_iter()
        .filter(|h| text(&h.values, "status") != "paused")
        .filter(|h| wanted(&words(&h.values, "events"), &ev.kind))
        .collect();
    if !feed && hooks.is_empty() {
        return Ok(());
    }
    let Some(body) = envelope(&book, ev) else {
        return Ok(());
    };
    if feed {
        let row = doc! { "_id": format!("{org}|{}", ev.id), "org": org, "type": &ev.kind, "body": body.to_string(), "at": DateTime::now() };
        records
            .db
            .collection::<Document>(FEED)
            .replace_one(doc! { "_id": format!("{org}|{}", ev.id) }, row)
            .upsert(true)
            .await?;
    }
    for hook in hooks {
        // A webhook from before signing has no secret: it gets nothing until someone makes one.
        if !text(&hook.values, "secretHint").is_empty() {
            queue(records, org, &hook, &body, false, DateTime::now()).await?;
        }
    }
    Ok(())
}

/// Puts an event in line for a webhook; the id of the delivery.
async fn queue(
    records: &Records,
    org: &str,
    hook: &RecordView,
    body: &Value,
    test: bool,
    due: DateTime,
) -> ApiResult<String> {
    let event = body["id"].as_str().unwrap_or_default();
    let kind = body["type"].as_str().unwrap_or_default();
    let id = format!("wd_{}", &token_hash(&format!("{event}|{}", hook.id))[..40]);
    let mut v = Map::new();
    let name = text(&hook.values, "name");
    v.insert(
        "summary".into(),
        json!(line(&format!("{kind} to {name}"), 200)),
    );
    v.insert("webhook".into(), json!(hook.id));
    v.insert("event".into(), json!(kind));
    v.insert("eventId".into(), json!(event));
    v.insert("status".into(), json!("pending"));
    v.insert("test".into(), json!(test));
    v.insert("attempts".into(), json!(0));
    v.insert("nextAttemptAt".into(), json!(iso(due)));
    v.insert("request".into(), json!(mask::body(body)));
    let extra = doc! { "due": due, "body": body.to_string() };
    put(
        records,
        org,
        DELIVERIES,
        &id,
        &v,
        "developers@dashapp.cloud",
        extra,
    )
    .await?;
    Ok(id)
}

/// What an attempt led to.
pub struct Tried {
    pub reply: Reply,
    pub status: &'static str,
}

fn field<'a>(row: &'a Document, key: &str) -> &'a str {
    let values = row.get_document("values").ok();
    values.and_then(|v| v.get_str(key).ok()).unwrap_or_default()
}

/// Sends one delivery now and writes down what came of it.
async fn attempt(records: &Records, net: &Net, row: &Document) -> ApiResult<Tried> {
    let id = row.get_str("_id").unwrap_or_default();
    let org = row.get_str("orgId").unwrap_or_default();
    let body = row.get_str("body").unwrap_or_default();
    let (hook_id, kind, event) = (
        field(row, "webhook"),
        field(row, "event"),
        field(row, "eventId"),
    );
    let values = row.get_document("values").cloned().unwrap_or_default();
    let test = values.get_bool("test").unwrap_or_default();
    let tries = values
        .get("attempts")
        .and_then(whole_of)
        .unwrap_or_default()
        + 1;
    let hook = live(records, org, HOOKS, hook_id).await?;
    let paused = |h: &RecordView| !test && text(&h.values, "status") == "paused";
    let (reply, sent) = match &hook {
        None => (refuse("The webhook was deleted."), false),
        Some(h) if paused(h) => (refuse("The webhook is paused."), false),
        Some(h) => match hooks::secret(records, org, &h.id).await? {
            Err(why) => (refuse(&why), false),
            Ok(secret) => {
                let seconds = DateTime::now().timestamp_millis() / 1000;
                let headers = [
                    ("x-dashapp-event", kind.to_owned()),
                    ("x-dashapp-event-id", event.to_owned()),
                    ("x-dashapp-delivery", id.to_owned()),
                    ("x-dashapp-timestamp", seconds.to_string()),
                    (
                        "x-dashapp-signature",
                        hooks::signature(&secret, seconds, body),
                    ),
                ];
                (net.post(text(&h.values, "url"), &headers, body).await, true)
            }
        },
    };
    let ok = reply.error.is_none();
    let status = if ok {
        "delivered"
    } else if test || !sent || tries >= TRIES {
        "dead"
    } else {
        "retrying"
    };
    let again = (status == "retrying").then(|| later(wait(tries) * 1000));
    let at = now();
    let error = reply.error.as_deref().map(|e| line(&mask::text(e), 300));
    let answer = mask::raw(&reply.body);
    let mut set = doc! {
        "values.status": status, "values.attempts": tries, "values.lastAttemptAt": &at,
        "values.durationMs": reply.ms, "values.statusCode": reply.status.map(i32::from),
        "values.nextAttemptAt": again.map(iso), "values.error": &error, "values.response": &answer,
        "due": again, "updatedAt": DateTime::now(),
    };
    if ok {
        set.insert("values.deliveredAt", &at);
    }
    records
        .coll(DELIVERIES)
        .update_one(doc! { "_id": id, "orgId": org }, doc! { "$set": set })
        .await?;
    if let Some(h) = hook.filter(|_| sent) {
        note(records, org, &h, test, &reply).await?;
        let entry = Line {
            kind: "webhook",
            status: match status {
                "delivered" => "success",
                "dead" => "failed",
                other => other,
            },
            origin: "app",
            summary: format!("{kind} to {}", text(&h.values, "name")),
            integration: text(&h.values, "name").to_owned(),
            event: kind.to_owned(),
            correlation: id.to_owned(),
            ms: reply.ms,
            retries: tries - 1,
            error: reply.error.clone(),
            request: field(row, "request").to_owned(),
            response: answer,
            at: None,
        };
        logs::write(records, org, &entry).await;
    }
    Ok(Tried { reply, status })
}

fn refuse(why: &str) -> Reply {
    Reply {
        error: Some(why.to_owned()),
        ..Reply::default()
    }
}

fn whole_of(b: &Bson) -> Option<i64> {
    match b {
        Bson::Int32(i) => Some(i64::from(*i)),
        Bson::Int64(i) => Some(*i),
        #[allow(clippy::cast_possible_truncation)]
        Bson::Double(d) => Some(*d as i64),
        _ => None,
    }
}

/// How the webhook itself does: a failure in a row more, or well again.
async fn note(
    records: &Records,
    org: &str,
    hook: &RecordView,
    test: bool,
    reply: &Reply,
) -> ApiResult<()> {
    let at = now();
    let status = text(&hook.values, "status");
    let mut set = doc! { "lastDelivery": &at };
    match &reply.error {
        None => {
            set.insert("lastSuccessAt", &at);
            set.insert("failures", 0_i64);
            if status == "failing" {
                set.insert("status", "active");
            }
        }
        Some(why) => {
            set.insert("lastFailureAt", &at);
            set.insert("lastError", line(&mask::text(why), 300));
            if !test {
                let row = whole(&hook.values, "failures") + 1;
                set.insert("failures", row);
                if row >= FAILING && status == "active" {
                    set.insert("status", "failing");
                }
            }
        }
    }
    stamp(records, org, HOOKS, &hook.id, set).await
}

/// Takes the next delivery that is due, so that no other run sends it too.
async fn claim(records: &Records) -> ApiResult<Option<Document>> {
    let due = doc! { "due": { "$lte": DateTime::now() }, "deletedAt": Bson::Null };
    let row = records
        .coll(DELIVERIES)
        .find_one_and_update(due, doc! { "$set": { "due": later(HOLD_MS) } })
        .sort(doc! { "due": 1 })
        .return_document(ReturnDocument::After)
        .await?;
    Ok(row)
}

/// Sends what is due; how many went out.
pub async fn run(records: &Records, net: &Net) -> ApiResult<usize> {
    let mut sent = 0;
    for _ in 0..ROUNDS {
        let mut rows = Vec::new();
        while rows.len() < BATCH
            && let Some(row) = claim(records).await?
        {
            rows.push(row);
        }
        let full = rows.len() == BATCH;
        sent += rows.len();
        futures::stream::iter(rows)
            .for_each_concurrent(AT_ONCE, |row| async move {
                if let Err(e) = attempt(records, net, &row).await {
                    tracing::warn!(error = %e.message, "a webhook delivery could not be written down");
                }
            })
            .await;
        if !full {
            break;
        }
    }
    Ok(sent)
}

/// Sends one signed sample event now and says what the address answered.
pub async fn test(records: &Records, net: &Net, org: &str, id: &str, by: &str) -> ApiResult<Value> {
    let hook = hooks::find(records, org, id).await?;
    if let Err(why) = hooks::secret(records, org, id).await? {
        return Err(ApiError::bad_request(why));
    }
    let body = json!({
        "id": seal::token(18), "type": TEST_EVENT, "organization": org, "occurredAt": now(), "actor": by,
        "data": { "id": hook.id, "title": "Test", "values": { "message": "This is a test of your webhook." }, "changed": [] },
    });
    let delivery = queue(records, org, &hook, &body, true, later(HOLD_MS)).await?;
    let row = records
        .coll(DELIVERIES)
        .find_one(doc! { "_id": &delivery, "orgId": org })
        .await?
        .ok_or_else(|| ApiError::not_found("The test was not kept."))?;
    let done = attempt(records, net, &row).await?;
    Ok(json!({
        "ok": done.status == "delivered", "delivery": delivery, "statusCode": done.reply.status,
        "durationMs": done.reply.ms, "error": done.reply.error, "response": mask::raw(&done.reply.body),
    }))
}

/// Puts a delivery that was given up back in line, with all its tries again.
pub async fn retry(records: &Records, org: &str, id: &str) -> ApiResult<Value> {
    let at = DateTime::now();
    let row = records
        .coll(DELIVERIES)
        .find_one_and_update(
            doc! { "_id": id, "orgId": org, "deletedAt": Bson::Null, "values.status": "dead" },
            doc! { "$set": { "due": at, "values.status": "pending", "values.attempts": 0_i64,
            "values.nextAttemptAt": iso(at), "updatedAt": at } },
        )
        .await?;
    if row.is_some() {
        return Ok(json!({ "id": id, "status": "pending" }));
    }
    match live(records, org, DELIVERIES, id).await? {
        Some(_) => Err(ApiError::bad_request(
            "Only a delivery that was given up can be sent again.",
        )),
        None => Err(ApiError::not_found("There is no delivery like that.")),
    }
}

/// How many deliveries wait, are tried again or were given up, and how many arrived in the last day.
pub async fn backlog(records: &Records, org: &str) -> ApiResult<Value> {
    let count = |more: Document| async move {
        let mut filter = doc! { "orgId": org, "deletedAt": Bson::Null };
        filter.extend(more);
        records.coll(DELIVERIES).count_documents(filter).await
    };
    let day = later(-86_400_000);
    Ok(json!({
        "pending": count(doc! { "values.status": "pending" }).await?,
        "retrying": count(doc! { "values.status": "retrying" }).await?,
        "dead": count(doc! { "values.status": "dead" }).await?,
        "delivered24h": count(doc! { "values.status": "delivered", "createdAt": { "$gte": day } }).await?,
    }))
}

/// The event feed after a place in it. Events younger than a second are held back, so that two that arrive together
/// cannot be missed by a reader in between.
pub async fn feed(
    records: &Records,
    org: &str,
    after: &str,
    kind: &str,
    limit: i64,
) -> ApiResult<Value> {
    let mut filter = doc! { "org": org, "at": { "$lte": later(-1000) } };
    if !after.is_empty() {
        let place = after
            .split_once('-')
            .and_then(|(ms, id)| Some((DateTime::from_millis(ms.parse().ok()?), id)));
        let Some((at, id)) = place else {
            return Err(ApiError::bad_request(
                "Send the \"next\" of the last answer as \"after\".",
            ));
        };
        filter.insert(
            "$or",
            vec![
                doc! { "at": { "$gt": at } },
                doc! { "at": at, "_id": { "$gt": format!("{org}|{id}") } },
            ],
        );
    }
    if let Some(start) = kind.strip_suffix('*') {
        let end = format!("{start}\u{10FFFF}");
        filter.insert("type", doc! { "$gte": start, "$lt": end });
    } else if !kind.is_empty() {
        filter.insert("type", kind);
    }
    let mut rows: Vec<Document> = records
        .db
        .collection::<Document>(FEED)
        .find(filter)
        .sort(doc! { "at": 1, "_id": 1 })
        .limit(limit + 1)
        .await?
        .try_collect()
        .await?;
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let most = limit as usize;
    let more = rows.len() > most;
    rows.truncate(most);
    let next = rows.last().map_or_else(
        || after.to_owned(),
        |r| {
            let ms = r.get_datetime("at").map_or(0, |d| d.timestamp_millis());
            let id = r.get_str("_id").unwrap_or_default();
            format!("{ms}-{}", id.strip_prefix(&format!("{org}|")).unwrap_or(id))
        },
    );
    let items: Vec<Value> = rows
        .iter()
        .filter_map(|r| serde_json::from_str(r.get_str("body").ok()?).ok())
        .collect();
    Ok(json!({ "items": items, "next": next, "more": more }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_failure_waits_twice_as_long_up_to_six_hours() {
        let waits: Vec<i64> = (1..=10).map(wait).collect();
        assert_eq!(
            waits,
            [60, 120, 240, 480, 960, 1920, 3840, 7680, 15360, 21600]
        );
        assert_eq!(wait(0), 60);
        assert_eq!(wait(500), 21600);
    }
}
