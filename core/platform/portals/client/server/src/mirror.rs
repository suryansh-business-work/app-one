//! Copies of the organization's CRM deals and leads and Marketing campaigns, kept current from those portals'
//! events (portals never call each other). The sales analysis reads only these copies. A copy keeps the dates the
//! analysis needs that the source does not store: when a deal opened and closed, when a lead arrived.

use crate::fmt::day_of;
use portal_engine::def::FieldType;
use portal_engine::events::Envelope;
use portal_engine::records::{Actor, Outcome, Records};
use serde_json::{Map, Value};

/// Who the copies are written as.
pub const SYSTEM: &str = "client@events";

/// The routing keys this portal binds besides the engine's own.
pub const BINDINGS: [&str; 3] = ["crm.deals.*", "crm.leads.*", "marketing.campaigns.*"];

struct Source {
    prefix: &'static str,
    module: &'static str,
    /// Keys copied as they are (after the target field's check).
    copy: &'static [(&'static str, &'static str)],
}

const SOURCES: [Source; 3] = [
    Source {
        prefix: "crm.deals",
        module: "deals",
        copy: &[
            ("name", "name"),
            ("company", "company"),
            ("value", "value"),
            ("stage", "stage"),
            ("probability", "probability"),
            ("expectedClose", "expectedClose"),
            ("owner", "owner"),
            ("lostReason", "lostReason"),
        ],
    },
    Source {
        prefix: "crm.leads",
        module: "leads",
        copy: &[
            ("name", "name"),
            ("company", "company"),
            ("stage", "stage"),
            ("leadSource", "leadSource"),
            ("value", "value"),
            ("score", "score"),
        ],
    },
    Source {
        prefix: "marketing.campaigns",
        module: "campaigns",
        copy: &[
            ("name", "name"),
            ("channel", "channel"),
            ("status", "status"),
            ("budget", "budget"),
            ("spend", "spend"),
            ("leads", "leads"),
            ("recipients", "recipients"),
            ("opens", "opens"),
            ("clicks", "clicks"),
            ("unsubscribes", "unsubscribes"),
            ("startDate", "startDate"),
            ("endDate", "endDate"),
        ],
    },
];

/// Keeps a value only if the target field would take it, so an option the source added later, a negative
/// amount or a wrong type never makes the whole event fail (and land in the dead-letter queue).
fn fits(records: &Records, module: &str, key: &str, v: &Value) -> bool {
    let Ok(m) = records.module(module) else {
        return false;
    };
    let Some(f) = m.fields.iter().find(|f| f.key == key) else {
        return false;
    };
    match f.kind {
        FieldType::Select => v
            .as_str()
            .is_some_and(|s| f.options.iter().any(|o| o.value == s)),
        FieldType::Currency => v.as_f64().is_some_and(|n| n >= 0.0),
        FieldType::Number => v.is_number(),
        FieldType::Date => v
            .as_str()
            .is_some_and(|s| day_of(s).is_some() && s.len() == 10),
        FieldType::Text | FieldType::Longtext => {
            v.as_str().is_some_and(|s| s.chars().count() <= 500)
        }
        _ => false,
    }
}

/// What changed in the analysis, or `None` when the event is not a mirrored one.
pub async fn apply(records: &Records, ev: &Envelope) -> Result<Option<&'static str>, String> {
    let Some(src) = SOURCES.iter().find(|s| {
        ev.kind
            .strip_prefix(s.prefix)
            .is_some_and(|rest| rest.starts_with('.'))
    }) else {
        return Ok(None);
    };
    let action = ev.kind.rsplit('.').next().unwrap_or("");
    let Some(id) = ev.data.get("id").and_then(Value::as_str) else {
        return Ok(None);
    };
    let source = format!("{}:{id}", src.prefix);
    let actor = Actor {
        email: SYSTEM.into(),
        hops: ev.hops + 1,
    };
    let existing = records
        .find_by_source(&ev.org_id, src.module, &source)
        .await
        .map_err(|e| e.message)?;
    if action == "deleted" {
        if let Some(r) = existing {
            records
                .set_deleted(&ev.org_id, src.module, &r.id, true, None, &actor)
                .await
                .map_err(|e| e.message)?;
            return Ok(Some(src.module));
        }
        return Ok(None);
    }
    let empty = Map::new();
    let incoming = ev
        .data
        .get("values")
        .and_then(Value::as_object)
        .unwrap_or(&empty);
    let mut values = existing
        .as_ref()
        .map(|r| r.values.clone())
        .unwrap_or_default();
    for (from, to) in src.copy {
        match incoming.get(*from) {
            Some(v) if fits(records, src.module, to, v) => {
                values.insert((*to).to_owned(), v.clone());
            }
            _ => {
                values.remove(*to);
            }
        }
    }
    if values
        .get("name")
        .and_then(Value::as_str)
        .is_none_or(|s| s.trim().is_empty())
    {
        let title = ev
            .data
            .get("title")
            .and_then(Value::as_str)
            .unwrap_or("Untitled");
        values.insert(
            "name".into(),
            Value::String(title.chars().take(500).collect()),
        );
    }
    let day = ev.occurred_at.get(..10).unwrap_or_default().to_owned();
    stamp_dates(
        src.module,
        &mut values,
        existing.as_ref().map(|r| &r.values),
        &day,
    );
    match existing {
        Some(r) => {
            if r.values == values {
                return Ok(None);
            }
            match records
                .update(&ev.org_id, src.module, &r.id, &values, r.version, &actor)
                .await
                .map_err(|e| e.message)?
            {
                Outcome::Done(_) | Outcome::NotFound => {}
                // A newer copy was written in between: the event is retried and applied on top of it.
                Outcome::Conflict(_) => return Err("the copy changed while it was updated".into()),
            }
        }
        None => {
            records
                .create(&ev.org_id, src.module, &values, Some(source), &actor)
                .await
                .map_err(|e| e.message)?;
        }
    }
    Ok(Some(src.module))
}

/// Opened, closed, created and converted days, set once from the event that showed them.
fn stamp_dates(
    module: &str,
    values: &mut Map<String, Value>,
    before: Option<&Map<String, Value>>,
    day: &str,
) {
    let was = |key: &str| before.and_then(|b| b.get(key)).cloned();
    let stage = values
        .get("stage")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned();
    let old_stage = before
        .and_then(|b| b.get("stage"))
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned();
    let today = Value::String(day.to_owned());
    match module {
        "deals" => {
            values.insert(
                "openedOn".into(),
                was("openedOn").unwrap_or_else(|| today.clone()),
            );
            if stage == "won" || stage == "lost" {
                let keep = (stage == old_stage).then(|| was("closedOn")).flatten();
                values.insert("closedOn".into(), keep.unwrap_or(today));
            } else {
                values.remove("closedOn");
            }
        }
        "leads" => {
            values.insert(
                "createdOn".into(),
                was("createdOn").unwrap_or_else(|| today.clone()),
            );
            if stage == "converted" {
                values.insert("convertedOn".into(), was("convertedOn").unwrap_or(today));
            } else {
                values.remove("convertedOn");
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn deals_get_opened_and_closed_days_once() {
        let mut v = json!({ "stage": "proposal" }).as_object().unwrap().clone();
        stamp_dates("deals", &mut v, None, "2026-11-01");
        assert_eq!(v["openedOn"], "2026-11-01");
        assert!(v.get("closedOn").is_none());
        let before = v.clone();
        let mut won = json!({ "stage": "won" }).as_object().unwrap().clone();
        stamp_dates("deals", &mut won, Some(&before), "2026-11-20");
        assert_eq!(won["openedOn"], "2026-11-01");
        assert_eq!(won["closedOn"], "2026-11-20");
        // Another update of a won deal keeps its close day.
        let before = won.clone();
        let mut again = json!({ "stage": "won" }).as_object().unwrap().clone();
        stamp_dates("deals", &mut again, Some(&before), "2026-12-05");
        assert_eq!(again["closedOn"], "2026-11-20");
        // Reopened: no close day.
        let mut reopened = json!({ "stage": "negotiation" })
            .as_object()
            .unwrap()
            .clone();
        stamp_dates("deals", &mut reopened, Some(&again), "2026-12-06");
        assert!(reopened.get("closedOn").is_none());
        // Won to lost is a new close.
        let mut lost = json!({ "stage": "lost" }).as_object().unwrap().clone();
        stamp_dates("deals", &mut lost, Some(&again), "2026-12-07");
        assert_eq!(lost["closedOn"], "2026-12-07");
    }

    #[test]
    fn leads_get_created_and_converted_days_and_campaigns_none() {
        let mut v = json!({ "stage": "new" }).as_object().unwrap().clone();
        stamp_dates("leads", &mut v, None, "2026-10-01");
        assert_eq!(v["createdOn"], "2026-10-01");
        assert!(v.get("convertedOn").is_none());
        let before = v.clone();
        let mut c = json!({ "stage": "converted" }).as_object().unwrap().clone();
        stamp_dates("leads", &mut c, Some(&before), "2026-10-09");
        assert_eq!(c["createdOn"], "2026-10-01");
        assert_eq!(c["convertedOn"], "2026-10-09");
        let mut back = json!({ "stage": "qualified" }).as_object().unwrap().clone();
        stamp_dates("leads", &mut back, Some(&c), "2026-10-10");
        assert!(back.get("convertedOn").is_none());
        let mut camp = json!({ "status": "active" }).as_object().unwrap().clone();
        stamp_dates("campaigns", &mut camp, None, "2026-10-10");
        assert_eq!(camp.len(), 1);
    }
}
