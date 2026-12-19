//! Rate limits at work. A server asks `POST /api/tech/v1/limits/check` (a key for `limits`) before it answers a
//! request, and hears whether it may go on, with the headers to pass along. Counters live in this process; who is
//! blocked is a record of `blocked-clients`, so a restart forgets nobody and lifting a block works at once. Counts per
//! hour go to `tech_limit_hours` once a minute: which system asks how much, which rule stops how much, who asks most.
//!
//! An organization may make its rules count for DashApp's own portals too (`portals` of its settings). They go to every
//! portal by `tech.traffic-rules.snapshot` and work there (`portal_engine::limits`); what the portals refuse and count
//! comes back by events and shows on the same pages.

use crate::clock::{DAY_MS, HOUR_MS, format, now_ms, parse, text};
use crate::keys;
use crate::monitors::{publish, table};
use crate::ratelimit::{self, Request, Rule};
use crate::routes::{Versioned, clash, every, live_record, platform, set};
use crate::{settings, store};
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{delete, get, post};
use axum::{Extension, Json, Router};
use futures::TryStreamExt;
use mongodb::bson::{DateTime, Document, doc};
use mongodb::options::{IndexOptions, ReturnDocument};
use mongodb::{Collection, Database, IndexModel};
use portal_engine::error::ApiResult;
use portal_engine::events::{Envelope, OUTBOX};
use portal_engine::http::AppState;
use portal_engine::limits::place::{Block, Book, Count, Place, Tally, client_of};
use portal_engine::limits::{self as traffic, Blocked, Told};
use portal_engine::ratelimit::Limit;
use portal_engine::records::{Actor, RecordView, Records};
use portal_engine::setup::SNAPSHOT_REQUEST;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

pub const RULES: &str = "rate-limit-rules";
pub const BLOCKED: &str = "blocked-clients";
const SYSTEM: &str = "limits@tech";
const HOURS: &str = "tech_limit_hours";
/// What the portals were told last, by organization.
const TOLD: &str = "tech_limit_told";
/// Blocks told to the portals at most, newest first, and how long they hear of somebody let in again.
const BLOCKS_TOLD: usize = 2_000;
const LIFTED_MS: i64 = HOUR_MS;
/// How long rules, settings and blocks are used before they are read again.
const FRESH_MS: i64 = 5_000;
/// Hours shown, and days the counts are kept.
const SHOWN: i64 = 24;
const KEPT_SECONDS: u64 = 7 * 86_400;
const PER_ADDRESS: Limit = Limit::per_minute(12_000, u32::MAX);
const PER_ORG: Limit = Limit::per_minute(u32::MAX, 60_000);

/// The limiter of this process, for every organization that asks it.
#[derive(Clone, Default)]
pub struct Live(Arc<Mutex<HashMap<String, Place>>>);

impl Live {
    fn all(&self) -> MutexGuard<'_, HashMap<String, Place>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Reads the rules and blocks again at the next request.
    pub fn forget(&self, org: &str) {
        if let Some(p) = self.all().get_mut(org) {
            p.read_at = 0;
        }
    }

    fn stale(&self, org: &str, now: i64) -> bool {
        self.all()
            .get(org)
            .is_none_or(|p| now - p.read_at >= FRESH_MS)
    }

    /// One request of one organization, counted and judged; what it led to is written down.
    pub async fn check(&self, records: &Records, org: &str, req: &Request) -> ApiResult<Value> {
        let now = now_ms();
        if self.stale(org, now) {
            let (book, _) = book(records, org, now).await?;
            self.all()
                .entry(org.to_owned())
                .or_default()
                .renew(book, now);
        }
        let (verdict, after, headers) = {
            let mut places = self.all();
            let p = places.entry(org.to_owned()).or_default();
            let (verdict, after) = p.ask(req, now);
            (verdict, after, p.headers())
        };
        if let Some(b) = after.breach.filter(|b| b.enforced) {
            let r = &b.request;
            let place = r.path.clone().or_else(|| r.operation.clone());
            let of = (r.surface.as_str(), r.app.as_str());
            write_down(records, org, &b.block, of, place, b.hits).await?;
        }
        if let Some((rule, n)) = after.alert {
            tell(records, org, &rule, n).await?;
        }
        Ok(verdict.shown(headers))
    }

    /// Adds the counts of this process to the hours everyone reads.
    pub async fn flush(&self, records: &Records) -> ApiResult<()> {
        let mut all = Vec::new();
        for (org, place) in self.all().iter_mut() {
            all.push((org.clone(), place.take_counts()));
        }
        for (org, counts) in all {
            add(records, &org, &counts).await?;
        }
        Ok(())
    }
}

/// Adds counts to their hours. Answers the refusals of each rule before and after.
async fn add(records: &Records, org: &str, counts: &[Count]) -> ApiResult<Vec<(String, i64, i64)>> {
    let mut rules = Vec::new();
    for c in counts {
        let (hour, kind, name, t) = (c.hour, &c.kind, &c.name, c.tally);
        let id = format!("{org}|{hour}|{kind}|{name}");
        let what = doc! {
            "$inc": { "requests": t.requests, "refused": t.refused, "watched": t.watched },
            "$setOnInsert": { "orgId": org, "hour": DateTime::from_millis(hour), "kind": kind, "name": name },
        };
        let now = hours(records)
            .find_one_and_update(doc! { "_id": id }, what)
            .upsert(true)
            .return_document(ReturnDocument::After)
            .await?;
        if kind == "rule" {
            let refused = now.map_or(0, |d| d.get_i64("refused").unwrap_or(0));
            rules.push((name.clone(), refused - t.refused, refused));
        }
    }
    Ok(rules)
}

fn hours(records: &Records) -> Collection<Document> {
    records.db.collection(HOURS)
}

pub async fn ensure_indexes(db: &Database) -> mongodb::error::Result<()> {
    let c = db.collection::<Document>(HOURS);
    let gone = IndexOptions::builder()
        .expire_after(std::time::Duration::from_secs(KEPT_SECONDS))
        .build();
    let by_hour = IndexModel::builder()
        .keys(doc! { "hour": 1 })
        .options(gone)
        .build();
    let by_org = IndexModel::builder()
        .keys(doc! { "orgId": 1, "hour": 1 })
        .build();
    c.create_indexes([by_hour, by_org]).await?;
    Ok(())
}

fn block_of(r: &RecordView) -> Block {
    let word = |k: &str| text(&r.values, k).unwrap_or_default();
    let at = |k: &str| text(&r.values, k).as_deref().and_then(parse);
    Block {
        client: word("client"),
        key_by: word("keyBy"),
        rule: word("rule"),
        since: at("liftedAt").or_else(|| at("blockedAt")).unwrap_or(0),
        until: at("expiresAt"),
    }
}

/// Everything a limiter goes by, and whether DashApp's own portals go by it too.
async fn book(records: &Records, org: &str, now: i64) -> ApiResult<(Book, bool)> {
    let mut rules = rules_in_order(records, org).await?;
    rules.retain(|r| r.enabled);
    let with = |status: &str| {
        let mut only = Map::new();
        only.insert("status".into(), json!(status));
        async move { records.all(org, BLOCKED, &only).await }
    };
    let blocks = with("blocked").await?.iter().map(block_of).collect();
    let mut lifted: Vec<Block> = with("lifted").await?.iter().map(block_of).collect();
    lifted.retain(|b| b.since > now - LIFTED_MS);
    let all = settings::merged(store::settings(&records.db, org).await?.as_ref());
    let own = settings::limits(&all);
    let book = Book {
        global: settings::global(&all),
        headers: own.headers,
        log: own.log,
        alert_after: own.alert_after,
        rules,
        blocks,
        lifted,
    };
    Ok((book, own.portals))
}

async fn rules_in_order(records: &Records, org: &str) -> ApiResult<Vec<Rule>> {
    let all = every(records, org, RULES).await?;
    let mut rules: Vec<Rule> = all.iter().map(Rule::from_record).collect();
    rules.sort_by(|a, b| a.priority.cmp(&b.priority).then_with(|| a.id.cmp(&b.id)));
    Ok(rules)
}

/// Somebody changed what the limiter goes by: it reads it again, and the portals hear of it.
pub async fn changed(records: &Records, live: &Live, org: &str) {
    live.forget(org);
    if let Err(e) = tell_portals(records, org, false).await {
        tracing::warn!(org, error = %e.message, "telling the portals about the rate limits failed");
    }
}

/// Tells every portal the rules of an organization that count for DashApp itself, when they are not what was told last
/// or a portal asks (`again`); and once that they count no more.
async fn tell_portals(records: &Records, org: &str, again: bool) -> ApiResult<()> {
    let now = now_ms();
    let (mut book, portals) = book(records, org, now).await?;
    let told = table(records, TOLD);
    let last = told.find_one(doc! { "_id": org }).await?;
    let known = last.as_ref().and_then(|d| d.get_str("what").ok());
    if !portals && known.is_none_or(|k| k == "off") {
        return Ok(());
    }
    // Every portal makes its own short blocks; what they hear of each other's is the newest.
    book.blocks.sort_by_key(|b| std::cmp::Reverse(b.since));
    book.blocks.truncate(BLOCKS_TOLD);
    let book = portals.then_some(book);
    let what = match &book {
        Some(b) => store::digest(&json!(b).to_string()),
        None => "off".into(),
    };
    if !again && known == Some(what.as_str()) {
        return Ok(());
    }
    if records.events {
        let data = json!(Told { at: now, book });
        let ev = Envelope::new(traffic::RULES, "tech", org, SYSTEM, 0, data);
        table(records, OUTBOX).insert_one(ev.outbox_doc()).await?;
        records.outbox_ready.notify_one();
    }
    let set = doc! { "$set": { "what": what, "at": DateTime::from_millis(now) } };
    told.update_one(doc! { "_id": org }, set)
        .upsert(true)
        .await?;
    Ok(())
}

/// What the portals refused and counted, and a portal that starts and asks for the rules.
pub async fn on_event(records: &Records, ev: &Envelope) -> ApiResult<()> {
    if ev.kind == SNAPSHOT_REQUEST {
        for org in table(records, TOLD).distinct("_id", doc! {}).await? {
            tell_portals(records, org.as_str().unwrap_or_default(), true).await?;
        }
        return Ok(());
    }
    let blocked = ev.kind == format!("{}.{}.created", ev.source, traffic::BLOCKED);
    let counted = ev.kind == format!("{}.{}", ev.source, traffic::COUNTS);
    if !blocked && !counted || ev.actor != traffic::ACTOR {
        return Ok(());
    }
    let (book, portals) = book(records, &ev.org_id, now_ms()).await?;
    if !portals {
        return Ok(());
    }
    if counted {
        let counts: Vec<Count> =
            serde_json::from_value(ev.data["counts"].clone()).unwrap_or_default();
        for (id, before, after) in add(records, &ev.org_id, &counts).await? {
            let alert = i64::try_from(book.alert_after).unwrap_or(i64::MAX);
            let rule = book.rules.iter().find(|r| r.id == id && r.notify_team);
            if let Some(rule) = rule.filter(|_| before < alert && after >= alert) {
                tell(records, &ev.org_id, rule, after.unsigned_abs()).await?;
            }
        }
        return Ok(());
    }
    let b: Blocked = serde_json::from_value(ev.data["values"].clone()).unwrap_or_default();
    if b.mode == "enforce" && !b.client.is_empty() {
        let block = Block {
            client: b.client,
            key_by: b.key_by,
            rule: b.rule_id,
            since: b.at,
            until: b.until,
        };
        let of = (b.surface.as_str(), b.app.as_str());
        write_down(records, &ev.org_id, &block, of, Some(b.path), b.hits).await?;
    }
    Ok(())
}

/// A breach as a record people read, and lift.
async fn write_down(
    records: &Records,
    org: &str,
    b: &Block,
    (surface, app): (&str, &str),
    place: Option<String>,
    hits: i64,
) -> ApiResult<()> {
    let values = json!({
        "client": b.client, "keyBy": b.key_by, "surface": surface, "app": app, "rule": b.rule, "hits": hits,
        "status": "blocked", "blockedAt": format(b.since), "expiresAt": b.until.map(format),
        "reason": place.map(|p| format!("Went over the limit at {}", p.chars().take(200).collect::<String>())),
    });
    let values = values.as_object().cloned().unwrap_or_default();
    records
        .create(org, BLOCKED, &values, None, &Actor::person(SYSTEM))
        .await?;
    Ok(())
}

/// Tells the other portals, once an hour for one rule: an alert rule in Logs or a workflow sends it on.
async fn tell(records: &Records, org: &str, rule: &Rule, refused: u64) -> ApiResult<()> {
    let title = format!("{} refused {refused} requests this hour", rule.name);
    let values = json!({ "rule": rule.id, "name": rule.name, "refused": refused, "limit": rule.limit,
        "windowSeconds": rule.window_seconds, "keyBy": rule.key_by });
    publish(records, org, "rate-limit-alerts", &title, values, SYSTEM).await
}

/// Once a minute: the counts are kept, blocks whose time is up are closed, and old ones go.
pub async fn sweep(records: &Records, live: &Live) -> Result<(), String> {
    live.flush(records).await.map_err(|e| e.message)?;
    for org in portal_engine::schedule::orgs(records).await? {
        close(records, &org, now_ms())
            .await
            .map_err(|e| e.message)?;
        // A rule changed elsewhere, or a block a portal made that the others do not know yet.
        tell_portals(records, &org, false)
            .await
            .map_err(|e| e.message)?;
    }
    Ok(())
}

async fn close(records: &Records, org: &str, now: i64) -> ApiResult<()> {
    let all = settings::merged(store::settings(&records.db, org).await?.as_ref());
    let blocks = records.coll(BLOCKED);
    let over = doc! { "orgId": org, "values.status": "blocked", "values.expiresAt": { "$lt": format(now) } };
    let done = doc! { "$set": { "values.status": "expired", "updatedAt": DateTime::now() }, "$inc": { "version": 1_i64 } };
    blocks.update_many(over, done).await?;
    let before = DateTime::from_millis(now - settings::limits(&all).log_days * DAY_MS);
    let old = doc! { "orgId": org, "values.status": { "$ne": "blocked" }, "createdAt": { "$lt": before } };
    blocks.delete_many(old).await?;
    Ok(())
}

// ---- What the pages show ----

type Named = BTreeMap<String, Tally>;

/// The counts of the last 24 hours: per hour, and per system, rule and caller.
async fn day(
    records: &Records,
    org: &str,
    now: i64,
) -> ApiResult<(Vec<Value>, HashMap<String, Named>)> {
    let last = now.div_euclid(HOUR_MS) * HOUR_MS;
    let first = last - (SHOWN - 1) * HOUR_MS;
    let rows: Vec<Document> = hours(records)
        .find(doc! { "orgId": org, "hour": { "$gte": DateTime::from_millis(first) } })
        .await?
        .try_collect()
        .await?;
    let mut by_hour = vec![Tally::default(); 24];
    let mut named: HashMap<String, Named> = HashMap::new();
    for row in &rows {
        let n = |k: &str| row.get_i64(k).unwrap_or(0);
        let word = |k: &str| row.get_str(k).unwrap_or_default().to_owned();
        let add = |t: &mut Tally| {
            t.requests += n("requests");
            t.refused += n("refused");
            t.watched += n("watched");
        };
        let at = row.get_datetime("hour").map_or(0, |d| d.timestamp_millis());
        let slot = usize::try_from((at - first) / HOUR_MS).ok();
        if word("kind") == "system"
            && let Some(t) = slot.and_then(|i| by_hour.get_mut(i))
        {
            add(t);
        }
        add(named
            .entry(word("kind"))
            .or_default()
            .entry(word("name"))
            .or_default());
    }
    let shown = (0_i64..)
        .zip(&by_hour)
        .map(|(i, t)| json!({ "at": format(first + i * HOUR_MS), "requests": t.requests, "refused": t.refused }))
        .collect();
    Ok((shown, named))
}

fn shown(name: &str, t: &Tally) -> Value {
    json!({ "name": name, "requests": t.requests, "refused": t.refused, "watched": t.watched })
}

/// Requests, refusals and the busiest callers of the last 24 hours.
async fn stats(
    State(s): State<AppState>,
    Extension(live): Extension<Live>,
    h: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    platform(&s, &h, &org).await?;
    live.flush(&s.records).await?;
    let (hours, named) = day(&s.records, &org, now_ms()).await?;
    let nothing = Named::new();
    let of = |kind: &str| named.get(kind).unwrap_or(&nothing);
    let mut total = Tally::default();
    for t in of("system").values() {
        total.requests += t.requests;
        total.refused += t.refused;
        total.watched += t.watched;
    }
    let mut callers: Vec<(&String, &Tally)> = of("caller").iter().collect();
    callers.sort_by(|a, b| b.1.requests.cmp(&a.1.requests).then_with(|| a.0.cmp(b.0)));
    let callers: Vec<Value> = callers
        .iter()
        .take(5)
        .map(|(n, t)| shown(&client_of(n), t))
        .collect();
    let rules: Vec<Value> = of("rule").iter().map(|(n, t)| shown(n, t)).collect();
    Ok(Json(
        json!({ "total": shown("", &total), "hours": hours, "callers": callers, "rules": rules }),
    ))
}

async fn systems(
    State(s): State<AppState>,
    Extension(live): Extension<Live>,
    h: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    platform(&s, &h, &org).await?;
    live.flush(&s.records).await?;
    let rules: Vec<Rule> = every(&s.records, &org, RULES)
        .await?
        .iter()
        .map(Rule::from_record)
        .collect();
    let blocked = every(&s.records, &org, BLOCKED).await?;
    let (_, named) = day(&s.records, &org, now_ms()).await?;
    let asked = named.get("system").cloned().unwrap_or_default();
    Ok(Json(
        json!({ "systems": ratelimit::systems(&rules, &blocked, &asked.into_iter().map(|(n, t)| (n, (t.requests, t.refused))).collect()) }),
    ))
}

#[derive(Deserialize)]
struct Switch {
    enabled: bool,
}

async fn switch_rule(
    State(s): State<AppState>,
    Extension(live): Extension<Live>,
    h: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(body): Json<Versioned<Switch>>,
) -> ApiResult<Json<Value>> {
    let user = platform(&s, &h, &org).await?;
    let mut rule = live_record(&s.records, &org, RULES, &id, "Rule not found").await?;
    rule.version = body.version;
    let mut changes = Map::new();
    changes.insert("enabled".into(), json!(body.input.enabled));
    let saved = set(&s.records, &org, RULES, &rule, changes, &user.email).await?;
    changed(&s.records, &live, &org).await;
    Ok(Json(json!({ "rule": saved })))
}

async fn delete_rule(
    State(s): State<AppState>,
    Extension(live): Extension<Live>,
    h: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<StatusCode> {
    let user = platform(&s, &h, &org).await?;
    live_record(&s.records, &org, RULES, &id, "Rule not found").await?;
    let by = Actor::person(&user.email);
    s.records
        .set_deleted(&org, RULES, &id, true, None, &by)
        .await?;
    changed(&s.records, &live, &org).await;
    Ok(StatusCode::NO_CONTENT)
}

fn lifted(by: &str) -> Map<String, Value> {
    let mut changes = Map::new();
    changes.insert("status".into(), json!("lifted"));
    changes.insert("liftedBy".into(), json!(by));
    changes.insert("liftedAt".into(), json!(format(now_ms())));
    changes
}

async fn lift_block(
    State(s): State<AppState>,
    Extension(live): Extension<Live>,
    h: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let user = platform(&s, &h, &org).await?;
    let r = live_record(&s.records, &org, BLOCKED, &id, "Blocked client not found").await?;
    if text(&r.values, "status").as_deref() != Some("blocked") {
        return Err(clash("This client is no longer blocked."));
    }
    let saved = set(
        &s.records,
        &org,
        BLOCKED,
        &r,
        lifted(&user.email),
        &user.email,
    )
    .await?;
    changed(&s.records, &live, &org).await;
    Ok(Json(json!({ "client": saved })))
}

/// Lets everybody in again, at most 500 at a time.
async fn lift_all(
    State(s): State<AppState>,
    Extension(live): Extension<Live>,
    h: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let user = platform(&s, &h, &org).await?;
    let mut only = Map::new();
    only.insert("status".into(), json!("blocked"));
    let all = s.records.all(&org, BLOCKED, &only).await?;
    let now = 500.min(all.len());
    for r in &all[..now] {
        set(
            &s.records,
            &org,
            BLOCKED,
            r,
            lifted(&user.email),
            &user.email,
        )
        .await?;
    }
    changed(&s.records, &live, &org).await;
    Ok(Json(json!({ "lifted": now, "left": all.len() - now })))
}

pub fn router(live: Live) -> Router<AppState> {
    let t = "/o/{org}/tech";
    Router::new()
        .route(&format!("{t}/rate-limits/stats"), get(stats))
        .route(&format!("{t}/rate-limits/systems"), get(systems))
        .route(
            &format!("{t}/rate-limits/rules/{{id}}"),
            delete(delete_rule),
        )
        .route(
            &format!("{t}/rate-limits/rules/{{id}}/switch"),
            post(switch_rule),
        )
        .route(&format!("{t}/blocked/{{id}}/lift"), post(lift_block))
        .route(&format!("{t}/blocked/lift-all"), post(lift_all))
        .layer(Extension(live))
}

async fn check(
    State(s): State<AppState>,
    Extension(live): Extension<Live>,
    h: HeaderMap,
    Json(req): Json<Request>,
) -> ApiResult<Json<Value>> {
    let (org, _) = keys::opened_at(&s, &h, "limits", PER_ADDRESS, PER_ORG).await?;
    Ok(Json(live.check(&s.records, &org, &req).await?))
}

pub fn public_router(live: Live) -> Router<AppState> {
    Router::new()
        .route("/tech/v1/limits/check", post(check))
        .layer(Extension(live))
}
