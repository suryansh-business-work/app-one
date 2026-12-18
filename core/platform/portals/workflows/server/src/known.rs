//! Well-known modules of other portals and their fields, for the pickers, the AI and the templates (`known.json`).
//! Other modules can still be typed by hand. Which fields never leave their portal's own pages is not said here: the
//! portals say it themselves (`Records::definitions`), so a new private field is never missed.

use crate::values::{compare, render, text_of};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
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

pub fn module(portal: &str, module: &str) -> Option<&'static Known> {
    KNOWN
        .iter()
        .find(|k| k.portal == portal && k.module == module)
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
    use portal_engine::definitions::PortalInfo;

    #[test]
    fn the_lists_are_sound() {
        assert!(KNOWN.len() > 20);
        let told = portal_engine::testing::definition_events();
        for k in KNOWN.iter() {
            let name = format!("{}.{}", k.portal, k.module);
            let portal = told.iter().find(|ev| ev.source == k.portal).expect(&name);
            let portal: PortalInfo = serde_json::from_value(portal.data.clone()).unwrap();
            let module = portal.module(&k.module).expect(&name);
            assert!(!k.fields.is_empty(), "{name}");
            for f in &k.fields {
                let real = module.field(&f.key);
                assert!(
                    real.is_some_and(|f| !f.private),
                    "{name} offers {}, which is private or gone",
                    f.key
                );
            }
        }
        assert!(module("crm", "leads").is_some() && module("crm", "nope").is_none());
    }

    #[test]
    fn fits_values_to_their_fields() {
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
