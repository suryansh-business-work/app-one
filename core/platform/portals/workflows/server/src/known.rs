//! What is known of other portals' records: well-known modules and their fields for the pickers, the AI and the
//! templates (`known.json`), and the fields that never leave their portal's own pages, read from the portals'
//! definitions themselves so that a new private field is never missed. Other modules can still be typed by hand.

use crate::values::{compare, render, text_of};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::collections::HashMap;
use std::sync::LazyLock;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KnownField {
    pub key: String,
    pub label: String,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub required: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub options: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Known {
    pub portal: String,
    pub module: String,
    pub name: String,
    pub singular: String,
    /// Workflows may write it; else only the portal's own actions do.
    pub writable: bool,
    pub fields: Vec<KnownField>,
}

pub static KNOWN: LazyLock<Vec<Known>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("known.json")).expect("known.json is checked by a test")
});

macro_rules! definitions {
    ($($id:literal),+ $(,)?) => {
        &[$(($id, include_str!(concat!("../../../", $id, "/portal.json")))),+]
    };
}

/// Every other portal's definition, as data.
const DEFINITIONS: &[(&str, &str)] = definitions![
    "admin",
    "agents",
    "ai",
    "analytics",
    "client",
    "communications",
    "crm",
    "developers",
    "ecomm",
    "employee",
    "finance",
    "hr",
    "integrations",
    "intel",
    "legal",
    "localization",
    "logs",
    "marketing",
    "mcp",
    "support",
    "tech",
    "tests",
    "uploads",
    "website",
];

static PRIVATE: LazyLock<HashMap<String, Vec<String>>> = LazyLock::new(|| {
    let mut out = HashMap::new();
    for (id, text) in DEFINITIONS {
        let def: Value = serde_json::from_str(text).expect("definitions are checked by a test");
        for m in def["modules"].as_array().into_iter().flatten() {
            let fields = m["fields"].as_array().into_iter().flatten();
            let hidden: Vec<String> = fields
                .filter(|f| f["private"] == json!(true))
                .filter_map(|f| f["key"].as_str().map(str::to_owned))
                .collect();
            if let (Some(module), false) = (m["id"].as_str(), hidden.is_empty()) {
                out.insert(format!("{id}.{module}"), hidden);
            }
        }
    }
    out
});

pub fn module(portal: &str, module: &str) -> Option<&'static Known> {
    KNOWN
        .iter()
        .find(|k| k.portal == portal && k.module == module)
}

/// The values of an event of `portal.module` without pay, tax numbers and the like.
pub fn shareable(portal: &str, module: &str, values: &Map<String, Value>) -> Map<String, Value> {
    let hidden = PRIVATE.get(&format!("{portal}.{module}"));
    values
        .iter()
        .filter(|(k, _)| !hidden.is_some_and(|h| h.contains(k)))
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect()
}

/// A value as the field of a known module wants it: a number for a number, a list for several choices.
pub fn fit(portal: &str, module_id: &str, key: &str, v: Value) -> Value {
    let kind = module(portal, module_id)
        .and_then(|m| m.fields.iter().find(|f| f.key == key))
        .map(|f| f.kind.as_str());
    if !v.is_string() {
        return v;
    }
    let text = text_of(&v);
    match kind {
        _ if text.trim().is_empty() => Value::Null,
        Some("number" | "currency") => match render("{{v | number}}", &json!({ "v": v })) {
            Value::Null => v,
            n => n,
        },
        Some("boolean") => json!(compare(&v, "is_true", &Value::Null)),
        Some("multiselect" | "tags") => json!(
            text.split(',')
                .map(str::trim)
                .filter(|t| !t.is_empty())
                .collect::<Vec<_>>()
        ),
        _ => v,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_lists_are_sound() {
        assert!(KNOWN.len() > 20);
        let portals = portal_engine::catalog::catalog().ids();
        for k in KNOWN.iter() {
            assert!(
                portals.contains(&k.portal) && !k.fields.is_empty(),
                "{}",
                k.portal
            );
            let hidden = PRIVATE.get(&format!("{}.{}", k.portal, k.module));
            assert!(
                !k.fields
                    .iter()
                    .any(|f| hidden.is_some_and(|h| h.contains(&f.key))),
                "{}.{} offers a private field",
                k.portal,
                k.module
            );
        }
        assert!(module("crm", "leads").is_some() && module("crm", "nope").is_none());
    }

    #[test]
    fn private_fields_come_from_every_portal() {
        let mut have: Vec<String> = DEFINITIONS.iter().map(|(id, _)| (*id).to_owned()).collect();
        have.push("workflows".into());
        have.sort();
        let mut want = portal_engine::catalog::catalog().ids();
        want.sort();
        assert_eq!(
            have, want,
            "a portal was added or removed: change DEFINITIONS"
        );
        assert!(PRIVATE["hr.employees"].contains(&"pan".to_owned()));
        assert!(PRIVATE["employee.payslips"].contains(&"net".to_owned()));
    }

    #[test]
    fn hides_and_fits() {
        let v = json!({ "reason": "ill", "status": "pending" });
        assert_eq!(
            Value::Object(shareable("hr", "leave", v.as_object().unwrap())),
            json!({ "status": "pending" })
        );
        assert_eq!(shareable("crm", "leads", v.as_object().unwrap()).len(), 2);
        let number = KNOWN
            .iter()
            .flat_map(|k| k.fields.iter().map(move |f| (k, f)))
            .find(|(_, f)| f.kind == "number")
            .unwrap();
        let fit_number = |v: Value| fit(&number.0.portal, &number.0.module, &number.1.key, v);
        assert_eq!(fit_number(json!("12")), json!(12));
        assert_eq!(fit_number(json!("many")), json!("many"));
        assert_eq!(fit_number(json!(3)), json!(3));
        assert_eq!(fit("x", "y", "z", json!("")), Value::Null);
        assert_eq!(fit("x", "y", "z", json!("t")), json!("t"));
    }
}
