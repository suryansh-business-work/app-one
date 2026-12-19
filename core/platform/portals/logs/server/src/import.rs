//! Importing a logs file: the explorer's export (`{ dashapp_logs_export: 1, level, exported_at, logs: [...] }`) or any
//! list of logs in the same shape, back into telemetry records. Logs keep the id they were stored under (`logId`),
//! so loading the same file twice adds nothing the second time. A file with one unreadable log is refused whole.

use crate::settings::LEVELS;
use serde_json::{Map, Value, json};

/// The export format this build writes and reads.
pub const EXPORT_VERSION: i64 = 1;
/// The most logs one import call takes (the page sends bigger files in parts).
pub const MAX_PER_CALL: usize = 500;

const ENVIRONMENTS: &[&str] = &["production", "staging", "development"];
const PLATFORMS: &[&str] = &["web", "android", "ios", "desktop", "server", "other"];
/// Plain text fields carried as they are (when they are text and not blank).
const TEXT: &[&str] = &[
    "app",
    "page",
    "component",
    "host",
    "errorName",
    "message",
    "stack",
    "data",
    "userName",
    "deviceId",
    "sessionId",
    "ip",
    "userAgent",
    "appVersion",
    "device",
    "os",
    "locale",
    "timezone",
    "network",
];
/// The longest a `text` field may be; longer values are cut rather than refused (logs are evidence, not input).
const TEXT_MAX: usize = 500;
const LONG_MAX: usize = 10_000;
const LONG: &[&str] = &["message", "stack", "data"];

fn filled<'a>(raw: &'a Map<String, Value>, key: &str) -> Option<&'a str> {
    raw.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
}

fn cut(s: &str, max: usize) -> String {
    s.chars().take(max).collect()
}

/// Checks the file: valid shape, a version this build reads, and every log with its app, level, page and component.
pub fn parse(file: &Value) -> Result<Vec<Map<String, Value>>, String> {
    let Some(logs) = file.get("logs").and_then(Value::as_array) else {
        return Err("That file is not a logs export — it has no \"logs\" list.".into());
    };
    if let Some(v) = file.get("dashapp_logs_export").and_then(Value::as_i64)
        && v > EXPORT_VERSION
    {
        return Err(format!(
            "That file was written by a newer version ({v}) of this page."
        ));
    }
    if logs.is_empty() {
        return Err("That file has no logs in it.".into());
    }
    if logs.len() > MAX_PER_CALL {
        return Err(format!("Send at most {MAX_PER_CALL} logs at a time."));
    }
    let mut out = Vec::with_capacity(logs.len());
    for raw in logs {
        let Some(raw) = raw.as_object() else {
            return Err(missing());
        };
        if ["app", "level", "page", "component"]
            .iter()
            .any(|k| filled(raw, k).is_none())
        {
            return Err(missing());
        }
        let mut raw = raw.clone();
        crate::mask::log(&mut raw);
        out.push(to_values(&raw)?);
    }
    Ok(out)
}

fn missing() -> String {
    "One of the logs is missing its app, level, page or component, so nothing was imported.".into()
}

/// One log of the file as telemetry record values.
pub fn to_values(raw: &Map<String, Value>) -> Result<Map<String, Value>, String> {
    let mut v = Map::new();
    let level = filled(raw, "level").unwrap_or("").to_lowercase();
    let level = if level == "warning" {
        "warn".to_owned()
    } else {
        level
    };
    if !LEVELS.contains(&level.as_str()) {
        return Err(format!(
            "\"{level}\" is not a log level (error, warn, info or debug), so nothing was imported."
        ));
    }
    v.insert("level".into(), json!(level));
    let env = filled(raw, "environment").map(str::to_lowercase);
    v.insert(
        "environment".into(),
        json!(
            env.filter(|e| ENVIRONMENTS.contains(&e.as_str()))
                .unwrap_or_else(|| "production".into())
        ),
    );
    if let Some(p) = filled(raw, "platform").map(str::to_lowercase) {
        v.insert(
            "platform".into(),
            json!(if PLATFORMS.contains(&p.as_str()) {
                p
            } else {
                "other".into()
            }),
        );
    }
    for k in TEXT {
        if let Some(s) = filled(raw, k) {
            v.insert(
                (*k).into(),
                json!(cut(s, if LONG.contains(k) { LONG_MAX } else { TEXT_MAX })),
            );
        }
    }
    if let Some(u) =
        filled(raw, "url").filter(|u| u.starts_with("http://") || u.starts_with("https://"))
    {
        v.insert("url".into(), json!(cut(u, 2000)));
    }
    if let Some(e) = filled(raw, "userEmail").filter(|e| portal_engine::values::is_email(e)) {
        v.insert("userEmail".into(), json!(e.to_lowercase()));
    }
    if let Some(when) =
        filled(raw, "occurredAt").filter(|w| mongodb::bson::DateTime::parse_rfc3339_str(w).is_ok())
    {
        v.insert("occurredAt".into(), json!(when));
    }
    if let Some(id) = filled(raw, "logId").or_else(|| filled(raw, "id")) {
        v.insert("logId".into(), json!(cut(id, TEXT_MAX)));
    }
    let summary = filled(raw, "summary").map_or_else(
        || {
            format!(
                "{} / {}",
                filled(raw, "page").unwrap_or(""),
                filled(raw, "component").unwrap_or("")
            )
        },
        str::to_owned,
    );
    v.insert("summary".into(), json!(cut(&summary, TEXT_MAX)));
    Ok(v)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(extra: Value) -> Value {
        let mut base = json!({ "app": "web", "level": "error", "page": "/checkout", "component": "PayButton" });
        for (k, v) in extra.as_object().unwrap() {
            base[k] = v.clone();
        }
        base
    }

    #[test]
    fn a_file_without_a_logs_list_or_from_a_newer_build_is_refused() {
        assert_eq!(
            parse(&json!({})).unwrap_err(),
            "That file is not a logs export — it has no \"logs\" list."
        );
        assert_eq!(
            parse(&json!({ "dashapp_logs_export": 2, "logs": [entry(json!({}))] })).unwrap_err(),
            "That file was written by a newer version (2) of this page."
        );
        assert_eq!(
            parse(&json!({ "logs": [] })).unwrap_err(),
            "That file has no logs in it."
        );
    }

    #[test]
    fn one_log_without_its_app_level_page_or_component_refuses_the_file() {
        for key in ["app", "level", "page", "component"] {
            let mut bad = entry(json!({}));
            bad[key] = json!("  ");
            let file = json!({ "logs": [entry(json!({})), bad] });
            assert_eq!(parse(&file).unwrap_err(), missing(), "{key}");
        }
        assert_eq!(parse(&json!({ "logs": ["text"] })).unwrap_err(), missing());
        let bad = json!({ "logs": [entry(json!({ "level": "fatal" }))] });
        assert!(
            parse(&bad)
                .unwrap_err()
                .contains("\"fatal\" is not a log level")
        );
    }

    #[test]
    fn logs_become_telemetry_values_with_defaults() {
        let file = json!({ "dashapp_logs_export": 1, "logs": [entry(json!({
            "level": "WARNING", "environment": "Staging", "platform": "smart-tv", "id": "L-1",
            "userEmail": "Asha@Acme.com", "url": "javascript:alert(1)", "occurredAt": "2026-12-01T10:00:00Z",
            "message": "x".repeat(20_000), "stack": "   ", "host": 42
        }))] });
        let v = &parse(&file).unwrap()[0];
        assert_eq!(v["level"], "warn");
        assert_eq!(v["environment"], "staging");
        assert_eq!(v["platform"], "other");
        assert_eq!(v["logId"], "L-1");
        assert_eq!(v["userEmail"], "asha@acme.com");
        assert_eq!(v["summary"], "/checkout / PayButton");
        assert_eq!(v["occurredAt"], "2026-12-01T10:00:00Z");
        assert_eq!(v["message"].as_str().unwrap().len(), 10_000);
        assert!(!v.contains_key("url"), "only web links are kept");
        assert!(!v.contains_key("stack"), "blank is not present");
        assert!(!v.contains_key("host"), "only text is carried");
    }

    #[test]
    fn a_file_loses_its_secrets_too() {
        let file = json!({ "logs": [entry(json!({ "message": "password=open", "data": { "token": "x" } }))] });
        let v = &parse(&file).unwrap()[0];
        assert_eq!(v["message"], "password=[hidden]");
        assert_eq!(v["data"], "{\"token\":\"[hidden]\"}");
    }

    #[test]
    fn the_environment_defaults_to_production_and_logid_wins_over_id() {
        let v = to_values(entry(json!({ "environment": "qa", "logId": "keep", "id": "drop", "summary": "Checkout broke" })).as_object().unwrap()).unwrap();
        assert_eq!(v["environment"], "production");
        assert_eq!(v["logId"], "keep");
        assert_eq!(v["summary"], "Checkout broke");
    }

    #[test]
    fn too_many_logs_in_one_call_are_refused() {
        let logs: Vec<Value> = (0..=MAX_PER_CALL).map(|_| entry(json!({}))).collect();
        assert_eq!(
            parse(&json!({ "logs": logs })).unwrap_err(),
            "Send at most 500 logs at a time."
        );
    }
}
