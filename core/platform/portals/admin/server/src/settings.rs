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

/// The brand's colours: field, what it is called, and what it is read against (white text on it in the light theme,
/// the dark page behind it in the dark one).
const COLORS: [(&str, &str, &str); 4] = [
    ("primaryColor", "the main colour", "#ffffff"),
    ("accentColor", "the accent colour", "#ffffff"),
    ("primaryColorDark", "the main colour", "#121212"),
    ("accentColorDark", "the accent colour", "#121212"),
];
/// The least contrast that normal text needs (WCAG AA).
const READABLE: f64 = 4.5;

/// The relative luminance of a hex colour (WCAG 2).
fn luminance(hex: &str) -> f64 {
    let digits: Vec<u32> = hex.chars().filter_map(|c| c.to_digit(16)).collect();
    let parts: Vec<f64> = match digits.len() {
        3 => digits.iter().map(|d| f64::from(d * 17)).collect(),
        _ => digits
            .chunks(2)
            .map(|c| f64::from(c.iter().fold(0, |n, d| n * 16 + d)))
            .collect(),
    };
    let linear = |c: f64| {
        let c = c / 255.0;
        if c <= 0.04045 {
            c / 12.92
        } else {
            ((c + 0.055) / 1.055).powf(2.4)
        }
    };
    [0.2126, 0.7152, 0.0722]
        .iter()
        .zip(parts)
        .map(|(weight, c)| weight * linear(c))
        .sum()
}

/// How far two hex colours are apart, from 1 (the same) to 21 (black and white).
pub fn contrast(a: &str, b: &str) -> f64 {
    let (a, b) = (luminance(a), luminance(b));
    (a.max(b) + 0.05) / (a.min(b) + 0.05)
}

/// The colours of a saved brand that text is hard to read on (or in), in words.
pub fn hard_to_read(values: &Map<String, Value>) -> Vec<String> {
    COLORS
        .iter()
        .filter(|(key, ..)| is_hex_color(text(values, key)))
        .filter_map(|(key, name, against)| {
            let ratio = contrast(text(values, key), against);
            let how = if *against == "#ffffff" {
                format!("White text on {name}")
            } else {
                format!("In dark mode {name}")
            };
            (ratio < READABLE).then(|| {
                format!("{how} is hard to read: {ratio:.1} to 1, where {READABLE} is needed.")
            })
        })
        .collect()
}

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
    for key in COLORS.map(|(key, ..)| key) {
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
    fn says_which_colours_are_hard_to_read() {
        assert!((contrast("#000", "#ffffff") - 21.0).abs() < 0.01);
        assert!((contrast("#777777", "#777") - 1.0).abs() < 0.01);
        let brand = map(json!({ "primaryColor": "#F59E0B", "accentColor": "#1d4ed8",
            "primaryColorDark": "#1e293b", "accentColorDark": "" }));
        assert_eq!(
            hard_to_read(&brand),
            [
                "White text on the main colour is hard to read: 2.1 to 1, where 4.5 is needed.",
                "In dark mode the main colour is hard to read: 1.3 to 1, where 4.5 is needed.",
            ]
        );
        assert!(hard_to_read(&Map::new()).is_empty());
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
