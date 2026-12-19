//! Reactions (README "Reaction"): records this portal creates or updates when another portal's event arrives.
//! A reaction that cannot apply (a value no longer fits the fields) is logged and skipped, never retried forever.

use crate::def::{Action, CondOp, Condition, Reaction};
use crate::events::{Envelope, MAX_HOPS};
use crate::extension::{Draft, Via, WriteKind};
use crate::records::{Actor, Outcome, RecordView, Records};
use serde_json::{Map, Value};

/// Do the event's values meet every condition?
pub fn matches(when: &[Condition], data: &Value) -> bool {
    let values = data.get("values").cloned().unwrap_or(Value::Null);
    let changed: Vec<&str> = data
        .get("changed")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default();
    when.iter().all(|c| {
        let v = values.get(&c.field).unwrap_or(&Value::Null);
        match c.op {
            CondOp::Eq => *v == c.value,
            CondOp::Ne => *v != c.value,
            CondOp::In => c.value.as_array().is_some_and(|a| a.contains(v)),
            CondOp::Changed => changed.contains(&c.field.as_str()),
        }
    })
}

/// The values a reaction sets, with `$title`, `$actor`, `$id`, `$values.<key>` and `$file.<key>` (the address of
/// the first file of a file field, on the portal that sent the event) filled in from the event.
pub fn resolve(set: &Map<String, Value>, ev: &Envelope) -> Map<String, Value> {
    set.iter()
        .map(|(k, v)| {
            let value = match v.as_str() {
                Some("$title") => ev.data.get("title").cloned().unwrap_or(Value::Null),
                Some("$actor") => Value::String(ev.actor.clone()),
                Some("$id") => ev.data.get("id").cloned().unwrap_or(Value::Null),
                Some(s) if s.starts_with("$values.") => ev
                    .data
                    .get("values")
                    .and_then(|vals| vals.get(&s[8..]))
                    .cloned()
                    .unwrap_or(Value::Null),
                Some(s) if s.starts_with("$file.") => file_link(ev, &s[6..]),
                _ => v.clone(),
            };
            (k.clone(), value)
        })
        .collect()
}

/// Where the first file of the event's file field `key` opens: `<source portal>/api/o/<org>/files/<id>`.
fn file_link(ev: &Envelope, key: &str) -> Value {
    let value = ev.data.get("values").and_then(|v| v.get(key));
    let first = match value {
        Some(Value::Array(list)) => list.first(),
        other => other,
    };
    first
        .and_then(|f| f.get("id"))
        .and_then(Value::as_str)
        .filter(|id| crate::values::is_id(id))
        .map_or(Value::Null, |id| {
            Value::String(format!(
                "{}/api/o/{}/files/{id}",
                crate::config::portal_url(&ev.source),
                ev.org_id
            ))
        })
}

/// Organizations make lists their own (`setup`), so a value copied from another portal may not be an option here: it
/// becomes "other" where the field has that and is left out where it does not, instead of losing the whole record.
fn fit_choices(records: &Records, r: &Reaction, org: &str, set: &mut Map<String, Value>) {
    let def = records.def_for(org);
    let Some(module) = def.module(&r.module) else {
        return;
    };
    let copied = |key: &str| {
        r.set
            .get(key)
            .and_then(Value::as_str)
            .is_some_and(|s| s.starts_with("$values."))
    };
    for f in module
        .fields
        .iter()
        .filter(|f| f.kind.is_choice() && copied(&f.key))
    {
        match set.get_mut(&f.key) {
            Some(Value::Array(list)) => {
                list.retain(|v| v.as_str().is_some_and(|s| f.has_option(s)));
            }
            Some(Value::String(s)) if !s.is_empty() && !f.has_option(s) => {
                if f.has_option("other") {
                    "other".clone_into(s);
                } else {
                    set.remove(&f.key);
                }
            }
            _ => {}
        }
    }
}

/// `<portal>.<module>:<id>` of the event's record.
pub fn source_ref(ev: &Envelope) -> Option<String> {
    let mut parts = ev.kind.split('.');
    let (portal, module) = (parts.next()?, parts.next()?);
    let id = ev.data.get("id")?.as_str()?;
    Some(format!("{portal}.{module}:{id}"))
}

pub async fn react(records: &Records, ev: &Envelope) -> Result<(), String> {
    if ev.hops >= MAX_HOPS {
        return Ok(());
    }
    let def = records.def.clone();
    for r in def.reactions.iter().filter(|r| r.on == ev.kind) {
        if matches(&r.when, &ev.data)
            && let Err(e) = apply(records, r, ev).await
        {
            tracing::warn!(reaction = %r.on, module = %r.module, error = %e, "reaction skipped");
        }
    }
    Ok(())
}

/// The values to save once the portal's extension has seen them.
async fn prepare(
    records: &Records,
    r: &Reaction,
    org: &str,
    actor: &Actor,
    kind: WriteKind,
    current: Option<RecordView>,
    values: Map<String, Value>,
) -> Result<Map<String, Value>, String> {
    records
        .prepare(Draft {
            org: org.to_owned(),
            module: r.module.clone(),
            via: Via::Reaction,
            kind,
            actor: actor.email.clone(),
            current,
            values,
        })
        .await
        .map_err(|e| e.message)
}

async fn apply(records: &Records, r: &Reaction, ev: &Envelope) -> Result<(), String> {
    let org = &ev.org_id;
    let source = source_ref(ev).ok_or("event without a record id")?;
    let actor = Actor {
        email: if ev.actor.is_empty() {
            format!("{}@events", ev.source)
        } else {
            ev.actor.clone()
        },
        hops: ev.hops + 1,
    };
    let mut set = resolve(&r.set, ev);
    fit_choices(records, r, org, &mut set);
    let mut target = records
        .find_by_source(org, &r.module, &source)
        .await
        .map_err(|e| e.message)?;
    if target.is_none() && r.action == Action::Update {
        // The event's record came from this portal: update that one (HR approves the leave Employee sent).
        let prefix = format!("{}.{}:", records.def.id, r.module);
        if let Some(id) = ev
            .data
            .get("source")
            .and_then(Value::as_str)
            .and_then(|s| s.strip_prefix(&prefix))
        {
            target = records
                .get(org, &r.module, id)
                .await
                .map_err(|e| e.message)?
                .filter(|t| t.deleted_at.is_none());
        }
    }
    match (target, r.action) {
        (None, Action::Create) => {
            let set = prepare(records, r, org, &actor, WriteKind::Create, None, set).await?;
            records
                .create(org, &r.module, &set, Some(source), &actor)
                .await
                .map_err(|e| format!("{}: {:?}", e.message, e.extra))?;
        }
        (None, Action::Update) => {}
        (Some(t), _) => {
            for _ in 0..3 {
                let current = records
                    .get(org, &r.module, &t.id)
                    .await
                    .map_err(|e| e.message)?
                    .ok_or("record vanished")?;
                let mut values = current.values.clone();
                values.extend(set.clone());
                let version = current.version;
                let values = prepare(
                    records,
                    r,
                    org,
                    &actor,
                    WriteKind::Update,
                    Some(current),
                    values,
                )
                .await?;
                match records
                    .update(org, &r.module, &t.id, &values, version, &actor)
                    .await
                    .map_err(|e| format!("{}: {:?}", e.message, e.extra))?
                {
                    Outcome::Conflict(_) => continue,
                    Outcome::Done(_) | Outcome::NotFound => break,
                }
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn ev() -> Envelope {
        Envelope::new(
            "crm.deals.updated",
            "crm",
            "acme",
            "asha@acme.com",
            0,
            json!({
                "id": "d1", "title": "Big deal", "values": { "stage": "won", "value": 5000, "company": "Acme" }, "changed": ["stage"], "source": null
            }),
        )
    }

    #[test]
    fn checks_conditions() {
        let when: Vec<Condition> = serde_json::from_value(json!([{ "field": "stage", "op": "changed" }, { "field": "stage", "op": "eq", "value": "won" }])).unwrap();
        assert!(matches(&when, &ev().data));
        let other: Vec<Condition> =
            serde_json::from_value(json!([{ "field": "value", "op": "changed" }])).unwrap();
        assert!(!matches(&other, &ev().data));
        let within: Vec<Condition> = serde_json::from_value(json!([{ "field": "stage", "op": "in", "value": ["won", "lost"] }, { "field": "company", "op": "ne", "value": "X" }])).unwrap();
        assert!(matches(&within, &ev().data));
        assert!(matches(&[], &ev().data));
    }

    #[test]
    fn resolves_values() {
        let set = json!({ "client": "$values.company", "amount": "$values.value", "status": "draft", "reference": "$title", "by": "$actor", "ref": "$id", "gone": "$values.nope" });
        let out = resolve(set.as_object().unwrap(), &ev());
        assert_eq!(
            Value::Object(out),
            json!({ "client": "Acme", "amount": 5000, "status": "draft", "reference": "Big deal", "by": "asha@acme.com", "ref": "d1", "gone": null })
        );
        assert_eq!(source_ref(&ev()).unwrap(), "crm.deals:d1");
    }

    #[test]
    fn links_files_of_the_sending_portal() {
        let mut e = ev();
        e.data["values"]["proof"] =
            json!({ "id": "abc123", "name": "p.pdf", "mime": "application/pdf", "size": 9 });
        e.data["values"]["many"] = json!([{ "id": "def456" }]);
        let set =
            json!({ "a": "$file.proof", "b": "$file.many", "c": "$file.stage", "d": "$file.nope" });
        let out = resolve(set.as_object().unwrap(), &e);
        let base = crate::config::portal_url("crm");
        assert_eq!(out["a"], json!(format!("{base}/api/o/acme/files/abc123")));
        assert_eq!(out["b"], json!(format!("{base}/api/o/acme/files/def456")));
        assert!(out["c"].is_null() && out["d"].is_null());
    }
}
