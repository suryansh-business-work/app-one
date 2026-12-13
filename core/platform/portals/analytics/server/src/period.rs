//! The period a dashboard reports on, and the calendar it is read in.
//!
//! A preset length ending now (7 to 365 days) or a calendar range (`from`/`to`, both included, at most a year), each
//! compared with the period of the same length just before it. Days are cut at the viewer's UTC offset (minutes east of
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

/// What a page asked for (query string): `days`, or `from` and `to`; `offset` minutes east of UTC; `platform`.
#[derive(Debug, Default, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeriodQuery {
    pub days: Option<i64>,
    pub from: Option<String>,
    pub to: Option<String>,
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
    /// The comparison period, `[prev_from, prev_to)`: the same length just before.
    pub prev_from: i64,
    pub prev_to: i64,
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
    while at <= to {
        push(bucket_of_day(&day_key(at, offset), g));
        at += DAY_MS;
    }
    push(bucket_of_day(&day_key(to, offset), g));
    out
}

/// The minutes east of UTC a request asked for, within reason.
pub fn offset_of(q: &PeriodQuery) -> i64 {
    q.offset.unwrap_or(0).clamp(-MAX_OFFSET_MIN, MAX_OFFSET_MIN)
}

/// The period a page reports on: a preset length ending `now`, or a calendar range never past `now`.
pub fn resolve(q: &PeriodQuery, now: i64) -> Result<Window, String> {
    let offset = offset_of(q);
    let (from, to) = match (q.from.as_deref(), q.to.as_deref()) {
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
            (start, to)
        }
        _ => {
            let span = q.days.unwrap_or(DEFAULT_DAYS).clamp(MIN_DAYS, MAX_DAYS);
            (now - span * DAY_MS, now)
        }
    };
    let days = ((to - from) as f64 / DAY_MS as f64).round().max(1.0) as i64;
    let granularity = granularity_for(days);
    Ok(Window {
        days,
        from,
        to,
        prev_from: from - (to - from),
        prev_to: from,
        granularity,
        offset,
        buckets: buckets_between(from, to, offset, granularity),
    })
}

/// A preset period of `days` ending now, at UTC (alerts and mails, which have no browser).
pub fn last_days(days: i64, now: i64) -> Window {
    resolve(
        &PeriodQuery {
            days: Some(days),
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
        assert_eq!((one.days, one.buckets.len()), (1, 2));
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
