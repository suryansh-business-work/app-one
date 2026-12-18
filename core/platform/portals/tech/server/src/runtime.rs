//! Runtime health: the errors, crashes and warnings the apps reported over a window, per app, per failing route and
//! operation, as a trend, with the releases that shipped inside the window so a spike can be laid next to a deploy.

use crate::clock::{DAY_MS, HOUR_MS, day_of, day_start, flag, format, parse, text};
use portal_engine::calendar::add_days;
use portal_engine::records::RecordView;
use serde_json::{Value, json};
use std::collections::BTreeMap;

pub const DEFAULT_HOURS: i64 = 24;
pub const MAX_HOURS: i64 = 720;
/// Up to two days the trend is hourly; longer windows are daily.
pub const HOURLY_UP_TO: i64 = 48;
pub const TOP: usize = 20;

/// The window asked for, in whole hours: 24 when missing or unreadable, at least 1, at most 720 (30 days).
#[allow(clippy::cast_possible_truncation)]
pub fn clamp_hours(raw: Option<&str>) -> i64 {
    match raw
        .and_then(|r| r.trim().parse::<f64>().ok())
        .filter(|n| n.is_finite())
    {
        None => DEFAULT_HOURS,
        Some(n) if n < 1.0 => 1,
        Some(n) => (n.floor() as i64).min(MAX_HOURS),
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Event {
    pub app: String,
    pub level: String,
    pub crash: bool,
    pub page: Option<String>,
    pub operation: Option<String>,
    pub message: String,
    pub at: i64,
}

impl Event {
    pub fn from_record(r: &RecordView) -> Option<Self> {
        let v = &r.values;
        Some(Self {
            app: text(v, "app").unwrap_or_else(|| "unknown".into()),
            level: text(v, "level").unwrap_or_else(|| "error".into()),
            crash: flag(v, "crash"),
            page: text(v, "page"),
            operation: text(v, "operation"),
            message: text(v, "message").unwrap_or_default(),
            at: text(v, "occurredAt").as_deref().and_then(parse)?,
        })
    }

    fn is_error(&self) -> bool {
        self.level == "error" || self.crash
    }
}

#[derive(Default, Clone, Copy)]
struct Tally {
    errors: i64,
    crashes: i64,
    warnings: i64,
}

impl Tally {
    fn add(&mut self, e: &Event) {
        if e.is_error() {
            self.errors += 1;
        }
        if e.crash {
            self.crashes += 1;
        }
        if e.level == "warning" {
            self.warnings += 1;
        }
    }
    fn json(self) -> Value {
        json!({ "errors": self.errors, "crashes": self.crashes, "warnings": self.warnings })
    }
}

/// Failures grouped by a key, most first (then by key), at most [`TOP`].
fn top_failures(
    events: &[&Event],
    key: impl Fn(&Event) -> Option<String>,
    label: &str,
) -> Vec<Value> {
    let mut by: BTreeMap<String, (i64, i64, String)> = BTreeMap::new();
    for e in events.iter().filter(|e| e.is_error()) {
        if let Some(k) = key(e) {
            let entry = by.entry(k).or_insert((0, i64::MIN, String::new()));
            entry.0 += 1;
            if e.at > entry.1 {
                entry.1 = e.at;
                entry.2.clone_from(&e.message);
            }
        }
    }
    let mut rows: Vec<(String, (i64, i64, String))> = by.into_iter().collect();
    rows.sort_by(|a, b| b.1.0.cmp(&a.1.0).then_with(|| a.0.cmp(&b.0)));
    rows.into_iter()
        .take(TOP)
        .map(|(k, (failures, last, message))| json!({ label: k, "failures": failures, "lastAt": format(last), "lastMessage": message }))
        .collect()
}

/// The failures of one page or operation since an instant: by message, most first, and the 20 latest whole.
pub fn failures(mut rows: Vec<RecordView>, since: i64) -> Value {
    rows.retain(|r| Event::from_record(r).is_some_and(|e| e.at >= since && e.is_error()));
    rows.sort_by_key(|r| {
        std::cmp::Reverse(text(&r.values, "occurredAt").as_deref().and_then(parse))
    });
    let events: Vec<Event> = rows.iter().filter_map(Event::from_record).collect();
    let all: Vec<&Event> = events.iter().collect();
    let messages = top_failures(&all, |e| Some(e.message.clone()), "message");
    let total = rows.len();
    rows.truncate(TOP);
    json!({ "total": total, "messages": messages, "latest": rows })
}

/// The trend buckets: every hour (or day) of the window, zero-filled, oldest first.
fn trend(events: &[&Event], since: i64, now: i64, hours: i64) -> Value {
    let hourly = hours <= HOURLY_UP_TO;
    let mut buckets: BTreeMap<i64, Tally> = BTreeMap::new();
    if hourly {
        let mut at = since.div_euclid(HOUR_MS) * HOUR_MS;
        while at <= now {
            buckets.insert(at, Tally::default());
            at += HOUR_MS;
        }
    } else {
        let (mut day, last) = (day_of(since), day_of(now));
        while day <= last {
            if let Some(start) = day_start(&day) {
                buckets.insert(start, Tally::default());
            }
            day = add_days(&day, 1);
        }
    }
    let width = if hourly { HOUR_MS } else { DAY_MS };
    for e in events {
        if let Some(t) = buckets.get_mut(&(e.at.div_euclid(width) * width)) {
            t.add(e);
        }
    }
    json!({
        "bucket": if hourly { "hour" } else { "day" },
        "points": buckets.into_iter().map(|(at, t)| {
            let mut p = t.json();
            p["at"] = json!(format(at));
            p
        }).collect::<Vec<_>>(),
    })
}

/// The whole page: totals, apps, failing routes and operations, the trend and the releases inside the window.
pub fn overview(events: &[Event], releases: &[RecordView], now: i64, hours: i64) -> Value {
    let since = now - hours * HOUR_MS;
    let inside: Vec<&Event> = events
        .iter()
        .filter(|e| e.at >= since && e.at <= now)
        .collect();
    let mut total = Tally::default();
    let mut apps: BTreeMap<String, (Tally, i64)> = BTreeMap::new();
    for e in &inside {
        total.add(e);
        let entry = apps
            .entry(e.app.clone())
            .or_insert((Tally::default(), i64::MIN));
        entry.0.add(e);
        entry.1 = entry.1.max(e.at);
    }
    let mut app_rows: Vec<(String, (Tally, i64))> = apps.into_iter().collect();
    app_rows.sort_by(|a, b| {
        (b.1.0.crashes, b.1.0.errors, b.1.0.warnings)
            .cmp(&(a.1.0.crashes, a.1.0.errors, a.1.0.warnings))
            .then_with(|| a.0.cmp(&b.0))
    });
    let (since_day, today) = (day_of(since), day_of(now));
    let mut deployments: Vec<Value> = releases
        .iter()
        .filter(|r| text(&r.values, "status").as_deref() == Some("released"))
        .filter_map(|r| {
            let date = text(&r.values, "releaseDate")?;
            (date >= since_day && date <= today).then(|| {
                json!({
                    "id": r.id,
                    "release": text(&r.values, "release"),
                    "environment": text(&r.values, "environment"),
                    "date": date,
                })
            })
        })
        .collect();
    deployments.sort_by(|a, b| b["date"].as_str().cmp(&a["date"].as_str()));
    let mut totals = total.json();
    totals["events"] = json!(inside.len());
    json!({
        "hours": hours,
        "since": format(since),
        "until": format(now),
        "totals": totals,
        "apps": app_rows.into_iter().map(|(app, (t, last))| {
            let mut row = t.json();
            row["app"] = json!(app);
            row["lastAt"] = json!(format(last));
            row
        }).collect::<Vec<_>>(),
        "routes": top_failures(&inside, |e| e.page.clone(), "page"),
        "operations": top_failures(&inside, |e| e.operation.clone(), "operation"),
        "trend": trend(&inside, since, now, hours),
        "deployments": deployments,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_788_256_800_000; // 2026-09-01T10:00:00Z

    fn ev(app: &str, level: &str, crash: bool, page: Option<&str>, minutes_ago: i64) -> Event {
        Event {
            app: app.into(),
            level: level.into(),
            crash,
            page: page.map(Into::into),
            operation: page.map(|p| format!("op{p}")),
            message: format!("{app} {level} {minutes_ago}"),
            at: NOW - minutes_ago * 60_000,
        }
    }

    #[test]
    fn hours_are_clamped() {
        assert_eq!(clamp_hours(None), 24);
        assert_eq!(clamp_hours(Some("abc")), 24);
        assert_eq!(clamp_hours(Some("0")), 1);
        assert_eq!(clamp_hours(Some("-5")), 1);
        assert_eq!(clamp_hours(Some("6.9")), 6);
        assert_eq!(clamp_hours(Some("10000")), 720);
        assert_eq!(clamp_hours(Some("168")), 168);
    }

    #[test]
    fn tallies_apps_routes_and_trend() {
        let events = vec![
            ev("shop", "error", true, Some("/cart"), 10),
            ev("shop", "error", false, Some("/cart"), 70),
            ev("shop", "warning", false, Some("/home"), 30),
            ev("admin", "error", false, Some("/users"), 5),
            ev("admin", "info", false, None, 5),
            ev("shop", "error", false, Some("/cart"), 25 * 60), // outside 24 h
        ];
        let o = overview(&events, &[], NOW, 24);
        assert_eq!(o["totals"]["events"], 5);
        assert_eq!(o["totals"]["errors"], 3);
        assert_eq!(o["totals"]["crashes"], 1);
        assert_eq!(o["totals"]["warnings"], 1);
        // Crashes first.
        assert_eq!(o["apps"][0]["app"], "shop");
        assert_eq!(o["apps"][0]["errors"], 2);
        assert_eq!(o["apps"][1]["app"], "admin");
        // Warnings are not failures; the most failing route first, with its newest message.
        assert_eq!(o["routes"][0]["page"], "/cart");
        assert_eq!(o["routes"][0]["failures"], 2);
        assert_eq!(o["routes"][0]["lastMessage"], "shop error 10");
        assert_eq!(o["routes"].as_array().unwrap().len(), 2);
        assert_eq!(o["trend"]["bucket"], "hour");
        // 24 hours back from 10:00 plus the current hour: 25 buckets, zero-filled.
        let points = o["trend"]["points"].as_array().unwrap();
        assert_eq!(points.len(), 25);
        let errors: i64 = points.iter().map(|p| p["errors"].as_i64().unwrap()).sum();
        assert_eq!(errors, 3);
    }

    #[test]
    fn long_windows_are_daily_with_deployments() {
        let o = overview(
            &[ev("shop", "error", false, None, 3 * 24 * 60)],
            &[],
            NOW,
            168,
        );
        assert_eq!(o["trend"]["bucket"], "day");
        // 2026-08-25 .. 2026-09-01
        assert_eq!(o["trend"]["points"].as_array().unwrap().len(), 8);
        assert_eq!(o["trend"]["points"][4]["errors"], 1);
        assert_eq!(o["since"], format(NOW - 168 * HOUR_MS));
    }
}
