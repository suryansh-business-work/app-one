//! Small helpers shared by the rules and the routes: reading record values, time as milliseconds, rounding.

use mongodb::bson::DateTime;
use portal_engine::values::civil_from_days;
use serde_json::{Map, Value};

pub const DAY_MS: i64 = 86_400_000;
pub const HOUR_MS: i64 = 3_600_000;
pub const MINUTE_MS: i64 = 60_000;

/// A trimmed, non-empty text value.
pub fn text(values: &Map<String, Value>, key: &str) -> Option<String> {
    values
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

pub fn num(values: &Map<String, Value>, key: &str) -> Option<f64> {
    values.get(key).and_then(Value::as_f64)
}

pub fn int(values: &Map<String, Value>, key: &str) -> Option<i64> {
    #[allow(clippy::cast_possible_truncation)]
    num(values, key).map(|n| n.round() as i64)
}

pub fn flag(values: &Map<String, Value>, key: &str) -> Option<bool> {
    values.get(key).and_then(Value::as_bool)
}

/// Strings of a multiselect or tags field.
pub fn list(values: &Map<String, Value>, key: &str) -> Vec<String> {
    values
        .get(key)
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(Value::as_str)
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default()
}

pub fn now_ms() -> i64 {
    DateTime::now().timestamp_millis()
}

/// An ISO 8601 instant ("2026-12-12T10:00:00Z") as milliseconds.
pub fn parse_instant(s: &str) -> Option<i64> {
    DateTime::parse_rfc3339_str(s.trim())
        .ok()
        .map(|d| d.timestamp_millis())
}

/// Milliseconds as an ISO 8601 instant (UTC, whole seconds).
pub fn instant(ms: i64) -> String {
    let secs = ms.div_euclid(1000);
    let day = secs.div_euclid(86_400);
    let rest = secs.rem_euclid(86_400);
    format!(
        "{}T{:02}:{:02}:{:02}Z",
        civil_from_days(day),
        rest / 3600,
        rest % 3600 / 60,
        rest % 60
    )
}

/// The day key (`YYYY-MM-DD`) of an instant on a clock `offset_minutes` ahead of UTC.
pub fn day_key(ms: i64, offset_minutes: i64) -> String {
    civil_from_days((ms + offset_minutes * MINUTE_MS).div_euclid(DAY_MS))
}

/// The hour (0–23) of an instant on a clock `offset_minutes` ahead of UTC.
pub fn hour_of(ms: i64, offset_minutes: i64) -> u32 {
    u32::try_from((ms + offset_minutes * MINUTE_MS).rem_euclid(DAY_MS) / HOUR_MS).unwrap_or(0)
}

/// The instant a day key starts on a clock `offset_minutes` ahead of UTC.
pub fn day_start(key: &str, offset_minutes: i64) -> Option<i64> {
    portal_engine::calendar::day_number(key).map(|d| d * DAY_MS - offset_minutes * MINUTE_MS)
}

/// part ÷ whole as a percentage with one decimal; 0 when whole is 0.
#[allow(clippy::cast_precision_loss)]
pub fn percent(part: i64, whole: i64) -> f64 {
    if whole > 0 {
        (part as f64 / whole as f64 * 1000.0).round() / 10.0
    } else {
        0.0
    }
}

pub fn round1(n: f64) -> f64 {
    (n * 10.0).round() / 10.0
}

pub fn round2(n: f64) -> f64 {
    (n * 100.0).round() / 100.0
}

/// The middle value (mean of the two middle ones for an even count); 0 for none.
pub fn median(values: &[f64]) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    let mut v = values.to_vec();
    v.sort_by(f64::total_cmp);
    let mid = v.len() / 2;
    if v.len().is_multiple_of(2) {
        f64::midpoint(v[mid - 1], v[mid])
    } else {
        v[mid]
    }
}

/// Lower-case, trimmed email for comparisons.
pub fn email_key(s: &str) -> String {
    s.trim().to_lowercase()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn percent_rounds_to_one_decimal() {
        assert!((percent(1, 3) - 33.3).abs() < 1e-9);
        assert!((percent(5, 0)).abs() < 1e-9);
        assert!((percent(2, 3) - 66.7).abs() < 1e-9);
    }

    #[test]
    fn median_of_even_and_odd() {
        assert!((median(&[4.0, 1.0, 3.0, 2.0]) - 2.5).abs() < 1e-9);
        assert!((median(&[10.0, 2.0, 816.0]) - 10.0).abs() < 1e-9);
        assert!(median(&[]).abs() < 1e-9);
    }

    #[test]
    fn instants_and_days() {
        let ms = parse_instant("2026-11-02T17:30:00Z").unwrap();
        assert_eq!(instant(ms), "2026-11-02T17:30:00Z");
        assert_eq!(hour_of(ms, 330), 23);
        assert_eq!(day_key(ms, 330), "2026-11-02");
        assert_eq!(day_key(ms + 2 * HOUR_MS, 330), "2026-11-03");
        assert_eq!(
            day_start("2026-10-01", 330),
            parse_instant("2026-09-30T18:30:00Z")
        );
    }
}
