//! The organization's settings records: branding and app settings. Each is one record of its module; these rules check
//! what the settings pages send before it is written. (Upload limits and crops belong to the Uploads portal.)

use portal_engine::values::FieldErrors;
use serde_json::{Map, Value};

// ---- Shared ----

fn text<'a>(values: &'a Map<String, Value>, key: &str) -> &'a str {
    values.get(key).and_then(Value::as_str).unwrap_or("").trim()
}

/// `#abc` or `#aabbcc`.
pub fn is_hex_color(s: &str) -> bool {
    let Some(hex) = s.strip_prefix('#') else {
        return false;
    };
    (hex.len() == 3 || hex.len() == 6) && hex.chars().all(|c| c.is_ascii_hexdigit())
}

pub fn is_http_url(s: &str) -> bool {
    url::Url::parse(s).is_ok_and(|u| matches!(u.scheme(), "http" | "https") && u.host().is_some())
}

// ---- Branding ----

pub const APP_NAME_MAX: usize = 80;
pub const TAGLINE_MAX: usize = 120;

/// Branding values as the page sends them: colours are hex, legal links are web addresses.
pub fn check_branding(values: &Map<String, Value>) -> FieldErrors {
    let mut e = FieldErrors::new();
    let name = text(values, "appName");
    if name.is_empty() {
        e.insert("appName".into(), "App name is required".into());
    } else if name.chars().count() > APP_NAME_MAX {
        e.insert(
            "appName".into(),
            format!("App name must be {APP_NAME_MAX} characters or fewer"),
        );
    }
    if text(values, "tagline").chars().count() > TAGLINE_MAX {
        e.insert(
            "tagline".into(),
            format!("Tagline must be {TAGLINE_MAX} characters or fewer"),
        );
    }
    for key in ["primaryColor", "accentColor"] {
        let c = text(values, key);
        if !c.is_empty() && !is_hex_color(c) {
            e.insert(key.into(), "Use a hex colour like #5B3DF5".into());
        }
    }
    for key in ["website", "termsUrl", "privacyUrl"] {
        let u = text(values, key);
        if !u.is_empty() && !is_http_url(u) {
            e.insert(
                key.into(),
                "Use a web address that starts with https://".into(),
            );
        }
    }
    e
}

// ---- App settings ----

pub const MIN_AGE: i64 = 1;
pub const MAX_AGE: i64 = 120;
pub const DEFAULT_AGE: i64 = 18;
pub const FORMAT_MAX: usize = 40;
pub const DATE_PRESETS: [&str; 5] = [
    "dd MMM yyyy",
    "dd/MM/yyyy",
    "MM/dd/yyyy",
    "yyyy-MM-dd",
    "EEE, dd MMM yyyy",
];
pub const TIME_PRESETS: [&str; 4] = ["hh:mm a", "HH:mm", "h:mm a", "HH:mm:ss"];

/// A date or time pattern: letters of the pattern alphabet and separators, nothing that could be markup.
pub fn format_ok(pattern: &str) -> bool {
    !pattern.trim().is_empty()
        && pattern.chars().count() <= FORMAT_MAX
        && pattern
            .chars()
            .all(|c| c.is_ascii_alphabetic() || " /.,:-'".contains(c))
}

/// `UTC`, or an IANA name such as `Asia/Kolkata` or `America/Argentina/Buenos_Aires`.
pub fn time_zone_ok(tz: &str) -> bool {
    if tz == "UTC" {
        return true;
    }
    let parts: Vec<&str> = tz.split('/').collect();
    parts.len() >= 2
        && parts.iter().all(|p| {
            p.chars().next().is_some_and(|c| c.is_ascii_uppercase())
                && p.chars()
                    .all(|c| c.is_ascii_alphanumeric() || "_+-".contains(c))
        })
}

pub fn check_app(values: &Map<String, Value>) -> FieldErrors {
    let mut e = FieldErrors::new();
    for (key, label) in [("dateFormat", "date"), ("timeFormat", "time")] {
        let p = text(values, key);
        if !p.is_empty() && !format_ok(p) {
            e.insert(
                key.into(),
                format!(
                    "Use a {label} pattern of letters and separators, up to {FORMAT_MAX} characters"
                ),
            );
        }
    }
    let tz = text(values, "timeZone");
    if !tz.is_empty() && !time_zone_ok(tz) {
        e.insert(
            "timeZone".into(),
            "Use a time zone such as Asia/Kolkata or UTC".into(),
        );
    }
    if let Some(age) = values.get("minSignupAge").filter(|v| !v.is_null()) {
        let ok = age
            .as_f64()
            .is_some_and(|a| a.fract() == 0.0 && (1.0..=120.0).contains(&a));
        if !ok {
            e.insert(
                "minSignupAge".into(),
                format!("Enter a whole number between {MIN_AGE} and {MAX_AGE}"),
            );
        }
    }
    e
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn map(v: Value) -> Map<String, Value> {
        v.as_object().unwrap().clone()
    }

    #[test]
    fn branding_checks() {
        assert!(
            check_branding(&map(json!({
                "appName": "Acme", "primaryColor": "#5B3DF5", "accentColor": "#abc",
                "termsUrl": "https://acme.com/terms", "privacyUrl": "", "website": "http://acme.com"
            })))
            .is_empty()
        );
        let e = check_branding(&map(json!({
            "appName": " ", "primaryColor": "blue", "accentColor": "#12345", "termsUrl": "javascript:alert(1)",
            "privacyUrl": "ftp://acme.com/p", "tagline": "t".repeat(121)
        })));
        assert_eq!(e["appName"], "App name is required");
        assert_eq!(e["primaryColor"], "Use a hex colour like #5B3DF5");
        assert!(e.contains_key("accentColor"));
        assert!(e.contains_key("termsUrl"));
        assert!(e.contains_key("privacyUrl"));
        assert!(e.contains_key("tagline"));
        assert!(check_branding(&map(json!({ "appName": "a".repeat(81) }))).contains_key("appName"));
    }

    #[test]
    fn app_settings_checks() {
        assert!(
            check_app(&map(json!({
                "dateFormat": "dd MMM yyyy", "timeFormat": "HH:mm", "timeZone": "Asia/Kolkata", "minSignupAge": 18
            })))
            .is_empty()
        );
        for p in DATE_PRESETS.iter().chain(TIME_PRESETS.iter()) {
            assert!(format_ok(p), "{p}");
        }
        assert!(time_zone_ok("UTC"));
        assert!(time_zone_ok("America/Argentina/Buenos_Aires"));
        assert!(time_zone_ok("Etc/GMT+5"));
        assert!(!time_zone_ok("Kolkata"));
        assert!(!time_zone_ok("asia/kolkata"));
        let e = check_app(&map(json!({
            "dateFormat": "<b>", "timeFormat": "h".repeat(41), "timeZone": "nowhere", "minSignupAge": 0
        })));
        assert!(e.contains_key("dateFormat"));
        assert!(e.contains_key("timeFormat"));
        assert_eq!(e["timeZone"], "Use a time zone such as Asia/Kolkata or UTC");
        assert_eq!(e["minSignupAge"], "Enter a whole number between 1 and 120");
        assert!(check_app(&map(json!({ "minSignupAge": 121 }))).contains_key("minSignupAge"));
        assert!(check_app(&map(json!({ "minSignupAge": 17.5 }))).contains_key("minSignupAge"));
        assert!(check_app(&map(json!({ "minSignupAge": 120 }))).is_empty());
    }

    #[test]
    fn colours_and_links() {
        assert!(is_hex_color("#fff"));
        assert!(is_hex_color("#B4532A"));
        assert!(!is_hex_color("B4532A"));
        assert!(!is_hex_color("#B4532"));
        assert!(!is_hex_color("#GGGGGG"));
        assert!(is_http_url("https://acme.com/x"));
        assert!(!is_http_url("mailto:a@acme.com"));
        assert!(!is_http_url("acme.com"));
    }
}
