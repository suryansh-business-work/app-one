//! Scheduled analytics mails: each subscriber gets the dashboards they picked, daily or weekly, at the organization's
//! send time, and so do the recipients of a saved report. A server that was down through the send time sends as soon as it is back: a late report is still a
//! report. Each subscriber is claimed before its mail is written, so two servers never send it twice.
//!
//! The mail itself is a `deliveries` record (one per recipient); the Communications portal sends it.

use crate::alerts::{SYSTEM, format_value};
use crate::boards;
use crate::business::{Board, change_pct};
use crate::dashboards;
use crate::explain;
use crate::letter::{Letter, Part, Row};
use crate::period::{DAY_MS, day_key, iso, last_days, round1};
use crate::product::shift_month;
use crate::reports;
use crate::settings;
use crate::store::{self, MAIL_SETTINGS, MAIL_STATE};
use futures::TryStreamExt;
use mongodb::Database;
use mongodb::bson::{Bson, DateTime, Document, doc};
use portal_engine::calendar::day_number;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::{Actor, RecordView, Records};
use portal_engine::values::FieldErrors;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::collections::HashMap;

/// When an organization's mails go out: a time of day at its UTC offset, and the weekday weekly mails go on.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Schedule {
    pub enabled: bool,
    /// `HH:MM`, 24-hour.
    pub time: String,
    /// 0–6, Sunday first. Read only for weekly subscribers.
    pub weekday: i64,
    /// Minutes east of UTC the time is read at.
    pub offset: i64,
}

impl Default for Schedule {
    fn default() -> Self {
        Self {
            enabled: false,
            time: "09:00".into(),
            weekday: 1,
            offset: 0,
        }
    }
}

/// Minutes after midnight of `HH:MM`.
pub fn parse_time(s: &str) -> Option<i64> {
    let (h, m) = s.split_once(':')?;
    if h.len() != 2 || m.len() != 2 {
        return None;
    }
    let (h, m) = (h.parse::<i64>().ok()?, m.parse::<i64>().ok()?);
    ((0..24).contains(&h) && (0..60).contains(&m)).then_some(h * 60 + m)
}

pub fn check_schedule(s: &Schedule) -> Result<(), FieldErrors> {
    let mut e = FieldErrors::new();
    if parse_time(&s.time).is_none() {
        e.insert("time".into(), "Use a time like 09:00.".into());
    }
    if !(0..7).contains(&s.weekday) {
        e.insert("weekday".into(), "Choose a day of the week.".into());
    }
    if !(-840..=840).contains(&s.offset) {
        e.insert("offset".into(), "Choose a time zone.".into());
    }
    if e.is_empty() { Ok(()) } else { Err(e) }
}

/// How often something is sent.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Every {
    Day,
    /// On the schedule's weekday.
    Week,
    /// On the first of the month.
    Month,
}

/// The send time on the day `back` periods before the newest one that begins today or earlier (-1 is the next one).
fn send_time(s: &Schedule, every: Every, now: i64, back: i64) -> Option<i64> {
    let minutes = parse_time(&s.time)?;
    let shift = s.offset * 60_000;
    let today = (now + shift).div_euclid(DAY_MS);
    // 1970-01-01 was a Thursday.
    let weekday = (today + 4).rem_euclid(7);
    let day = match every {
        Every::Day => today - back,
        Every::Week => today - (weekday - s.weekday).rem_euclid(7) - back * 7,
        Every::Month => day_number(&shift_month(&day_key(now, s.offset), -back))?,
    };
    Some(day * DAY_MS + minutes * 60_000 - shift)
}

/// The last moment this schedule fired at or before `now`, or None when it is off.
pub fn last_due_at(s: &Schedule, every: Every, now: i64) -> Option<i64> {
    if !s.enabled {
        return None;
    }
    // Today's occurrence may not have arrived yet: then the last one was a period ago.
    send_time(s, every, now, 0)
        .filter(|at| *at <= now)
        .or_else(|| send_time(s, every, now, 1))
}

/// The next moment it fires after `now`, or None when it is off.
pub fn next_due_at(s: &Schedule, every: Every, now: i64) -> Option<i64> {
    if !s.enabled {
        return None;
    }
    send_time(s, every, now, 0)
        .filter(|at| *at > now)
        .or_else(|| send_time(s, every, now, -1))
}

/// Whether a mail is owed: the schedule passed a send time nothing has been sent since.
pub fn is_due(s: &Schedule, every: Every, last_sent: Option<i64>, now: i64) -> bool {
    match (last_due_at(s, every, now), last_sent) {
        (None, _) => false,
        (Some(_), None) => true,
        (Some(due), Some(last)) => last < due,
    }
}

/// What a mail of the ready dashboards says besides their figures.
pub struct Cover<'a> {
    pub title: &'a str,
    /// Who it greets; nobody by name when empty.
    pub name: &'a str,
    pub about: &'a str,
    pub days: i64,
    pub areas: &'a [String],
    /// Two or three sentences by the AI at the top.
    pub summary: bool,
    /// The page its button opens.
    pub open: &'a str,
    pub why: &'a str,
}

/// The figures of these dashboards, each under its name.
fn figures(pages: &[(String, Option<Board>)], currency: &str) -> Vec<Part> {
    let mut out = Vec::new();
    for (area, board) in pages {
        let title = boards::area_label(area).to_owned();
        let Some(board) = board else {
            let sorry = "This dashboard could not be read this time.";
            out.push(Part::Text(format!("{title}: {sorry}")));
            continue;
        };
        let rows = board.tiles.iter().map(|t| Row {
            label: t.label.clone(),
            value: format_value(t.value, t.format, currency),
            change: dashboards::change_words(t.value, t.previous),
            good: change_pct(t)
                .filter(|c| *c != 0.0)
                .map(|c| (c > 0.0) == t.higher_is_better),
        });
        out.push(Part::Figures(title, rows.collect()));
    }
    out
}

/// The same figures as the AI reads them.
fn given(pages: &[(String, Option<Board>)], (from, to): (&str, &str)) -> Value {
    let tiles = pages.iter().flat_map(|(area, board)| {
        let tiles = board.iter().flat_map(|b| b.tiles.iter());
        tiles.map(move |t| {
            json!({
                "dashboard": boards::area_label(area), "name": t.label, "unit": t.format, "now": t.value,
                "before": t.previous, "changePercent": change_pct(t).map(round1), "higherIsBetter": t.higher_is_better,
            })
        })
    });
    json!({ "period": { "from": from, "to": to }, "figures": tiles.collect::<Vec<_>>() })
}

/// The organization's name as its people know it; its address when it has none.
pub async fn org_name(db: &Database, org: &str) -> String {
    let d = store::coll(db, "_orgs").find_one(doc! { "_id": org }).await;
    let name = d.ok().flatten().map(|d| store::s(&d, "name"));
    name.filter(|n| !n.is_empty())
        .unwrap_or_else(|| org.to_owned())
}

// ---- Storage ----

pub async fn schedule_of(db: &Database, org: &str) -> Result<Schedule, mongodb::error::Error> {
    let d = store::coll(db, MAIL_SETTINGS)
        .find_one(doc! { "orgId": org })
        .await?;
    Ok(d.map_or_else(Schedule::default, |d| Schedule {
        enabled: d.get_bool("enabled").unwrap_or(false),
        time: d.get_str("time").unwrap_or("09:00").to_owned(),
        weekday: d.get_i64("weekday").unwrap_or(1),
        offset: d.get_i64("offset").unwrap_or(0),
    }))
}

pub async fn save_schedule(db: &Database, org: &str, s: &Schedule) -> ApiResult<()> {
    check_schedule(s).map_err(ApiError::invalid)?;
    store::coll(db, MAIL_SETTINGS)
        .update_one(
            doc! { "orgId": org },
            doc! { "$set": { "enabled": s.enabled, "time": &s.time, "weekday": s.weekday, "offset": s.offset, "updatedAt": DateTime::now() } },
        )
        .upsert(true)
        .await?;
    Ok(())
}

fn every_of(sub: &RecordView) -> Every {
    if boards::text(&sub.values, "frequency") == "daily" {
        Every::Day
    } else {
        Every::Week
    }
}

async fn live(
    records: &Records,
    org: &str,
    module: &str,
    filter: Document,
) -> Result<Vec<Document>, mongodb::error::Error> {
    let mut f = doc! { "orgId": org, "deletedAt": Bson::Null };
    f.extend(filter);
    records.coll(module).find(f).await?.try_collect().await
}

/// What happened to the newest mail of each subscriber and report: (record id → status, error and when).
async fn outcomes(
    records: &Records,
    org: &str,
) -> Result<HashMap<String, Value>, mongodb::error::Error> {
    let rows: Vec<Document> = records
        .coll("deliveries")
        .aggregate([
            doc! { "$match": { "orgId": org, "deletedAt": Bson::Null, "source": { "$regex": "^(mail|report|dashboard):" } } },
            doc! { "$sort": { "createdAt": -1 } },
            doc! { "$group": { "_id": "$source", "values": { "$first": "$values" } } },
        ])
        .await?
        .try_collect()
        .await?;
    Ok(rows
        .iter()
        .filter_map(|d| {
            let (_, id) = d.get_str("_id").ok()?.split_once(':')?;
            let v = d.get_document("values").ok()?;
            Some((
                id.to_owned(),
                json!({ "status": v.get_str("status").ok(), "error": v.get_str("error").ok().filter(|e| !e.is_empty()) }),
            ))
        })
        .collect())
}

/// Every subscriber, report and mailed dashboard: when it last went out and how that ended, and when it goes out next (None while it
/// is off).
pub async fn states(records: &Records, org: &str, now: i64) -> ApiResult<Value> {
    let db = &records.db;
    let schedule = schedule_of(db, org).await?;
    let rows: Vec<Document> = store::coll(db, MAIL_STATE)
        .find(doc! { "orgId": org })
        .await?
        .try_collect()
        .await?;
    let last: HashMap<String, i64> = rows
        .iter()
        .filter(|d| d.get_datetime("lastSentAt").is_ok())
        .map(|d| (store::s(d, "recordId"), store::ms(d, "lastSentAt")))
        .collect();
    let ended = outcomes(records, org).await?;
    let mut out = Map::new();
    let mut tell = |id: &str, next: Option<i64>| {
        let mut one = ended
            .get(id)
            .cloned()
            .unwrap_or_else(|| json!({ "status": null, "error": null }));
        one["lastSentAt"] = json!(last.get(id).map(|at| iso(*at)));
        one["nextAt"] = json!(next.map(iso));
        out.insert(id.to_owned(), one);
    };
    for d in live(records, org, "mail-subscribers", doc! {}).await? {
        let sub = RecordView::from_doc(&d);
        let active = sub.values.get("active").and_then(Value::as_bool) == Some(true);
        let next = next_due_at(&schedule, every_of(&sub), now).filter(|_| active);
        tell(&sub.id, next);
    }
    for d in live(records, org, reports::MODULE, doc! {}).await? {
        let report = RecordView::from_doc(&d);
        let ready =
            !reports::recipients(&report).is_empty() && !pages_of(&report.values).is_empty();
        let next = reports::every(&report)
            .filter(|_| ready)
            .and_then(|every| next_due_at(&schedule, every, now));
        tell(&report.id, next);
    }
    for (_, saved) in dashboards::mailed(db, org).await? {
        let next = saved.owed().and_then(|e| next_due_at(&schedule, e, now));
        tell(&saved.id, next);
    }
    Ok(Value::Object(out))
}

pub fn pages_of(v: &Map<String, Value>) -> Vec<String> {
    v.get("pages")
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(Value::as_str)
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default()
}

/// Writes one subscriber's report and queues it. Answers the delivery's id.
pub async fn send(
    records: &Records,
    org: &str,
    sub: &RecordView,
    now: i64,
    link: &str,
) -> ApiResult<String> {
    let v = &sub.values;
    let email = boards::text(v, "email");
    if !email.contains('@') {
        return Err(ApiError::bad_request(
            "This subscriber has no email address.",
        ));
    }
    let days = boards::text(v, "days")
        .parse::<i64>()
        .unwrap_or(7)
        .clamp(7, 365);
    let name = boards::text(v, "name");
    let subject = format!("Analytics report: the last {days} days");
    let cover = Cover {
        title: "Analytics report",
        name: &name,
        about: "",
        days,
        areas: &pages_of(v),
        summary: boards::flag(v, "aiSummary"),
        open: link,
        why: "You get this because you are subscribed to analytics mails. An admin can change or stop them in Settings.",
    };
    let body = write(records, org, &cover, now).await?;
    let source = format!("mail:{}", sub.id);
    let id = queue(records, org, (&subject, &body), &email, &source).await?;
    sent(&records.db, org, &sub.id, now).await?;
    Ok(id)
}

/// The body of a mail of these dashboards.
pub async fn write(records: &Records, org: &str, c: &Cover<'_>, now: i64) -> ApiResult<String> {
    let offset = settings::offset_for(&records.db, org).await?;
    let w = last_days(c.days, offset, now);
    let mut pages = Vec::new();
    for area in c.areas {
        let board = match boards::load(&records.db, org, area, &w, now).await {
            Ok(b) => b,
            Err(e) => {
                tracing::error!(error = %e, area = %area, "mail board failed");
                None
            }
        };
        pages.push((area.clone(), board));
    }
    let days = c.days;
    let (from, to) = (
        day_key(now - days * DAY_MS, offset),
        day_key(now - 1, offset),
    );
    let mut parts = Vec::new();
    if c.summary {
        let written = explain::summary(records, org, &given(&pages, (&from, &to))).await;
        parts.extend(written.map(Part::Summary));
    }
    let hello = if c.name.is_empty() {
        "Hello,".to_owned()
    } else {
        format!("Hello {},", c.name)
    };
    parts.push(Part::Text(format!(
        "{hello}\n{}\nHere is how the last {days} days ({from} to {to}) compare with the {days} days before.",
        c.about
    )));
    parts.extend(figures(&pages, &records.currency(org)));
    Ok(Letter {
        from: org_name(&records.db, org).await,
        title: c.title.to_owned(),
        parts,
        open: Some(("Open the dashboards".into(), c.open.to_owned())),
        why: c.why.to_owned(),
    }
    .html())
}

/// Queues one mail (the Communications portal sends it). Answers the delivery's id.
pub async fn queue(
    records: &Records,
    org: &str,
    (subject, body): (&str, &str),
    email: &str,
    source: &str,
) -> ApiResult<String> {
    let delivery: Map<String, Value> = json!({ "subject": subject, "recipient": email, "kind": "report", "body": body, "status": "queued" })
        .as_object()
        .cloned()
        .unwrap_or_default();
    let by = Actor::person(SYSTEM);
    let view = records
        .create(org, "deliveries", &delivery, Some(source.to_owned()), &by)
        .await?;
    Ok(view.id)
}

/// Remembers when a subscriber's or report's mail went.
pub async fn sent(
    db: &Database,
    org: &str,
    id: &str,
    now: i64,
) -> Result<(), mongodb::error::Error> {
    store::coll(db, MAIL_STATE)
        .update_one(
            doc! { "orgId": org, "recordId": id },
            doc! { "$set": { "lastSentAt": DateTime::from_millis(now) } },
        )
        .upsert(true)
        .await?;
    Ok(())
}

/// When a record was last changed: one that never sent anything is not owed what was due before that.
fn changed_ms(d: &Document) -> Option<i64> {
    d.get_datetime("updatedAt")
        .ok()
        .map(|t| t.timestamp_millis())
}

/// Whether this server may send a record's owed mail: it is due, and only the one that moves lastSentAt from what it
/// read sends it.
async fn claim(
    db: &Database,
    org: &str,
    d: &Document,
    (schedule, every): (&Schedule, Every),
    now: i64,
) -> bool {
    let id = store::s(d, "_id");
    let state = store::coll(db, MAIL_STATE)
        .find_one(doc! { "orgId": org, "recordId": &id })
        .await
        .ok()
        .flatten();
    let prior = state
        .as_ref()
        .and_then(|s| s.get_datetime("lastSentAt").ok().copied());
    let since = prior
        .map(|t| t.timestamp_millis())
        .or_else(|| changed_ms(d));
    if !is_due(schedule, every, since, now) {
        return false;
    }
    store::coll(db, MAIL_STATE)
        .update_one(
            doc! { "orgId": org, "recordId": &id, "lastSentAt": prior.map_or(Bson::Null, Bson::DateTime) },
            doc! { "$set": { "lastSentAt": DateTime::from_millis(now) } },
        )
        .upsert(true)
        .await
        .is_ok_and(|r| r.modified_count + u64::from(r.upserted_id.is_some()) > 0)
}

/// Sends every mail that is owed now, across organizations. Answers how many went.
pub async fn run_due(records: &Records, now: i64, link: impl Fn(&str) -> String) -> usize {
    let db = &records.db;
    let settings: Vec<Document> = match store::coll(db, MAIL_SETTINGS)
        .find(doc! { "enabled": true })
        .await
    {
        Ok(c) => c.try_collect().await.unwrap_or_default(),
        Err(e) => {
            tracing::error!(error = %e, "reading mail settings failed");
            return 0;
        }
    };
    let mut sent = 0;
    for s in settings {
        let Ok(org) = s.get_str("orgId") else {
            continue;
        };
        if !store::org_exists(db, org).await {
            continue;
        }
        let Ok(schedule) = schedule_of(db, org).await else {
            continue;
        };
        let active = doc! { "values.active": true };
        let subs = live(records, org, "mail-subscribers", active).await;
        for d in subs.unwrap_or_default() {
            let sub = RecordView::from_doc(&d);
            if !claim(db, org, &d, (&schedule, every_of(&sub)), now).await {
                continue;
            }
            match send(records, org, &sub, now, &link(org)).await {
                Ok(_) => sent += 1,
                Err(e) => tracing::error!(error = %e.message, "analytics mail failed"),
            }
        }
        let scheduled = doc! { "values.schedule": { "$ne": "on-demand" } };
        let saved = live(records, org, reports::MODULE, scheduled).await;
        for d in saved.unwrap_or_default() {
            let report = RecordView::from_doc(&d);
            // One with nobody to go to, or nothing in it, is not owed: it goes out once it is complete.
            let Some(every) = reports::every(&report).filter(|_| {
                !reports::recipients(&report).is_empty() && !pages_of(&report.values).is_empty()
            }) else {
                continue;
            };
            if !claim(db, org, &d, (&schedule, every), now).await {
                continue;
            }
            match reports::deliver(records, org, &report, now, &link(org)).await {
                Ok(n) => sent += n,
                Err(e) => tracing::error!(error = %e.message, "scheduled report failed"),
            }
        }
        for (d, saved) in dashboards::mailed(db, org).await.unwrap_or_default() {
            let Some(every) = saved.owed() else { continue };
            if !claim(db, org, &d, (&schedule, every), now).await {
                continue;
            }
            match dashboards::deliver(records, org, &saved, now, &link(org)).await {
                Ok(n) => sent += n,
                Err(e) => tracing::error!(error = %e.message, "dashboard mail failed"),
            }
        }
    }
    sent
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::business::tile;
    use crate::period::parse_instant;

    fn t(s: &str) -> i64 {
        parse_instant(s).unwrap()
    }

    fn at(time: &str, weekday: i64, offset: i64) -> Schedule {
        Schedule {
            enabled: true,
            time: time.into(),
            weekday,
            offset,
        }
    }

    #[test]
    fn reads_a_time_of_day() {
        assert_eq!(parse_time("09:30"), Some(570));
        assert_eq!(parse_time("23:59"), Some(1439));
        for bad in ["9:30", "24:00", "12:60", "noon", ""] {
            assert_eq!(parse_time(bad), None, "{bad}");
        }
        assert!(check_schedule(&at("25:00", 9, 0)).unwrap_err().len() == 2);
    }

    #[test]
    fn finds_the_last_daily_send_time() {
        // 2026-03-15 is a Sunday.
        let now = t("2026-03-15T12:00:00Z");
        assert_eq!(
            last_due_at(&at("09:00", 0, 0), Every::Day, now),
            Some(t("2026-03-15T09:00:00Z"))
        );
        assert_eq!(
            last_due_at(&at("13:00", 0, 0), Every::Day, now),
            Some(t("2026-03-14T13:00:00Z"))
        );
        // 09:00 at UTC+5:30 is 03:30 UTC.
        assert_eq!(
            last_due_at(&at("09:00", 0, 330), Every::Day, now),
            Some(t("2026-03-15T03:30:00Z"))
        );
        // 23:00 at UTC+5:30 on the 15th has not come yet at 17:30 its time; the 14th's has.
        assert_eq!(
            last_due_at(&at("23:00", 0, 330), Every::Day, now),
            Some(t("2026-03-14T17:30:00Z"))
        );
        assert_eq!(
            last_due_at(
                &Schedule {
                    enabled: false,
                    ..at("09:00", 0, 0)
                },
                Every::Day,
                now
            ),
            None
        );
    }

    #[test]
    fn finds_the_last_weekly_send_time() {
        let now = t("2026-03-15T12:00:00Z");
        // Monday 09:00: last Monday, the 9th.
        assert_eq!(
            last_due_at(&at("09:00", 1, 0), Every::Week, now),
            Some(t("2026-03-09T09:00:00Z"))
        );
        // Sunday 09:00: this morning.
        assert_eq!(
            last_due_at(&at("09:00", 0, 0), Every::Week, now),
            Some(t("2026-03-15T09:00:00Z"))
        );
        // Sunday 13:00: still to come today, so a week ago.
        assert_eq!(
            last_due_at(&at("13:00", 0, 0), Every::Week, now),
            Some(t("2026-03-08T13:00:00Z"))
        );
    }

    #[test]
    fn finds_the_send_times_around_now() {
        let now = t("2026-03-15T12:00:00Z");
        let s = at("09:00", 1, 0);
        assert_eq!(
            last_due_at(&s, Every::Month, now),
            Some(t("2026-03-01T09:00:00Z"))
        );
        // Before the send time on the first, the last one was a month ago.
        assert_eq!(
            last_due_at(&s, Every::Month, t("2026-03-01T08:00:00Z")),
            Some(t("2026-02-01T09:00:00Z"))
        );
        assert_eq!(
            next_due_at(&s, Every::Month, now),
            Some(t("2026-04-01T09:00:00Z"))
        );
        assert_eq!(
            next_due_at(&s, Every::Day, now),
            Some(t("2026-03-16T09:00:00Z"))
        );
        assert_eq!(
            next_due_at(&s, Every::Day, t("2026-03-15T08:00:00Z")),
            Some(t("2026-03-15T09:00:00Z"))
        );
        assert_eq!(
            next_due_at(&s, Every::Week, now),
            Some(t("2026-03-16T09:00:00Z"))
        );
        let off = Schedule {
            enabled: false,
            ..s
        };
        assert_eq!(next_due_at(&off, Every::Day, now), None);
    }

    #[test]
    fn is_due_once_per_send_time() {
        let s = at("09:00", 0, 0);
        let now = t("2026-03-15T12:00:00Z");
        assert!(is_due(&s, Every::Day, None, now));
        assert!(is_due(&s, Every::Day, Some(t("2026-03-14T09:00:00Z")), now));
        assert!(!is_due(
            &s,
            Every::Day,
            Some(t("2026-03-15T09:00:01Z")),
            now
        ));
        // A server down through the send time sends when it is back.
        assert!(is_due(&s, Every::Day, Some(t("2026-03-13T09:00:00Z")), now));
        assert!(!is_due(
            &Schedule {
                enabled: false,
                ..s
            },
            Every::Day,
            None,
            now
        ));
    }

    #[test]
    fn composes_a_report() {
        let mut refunds = tile(
            "revenue-refund-rate",
            "Refund rate",
            12.0,
            10.0,
            "percent",
            "",
        );
        refunds.higher_is_better = false;
        let board = Board {
            tiles: vec![
                tile(
                    "revenue-collected",
                    "Collected",
                    1500.0,
                    1000.0,
                    "currency",
                    "",
                ),
                refunds,
            ],
            trends: vec![],
            breakdowns: vec![],
            table: None,
        };
        let pages = [("revenue".into(), Some(board)), ("costs".into(), None)];
        let parts = figures(&pages, "INR");
        let Part::Figures(title, rows) = &parts[0] else {
            panic!("figures");
        };
        assert_eq!(title, "Revenue");
        let shown: Vec<_> = rows
            .iter()
            .map(|r| (r.value.as_str(), r.change.as_str(), r.good))
            .collect();
        assert_eq!(
            shown,
            [("₹1,500", "+50%", Some(true)), ("12%", "+20%", Some(false))]
        );
        let sorry = "Costs: This dashboard could not be read this time.";
        assert_eq!(parts[1], Part::Text(sorry.into()));
        let v = given(&pages, ("2026-03-08", "2026-03-15"));
        assert_eq!(v["figures"][0]["changePercent"], 50.0);
        assert_eq!(v["figures"].as_array().unwrap().len(), 2);
    }
}
