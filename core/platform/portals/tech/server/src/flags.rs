//! Feature flags: one level of groups, the effective state of each flag (its own switch AND its group's), and who
//! gets a flag that is on (environments, targeted people and email domains, a percentage rollout).

use crate::clock::{flag, list, number, same_email, split_list, text};
use portal_engine::records::RecordView;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::collections::HashMap;

pub const KEY_MAX: usize = 60;
pub const NAME_MAX: usize = 120;
pub const DESCRIPTION_MAX: usize = 500;
pub const ENVIRONMENTS: [&str; 3] = ["development", "staging", "production"];

#[derive(Debug, Clone, PartialEq)]
pub struct Flag {
    pub id: String,
    pub key: String,
    pub name: String,
    pub enabled: bool,
    /// The record id of the group flag this one sits under.
    pub group: Option<String>,
    /// 0..=100.
    pub rollout: f64,
    pub environments: Vec<String>,
    pub include_emails: Vec<String>,
    pub include_domains: Vec<String>,
    pub exclude_emails: Vec<String>,
}

impl Flag {
    pub fn from_record(r: &RecordView) -> Self {
        let v = &r.values;
        Self {
            id: r.id.clone(),
            key: text(v, "key").unwrap_or_default(),
            name: text(v, "name").unwrap_or_default(),
            enabled: flag(v, "enabled"),
            group: text(v, "group"),
            rollout: number(v, "rolloutPercent")
                .unwrap_or(100.0)
                .clamp(0.0, 100.0),
            environments: list(v, "environments"),
            include_emails: list(v, "includeEmails"),
            include_domains: list(v, "includeDomains")
                .into_iter()
                .map(|d| d.trim_start_matches('@').to_lowercase())
                .collect(),
            exclude_emails: list(v, "excludeEmails"),
        }
    }
}

/// `^[a-z0-9]+(?:[-_][a-z0-9]+)*$`, written out: letters and digits joined by single dashes or underscores.
pub fn is_slug_key(key: &str) -> bool {
    !key.is_empty()
        && key.split(['-', '_']).all(|part| {
            !part.is_empty()
                && part
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        })
}

/// The key as stored (trimmed, lower case), or the message the form shows.
pub fn check_key(raw: &str) -> Result<String, String> {
    let key = raw.trim().to_lowercase();
    if key.is_empty() {
        return Err("Key is required".into());
    }
    if key.chars().count() > KEY_MAX {
        return Err(format!("Key must be {KEY_MAX} characters or fewer"));
    }
    if !is_slug_key(&key) {
        return Err("Key may contain lowercase letters, digits, dashes and underscores".into());
    }
    Ok(key)
}

pub fn check_name(raw: &str) -> Result<String, String> {
    let name = raw.trim();
    if name.is_empty() {
        return Err("Name is required".into());
    }
    if name.chars().count() > NAME_MAX {
        return Err(format!("Name must be {NAME_MAX} characters or fewer"));
    }
    Ok(name.to_owned())
}

/// The group a flag may be put under, checked: groups are one level deep, so the group must exist and must not sit
/// in a group itself, a flag cannot be its own group, and a flag that already has flags inside it cannot move under
/// another. `me` is the flag's own id (None while creating it).
pub fn check_group(
    flags: &[Flag],
    me: Option<&str>,
    group: Option<&str>,
) -> Result<Option<String>, String> {
    let Some(group) = group.map(str::trim).filter(|g| !g.is_empty()) else {
        return Ok(None);
    };
    if me == Some(group) {
        return Err("A flag cannot be its own group.".into());
    }
    let parent = flags
        .iter()
        .find(|f| f.id == group)
        .ok_or_else(|| "There is no such group flag.".to_owned())?;
    if parent.group.is_some() {
        return Err(format!(
            "\"{}\" sits inside another group, so it cannot be a group.",
            parent.key
        ));
    }
    if let Some(me) = me
        && flags.iter().any(|f| f.group.as_deref() == Some(me))
    {
        return Err(
            "This flag is a group with flags inside it, so it cannot go inside another group."
                .into(),
        );
    }
    Ok(Some(group.to_owned()))
}

/// A group with flags inside it cannot be deleted: its children would point at nothing and read as off.
pub fn check_delete(flags: &[Flag], id: &str) -> Result<(), String> {
    if flags.iter().any(|f| f.group.as_deref() == Some(id)) {
        return Err("This group still has flags inside it. Move or delete them first.".into());
    }
    Ok(())
}

/// Every flag's effective state (own AND group) from one read of all of them. A flag whose group is gone reads off.
pub fn effective_states(flags: &[Flag]) -> HashMap<String, bool> {
    let own: HashMap<&str, bool> = flags.iter().map(|f| (f.id.as_str(), f.enabled)).collect();
    flags
        .iter()
        .map(|f| {
            let effective = match &f.group {
                Some(g) => f.enabled && own.get(g.as_str()) == Some(&true),
                None => f.enabled,
            };
            (f.id.clone(), effective)
        })
        .collect()
}

/// Where a person falls in a flag's rollout: 0.00 to 99.99, the same every time for the same flag and email.
pub fn bucket(key: &str, subject: &str) -> f64 {
    let digest = Sha256::digest(format!("{key}:{}", subject.trim().to_lowercase()).as_bytes());
    let n = u32::from_be_bytes([digest[0], digest[1], digest[2], digest[3]]);
    f64::from(n % 10_000) / 100.0
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct Subject {
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub environment: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Decision {
    pub key: String,
    pub name: String,
    pub on: bool,
    pub reason: String,
}

fn email_domain(email: &str) -> Option<String> {
    email
        .trim()
        .rsplit_once('@')
        .map(|(_, d)| d.to_lowercase())
        .filter(|d| !d.is_empty())
}

/// Whether `subject` gets `f`, and why, given the effective states of every flag.
pub fn decide(f: &Flag, effective: &HashMap<String, bool>, subject: &Subject) -> Decision {
    let answer = |on: bool, reason: String| Decision {
        key: f.key.clone(),
        name: f.name.clone(),
        on,
        reason,
    };
    if !f.enabled {
        return answer(false, "The flag is off.".into());
    }
    if effective.get(&f.id) != Some(&true) {
        return answer(false, "Its group is off.".into());
    }
    let env = subject
        .environment
        .as_deref()
        .map(str::trim)
        .filter(|e| !e.is_empty());
    if let Some(env) = env
        && !f.environments.is_empty()
        && !f.environments.iter().any(|e| e == env)
    {
        return answer(false, format!("Not turned on in {env}."));
    }
    let email = subject
        .email
        .as_deref()
        .map(str::trim)
        .filter(|e| !e.is_empty());
    if let Some(email) = email {
        if f.exclude_emails.iter().any(|e| same_email(e, email)) {
            return answer(false, "This person is excluded.".into());
        }
        if f.include_emails.iter().any(|e| same_email(e, email)) {
            return answer(true, "This person is targeted.".into());
        }
        if email_domain(email).is_some_and(|d| f.include_domains.contains(&d)) {
            return answer(true, "Their email domain is targeted.".into());
        }
    }
    if f.rollout >= 100.0 {
        return answer(true, "On for everyone.".into());
    }
    if f.rollout <= 0.0 {
        return answer(false, "Only targeted people get it (rollout 0%).".into());
    }
    let Some(email) = email else {
        return answer(
            false,
            format!(
                "Rolled out to {}%: give an email to place a person.",
                f.rollout
            ),
        );
    };
    let at = bucket(&f.key, email);
    if at < f.rollout {
        answer(true, format!("Inside the {}% rollout.", f.rollout))
    } else {
        answer(false, format!("Outside the {}% rollout.", f.rollout))
    }
}

pub fn decide_all(flags: &[Flag], subject: &Subject) -> Vec<Decision> {
    let effective = effective_states(flags);
    let mut out: Vec<Decision> = flags
        .iter()
        .map(|f| decide(f, &effective, subject))
        .collect();
    out.sort_by(|a, b| a.key.cmp(&b.key));
    out
}

// ---- Import and export (a JSON file matched on keys, so ids never travel) ----

pub const EXPORT_VERSION: i64 = 1;

/// The export file: every flag with its group's key.
pub fn export(flags: &[Flag], records: &[RecordView], exported_at: &str) -> Value {
    let key_of: HashMap<&str, &str> = flags
        .iter()
        .map(|f| (f.id.as_str(), f.key.as_str()))
        .collect();
    let mut rows: Vec<Value> = flags
        .iter()
        .zip(records)
        .map(|(f, r)| {
            json!({
                "key": f.key,
                "name": f.name,
                "description": text(&r.values, "description").unwrap_or_default(),
                "enabled": f.enabled,
                "parentKey": f.group.as_deref().and_then(|g| key_of.get(g)).copied(),
                "rolloutPercent": f.rollout,
                "environments": f.environments,
            })
        })
        .collect();
    rows.sort_by(|a, b| a["key"].as_str().cmp(&b["key"].as_str()));
    json!({ "flagExport": EXPORT_VERSION, "exportedAt": exported_at, "flags": rows })
}

#[derive(Debug, Clone, PartialEq)]
pub struct ImportEntry {
    pub key: String,
    pub name: String,
    pub description: String,
    pub enabled: bool,
    /// None: the file says nothing about groups (the flag keeps its own); Some(None): no group.
    pub parent_key: Option<Option<String>>,
    pub rollout: Option<f64>,
}

/// A picked file, turned into flags, or why it cannot be: anything unreadable is refused whole.
pub fn parse_import(value: &Value) -> Result<Vec<ImportEntry>, String> {
    let Some(rows) = value.get("flags").and_then(Value::as_array) else {
        return Err("That file is not a feature-flags export: it has no \"flags\" list.".into());
    };
    let mut out = Vec::new();
    for raw in rows {
        let (Some(key), Some(name)) = (
            raw.get("key").and_then(Value::as_str),
            raw.get("name").and_then(Value::as_str),
        ) else {
            return Err("One of the flags has no key or name, so nothing was imported.".into());
        };
        let parent = raw
            .get("parentKey")
            .or_else(|| raw.get("parent_key"))
            .map(|p| {
                p.as_str()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_lowercase)
            });
        out.push(ImportEntry {
            key: key.to_owned(),
            name: name.to_owned(),
            description: raw
                .get("description")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_owned(),
            enabled: raw.get("enabled").and_then(Value::as_bool) == Some(true),
            parent_key: parent,
            rollout: raw.get("rolloutPercent").and_then(Value::as_f64),
        });
    }
    if out.is_empty() {
        return Err("That file has no flags in it.".into());
    }
    Ok(out)
}

/// The values an import gives a flag: the file's over its own (empty for a new one). Its group comes later.
pub fn imported(e: &ImportEntry, own: &Map<String, Value>) -> Map<String, Value> {
    let mut values = own.clone();
    let description = e.description.trim();
    values.insert("key".into(), json!(e.key.trim().to_lowercase()));
    values.insert("name".into(), json!(e.name.trim()));
    values.insert(
        "description".into(),
        json!(Some(description).filter(|d| !d.is_empty())),
    );
    values.insert("enabled".into(), json!(e.enabled));
    if let Some(p) = e.rollout.filter(|p| (0.0..=100.0).contains(p)) {
        values.insert("rolloutPercent".into(), json!(p));
    }
    values
}

/// What an import would do to one flag: make it, change these fields (`group` by its key), or nothing.
pub fn planned(e: &ImportEntry, own: Option<&Map<String, Value>>, group: Option<&str>) -> Value {
    let key = e.key.trim().to_lowercase();
    let Some(own) = own else {
        return json!({ "key": key, "name": e.name.trim(), "does": "create", "changes": [] });
    };
    let next = imported(e, own);
    let differs = |k: &str| match (next.get(k), own.get(k)) {
        (Some(Value::Number(a)), Some(Value::Number(b))) => a.as_f64() != b.as_f64(),
        (a, b) => a.unwrap_or(&Value::Null) != b.unwrap_or(&Value::Null),
    };
    let mut changes: Vec<&str> = ["name", "description", "enabled", "rolloutPercent"]
        .into_iter()
        .filter(|k| differs(k))
        .collect();
    if e.parent_key.as_ref().is_some_and(|p| p.as_deref() != group) {
        changes.push("group");
    }
    let does = if changes.is_empty() {
        "nothing"
    } else {
        "update"
    };
    json!({ "key": key, "name": e.name.trim(), "does": does, "changes": changes })
}

/// The checked values of a flag the editor sends, merged over `current` (None while creating).
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlagInput {
    pub key: Option<String>,
    pub name: Option<String>,
    pub description: Option<String>,
    pub enabled: Option<bool>,
    pub group: Option<String>,
    pub rollout_percent: Option<f64>,
    pub environments: Option<Vec<String>>,
    pub include_emails: Option<String>,
    pub include_domains: Option<Vec<String>>,
    pub exclude_emails: Option<String>,
    pub owner: Option<String>,
    pub remove_by: Option<String>,
    pub protected: Option<bool>,
}

/// The values to save, or field messages. `current` is the stored record when editing: its key never changes.
pub fn check_input(
    input: &FlagInput,
    current: Option<&Map<String, Value>>,
) -> Result<Map<String, Value>, portal_engine::values::FieldErrors> {
    let mut errors = portal_engine::values::FieldErrors::new();
    let mut v = current.cloned().unwrap_or_default();
    match (current, input.key.as_deref()) {
        (None, key) => match check_key(key.unwrap_or("")) {
            Ok(k) => {
                v.insert("key".into(), json!(k));
            }
            Err(e) => {
                errors.insert("key".into(), e);
            }
        },
        (Some(cur), Some(key)) if text(cur, "key").as_deref() != Some(key.trim()) => {
            errors.insert("key".into(), "A flag's key cannot change.".into());
        }
        _ => {}
    }
    match check_name(input.name.as_deref().unwrap_or_else(|| {
        current
            .and_then(|c| c.get("name"))
            .and_then(Value::as_str)
            .unwrap_or("")
    })) {
        Ok(n) => {
            v.insert("name".into(), json!(n));
        }
        Err(e) => {
            errors.insert("name".into(), e);
        }
    }
    if let Some(d) = &input.description {
        let d = d.trim();
        if d.chars().count() > DESCRIPTION_MAX {
            errors.insert(
                "description".into(),
                format!("Use at most {DESCRIPTION_MAX} characters."),
            );
        }
        v.insert(
            "description".into(),
            if d.is_empty() { Value::Null } else { json!(d) },
        );
    }
    if let Some(e) = input.enabled {
        v.insert("enabled".into(), json!(e));
    }
    v.entry("enabled").or_insert(json!(false));
    if let Some(p) = input.rollout_percent {
        if !(0.0..=100.0).contains(&p) || !p.is_finite() {
            errors.insert("rolloutPercent".into(), "Use a share from 0 to 100.".into());
        }
        v.insert("rolloutPercent".into(), json!(p));
    }
    v.entry("rolloutPercent").or_insert(json!(100));
    if let Some(envs) = &input.environments {
        if let Some(bad) = envs.iter().find(|e| !ENVIRONMENTS.contains(&e.as_str())) {
            errors.insert(
                "environments".into(),
                format!("\"{bad}\" is not an environment."),
            );
        }
        v.insert("environments".into(), json!(envs));
    }
    for (key, raw) in [
        ("includeEmails", &input.include_emails),
        ("excludeEmails", &input.exclude_emails),
    ] {
        if let Some(raw) = raw {
            let emails = split_list(raw);
            if let Some(bad) = emails.iter().find(|e| !portal_engine::values::is_email(e)) {
                errors.insert(key.into(), format!("\"{bad}\" is not an email address."));
            }
            v.insert(
                key.into(),
                if emails.is_empty() {
                    Value::Null
                } else {
                    json!(emails.join("\n"))
                },
            );
        }
    }
    if let Some(domains) = &input.include_domains {
        let clean: Vec<String> = domains
            .iter()
            .map(|d| d.trim().trim_start_matches('@').to_lowercase())
            .filter(|d| !d.is_empty())
            .collect();
        if let Some(bad) = clean.iter().find(|d| !d.contains('.') || d.contains(' ')) {
            errors.insert(
                "includeDomains".into(),
                format!("\"{bad}\" is not an email domain."),
            );
        }
        v.insert("includeDomains".into(), json!(clean));
    }
    if let Some(p) = input.protected {
        v.insert("protected".into(), json!(p));
    }
    if let Some(owner) = &input.owner {
        let o = owner.trim();
        if !o.is_empty() && !portal_engine::values::is_email(o) {
            errors.insert("owner".into(), "Enter an email address.".into());
        }
        v.insert(
            "owner".into(),
            if o.is_empty() { Value::Null } else { json!(o) },
        );
    }
    if let Some(date) = &input.remove_by {
        let d = date.trim();
        if !d.is_empty() && !portal_engine::values::is_date(d) {
            errors.insert("removeBy".into(), "Use a date.".into());
        }
        v.insert(
            "removeBy".into(),
            if d.is_empty() { Value::Null } else { json!(d) },
        );
    }
    if errors.is_empty() {
        Ok(v)
    } else {
        Err(errors)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn f(id: &str, enabled: bool, group: Option<&str>) -> Flag {
        Flag {
            id: id.into(),
            key: id.into(),
            name: id.to_uppercase(),
            enabled,
            group: group.map(Into::into),
            rollout: 100.0,
            environments: vec![],
            include_emails: vec![],
            include_domains: vec![],
            exclude_emails: vec![],
        }
    }

    #[test]
    fn keys_are_lowercase_slugs() {
        assert!(is_slug_key("venue-booking"));
        assert!(is_slug_key("a_b-c1"));
        assert!(!is_slug_key("-a"));
        assert!(!is_slug_key("a--b"));
        assert!(!is_slug_key("A"));
        assert!(!is_slug_key(""));
        assert_eq!(check_key("  Venue-Booking "), Ok("venue-booking".into()));
        assert_eq!(check_key(""), Err("Key is required".into()));
        assert!(check_key(&"a".repeat(61)).unwrap_err().contains("60"));
        assert!(check_key("has space").is_err());
        assert_eq!(check_name(" "), Err("Name is required".into()));
    }

    #[test]
    fn effective_state_is_own_and_group() {
        let flags = vec![
            f("support", true, None),
            f("callback", true, Some("support")),
            f("chat", false, Some("support")),
            f("off-group", false, None),
            f("under-off", true, Some("off-group")),
            f("orphan", true, Some("gone")),
        ];
        let s = effective_states(&flags);
        assert!(s["support"]);
        assert!(s["callback"]);
        assert!(!s["chat"]);
        assert!(!s["under-off"]);
        assert!(!s["orphan"], "a missing group reads as off");
    }

    #[test]
    fn groups_are_one_level_deep() {
        let flags = vec![
            f("support", true, None),
            f("callback", true, Some("support")),
            f("loose", true, None),
        ];
        assert_eq!(
            check_group(&flags, Some("loose"), Some("support")),
            Ok(Some("support".into()))
        );
        assert_eq!(check_group(&flags, Some("loose"), Some("  ")), Ok(None));
        assert_eq!(
            check_group(&flags, Some("loose"), Some("loose")).unwrap_err(),
            "A flag cannot be its own group."
        );
        assert!(
            check_group(&flags, Some("loose"), Some("callback"))
                .unwrap_err()
                .contains("sits inside another group")
        );
        assert!(
            check_group(&flags, Some("support"), Some("loose"))
                .unwrap_err()
                .contains("is a group with flags inside it")
        );
        assert!(check_group(&flags, None, Some("nope")).is_err());
        assert!(check_delete(&flags, "support").is_err());
        assert!(check_delete(&flags, "callback").is_ok());
    }

    #[test]
    fn targeting_and_rollout_decide_who_gets_a_flag() {
        let mut flag = f("beta", true, None);
        flag.environments = vec!["staging".into()];
        flag.include_emails = vec!["vip@acme.com".into()];
        flag.include_domains = vec!["partner.io".into()];
        flag.exclude_emails = vec!["no@partner.io".into()];
        flag.rollout = 0.0;
        let flags = vec![flag.clone()];
        let e = effective_states(&flags);
        let who = |email: &str, env: &str| {
            decide(
                &flag,
                &e,
                &Subject {
                    email: Some(email.into()),
                    environment: Some(env.into()),
                },
            )
        };
        assert!(
            !who("vip@acme.com", "production").on,
            "not in that environment"
        );
        assert!(who("VIP@acme.com", "staging").on);
        assert!(who("someone@partner.io", "staging").on);
        assert!(!who("no@partner.io", "staging").on, "exclusions win");
        assert!(!who("other@acme.com", "staging").on);

        flag.rollout = 100.0;
        let e = effective_states(std::slice::from_ref(&flag));
        assert!(decide(&flag, &e, &Subject::default()).on);
        let mut off = flag.clone();
        off.enabled = false;
        assert_eq!(
            decide(&off, &e, &Subject::default()).reason,
            "The flag is off."
        );
    }

    #[test]
    fn rollout_buckets_are_stable_and_spread() {
        assert_eq!(bucket("beta", "a@x.com"), bucket("beta", " A@X.com "));
        let inside = (0..1000)
            .filter(|i| bucket("beta", &format!("p{i}@x.com")) < 25.0)
            .count();
        assert!((180..320).contains(&inside), "about a quarter: {inside}");
        let mut flag = f("beta", true, None);
        flag.rollout = 50.0;
        let e = effective_states(std::slice::from_ref(&flag));
        let one = decide(
            &flag,
            &e,
            &Subject {
                email: Some("p1@x.com".into()),
                environment: None,
            },
        );
        let again = decide(
            &flag,
            &e,
            &Subject {
                email: Some("p1@x.com".into()),
                environment: None,
            },
        );
        assert_eq!(one, again);
        assert!(
            !decide(&flag, &e, &Subject::default()).on,
            "a rollout needs a person"
        );
    }

    #[test]
    fn import_files_are_read_whole_or_refused() {
        assert!(
            parse_import(&json!({}))
                .unwrap_err()
                .contains("no \"flags\" list")
        );
        assert!(
            parse_import(&json!({ "flags": [] }))
                .unwrap_err()
                .contains("no flags")
        );
        assert!(
            parse_import(&json!({ "flags": [{ "key": "a" }] }))
                .unwrap_err()
                .contains("no key or name")
        );
        let rows = parse_import(&json!({ "flags": [
            { "key": "a", "name": "A", "enabled": true, "parentKey": "Grp" },
            { "key": "b", "name": "B", "parent_key": null },
            { "key": "c", "name": "C" }
        ]}))
        .unwrap();
        assert_eq!(rows[0].parent_key, Some(Some("grp".into())));
        assert!(rows[0].enabled);
        assert_eq!(rows[1].parent_key, Some(None));
        assert_eq!(
            rows[2].parent_key, None,
            "a file without groups moves nothing"
        );
    }

    #[test]
    fn the_editor_input_is_checked() {
        let bad = FlagInput {
            key: Some("Bad Key".into()),
            name: Some(String::new()),
            rollout_percent: Some(120.0),
            environments: Some(vec!["moon".into()]),
            include_emails: Some("ok@x.com\nnot-an-email".into()),
            include_domains: Some(vec!["nodot".into()]),
            ..FlagInput::default()
        };
        let e = check_input(&bad, None).unwrap_err();
        for k in [
            "key",
            "name",
            "rolloutPercent",
            "environments",
            "includeEmails",
            "includeDomains",
        ] {
            assert!(e.contains_key(k), "{k}: {e:?}");
        }
        let good = FlagInput {
            key: Some("beta".into()),
            name: Some("Beta".into()),
            include_domains: Some(vec!["@Partner.io".into()]),
            ..FlagInput::default()
        };
        let v = check_input(&good, None).unwrap();
        assert_eq!(v["key"], "beta");
        assert_eq!(v["enabled"], false);
        assert_eq!(v["includeDomains"], json!(["partner.io"]));
        let mut cur = v.clone();
        cur.insert("enabled".into(), json!(true));
        let renamed = FlagInput {
            key: Some("other".into()),
            name: Some("B".into()),
            ..FlagInput::default()
        };
        assert!(
            check_input(&renamed, Some(&cur))
                .unwrap_err()
                .contains_key("key")
        );
        let kept = FlagInput {
            name: Some("B".into()),
            ..FlagInput::default()
        };
        assert_eq!(check_input(&kept, Some(&cur)).unwrap()["enabled"], true);
    }
}
