//! Moving leads to another lead type (Duncit `leadMove.*`). dashapp keeps one `leads` collection, so a move is one
//! version-checked patch of `leadType` per lead (one failure leaves the others moved), with Duncit's outcome rules:
//! the target type's required fields, custom fields the target type has (or a named equivalent) kept, the rest
//! written into the notes, the stage kept or remapped (`status_for`), the move note, a rescore, and the change log
//! (the record's history) naming the person. Records that hang off a lead (calls, emails, reminders, notes, media)
//! point at its id and follow it.

use crate::data::table::{Allow, TableQuery};
use crate::quality::engine::{self, Run};
use crate::quality::events::{Trigger, Via};
use crate::rules::{self, CustomField, text};
use crate::store;
use axum::http::StatusCode;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::{Actor, Outcome, Records};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

pub const MAX_IDS: usize = 100;
pub const MAX_ID_LEN: usize = 64;
pub const MAX_REASON: usize = 300;
pub const SETTINGS: &str = "move-equivalents";

fn refuse(message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, message)
}

/// The move, checked (`checkMoveInput`).
#[derive(Debug, Clone, PartialEq)]
pub struct MoveInput {
    pub from: String,
    pub to: String,
    pub ids: Vec<String>,
    pub reason: String,
}

pub fn check_input(
    from: &str,
    to: &str,
    ids: &[String],
    reason: &str,
    types: &[(String, String)],
) -> Result<MoveInput, String> {
    let known = |t: &str| types.iter().any(|(v, _)| v == t);
    if !known(from) {
        return Err("Pick the lead type to move them from.".into());
    }
    if to.trim().is_empty() || !known(to) {
        return Err("Pick the lead type to move them to.".into());
    }
    if from == to {
        return Err("Pick a different lead type from the one they are now.".into());
    }
    let mut out: Vec<String> = Vec::new();
    for id in ids.iter().map(|i| i.trim()).filter(|i| !i.is_empty()) {
        if id.chars().count() > MAX_ID_LEN {
            return Err("One of the lead ids is not valid.".into());
        }
        if !out.iter().any(|x| x == id) {
            out.push(id.to_owned());
        }
    }
    if out.is_empty() {
        return Err("Pick at least one lead to move.".into());
    }
    if out.len() > MAX_IDS {
        return Err(format!("Move at most {MAX_IDS} leads at a time."));
    }
    if reason.trim().chars().count() > MAX_REASON {
        return Err(format!("Keep the reason under {MAX_REASON} characters."));
    }
    Ok(MoveInput {
        from: from.into(),
        to: to.into(),
        ids: out,
        reason: reason.trim().into(),
    })
}

/// The stage a moved lead gets (`statusFor`): its own when the target pipeline has it, else the nearest earlier stage
/// of its pipeline that the target has, else the target's first.
pub fn status_for(from_stages: &[String], to_stages: &[String], current: &str) -> String {
    if to_stages.iter().any(|s| s == current) {
        return current.to_owned();
    }
    if let Some(at) = from_stages.iter().position(|s| s == current) {
        for s in from_stages[..at].iter().rev() {
            if to_stages.contains(s) {
                return s.clone();
            }
        }
    }
    to_stages
        .first()
        .cloned()
        .unwrap_or_else(|| current.to_owned())
}

/// A named equivalent: the value of custom field `from` goes to `to` when the target type lacks `from`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Equivalent {
    pub from: String,
    pub to: String,
}

fn fits(f: &CustomField, to: &str) -> bool {
    f.lead_types.is_empty() || f.lead_types.iter().any(|t| t == to)
}

/// The custom values after the move, the "Label: value" lines kept in the notes, and the labels carried.
pub fn carry(
    fields: &[CustomField],
    equivalents: &[Equivalent],
    to: &str,
    values: &Map<String, Value>,
) -> (Map<String, Value>, Vec<String>, Vec<String>) {
    let mut custom = rules::custom_values(values);
    for e in equivalents {
        let (Some(a), Some(b)) = (
            fields.iter().find(|f| f.key == e.from),
            fields.iter().find(|f| f.key == e.to),
        ) else {
            continue;
        };
        if fits(a, to) || !fits(b, to) {
            continue;
        }
        let empty = custom.get(&b.key).is_none_or(|v| v.is_null() || v == "");
        if empty && let Some(v) = custom.remove(&a.key) {
            custom.insert(b.key.clone(), v);
        }
    }
    let mut v = values.clone();
    v.insert(
        "customFields".into(),
        json!(Value::Object(custom).to_string()),
    );
    rules::carry_custom(fields, to, &v)
}

/// The target type's required custom fields the lead has no value for.
pub fn missing_required(
    fields: &[CustomField],
    to: &str,
    custom: &Map<String, Value>,
) -> Vec<String> {
    fields
        .iter()
        .filter(|f| f.required && !f.lead_types.is_empty() && f.lead_types.iter().any(|t| t == to))
        .filter(|f| {
            custom
                .get(&f.key)
                .is_none_or(|v| v.is_null() || v == "" || v.as_array().is_some_and(Vec::is_empty))
        })
        .map(|f| f.label.clone())
        .collect()
}

/// The note appended to a moved lead (`moveNote`).
pub fn note(
    from: &str,
    to: &str,
    date: &str,
    by: &str,
    reason: &str,
    status_was: Option<&str>,
    lines: &[String],
) -> String {
    let mut n = rules::move_note(from, to, date, by, Some(reason), &[]);
    if let Some(s) = status_was {
        n.push_str(&format!("\nStatus was {s}."));
    }
    if !lines.is_empty() {
        n.push_str(&format!("\n{from} fields kept here:\n{}", lines.join("\n")));
    }
    n
}

pub async fn equivalents(records: &Records, org: &str) -> ApiResult<(Vec<Equivalent>, i64)> {
    let (v, rev) = store::setting(&records.db, org, SETTINGS).await?;
    Ok((
        v.and_then(|v| serde_json::from_value(v["equivalents"].clone()).ok())
            .unwrap_or_default(),
        rev,
    ))
}

pub async fn save_equivalents(
    records: &Records,
    org: &str,
    list: &[Equivalent],
    revision: i64,
    by: &str,
) -> ApiResult<Value> {
    let (fields, _) = store::fields_of(&records.db, org).await?;
    for e in list {
        if e.from == e.to
            || !fields.iter().any(|f| f.key == e.from)
            || !fields.iter().any(|f| f.key == e.to)
        {
            return Err(refuse(format!(
                "\"{}\" to \"{}\" is not a pair of two different custom fields.",
                e.from, e.to
            )));
        }
    }
    let rev = store::save_setting(
        &records.db,
        org,
        SETTINGS,
        &json!({ "equivalents": list }),
        revision,
        by,
    )
    .await?;
    Ok(json!({ "equivalents": list, "revision": rev }))
}

fn type_label(types: &[(String, String)], v: &str) -> String {
    types
        .iter()
        .find(|(x, _)| x == v)
        .map_or_else(|| v.to_owned(), |(_, l)| l.clone())
}

pub const ALLOW: Allow = Allow {
    search: &["name", "city", "_phone", "_email"],
    sort: &["name", "place", "stage", "owner", "score", "createdAt"],
    filter: &[],
    default_sort: &[("createdAt", true)],
};

/// The picker (`leadMove.list.ts`): the leads of one type, without contact details.
pub async fn picker(records: &Records, org: &str, from: &str, q: &TableQuery) -> ApiResult<Value> {
    let (stages, _) = store::stages_of(&records.db, org).await?;
    let rows: Vec<Value> = records
        .all(org, "leads", &Map::new())
        .await?
        .iter()
        .filter(|l| l.deleted_at.is_none() && text(&l.values, "leadType").as_deref() == Some(from))
        .map(|l| {
            let v = &l.values;
            let stage_key = text(v, "pipelineStage").or_else(|| text(v, "stage")).unwrap_or_default();
            let stage = stages
                .iter()
                .find(|s| s.key == stage_key)
                .map_or_else(|| stage_key.clone(), |s| s.name.clone());
            let city = text(v, "city").unwrap_or_default();
            let area = text(v, "area").unwrap_or_default();
            let place = [area.as_str(), city.as_str()]
                .iter()
                .filter(|s| !s.is_empty())
                .copied()
                .collect::<Vec<_>>()
                .join(", ");
            let phones: Vec<String> = rules::identity_keys(v)
                .into_iter()
                .filter(|(k, _)| k == "phone")
                .map(|(_, x)| x)
                .collect();
            json!({
                "id": l.id, "leadType": from, "name": text(v, "name").unwrap_or_default(), "city": city, "area": area,
                "place": place, "stage": stage, "stageKey": stage_key, "owner": text(v, "owner").or_else(|| text(v, "assignee")),
                "score": v.get("score").and_then(Value::as_f64).map(f64::round), "createdAt": l.created_at,
                "_phone": phones.join(","), "_email": text(v, "email").unwrap_or_default(),
            })
        })
        .collect();
    let mut out = crate::data::table::run(rows, q, &ALLOW);
    if let Some(rows) = out["rows"].as_array_mut() {
        for r in rows {
            if let Some(o) = r.as_object_mut() {
                o.remove("_phone");
                o.remove("_email");
            }
        }
    }
    Ok(out)
}

/// Moves the leads, one by one: `{ from, to, moved, skipped, failed, rows }`.
#[allow(clippy::too_many_lines)]
pub async fn run(
    records: &Records,
    org: &str,
    by: &str,
    via: Via,
    input: &MoveInput,
) -> ApiResult<Value> {
    let types = crate::research::service::lead_types(records, org);
    let (fields, _) = store::fields_of(&records.db, org).await?;
    let (eqs, _) = equivalents(records, org).await?;
    let (stages, _) = store::stages_of(&records.db, org).await?;
    let stage_keys: Vec<String> = stages.iter().map(|s| s.key.clone()).collect();
    let from_label = type_label(&types, &input.from);
    let to_label = type_label(&types, &input.to);
    let today: String = store::now_iso().chars().take(10).collect();
    let (mut moved, mut skipped, mut failed) = (0, 0, 0);
    let mut rows = Vec::new();
    let open = |id: &str| format!("/leads/{id}");
    for id in &input.ids {
        let Some(l) = records
            .get(org, "leads", id)
            .await?
            .filter(|r| r.deleted_at.is_none())
        else {
            failed += 1;
            rows.push(json!({ "id": id, "name": "", "outcome": "failed", "reason": format!("Not found among the {}s.", from_label.to_lowercase()), "carried": [], "openUrl": null }));
            continue;
        };
        let name = text(&l.values, "name").unwrap_or_default();
        let kind = text(&l.values, "leadType").unwrap_or_default();
        if kind == input.to {
            skipped += 1;
            rows.push(json!({ "id": id, "name": name, "outcome": "skipped", "reason": format!("Already one of the {}s.", to_label.to_lowercase()), "carried": [], "openUrl": open(id) }));
            continue;
        }
        if kind != input.from {
            failed += 1;
            rows.push(json!({ "id": id, "name": name, "outcome": "failed", "reason": format!("Not found among the {}s.", from_label.to_lowercase()), "carried": [], "openUrl": null }));
            continue;
        }
        let (kept, lines, labels) = carry(&fields, &eqs, &input.to, &l.values);
        let missing = missing_required(&fields, &input.to, &kept);
        if !missing.is_empty() {
            failed += 1;
            rows.push(json!({ "id": id, "name": name, "outcome": "failed", "reason": format!("A {} lead needs {} first.", to_label.to_lowercase(), missing.join(", ")), "carried": [], "openUrl": null }));
            continue;
        }
        let current = text(&l.values, "pipelineStage").unwrap_or_default();
        let stage = status_for(&stage_keys, &stage_keys, &current);
        let was = (stage != current).then(|| {
            stages
                .iter()
                .find(|s| s.key == current)
                .map_or_else(|| current.clone(), |s| s.name.clone())
        });
        let n = note(
            &from_label,
            &to_label,
            &today,
            by,
            &input.reason,
            was.as_deref(),
            &lines,
        );
        let notes = match text(&l.values, "notes") {
            Some(old) => format!("{old}\n\n{n}"),
            None => n,
        };
        let mut values = l.values.clone();
        values.insert("leadType".into(), json!(input.to));
        values.insert(
            "customFields".into(),
            if kept.is_empty() {
                Value::Null
            } else {
                json!(Value::Object(kept).to_string())
            },
        );
        values.insert(
            "notes".into(),
            json!(notes.chars().take(10_000).collect::<String>()),
        );
        if stage != current {
            values.insert("pipelineStage".into(), json!(stage));
        }
        match records
            .update(org, "leads", id, &values, l.version, &Actor::person(by))
            .await?
        {
            Outcome::Done(saved) => {
                if stage != current {
                    store::add_history(&records.db, org, id, &current, &stage, by).await?;
                }
                engine::score(records, org, &saved, Run::new(Trigger::Create, via, by)).await?;
                moved += 1;
                rows.push(json!({ "id": id, "name": name, "outcome": "moved", "reason": "", "carried": labels, "openUrl": open(id) }));
            }
            Outcome::Conflict(_) => {
                failed += 1;
                rows.push(json!({ "id": id, "name": name, "outcome": "failed", "reason": "Someone else is moving this lead right now. Try again in a moment.", "carried": [], "openUrl": null }));
            }
            Outcome::NotFound => {
                failed += 1;
                rows.push(json!({ "id": id, "name": name, "outcome": "failed", "reason": format!("Not found among the {}s.", from_label.to_lowercase()), "carried": [], "openUrl": null }));
            }
        }
    }
    Ok(
        json!({ "from": input.from, "to": input.to, "moved": moved, "skipped": skipped, "failed": failed, "rows": rows }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn types() -> Vec<(String, String)> {
        vec![
            ("business".into(), "Business".into()),
            ("creator".into(), "Creator".into()),
        ]
    }

    fn field(key: &str, label: &str, types: &[&str], required: bool) -> CustomField {
        serde_json::from_value(json!({
            "key": key, "label": label, "kind": "text", "leadTypes": types, "required": required,
        }))
        .unwrap()
    }

    #[test]
    fn checks_the_input() {
        let ids = vec!["a".to_owned(), " a ".to_owned(), "b".to_owned()];
        let ok = check_input("business", "creator", &ids, " why ", &types()).unwrap();
        assert_eq!(ok.ids, vec!["a", "b"]);
        assert_eq!(ok.reason, "why");
        let e = |from: &str, to: &str, ids: &[String], r: &str| {
            check_input(from, to, ids, r, &types()).unwrap_err()
        };
        assert_eq!(
            e("business", "", &ids, ""),
            "Pick the lead type to move them to."
        );
        assert_eq!(
            e("business", "business", &ids, ""),
            "Pick a different lead type from the one they are now."
        );
        assert_eq!(
            e("business", "creator", &[], ""),
            "Pick at least one lead to move."
        );
        let many: Vec<String> = (0..101).map(|i| i.to_string()).collect();
        assert_eq!(
            e("business", "creator", &many, ""),
            "Move at most 100 leads at a time."
        );
        assert_eq!(
            e("business", "creator", &["x".repeat(65)], ""),
            "One of the lead ids is not valid."
        );
        assert_eq!(
            e("business", "creator", &ids, &"r".repeat(301)),
            "Keep the reason under 300 characters."
        );
    }

    #[test]
    fn remaps_the_stage() {
        let s = |v: &[&str]| v.iter().map(|x| (*x).to_owned()).collect::<Vec<_>>();
        let from = s(&["new", "contacted", "meeting", "won"]);
        let to = s(&["new", "contacted", "won"]);
        assert_eq!(status_for(&from, &to, "contacted"), "contacted");
        assert_eq!(status_for(&from, &to, "meeting"), "contacted");
        assert_eq!(status_for(&from, &s(&["intro", "won"]), "meeting"), "intro");
        assert_eq!(status_for(&from, &to, "odd"), "new");
    }

    #[test]
    fn carries_fields_and_equivalents() {
        let fields = vec![
            field("logo", "Logo", &["business"], false),
            field("photo", "Profile photo", &["creator"], false),
            field("size", "Team size", &["business"], false),
            field("all", "Notes field", &[], false),
            field("niche", "Niche", &["creator"], true),
        ];
        let values = json!({ "customFields": json!({ "logo": "l.png", "size": "12", "all": "x" }).to_string() });
        let eqs = vec![Equivalent {
            from: "logo".into(),
            to: "photo".into(),
        }];
        let (kept, lines, labels) = carry(&fields, &eqs, "creator", values.as_object().unwrap());
        assert_eq!(kept.get("photo"), Some(&json!("l.png")));
        assert_eq!(kept.get("all"), Some(&json!("x")));
        assert_eq!(lines, vec!["- Team size: 12"]);
        assert_eq!(labels, vec!["Team size"]);
        assert_eq!(missing_required(&fields, "creator", &kept), vec!["Niche"]);
    }

    #[test]
    fn writes_the_note() {
        let n = note(
            "Business",
            "Creator",
            "2026-12-13",
            "a@b.com",
            "fits better",
            Some("Meeting"),
            &["- Team size: 12".into()],
        );
        assert_eq!(
            n,
            "Moved from Business to Creator on 2026-12-13 by a@b.com.\nReason: fits better\nStatus was Meeting.\nBusiness fields kept here:\n- Team size: 12"
        );
    }
}
