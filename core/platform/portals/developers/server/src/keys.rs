//! API keys: how a key is made, stored and checked. A key is `dk_live_` and 48 hex characters (24 random bytes). Only
//! its SHA-256 hash is stored, so a lost key cannot be shown again: it is rotated instead. The first 10 characters
//! stay on the record, to recognise the key in lists.

use axum::http::HeaderMap;
use rand::RngExt;
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};

pub const KEY_START: &str = "dk_live_";
pub const PREFIX_LENGTH: usize = 10;
pub const MAX_NAME_LENGTH: usize = 80;
/// Every scope a key may carry (the `scopes` options of the api-keys module).
pub const SCOPES: &[&str] = &[
    "read", "write", "delete", "files", "events", "webhooks", "admin",
];
/// A key made without scopes may read, nothing more.
pub const DEFAULT_SCOPES: &[&str] = &["read"];
/// The request header that carries the key (`Authorization: Bearer <key>` works too).
pub const HEADER: &str = "x-api-key";

/// A new raw key. Shown to the person once, never stored.
pub fn generate() -> String {
    let mut bytes = [0_u8; 24];
    rand::rng().fill(&mut bytes[..]);
    format!("{KEY_START}{}", hex::encode(bytes))
}

/// The stored form of a key: SHA-256 hex of the trimmed key.
pub fn hash(raw: &str) -> String {
    hex::encode(Sha256::digest(raw.trim().as_bytes()))
}

/// What a list shows of the key: its first characters.
pub fn prefix(raw: &str) -> String {
    raw.chars().take(PREFIX_LENGTH).collect()
}

/// The key's name, trimmed: required, at most 80 characters.
pub fn check_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Key name is required".into());
    }
    if trimmed.chars().count() > MAX_NAME_LENGTH {
        return Err(format!(
            "Key name must be {MAX_NAME_LENGTH} characters or less"
        ));
    }
    Ok(trimmed.to_owned())
}

/// The scopes picked, trimmed and without repeats, in the order given; none picked gives the defaults.
pub fn check_scopes(picked: Option<&[String]>) -> Result<Vec<String>, String> {
    let picked: Vec<String> = match picked {
        Some(list) if !list.is_empty() => {
            let mut out: Vec<String> = Vec::new();
            for s in list {
                let s = s.trim().to_owned();
                if !out.contains(&s) {
                    out.push(s);
                }
            }
            out
        }
        _ => DEFAULT_SCOPES.iter().map(|s| (*s).to_owned()).collect(),
    };
    let unknown: Vec<&str> = picked
        .iter()
        .filter(|s| !SCOPES.contains(&s.as_str()))
        .map(String::as_str)
        .collect();
    if unknown.is_empty() {
        Ok(picked)
    } else {
        Err(format!("Unknown scope: {}", unknown.join(", ")))
    }
}

/// An expiry date (`YYYY-MM-DD`), if one is given: a real date, today or later.
pub fn check_expiry(expires_on: Option<&str>, today: &str) -> Result<Option<String>, String> {
    match expires_on.map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(None),
        Some(d) if !portal_engine::values::is_date(d) => Err("Use a date like 2026-12-31.".into()),
        Some(d) if d < today => Err("Pick today or a later day.".into()),
        Some(d) => Ok(Some(d.to_owned())),
    }
}

fn text<'a>(values: &'a Map<String, Value>, key: &str) -> Option<&'a str> {
    values
        .get(key)
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
}

/// Why a stored key may not be used now, if it may not: revoked, or past its expiry day.
pub fn refusal(values: &Map<String, Value>, today: &str) -> Option<&'static str> {
    if text(values, "status") != Some("active") {
        return Some("This API key was revoked.");
    }
    if text(values, "expiresOn").is_some_and(|d| d < today) {
        return Some("This API key has expired.");
    }
    None
}

/// The key a request carries: `x-api-key`, or `Authorization: Bearer <key>`.
pub fn from_headers(headers: &HeaderMap) -> Option<String> {
    let header = |name: &str| headers.get(name).and_then(|v| v.to_str().ok());
    header(HEADER)
        .map(str::to_owned)
        .or_else(|| {
            header("authorization")
                .and_then(|a| a.strip_prefix("Bearer "))
                .map(str::to_owned)
        })
        .map(|k| k.trim().to_owned())
        .filter(|k| !k.is_empty())
}

/// Over the client's per-minute limit with `count` requests already made in the last minute? 0 or less: no limit.
pub fn over_limit(count: u64, per_minute: i64) -> bool {
    per_minute > 0 && count >= per_minute.unsigned_abs()
}

/// Whether the API client behind a key lets it call: only an active client does.
pub fn client_refusal(status: Option<&str>) -> Option<&'static str> {
    match status {
        Some("suspended") => Some("The API client of this key is suspended."),
        Some("revoked") => Some("The API client of this key was revoked."),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;
    use serde_json::json;

    fn values(v: Value) -> Map<String, Value> {
        v.as_object().unwrap().clone()
    }

    #[test]
    fn a_key_is_the_marker_and_48_hex_characters() {
        let raw = generate();
        assert!(raw.starts_with("dk_live_"));
        let rest = &raw[8..];
        assert_eq!(rest.len(), 48);
        assert!(rest.chars().all(|c| c.is_ascii_hexdigit()));
        assert_ne!(generate(), raw, "every key is new");
    }

    #[test]
    fn only_a_64_character_hash_is_kept_and_the_prefix_is_ten_characters() {
        let raw = "dk_live_0123456789abcdef0123456789abcdef0123456789abcdef";
        let h = hash(raw);
        assert_eq!(h.len(), 64);
        assert_ne!(h, raw);
        assert_eq!(h, hash(&format!("  {raw}  ")), "the key is trimmed first");
        assert_eq!(prefix(raw), "dk_live_01");
        assert_eq!(prefix(raw).len(), 10);
    }

    #[test]
    fn names_are_trimmed_required_and_at_most_80_characters() {
        assert_eq!(check_name(" CI key ").unwrap(), "CI key");
        assert_eq!(check_name("   ").unwrap_err(), "Key name is required");
        assert_eq!(
            check_name(&"x".repeat(81)).unwrap_err(),
            "Key name must be 80 characters or less"
        );
        assert!(check_name(&"x".repeat(80)).is_ok());
    }

    #[test]
    fn no_scopes_gives_read_and_unknown_scopes_are_refused() {
        assert_eq!(check_scopes(None).unwrap(), vec!["read"]);
        assert_eq!(check_scopes(Some(&[])).unwrap(), vec!["read"]);
        let picked = vec![" write ".to_owned(), "read".into(), "write".into()];
        assert_eq!(check_scopes(Some(&picked)).unwrap(), vec!["write", "read"]);
        let bad = vec!["read".to_owned(), "venues".into(), "root".into()];
        assert_eq!(
            check_scopes(Some(&bad)).unwrap_err(),
            "Unknown scope: venues, root"
        );
    }

    #[test]
    fn expiry_must_be_a_day_from_today_on() {
        assert_eq!(check_expiry(None, "2026-12-12").unwrap(), None);
        assert_eq!(check_expiry(Some(" "), "2026-12-12").unwrap(), None);
        assert_eq!(
            check_expiry(Some("2026-12-12"), "2026-12-12").unwrap(),
            Some("2026-12-12".into())
        );
        assert!(check_expiry(Some("2026-12-11"), "2026-12-12").is_err());
        assert!(check_expiry(Some("12/12/2026"), "2026-12-12").is_err());
    }

    #[test]
    fn revoked_and_expired_keys_are_refused() {
        let today = "2026-12-12";
        assert_eq!(refusal(&values(json!({ "status": "active" })), today), None);
        assert_eq!(
            refusal(
                &values(json!({ "status": "active", "expiresOn": "2026-12-12" })),
                today
            ),
            None,
            "a key works on its last day"
        );
        assert_eq!(
            refusal(
                &values(json!({ "status": "active", "expiresOn": "2026-12-11" })),
                today
            ),
            Some("This API key has expired.")
        );
        assert_eq!(
            refusal(&values(json!({ "status": "revoked" })), today),
            Some("This API key was revoked.")
        );
    }

    #[test]
    fn the_key_comes_from_the_header_or_a_bearer_token() {
        let mut h = HeaderMap::new();
        assert_eq!(from_headers(&h), None);
        h.insert(
            "authorization",
            HeaderValue::from_static("Bearer dk_live_b"),
        );
        assert_eq!(from_headers(&h).as_deref(), Some("dk_live_b"));
        h.insert("x-api-key", HeaderValue::from_static("  dk_live_a "));
        assert_eq!(from_headers(&h).as_deref(), Some("dk_live_a"));
        h.insert("x-api-key", HeaderValue::from_static("   "));
        assert_eq!(from_headers(&h), None);
    }

    #[test]
    fn the_per_minute_limit_counts_requests_already_made() {
        assert!(!over_limit(59, 60));
        assert!(over_limit(60, 60));
        assert!(!over_limit(1000, 0), "no limit");
        assert!(!over_limit(5, -1));
        assert_eq!(
            client_refusal(Some("suspended")),
            Some("The API client of this key is suspended.")
        );
        assert_eq!(client_refusal(Some("active")), None);
        assert_eq!(client_refusal(None), None);
    }
}
