//! The kinds of step (`kinds.json`): their fields, limits and exits. The canvas draws its forms from the same list,
//! the checks read it, and the AI is told it.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::sync::LazyLock;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Choice {
    pub value: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FieldDef {
    pub key: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub required: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub options: Vec<Choice>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default: Option<Value>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub template: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub help: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KindDef {
    pub kind: String,
    pub group: String,
    pub label: String,
    pub description: String,
    pub exits: Vec<String>,
    /// A drawing has exactly one of these.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub single: bool,
    /// It can fail for reasons outside the drawing, so it takes the error fields (retry, carry on, error exit).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub runs: bool,
    #[serde(default)]
    pub fields: Vec<FieldDef>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Kinds {
    pub error_fields: Vec<FieldDef>,
    pub kinds: Vec<KindDef>,
}

pub static KINDS: LazyLock<Kinds> = LazyLock::new(|| {
    serde_json::from_str(include_str!("kinds.json")).expect("kinds.json is checked by a test")
});

pub fn kind(name: &str) -> Option<&'static KindDef> {
    KINDS.kinds.iter().find(|k| k.kind == name)
}

impl KindDef {
    /// Its fields, with the error fields when it takes them.
    pub fn all_fields(&'static self) -> impl Iterator<Item = &'static FieldDef> {
        let errors: &'static [FieldDef] = if self.runs { &KINDS.error_fields } else { &[] };
        self.fields.iter().chain(errors)
    }
}

/// The value of a field in a step's config, or its default.
pub fn value_of(def: &FieldDef, config: &Map<String, Value>) -> Value {
    config
        .get(&def.key)
        .filter(|v| !v.is_null() && **v != json!(""))
        .cloned()
        .or_else(|| def.default.clone())
        .unwrap_or(Value::Null)
}

/// A step's config with every default filled in.
pub fn filled(kind_name: &str, config: &Map<String, Value>) -> Map<String, Value> {
    kind(kind_name)
        .into_iter()
        .flat_map(KindDef::all_fields)
        .map(|f| (f.key.clone(), value_of(f, config)))
        .collect()
}

/// The rows of an `options` field: `(key, label, when)`.
pub fn option_rows(config: &Map<String, Value>) -> Vec<(String, String, String)> {
    let text = |v: &Value| crate::values::text_of(v).trim().to_owned();
    config
        .get("options")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|o| (text(&o["key"]), text(&o["label"]), text(&o["when"])))
        .collect()
}

/// The exits a step has, as `(key, label)`.
pub fn exits(kind_name: &str, config: &Map<String, Value>) -> Vec<(String, String)> {
    let Some(k) = kind(kind_name) else {
        return Vec::new();
    };
    let config = filled(kind_name, config);
    let is = |key: &str, v: &str| config.get(key).and_then(Value::as_str) == Some(v);
    let mut out = Vec::new();
    for e in &k.exits {
        if e == "@options" {
            for (key, label, _) in option_rows(&config) {
                let label = if label.is_empty() { key.clone() } else { label };
                out.push((key, label));
            }
        } else {
            let label = if e == "each" { "each item" } else { e };
            out.push((e.clone(), label.to_owned()));
        }
    }
    for (field, value, exit, label) in [
        ("whenUnsure", "branch", "unsure", "not sure"),
        ("whenExpired", "branch", "expired", "expired"),
        ("onError", "branch", "error", "error"),
    ] {
        if is(field, value) {
            out.push((exit.into(), label.into()));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_list_is_sound() {
        assert!(KINDS.kinds.len() > 12);
        for k in &KINDS.kinds {
            assert!(
                !k.description.is_empty() && !k.label.is_empty(),
                "{}",
                k.kind
            );
            for f in k.all_fields() {
                assert!(
                    f.kind != "select" || !f.options.is_empty(),
                    "{}.{}",
                    k.kind,
                    f.key
                );
            }
        }
        assert_eq!(KINDS.kinds.iter().filter(|k| k.single).count(), 1);
        assert!(kind("nope").is_none());
        assert!(filled("nope", &Map::new()).is_empty());
        assert!(exits("nope", &Map::new()).is_empty());
    }

    #[test]
    fn exits_follow_the_config() {
        let names = |k: &str, c: Value| -> Vec<String> {
            exits(k, c.as_object().unwrap())
                .into_iter()
                .map(|(e, _)| e)
                .collect()
        };
        assert_eq!(names("condition", json!({})), ["yes", "no"]);
        assert_eq!(names("approval", json!({})), ["approved", "rejected"]);
        assert_eq!(
            names(
                "approval",
                json!({ "options": [{ "key": "ok" }], "whenExpired": "branch" })
            ),
            ["ok", "expired"]
        );
        assert_eq!(
            names(
                "ai_decide",
                json!({ "options": [{ "key": "a" }], "whenUnsure": "branch", "onError": "branch" })
            ),
            ["a", "unsure", "error"]
        );
        assert_eq!(names("http", json!({})), ["next"]);
    }
}
