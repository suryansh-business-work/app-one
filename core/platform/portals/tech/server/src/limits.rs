//! Rate limits at work. A server asks `POST /api/tech/v1/limits/check` (a key for `limits`) before it answers a
//! request, and hears whether it may go on, with the headers to pass along. Counters live in this process; who is
//! blocked is a record of `blocked-clients`, so a restart forgets nobody and lifting a block works at once. Counts per
//! hour go to `tech_limit_hours` once a minute: which system asks how much, which rule stops how much, who asks most.

use crate::clock::{DAY_MS, HOUR_MS, format, now_ms, parse, text};
use crate::keys;
use crate::monitors::publish;
use crate::ratelimit::{
    self, Counter, Global, Request, Rule, ip_listed, is_exempt, limit_key, normalise_app,
    normalise_surface, rule_matches,
};
use crate::routes::{Versioned, clash, every, live_record, platform, set};
use crate::{settings, store};
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{delete, get, post};
use axum::{Extension, Json, Router};
use futures::TryStreamExt;
use mongodb::bson::{DateTime, Document, doc};
use mongodb::options::IndexOptions;
use mongodb::{Collection, Database, IndexModel};
use portal_engine::error::ApiResult;
use portal_engine::http::AppState;
use portal_engine::ratelimit::Limit;
use portal_engine::records::{Actor, RecordView, Records};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

pub const RULES: &str = "rate-limit-rules";
pub const BLOCKED: &str = "blocked-clients";
const SYSTEM: &str = "limits@tech";
const HOURS: &str = "tech_limit_hours";
/// How long rules, settings and blocks are used before they are read again.
const FRESH_MS: i64 = 5_000;
/// Hours shown, and days the counts are kept.
const SHOWN: i64 = 24;
const KEPT_SECONDS: u64 = 7 * 86_400;
/// Callers counted by name in one hour; past it only the totals grow.
const CALLERS: usize = 500;
/// Counters held at once, over all callers of an organization.
const COUNTERS: usize = 20_000;
/// Blocks written down in one minute; the rest are kept in memory only.
const WRITTEN: u32 = 200;
const PER_ADDRESS: Limit = Limit::per_minute(12_000, u32::MAX);
const PER_ORG: Limit = Limit::per_minute(u32::MAX, 60_000);

/// A caller that may not come in: until a moment, or until somebody lifts it.
#[derive(Debug, Clone, PartialEq)]
struct Block {
    client: String,
    key_by: String,
    rule: String,
    until: Option<i64>,
}

impl Block {
    fn of(r: &RecordView) -> Self {
        let word = |k: &str| text(&r.values, k).unwrap_or_default();
        Self {
            client: word("client"),
            key_by: word("keyBy"),
            rule: word("rule"),
            until: text(&r.values, "expiresAt").as_deref().and_then(parse),
        }
    }

    fn open(&self, now: i64) -> bool {
        self.until.is_none_or(|u| u > now)
    }

    /// Is this request from the blocked caller? An address may be written as a range.
    fn is_of(&self, req: &Request) -> bool {
        if self.key_by == "ip" {
            return !req.ip.is_empty() && ip_listed(std::slice::from_ref(&self.client), &req.ip);
        }
        let counted = Rule {
            key_by: self.key_by.clone(),
            ..Rule::default()
        };
        limit_key(&counted, req).is_some_and(|k| client_of(&k).eq_ignore_ascii_case(&self.client))
    }
}

/// The caller as a block names it: the key without its kind.
fn client_of(key: &str) -> String {
    match key.split_once(':') {
        Some(("sys", system)) => system.replacen(':', "/", 1),
        Some((_, who)) => who.to_owned(),
        None => "everyone".into(),
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq)]
struct Tally {
    requests: i64,
    refused: i64,
    /// Over a limit that only watches.
    watched: i64,
}

/// What the limiter says about one request.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Verdict {
    pub allowed: bool,
    pub outcome: &'static str,
    rule: String,
    message: String,
    retry_after: i64,
    /// The tightest rule that counted: its limit, what is left, and seconds until it starts again.
    left: Option<(i64, i64, i64)>,
}

impl Verdict {
    fn let_in(outcome: &'static str) -> Self {
        Self {
            allowed: true,
            outcome,
            ..Self::default()
        }
    }

    fn stop(outcome: &'static str, message: &str, retry_after: i64) -> Self {
        Self {
            outcome,
            message: message.to_owned(),
            retry_after,
            ..Self::default()
        }
    }

    fn shown(&self, headers: bool) -> Value {
        let mut head = Map::new();
        if headers {
            if let Some((limit, remaining, reset)) = self.left {
                head.insert("RateLimit-Limit".into(), json!(limit.to_string()));
                head.insert("RateLimit-Remaining".into(), json!(remaining.to_string()));
                head.insert("RateLimit-Reset".into(), json!(reset.to_string()));
            }
            if !self.allowed {
                head.insert("Retry-After".into(), json!(self.retry_after.to_string()));
            }
        }
        json!({ "allowed": self.allowed, "outcome": self.outcome, "rule": self.rule, "message": self.message,
            "retryAfter": self.retry_after, "headers": head })
    }
}

/// What else one request led to: a new block to write down, and an alert to send.
#[derive(Debug, Default)]
struct After {
    block: Option<(Block, Request, i64)>,
    alert: Option<(Rule, u64)>,
}

/// One organization's rules and counters.
#[derive(Default)]
struct Place {
    read_at: i64,
    global: Global,
    headers: bool,
    log: bool,
    alert_after: u64,
    rules: Vec<Rule>,
    listed: Vec<Block>,
    /// Blocks made here, until they are read back.
    made: Vec<Block>,
    counters: HashMap<(String, String), Counter>,
    tallies: HashMap<(i64, &'static str, String), Tally>,
    refusals: HashMap<(i64, String), u64>,
    written: (i64, u32),
}

impl Place {
    fn count(&mut self, hour: i64, kind: &'static str, name: &str, with: impl Fn(&mut Tally)) {
        let key = (hour, kind, name.to_owned());
        let crowded = kind == "caller"
            && !self.tallies.contains_key(&key)
            && self.tallies.keys().filter(|k| k.1 == kind).count() >= CALLERS;
        if !crowded {
            with(self.tallies.entry(key).or_default());
        }
    }

    /// Counts a refusal of a rule; the rule, when this is the one that should tell the team.
    fn refuse(&mut self, rule: &Rule, hour: i64) -> Option<(Rule, u64)> {
        self.refusals.retain(|(h, _), _| *h == hour);
        let n = self.refusals.entry((hour, rule.id.clone())).or_default();
        *n += 1;
        (rule.notify_team && *n == self.alert_after).then(|| (rule.clone(), *n))
    }

    fn enforces(&self, rule: &Rule) -> bool {
        !self.global.monitor_only && rule.mode == "enforce"
    }

    /// The block that stops this request: its rule must still govern it, a block without a rule stops everything.
    fn stopped_by(&self, req: &Request, now: i64) -> Option<(Block, Option<Rule>)> {
        if self.global.monitor_only {
            return None;
        }
        self.made.iter().chain(&self.listed).find_map(|b| {
            if !b.open(now) || !b.is_of(req) {
                return None;
            }
            if b.rule.is_empty() {
                return Some((b.clone(), None));
            }
            let rule = self.rules.iter().find(|r| r.id == b.rule)?;
            let governs = rule_matches(rule, req)
                && self.enforces(rule)
                && !is_exempt(rule, req, &self.global.exempt_roles);
            governs.then(|| (b.clone(), Some(rule.clone())))
        })
    }

    fn ask(&mut self, raw: &Request, now: i64) -> (Verdict, After) {
        let req = Request {
            surface: normalise_surface(Some(&raw.surface)),
            app: normalise_app(Some(&raw.app)),
            channel: raw.channel.trim().to_lowercase(),
            ..raw.clone()
        };
        let hour = now.div_euclid(HOUR_MS) * HOUR_MS;
        let (verdict, after) = self.judge(&req, now, hour);
        let refused = i64::from(!verdict.allowed);
        let watched = i64::from(verdict.outcome == "over");
        let system = format!("{}/{}", req.surface, req.app);
        let by_user = Rule {
            key_by: "ip-user".into(),
            ..Rule::default()
        };
        let caller = limit_key(&by_user, &req);
        for (kind, name) in [("system", Some(system)), ("caller", caller)] {
            if let Some(name) = name {
                self.count(hour, kind, &name, |t| {
                    t.requests += 1;
                    t.refused += refused;
                    t.watched += watched;
                });
            }
        }
        (verdict, after)
    }

    fn judge(&mut self, req: &Request, now: i64, hour: i64) -> (Verdict, After) {
        let none = After::default;
        if !self.global.enabled {
            return (Verdict::let_in("off"), none());
        }
        if !req.ip.is_empty() && ip_listed(&self.global.allow_ips, &req.ip) {
            return (Verdict::let_in("allow-listed"), none());
        }
        let usual = self.global.default_message.clone();
        if !req.ip.is_empty() && ip_listed(&self.global.block_ips, &req.ip) {
            return (Verdict::stop("block-listed", &usual, 3600), none());
        }
        if let Some((block, rule)) = self.stopped_by(req, now) {
            let wait = block.until.map_or(3600, |u| seconds(u - now));
            let mut v = Verdict::stop("blocked", &usual, wait);
            let mut after = none();
            if let Some(rule) = rule {
                v.rule.clone_from(&rule.name);
                v.message = rule.message.clone().unwrap_or(usual);
                self.count(hour, "rule", &rule.id, |t| t.refused += 1);
                after.alert = self.refuse(&rule, hour);
            }
            return (v, after);
        }
        self.through(req, now, hour)
    }

    /// Counts the request with every rule that governs it, until one is over its limit.
    fn through(&mut self, req: &Request, now: i64, hour: i64) -> (Verdict, After) {
        let mut verdict = Verdict::let_in("passed");
        for rule in self.rules.clone() {
            if !rule_matches(&rule, req) || is_exempt(&rule, req, &self.global.exempt_roles) {
                continue;
            }
            let Some(key) = limit_key(&rule, req) else {
                continue;
            };
            let used = self.consume(&rule, &key, now);
            self.count(hour, "rule", &rule.id, |t| t.requests += 1);
            if used.exceeded && self.enforces(&rule) {
                return self.over(&rule, &key, req, &used, (now, hour));
            }
            if used.exceeded {
                self.count(hour, "rule", &rule.id, |t| t.watched += 1);
                verdict.outcome = "over";
                continue;
            }
            if verdict
                .left
                .is_none_or(|(_, left, _)| used.remaining < left)
            {
                verdict.left = Some((rule.limit, used.remaining, used.reset_seconds));
            }
        }
        (verdict, After::default())
    }

    fn consume(&mut self, rule: &Rule, key: &str, now: i64) -> ratelimit::Consumed {
        if self.counters.len() >= COUNTERS {
            self.counters.retain(|_, c| c.in_use(now));
            if self.counters.len() >= COUNTERS {
                self.counters.clear();
            }
        }
        let at = (rule.id.clone(), key.to_owned());
        let counter = self.counters.entry(at).or_default();
        let used = counter.consume(
            &rule.algorithm,
            rule.limit,
            rule.window_seconds,
            rule.burst,
            now,
        );
        counter.trim(rule.limit, now);
        used
    }

    fn over(
        &mut self,
        rule: &Rule,
        key: &str,
        req: &Request,
        used: &ratelimit::Consumed,
        (now, hour): (i64, i64),
    ) -> (Verdict, After) {
        let wait = if rule.block_seconds > 0 {
            rule.block_seconds
        } else {
            used.reset_seconds
        };
        let message = rule
            .message
            .as_ref()
            .unwrap_or(&self.global.default_message);
        let mut verdict = Verdict::stop("limited", message, wait);
        verdict.rule.clone_from(&rule.name);
        verdict.left = Some((rule.limit, 0, wait));
        self.count(hour, "rule", &rule.id, |t| t.refused += 1);
        let block = Block {
            client: client_of(key),
            key_by: rule.key_by.clone(),
            rule: rule.id.clone(),
            until: Some(now + wait * 1000),
        };
        self.made.retain(|b| b.open(now));
        self.made.push(block.clone());
        let minute = now.div_euclid(60_000);
        if self.written.0 != minute {
            self.written = (minute, 0);
        }
        self.written.1 += 1;
        let write = self.log && self.written.1 <= WRITTEN;
        let after = After {
            block: write.then(|| (block, req.clone(), used.count)),
            alert: self.refuse(rule, hour),
        };
        (verdict, after)
    }
}

fn seconds(ms: i64) -> i64 {
    ms.div_euclid(1000).max(0) + 1
}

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
            p.made.clear();
        }
    }

    fn stale(&self, org: &str, now: i64) -> bool {
        self.all()
            .get(org)
            .is_none_or(|p| now - p.read_at >= FRESH_MS)
    }

    async fn read(&self, records: &Records, org: &str, now: i64) -> ApiResult<()> {
        let mut rules: Vec<Rule> = every(records, org, RULES)
            .await?
            .iter()
            .map(Rule::from_record)
            .collect();
        rules.sort_by(|a, b| a.priority.cmp(&b.priority).then_with(|| a.id.cmp(&b.id)));
        let mut only = Map::new();
        only.insert("status".into(), json!("blocked"));
        let listed = records.all(org, BLOCKED, &only).await?;
        let all = settings::merged(store::settings(&records.db, org).await?.as_ref());
        let (global, own) = (settings::global(&all), settings::limits(&all));
        let mut places = self.all();
        let p = places.entry(org.to_owned()).or_default();
        p.read_at = now;
        p.global = global;
        (p.headers, p.log, p.alert_after) = (own.headers, own.log, own.alert_after);
        p.rules = rules;
        p.listed = listed.iter().map(Block::of).collect();
        Ok(())
    }

    /// One request of one organization, counted and judged; what it led to is written down.
    pub async fn check(&self, records: &Records, org: &str, req: &Request) -> ApiResult<Value> {
        let now = now_ms();
        if self.stale(org, now) {
            self.read(records, org, now).await?;
        }
        let (verdict, after, headers) = {
            let mut places = self.all();
            let p = places.entry(org.to_owned()).or_default();
            let (verdict, after) = p.ask(req, now);
            (verdict, after, p.headers)
        };
        if let Some((block, req, hits)) = after.block {
            write_down(records, org, &block, &req, hits, now).await?;
        }
        if let Some((rule, n)) = after.alert {
            tell(records, org, &rule, n).await?;
        }
        Ok(verdict.shown(headers))
    }

    /// Adds the counts of this process to the hours everyone reads.
    pub async fn flush(&self, records: &Records) -> ApiResult<()> {
        let mut rows = Vec::new();
        for (org, place) in self.all().iter_mut() {
            for ((hour, kind, name), t) in std::mem::take(&mut place.tallies) {
                rows.push((org.clone(), hour, kind, name, t));
            }
        }
        for (org, hour, kind, name, t) in rows {
            let id = format!("{org}|{hour}|{kind}|{name}");
            let what = doc! {
                "$inc": { "requests": t.requests, "refused": t.refused, "watched": t.watched },
                "$setOnInsert": { "orgId": org, "hour": DateTime::from_millis(hour), "kind": kind, "name": name },
            };
            hours(records)
                .update_one(doc! { "_id": id }, what)
                .upsert(true)
                .await?;
        }
        Ok(())
    }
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

/// A breach as a record people read, and lift.
async fn write_down(
    records: &Records,
    org: &str,
    b: &Block,
    req: &Request,
    hits: i64,
    now: i64,
) -> ApiResult<()> {
    let place = req.path.clone().or_else(|| req.operation.clone());
    let values = json!({
        "client": b.client, "keyBy": b.key_by, "surface": req.surface, "app": req.app, "rule": b.rule, "hits": hits,
        "status": "blocked", "blockedAt": format(now), "expiresAt": b.until.map(format),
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
    live.forget(&org);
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
    live.forget(&org);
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
    live.forget(&org);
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
    live.forget(&org);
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

#[cfg(test)]
mod tests {
    use super::*;

    const T0: i64 = 1_797_649_200_000;

    fn place(rules: Vec<Rule>) -> Place {
        Place {
            global: Global {
                enabled: true,
                default_message: "Slow down".into(),
                ..Global::default()
            },
            log: true,
            alert_after: 2,
            rules,
            ..Place::default()
        }
    }

    fn rule(id: &str, limit: i64) -> Rule {
        Rule {
            id: id.into(),
            name: format!("Rule {id}"),
            limit,
            algorithm: "fixed-window".into(),
            notify_team: true,
            ..Rule::default()
        }
    }

    fn from(ip: &str) -> Request {
        Request {
            channel: "REST".into(),
            surface: "website".into(),
            app: "Shop".into(),
            ip: ip.into(),
            ..Request::default()
        }
    }

    #[test]
    fn a_caller_over_the_limit_waits_and_others_do_not() {
        let mut p = place(vec![rule("a", 2), rule("b", 50)]);
        let (v, after) = p.ask(&from("1.1.1.1"), T0);
        assert!(v.allowed && after.block.is_none());
        assert_eq!(v.left, Some((2, 1, 60)), "the tightest rule speaks");
        p.ask(&from("1.1.1.1"), T0 + 1);
        let (v, after) = p.ask(&from("1.1.1.1"), T0 + 2);
        assert_eq!((v.outcome, v.message.as_str()), ("limited", "Slow down"));
        assert!(after.block.is_some() && after.alert.is_none());
        // The next one is stopped by the block: nothing new is written, and the team hears of it once.
        let (v, after) = p.ask(&from("1.1.1.1"), T0 + 3);
        assert_eq!((v.outcome, v.rule.as_str()), ("blocked", "Rule a"));
        assert!(after.block.is_none());
        assert_eq!(after.alert.unwrap().1, 2);
        assert!(p.ask(&from("1.1.1.1"), T0 + 4).1.alert.is_none());
        assert!(p.ask(&from("2.2.2.2"), T0 + 5).0.allowed);
        assert!(p.ask(&from("1.1.1.1"), T0 + 61_000).0.allowed);
        let hour = T0.div_euclid(HOUR_MS) * HOUR_MS;
        let of = |kind, name: &str| p.tallies[&(hour, kind, name.to_owned())];
        assert_eq!(of("system", "website/shop").requests, 7);
        assert_eq!(of("rule", "a").refused, 3);
        assert_eq!(of("caller", "ip:1.1.1.1").refused, 3);
    }

    #[test]
    fn a_rule_that_watches_stops_nobody() {
        let mut watching = rule("a", 1);
        watching.mode = "monitor".into();
        let mut p = place(vec![watching]);
        p.ask(&from("1.1.1.1"), T0);
        let (v, after) = p.ask(&from("1.1.1.1"), T0);
        assert!(v.allowed && after.block.is_none());
        assert_eq!(v.outcome, "over");
        let mut all = place(vec![rule("a", 1)]);
        all.global.monitor_only = true;
        all.ask(&from("1.1.1.1"), T0);
        assert!(all.ask(&from("1.1.1.1"), T0).0.allowed);
    }

    #[test]
    fn lists_and_hand_made_blocks_come_first() {
        let mut p = place(vec![rule("a", 1)]);
        p.global.allow_ips = vec!["10.0.0.0/8".into()];
        p.global.block_ips = vec!["6.6.6.*".into()];
        assert_eq!(p.ask(&from("10.2.3.4"), T0).0.outcome, "allow-listed");
        assert_eq!(p.ask(&from("6.6.6.1"), T0).0.outcome, "block-listed");
        let by_hand = |client: &str, key_by: &str, rule: &str| Block {
            client: client.into(),
            key_by: key_by.into(),
            rule: rule.into(),
            until: None,
        };
        p.listed = vec![
            by_hand("7.7.7.0/24", "ip", ""),
            by_hand("website/shop", "system", "gone"),
            by_hand("Eve@Example.com", "user", ""),
        ];
        assert_eq!(p.ask(&from("7.7.7.9"), T0).0.outcome, "blocked");
        let mut eve = from("8.8.8.8");
        eve.user_id = Some("eve@example.com".into());
        assert_eq!(p.ask(&eve, T0).0.retry_after, 3600);
        assert!(p.ask(&from("8.8.8.8"), T0).0.allowed, "its rule is gone");
        p.global.enabled = false;
        assert_eq!(p.ask(&from("6.6.6.1"), T0).0.outcome, "off");
    }

    #[test]
    fn a_rule_without_a_caller_or_with_an_exempt_one_is_skipped() {
        let mut by_key = rule("a", 1);
        by_key.key_by = "api-key".into();
        let mut staff = rule("b", 1);
        staff.exempt_roles = vec!["staff".into()];
        let mut p = place(vec![by_key, staff]);
        let mut req = from("1.1.1.1");
        req.roles = vec!["staff".into()];
        for _ in 0..3 {
            let (v, _) = p.ask(&req, T0);
            assert!(v.allowed && v.left.is_none());
        }
    }

    #[test]
    fn answers_carry_headers_when_asked_for() {
        let mut v = Verdict::stop("limited", "Wait", 30);
        v.left = Some((5, 0, 30));
        let with = v.shown(true);
        assert_eq!(with["headers"]["Retry-After"], "30");
        assert_eq!(with["headers"]["RateLimit-Limit"], "5");
        assert_eq!(v.shown(false)["headers"], json!({}));
        assert_eq!(client_of("sys:website:shop"), "website/shop");
        assert_eq!(client_of("all"), "everyone");
    }

    #[test]
    fn memory_stays_bounded() {
        let mut p = place(vec![rule("a", 5)]);
        for i in 0..CALLERS + 20 {
            let ip = format!("9.9.{}.{}", i / 250, i % 250);
            p.ask(&from(&ip), T0);
        }
        assert_eq!(
            p.tallies.keys().filter(|k| k.1 == "caller").count(),
            CALLERS
        );
        for i in 0..COUNTERS {
            p.counters
                .insert(("old".into(), i.to_string()), Counter::default());
        }
        p.ask(&from("1.1.1.1"), T0);
        assert!(p.counters.len() < COUNTERS);
    }
}
