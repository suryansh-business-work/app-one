//! Who changed what on a manual case. The portal hears its own record events of `cases` and keeps how the case stood
//! after each; what changed is the difference to the row before. A case from before this was kept starts with the first
//! change that is heard.

use crate::util::{Values, is_duplicate, iso, live, text};
use futures::TryStreamExt;
use mongodb::Collection;
use mongodb::bson::{self, Bson, DateTime, Document, doc};
use portal_engine::def::Field;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::events::Envelope;
use portal_engine::records::Records;
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};

pub const LOG: &str = "case_log";
pub const HEARD: &str = "tests.cases.*";
/// Changes one case shows.
const SHOWN: usize = 100;

fn log(records: &Records) -> Collection<Document> {
    records.db.collection(LOG)
}

/// Keeps how the case stood after this event, once.
pub async fn on_event(records: &Records, ev: &Envelope) -> ApiResult<()> {
    let Some(what) = ev.kind.strip_prefix("tests.cases.") else {
        return Ok(());
    };
    let (Some(case), Some(values)) = (ev.data["id"].as_str(), ev.data["values"].as_object()) else {
        return Ok(());
    };
    let at = DateTime::parse_rfc3339_str(&ev.occurred_at).unwrap_or_else(|_| DateTime::now());
    let values = bson::to_bson(values).map_err(|e| ApiError::internal(&e))?;
    let changed = bson::to_bson(&ev.data["changed"]).map_err(|e| ApiError::internal(&e))?;
    let row = doc! { "_id": &ev.id, "orgId": &ev.org_id, "caseId": case, "at": at, "by": &ev.actor, "what": what, "values": values, "changed": changed };
    match log(records).insert_one(row).await {
        Err(e) if !is_duplicate(&e) => Err(e.into()),
        _ => Ok(()),
    }
}

fn values_of(d: &Document) -> Values {
    d.get_document("values")
        .ok()
        .map(|v| Bson::Document(v.clone()).into_relaxed_extjson())
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default()
}

/// The fields that differ; after a row that was not kept, the ones the event named, without what they were before.
fn changed<'a>(
    fields: &'a [Field],
    before: Option<&Values>,
    now: &Values,
    named: &HashSet<&str>,
) -> Vec<&'a Field> {
    fields
        .iter()
        .filter(|f| match before {
            Some(b) => {
                b.get(&f.key).unwrap_or(&Value::Null) != now.get(&f.key).unwrap_or(&Value::Null)
            }
            None => named.contains(f.key.as_str()),
        })
        .collect()
}

/// A value as a person reads it: the title of a linked record, the label of a choice, files by name.
fn said(f: &Field, v: Option<&Value>, titles: &HashMap<String, String>) -> String {
    let one = |v: &Value| match v {
        Value::Null => String::new(),
        Value::Bool(b) => if *b { "Yes" } else { "No" }.to_owned(),
        Value::String(s) => f
            .options
            .iter()
            .find(|o| o.value == *s)
            .map(|o| o.label.clone())
            .or_else(|| titles.get(s).cloned())
            .unwrap_or_else(|| s.clone()),
        Value::Object(o) => o
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned(),
        other => other.to_string(),
    };
    let all = match v {
        None => String::new(),
        Some(Value::Array(list)) => list.iter().map(one).collect::<Vec<_>>().join(", "),
        Some(v) => one(v),
    };
    crate::report::clean(&all, 500)
}

/// The changes of one case, newest first.
pub async fn list(records: &Records, org: &str, id: &str) -> ApiResult<Value> {
    live(records, org, "cases", id).await?;
    let mut rows: Vec<Document> = log(records)
        .find(doc! { "orgId": org, "caseId": id })
        .sort(doc! { "at": -1, "_id": 1 })
        .limit(i64::try_from(SHOWN).unwrap_or(100) + 1)
        .await?
        .try_collect()
        .await?;
    rows.reverse();
    let def = records.def_for(org);
    let fields: Vec<Field> = def
        .module("cases")
        .map(|m| m.fields.clone())
        .unwrap_or_default();
    let stood: Vec<Values> = rows.iter().map(values_of).collect();
    let mut titles = HashMap::new();
    for module in ["projects", "suites"] {
        let field = module.trim_end_matches('s');
        let mut ids: Vec<String> = stood
            .iter()
            .map(|v| text(v, field).to_owned())
            .filter(|s| !s.is_empty())
            .collect();
        ids.sort_unstable();
        ids.dedup();
        let found = records.titles(org, module, &ids).await?;
        titles.extend(found.into_iter().map(|(id, (title, _))| (id, title)));
    }
    let mut items: Vec<Value> = Vec::new();
    for (i, d) in rows.iter().enumerate() {
        let before = i.checked_sub(1).map(|b| &stood[b]);
        let named: HashSet<&str> = d
            .get_array("changed")
            .ok()
            .into_iter()
            .flatten()
            .filter_map(Bson::as_str)
            .collect();
        let what = d.get_str("what").unwrap_or_default();
        // A new case is told as one thing, not field by field.
        let parts: Vec<Value> = if what == "created" {
            Vec::new()
        } else {
            changed(&fields, before, &stood[i], &named)
                .into_iter()
                .map(|f| {
                    json!({ "field": f.label, "from": before.map(|b| said(f, b.get(&f.key), &titles)), "to": said(f, stood[i].get(&f.key), &titles) })
                })
                .collect()
        };
        items.push(json!({ "id": d.get_str("_id").unwrap_or_default(), "what": what, "by": d.get_str("by").unwrap_or_default(),
            "at": d.get_datetime("at").ok().map(|t| iso(*t)), "changes": parts }));
    }
    if items.len() > SHOWN {
        // It only served to compare with.
        items.remove(0);
    }
    items.reverse();
    Ok(json!({ "items": items }))
}
