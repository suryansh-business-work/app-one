//! Every automated test of a project with its last result: what is checked, by suite (a flow, a screen or a file), and
//! which manual case says the same. Read from the newest runs of a pick.

use crate::bugs;
use crate::report::FAILED;
use crate::runs::{self, Pick, brief};
use crate::util::{iso, live, number, text};
use futures::TryStreamExt;
use mongodb::bson::{Bson, Document, doc};
use portal_engine::error::ApiResult;
use portal_engine::records::{RecordView, Records};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};

/// Runs the list is read from, and tests it holds.
const RUNS: i64 = 100;
const TESTS: i64 = 2000;

/// Manual cases that name an automated test: by that name, and the ones whose test no run has.
async fn named_by_cases(
    records: &Records,
    org: &str,
    project: &str,
) -> ApiResult<HashMap<String, Value>> {
    let rows: Vec<Document> = records
        .coll("cases")
        .find(doc! { "orgId": org, "deletedAt": Bson::Null, "values.project": project, "values.automatedBy": { "$nin": [Bson::Null, Bson::String(String::new())] } })
        .await?
        .try_collect()
        .await?;
    Ok(rows
        .iter()
        .map(RecordView::from_doc)
        .map(|c| {
            let by = text(&c.values, "automatedBy").to_owned();
            (by, json!({ "id": c.id, "title": text(&c.values, "title") }))
        })
        .collect())
}

pub async fn list(records: &Records, org: &str, pick: &Pick) -> ApiResult<Value> {
    live(records, org, "projects", &pick.project).await?;
    let with_tests = doc! { "values.total": { "$gt": 0 } };
    let found = runs::newest(records, org, pick, with_tests, RUNS).await?;
    let by_key: HashMap<&str, &RecordView> = found.iter().map(|r| (runs::key(r), r)).collect();
    let keys: Vec<&str> = by_key.keys().copied().collect();
    let first = |f: &str| doc! { "$first": format!("${f}") };
    let rows: Vec<Document> = runs::tests(records)
        .aggregate([
            doc! { "$match": { "orgId": org, "run": { "$in": &keys } } },
            doc! { "$sort": { "at": -1 } },
            doc! { "$group": {
                "_id": "$key", "name": first("name"), "suite": first("suite"), "file": first("file"), "kind": first("kind"), "status": first("status"),
                "durationMs": first("durationMs"), "message": first("message"), "run": first("run"), "at": first("at"), "steps": first("steps"),
                "links": first("links"), "runs": { "$sum": 1 }, "failed": { "$sum": { "$cond": [{ "$eq": ["$status", FAILED] }, 1, 0] } },
            } },
            doc! { "$sort": { "suite": 1, "name": 1, "_id": 1 } },
            doc! { "$limit": TESTS + 1 },
        ])
        .allow_disk_use(true)
        .await?
        .try_collect()
        .await?;
    let more = rows.len() > usize::try_from(TESTS).unwrap_or(0);
    let failing: Vec<&str> = rows
        .iter()
        .filter(|d| d.get_str("status") == Ok(FAILED))
        .filter_map(|d| d.get_str("_id").ok())
        .collect();
    let raised = bugs::by_test(records, org, &pick.project, &failing).await?;
    let mut cases = named_by_cases(records, org, &pick.project).await?;
    let mut items = Vec::new();
    let mut seen = HashSet::new();
    for d in rows
        .iter()
        .take(usize::try_from(TESTS).unwrap_or(usize::MAX))
    {
        let s = |k: &str| d.get_str(k).unwrap_or_default();
        let name = s("name");
        seen.insert(name.to_owned());
        let parts = |k: &str| {
            d.get(k)
                .map_or(json!([]), |v| v.clone().into_relaxed_extjson())
        };
        items.push(json!({
            "key": s("_id"), "name": name, "suite": s("suite"), "file": s("file"), "kind": s("kind"), "status": s("status"), "message": s("message"),
            "durationMs": number(d.get("durationMs")), "at": d.get_datetime("at").ok().map(|t| iso(*t)), "runs": number(d.get("runs")), "failed": number(d.get("failed")),
            "run": by_key.get(s("run")).map(|r| brief(r).id), "steps": parts("steps"), "links": parts("links"),
            "bug": raised.get(s("_id")), "case": cases.get(name),
        }));
    }
    cases.retain(|name, _| !more && !seen.contains(name));
    let mut lost: Vec<Value> = cases
        .into_iter()
        .map(|(test, case)| json!({ "test": test, "case": case }))
        .collect();
    lost.sort_by(|a, b| a["test"].as_str().cmp(&b["test"].as_str()));
    lost.truncate(100);
    Ok(json!({ "items": items, "runs": found.len(), "more": more, "lost": lost }))
}
