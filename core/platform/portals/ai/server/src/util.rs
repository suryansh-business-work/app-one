//! Small helpers every part of the AI portal shares: reading record values, money rounding and the clock.

use mongodb::bson::DateTime;
use portal_engine::values::civil_from_days;
use serde_json::{Map, Value};

const DAY_MS: i64 = 24 * 60 * 60 * 1000;

/// Money is compared and shown to a millionth of a dollar, the same as it is stored.
pub fn round6(n: f64) -> f64 {
    (n * 1e6).round() / 1e6
}

/// One decimal place, for percentages.
pub fn round1(n: f64) -> f64 {
    (n * 10.0).round() / 10.0
}

/// A text value, trimmed; None when absent, blank or not text.
pub fn text(values: &Map<String, Value>, key: &str) -> Option<String> {
    values
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

/// A text value or "".
pub fn text_or(values: &Map<String, Value>, key: &str) -> String {
    text(values, key).unwrap_or_default()
}

/// A number value; None when absent or not a number.
pub fn num(values: &Map<String, Value>, key: &str) -> Option<f64> {
    values
        .get(key)
        .and_then(Value::as_f64)
        .filter(|n| n.is_finite())
}

/// A number value or 0.
pub fn num_or0(values: &Map<String, Value>, key: &str) -> f64 {
    num(values, key).unwrap_or(0.0)
}

/// A yes/no value, `default` when absent.
pub fn flag(values: &Map<String, Value>, key: &str, default: bool) -> bool {
    values.get(key).and_then(Value::as_bool).unwrap_or(default)
}

/// A list of texts (tags), trimmed, blanks dropped.
pub fn list(values: &Map<String, Value>, key: &str) -> Vec<String> {
    values
        .get(key)
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default()
}

/// Two emails are the same person whatever the letter case.
pub fn same_email(a: &str, b: &str) -> bool {
    a.trim().eq_ignore_ascii_case(b.trim())
}

/// Milliseconds since 1970 of an ISO 8601 instant.
pub fn instant_ms(iso: &str) -> Option<i64> {
    DateTime::parse_rfc3339_str(iso)
        .ok()
        .map(DateTime::timestamp_millis)
}

/// The ISO 8601 form of a moment.
pub fn iso(ms: i64) -> String {
    DateTime::from_millis(ms)
        .try_to_rfc3339_string()
        .unwrap_or_default()
}

/// Now, in milliseconds since 1970.
pub fn now_ms() -> i64 {
    DateTime::now().timestamp_millis()
}

/// The calendar day (`YYYY-MM-DD`) a moment falls on, `offset_min` minutes east of UTC.
pub fn day_of(ms: i64, offset_min: i64) -> String {
    civil_from_days((ms + offset_min * 60_000).div_euclid(DAY_MS))
}

/// The moment local midnight starts `day`, `offset_min` minutes east of UTC.
pub fn midnight(day: &str, offset_min: i64) -> i64 {
    portal_engine::calendar::day_number(day).map_or(0, |n| n * DAY_MS - offset_min * 60_000)
}

/// Clamp a range of days to 1..=max, `default` when missing or not a number.
pub fn range_days(input: Option<f64>, default: i64, max: i64) -> i64 {
    match input {
        #[allow(clippy::cast_possible_truncation)]
        Some(n) if n.is_finite() && n.floor() >= 1.0 => (n.floor() as i64).min(max),
        _ => default,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounds_money_the_way_it_is_stored() {
        assert!((round6(0.1 + 0.2) - 0.3).abs() < f64::EPSILON);
        assert!((round1(12.345) - 12.3).abs() < f64::EPSILON);
    }

    #[test]
    fn reads_days_in_a_time_zone() {
        // 20:00 UTC on 30 November is already 01:30 on 1 December in India.
        let ms = instant_ms("2026-11-30T20:00:00Z").unwrap();
        assert_eq!(day_of(ms, 330), "2026-12-01");
        assert_eq!(day_of(ms, 0), "2026-11-30");
        assert_eq!(iso(midnight("2026-12-01", 330)), "2026-11-30T18:30:00Z");
    }

    #[test]
    fn clamps_the_range() {
        let got: Vec<i64> = [None, Some(0.0), Some(7.0), Some(400.0), Some(f64::NAN)]
            .into_iter()
            .map(|n| range_days(n, 30, 90))
            .collect();
        assert_eq!(got, vec![30, 30, 7, 90, 30]);
    }
}
