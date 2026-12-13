//! How amounts, rates and dates read on every screen (the same text on the web and in the app).

use chrono::{DateTime, NaiveDate, Utc};
use serde_json::{Map, Value};

/// Rupees with Indian digit grouping and no paise when whole: ₹12,34,567 or ₹1,234.50.
pub fn inr(amount: f64) -> String {
    let negative = amount < 0.0;
    let paise = (amount.abs() * 100.0).round();
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let paise = paise as u64;
    let rupees = paise / 100;
    let rest = paise % 100;
    let digits = rupees.to_string();
    let grouped = if digits.len() <= 3 {
        digits
    } else {
        let (head, last3) = digits.split_at(digits.len() - 3);
        let mut parts: Vec<String> = Vec::new();
        let mut h = head.to_owned();
        while h.len() > 2 {
            parts.insert(0, h[h.len() - 2..].to_owned());
            h.truncate(h.len() - 2);
        }
        if !h.is_empty() {
            parts.insert(0, h);
        }
        format!("{},{last3}", parts.join(","))
    };
    let sign = if negative && paise > 0 { "-" } else { "" };
    if rest == 0 {
        format!("{sign}₹{grouped}")
    } else {
        format!("{sign}₹{grouped}.{rest:02}")
    }
}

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
    fn rupees_use_indian_grouping() {
        assert_eq!(inr(0.0), "₹0");
        assert_eq!(inr(999.0), "₹999");
        assert_eq!(inr(1000.0), "₹1,000");
        assert_eq!(inr(123_456.0), "₹1,23,456");
        assert_eq!(inr(1_234_567.5), "₹12,34,567.50");
        assert_eq!(inr(10_000_000.0), "₹1,00,00,000");
        assert_eq!(inr(-1500.25), "-₹1,500.25");
        assert_eq!(inr(-0.001), "₹0");
        assert_eq!(inr(0.005), "₹0.01");
    }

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
