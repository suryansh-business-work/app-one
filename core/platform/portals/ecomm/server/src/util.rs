//! Small helpers shared by the shop's rules: record values, errors, text and time.

use axum::http::StatusCode;
use mongodb::bson::DateTime;
use portal_engine::error::{ApiError, ApiResult};
use serde_json::{Map, Value};

pub type Values = Map<String, Value>;

/// A text value ("" when absent).
pub fn s<'a>(v: &'a Values, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}
/// A text value, None when absent or blank.
pub fn opt<'a>(v: &'a Values, k: &str) -> Option<&'a str> {
    v.get(k).and_then(Value::as_str).filter(|x| !x.is_empty())
}
/// A whole number, 0 when absent. Records keep numbers as JSON numbers, so `3` and `3.0` are the same.
#[allow(clippy::cast_possible_truncation)]
pub fn int(v: &Values, k: &str) -> i64 {
    v.get(k)
        .and_then(|x| x.as_i64().or_else(|| x.as_f64().map(|f| f.round() as i64)))
        .unwrap_or(0)
}
pub fn yes(v: &Values, k: &str) -> bool {
    v.get(k).and_then(Value::as_bool).unwrap_or(false)
}

pub fn conflict(message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::CONFLICT, message)
}
/// 422 with one field's problem.
pub fn bad_field(field: &str, message: impl Into<String>) -> ApiError {
    ApiError::invalid([(field.to_owned(), message.into())].into())
}
pub fn managers_only(what: &str) -> ApiError {
    ApiError::forbidden(format!(
        "Only the organization's owners and admins can {what}."
    ))
}

pub fn new_id() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}
/// Letters and digits nobody mixes up when they read them aloud.
const CLEAR: &[u8; 32] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/// Random bytes: the parts of new ids that hold nothing else.
fn random() -> impl Iterator<Item = u8> {
    std::iter::repeat_with(|| {
        let b = uuid::Uuid::new_v4().into_bytes();
        [b[0], b[1], b[2], b[3], b[4], b[5], b[10], b[11]]
    })
    .flatten()
}
/// A key nobody can guess, for a browser to keep.
pub fn secret() -> String {
    format!("{}{}", new_id(), new_id())
}
/// `n` random letters and digits to type in.
pub fn random_code(n: usize) -> String {
    random()
        .take(n)
        .map(|b| char::from(CLEAR[usize::from(b % 32)]))
        .collect()
}
/// Six random digits.
pub fn six_digits() -> String {
    let n = random().take(7).fold(0_u64, |n, b| (n << 8) | u64::from(b));
    format!("{:06}", n % 1_000_000)
}

pub fn iso(at: DateTime) -> String {
    at.try_to_rfc3339_string().unwrap_or_default()
}
pub fn now_iso() -> String {
    iso(DateTime::now())
}
pub fn now_ms() -> i64 {
    DateTime::now().timestamp_millis()
}
/// The day `days` from today.
pub fn day_in(days: i64) -> String {
    iso(from_now(days * 86_400_000))[..10].to_owned()
}
/// The moment `ms` milliseconds from now; a minus is in the past.
pub fn from_now(ms: i64) -> DateTime {
    DateTime::from_millis(DateTime::now().timestamp_millis().saturating_add(ms))
}
/// Milliseconds of an ISO time.
pub fn millis(at: &str) -> Option<i64> {
    DateTime::parse_rfc3339_str(at)
        .ok()
        .map(DateTime::timestamp_millis)
}

/// Trimmed text of at most `max` characters.
pub fn clean(text: &str, max: usize, field: &str) -> ApiResult<String> {
    let t = text.trim();
    if t.chars().count() > max {
        return Err(bad_field(field, format!("Use at most {max} characters.")));
    }
    Ok(t.to_owned())
}

/// A web address part from a name: `Café Mug (Large)` → `cafe-mug-large`.
pub fn slugify(text: &str) -> String {
    let mut out = String::new();
    for c in text.trim().chars().flat_map(char::to_lowercase) {
        let plain = match c {
            'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' => 'a',
            'ç' => 'c',
            'è' | 'é' | 'ê' | 'ë' => 'e',
            'ì' | 'í' | 'î' | 'ï' => 'i',
            'ñ' => 'n',
            'ò' | 'ó' | 'ô' | 'õ' | 'ö' => 'o',
            'ù' | 'ú' | 'û' | 'ü' => 'u',
            c => c,
        };
        if plain.is_alphanumeric() {
            out.push(plain);
        } else if !matches!(plain, '\'' | '’') && !out.is_empty() && !out.ends_with('-') {
            out.push('-');
        }
        if out.chars().count() >= 80 {
            break;
        }
    }
    out.trim_end_matches('-').to_owned()
}

pub fn plural(n: i64, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_values() {
        let v = json!({ "a": "x", "b": "", "n": 3.0, "i": 4, "y": true });
        let v = v.as_object().unwrap();
        assert_eq!((s(v, "a"), s(v, "q")), ("x", ""));
        assert_eq!((opt(v, "a"), opt(v, "b")), (Some("x"), None));
        assert_eq!((int(v, "n"), int(v, "i"), int(v, "q")), (3, 4, 0));
        assert!(yes(v, "y") && !yes(v, "n"));
        assert_eq!(plural(1, "unit", "units"), "1 unit");
        assert_eq!(plural(2, "unit", "units"), "2 units");
    }

    #[test]
    fn makes_web_addresses() {
        assert_eq!(slugify("  Café Mug (Large) "), "cafe-mug-large");
        assert_eq!(slugify("Men's Tee / Blue"), "mens-tee-blue");
        assert_eq!(slugify("çñüîõ"), "cnuio");
        assert_eq!(slugify("--"), "");
        assert_eq!(slugify(&"ab ".repeat(60)).chars().count(), 80);
    }

    #[test]
    fn makes_codes() {
        assert_eq!(secret().len(), 64);
        let c = random_code(16);
        assert!(
            c.len() == 16 && c.bytes().all(|b| CLEAR.contains(&b)),
            "{c}"
        );
        assert_ne!(c, random_code(16));
        let d = six_digits();
        assert!(d.len() == 6 && d.bytes().all(|b| b.is_ascii_digit()), "{d}");
        assert!(day_in(1) > day_in(0));
    }

    #[test]
    fn cleans_text_and_times() {
        assert_eq!(clean(" a ", 3, "x").unwrap(), "a");
        assert_eq!(clean("abcd", 3, "x").unwrap_err().status, 422);
        assert_eq!(millis("1970-01-01T00:00:01Z"), Some(1000));
        assert_eq!(millis("soon"), None);
    }
}
