//! How often people come and whether they stay: people per day, week and month, how many of them return after their
//! first day, who stopped coming, and what part of them reaches a goal. Read from the sessions (the roll-up of the
//! events), grouped per person and day by the database, so a year of events is never loaded for it. A visit counts on
//! the day it began.

use crate::business::{Tile, tile};
use crate::period::{DAY_MS, Window, day_key, rate, round1};
use crate::product::{self, actor_of, first_seen};
use crate::store::{self, EVENTS, MAX_ROWS, Narrow, SESSIONS};
use futures::TryStreamExt;
use mongodb::Database;
use mongodb::bson::{DateTime, Document, doc};
use portal_engine::calendar::add_days;
use serde::Serialize;
use std::collections::{HashMap, HashSet};

const WEEK: i64 = 7;
const MONTH: i64 = 30;

type Days = HashMap<String, HashSet<String>>;

/// The figures of one period; None where nothing was measured, which is not zero.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Habits {
    pub daily_average: Option<f64>,
    pub weekly: Option<i64>,
    pub monthly: Option<i64>,
    pub stickiness: Option<f64>,
    pub day1: Option<f64>,
    pub day7: Option<f64>,
    pub day30: Option<f64>,
    pub churn: Option<f64>,
    pub new_devices: Option<i64>,
    pub conversion: Option<f64>,
}

/// People with an active day from `first` to `last`, both included.
pub fn active_in<'a>(days: &'a Days, first: &str, last: &str) -> HashSet<&'a str> {
    days.iter()
        .filter(|(_, d)| d.iter().any(|x| x.as_str() >= first && x.as_str() <= last))
        .map(|(a, _)| a.as_str())
        .collect()
}

/// People per day from `first` to `last`, averaged over every one of those days.
fn per_day(days: &Days, first: &str, last: &str) -> f64 {
    let mut count = 0_i64;
    let mut day = first.to_owned();
    while day.as_str() <= last {
        count += 1;
        day = add_days(&day, 1);
    }
    let active: usize = days
        .values()
        .map(|d| {
            d.iter()
                .filter(|x| x.as_str() >= first && x.as_str() <= last)
                .count()
        })
        .sum();
    active as f64 / count.max(1) as f64
}

/// The averages and ranges up to `last`; every figure None when nobody was there in the month or the period.
pub fn rhythm(days: &Days, first: &str, last: &str) -> Habits {
    let month = add_days(last, 1 - MONTH);
    let monthly = active_in(days, &month, last).len();
    let seen = active_in(days, first, last).len();
    if monthly == 0 && seen == 0 {
        return Habits::default();
    }
    Habits {
        daily_average: Some(round1(per_day(days, first, last))),
        weekly: Some(active_in(days, &add_days(last, 1 - WEEK), last).len() as i64),
        monthly: Some(monthly as i64),
        stickiness: rate(per_day(days, &month, last), monthly as f64),
        ..Habits::default()
    }
}

/// Of the people of the period before, the share not seen in this one; None when there was nobody before.
pub fn churn(before: &HashSet<&str>, now: &HashSet<&str>) -> Option<f64> {
    let gone = before.iter().filter(|a| !now.contains(*a)).count();
    rate(gone as f64, before.len() as f64)
}

fn visits(org: &str, from: i64, to: i64, narrow: &Narrow) -> Document {
    let mut f = doc! { "orgId": org, "startedAt": { "$gte": DateTime::from_millis(from), "$lt": DateTime::from_millis(to) } };
    narrow.apply(&mut f);
    f
}

/// Who was active on which day: (person or visitor → days), and the devices seen.
async fn active_days(
    db: &Database,
    org: &str,
    (from, to): (i64, i64),
    narrow: &Narrow,
    offset: i64,
) -> Result<(Days, bool), mongodb::error::Error> {
    let local = doc! { "$add": ["$startedAt", offset * 60_000] };
    let rows: Vec<Document> = store::coll(db, SESSIONS)
        .aggregate([
            doc! { "$match": visits(org, from, to, narrow) },
            doc! { "$group": { "_id": { "u": "$userId", "d": "$deviceId", "day": { "$dateToString": { "date": local, "format": "%Y-%m-%d" } } } } },
            doc! { "$limit": MAX_ROWS },
        ])
        .allow_disk_use(true)
        .await?
        .try_collect()
        .await?;
    let capped = rows.len() as i64 >= MAX_ROWS;
    let keys: Vec<&Document> = rows
        .iter()
        .filter_map(|r| r.get_document("_id").ok())
        .collect();
    let unsigned: Vec<String> = keys
        .iter()
        .filter(|k| k.get_str("u").is_err())
        .filter_map(|k| k.get_str("d").ok().map(str::to_owned))
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    let owners = store::device_owners(db, org, &unsigned).await?;
    let mut days = Days::new();
    for k in keys {
        let who = actor_of(
            k.get_str("u").ok(),
            k.get_str("d").unwrap_or_default(),
            &owners,
        );
        days.entry(who)
            .or_default()
            .insert(k.get_str("day").unwrap_or_default().to_owned());
    }
    Ok((days, capped))
}

/// Devices whose first visit ever falls in `[from, to)`.
async fn new_devices(
    db: &Database,
    org: &str,
    (from, to): (i64, i64),
    narrow: &Narrow,
) -> Result<i64, mongodb::error::Error> {
    let start = DateTime::from_millis(from);
    let rows: Vec<Document> = store::coll(db, SESSIONS)
        .aggregate([
            doc! { "$match": visits(org, from, to, narrow) },
            doc! { "$group": { "_id": "$deviceId" } },
            doc! { "$lookup": {
                "from": SESSIONS, "let": { "d": "$_id" }, "as": "earlier",
                "pipeline": [
                    { "$match": { "orgId": org, "startedAt": { "$lt": start }, "$expr": { "$eq": ["$deviceId", "$$d"] } } },
                    { "$limit": 1 },
                    { "$project": { "_id": 1 } },
                ],
            } },
            doc! { "$match": { "earlier": { "$size": 0 } } },
            doc! { "$count": "n" },
        ])
        .allow_disk_use(true)
        .await?
        .try_collect()
        .await?;
    Ok(rows.first().map_or(0, |d| store::int(d, "n")))
}

/// The people who sent one of `goals` in the period.
async fn converted(
    db: &Database,
    org: &str,
    (from, to): (i64, i64),
    narrow: &Narrow,
    goals: &[String],
) -> Result<HashSet<String>, mongodb::error::Error> {
    let mut f = doc! { "orgId": org, "eventName": { "$in": goals }, "occurredAt": { "$gte": DateTime::from_millis(from), "$lt": DateTime::from_millis(to) } };
    narrow.apply(&mut f);
    let rows: Vec<Document> = store::coll(db, EVENTS)
        .aggregate([
            doc! { "$match": f },
            doc! { "$group": { "_id": { "u": "$userId", "d": "$deviceId" } } },
            doc! { "$limit": MAX_ROWS },
        ])
        .await?
        .try_collect()
        .await?;
    let keys = rows.iter().filter_map(|r| r.get_document("_id").ok());
    let unsigned: Vec<String> = keys
        .clone()
        .filter(|k| k.get_str("u").is_err())
        .filter_map(|k| k.get_str("d").ok().map(str::to_owned))
        .collect();
    let owners = store::device_owners(db, org, &unsigned).await?;
    Ok(keys
        .map(|k| {
            actor_of(
                k.get_str("u").ok(),
                k.get_str("d").unwrap_or_default(),
                &owners,
            )
        })
        .collect())
}

struct Side {
    habits: Habits,
    people: HashSet<String>,
    capped: bool,
}

/// One period's figures, without churn (which needs two).
async fn side(
    db: &Database,
    org: &str,
    (from, to): (i64, i64),
    (offset, now): (i64, i64),
    narrow: &Narrow,
    goals: &[String],
) -> Result<Side, mongodb::error::Error> {
    let (first, last) = (day_key(from, offset), day_key(to - 1, offset));
    // The month behind the period's end, and the month after it in which its newcomers may return.
    let read = (
        from.min(to - (MONTH + 1) * DAY_MS),
        (to + (MONTH + 1) * DAY_MS).min(now + 1),
    );
    let (days, capped) = active_days(db, org, read, narrow, offset).await?;
    let people: HashSet<String> = active_in(&days, &first, &last)
        .into_iter()
        .map(str::to_owned)
        .collect();
    let mut habits = rhythm(&days, &first, &last);
    if people.is_empty() {
        return Ok(Side {
            habits,
            people,
            capped,
        });
    }
    let within: Days = days
        .iter()
        .map(|(a, d)| {
            let d = d.iter().filter(|x| x.as_str() >= first.as_str());
            (a.clone(), d.cloned().collect::<HashSet<_>>())
        })
        .filter(|(_, d)| !d.is_empty())
        .collect();
    let starts = first_seen(&within, &first, &last);
    let who: Vec<String> = starts.keys().cloned().collect();
    let earlier = store::seen_before(db, org, &who, from).await?;
    let starts: HashMap<String, String> = starts
        .into_iter()
        .filter(|(a, _)| !earlier.contains(a))
        .collect();
    let back = product::compute_retention(&starts, &within, false, &day_key(now, offset));
    let on = |day: i64| {
        let i = back.offsets.iter().position(|o| *o == day)?;
        back.average.get(i).copied().flatten()
    };
    (habits.day1, habits.day7, habits.day30) = (on(1), on(7), on(30));
    habits.new_devices = Some(new_devices(db, org, (from, to), narrow).await?);
    if !goals.is_empty() {
        let reached = converted(db, org, (from, to), narrow, goals).await?;
        let reached = reached.iter().filter(|a| people.contains(*a)).count();
        habits.conversion = rate(reached as f64, people.len() as f64);
    }
    Ok(Side {
        habits,
        people,
        capped,
    })
}

/// The tiles of a period against the compared one, and whether a read stopped at the cap.
pub async fn load(
    db: &Database,
    org: &str,
    w: &Window,
    narrow: &Narrow,
    goals: &[String],
) -> Result<(Vec<Tile>, bool), mongodb::error::Error> {
    let at = (w.offset, store::now());
    let (mut now, before) = futures::try_join!(
        side(db, org, (w.from, w.to), at, narrow, goals),
        side(db, org, (w.prev_from, w.prev_to), at, narrow, goals),
    )?;
    now.habits.churn = churn(
        &before.people.iter().map(String::as_str).collect(),
        &now.people.iter().map(String::as_str).collect(),
    );
    Ok((
        tiles(&now.habits, &before.habits),
        now.capped || before.capped,
    ))
}

fn pair(
    key: &str,
    label: &str,
    (value, previous): (Option<f64>, Option<f64>),
    format: &'static str,
    hint: &str,
) -> Tile {
    Tile {
        value,
        previous,
        ..tile(key, label, 0.0, 0.0, format, hint)
    }
}

pub fn tiles(now: &Habits, before: &Habits) -> Vec<Tile> {
    let n = |f: fn(&Habits) -> Option<i64>| (f(now).map(|v| v as f64), f(before).map(|v| v as f64));
    let f = |f: fn(&Habits) -> Option<f64>| (f(now), f(before));
    let mut gone = pair(
        "product-churn",
        "Stopped coming",
        (now.churn, None),
        "percent",
        "People of the period before not seen in this one",
    );
    gone.higher_is_better = false;
    vec![
        pair(
            "product-daily-average",
            "People per day",
            f(|h| h.daily_average),
            "number",
            "On an average day of the period",
        ),
        pair(
            "product-weekly",
            "People per week",
            n(|h| h.weekly),
            "number",
            "Seen in the period's last 7 days",
        ),
        pair(
            "product-monthly",
            "People per month",
            n(|h| h.monthly),
            "number",
            "Seen in the 30 days up to the period's end",
        ),
        pair(
            "product-stickiness",
            "Stickiness",
            f(|h| h.stickiness),
            "percent",
            "An average day's people as a share of the month's",
        ),
        pair(
            "product-day1",
            "Back after 1 day",
            f(|h| h.day1),
            "percent",
            "New people who came again the next day",
        ),
        pair(
            "product-day7",
            "Back after 7 days",
            f(|h| h.day7),
            "percent",
            "New people who came again on day 7",
        ),
        pair(
            "product-day30",
            "Back after 30 days",
            f(|h| h.day30),
            "percent",
            "New people who came again on day 30",
        ),
        gone,
        pair(
            "product-new-devices",
            "New devices",
            n(|h| h.new_devices),
            "number",
            "Phones and browsers seen for the first time",
        ),
        pair(
            "product-conversion",
            "Reached a goal",
            f(|h| h.conversion),
            "percent",
            "People who sent one of your goal events",
        ),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn days(rows: &[(&str, &[&str])]) -> Days {
        rows.iter()
            .map(|(a, d)| ((*a).to_owned(), d.iter().map(|x| (*x).to_owned()).collect()))
            .collect()
    }

    #[test]
    fn counts_people_per_day_week_and_month() {
        let d = days(&[
            ("a", &["2026-12-01", "2026-12-09", "2026-12-10"]),
            ("b", &["2026-12-10"]),
            ("c", &["2026-11-15"]),
            ("d", &["2026-10-01"]),
        ]);
        let h = rhythm(&d, "2026-12-09", "2026-12-10");
        assert_eq!(h.daily_average, Some(1.5));
        assert_eq!((h.weekly, h.monthly), (Some(2), Some(3)));
        // 5 active person-days over 30 days, of 3 people.
        assert_eq!(h.stickiness, Some(5.6));
        assert_eq!(
            rhythm(&Days::new(), "2026-12-09", "2026-12-10"),
            Habits::default(),
            "nothing measured is not zero"
        );
    }

    #[test]
    fn tells_who_stopped_coming() {
        let before = HashSet::from(["a", "b", "c", "d"]);
        assert_eq!(churn(&before, &HashSet::from(["a", "z"])), Some(75.0));
        assert_eq!(churn(&HashSet::new(), &HashSet::from(["a"])), None);
    }

    #[test]
    fn tiles_keep_what_is_not_known_empty() {
        let now = Habits {
            weekly: Some(4),
            ..Habits::default()
        };
        let t = tiles(&now, &Habits::default());
        assert_eq!(t.len(), 10);
        let weekly = t.iter().find(|t| t.key == "product-weekly").unwrap();
        assert_eq!((weekly.value, weekly.previous), (Some(4.0), None));
        let churn = t.iter().find(|t| t.key == "product-churn").unwrap();
        assert!(!churn.higher_is_better && churn.value.is_none());
    }
}
