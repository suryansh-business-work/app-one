//! When a schedule is due: the usual five fields (`30 9 * * mon-fri`) in the time zone of the schedule. The days are
//! worked out here; MongoDB, which knows every time zone, turns them into moments.

use mongodb::Database;
use mongodb::bson::{Bson, DateTime, Document, doc};
use portal_engine::calendar;
use portal_engine::tenancy::ORGS;
use std::collections::BTreeSet;

const MONTHS: [&str; 12] = [
    "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec",
];
const DAYS: [&str; 7] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
/// How far ahead the next time is looked for (29 February is at most 8 years away).
const HORIZON_DAYS: i64 = 366 * 8;

#[derive(Debug, Clone, PartialEq)]
pub struct Cron {
    minutes: BTreeSet<u32>,
    hours: BTreeSet<u32>,
    days: BTreeSet<u32>,
    months: BTreeSet<u32>,
    weekdays: BTreeSet<u32>,
    any_day: bool,
    any_weekday: bool,
}

fn number(text: &str, names: &[&str], first: u32) -> Option<u32> {
    let lower = text.to_lowercase();
    names
        .iter()
        .position(|n| *n == lower)
        .and_then(|i| u32::try_from(i).ok())
        .map(|i| i + first)
        .or_else(|| lower.parse().ok())
}

fn field(
    text: &str,
    what: &str,
    (low, high): (u32, u32),
    names: &[&str],
) -> Result<BTreeSet<u32>, String> {
    let bad = || format!("\"{text}\" is not a {what} ({low} to {high}).");
    let mut out = BTreeSet::new();
    for part in text.split(',') {
        let (range, step) = match part.split_once('/') {
            Some((r, s)) => (r, s.parse::<u32>().ok().filter(|s| *s > 0).ok_or_else(bad)?),
            None => (part, 1),
        };
        let (from, to) = if range == "*" {
            (low, high)
        } else if let Some((a, b)) = range.split_once('-') {
            (
                number(a, names, low).ok_or_else(bad)?,
                number(b, names, low).ok_or_else(bad)?,
            )
        } else {
            let n = number(range, names, low).ok_or_else(bad)?;
            (n, if part.contains('/') { high } else { n })
        };
        if from < low || to > high || from > to {
            return Err(bad());
        }
        out.extend((from..=to).step_by(step as usize));
    }
    Ok(out)
}

pub fn parse(text: &str) -> Result<Cron, String> {
    let parts: Vec<&str> = text.split_whitespace().collect();
    let [minute, hour, day, month, weekday] = parts[..] else {
        return Err("A schedule has five parts: minute, hour, day, month and weekday.".into());
    };
    let mut weekdays = field(weekday, "weekday", (0, 7), &DAYS)?;
    if weekdays.remove(&7) {
        weekdays.insert(0);
    }
    Ok(Cron {
        minutes: field(minute, "minute", (0, 59), &[])?,
        hours: field(hour, "hour", (0, 23), &[])?,
        days: field(day, "day", (1, 31), &[])?,
        months: field(month, "month", (1, 12), &MONTHS)?,
        weekdays,
        any_day: day.starts_with('*'),
        any_weekday: weekday.starts_with('*'),
    })
}

impl Cron {
    /// Is it due on this day (`2026-12-18`)? With both a day and a weekday given, either is enough.
    fn on(&self, day: &str) -> bool {
        let part = |r: std::ops::Range<usize>| day.get(r).and_then(|p| p.parse::<u32>().ok());
        let month = part(5..7).unwrap_or(0);
        let date = self.days.contains(&part(8..10).unwrap_or(0));
        let weekday = self.weekdays.contains(&calendar::weekday(day).unwrap_or(9));
        self.months.contains(&month)
            && if self.any_day || self.any_weekday {
                date && weekday
            } else {
                date || weekday
            }
    }

    /// The next `count` local times from `from` (`2026-12-18T09:30`) on, that minute included.
    pub fn next(&self, from: &str, count: usize) -> Vec<String> {
        let (first, clock) = from.split_at(10.min(from.len()));
        let clock = clock.trim_start_matches('T');
        let mut out = Vec::new();
        for ahead in 0..HORIZON_DAYS {
            let day = calendar::add_days(first, ahead);
            if !self.on(&day) {
                continue;
            }
            for h in &self.hours {
                for m in &self.minutes {
                    let at = format!("{h:02}:{m:02}");
                    if ahead == 0 && at.as_str() < clock {
                        continue;
                    }
                    out.push(format!("{day}T{at}"));
                    if out.len() == count {
                        return out;
                    }
                }
            }
        }
        out
    }
}

/// Runs one expression in MongoDB on the organization's row.
async fn ask(db: &Database, org: &str, value: Bson, zone: &str) -> Result<Vec<Bson>, String> {
    let good = !zone.is_empty()
        && zone.len() < 60
        && zone
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "/_+-:".contains(c));
    let wrong = || format!("\"{zone}\" is not a time zone.");
    if !good {
        return Err(wrong());
    }
    let pipeline = [
        doc! { "$match": { "_id": org } },
        doc! { "$project": { "_id": 0, "v": value } },
    ];
    let mut rows = db
        .collection::<Document>(ORGS)
        .aggregate(pipeline)
        .await
        .map_err(|_| wrong())?;
    let more = rows.advance().await.map_err(|_| wrong())?;
    let row = more.then(|| rows.deserialize_current());
    match row {
        Some(Ok(d)) => Ok(d.get_array("v").cloned().unwrap_or_default()),
        _ => Err("This organization does not exist.".into()),
    }
}

/// A moment as the clock of `zone` shows it (`2026-12-18T09:30`).
pub async fn local(db: &Database, org: &str, at: DateTime, zone: &str) -> Result<String, String> {
    let shown =
        doc! { "$dateToString": { "date": at, "format": "%Y-%m-%dT%H:%M", "timezone": zone } };
    let v = ask(db, org, Bson::Array(vec![shown.into()]), zone).await?;
    Ok(v.first()
        .and_then(Bson::as_str)
        .unwrap_or_default()
        .to_owned())
}

/// Local times of `zone` as moments.
pub async fn moments(
    db: &Database,
    org: &str,
    locals: &[String],
    zone: &str,
) -> Result<Vec<DateTime>, String> {
    let read: Vec<Bson> = locals
        .iter()
        .map(|l| {
            doc! { "$dateFromString": { "dateString": l, "format": "%Y-%m-%dT%H:%M", "timezone": zone } }
                .into()
        })
        .collect();
    let v = ask(db, org, Bson::Array(read), zone).await?;
    Ok(v.iter().filter_map(|b| b.as_datetime().copied()).collect())
}

/// The next `count` moments after `after` at which the schedule is due.
pub async fn upcoming(
    db: &Database,
    org: &str,
    cron: &str,
    zone: &str,
    after: DateTime,
    count: usize,
) -> Result<Vec<DateTime>, String> {
    let cron = parse(cron)?;
    let from = local(db, org, after, zone).await?;
    // Two more: this very minute does not count, and a clock change can fold two local times into one.
    let locals = cron.next(&from, count + 2);
    let mut at = moments(db, org, &locals, zone).await?;
    at.retain(|t| *t > after);
    at.sort_unstable();
    at.dedup();
    at.truncate(count);
    Ok(at)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn next(cron: &str, from: &str, n: usize) -> Vec<String> {
        parse(cron).unwrap().next(from, n)
    }

    #[test]
    fn finds_the_next_times() {
        // 18 December 2026 is a Friday.
        assert_eq!(
            next("30 9 * * mon-fri", "2026-12-18T09:31", 2),
            ["2026-12-21T09:30", "2026-12-22T09:30"]
        );
        assert_eq!(
            next("30 9 * * *", "2026-12-18T09:30", 1),
            ["2026-12-18T09:30"]
        );
        assert_eq!(
            next("*/20 8,9 * * *", "2026-12-18T08:30", 3),
            ["2026-12-18T08:40", "2026-12-18T09:00", "2026-12-18T09:20"]
        );
        assert_eq!(
            next("0 0 1 jan,jul *", "2026-12-18T08:30", 2),
            ["2027-01-01T00:00", "2027-07-01T00:00"]
        );
        assert_eq!(
            next("0 0 29 2 *", "2026-12-18T08:30", 1),
            ["2028-02-29T00:00"]
        );
        // A day or a weekday: either one.
        assert_eq!(
            next("0 6 20 * 7", "2026-12-18T08:30", 2),
            ["2026-12-20T06:00", "2026-12-27T06:00"]
        );
        assert_eq!(
            next("10/25 6 * * *", "2026-12-18T00:00", 2),
            ["2026-12-18T06:10", "2026-12-18T06:35"]
        );
        assert!(next("0 0 31 2 *", "2026-12-18T08:30", 1).is_empty());
    }

    #[test]
    fn refuses_nonsense() {
        for bad in [
            "",
            "* * * *",
            "60 * * * *",
            "* 24 * * *",
            "* * 0 * *",
            "* * * foo *",
            "* * * * 8",
            "*/0 * * * *",
            "5-2 * * * *",
            "a-b * * * *",
        ] {
            assert!(parse(bad).is_err(), "{bad}");
        }
    }
}
