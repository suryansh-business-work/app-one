//! Monitors: every enabled address is opened at its own interval, and what came back is kept as single checks for a week
//! and as one line per day for a little over a year. A monitor is down after two failed checks in a row, so one lost
//! packet is no outage. Going down can open an incident, and coming back closes it.
//!
//! What a monitor last saw lives in `tech_monitor_state`, not on its record, so a check every minute makes no new
//! version of the record and no event. Only a change (down, up) is told, as `tech.monitor-changes.created`.

use crate::clock::{
    DAY_MS, MINUTE_MS, day_of, day_start, flag, format, list, now_ms, number, text,
};
use crate::incidents;
use crate::probe::{self, Answer, Net};
use crate::routes::{every, field_error, live_record};
use futures::{StreamExt, TryStreamExt};
use mongodb::bson::{Bson, DateTime, Document, doc};
use mongodb::options::IndexOptions;
use mongodb::{Collection, Database, IndexModel};
use portal_engine::error::ApiResult;
use portal_engine::events::{Envelope, OUTBOX};
use portal_engine::extension::{Draft, WriteKind};
use portal_engine::records::{Actor, RecordView, Records};
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashMap};
use std::time::Duration;

pub const MONITORS: &str = "monitors";
const STATE: &str = "tech_monitor_state";
const DAYS: &str = "tech_monitor_days";
const CHECKS: &str = "tech_monitor_checks";
/// Monitors one organization may have.
pub const MAX: usize = 50;
/// Failed checks in a row that make an outage.
const OUTAGE: i64 = 2;
/// Days of uptime a page shows.
pub const SHOWN_DAYS: i64 = 90;
const AT_ONCE: usize = 10;
/// Who a check writes as.
pub const SYSTEM: &str = "monitors@tech";

pub fn table(records: &Records, name: &str) -> Collection<Document> {
    records.db.collection(name)
}

/// An index that also drops what is older than `days`.
pub fn kept_for(keys: Document, days: u64) -> IndexModel {
    let keep = Duration::from_secs(days * 86_400);
    IndexModel::builder()
        .keys(keys)
        .options(IndexOptions::builder().expire_after(keep).build())
        .build()
}

pub async fn ensure_indexes(db: &Database) -> mongodb::error::Result<()> {
    let by_monitor = |last: &str| {
        IndexModel::builder()
            .keys(doc! { "orgId": 1, "monitorId": 1, last: -1 })
            .build()
    };
    db.collection::<Document>(CHECKS)
        .create_indexes([kept_for(doc! { "at": 1 }, 7), by_monitor("at")])
        .await?;
    db.collection::<Document>(DAYS)
        .create_indexes([kept_for(doc! { "at": 1 }, 400), by_monitor("day")])
        .await?;
    db.collection::<Document>(STATE)
        .create_index(IndexModel::builder().keys(doc! { "orgId": 1 }).build())
        .await?;
    Ok(())
}

/// A number MongoDB keeps in any of its kinds.
pub fn whole(d: &Document, key: &str) -> i64 {
    match d.get(key) {
        Some(Bson::Int32(n)) => i64::from(*n),
        Some(Bson::Int64(n)) => *n,
        #[allow(clippy::cast_possible_truncation)]
        Some(Bson::Double(n)) => *n as i64,
        Some(Bson::DateTime(t)) => t.timestamp_millis(),
        _ => 0,
    }
}

/// The last known state of a monitor.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct State {
    /// None until it answered once or failed twice.
    pub up: Option<bool>,
    pub since: i64,
    pub failures: i64,
    pub checked_at: i64,
    pub next_at: i64,
    pub status: Option<i64>,
    pub ms: i64,
    pub error: Option<String>,
    pub issuer: Option<String>,
    pub valid_to: Option<i64>,
    /// The incident it opened and that is still about this outage.
    pub incident: Option<String>,
}

impl State {
    fn from_doc(d: &Document) -> Self {
        let some = |k: &str| d.get_str(k).ok().map(str::to_owned);
        Self {
            up: d.get_bool("up").ok(),
            since: whole(d, "since"),
            failures: whole(d, "failures"),
            checked_at: whole(d, "checkedAt"),
            next_at: whole(d, "nextAt"),
            status: Some(whole(d, "status")).filter(|n| *n > 0),
            ms: whole(d, "ms"),
            error: some("error"),
            issuer: some("issuer"),
            valid_to: Some(whole(d, "validTo")).filter(|n| *n > 0),
            incident: some("incident"),
        }
    }

    /// The state after one more check.
    fn after(&self, ok: bool, answer: &Answer, now: i64) -> Self {
        let failures = if ok { 0 } else { self.failures + 1 };
        let up = if ok {
            Some(true)
        } else if failures >= OUTAGE {
            Some(false)
        } else {
            self.up
        };
        let certificate = answer.certificate.as_ref();
        Self {
            up,
            since: if up == self.up { self.since } else { now },
            failures,
            checked_at: now,
            next_at: self.next_at,
            status: answer.status.map(i64::from),
            ms: answer.ms,
            error: answer.error.clone(),
            issuer: certificate.map(|c| c.issuer.clone()),
            valid_to: certificate.map(|c| c.valid_to),
            incident: self.incident.clone(),
        }
    }

    fn shown(&self) -> Value {
        let at = |ms: i64| (ms > 0).then(|| format(ms));
        json!({
            "up": self.up,
            "since": at(self.since),
            "checkedAt": at(self.checked_at),
            "nextAt": at(self.next_at),
            "status": self.status,
            "ms": self.ms,
            "error": self.error,
            "incident": self.incident,
            "certificate": self.valid_to.map(|to| json!({
                "issuer": self.issuer,
                "validTo": format(to),
                "daysLeft": (to - now_ms()).div_euclid(DAY_MS),
            })),
        })
    }
}

/// Whether an answer means the address works: the status the monitor expects, or anything below 400.
fn works(values: &Map<String, Value>, answer: &Answer) -> bool {
    let Some(status) = answer.status.map(f64::from) else {
        return false;
    };
    number(values, "expectedStatus").map_or(status < 400.0, |want| (want - status).abs() < 0.5)
}

fn interval_ms(values: &Map<String, Value>) -> i64 {
    let minutes = text(values, "interval").and_then(|m| m.parse().ok());
    minutes.unwrap_or(5_i64).clamp(1, 60) * MINUTE_MS
}

/// The rules of a monitor that its form cannot check: an address we may open, and not too many of them.
pub async fn before_write(records: &Records, draft: &Draft) -> ApiResult<()> {
    if !matches!(draft.kind, WriteKind::Create | WriteKind::Update) {
        return Ok(());
    }
    probe::address(draft.text("url")).map_err(|m| field_error("url", m))?;
    if draft.kind == WriteKind::Create && every(records, &draft.org, MONITORS).await?.len() >= MAX {
        return Err(field_error(
            "name",
            format!("An organization has at most {MAX} monitors. Delete one first."),
        ));
    }
    Ok(())
}

/// Names that are no monitor of the organization are refused where a record says which services it touches; names that
/// were already there stay, so a renamed monitor does not lock an old record.
pub async fn check_services(records: &Records, draft: &Draft) -> ApiResult<()> {
    let wanted = list(&draft.values, "services");
    let before = draft
        .current
        .as_ref()
        .map(|c| list(&c.values, "services"))
        .unwrap_or_default();
    let fresh: Vec<&String> = wanted.iter().filter(|s| !before.contains(s)).collect();
    if fresh.is_empty() {
        return Ok(());
    }
    let names: Vec<String> = every(records, &draft.org, MONITORS)
        .await?
        .iter()
        .filter_map(|m| text(&m.values, "name"))
        .collect();
    match fresh.iter().find(|s| !names.contains(s)) {
        Some(odd) => Err(field_error(
            "services",
            format!("There is no monitor called \"{odd}\"."),
        )),
        None => Ok(()),
    }
}

/// One check of one monitor, with everything that follows from it. Answers its new state.
pub async fn run(
    records: &Records,
    net: &Net,
    org: &str,
    monitor: &RecordView,
) -> ApiResult<State> {
    let v = &monitor.values;
    let answer = net.check(&text(v, "url").unwrap_or_default()).await;
    let now = now_ms();
    let ok = works(v, &answer);
    let at = DateTime::from_millis(now);
    let error = answer.error.clone().map_or(Bson::Null, Bson::String);
    table(records, CHECKS)
        .insert_one(doc! {
            "orgId": org, "monitorId": &monitor.id, "at": at, "ok": ok, "ms": answer.ms,
            "status": answer.status.map_or(Bson::Null, |s| Bson::Int32(i32::from(s))), "error": error,
        })
        .await?;
    let day = day_of(now);
    let start = DateTime::from_millis(day_start(&day).unwrap_or(now));
    let mut sums = doc! { "total": 1_i64, "ok": i64::from(ok) };
    if ok {
        sums.insert("ms", answer.ms);
    }
    table(records, DAYS)
        .update_one(
            doc! { "_id": format!("{}:{day}", monitor.id) },
            doc! { "$inc": sums, "$setOnInsert": { "orgId": org, "monitorId": &monitor.id, "day": &day, "at": start } },
        )
        .upsert(true)
        .await?;
    let before = state_of(records, &monitor.id).await?;
    let mut after = before.after(ok, &answer, now);
    if before.up != Some(false) && after.up == Some(false) {
        after.incident = went_down(records, org, monitor, &after).await?;
        tell(records, org, monitor, &after).await?;
    } else if before.up == Some(false) && after.up == Some(true) {
        came_back(records, org, monitor, &before).await?;
        after.incident = None;
        tell(records, org, monitor, &after).await?;
    }
    save(records, org, &monitor.id, &after).await?;
    Ok(after)
}

async fn save(records: &Records, org: &str, id: &str, s: &State) -> ApiResult<()> {
    let text = |t: &Option<String>| t.clone().map_or(Bson::Null, Bson::String);
    let count = |n: Option<i64>| n.map_or(Bson::Null, Bson::Int64);
    table(records, STATE)
        .update_one(
            doc! { "_id": id },
            doc! { "$set": {
                "orgId": org, "up": s.up.map_or(Bson::Null, Bson::Boolean), "since": s.since,
                "failures": s.failures, "checkedAt": s.checked_at, "status": count(s.status), "ms": s.ms,
                "error": text(&s.error), "issuer": text(&s.issuer), "validTo": count(s.valid_to),
                "incident": text(&s.incident),
            } },
        )
        .upsert(true)
        .await?;
    Ok(())
}

async fn state_of(records: &Records, id: &str) -> ApiResult<State> {
    let row = table(records, STATE).find_one(doc! { "_id": id }).await?;
    Ok(row.as_ref().map(State::from_doc).unwrap_or_default())
}

async fn states(records: &Records, org: &str) -> ApiResult<HashMap<String, State>> {
    let rows: Vec<Document> = table(records, STATE)
        .find(doc! { "orgId": org })
        .await?
        .try_collect()
        .await?;
    Ok(rows
        .iter()
        .map(|d| {
            (
                d.get_str("_id").unwrap_or_default().to_owned(),
                State::from_doc(d),
            )
        })
        .collect())
}

/// Tells the other portals (and workflows) that a monitor went down or came back.
async fn tell(records: &Records, org: &str, m: &RecordView, s: &State) -> ApiResult<()> {
    let name = text(&m.values, "name").unwrap_or_default();
    let state = if s.up == Some(true) { "up" } else { "down" };
    let values = json!({
        "monitor": m.id, "name": name, "url": m.values.get("url"), "state": state, "since": format(s.since),
        "error": s.error, "status": s.status, "incident": s.incident,
    });
    publish(
        records,
        org,
        "monitor-changes",
        &format!("{name} is {state}"),
        values,
        SYSTEM,
    )
    .await
}

/// Puts an event of this portal in the outbox, in the shape of a created record.
pub async fn publish(
    records: &Records,
    org: &str,
    what: &str,
    title: &str,
    values: Value,
    by: &str,
) -> ApiResult<()> {
    let id = portal_engine::seal::token(12);
    let event = Envelope::new(
        &format!("tech.{what}.created"),
        "tech",
        org,
        by,
        0,
        json!({ "id": id, "title": title, "values": values, "changed": [] }),
    );
    table(records, OUTBOX)
        .insert_one(event.outbox_doc())
        .await?;
    records.outbox_ready.notify_one();
    Ok(())
}

/// Opens the incident of an outage, when the monitor asks for one and no planned work explains it.
async fn went_down(
    records: &Records,
    org: &str,
    m: &RecordView,
    s: &State,
) -> ApiResult<Option<String>> {
    let name = text(&m.values, "name").unwrap_or_default();
    let planned = incidents::under_way(records, org).await?;
    if !flag(&m.values, "autoIncident") || planned.iter().any(|w| touches(w, &name)) {
        return Ok(None);
    }
    let values = json!({
        "title": format!("{name} is not answering"), "severity": "sev2", "status": "investigating",
        "service": name, "services": [name], "public": flag(&m.values, "public"), "startedAt": format(s.since),
        "impact": format!("{name} cannot be reached or does not work as it should."),
    });
    let source = format!("tech.monitors:{}:{}", m.id, s.since);
    let values = values.as_object().cloned().unwrap_or_default();
    let made = records
        .create(
            org,
            incidents::INCIDENTS,
            &values,
            Some(source),
            &Actor::person(SYSTEM),
        )
        .await?;
    incidents::note(
        records,
        org,
        &made.id,
        "investigating",
        "Our checks get no answer. We are looking into it.",
        SYSTEM,
    )
    .await?;
    Ok(Some(made.id))
}

/// Closes the incident its outage opened, unless people resolved or deleted it already.
async fn came_back(records: &Records, org: &str, m: &RecordView, before: &State) -> ApiResult<()> {
    let Some(id) = &before.incident else {
        return Ok(());
    };
    let open = records
        .get(org, incidents::INCIDENTS, id)
        .await?
        .filter(|i| {
            i.deleted_at.is_none() && text(&i.values, "status").as_deref() != Some("resolved")
        });
    let Some(incident) = open else {
        return Ok(());
    };
    let minutes = (now_ms() - before.since).max(0) / MINUTE_MS + 1;
    let name = text(&m.values, "name").unwrap_or_default();
    let said = format!("{name} answers again, after about {minutes} min.");
    incidents::update(records, org, &incident, "resolved", &said, SYSTEM).await?;
    Ok(())
}

pub fn touches(r: &RecordView, name: &str) -> bool {
    list(&r.values, "services").iter().any(|s| s == name)
}

/// Checks every monitor that is due, in every active organization.
pub async fn sweep(records: &Records, net: &Net) -> Result<(), String> {
    let said = |e: portal_engine::error::ApiError| e.message;
    for org in portal_engine::schedule::orgs(records).await? {
        let monitors = every(records, &org, MONITORS).await.map_err(said)?;
        if monitors.is_empty() {
            continue;
        }
        let known = states(records, &org).await.map_err(said)?;
        let now = now_ms();
        let due: Vec<RecordView> = monitors
            .into_iter()
            .filter(|m| flag(&m.values, "enabled"))
            .filter(|m| known.get(&m.id).is_none_or(|s| s.next_at <= now))
            .collect();
        let org = org.as_str();
        futures::stream::iter(due)
            .for_each_concurrent(AT_ONCE, |m| async move {
                // Claimed first, a little early so a one-minute monitor is due again at the next tick.
                let next = now + interval_ms(&m.values) - MINUTE_MS / 4;
                let claimed = table(records, STATE)
                    .update_one(
                        doc! { "_id": &m.id },
                        doc! { "$set": { "orgId": org, "nextAt": next } },
                    )
                    .upsert(true)
                    .await;
                let done = match claimed {
                    Ok(_) => run(records, net, org, &m).await.map(|_| ()),
                    Err(e) => Err(e.into()),
                };
                if let Err(e) = done {
                    tracing::warn!(org, monitor = %m.id, error = %e.message, "a monitor was not checked");
                }
            })
            .await;
    }
    Ok(())
}

/// Uptime per day, as a share from 0 to 100.
#[derive(Debug, Default, Clone)]
struct Uptime {
    days: BTreeMap<String, (i64, i64, i64)>,
}

fn share(ok: i64, total: i64) -> Option<f64> {
    #[allow(clippy::cast_precision_loss)]
    (total > 0).then(|| (ok as f64 * 10_000.0 / total as f64).floor() / 100.0)
}

impl Uptime {
    /// The last `days` days, oldest first; null for a day without a check.
    fn bars(&self, today: i64, days: i64) -> Vec<Option<f64>> {
        (0..days)
            .rev()
            .map(|back| {
                let (total, ok, _) = self.days.get(&day_of(today - back * DAY_MS))?;
                share(*ok, *total)
            })
            .collect()
    }

    /// The share of the checks of the last `days` days that worked.
    fn over(&self, today: i64, days: i64) -> Option<f64> {
        let from = day_of(today - (days - 1) * DAY_MS);
        let (total, ok) = self
            .days
            .range(from..)
            .fold((0, 0), |(t, o), (_, d)| (t + d.0, o + d.1));
        share(ok, total)
    }

    fn average_ms(&self) -> Option<i64> {
        let (ok, ms) = self
            .days
            .values()
            .fold((0, 0), |(o, m), d| (o + d.1, m + d.2));
        (ok > 0).then(|| ms / ok)
    }
}

/// A monitor with what its checks found, as every page and tool reads it.
pub struct Watched {
    pub record: RecordView,
    pub state: State,
    uptime: Uptime,
}

impl Watched {
    pub fn name(&self) -> String {
        text(&self.record.values, "name").unwrap_or_default()
    }

    pub fn bars(&self) -> Vec<Option<f64>> {
        self.uptime.bars(now_ms(), SHOWN_DAYS)
    }

    pub fn uptime(&self, days: i64) -> Option<f64> {
        self.uptime.over(now_ms(), days)
    }

    pub fn shown(&self) -> Value {
        let mut v = json!(self.record);
        v["state"] = self.state.shown();
        v["uptime"] = json!({ "day": self.uptime(1), "week": self.uptime(7), "month": self.uptime(30), "quarter": self.uptime(SHOWN_DAYS) });
        v["averageMs"] = json!(self.uptime.average_ms());
        v["days"] = json!(self.bars());
        v
    }
}

/// Every monitor of an organization with its state and uptime, by name.
pub async fn watched(records: &Records, org: &str) -> ApiResult<Vec<Watched>> {
    let mut monitors = every(records, org, MONITORS).await?;
    monitors.sort_by_key(|m| text(&m.values, "name").unwrap_or_default().to_lowercase());
    let mut known = states(records, org).await?;
    let from = day_of(now_ms() - SHOWN_DAYS * DAY_MS);
    let mut rows = table(records, DAYS)
        .find(doc! { "orgId": org, "day": { "$gte": from } })
        .await?;
    let mut uptimes: HashMap<String, Uptime> = HashMap::new();
    while let Some(d) = rows.try_next().await? {
        let of = d.get_str("monitorId").unwrap_or_default().to_owned();
        let day = d.get_str("day").unwrap_or_default().to_owned();
        let line = (whole(&d, "total"), whole(&d, "ok"), whole(&d, "ms"));
        uptimes.entry(of).or_default().days.insert(day, line);
    }
    Ok(monitors
        .into_iter()
        .map(|record| Watched {
            state: known.remove(&record.id).unwrap_or_default(),
            uptime: uptimes.remove(&record.id).unwrap_or_default(),
            record,
        })
        .collect())
}

/// One monitor: what the list says, its checks of the last day and the incidents that touched it.
pub async fn detail(records: &Records, org: &str, id: &str) -> ApiResult<Value> {
    live_record(records, org, MONITORS, id, "Monitor not found").await?;
    let all = watched(records, org).await?;
    let one = all.iter().find(|w| w.record.id == id);
    let (shown, name) = one.map(|w| (w.shown(), w.name())).unwrap_or_default();
    let day_ago = DateTime::from_millis(now_ms() - DAY_MS);
    let rows: Vec<Document> = table(records, CHECKS)
        .find(doc! { "orgId": org, "monitorId": id, "at": { "$gte": day_ago } })
        .sort(doc! { "at": -1 })
        .limit(288)
        .await?
        .try_collect()
        .await?;
    let checks: Vec<Value> = rows
        .iter()
        .map(|d| {
            json!({ "at": format(whole(d, "at")), "ok": d.get_bool("ok").unwrap_or(false), "ms": whole(d, "ms"),
                "status": Some(whole(d, "status")).filter(|n| *n > 0), "error": d.get_str("error").ok() })
        })
        .collect();
    let mut touched = every(records, org, incidents::INCIDENTS).await?;
    touched.retain(|i| touches(i, &name));
    touched.reverse();
    touched.truncate(20);
    Ok(json!({ "monitor": shown, "checks": checks, "incidents": touched }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn answer(status: Option<u16>) -> Answer {
        Answer {
            status,
            ms: 12,
            ..Answer::default()
        }
    }

    #[test]
    fn one_lost_check_is_no_outage() {
        let up = State::default().after(true, &answer(Some(200)), 1);
        assert_eq!((up.up, up.since), (Some(true), 1));
        let once = up.after(false, &answer(None), 2);
        assert_eq!((once.up, once.since, once.failures), (Some(true), 1, 1));
        let down = once.after(false, &answer(None), 3);
        assert_eq!((down.up, down.since), (Some(false), 3));
        let still = down.after(false, &answer(None), 4);
        assert_eq!((still.up, still.since), (Some(false), 3));
        assert_eq!(still.after(true, &answer(Some(200)), 5).since, 5);
        assert_eq!(State::default().after(false, &answer(None), 1).up, None);
    }

    #[test]
    fn what_counts_as_working() {
        let any = Map::new();
        assert!(works(&any, &answer(Some(301))));
        assert!(!works(&any, &answer(Some(404))));
        assert!(!works(&any, &answer(None)));
        let mut teapot = Map::new();
        teapot.insert("expectedStatus".into(), json!(418));
        assert!(works(&teapot, &answer(Some(418))));
        assert!(!works(&teapot, &answer(Some(200))));
        assert_eq!(interval_ms(&any), 5 * MINUTE_MS);
    }

    #[test]
    fn uptime_is_a_share_of_the_checks() {
        let mut u = Uptime::default();
        let today = day_start("2026-09-10").unwrap();
        u.days.insert("2026-09-10".into(), (3, 2, 30));
        u.days.insert("2026-09-08".into(), (1, 1, 10));
        assert_eq!(u.bars(today, 3), vec![Some(100.0), None, Some(66.66)]);
        assert_eq!(u.over(today, 1), Some(66.66));
        assert_eq!(u.over(today, 30), Some(75.0));
        assert_eq!(u.average_ms(), Some(13));
        assert_eq!(Uptime::default().over(today, 1), None);
    }
}
