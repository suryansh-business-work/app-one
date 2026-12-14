//! A throttled sender (README "Throttled sending"): a queue of messages (a WhatsApp broadcast, cold emails) sent one
//! at a time under a daily and an hourly cap, outside quiet hours, with a random gap between two sends, so a bulk
//! send looks like a person's and stays within a provider's limits. Each organization tunes its own policy per kind.
//!
//! The engine runs the queue on one replica (its `engine.sending` schedule, every 10 seconds) and calls the kind's
//! `deliver` for each message; delivering is the extension's (usually: write the outbox record Communications
//! sends).
//!
//! ```ignore
//! fn senders(self: Arc<Self>) -> Vec<SenderKind> {
//!     vec![SenderKind::new("broadcast", |records, out: Outgoing| async move {
//!         write_broadcast_message(&records, &out.org, &out.payload).await
//!     }).defaults(SendPolicy { daily_cap: 200, hourly_cap: 40, min_gap_seconds: 20, max_gap_seconds: 90, ..SendPolicy::default() })]
//! }
//! records.sender().enqueue(&org, "broadcast", &broadcast_id, items, &user.email).await?;
//! ```

use crate::error::{ApiError, ApiResult};
use crate::extension::BoxFuture;
use crate::http::{AppState, limited};
use crate::records::Records;
use crate::schedule::Schedule;
use crate::values::FieldErrors;
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::routing::{get, post};
use axum::{Json, Router};
use futures::TryStreamExt;
use mongodb::bson::{Bson, DateTime, Document, doc};
use mongodb::error::ErrorKind;
use mongodb::options::{IndexOptions, ReturnDocument};
use mongodb::{Collection, IndexModel};
use rand::RngExt;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::future::Future;
use std::sync::Arc;
use std::time::Duration;

pub const QUEUE: &str = "_send_queue";
pub const POLICIES: &str = "_send_policies";
const STATE: &str = "_send_state";
/// The most messages one tick sends (all kinds and organizations).
const PER_TICK: usize = 50;
const TICK: Duration = Duration::from_secs(10);
const DELIVER_TIMEOUT: Duration = Duration::from_secs(60);
/// A message still "sending" after this long is marked failed (its replica stopped mid-send).
const STUCK_MS: i64 = 10 * 60_000;
const DAY_MS: i64 = 86_400_000;

/// How an organization sends one kind (README `SendPolicy`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SendPolicy {
    /// Most sends per local day; 0 = no cap.
    pub daily_cap: u32,
    /// Most sends in any 60 minutes; 0 = no cap.
    pub hourly_cap: u32,
    /// A random gap from `min` to `max` seconds between two sends.
    pub min_gap_seconds: u32,
    pub max_gap_seconds: u32,
    /// "HH:mm" local; equal times = no quiet hours. The range may wrap midnight (22:00 to 08:00).
    pub quiet_start: String,
    pub quiet_end: String,
    pub utc_offset_minutes: i32,
    /// "Pause all": nothing is sent until it is turned off.
    pub paused: bool,
    #[serde(default)]
    pub version: i64,
}

impl Default for SendPolicy {
    fn default() -> Self {
        Self {
            daily_cap: 0,
            hourly_cap: 0,
            min_gap_seconds: 0,
            max_gap_seconds: 0,
            quiet_start: "00:00".into(),
            quiet_end: "00:00".into(),
            utc_offset_minutes: crate::ai::DEFAULT_OFFSET,
            paused: false,
            version: 0,
        }
    }
}

/// Minutes after midnight of "HH:mm".
fn minutes(hhmm: &str) -> Option<i64> {
    let (h, m) = hhmm.split_once(':')?;
    if h.len() != 2 || m.len() != 2 {
        return None;
    }
    let (h, m): (i64, i64) = (h.parse().ok()?, m.parse().ok()?);
    ((0..24).contains(&h) && (0..60).contains(&m)).then_some(h * 60 + m)
}

impl SendPolicy {
    fn check(&self) -> ApiResult<()> {
        let mut e = FieldErrors::new();
        if self.daily_cap > 100_000 {
            e.insert("dailyCap".into(), "Use at most 100000.".into());
        }
        if self.hourly_cap > 10_000 {
            e.insert("hourlyCap".into(), "Use at most 10000.".into());
        }
        if self.max_gap_seconds > 86_400 {
            e.insert("maxGapSeconds".into(), "Use at most a day (86400).".into());
        }
        if self.min_gap_seconds > self.max_gap_seconds {
            e.insert(
                "minGapSeconds".into(),
                "Use at most the longest gap.".into(),
            );
        }
        if minutes(&self.quiet_start).is_none() {
            e.insert("quietStart".into(), "Use HH:mm, such as 22:00.".into());
        }
        if minutes(&self.quiet_end).is_none() {
            e.insert("quietEnd".into(), "Use HH:mm, such as 08:00.".into());
        }
        if !(-720..=840).contains(&self.utc_offset_minutes) {
            e.insert(
                "utcOffsetMinutes".into(),
                "Use an offset between -720 and 840 minutes.".into(),
            );
        }
        if e.is_empty() {
            Ok(())
        } else {
            Err(ApiError::invalid(e))
        }
    }

    /// Is `at_ms` (UTC) inside the quiet hours?
    pub fn quiet_at(&self, at_ms: i64) -> bool {
        let (Some(start), Some(end)) = (minutes(&self.quiet_start), minutes(&self.quiet_end))
        else {
            return false;
        };
        if start == end {
            return false;
        }
        let local = at_ms + i64::from(self.utc_offset_minutes) * 60_000;
        let now = local.rem_euclid(DAY_MS) / 60_000;
        if start < end {
            (start..end).contains(&now)
        } else {
            now >= start || now < end
        }
    }

    /// The UTC start of the local day `at_ms` falls in.
    fn day_start(&self, at_ms: i64) -> i64 {
        let off = i64::from(self.utc_offset_minutes) * 60_000;
        (at_ms + off).div_euclid(DAY_MS) * DAY_MS - off
    }

    fn from_doc(d: &Document, defaults: &Self) -> Self {
        let n = |k: &str, dflt: u32| {
            d.get_i64(k)
                .ok()
                .and_then(|v| u32::try_from(v).ok())
                .unwrap_or(dflt)
        };
        let s = |k: &str, dflt: &str| d.get_str(k).unwrap_or(dflt).to_owned();
        Self {
            daily_cap: n("dailyCap", defaults.daily_cap),
            hourly_cap: n("hourlyCap", defaults.hourly_cap),
            min_gap_seconds: n("minGapSeconds", defaults.min_gap_seconds),
            max_gap_seconds: n("maxGapSeconds", defaults.max_gap_seconds),
            quiet_start: s("quietStart", &defaults.quiet_start),
            quiet_end: s("quietEnd", &defaults.quiet_end),
            utc_offset_minutes: d
                .get_i32("utcOffsetMinutes")
                .unwrap_or(defaults.utc_offset_minutes),
            paused: d.get_bool("paused").unwrap_or(defaults.paused),
            version: d.get_i64("version").unwrap_or(0),
        }
    }
}

/// One message to deliver.
#[derive(Debug, Clone, PartialEq)]
pub struct Outgoing {
    pub id: String,
    pub org: String,
    pub kind: String,
    pub batch: String,
    /// Unique in the batch (a recipient), so queueing twice sends once.
    pub key: String,
    pub payload: Value,
    /// 1 for the first try.
    pub attempt: u32,
    pub enqueued_by: String,
}

type DeliverFn =
    Arc<dyn Fn(Records, Outgoing) -> BoxFuture<'static, Result<(), String>> + Send + Sync>;

/// A kind of throttled message (`Extension::senders`).
#[derive(Clone)]
pub struct SenderKind {
    pub(crate) kind: String,
    deliver: DeliverFn,
    defaults: SendPolicy,
}

impl std::fmt::Debug for SenderKind {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("SenderKind")
            .field("kind", &self.kind)
            .field("defaults", &self.defaults)
            .finish_non_exhaustive()
    }
}

impl SenderKind {
    /// Messages of `kind`, each handed to `deliver` (an error marks it failed with that text).
    pub fn new<F, Fut>(kind: &str, deliver: F) -> Self
    where
        F: Fn(Records, Outgoing) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<(), String>> + Send + 'static,
    {
        Self {
            kind: kind.to_owned(),
            deliver: Arc::new(move |r, o| -> BoxFuture<'static, _> { Box::pin(deliver(r, o)) }),
            defaults: SendPolicy::default(),
        }
    }

    /// The policy of organizations that have not set their own.
    pub fn defaults(mut self, p: SendPolicy) -> Self {
        self.defaults = SendPolicy { version: 0, ..p };
        self
    }
}

pub(crate) fn check(kinds: &[SenderKind]) -> Result<(), String> {
    let mut seen = std::collections::HashSet::new();
    for k in kinds {
        if !crate::extension::valid_name(&k.kind) {
            return Err(format!(
                "sender \"{}\": use lowercase words joined by - or . (2 to 64 characters)",
                k.kind
            ));
        }
        if !seen.insert(k.kind.as_str()) {
            return Err(format!("sender \"{}\" is declared twice", k.kind));
        }
        k.defaults
            .check()
            .map_err(|_| format!("sender \"{}\": its default policy is not valid", k.kind))?;
    }
    Ok(())
}

/// The engine's schedule that works the queues.
pub(crate) fn schedule() -> Schedule {
    Schedule::engine(
        "sending",
        TICK,
        Arc::new(|records| -> BoxFuture<'static, Result<(), String>> {
            Box::pin(async move { tick(&records).await.map(|_| ()).map_err(|e| e.message) })
        }),
    )
}

pub(crate) async fn ensure_indexes(db: &mongodb::Database) -> Result<(), mongodb::error::Error> {
    db.collection::<Document>(QUEUE)
        .create_indexes([
            IndexModel::builder()
                .keys(doc! { "orgId": 1, "kind": 1, "batch": 1, "key": 1 })
                .options(IndexOptions::builder().unique(true).build())
                .build(),
            IndexModel::builder()
                .keys(doc! { "status": 1, "orgId": 1, "kind": 1, "createdAt": 1 })
                .build(),
            IndexModel::builder()
                .keys(doc! { "orgId": 1, "kind": 1, "status": 1, "doneAt": 1 })
                .build(),
        ])
        .await?;
    Ok(())
}

/// How far one batch got.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct BatchCounts {
    pub batch: String,
    pub total: u64,
    pub pending: u64,
    pub paused: u64,
    pub sending: u64,
    pub sent: u64,
    pub failed: u64,
    pub skipped: u64,
    pub cancelled: u64,
}

/// The throttled queues: `records.sender()`.
pub struct Sender<'a> {
    records: &'a Records,
}

impl Records {
    /// Throttled sending (`Extension::senders`).
    pub fn sender(&self) -> Sender<'_> {
        Sender { records: self }
    }
}

fn ms(at: i64) -> DateTime {
    DateTime::from_millis(at)
}

impl Sender<'_> {
    fn queue(&self) -> Collection<Document> {
        self.records.db.collection(QUEUE)
    }

    fn kind(&self, kind: &str) -> ApiResult<&SenderKind> {
        self.records
            .hooks
            .sender(kind)
            .ok_or_else(|| ApiError::not_found(format!("No sender {kind} in this portal.")))
    }

    /// Queues `items` (`(key, payload)`) of one batch; a key already in the batch is skipped. How many were queued.
    pub async fn enqueue(
        &self,
        org: &str,
        kind: &str,
        batch: &str,
        items: Vec<(String, Value)>,
        by: &str,
    ) -> ApiResult<u64> {
        self.kind(kind)?;
        let mut queued = 0_u64;
        let now = DateTime::now();
        for chunk in items.chunks(500) {
            let docs: Vec<Document> = chunk
                .iter()
                .map(|(key, payload)| {
                    doc! {
                        "_id": uuid::Uuid::new_v4().simple().to_string(), "orgId": org, "kind": kind,
                        "batch": batch, "key": key, "payload": payload.to_string(), "status": "pending",
                        "attempts": 0_i64, "error": Bson::Null, "enqueuedBy": by, "createdAt": now,
                        "sendingAt": Bson::Null, "doneAt": Bson::Null,
                    }
                })
                .collect();
            let n = docs.len() as u64;
            match self.queue().insert_many(docs).ordered(false).await {
                Ok(r) => queued += r.inserted_ids.len() as u64,
                Err(e) => match &*e.kind {
                    ErrorKind::InsertMany(m)
                        if m.write_concern_error.is_none()
                            && m.write_errors
                                .as_ref()
                                .is_some_and(|w| w.iter().all(|x| x.code == 11000)) =>
                    {
                        let dupes = m.write_errors.as_ref().map_or(0, Vec::len) as u64;
                        queued += n.saturating_sub(dupes);
                    }
                    _ => return Err(e.into()),
                },
            }
        }
        Ok(queued)
    }

    async fn set_batch(
        &self,
        org: &str,
        kind: &str,
        batch: &str,
        from: &str,
        to: &str,
    ) -> ApiResult<u64> {
        let mut set = doc! { "status": to };
        if to == "cancelled" {
            set.insert("doneAt", DateTime::now());
        }
        let res = self
            .queue()
            .update_many(
                doc! { "orgId": org, "kind": kind, "batch": batch, "status": from },
                doc! { "$set": set },
            )
            .await?;
        Ok(res.modified_count)
    }

    /// Holds a batch's waiting messages; how many.
    pub async fn pause_batch(&self, org: &str, kind: &str, batch: &str) -> ApiResult<u64> {
        self.set_batch(org, kind, batch, "pending", "paused").await
    }

    /// Lets a paused batch go on; how many.
    pub async fn resume_batch(&self, org: &str, kind: &str, batch: &str) -> ApiResult<u64> {
        self.set_batch(org, kind, batch, "paused", "pending").await
    }

    /// Drops a batch's messages not sent yet; how many.
    pub async fn cancel_batch(&self, org: &str, kind: &str, batch: &str) -> ApiResult<u64> {
        let a = self
            .set_batch(org, kind, batch, "pending", "cancelled")
            .await?;
        let b = self
            .set_batch(org, kind, batch, "paused", "cancelled")
            .await?;
        Ok(a + b)
    }

    /// Marks one waiting message skipped (it should not go after all: unsubscribed, duplicate).
    pub async fn skip(&self, org: &str, id: &str, why: &str) -> ApiResult<bool> {
        let res = self
            .queue()
            .update_one(
                doc! { "_id": id, "orgId": org, "status": { "$in": ["pending", "paused"] } },
                doc! { "$set": { "status": "skipped", "error": why, "doneAt": DateTime::now() } },
            )
            .await?;
        Ok(res.modified_count > 0)
    }

    /// Counts of one batch by status.
    pub async fn batch(&self, org: &str, kind: &str, batch: &str) -> ApiResult<BatchCounts> {
        let rows: Vec<Document> = self
            .queue()
            .aggregate(vec![
                doc! { "$match": { "orgId": org, "kind": kind, "batch": batch } },
                doc! { "$group": { "_id": "$status", "n": { "$sum": 1_i64 } } },
            ])
            .await?
            .try_collect()
            .await?;
        let mut c = BatchCounts {
            batch: batch.to_owned(),
            ..BatchCounts::default()
        };
        for r in &rows {
            #[allow(clippy::cast_sign_loss)]
            let n = r.get_i64("n").unwrap_or(0).max(0) as u64;
            c.total += n;
            match r.get_str("_id").unwrap_or_default() {
                "pending" => c.pending = n,
                "paused" => c.paused = n,
                "sending" => c.sending = n,
                "sent" => c.sent = n,
                "failed" => c.failed = n,
                "skipped" => c.skipped = n,
                "cancelled" => c.cancelled = n,
                _ => {}
            }
        }
        Ok(c)
    }

    /// The organization's policy for `kind` (the kind's defaults until saved).
    pub async fn policy(&self, org: &str, kind: &str) -> ApiResult<SendPolicy> {
        let k = self.kind(kind)?;
        let d = self
            .records
            .db
            .collection::<Document>(POLICIES)
            .find_one(doc! { "_id": format!("{org}|{kind}") })
            .await?;
        Ok(d.map_or_else(
            || k.defaults.clone(),
            |d| SendPolicy::from_doc(&d, &k.defaults),
        ))
    }

    /// Saves the policy; `p.version` is the one read (409 when stale).
    pub async fn save_policy(
        &self,
        org: &str,
        kind: &str,
        p: &SendPolicy,
    ) -> ApiResult<SendPolicy> {
        p.check()?;
        let current = self.policy(org, kind).await?;
        if current.version != p.version {
            return Err(ApiError::conflict(json!(current)));
        }
        let set = doc! {
            "orgId": org, "kind": kind, "dailyCap": i64::from(p.daily_cap), "hourlyCap": i64::from(p.hourly_cap),
            "minGapSeconds": i64::from(p.min_gap_seconds), "maxGapSeconds": i64::from(p.max_gap_seconds),
            "quietStart": &p.quiet_start, "quietEnd": &p.quiet_end, "utcOffsetMinutes": p.utc_offset_minutes,
            "paused": p.paused, "version": p.version + 1, "updatedAt": DateTime::now(),
        };
        let saved = self
            .records
            .db
            .collection::<Document>(POLICIES)
            .find_one_and_update(
                doc! { "_id": format!("{org}|{kind}"), "version": p.version },
                doc! { "$set": set },
            )
            .upsert(p.version == 0)
            .return_document(ReturnDocument::After)
            .await;
        let k = self.kind(kind)?;
        match saved {
            Ok(Some(d)) => Ok(SendPolicy::from_doc(&d, &k.defaults)),
            Ok(None) => Err(ApiError::conflict(json!(self.policy(org, kind).await?))),
            Err(e) if format!("{e}").contains("E11000") => {
                Err(ApiError::conflict(json!(self.policy(org, kind).await?)))
            }
            Err(e) => Err(e.into()),
        }
    }

    async fn count_done(&self, org: &str, kind: &str, status: &str, since: i64) -> ApiResult<u64> {
        Ok(self
            .queue()
            .count_documents(doc! { "orgId": org, "kind": kind, "status": status, "doneAt": { "$gte": ms(since) } })
            .await?)
    }

    async fn next_at(&self, org: &str, kind: &str) -> ApiResult<Option<i64>> {
        Ok(self
            .records
            .db
            .collection::<Document>(STATE)
            .find_one(doc! { "_id": format!("{org}|{kind}") })
            .await?
            .and_then(|d| d.get_datetime("nextAt").ok().map(|t| t.timestamp_millis())))
    }

    /// Where `kind` stands in `org` (README `SendingStatus`).
    pub async fn status(&self, org: &str, kind: &str) -> ApiResult<Value> {
        let p = self.policy(org, kind).await?;
        let now = DateTime::now().timestamp_millis();
        let pending = self
            .queue()
            .count_documents(doc! { "orgId": org, "kind": kind, "status": "pending" })
            .await?;
        let next = self.next_at(org, kind).await?.filter(|n| *n > now);
        let next_send = (pending > 0 && !p.paused).then(|| ms(next.unwrap_or(now)));
        Ok(json!({
            "kind": kind,
            "sentToday": self.count_done(org, kind, "sent", p.day_start(now)).await?,
            "sentThisHour": self.count_done(org, kind, "sent", now - 3_600_000).await?,
            "failedToday": self.count_done(org, kind, "failed", p.day_start(now)).await?,
            "pending": pending,
            "nextSendAt": next_send.and_then(|d| d.try_to_rfc3339_string().ok()),
            "quietNow": p.quiet_at(now),
            "policy": p,
        }))
    }
}

/// Is this (org, kind) allowed to send one more now?
async fn may_send(
    s: &Sender<'_>,
    org: &str,
    kind: &str,
    p: &SendPolicy,
    now: i64,
) -> ApiResult<bool> {
    if p.paused || p.quiet_at(now) {
        return Ok(false);
    }
    if s.next_at(org, kind).await?.is_some_and(|n| n > now) {
        return Ok(false);
    }
    if p.daily_cap > 0
        && s.count_done(org, kind, "sent", p.day_start(now)).await? >= u64::from(p.daily_cap)
    {
        return Ok(false);
    }
    if p.hourly_cap > 0
        && s.count_done(org, kind, "sent", now - 3_600_000).await? >= u64::from(p.hourly_cap)
    {
        return Ok(false);
    }
    Ok(true)
}

/// Sends what the policies allow now: at most 50 messages. How many were handed to `deliver`.
pub async fn tick(records: &Records) -> ApiResult<usize> {
    let s = records.sender();
    let now = DateTime::now().timestamp_millis();
    s.queue()
        .update_many(
            doc! { "status": "sending", "sendingAt": { "$lt": ms(now - STUCK_MS) } },
            doc! { "$set": { "status": "failed", "error": "Stopped while sending. Check it was not sent before trying again.", "doneAt": DateTime::now() } },
        )
        .await?;
    let pairs: Vec<Document> = s
        .queue()
        .aggregate(vec![
            doc! { "$match": { "status": "pending" } },
            doc! { "$group": { "_id": { "org": "$orgId", "kind": "$kind" } } },
        ])
        .await?
        .try_collect()
        .await?;
    let mut sent = 0;
    for pair in pairs {
        let Ok(id) = pair.get_document("_id") else {
            continue;
        };
        let (org, kind) = (
            id.get_str("org").unwrap_or_default().to_owned(),
            id.get_str("kind").unwrap_or_default().to_owned(),
        );
        let Some(k) = records.hooks.sender(&kind).cloned() else {
            continue;
        };
        let p = s.policy(&org, &kind).await?;
        while sent < PER_TICK {
            let now = DateTime::now().timestamp_millis();
            if !may_send(&s, &org, &kind, &p, now).await? {
                break;
            }
            let Some(row) = s
                .queue()
                .find_one_and_update(
                    doc! { "orgId": &org, "kind": &kind, "status": "pending" },
                    doc! { "$set": { "status": "sending", "sendingAt": DateTime::now() }, "$inc": { "attempts": 1_i64 } },
                )
                .sort(doc! { "createdAt": 1, "_id": 1 })
                .return_document(ReturnDocument::After)
                .await?
            else {
                break;
            };
            let out = Outgoing {
                id: row.get_str("_id").unwrap_or_default().to_owned(),
                org: org.clone(),
                kind: kind.clone(),
                batch: row.get_str("batch").unwrap_or_default().to_owned(),
                key: row.get_str("key").unwrap_or_default().to_owned(),
                payload: row
                    .get_str("payload")
                    .ok()
                    .and_then(|t| serde_json::from_str(t).ok())
                    .unwrap_or(Value::Null),
                attempt: u32::try_from(row.get_i64("attempts").unwrap_or(1)).unwrap_or(1),
                enqueued_by: row.get_str("enqueuedBy").unwrap_or_default().to_owned(),
            };
            let task = tokio::spawn((k.deliver)(records.clone(), out.clone()));
            let outcome = match tokio::time::timeout(DELIVER_TIMEOUT, task).await {
                Ok(Ok(r)) => r,
                Ok(Err(_)) => Err("Sending stopped because of an error on our side.".into()),
                Err(_) => Err("Sending took too long.".into()),
            };
            let set = match &outcome {
                Ok(()) => doc! { "status": "sent", "error": Bson::Null, "doneAt": DateTime::now() },
                Err(why) => {
                    doc! { "status": "failed", "error": why.chars().take(500).collect::<String>(), "doneAt": DateTime::now() }
                }
            };
            s.queue()
                .update_one(doc! { "_id": &out.id }, doc! { "$set": set })
                .await?;
            sent += 1;
            let gap = if p.max_gap_seconds > 0 {
                rand::rng().random_range(p.min_gap_seconds..=p.max_gap_seconds)
            } else {
                0
            };
            records
                .db
                .collection::<Document>(STATE)
                .update_one(
                    doc! { "_id": format!("{org}|{kind}") },
                    doc! { "$set": { "nextAt": ms(DateTime::now().timestamp_millis() + i64::from(gap) * 1000) } },
                )
                .upsert(true)
                .await?;
            if gap > 0 {
                break;
            }
        }
    }
    Ok(sent)
}

// HTTP routes

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/sending/{kind}", get(read_status).put(save))
        .route("/o/{org}/sending/{kind}/batches/{batch}", get(batch))
        .route(
            "/o/{org}/sending/{kind}/batches/{batch}/{action}",
            post(batch_action),
        )
}

async fn who(
    s: &AppState,
    headers: &HeaderMap,
    org: &str,
    kind: &str,
) -> ApiResult<(String, bool)> {
    let (user, access) = s.org(headers, org).await?;
    s.records.sender().kind(kind)?;
    let admin = !limited(&user, &access);
    Ok((user.email, admin))
}

async fn read_status(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, kind)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    who(&s, &headers, &org, &kind).await?;
    Ok(Json(s.records.sender().status(&org, &kind).await?))
}

async fn save(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, kind)): Path<(String, String)>,
    Json(p): Json<SendPolicy>,
) -> ApiResult<Json<Value>> {
    let (_, admin) = who(&s, &headers, &org, &kind).await?;
    if !admin {
        return Err(ApiError::forbidden(
            "Only the organization's owners and admins can change sending limits.",
        ));
    }
    s.records.sender().save_policy(&org, &kind, &p).await?;
    Ok(Json(s.records.sender().status(&org, &kind).await?))
}

async fn batch(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, kind, batch)): Path<(String, String, String)>,
) -> ApiResult<Json<BatchCounts>> {
    who(&s, &headers, &org, &kind).await?;
    Ok(Json(s.records.sender().batch(&org, &kind, &batch).await?))
}

async fn batch_action(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, kind, batch, action)): Path<(String, String, String, String)>,
) -> ApiResult<Json<BatchCounts>> {
    let (email, admin) = who(&s, &headers, &org, &kind).await?;
    let sender = s.records.sender();
    if !admin {
        let theirs = sender
            .queue()
            .count_documents(
                doc! { "orgId": &org, "kind": &kind, "batch": &batch, "enqueuedBy": &email },
            )
            .await?;
        if theirs == 0 {
            return Err(ApiError::forbidden(
                "Only the person who queued this batch or an admin can change it.",
            ));
        }
    }
    match action.as_str() {
        "pause" => sender.pause_batch(&org, &kind, &batch).await?,
        "resume" => sender.resume_batch(&org, &kind, &batch).await?,
        "cancel" => sender.cancel_batch(&org, &kind, &batch).await?,
        _ => return Err(ApiError::not_found("No such API route.")),
    };
    Ok(Json(sender.batch(&org, &kind, &batch).await?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quiet_hours_wrap_midnight() {
        let p = SendPolicy {
            quiet_start: "22:00".into(),
            quiet_end: "08:00".into(),
            utc_offset_minutes: 330,
            ..SendPolicy::default()
        };
        let at = |h: i64, m: i64| h * 3_600_000 + m * 60_000 - 330 * 60_000; // local h:m on 1970-01-01
        assert!(p.quiet_at(at(23, 0)));
        assert!(p.quiet_at(at(7, 59)));
        assert!(!p.quiet_at(at(8, 0)));
        assert!(!p.quiet_at(at(12, 0)));
        let day = SendPolicy {
            quiet_start: "13:00".into(),
            quiet_end: "14:00".into(),
            utc_offset_minutes: 0,
            ..SendPolicy::default()
        };
        assert!(day.quiet_at(13 * 3_600_000 + 1));
        assert!(!day.quiet_at(14 * 3_600_000));
        assert!(!SendPolicy::default().quiet_at(0));
    }

    #[test]
    fn checks_policies() {
        assert!(SendPolicy::default().check().is_ok());
        let bad = SendPolicy {
            min_gap_seconds: 10,
            max_gap_seconds: 5,
            quiet_start: "25:00".into(),
            ..SendPolicy::default()
        };
        assert!(bad.check().is_err());
        assert_eq!(minutes("08:30"), Some(510));
        assert_eq!(minutes("8:30"), None);
    }

    #[test]
    fn local_days() {
        let p = SendPolicy::default(); // UTC+5:30
        // 2026-12-13 20:00 UTC is 2026-12-14 01:30 local: the day began 2026-12-13 18:30 UTC.
        let at = crate::values::days_from_civil(2026, 12, 13) * DAY_MS + 20 * 3_600_000;
        assert_eq!(
            p.day_start(at),
            crate::values::days_from_civil(2026, 12, 13) * DAY_MS + 18 * 3_600_000 + 30 * 60_000
        );
    }
}
