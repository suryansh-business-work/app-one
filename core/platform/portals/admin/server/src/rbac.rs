//! Roles and their permission matrix: for each portal of the platform, the access level a role gives there.
//! Stored on the role as JSON (`roles.permissions`), with `permissionCount` the number of portals it reaches.

use portal_engine::values::FieldErrors;
use serde_json::{Map, Value};
use std::collections::BTreeMap;

/// Access levels, weakest first. `none` is never stored: a portal missing from the matrix gives nothing.
pub const LEVELS: [&str; 4] = ["none", "view", "edit", "manage"];

/// How strong a level is (0 = none); unknown levels are none.
pub fn rank(level: &str) -> usize {
    LEVELS.iter().position(|l| *l == level).unwrap_or(0)
}

/// The matrix as sent (`{ "crm": "edit", "hr": "none" }`), checked against the platform's portals. Portals at
/// `none` are dropped; the result is sorted by portal id.
pub fn normalize(
    input: &Map<String, Value>,
    portals: &[String],
) -> Result<BTreeMap<String, String>, FieldErrors> {
    let mut out = BTreeMap::new();
    let mut errors = FieldErrors::new();
    for (portal, level) in input {
        if !portals.iter().any(|p| p == portal) {
            errors.insert(portal.clone(), format!("{portal} is not a portal."));
            continue;
        }
        match level.as_str() {
            Some(l) if LEVELS.contains(&l) => {
                if l != "none" {
                    out.insert(portal.clone(), l.to_owned());
                }
            }
            _ => {
                errors.insert(
                    portal.clone(),
                    "Choose none, view, edit or manage.".to_owned(),
                );
            }
        }
    }
    if errors.is_empty() {
        Ok(out)
    } else {
        Err(errors)
    }
}

/// The stored matrix of a role (`permissions` JSON text); an absent or broken value is an empty matrix.
pub fn parse(stored: Option<&Value>) -> BTreeMap<String, String> {
    stored
        .and_then(Value::as_str)
        .and_then(|s| serde_json::from_str::<BTreeMap<String, String>>(s).ok())
        .map(|m| {
            m.into_iter()
                .filter(|(_, l)| rank(l) > 0)
                .collect::<BTreeMap<_, _>>()
        })
        .unwrap_or_default()
}

/// The strongest level any of `roles` gives in `portal`.
pub fn effective(roles: &[BTreeMap<String, String>], portal: &str) -> &'static str {
    let best = roles
        .iter()
        .filter_map(|m| m.get(portal))
        .map(|l| rank(l))
        .max()
        .unwrap_or(0);
    LEVELS[best]
}

/// A role key: lowercase letters, digits, dashes and underscores, starting with a letter or digit, up to 60.
pub fn key_ok(key: &str) -> bool {
    let mut chars = key.chars();
    chars
        .next()
        .is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        && key.len() <= 60
        && key
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_')
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn portals() -> Vec<String> {
        ["admin", "crm", "hr", "finance"]
            .iter()
            .map(|s| (*s).to_owned())
            .collect()
    }

    fn map(v: Value) -> Map<String, Value> {
        v.as_object().unwrap().clone()
    }

    #[test]
    fn keeps_granted_portals_and_drops_none() {
        let m = normalize(
            &map(json!({ "crm": "edit", "hr": "none", "admin": "manage" })),
            &portals(),
        )
        .unwrap();
        assert_eq!(m.len(), 2);
        assert_eq!(m["crm"], "edit");
        assert_eq!(m["admin"], "manage");
        assert!(!m.contains_key("hr"));
    }

    #[test]
    fn refuses_unknown_portals_and_levels() {
        let err = normalize(
            &map(json!({ "pods": "view", "crm": "owner", "hr": 3 })),
            &portals(),
        )
        .unwrap_err();
        assert_eq!(err["pods"], "pods is not a portal.");
        assert_eq!(err["crm"], "Choose none, view, edit or manage.");
        assert_eq!(err["hr"], "Choose none, view, edit or manage.");
    }

    #[test]
    fn parses_stored_matrices() {
        let m = parse(Some(&json!(r#"{"crm":"view","hr":"none","x":"bogus"}"#)));
        assert_eq!(m.len(), 1);
        assert_eq!(m["crm"], "view");
        assert!(parse(Some(&json!("not json"))).is_empty());
        assert!(parse(None).is_empty());
    }

    #[test]
    fn the_strongest_role_wins() {
        let a = parse(Some(&json!(r#"{"crm":"view","hr":"manage"}"#)));
        let b = parse(Some(&json!(r#"{"crm":"edit"}"#)));
        let roles = [a, b];
        assert_eq!(effective(&roles, "crm"), "edit");
        assert_eq!(effective(&roles, "hr"), "manage");
        assert_eq!(effective(&roles, "finance"), "none");
        assert_eq!(effective(&[], "crm"), "none");
    }

    #[test]
    fn role_keys() {
        assert!(key_ok("finance-approver"));
        assert!(key_ok("ops_lead2"));
        assert!(!key_ok("Finance"));
        assert!(!key_ok("-lead"));
        assert!(!key_ok("a b"));
        assert!(!key_ok(&"a".repeat(61)));
    }
}
