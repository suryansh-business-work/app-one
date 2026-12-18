//! How amounts, rates and dates read on every screen (the same text on the web and in the app).

use chrono::{DateTime, NaiveDate, Utc};
use serde_json::{Map, Value};

/// A fraction as a percentage with one decimal when it matters: 0.25 → "25%", 0.0345 → "3.5%".
pub fn pct(fraction: f64) -> String {
    let p = fraction * 100.0;
    if (p - p.round()).abs() < 0.05 {
        format!("{}%", p.round())
    } else {
        format!("{p:.1}%")
    }
}

/// A multiple: 3.24 → "3.2×".
pub fn times(x: f64) -> String {
    format!("{x:.1}×")
}

/// `YYYY-MM-DD` as "13 Dec 2026"; anything else as it is.
pub fn day(s: &str) -> String {
    NaiveDate::parse_from_str(s, "%Y-%m-%d")
        .map_or_else(|_| s.to_owned(), |d| d.format("%-d %b %Y").to_string())
}

/// An RFC 3339 instant as "13 Dec 2026, 14:05 UTC".
pub fn instant(s: &str) -> String {
    DateTime::parse_from_rfc3339(s).map_or_else(
        |_| s.to_owned(),
        |d| {
            d.with_timezone(&Utc)
                .format("%-d %b %Y, %H:%M UTC")
                .to_string()
        },
    )
}

pub fn today() -> NaiveDate {
    Utc::now().date_naive()
}

pub fn parse_day(s: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(s.get(..10)?, "%Y-%m-%d").ok()
}

/// The day of an RFC 3339 instant (or of a `YYYY-MM-DD` value).
pub fn day_of(s: &str) -> Option<NaiveDate> {
    parse_day(s)
}

pub fn text(v: &Map<String, Value>, key: &str) -> Option<String> {
    v.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

pub fn number(v: &Map<String, Value>, key: &str) -> Option<f64> {
    v.get(key).and_then(Value::as_f64)
}

/// The label of a select option, or the value itself.
pub fn label<'a>(options: &'a [(&'a str, &'a str)], value: &'a str) -> &'a str {
    options
        .iter()
        .find(|(v, _)| *v == value)
        .map_or(value, |(_, l)| l)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn rates_multiples_and_dates() {
        assert_eq!(pct(0.25), "25%");
        assert_eq!(pct(0.0345), "3.5%");
        assert_eq!(pct(0.0), "0%");
        assert_eq!(times(3.24), "3.2×");
        assert_eq!(day("2026-12-03"), "3 Dec 2026");
        assert_eq!(day("soon"), "soon");
        assert_eq!(instant("2026-12-13T14:05:09Z"), "13 Dec 2026, 14:05 UTC");
        assert_eq!(
            instant("2026-12-13T19:35:00+05:30"),
            "13 Dec 2026, 14:05 UTC"
        );
        assert_eq!(instant("x"), "x");
        assert_eq!(
            day_of("2026-12-13T14:05:09Z"),
            NaiveDate::from_ymd_opt(2026, 12, 13)
        );
        assert_eq!(parse_day("13/12/2026"), None);
        assert_eq!(parse_day("2026"), None);
        assert!(today() > NaiveDate::from_ymd_opt(2020, 1, 1).unwrap());
    }

    #[test]
    fn values_and_labels() {
        let v = json!({ "a": " x ", "b": "  ", "n": 2.5, "s": "3" });
        let v = v.as_object().unwrap();
        assert_eq!(text(v, "a").as_deref(), Some("x"));
        assert_eq!(text(v, "b"), None);
        assert_eq!(text(v, "n"), None);
        assert_eq!(number(v, "n"), Some(2.5));
        assert_eq!(number(v, "s"), None);
        let opts = [("open", "Open")];
        assert_eq!(label(&opts, "open"), "Open");
        assert_eq!(label(&opts, "other"), "other");
    }
}
