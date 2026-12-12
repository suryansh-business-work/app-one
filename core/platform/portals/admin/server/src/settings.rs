//! The organization's settings records: branding, app settings and upload settings (one per kind of app). Each is
//! one record of its module; these rules check and normalize what the settings pages send before it is written.

use portal_engine::values::FieldErrors;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

// ---- Shared ----

/// JavaScript's `Math.round` (halves round up), so stored numbers match what the pages preview.
fn js_round(x: f64) -> f64 {
    (x + 0.5).floor()
}

/// A whole number inside `min..=max`; a missing or non-numeric value is `fallback` first.
#[allow(clippy::cast_possible_truncation)]
pub fn clamp(raw: Option<&Value>, fallback: i64, min: i64, max: i64) -> i64 {
    let x = raw
        .and_then(Value::as_f64)
        .filter(|x| x.is_finite())
        .map_or(fallback, |x| js_round(x) as i64);
    x.clamp(min, max)
}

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

// ---- Upload settings ----

pub const SURFACES: [(&str, &str); 3] = [
    ("portals", "Portals"),
    ("mobile", "Mobile app"),
    ("web", "Web app"),
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CropPreset {
    pub key: String,
    pub label: String,
    /// Target output size; 0×0 keeps the source size (no crop).
    pub width: i64,
    pub height: i64,
    pub enabled: bool,
}

fn preset(key: &str, label: &str, width: i64, height: i64) -> CropPreset {
    CropPreset {
        key: key.into(),
        label: label.into(),
        width,
        height,
        enabled: true,
    }
}

/// The presets a new surface starts with, sized from where uploads are shown.
pub fn default_presets() -> Vec<CropPreset> {
    vec![
        preset("NO_CROP", "No crop (default)", 0, 0),
        preset("RATIO_16_9", "16:9 (1920×1080)", 1920, 1080),
        preset("VERTICAL_9_16", "Vertical (1080×1920)", 1080, 1920),
        preset("BANNER", "Banner (1600×800)", 1600, 800),
        preset("SQUARE", "Square (1080×1080)", 1080, 1080),
        preset("PRODUCT", "Product (1200×1200)", 1200, 1200),
        preset("PHOTO_4_3", "Photo 4:3 (1600×1200)", 1600, 1200),
        preset("AVATAR", "Avatar (720×720)", 720, 720),
    ]
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Uploads {
    pub surface: String,
    pub max_image_mb: i64,
    pub max_video_mb: i64,
    pub image_formats: Vec<String>,
    pub video_formats: Vec<String>,
    pub image_compression: bool,
    pub image_quality: i64,
    pub image_max_dimension: i64,
    pub video_compression: bool,
    pub video_crf: i64,
    pub video_max_height: i64,
    pub image_review: bool,
    pub default_crop: String,
    pub crop_presets: Vec<CropPreset>,
}

pub fn surface_name(surface: &str) -> Option<&'static str> {
    SURFACES
        .iter()
        .find(|(s, _)| *s == surface)
        .map(|(_, n)| *n)
}

/// Format lists: lower case, no leading dot, 2–5 letters or digits, no repeats. None when nothing usable is left
/// (or it is not a list), so the current list stays.
pub fn clean_formats(raw: Option<&Value>) -> Option<Vec<String>> {
    let list = raw?.as_array()?;
    let mut out: Vec<String> = Vec::new();
    for f in list {
        let s = match f {
            Value::String(s) => s.clone(),
            Value::Number(n) => n.to_string(),
            _ => continue,
        };
        let s = s.trim().to_lowercase();
        let s = s.strip_prefix('.').unwrap_or(&s).to_owned();
        if (2..=5).contains(&s.len())
            && s.chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
            && !out.contains(&s)
        {
            out.push(s);
        }
    }
    (!out.is_empty()).then_some(out)
}

/// Presets as sent: keys trimmed, upper-cased and cut to 40; labels default to the key, cut to 80; sizes 0–8192.
/// Entries without a key are dropped; None when none is left, so the current presets stay.
pub fn clean_presets(raw: Option<&Value>) -> Option<Vec<CropPreset>> {
    let list = raw?.as_array()?;
    let out: Vec<CropPreset> = list
        .iter()
        .filter_map(Value::as_object)
        .filter_map(|p| {
            let raw_key = match p.get("key")? {
                Value::String(s) => s.clone(),
                Value::Number(n) => n.to_string(),
                _ => return None,
            };
            if raw_key.trim().is_empty() {
                return None;
            }
            let key: String = raw_key.trim().to_uppercase().chars().take(40).collect();
            let label_raw = p
                .get("label")
                .and_then(Value::as_str)
                .map_or(raw_key.as_str(), |l| l);
            let label: String = label_raw.trim().chars().take(80).collect();
            Some(CropPreset {
                key,
                label,
                width: clamp(p.get("width"), 0, 0, 8192),
                height: clamp(p.get("height"), 0, 0, 8192),
                enabled: p.get("enabled").and_then(Value::as_bool) != Some(false),
            })
        })
        .collect();
    (!out.is_empty()).then_some(out)
}

impl Uploads {
    pub fn defaults(surface: &str) -> Self {
        Self {
            surface: surface.to_owned(),
            max_image_mb: 15,
            max_video_mb: 100,
            image_formats: ["jpg", "jpeg", "png", "webp", "gif"]
                .map(String::from)
                .to_vec(),
            video_formats: ["mp4", "mov", "webm"].map(String::from).to_vec(),
            image_compression: true,
            image_quality: 80,
            image_max_dimension: 1920,
            video_compression: false,
            video_crf: 28,
            video_max_height: 1080,
            image_review: true,
            default_crop: "NO_CROP".into(),
            crop_presets: default_presets(),
        }
    }

    /// The stored record's values, over the defaults for anything missing.
    pub fn from_values(surface: &str, v: &Map<String, Value>) -> Self {
        let d = Self::defaults(surface);
        let num = |k: &str, fallback: i64| {
            if v.get(k).is_some_and(Value::is_number) {
                clamp(v.get(k), fallback, i64::MIN, i64::MAX)
            } else {
                fallback
            }
        };
        let flag = |k: &str, fallback: bool| v.get(k).and_then(Value::as_bool).unwrap_or(fallback);
        let list = |k: &str, fallback: &Vec<String>| {
            v.get(k)
                .and_then(Value::as_array)
                .map(|a| {
                    a.iter()
                        .filter_map(Value::as_str)
                        .map(str::to_owned)
                        .collect::<Vec<_>>()
                })
                .filter(|a| !a.is_empty())
                .unwrap_or_else(|| fallback.clone())
        };
        let presets = v
            .get("cropPresets")
            .and_then(Value::as_str)
            .and_then(|s| serde_json::from_str::<Vec<CropPreset>>(s).ok())
            .filter(|p| !p.is_empty())
            .unwrap_or_else(|| d.crop_presets.clone());
        Self {
            surface: surface.to_owned(),
            max_image_mb: num("maxImageMb", d.max_image_mb),
            max_video_mb: num("maxVideoMb", d.max_video_mb),
            image_formats: list("imageFormats", &d.image_formats),
            video_formats: list("videoFormats", &d.video_formats),
            image_compression: flag("imageCompression", d.image_compression),
            image_quality: num("imageQuality", d.image_quality),
            image_max_dimension: num("imageMaxDimension", d.image_max_dimension),
            video_compression: flag("videoCompression", d.video_compression),
            video_crf: num("videoCrf", d.video_crf),
            video_max_height: num("videoMaxHeight", d.video_max_height),
            image_review: flag("imageReview", d.image_review),
            default_crop: v
                .get("defaultCrop")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .map_or(d.default_crop, str::to_owned),
            crop_presets: presets,
        }
    }

    /// Changes what `input` names and keeps the rest: numbers are clamped into range and rounded, format lists and
    /// presets cleaned, and the default crop must name a preset.
    pub fn apply(&mut self, input: &Map<String, Value>) -> Result<(), FieldErrors> {
        let has = |k: &str| input.get(k).is_some_and(|v| !v.is_null());
        if has("maxImageMb") {
            self.max_image_mb = clamp(input.get("maxImageMb"), self.max_image_mb, 1, 100);
        }
        if has("maxVideoMb") {
            self.max_video_mb = clamp(input.get("maxVideoMb"), self.max_video_mb, 1, 500);
        }
        if let Some(f) = clean_formats(input.get("imageFormats")) {
            self.image_formats = f;
        }
        if let Some(f) = clean_formats(input.get("videoFormats")) {
            self.video_formats = f;
        }
        if let Some(b) = input.get("imageCompression").and_then(Value::as_bool) {
            self.image_compression = b;
        }
        if has("imageQuality") {
            self.image_quality = clamp(input.get("imageQuality"), self.image_quality, 1, 100);
        }
        if has("imageMaxDimension") {
            self.image_max_dimension = clamp(
                input.get("imageMaxDimension"),
                self.image_max_dimension,
                320,
                8192,
            );
        }
        if let Some(b) = input.get("videoCompression").and_then(Value::as_bool) {
            self.video_compression = b;
        }
        if has("videoCrf") {
            self.video_crf = clamp(input.get("videoCrf"), self.video_crf, 18, 40);
        }
        if has("videoMaxHeight") {
            self.video_max_height = clamp(
                input.get("videoMaxHeight"),
                self.video_max_height,
                240,
                4320,
            );
        }
        if let Some(b) = input.get("imageReview").and_then(Value::as_bool) {
            self.image_review = b;
        }
        if let Some(p) = clean_presets(input.get("cropPresets")) {
            self.crop_presets = p;
        }
        if let Some(raw) = input.get("defaultCrop").and_then(Value::as_str) {
            let key = raw.trim().to_uppercase();
            if !self.crop_presets.iter().any(|p| p.key == key) {
                let mut e = FieldErrors::new();
                e.insert(
                    "defaultCrop".into(),
                    "The default crop must match a crop preset".into(),
                );
                return Err(e);
            }
            self.default_crop = key;
        } else if !self.crop_presets.iter().any(|p| p.key == self.default_crop) {
            // New presets without the old default: fall back to the first one.
            self.default_crop = self.crop_presets[0].key.clone();
        }
        Ok(())
    }

    /// The record values to store.
    pub fn to_values(&self) -> Map<String, Value> {
        let v = json!({
            "name": surface_name(&self.surface).unwrap_or("Uploads"),
            "surface": self.surface,
            "maxImageMb": self.max_image_mb,
            "maxVideoMb": self.max_video_mb,
            "imageFormats": self.image_formats,
            "videoFormats": self.video_formats,
            "imageCompression": self.image_compression,
            "imageQuality": self.image_quality,
            "imageMaxDimension": self.image_max_dimension,
            "videoCompression": self.video_compression,
            "videoCrf": self.video_crf,
            "videoMaxHeight": self.video_max_height,
            "imageReview": self.image_review,
            "defaultCrop": self.default_crop,
            "cropPresets": serde_json::to_string(&self.crop_presets).unwrap_or_default(),
        });
        v.as_object().cloned().unwrap_or_default()
    }

    /// What the page reads: the values, with the presets as a list.
    pub fn to_json(&self) -> Value {
        let mut v = Value::Object(self.to_values());
        v["cropPresets"] = json!(self.crop_presets);
        v
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn map(v: Value) -> Map<String, Value> {
        v.as_object().unwrap().clone()
    }

    #[test]
    fn a_new_surface_starts_with_the_defaults() {
        let u = Uploads::defaults("portals");
        assert_eq!(u.max_image_mb, 15);
        assert_eq!(u.max_video_mb, 100);
        assert_eq!(u.default_crop, "NO_CROP");
        assert_eq!(u.crop_presets[0].key, "NO_CROP");
        assert_eq!(Uploads::from_values("portals", &Map::new()), u);
    }

    #[test]
    fn clamps_and_rounds_every_number_it_is_given() {
        let mut u = Uploads::defaults("portals");
        u.apply(&map(json!({
            "maxImageMb": 0, "maxVideoMb": 9999, "imageQuality": 150.4, "imageMaxDimension": 100, "videoCrf": 5,
            "videoMaxHeight": 99999, "imageCompression": false, "videoCompression": true, "imageReview": false
        })))
        .unwrap();
        assert_eq!(
            (
                u.max_image_mb,
                u.max_video_mb,
                u.image_quality,
                u.image_max_dimension,
                u.video_crf,
                u.video_max_height
            ),
            (1, 500, 100, 320, 18, 4320)
        );
        assert!(!u.image_compression && u.video_compression && !u.image_review);
        u.apply(&map(json!({
            "maxImageMb": 500, "maxVideoMb": 0, "imageQuality": -3, "imageMaxDimension": 99999, "videoCrf": 99,
            "videoMaxHeight": 10
        })))
        .unwrap();
        assert_eq!(
            (
                u.max_image_mb,
                u.max_video_mb,
                u.image_quality,
                u.image_max_dimension,
                u.video_crf,
                u.video_max_height
            ),
            (100, 1, 1, 8192, 40, 240)
        );
        u.apply(&map(json!({ "maxImageMb": 7.6 }))).unwrap();
        assert_eq!(u.max_image_mb, 8);
    }

    #[test]
    fn keeps_what_it_is_not_given() {
        let mut u = Uploads::defaults("web");
        u.apply(&map(json!({ "maxImageMb": 20, "videoCompression": true })))
            .unwrap();
        u.apply(&map(json!({ "imageQuality": 60 }))).unwrap();
        assert_eq!(u.max_image_mb, 20);
        assert!(u.video_compression);
        assert_eq!(u.image_quality, 60);
    }

    #[test]
    fn cleans_format_lists() {
        let mut u = Uploads::defaults("portals");
        u.apply(&map(json!({
            "imageFormats": [".JPG", "png", "PNG", " webp ", "x", "toolongext", "bad!"],
            "videoFormats": ["MP4", ".mov"]
        })))
        .unwrap();
        assert_eq!(u.image_formats, ["jpg", "png", "webp"]);
        assert_eq!(u.video_formats, ["mp4", "mov"]);
        u.apply(&map(
            json!({ "imageFormats": ["png"], "videoFormats": ["mp4"] }),
        ))
        .unwrap();
        u.apply(&map(
            json!({ "imageFormats": ["x", "!!"], "videoFormats": [] }),
        ))
        .unwrap();
        assert_eq!(u.image_formats, ["png"]);
        assert_eq!(u.video_formats, ["mp4"]);
        u.apply(&map(json!({ "imageFormats": "png", "videoFormats": null })))
            .unwrap();
        assert_eq!(u.image_formats, ["png"]);
        assert_eq!(u.video_formats, ["mp4"]);
    }

    #[test]
    fn cleans_presets_and_their_default() {
        let mut u = Uploads::defaults("portals");
        u.apply(&map(json!({
            "cropPresets": [
                { "key": " banner " },
                { "key": "k".repeat(60), "label": "L".repeat(120), "width": 99999, "height": -5, "enabled": true },
                { "key": "half", "width": "x", "height": 10.6 }
            ],
            "defaultCrop": "banner"
        })))
        .unwrap();
        assert_eq!(
            u.crop_presets[0],
            CropPreset {
                key: "BANNER".into(),
                label: "banner".into(),
                width: 0,
                height: 0,
                enabled: true
            }
        );
        assert_eq!(u.crop_presets[1].key.len(), 40);
        assert_eq!(u.crop_presets[1].label.chars().count(), 80);
        assert_eq!(
            (u.crop_presets[1].width, u.crop_presets[1].height),
            (8192, 0)
        );
        assert_eq!(u.crop_presets[2].key, "HALF");
        assert_eq!((u.crop_presets[2].width, u.crop_presets[2].height), (0, 11));
        assert_eq!(u.default_crop, "BANNER");
    }

    #[test]
    fn keeps_presets_when_none_has_a_key() {
        let mut u = Uploads::defaults("portals");
        let before: Vec<String> = u.crop_presets.iter().map(|p| p.key.clone()).collect();
        u.apply(&map(
            json!({ "cropPresets": [{ "label": "no key" }, { "key": "  " }] }),
        ))
        .unwrap();
        let after: Vec<String> = u.crop_presets.iter().map(|p| p.key.clone()).collect();
        assert_eq!(before, after);
    }

    #[test]
    fn the_default_crop_must_be_a_preset() {
        let mut u = Uploads::defaults("portals");
        let err = u.apply(&map(json!({ "defaultCrop": "NOPE" }))).unwrap_err();
        assert_eq!(
            err["defaultCrop"],
            "The default crop must match a crop preset"
        );
        u.apply(&map(json!({ "defaultCrop": "banner" }))).unwrap();
        assert_eq!(u.default_crop, "BANNER");
        u.apply(&map(json!({
            "cropPresets": [{ "key": "no_crop", "label": "No crop", "width": 0, "height": 0 }, { "key": "  " },
                { "key": "wide", "width": 3000, "height": 1000, "enabled": false }]
        })))
        .unwrap();
        let keys: Vec<&str> = u.crop_presets.iter().map(|p| p.key.as_str()).collect();
        assert_eq!(keys, ["NO_CROP", "WIDE"]);
        assert!(!u.crop_presets[1].enabled);
        assert_eq!(u.default_crop, "NO_CROP", "the old default is gone");
    }

    #[test]
    fn round_trips_through_record_values() {
        let mut u = Uploads::defaults("mobile");
        u.apply(&map(json!({ "maxImageMb": 30, "imageFormats": ["png"] })))
            .unwrap();
        let v = u.to_values();
        assert_eq!(v["name"], "Mobile app");
        assert!(v["cropPresets"].is_string());
        assert_eq!(Uploads::from_values("mobile", &v), u);
        assert!(u.to_json()["cropPresets"].is_array());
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
