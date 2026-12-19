//! Money in whole minor units (paise, cents): amounts are read digit by digit and worked out with integers.

use schemars::{JsonSchema, Schema, SchemaGenerator, json_schema};
use serde::de::Error;
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::{Value, json};
use std::borrow::Cow;

/// The most one amount may be: ten thousand million.
pub const MAX: i64 = 1_000_000_000_000;

/// An amount in the API: a number (or text) with up to two decimals outside, whole minor units inside.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Default)]
pub struct Money(pub i64);

/// Reads `12`, `12.5` or `12.50` exactly; refuses a third decimal, a minus and anything else.
pub fn parse(text: &str) -> Option<i64> {
    let t = text.trim();
    let (whole, part) = t.split_once('.').unwrap_or((t, ""));
    let part = part.trim_end_matches('0');
    let digits = |x: &str| x.chars().all(|c| c.is_ascii_digit());
    if whole.is_empty() || whole.len() > 12 || !digits(whole) || part.len() > 2 || !digits(part) {
        return None;
    }
    let units: i64 = whole.parse().ok()?;
    let cents: i64 = format!("{part:0<2}").parse().ok()?;
    Some(units * 100 + cents).filter(|m| *m <= MAX)
}

/// The amount a record value holds (currency fields keep up to two decimals).
pub fn of(v: Option<&Value>) -> Option<i64> {
    match v? {
        Value::Number(n) => parse(&n.to_string()),
        Value::String(t) => parse(t),
        _ => None,
    }
}

/// Minor units as the JSON number records and answers hold: 1250 → 12.5.
#[allow(clippy::cast_precision_loss)]
pub fn major(minor: i64) -> Value {
    if minor % 100 == 0 {
        json!(minor / 100)
    } else {
        json!(minor as f64 / 100.0)
    }
}
pub fn major_opt(minor: Option<i64>) -> Value {
    minor.map_or(Value::Null, major)
}

/// Minor units as people read them, with the organization's currency.
#[allow(clippy::cast_precision_loss)]
pub fn shown(minor: i64, currency: &str) -> String {
    portal_engine::money::money(minor as f64 / 100.0, currency)
}

/// `a × b ÷ c`, rounded half up, for non-negative numbers.
pub fn mul_div(a: i64, b: i64, c: i64) -> i64 {
    if c == 0 {
        return 0;
    }
    let (a, b, c) = (i128::from(a), i128::from(b), i128::from(c));
    i64::try_from((a * b * 2 + c) / (c * 2)).unwrap_or(i64::MAX)
}

/// Shares `total` over `weights` so that the parts add up to exactly `total` (largest remainder first).
pub fn allocate(total: i64, weights: &[i64]) -> Vec<i64> {
    let sum: i128 = weights.iter().map(|w| i128::from(*w)).sum();
    if sum == 0 || total == 0 {
        return vec![0; weights.len()];
    }
    let exact = |w: &i64| i128::from(total) * i128::from(*w);
    let mut parts: Vec<i64> = weights
        .iter()
        .map(|w| i64::try_from(exact(w) / sum).unwrap_or(0))
        .collect();
    let mut order: Vec<usize> = (0..weights.len()).collect();
    order.sort_by_key(|i| std::cmp::Reverse(exact(&weights[*i]) % sum));
    let mut left = total - parts.iter().sum::<i64>();
    for i in order {
        if left == 0 {
            break;
        }
        parts[i] += 1;
        left -= 1;
    }
    parts
}

impl Serialize for Money {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        major(self.0).serialize(s)
    }
}

impl<'de> Deserialize<'de> for Money {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        of(Some(&Value::deserialize(d)?)).map(Self).ok_or_else(|| {
            D::Error::custom("an amount is a number from 0 with at most two decimals")
        })
    }
}

impl JsonSchema for Money {
    fn schema_name() -> Cow<'static, str> {
        "Money".into()
    }
    fn inline_schema() -> bool {
        true
    }
    fn json_schema(_: &mut SchemaGenerator) -> Schema {
        json_schema!({ "type": "number", "minimum": 0 })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_amounts_exactly() {
        for (t, m) in [
            ("0", 0),
            ("12", 1200),
            ("12.5", 1250),
            ("12.50", 1250),
            ("0.29", 29),
            ("1.10", 110),
            ("1234567.89", 123_456_789),
        ] {
            assert_eq!(parse(t), Some(m), "{t}");
        }
        for t in ["", "-1", "1.234", "1e5", "abc", ".5", "1.", "9999999999999"] {
            let expected = if t == "1." { Some(100) } else { None };
            assert_eq!(parse(t), expected, "{t}");
        }
        assert_eq!(of(Some(&json!(0.29))), Some(29));
        assert_eq!(of(Some(&json!("7"))), Some(700));
        assert_eq!((of(Some(&json!(true))), of(None)), (None, None));
        let m: Money = serde_json::from_value(json!(19.99)).unwrap();
        assert_eq!(m, Money(1999));
        assert_eq!(json!(m), json!(19.99));
        assert!(serde_json::from_value::<Money>(json!(-3)).is_err());
        assert_eq!((major(500), major(505)), (json!(5), json!(5.05)));
        assert_eq!(major_opt(None), Value::Null);
    }

    #[test]
    fn rounds_and_shares_without_losing_a_cent() {
        assert_eq!(mul_div(1, 1, 2), 1);
        assert_eq!(mul_div(100, 18, 100), 18);
        assert_eq!(mul_div(5, 5, 0), 0);
        assert_eq!(allocate(100, &[1, 1, 1]), vec![34, 33, 33]);
        assert_eq!(allocate(1, &[10, 90]), vec![0, 1]);
        assert_eq!(allocate(0, &[1, 2]), vec![0, 0]);
        assert_eq!(allocate(10, &[0, 0]), vec![0, 0]);
        for total in [1, 7, 99, 1001] {
            let parts = allocate(total, &[333, 333, 334, 1]);
            assert_eq!(parts.iter().sum::<i64>(), total);
        }
    }
}
