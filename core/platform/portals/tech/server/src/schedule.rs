//! When a scheduled job (the database backup) is owed a run. The configured time is wall-clock time at the
//! organization's UTC offset, not the server's: 03:00 means the quiet hour the organization's users sleep through.
//! A server that was down through the window runs as soon as it is back rather than skipping to tomorrow.

use crate::clock::{DAY_MS, HOUR_MS, MINUTE_MS, day_of, day_start};
use portal_engine::calendar::{add_days, weekday};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Schedule {
    pub enabled: bool,
    /// `daily` or `weekly`.
    pub frequency: String,
    /// `HH:mm`, 24-hour.
    pub time_of_day: String,
    /// 0 = Sunday … 6 = Saturday (weekly only).
    pub weekday: u32,
    /// Minutes east of UTC (330 for +05:30).
    pub offset_minutes: i64,
}

/// `HH:mm` as hours and minutes, or None when it is not a time this can act on.
pub fn parse_time_of_day(value: &str) -> Option<(i64, i64)> {
    let (h, m) = value.trim().split_once(':')?;
    if h.is_empty()
        || h.len() > 2
        || m.len() != 2
        || !h.bytes().chain(m.bytes()).all(|b| b.is_ascii_digit())
    {
        return None;
    }
    let (h, m) = (h.parse::<i64>().ok()?, m.parse::<i64>().ok()?);
    (h <= 23 && m <= 59).then_some((h, m))
}

/// `+05:30`, `-04:00` or `Z` as minutes east of UTC (at most 14 hours either way).
pub fn parse_offset(value: &str) -> Option<i64> {
    let v = value.trim();
    if v.eq_ignore_ascii_case("z") {
        return Some(0);
    }
    let sign = match v.as_bytes().first()? {
        b'+' => 1,
        b'-' => -1,
        _ => return None,
    };
    let (h, m) = v[1..].split_once(':')?;
    if h.len() != 2 || m.len() != 2 || !h.bytes().chain(m.bytes()).all(|b| b.is_ascii_digit()) {
        return None;
    }
    let minutes = h.parse::<i64>().ok()? * 60 + m.parse::<i64>().ok()?;
    (m.parse::<i64>().ok()? < 60 && minutes <= 14 * 60).then_some(sign * minutes)
}

/// The instant the local calendar day `day` reaches `time`.
fn occurrence(day: &str, (h, m): (i64, i64), offset: i64) -> Option<i64> {
    Some(day_start(day)? + h * HOUR_MS + m * MINUTE_MS - offset * MINUTE_MS)
}

/// The most recent moment the schedule should have fired, at or before `now`; None when off or misconfigured.
pub fn last_due_at(s: &Schedule, now: i64) -> Option<i64> {
    if !s.enabled {
        return None;
    }
    let time = parse_time_of_day(&s.time_of_day)?;
    let local_day = day_of(now + s.offset_minutes * MINUTE_MS);
    let weekly = s.frequency == "weekly";
    let back = if weekly {
        i64::from((weekday(&local_day)? + 7 - s.weekday % 7) % 7)
    } else {
        0
    };
    let candidate = occurrence(&add_days(&local_day, -back), time, s.offset_minutes)?;
    if candidate <= now {
        return Some(candidate);
    }
    // Today's occurrence has not arrived yet, so the last one was a period ago.
    occurrence(
        &add_days(&local_day, -(back + if weekly { 7 } else { 1 })),
        time,
        s.offset_minutes,
    )
}

/// The next moment the schedule will fire; None when off.
pub fn next_run_at(s: &Schedule, now: i64) -> Option<i64> {
    let previous = last_due_at(s, now)?;
    Some(
        previous
            + if s.frequency == "weekly" {
                7 * DAY_MS
            } else {
                DAY_MS
            },
    )
}

/// A run is owed: the schedule has passed a firing time that nothing has run since.
pub fn is_due(s: &Schedule, last_run_at: Option<i64>, now: i64) -> bool {
    let Some(due) = last_due_at(s, now) else {
        return false;
    };
    last_run_at.is_none_or(|last| last < due)
}

/// Which finished scheduled backups fall outside the newest `keep_last`: (id, started) pairs, newest first in, the
/// ones to expire out. Manual and uploaded backups are never pruned.
pub fn prune(scheduled_done: &[(String, i64)], keep_last: usize) -> Vec<String> {
    let mut sorted: Vec<&(String, i64)> = scheduled_done.iter().collect();
    sorted.sort_by_key(|a| std::cmp::Reverse(a.1));
    sorted
        .into_iter()
        .skip(keep_last)
        .map(|(id, _)| id.clone())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::clock::parse;

    fn daily(time: &str) -> Schedule {
        Schedule {
            enabled: true,
            frequency: "daily".into(),
            time_of_day: time.into(),
            weekday: 0,
            offset_minutes: 330,
        }
    }

    fn at(s: &str) -> i64 {
        parse(s).unwrap()
    }

    #[test]
    fn times_and_offsets_parse() {
        assert_eq!(parse_time_of_day("03:00"), Some((3, 0)));
        assert_eq!(parse_time_of_day("3:05"), Some((3, 5)));
        assert_eq!(parse_time_of_day("25:00"), None);
        assert_eq!(parse_time_of_day("12:60"), None);
        assert_eq!(parse_time_of_day("noon"), None);
        assert_eq!(parse_offset("+05:30"), Some(330));
        assert_eq!(parse_offset("-04:00"), Some(-240));
        assert_eq!(parse_offset("Z"), Some(0));
        assert_eq!(parse_offset("+15:00"), None);
        assert_eq!(parse_offset("05:30"), None);
    }

    #[test]
    fn a_daily_schedule_fires_at_local_time() {
        let s = daily("03:00");
        let now = at("2026-06-15T12:00:00Z");
        // 03:00 at +05:30 is 21:30 UTC the day before.
        assert_eq!(last_due_at(&s, now), Some(at("2026-06-14T21:30:00Z")));
        assert_eq!(next_run_at(&s, now), Some(at("2026-06-15T21:30:00Z")));
        // 01:30 local: today's 03:00 has not come yet, so the last one was yesterday's.
        assert_eq!(
            last_due_at(&s, at("2026-06-14T20:00:00Z")),
            Some(at("2026-06-13T21:30:00Z"))
        );
    }

    #[test]
    fn the_last_run_covers_the_window_or_a_run_is_owed() {
        let s = daily("03:00");
        let now = at("2026-06-15T12:00:00Z");
        assert!(!is_due(&s, Some(at("2026-06-15T11:00:00Z")), now));
        assert!(is_due(&s, None, now));
        assert!(
            is_due(&s, Some(at("2026-06-14T10:00:00Z")), now),
            "a server down through the window runs late"
        );
        assert!(!is_due(&s, Some(now), now + 60_000));
        assert!(!is_due(
            &Schedule {
                enabled: false,
                ..s.clone()
            },
            None,
            now
        ));
        assert!(!is_due(
            &Schedule {
                time_of_day: "25:00".into(),
                ..s
            },
            None,
            now
        ));
    }

    #[test]
    fn a_weekly_schedule_fires_on_its_weekday() {
        let s = Schedule {
            frequency: "weekly".into(),
            time_of_day: "04:30".into(),
            weekday: 2,
            ..daily("")
        };
        let now = at("2026-06-15T12:00:00Z"); // a Monday
        assert_eq!(last_due_at(&s, now), Some(at("2026-06-08T23:00:00Z")));
        assert_eq!(next_run_at(&s, now), Some(at("2026-06-15T23:00:00Z")));
        // Today is the weekday but its time is still ahead: the last run was a week ago.
        let monday = Schedule {
            weekday: 1,
            time_of_day: "23:00".into(),
            ..s
        };
        assert_eq!(last_due_at(&monday, now), Some(at("2026-06-08T17:30:00Z")));
    }

    #[test]
    fn pruning_keeps_the_newest_scheduled_backups() {
        let rows = vec![
            ("old".to_owned(), 1),
            ("mid".to_owned(), 2),
            ("new".to_owned(), 3),
        ];
        assert_eq!(prune(&rows, 1), vec!["mid", "old"]);
        assert!(prune(&rows, 7).is_empty());
    }
}
