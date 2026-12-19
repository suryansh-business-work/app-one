//! The period a dashboard reports on, and the calendar it is read in.
//!
//! A preset length ending now (7 to 365 days), a named period (today, this month, a month) or a calendar range
//! (`from`/`to`, both included, at most a year), each compared with the period just before it or with the same days a
//! year earlier. Days are cut at the organization's UTC offset when it set one, else at the viewer's (minutes east of
//! UTC, sent by the browser), so an event at 11 pm belongs to that evening, not to the UTC day. A month of daily bars
//! reads well; a quarter needs weeks; a year needs months.

use portal_engine::calendar::{add_days, day_number, weekday};
use portal_engine::values::civil_from_days;
use serde::Deserialize;

pub const DAY_MS: i64 = 86_400_000;
pub const MIN_DAYS: i64 = 7;
pub const MAX_DAYS: i64 = 365;
pub const DEFAULT_DAYS: i64 = 30;
/// A custom range may be as short as a day, and as long as a leap year.
const MAX_RANGE_DAYS: i64 = 366;
/// The furthest any place on earth is from UTC.
const MAX_OFFSET_MIN: i64 = 14 * 60;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Granularity {
    Day,
    Week,
    Month,
}

impl Granularity {
    pub fn name(self) -> &'static str {
        match self {
            Self::Day => "day",
            Self::Week => "week",
            Self::Month => "month",
        }
    }
}

/// What a page asked for (query string): `days`, a `preset`, or `from` and `to`; `compare`; `offset` minutes east of UTC; `platform`.
#[derive(Debug, Default, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeriodQuery {
    pub days: Option<i64>,
    /// today, yesterday, this-month, last-month or a month (`2026-10`).
    pub preset: Option<String>,
    pub from: Option<String>,
    pub to: Option<String>,
    /// previous (the default) or year.
    pub compare: Option<String>,
    pub offset: Option<i64>,
    pub platform: Option<String>,
    pub app_version: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Window {
    pub days: i64,
    /// `[from, to)` in epoch milliseconds.
    pub from: i64,
    pub to: i64,
    /// The comparison period, `[prev_from, prev_to)`: just before, or the same days a year earlier.
    pub prev_from: i64,
    pub prev_to: i64,
    /// Compared with a year earlier.
    pub year_before: bool,
    pub granularity: Granularity,
    /// Minutes east of UTC the days are cut at.
    pub offset: i64,
    /// Every bucket in the window, oldest first: a chart's x axis, gaps included.
    pub buckets: Vec<String>,
}

/// The calendar day (`YYYY-MM-DD`) an instant falls on at `offset` minutes east of UTC.
pub fn day_key(ms: i64, offset: i64) -> String {
    civil_from_days((ms + offset * 60_000).div_euclid(DAY_MS))
}

/// The instant a calendar day begins at `offset`.
pub fn day_start(day: &str, offset: i64) -> Option<i64> {
    day_number(day).map(|n| n * DAY_MS - offset * 60_000)
}

/// The bucket a calendar day belongs to: itself, its Monday, or its month's first day.
pub fn bucket_of_day(day: &str, g: Granularity) -> String {
    match g {
        Granularity::Day => day.to_owned(),
        Granularity::Month => format!("{}-01", &day[..7.min(day.len())]),
        Granularity::Week => monday_of(day),
    }
}

/// The Monday on or before a day.
pub fn monday_of(day: &str) -> String {
    let since_monday = weekday(day).map_or(0, |w| (i64::from(w) + 6) % 7);
    add_days(day, -since_monday)
}

fn granularity_for(days: i64) -> Granularity {
    if days <= 31 {
        Granularity::Day
    } else if days <= 120 {
        Granularity::Week
    } else {
        Granularity::Month
    }
}

fn buckets_between(from: i64, to: i64, offset: i64, g: Granularity) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut push = |b: String| {
        if out.last() != Some(&b) && !out.contains(&b) {
            out.push(b);
        }
    };
    let mut at = from;
    while at < to {
        push(bucket_of_day(&day_key(at, offset), g));
        at += DAY_MS;
    }
    push(bucket_of_day(&day_key(to - 1, offset), g));
    out
}

/// The minutes east of UTC a request asked for, within reason.
pub fn offset_of(q: &PeriodQuery) -> i64 {
    q.offset.unwrap_or(0).clamp(-MAX_OFFSET_MIN, MAX_OFFSET_MIN)
}

/// The same calendar day and time a year earlier; 29 February becomes the 28th.
fn year_earlier(ms: i64, offset: i64) -> i64 {
    let day = day_key(ms, offset);
    let Some((year, rest)) = day.split_once('-') else {
        return ms;
    };
    let year = year.parse::<i64>().unwrap_or(1970) - 1;
    let before = day_start(&format!("{year:04}-{rest}"), offset)
        .or_else(|| day_start(&format!("{year:04}-02-28"), offset));
    match (day_start(&day, offset), before) {
        (Some(start), Some(b)) => b + (ms - start),
        _ => ms,
    }
}

/// The first day of the month `day` is in, and of the months before and after.
fn months_around(day: &str) -> (String, String, String) {
    let first = bucket_of_day(day, Granularity::Month);
    let before = bucket_of_day(&add_days(&first, -1), Granularity::Month);
    let after = bucket_of_day(&add_days(&first, 31), Granularity::Month);
    (before, first, after)
}

/// A named period as `(from, to, compared from, compared to)`.
fn named(preset: &str, offset: i64, now: i64) -> Result<(i64, i64, i64, i64), String> {
    let start = |day: &str| day_start(day, offset).unwrap_or(now);
    let today = day_key(now, offset);
    let whole_month = |day: &str| {
        let (before, first, after) = months_around(day);
        let (from, to) = (start(&first), start(&after).min(now));
        // A month so far is compared with as much of the month before.
        let prev = start(&before);
        let full = start(&after) <= now;
        let prev_to = if full {
            from
        } else {
            (prev + to - from).min(from)
        };
        (from, to, prev, prev_to)
    };
    Ok(match preset {
        "today" => {
            let from = start(&today);
            (from, now, from - DAY_MS, now - DAY_MS)
        }
        "yesterday" => {
            let to = start(&today);
            (to - DAY_MS, to, to - 2 * DAY_MS, to - DAY_MS)
        }
        "this-month" => whole_month(&today),
        "last-month" => whole_month(&months_around(&today).0),
        month => {
            let first = format!("{month}-01");
            if month.len() != 7 || day_start(&first, offset).is_none_or(|s| s >= now) {
                return Err(
                    "Choose today, yesterday, this-month, last-month or a past month like 2026-10."
                        .into(),
                );
            }
            whole_month(&first)
        }
    })
}

/// The period a page reports on: a preset length ending `now`, or a calendar range never past `now`.
pub fn resolve(q: &PeriodQuery, now: i64) -> Result<Window, String> {
    let offset = offset_of(q);
    let year_before = match q.compare.as_deref().unwrap_or_default() {
        "" | "previous" => false,
        "year" => true,
        _ => return Err("Compare with previous or year.".into()),
    };
    let preset = q.preset.as_deref().filter(|p| !p.is_empty());
    let just_before = |from: i64, to: i64| (from, to, from - (to - from), from);
    let (from, to, prev_from, prev_to) = match (q.from.as_deref(), q.to.as_deref()) {
        _ if preset.is_some() => named(preset.unwrap_or_default(), offset, now)?,
        (Some(f), Some(t)) if !f.is_empty() && !t.is_empty() => {
            let (Some(start), Some(end)) = (day_start(f, offset), day_start(t, offset)) else {
                return Err("Dates must be written YYYY-MM-DD.".into());
            };
            let to = (end + DAY_MS).min(now);
            if start >= to {
                return Err(
                    "The start date must be on or before the end date, and not in the future."
                        .into(),
                );
            }
            if to - start > MAX_RANGE_DAYS * DAY_MS {
                return Err("A range can cover at most a year.".into());
            }
            just_before(start, to)
        }
        _ => {
            let span = q.days.unwrap_or(DEFAULT_DAYS).clamp(MIN_DAYS, MAX_DAYS);
            just_before(now - span * DAY_MS, now)
        }
    };
    let (prev_from, prev_to) = if year_before {
        (year_earlier(from, offset), year_earlier(to, offset))
    } else {
        (prev_from, prev_to)
    };
    let days = ((to - from) as f64 / DAY_MS as f64).round().max(1.0) as i64;
    let granularity = granularity_for(days);
    Ok(Window {
        days,
        from,
        to,
        prev_from,
        prev_to,
        year_before,
        granularity,
        offset,
        buckets: buckets_between(from, to, offset, granularity),
    })
}

/// A preset period of `days` ending now, its days cut at `offset` (alerts and mails, which have no browser).
pub fn last_days(days: i64, offset: i64, now: i64) -> Window {
    resolve(
        &PeriodQuery {
            days: Some(days),
            offset: Some(offset),
            ..PeriodQuery::default()
        },
        now,
    )
    .unwrap_or_else(|_| unreachable!("a preset period always resolves"))
}

/// Per-day totals laid onto the window's buckets, zeroes included.
pub fn series_from_days<'a>(
    rows: impl IntoIterator<Item = (&'a str, f64)>,
    w: &Window,
) -> Vec<f64> {
    let mut totals: std::collections::HashMap<String, f64> = std::collections::HashMap::new();
    for (day, value) in rows {
        *totals.entry(bucket_of_day(day, w.granularity)).or_default() += value;
    }
    w.buckets
        .iter()
        .map(|b| totals.get(b).copied().unwrap_or(0.0))
        .collect()
}

/// `part` as a percentage of `whole`, one decimal; None when there is no whole.
pub fn rate(part: f64, whole: f64) -> Option<f64> {
    (whole > 0.0).then(|| round1(part / whole * 100.0))
}

/// `part` as a percentage of `whole`, one decimal; 0 when there is no whole (dashboards' tiles).
pub fn pct(part: f64, whole: f64) -> f64 {
    rate(part, whole).unwrap_or(0.0)
}

pub fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

/// `total ÷ count`, one decimal; 0 when there is nothing to divide by.
pub fn mean(total: f64, count: f64) -> f64 {
    if count > 0.0 {
        round1(total / count)
    } else {
        0.0
    }
}

/// The ISO instant of epoch milliseconds.
pub fn iso(ms: i64) -> String {
    mongodb::bson::DateTime::from_millis(ms)
        .try_to_rfc3339_string()
        .unwrap_or_default()
}

/// Epoch milliseconds of an ISO 8601 instant.
pub fn parse_instant(s: &str) -> Option<i64> {
    mongodb::bson::DateTime::parse_rfc3339_str(s.trim())
        .ok()
        .map(|d| d.timestamp_millis())
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_797_076_800_000; // 2026-12-12T12:00:00Z

    fn q(days: Option<i64>, from: Option<&str>, to: Option<&str>, offset: i64) -> PeriodQuery {
        PeriodQuery {
            days,
            from: from.map(str::to_owned),
            to: to.map(str::to_owned),
            offset: Some(offset),
            ..PeriodQuery::default()
        }
    }

    #[test]
    fn cuts_days_at_the_viewers_offset() {
        assert_eq!(iso(NOW), "2026-12-12T12:00:00Z");
        // 20:00 UTC is already the next day in India (+05:30), still the same day in New York (-05:00).
        let late = NOW + 8 * 3_600_000;
        assert_eq!(day_key(late, 330), "2026-12-13");
        assert_eq!(day_key(late, -300), "2026-12-12");
        assert_eq!(
            day_start("2026-12-12", 330),
            Some(NOW - 12 * 3_600_000 - 330 * 60_000)
        );
    }

    #[test]
    fn names_buckets_by_day_monday_or_month() {
        assert_eq!(bucket_of_day("2026-10-28", Granularity::Day), "2026-10-28");
        assert_eq!(bucket_of_day("2026-10-28", Granularity::Week), "2026-10-26");
        assert_eq!(bucket_of_day("2026-11-01", Granularity::Week), "2026-10-26");
        assert_eq!(bucket_of_day("2026-10-26", Granularity::Week), "2026-10-26");
        assert_eq!(
            bucket_of_day("2026-10-28", Granularity::Month),
            "2026-10-01"
        );
    }

    #[test]
    fn resolves_a_preset_and_its_comparison() {
        let w = resolve(&q(Some(30), None, None, 0), NOW).unwrap();
        assert_eq!(w.days, 30);
        assert_eq!(w.to - w.from, 30 * DAY_MS);
        assert_eq!((w.prev_from, w.prev_to), (w.from - 30 * DAY_MS, w.from));
        assert_eq!(w.granularity, Granularity::Day);
        assert_eq!(w.buckets.len(), 31);
        assert_eq!(w.buckets.last().unwrap(), "2026-12-12");
        // Presets are clamped to 7..365 days; quarters read by week, years by month.
        assert_eq!(resolve(&q(Some(2), None, None, 0), NOW).unwrap().days, 7);
        assert_eq!(
            resolve(&q(Some(90), None, None, 0), NOW)
                .unwrap()
                .granularity,
            Granularity::Week
        );
        let year = resolve(&q(Some(9999), None, None, 0), NOW).unwrap();
        assert_eq!((year.days, year.granularity), (365, Granularity::Month));
        assert_eq!(year.buckets.first().unwrap(), "2025-12-01");
    }

    #[test]
    fn resolves_a_calendar_range_never_past_now() {
        let w = resolve(&q(None, Some("2026-12-01"), Some("2026-12-31"), 0), NOW).unwrap();
        assert_eq!(w.from, day_start("2026-12-01", 0).unwrap());
        assert_eq!(w.to, NOW);
        assert_eq!(w.buckets.first().unwrap(), "2026-12-01");
        assert_eq!(w.buckets.last().unwrap(), "2026-12-12");
        let one = resolve(&q(None, Some("2026-12-01"), Some("2026-12-01"), 0), NOW).unwrap();
        assert_eq!((one.days, one.buckets), (1, vec!["2026-12-01".to_owned()]));
    }

    #[test]
    fn resolves_named_periods() {
        // 23:30 on 12 December in India: the day there, not the UTC day, is today.
        let now = parse_instant("2026-12-12T18:00:00Z").unwrap();
        let named = |preset: &str| {
            resolve(
                &PeriodQuery {
                    preset: Some(preset.into()),
                    ..q(None, None, None, 330)
                },
                now,
            )
        };
        let days =
            |w: &Window| [w.from, w.to - 1, w.prev_from, w.prev_to - 1].map(|t| day_key(t, 330));
        let today = named("today").unwrap();
        assert_eq!(
            days(&today),
            ["2026-12-12", "2026-12-12", "2026-12-11", "2026-12-11"]
        );
        assert_eq!((today.days, today.buckets.len()), (1, 1));
        assert_eq!(today.prev_to, now - DAY_MS, "up to the same hour");
        assert_eq!(
            days(&named("yesterday").unwrap()),
            ["2026-12-11", "2026-12-11", "2026-12-10", "2026-12-10"]
        );
        assert_eq!(
            days(&named("this-month").unwrap()),
            ["2026-12-01", "2026-12-12", "2026-11-01", "2026-11-12"]
        );
        assert_eq!(
            days(&named("last-month").unwrap()),
            ["2026-11-01", "2026-11-30", "2026-10-01", "2026-10-31"]
        );
        assert_eq!(
            days(&named("2026-02").unwrap()),
            ["2026-02-01", "2026-02-28", "2026-01-01", "2026-01-31"]
        );
        for bad in ["2027-01", "2026-13", "someday"] {
            assert!(named(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn compares_with_the_same_days_a_year_earlier() {
        let year = |from: &str, to: &str, compare: &str| {
            resolve(
                &PeriodQuery {
                    compare: Some(compare.into()),
                    ..q(None, Some(from), Some(to), 330)
                },
                NOW,
            )
        };
        let w = year("2026-11-01", "2026-11-30", "year").unwrap();
        assert!(w.year_before);
        assert_eq!(
            (day_key(w.prev_from, 330), day_key(w.prev_to - 1, 330)),
            ("2025-11-01".into(), "2025-11-30".into())
        );
        let leap = parse_instant("2028-02-29T06:00:00Z").unwrap();
        assert_eq!(iso(year_earlier(leap, 0)), "2027-02-28T06:00:00Z");
        assert!(year("2026-11-01", "2026-11-30", "decade").is_err());
    }

    #[test]
    fn refuses_bad_ranges() {
        assert!(resolve(&q(None, Some("12/01/2026"), Some("2026-12-02"), 0), NOW).is_err());
        assert!(resolve(&q(None, Some("2026-12-05"), Some("2026-12-01"), 0), NOW).is_err());
        assert!(resolve(&q(None, Some("2026-12-20"), Some("2026-12-25"), 0), NOW).is_err());
        assert!(resolve(&q(None, Some("2025-01-01"), Some("2026-12-01"), 0), NOW).is_err());
    }

    #[test]
    fn lays_days_on_buckets_and_rounds_rates() {
        let w = resolve(&q(Some(90), None, None, 0), NOW).unwrap();
        let s = series_from_days(
            [
                ("2026-12-07", 2.0),
                ("2026-12-09", 3.0),
                ("2020-01-01", 9.0),
            ],
            &w,
        );
        assert_eq!(s.len(), w.buckets.len());
        assert_eq!(*s.last().unwrap(), 5.0);
        assert_eq!(rate(2.0, 3.0), Some(66.7));
        assert_eq!(rate(1.0, 0.0), None);
        assert_eq!(pct(1.0, 0.0), 0.0);
        assert_eq!(mean(10.0, 3.0), 3.3);
        assert_eq!(parse_instant("2026-12-12T12:00:00Z"), Some(NOW));
        assert_eq!(parse_instant("yesterday"), None);
    }
}
