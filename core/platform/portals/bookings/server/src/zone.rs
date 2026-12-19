//! Clocks on the wall. MongoDB knows every time zone and its history, so it is asked once for a zone's offsets over the
//! years that matter; after that every conversion is plain arithmetic.
//!
//! When the clocks go forward an hour does not exist: a time in it means the same wait after midnight, one hour later on
//! the clock. When they go back an hour exists twice: a time in it means the first one.

use crate::cx::{DAY, HOUR, MINUTE, now};
use mongodb::Database;
use mongodb::bson::{DateTime, Document, doc};
use mongodb::error::Error;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::values::{civil_from_days, parse_date};
use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};

/// How far back and ahead of today the offsets are asked for.
const BACK: i64 = 400;
const AHEAD: i64 = 900;
/// How long what MongoDB said is used.
const KEPT: i64 = 12 * HOUR;

#[derive(Debug, PartialEq, Eq)]
pub struct Zone {
    pub name: String,
    /// From when (milliseconds) which offset (milliseconds) counts, oldest first.
    steps: Vec<(i64, i64)>,
}

impl Zone {
    fn offset(&self, at: i64) -> i64 {
        let i = self.steps.partition_point(|s| s.0 <= at).max(1);
        self.steps.get(i - 1).map_or(0, |s| s.1)
    }

    /// The clock on the wall at `at`, counted like a moment in UTC.
    pub fn wall(&self, at: i64) -> i64 {
        at + self.offset(at)
    }

    /// The moment the clock on the wall shows `wall`.
    pub fn moment(&self, wall: i64) -> i64 {
        let around = [self.offset(wall - DAY), self.offset(wall + DAY)];
        let fits = around
            .into_iter()
            .find(|o| self.offset(wall - o) == *o)
            .unwrap_or(around[0]);
        wall - fits
    }

    /// The day it is there at `at`: `2027-03-28`.
    pub fn day(&self, at: i64) -> String {
        civil_from_days(self.wall(at).div_euclid(DAY))
    }

    /// Minutes since midnight on the clock there.
    pub fn minute(&self, at: i64) -> i64 {
        self.wall(at).rem_euclid(DAY) / MINUTE
    }

    /// The moment it is `minute` past midnight of `day` there.
    pub fn at(&self, day: &str, minute: i64) -> i64 {
        let number = portal_engine::calendar::day_number(day).unwrap_or(0);
        self.moment(number * DAY + minute * MINUTE)
    }

    /// `2027-03-28T18:30` there.
    pub fn parse(&self, local: &str) -> Option<i64> {
        let (day, time) = local.trim().split_once('T')?;
        parse_date(day)?;
        Some(self.at(day, minutes(time.get(..5)?)?))
    }

    /// `2027-03-28T18:30` for the moment `at`.
    pub fn local(&self, at: i64) -> String {
        format!("{}T{}", self.day(at), clock(self.minute(at)))
    }
}

/// `09:30` in minutes; `24:00` is the end of the day.
pub fn minutes(time: &str) -> Option<i64> {
    let (h, m) = time.split_once(':')?;
    let two = |t: &str| (t.len() == 2).then(|| t.parse::<i64>().ok()).flatten();
    let (h, m) = (two(h)?, two(m)?);
    let sum = h * 60 + m;
    (m < 60 && (0..=1440).contains(&sum)).then_some(sum)
}

pub fn clock(minute: i64) -> String {
    format!("{:02}:{:02}", minute / 60, minute % 60)
}

/// The offsets in `name` at `count` moments from `from`, `step` apart.
async fn offsets(
    db: &Database,
    name: &str,
    from: i64,
    step: i64,
    count: i64,
) -> Result<Vec<i64>, Error> {
    let at = doc! { "$dateAdd": { "startDate": "$from", "unit": "millisecond", "amount": { "$multiply": ["$$i", step] } } };
    let shown = doc! { "$dateToString": { "date": at, "format": "%Z", "timezone": name } };
    let all = doc! { "$map": { "input": { "$range": [0, count] }, "as": "i", "in": shown } };
    let mut found = db
        .aggregate([
            doc! { "$documents": [{ "from": DateTime::from_millis(from) }] },
            doc! { "$project": { "all": all } },
        ])
        .await?;
    let mut out = Vec::new();
    if found.advance().await? {
        let row: Document = found.deserialize_current()?;
        let shown = row.get_array("all").cloned().unwrap_or_default();
        let texts = shown.iter().filter_map(|b| b.as_str());
        out.extend(texts.map(|t| t.trim_start_matches('+').parse::<i64>().unwrap_or(0) * MINUTE));
    }
    Ok(out)
}

async fn load(db: &Database, name: &str) -> Result<Zone, Error> {
    let from = (now().div_euclid(DAY) - BACK) * DAY;
    let days = offsets(db, name, from, DAY, BACK + AHEAD).await?;
    let mut steps = vec![(from, days.first().copied().unwrap_or(0))];
    for (i, pair) in days.windows(2).enumerate() {
        if pair[0] == pair[1] {
            continue;
        }
        // Clocks change on a quarter of an hour somewhere in this day.
        let day = from + i64::try_from(i).unwrap_or(0) * DAY;
        let quarters = offsets(db, name, day, 15 * MINUTE, 97).await?;
        for (q, o) in quarters.iter().enumerate().skip(1) {
            if quarters[q - 1] != *o {
                steps.push((day + i64::try_from(q).unwrap_or(0) * 15 * MINUTE, *o));
            }
        }
    }
    Ok(Zone {
        name: name.to_owned(),
        steps,
    })
}

type Shelf = Mutex<HashMap<String, (i64, Arc<Zone>)>>;

fn shelf() -> &'static Shelf {
    static ZONES: OnceLock<Shelf> = OnceLock::new();
    ZONES.get_or_init(Shelf::default)
}

/// The zone called `name` (`Europe/Lisbon`, `UTC`), or why there is none.
pub async fn zone(db: &Database, name: &str) -> ApiResult<Arc<Zone>> {
    let at = now();
    let kept = shelf().lock().ok().and_then(|z| z.get(name).cloned());
    if let Some((_, zone)) = kept.filter(|(until, _)| *until > at) {
        return Ok(zone);
    }
    let unknown = || crate::cx::bad("timeZone", "Use a time zone like Europe/Lisbon.");
    let plain = |c: char| c.is_ascii_alphanumeric() || "/_+-".contains(c);
    if name.len() > 64
        || !name.starts_with(|c: char| c.is_ascii_alphabetic())
        || !name.chars().all(plain)
    {
        return Err(unknown());
    }
    let zone = match load(db, name).await {
        Ok(z) => Arc::new(z),
        Err(e)
            if e.to_string()
                .to_lowercase()
                .replace(' ', "")
                .contains("timezone") =>
        {
            return Err(unknown());
        }
        Err(e) => return Err(ApiError::internal(&e)),
    };
    if let Ok(mut z) = shelf().lock() {
        z.insert(name.to_owned(), (at + KEPT, zone.clone()));
    }
    Ok(zone)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Lisbon in 2027: an hour ahead from 28 March 01:00 to 31 October 01:00 (UTC).
    fn lisbon() -> Zone {
        let at = |t: &str| crate::cx::ms_of(t).unwrap();
        Zone {
            name: "Europe/Lisbon".into(),
            steps: vec![
                (at("2026-10-25T01:00:00Z"), 0),
                (at("2027-03-28T01:00:00Z"), HOUR),
                (at("2027-10-31T01:00:00Z"), 0),
            ],
        }
    }

    #[test]
    fn keeps_the_clock_when_it_changes() {
        let z = lisbon();
        let utc = |t: &str| crate::cx::iso(z.parse(t).unwrap())[..16].to_owned();
        assert_eq!(utc("2027-03-27T18:00"), "2027-03-27T18:00");
        assert_eq!(
            utc("2027-03-28T18:00"),
            "2027-03-28T17:00",
            "same clock, an hour earlier"
        );
        assert_eq!(
            utc("2027-03-28T01:30"),
            "2027-03-28T01:30",
            "01:30 does not exist: 02:30 there"
        );
        assert_eq!(
            z.local(z.parse("2027-03-28T01:30").unwrap()),
            "2027-03-28T02:30"
        );
        assert_eq!(
            utc("2027-10-31T01:30"),
            "2027-10-31T00:30",
            "the first of two"
        );
        assert_eq!(utc("2027-10-31T02:30"), "2027-10-31T02:30");
        let long = z.at("2027-11-01", 0) - z.at("2027-10-31", 0);
        let short = z.at("2027-03-29", 0) - z.at("2027-03-28", 0);
        assert_eq!((long / HOUR, short / HOUR), (25, 23));
        assert!(z.parse("2027-13-01T10:00").is_none() && z.parse("today").is_none());
    }

    #[test]
    fn reads_times_of_day() {
        assert_eq!(
            (minutes("09:30"), minutes("24:00")),
            (Some(570), Some(1440))
        );
        assert!(
            ["9:30", "24:01", "10:60", "ab:cd", "1000"]
                .iter()
                .all(|t| minutes(t).is_none())
        );
        assert_eq!(clock(570), "09:30");
    }
}
