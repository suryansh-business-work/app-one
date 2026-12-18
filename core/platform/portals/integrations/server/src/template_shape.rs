//! A WhatsApp template in one shape, whatever the provider's own is, and the values a request gives for it.

use crate::oauth::value_str;
use serde_json::{Map, Value, json};

/// The first of `keys` that holds text.
fn first(v: &Value, keys: &[&str]) -> String {
    keys.iter()
        .filter_map(|k| v.pointer(k))
        .filter(|x| !x.is_object() && !x.is_array())
        .map(value_str)
        .map(|s| s.trim().to_owned())
        .find(|s| !s.is_empty())
        .unwrap_or_default()
}

/// The `{{…}}` places of a text: how many, and the names of those that are not numbers, in order.
pub fn places(text: &str) -> (usize, Vec<String>) {
    let mut count = 0;
    let mut names: Vec<String> = Vec::new();
    for part in text.split("{{").skip(1) {
        let Some((name, _)) = part.split_once("}}") else {
            continue;
        };
        let name = name.trim();
        if let Ok(n) = name.parse::<usize>() {
            count = count.max(n.min(100));
        } else if !name.is_empty() && !names.iter().any(|n| n == name) {
            names.push(name.to_owned());
        }
    }
    (count.max(names.len()), names)
}

pub fn status(s: &str) -> &'static str {
    match s.to_lowercase().as_str() {
        "approved" | "active" | "enabled" | "reinstated" => "approved",
        "pending" | "in_review" | "submitted" | "in_appeal" => "pending",
        "rejected" | "failed" => "rejected",
        "paused" => "paused",
        "disabled" | "deleted" | "deactivated" | "archived" | "pending_deletion" => "disabled",
        _ => "other",
    }
}

fn category(s: &str) -> &'static str {
    match s.to_lowercase().as_str() {
        "marketing" => "marketing",
        "utility" | "transactional" => "utility",
        "authentication" | "otp" => "authentication",
        _ => "other",
    }
}

fn header_type(s: &str) -> &'static str {
    match s.to_lowercase().as_str() {
        "text" => "text",
        "image" => "image",
        "video" => "video",
        "document" | "file" => "document",
        "location" => "location",
        _ => "none",
    }
}

fn or(a: String, b: String) -> String {
    if a.is_empty() { b } else { a }
}

/// Text of at most `max` characters, or nothing.
fn text(s: &str, max: usize) -> Value {
    if s.is_empty() {
        Value::Null
    } else {
        json!(crate::http::truncate(s, max))
    }
}

/// The name and the language: what makes a template the same one.
pub fn key_of(t: &Map<String, Value>) -> (String, String) {
    let s = |k: &str| t.get(k).map(value_str).unwrap_or_default();
    (s("name"), s("language"))
}

/// One template in one shape. Meta describes it in `components`, the others in fields of their own.
pub fn read(v: &Value) -> Option<Map<String, Value>> {
    let name = first(
        v,
        &["/name", "/elementName", "/element_name", "/template_name"],
    );
    if name.is_empty() {
        return None;
    }
    // Gupshup puts the parts into a text of JSON.
    let meta: Value = v["containerMeta"]
        .as_str()
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or_default();
    let part = |kind: &str| {
        v["components"]
            .as_array()
            .and_then(|c| {
                c.iter()
                    .find(|x| value_str(&x["type"]).eq_ignore_ascii_case(kind))
            })
            .cloned()
            .unwrap_or_default()
    };
    let head = part("HEADER");
    let body = or(
        first(&part("BODY"), &["/text"]),
        or(
            first(&meta, &["/data"]),
            first(
                v,
                &["/body", "/bodyOriginal", "/body_text", "/data", "/text"],
            ),
        ),
    );
    let footer = or(
        first(&part("FOOTER"), &["/text"]),
        or(
            first(&meta, &["/footer"]),
            first(v, &["/footer/text", "/footer"]),
        ),
    );
    let title = or(
        first(&head, &["/text"]),
        or(
            first(&meta, &["/header"]),
            first(v, &["/header/text", "/header/headerText", "/header"]),
        ),
    );
    let kind = or(
        first(&head, &["/format"]),
        first(
            v,
            &[
                "/header_format",
                "/headerFormat",
                "/header/type",
                "/header/typeString",
                "/templateType",
            ],
        ),
    );
    let header = match header_type(&kind) {
        "text" | "none" if title.is_empty() => "none",
        "none" => "text",
        kind => kind,
    };
    let buttons = [&part("BUTTONS")["buttons"], &v["buttons"], &meta["buttons"]]
        .into_iter()
        .map(|b| match b {
            Value::String(s) => serde_json::from_str(s).unwrap_or(Value::Null),
            b => b.clone(),
        })
        .find(|b: &Value| b.as_array().is_some_and(|a| !a.is_empty()));
    let language = first(
        v,
        &[
            "/languageCode",
            "/language/value",
            "/language/code",
            "/language",
        ],
    );
    let reason = first(v, &["/rejected_reason", "/rejection_reason", "/reason"]);
    let (count, names) = places(&body);
    let t = json!({
        "name": name,
        "templateId": text(&first(v, &["/id", "/templateId", "/template_id", "/_id"]), 120),
        "language": text(&language, 20),
        "category": category(&first(v, &["/category"])),
        "status": status(&first(v, &["/status", "/approval_status", "/state"])),
        "reason": text(reason.trim_start_matches("NONE"), 400),
        "body": text(&body, 4000),
        "header": header,
        "headerText": if header == "text" { text(&title, 200) } else { Value::Null },
        "footer": text(&footer, 200),
        "buttons": buttons.map_or(Value::Null, |b| text(&b.to_string(), 4000)),
        "variables": count,
        "variableNames": text(&names.join(", "), 400),
    });
    t.as_object().cloned()
}

/// The values a request gives for a template's places: a list, or an object by number or by name.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Given {
    pub list: Vec<String>,
    pub named: Vec<(String, String)>,
}

pub fn given(v: Option<&Value>) -> Given {
    let parsed = match v {
        Some(Value::String(s)) => serde_json::from_str(s).unwrap_or(Value::Null),
        Some(v) => v.clone(),
        None => Value::Null,
    };
    let mut out = Given::default();
    match parsed {
        Value::Array(a) => out.list = a.iter().map(value_str).collect(),
        Value::Object(o) => {
            let mut numbered: Vec<(usize, String)> = Vec::new();
            for (k, v) in &o {
                match k.trim().parse::<usize>() {
                    Ok(n) => numbered.push((n, value_str(v))),
                    Err(_) => out.named.push((k.clone(), value_str(v))),
                }
            }
            if out.named.is_empty() {
                numbered.sort_by_key(|(n, _)| *n);
                out.list = numbered.into_iter().map(|(_, v)| v).collect();
            }
        }
        _ => {}
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_the_places_of_a_text() {
        assert_eq!(places("Hi {{1}}, order {{2}} for {{1}}"), (2, vec![]));
        assert_eq!(
            places("Hi {{ name }}, {{order_id}} {{name}} {{"),
            (2, vec!["name".into(), "order_id".into()])
        );
        assert_eq!(places("Hello"), (0, vec![]));
    }

    #[test]
    fn reads_the_values_of_a_request() {
        assert_eq!(given(Some(&json!(["a", 2]))).list, ["a", "2"]);
        assert_eq!(
            given(Some(&json!("{\"10\":\"c\",\"2\":\"b\",\"1\":\"a\"}"))).list,
            ["a", "b", "c"]
        );
        let named = given(Some(&json!({ "name": "Asha", "1": "x" })));
        assert!(named.list.is_empty());
        assert_eq!(named.named, [("name".to_owned(), "Asha".to_owned())]);
        assert_eq!(given(Some(&json!("not json"))), Given::default());
        assert_eq!(given(None), Given::default());
    }

    #[test]
    fn reads_each_providers_shape() {
        let t = read(&json!({ "id": "1", "name": "offer", "language": "en_US", "category": "MARKETING",
            "status": "APPROVED", "rejected_reason": "NONE", "components": [
                { "type": "HEADER", "format": "IMAGE" }, { "type": "BODY", "text": "Hi {{1}}" },
                { "type": "FOOTER", "text": "Bye" }, { "type": "BUTTONS", "buttons": [{ "type": "URL" }] }] }))
        .unwrap();
        assert_eq!(
            (&t["status"], &t["header"], &t["variables"], &t["footer"]),
            (
                &json!("approved"),
                &json!("image"),
                &json!(1),
                &json!("Bye")
            )
        );
        assert_eq!(t["reason"], Value::Null);
        assert_eq!(t["buttons"], "[{\"type\":\"URL\"}]");
        // Gupshup
        let t = read(&json!({ "id": "g-1", "elementName": "welcome", "languageCode": "hi", "category": "UTILITY",
            "status": "PAUSED", "templateType": "TEXT", "data": "Hello {{1}} | [Yes]",
            "containerMeta": "{\"data\":\"Hello {{1}}\",\"header\":\"Hey\",\"footer\":\"F\"}" }))
        .unwrap();
        assert_eq!(
            (&t["body"], &t["header"], &t["headerText"], &t["status"]),
            (
                &json!("Hello {{1}}"),
                &json!("text"),
                &json!("Hey"),
                &json!("paused")
            )
        );
        // WATI
        let t = read(&json!({ "name": "w", "language": { "key": "English", "value": "en" }, "status": "PENDING",
            "body": "Hi {{name}}", "header": { "typeString": "video" }, "category": "AUTHENTICATION" }))
        .unwrap();
        assert_eq!(
            (
                &t["language"],
                &t["variableNames"],
                &t["header"],
                &t["category"]
            ),
            (
                &json!("en"),
                &json!("name"),
                &json!("video"),
                &json!("authentication")
            )
        );
        assert!(read(&json!({ "id": "x" })).is_none());
        assert_eq!((status("odd"), category("odd")), ("other", "other"));
    }
}
