//! Scheduled analytics mails: each subscriber gets the dashboards they picked, daily or weekly, at the organization's
//! send time. A server that was down through the send time sends as soon as it is back: a late report is still a
//! report. Each subscriber is claimed before its mail is written, so two servers never send it twice.
//!
//! The mail itself is a `deliveries` record (one per recipient); the Communications portal sends it.

use crate::alerts::{SYSTEM, format_value};
use crate::boards;
use crate::business::{Board, change_pct};
use crate::period::{DAY_MS, day_key, last_days};
use crate::settings;
use crate::store::{self, MAIL_SETTINGS, MAIL_STATE};
use futures::TryStreamExt;
use mongodb::Database;
use mongodb::bson::{Bson, DateTime, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::{Actor, RecordView, Records};
use portal_engine::values::FieldErrors;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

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

/// The last moment this schedule fired at or before `now`, or None when it is off.
pub fn last_due_at(s: &Schedule, weekly: bool, now: i64) -> Option<i64> {
    if !s.enabled {
        return None;
    }
    let minutes = parse_time(&s.time)?;
    let shift = s.offset * 60_000;
    let today = (now + shift).div_euclid(DAY_MS);
    // 1970-01-01 was a Thursday.
    let weekday = (today + 4).rem_euclid(7);
    let back = if weekly {
        (weekday - s.weekday).rem_euclid(7)
    } else {
        0
    };
    let at = |day: i64| day * DAY_MS + minutes * 60_000 - shift;
    let candidate = at(today - back);
    if candidate <= now {
        return Some(candidate);
    }
    // Today's occurrence has not arrived yet, so the last one was a period ago.
    Some(at(today - back - if weekly { 7 } else { 1 }))
}

/// Whether a mail is owed: the schedule passed a send time nothing has been sent since.
pub fn is_due(s: &Schedule, weekly: bool, last_sent: Option<i64>, now: i64) -> bool {
    match (last_due_at(s, weekly, now), last_sent) {
        (None, _) => false,
        (Some(_), None) => true,
        (Some(due), Some(last)) => last < due,
    }
}

/// The mail of one subscriber: its subject and plain-text body.
pub fn compose(
    name: &str,
    days: i64,
    pages: &[(String, Option<Board>)],
    (now, offset): (i64, i64),
    link: &str,
    currency: &str,
) -> (String, String) {
    let to = day_key(now - 1, offset);
    let from = day_key(now - days * DAY_MS, offset);
    let subject = format!("Analytics report: the last {days} days");
    let mut body = format!(
        "Hello {},\n\nHere is how the last {days} days ({from} to {to}) compare with the {days} days before.\n",
        if name.is_empty() { "there" } else { name }
    );
    for (area, board) in pages {
        body.push_str(&format!("\n{}\n", boards::area_label(area).to_uppercase()));
        let Some(board) = board else {
            body.push_str("This dashboard could not be read this time.\n");
            continue;
        };
        for t in &board.tiles {
            let change = change_pct(t).map_or_else(String::new, |c| {
                let good = (c >= 0.0) == t.higher_is_better;
                format!(
                    " ({}{:.1}%{})",
                    if c >= 0.0 { "+" } else { "" },
                    c,
                    if c == 0.0 {
                        ""
                    } else if good {
                        ", better"
                    } else {
                        ", worse"
                    }
                )
            });
            body.push_str(&format!(
                "- {}: {}{}\n",
                t.label,
                format_value(t.value, t.format, currency),
                change
            ));
        }
    }
    if !link.is_empty() {
        body.push_str(&format!("\nOpen the dashboards: {link}\n"));
    }
    body.push_str("\nYou get this because you are subscribed to analytics mails. An admin can change or stop them in Settings.");
    (subject, body)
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

pub async fn last_sent(db: &Database, org: &str) -> Result<Vec<Document>, mongodb::error::Error> {
    store::coll(db, MAIL_STATE)
        .find(doc! { "orgId": org })
        .await?
        .try_collect()
        .await
}

fn pages_of(v: &Map<String, Value>) -> Vec<String> {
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
    let offset = settings::offset_for(&records.db, org).await?;
    let w = last_days(days, offset, now);
    let mut pages = Vec::new();
    for area in pages_of(v) {
        let board = match boards::load(&records.db, org, &area, &w, now).await {
            Ok(b) => b,
            Err(e) => {
                tracing::error!(error = %e, area = %area, "mail board failed");
                None
            }
        };
        pages.push((area, board));
    }
    let (subject, body) = compose(
        &boards::text(v, "name"),
        days,
        &pages,
        (now, offset),
        link,
        &records.currency(org),
    );
    let delivery: Map<String, Value> = json!({ "subject": subject, "recipient": email, "kind": "report", "body": body, "status": "queued" })
        .as_object()
        .cloned()
        .unwrap_or_default();
    let view = records
        .create(
            org,
            "deliveries",
            &delivery,
            Some(format!("mail:{}", sub.id)),
            &Actor::person(SYSTEM),
        )
        .await?;
    store::coll(&records.db, MAIL_STATE)
        .update_one(
            doc! { "orgId": org, "recordId": &sub.id },
            doc! { "$set": { "lastSentAt": DateTime::from_millis(now) } },
        )
        .upsert(true)
        .await?;
    Ok(view.id)
}

fn created_ms(d: &Document) -> Option<i64> {
    d.get_datetime("createdAt")
        .ok()
        .map(|t| t.timestamp_millis())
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
        let subs: Vec<Document> = match records
            .coll("mail-subscribers")
            .find(doc! { "orgId": org, "deletedAt": Bson::Null, "values.active": true })
            .await
        {
            Ok(c) => c.try_collect().await.unwrap_or_default(),
            Err(_) => continue,
        };
        for d in subs {
            let sub = RecordView::from_doc(&d);
            let weekly = boards::text(&sub.values, "frequency") != "daily";
            let state = store::coll(db, MAIL_STATE)
                .find_one(doc! { "orgId": org, "recordId": &sub.id })
                .await
                .ok()
                .flatten();
            let prior = state
                .as_ref()
                .and_then(|s| s.get_datetime("lastSentAt").ok().copied());
            if !is_due(
                &schedule,
                weekly,
                prior
                    .map(|t| t.timestamp_millis())
                    .or_else(|| created_ms(&d)),
                now,
            ) {
                continue;
            }
            // The claim: only the server that moves lastSentAt from what it read sends the mail.
            let claimed = store::coll(db, MAIL_STATE)
                .update_one(
                    doc! { "orgId": org, "recordId": &sub.id, "lastSentAt": prior.map_or(Bson::Null, Bson::DateTime) },
                    doc! { "$set": { "lastSentAt": DateTime::from_millis(now) } },
                )
                .upsert(true)
                .await
                .is_ok_and(|r| r.modified_count + u64::from(r.upserted_id.is_some()) > 0);
            if !claimed {
                continue;
            }
            match send(records, org, &sub, now, &link(org)).await {
                Ok(_) => sent += 1,
                Err(e) => tracing::error!(error = %e.message, "analytics mail failed"),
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
            last_due_at(&at("09:00", 0, 0), false, now),
            Some(t("2026-03-15T09:00:00Z"))
        );
        assert_eq!(
            last_due_at(&at("13:00", 0, 0), false, now),
            Some(t("2026-03-14T13:00:00Z"))
        );
        // 09:00 at UTC+5:30 is 03:30 UTC.
        assert_eq!(
            last_due_at(&at("09:00", 0, 330), false, now),
            Some(t("2026-03-15T03:30:00Z"))
        );
        // 23:00 at UTC+5:30 on the 15th has not come yet at 17:30 its time; the 14th's has.
        assert_eq!(
            last_due_at(&at("23:00", 0, 330), false, now),
            Some(t("2026-03-14T17:30:00Z"))
        );
        assert_eq!(
            last_due_at(
                &Schedule {
                    enabled: false,
                    ..at("09:00", 0, 0)
                },
                false,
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
            last_due_at(&at("09:00", 1, 0), true, now),
            Some(t("2026-03-09T09:00:00Z"))
        );
        // Sunday 09:00: this morning.
        assert_eq!(
            last_due_at(&at("09:00", 0, 0), true, now),
            Some(t("2026-03-15T09:00:00Z"))
        );
        // Sunday 13:00: still to come today, so a week ago.
        assert_eq!(
            last_due_at(&at("13:00", 0, 0), true, now),
            Some(t("2026-03-08T13:00:00Z"))
        );
    }

    #[test]
    fn is_due_once_per_send_time() {
        let s = at("09:00", 0, 0);
        let now = t("2026-03-15T12:00:00Z");
        assert!(is_due(&s, false, None, now));
        assert!(is_due(&s, false, Some(t("2026-03-14T09:00:00Z")), now));
        assert!(!is_due(&s, false, Some(t("2026-03-15T09:00:01Z")), now));
        // A server down through the send time sends when it is back.
        assert!(is_due(&s, false, Some(t("2026-03-13T09:00:00Z")), now));
        assert!(!is_due(
            &Schedule {
                enabled: false,
                ..s
            },
            false,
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
        let (subject, body) = compose(
            "Asha",
            7,
            &[("revenue".into(), Some(board)), ("costs".into(), None)],
            (t("2026-03-15T12:00:00Z"), 0),
            "https://analytics.example.test/",
            "INR",
        );
        assert_eq!(subject, "Analytics report: the last 7 days");
        assert!(
            body.starts_with(
                "Hello Asha,\n\nHere is how the last 7 days (2026-03-08 to 2026-03-15)"
            )
        );
        assert!(body.contains(
            "REVENUE\n- Collected: ₹1,500 (+50.0%, better)\n- Refund rate: 12% (+20.0%, worse)\n"
        ));
        assert!(body.contains("COSTS\nThis dashboard could not be read this time.\n"));
        assert!(body.contains("Open the dashboards: https://analytics.example.test/"));
    }
}
