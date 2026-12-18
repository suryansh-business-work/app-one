//! Figures: the dashboard, a workflow's steps and its trust score, and the list of runs.

use crate::flows::{Who, field};
use crate::store::{self, APPROVALS, OPEN, RUNS, Run, STEPS, iso, later, now};
use futures::TryStreamExt;
use mongodb::bson::{Bson, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::Records;
use serde::Deserialize;
use serde_json::{Map, Value, json};

#[allow(clippy::cast_possible_truncation)]
pub fn int(d: &Document, key: &str) -> i64 {
    match d.get(key) {
        Some(Bson::Int32(n)) => i64::from(*n),
        Some(Bson::Int64(n)) => *n,
        Some(Bson::Double(n)) => n.round() as i64,
        _ => 0,
    }
}

fn plain(d: &Document) -> Value {
    Bson::Document(d.clone()).into_relaxed_extjson()
}

async fn rows(records: &Records, table: &str, pipeline: Vec<Document>) -> ApiResult<Vec<Document>> {
    Ok(store::of(records)
        .raw(table)
        .aggregate(pipeline)
        .await?
        .try_collect()
        .await?)
}

fn count_of(status: &str) -> Document {
    doc! { "$sum": { "$cond": [{ "$eq": ["$status", status] }, 1, 0] } }
}

/// `330` as `+05:30`, for MongoDB.
fn offset(minutes: i32) -> String {
    let m = minutes.clamp(-840, 840);
    let sign = if m < 0 { '-' } else { '+' };
    format!("{sign}{:02}:{:02}", m.abs() / 60, m.abs() % 60)
}

/// The organization's workflows over the last `days`; `zone` is the viewer's offset in minutes.
pub async fn dashboard(
    records: &Records,
    org: &str,
    who: &Who,
    days: i64,
    zone: i32,
) -> ApiResult<Value> {
    let days = days.clamp(1, 365);
    let recent =
        doc! { "orgId": org, "test": false, "createdAt": { "$gt": later(-days * 86_400) } };
    let seconds = doc! { "$divide": [{ "$subtract": ["$finishedAt", "$startedAt"] }, 1000] };
    let totals = rows(
        records,
        RUNS,
        vec![
            doc! { "$match": recent.clone() },
            doc! { "$group": { "_id": null, "runs": { "$sum": 1 }, "succeeded": count_of("succeeded"),
                "failed": count_of("failed"), "stopped": count_of("stopped"), "tokens": { "$sum": "$tokens" },
                "changes": { "$sum": "$changes" }, "steps": { "$sum": "$steps" },
                "seconds": { "$avg": seconds.clone() } } },
        ],
    )
    .await?;
    let by_day = rows(
        records,
        RUNS,
        vec![
            doc! { "$match": recent.clone() },
            doc! { "$group": { "_id": { "$dateToString": { "date": "$createdAt", "format": "%Y-%m-%d",
                "timezone": offset(zone) } }, "runs": { "$sum": 1 }, "succeeded": count_of("succeeded"),
                "failed": count_of("failed") } },
            doc! { "$sort": { "_id": 1 } },
        ],
    )
    .await?;
    let by_workflow = rows(
        records,
        RUNS,
        vec![
            doc! { "$match": recent.clone() },
            doc! { "$group": { "_id": "$workflow", "name": { "$last": "$name" }, "runs": { "$sum": 1 },
                "succeeded": count_of("succeeded"), "failed": count_of("failed"), "tokens": { "$sum": "$tokens" },
                "seconds": { "$avg": seconds } } },
            doc! { "$sort": { "runs": -1, "_id": 1 } },
            doc! { "$limit": 10 },
        ],
    )
    .await?;
    let by_trigger = rows(
        records,
        RUNS,
        vec![
            doc! { "$match": recent },
            doc! { "$group": { "_id": "$trigger", "runs": { "$sum": 1 } } },
            doc! { "$sort": { "runs": -1, "_id": 1 } },
        ],
    )
    .await?;
    let s = store::of(records);
    let open = s
        .runs()
        .count_documents(doc! { "orgId": org, "status": { "$in": OPEN.to_vec() } })
        .await?;
    let asks = s
        .raw(APPROVALS)
        .count_documents(doc! { "orgId": org, "status": "open" })
        .await?;
    let live = s.live().count_documents(doc! { "orgId": org }).await?;
    let failed = runs(
        records,
        org,
        who,
        &RunQuery {
            status: "failed".into(),
            page_size: 5,
            ..RunQuery::default()
        },
    )
    .await?;
    let settings = s.settings(org).await?;
    let t = totals.first().cloned().unwrap_or_default();
    let n = |k: &str| int(&t, k);
    Ok(
        json!({ "days": days, "live": live, "open": open, "approvals": asks, "runs": n("runs"),
        "succeeded": n("succeeded"), "failed": n("failed"), "stopped": n("stopped"), "tokens": n("tokens"),
        "changes": n("changes"), "steps": n("steps"), "seconds": n("seconds"),
        "byDay": by_day.iter().map(plain).collect::<Vec<_>>(),
        "byWorkflow": by_workflow.iter().map(plain).collect::<Vec<_>>(),
        "byTrigger": by_trigger.iter().map(plain).collect::<Vec<_>>(),
        "failures": failed["items"], "paused": settings.paused, "pausedBy": settings.paused_by,
        "pausedAt": settings.paused_at }),
    )
}

/// A share as a whole percentage, when there is anything to share.
#[allow(clippy::cast_precision_loss, clippy::cast_possible_truncation)]
fn share(part: i64, whole: i64) -> Option<i64> {
    (whole > 0).then(|| ((part as f64) * 100.0 / (whole as f64)).round() as i64)
}

/// How far a workflow can be trusted, 0 to 100: how many runs succeed (half of it), how people rate them and how often
/// the AI decided right (a quarter each). What has no figures yet is left out and the rest weighs more.
fn score(success: Option<i64>, rating: Option<i64>, right: Option<i64>) -> Option<i64> {
    let parts = [(success, 50), (rating, 25), (right, 25)];
    let (sum, weight) = parts
        .iter()
        .filter_map(|(v, w)| v.map(|v| (v * w, *w)))
        .fold((0, 0), |a, b| (a.0 + b.0, a.1 + b.1));
    (weight > 0).then(|| sum / weight)
}

/// How a workflow and each of its steps did over the last `days`.
pub async fn figures(records: &Records, org: &str, id: &str, days: i64) -> ApiResult<Value> {
    crate::flows::find(records, org, id).await?;
    let from = later(-days.clamp(1, 365) * 86_400);
    let totals = rows(
        records,
        RUNS,
        vec![
            doc! { "$match": { "orgId": org, "workflow": id, "test": false, "createdAt": { "$gt": from } } },
            doc! { "$group": { "_id": null, "runs": { "$sum": 1 }, "succeeded": count_of("succeeded"),
                "failed": count_of("failed"), "tokens": { "$sum": "$tokens" }, "changes": { "$sum": "$changes" },
                "rated": { "$sum": { "$cond": [{ "$gt": ["$rating", 0] }, 1, 0] } },
                "stars": { "$sum": "$rating" },
                "seconds": { "$avg": { "$divide": [{ "$subtract": ["$finishedAt", "$startedAt"] }, 1000] } } } },
        ],
    )
    .await?;
    let steps = rows(
        records,
        STEPS,
        vec![
            doc! { "$match": { "orgId": org, "workflow": id, "startedAt": { "$gt": from } } },
            doc! { "$group": { "_id": "$node", "count": { "$sum": 1 }, "failed": count_of("failed"),
            "waiting": count_of("waiting"), "tokens": { "$sum": "$tokens" },
            "ms": { "$avg": { "$subtract": ["$finishedAt", "$startedAt"] } } } },
            doc! { "$sort": { "_id": 1 } },
        ],
    )
    .await?;
    let verdicts = records
        .coll("decisions")
        .aggregate([
            doc! { "$match": { "orgId": org, "values.workflowId": id, "values.verdict": { "$in": ["right", "wrong"] } } },
            doc! { "$group": { "_id": null, "all": { "$sum": 1 },
                "right": { "$sum": { "$cond": [{ "$eq": ["$values.verdict", "right"] }, 1, 0] } } } },
        ])
        .await?
        .try_collect::<Vec<Document>>()
        .await?;
    let t = totals.first().cloned().unwrap_or_default();
    let v = verdicts.first().cloned().unwrap_or_default();
    let n = |k: &str| int(&t, k);
    let success = share(n("succeeded"), n("succeeded") + n("failed"));
    let rating = share(n("stars"), n("rated") * 5);
    let right = share(int(&v, "right"), int(&v, "all"));
    let mut by_node = Map::new();
    for s in &steps {
        let node = s.get_str("_id").unwrap_or_default().to_owned();
        by_node.insert(
            node,
            json!({ "count": int(s, "count"), "failed": int(s, "failed"), "waiting": int(s, "waiting"),
                "tokens": int(s, "tokens"), "ms": int(s, "ms") }),
        );
    }
    Ok(
        json!({ "runs": n("runs"), "succeeded": n("succeeded"), "failed": n("failed"), "tokens": n("tokens"),
        "changes": n("changes"), "seconds": n("seconds"), "success": success, "rating": rating, "right": right,
        "score": score(success, rating, right), "steps": by_node }),
    )
}

#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct RunQuery {
    /// A workflow's id.
    pub workflow: String,
    /// queued, running, waiting, paused, succeeded, failed, stopped, or `open` for every run that has not ended.
    pub status: String,
    /// hand, schedule, event, workflow, again or undo.
    pub trigger: String,
    /// Only tests, when true; they are left out otherwise.
    pub test: bool,
    pub page: u64,
    pub page_size: i64,
}

/// The workflows a member looks after, whose runs they may read.
async fn theirs(records: &Records, org: &str, who: &Who) -> ApiResult<Vec<String>> {
    let mine =
        doc! { "orgId": org, "$or": [{ "values.owner": &who.email }, { "createdBy": &who.email }] };
    let ids = records.coll("workflows").distinct("_id", mine).await?;
    Ok(ids
        .iter()
        .filter_map(|i| i.as_str().map(str::to_owned))
        .collect())
}

/// May this person read the run? What an event brought in can be sensitive, so a member reads only their own runs and
/// those of their own workflows.
pub async fn visible(records: &Records, org: &str, who: &Who, id: &str) -> ApiResult<Run> {
    let run = crate::runs::find(records, org, id).await?;
    let own = who.manager || run.started_by == who.email || run.person == who.email;
    if own || theirs(records, org, who).await?.contains(&run.workflow) {
        return Ok(run);
    }
    Err(ApiError::not_found("This run does not exist."))
}

/// May this person pause, stop or repeat the run?
pub async fn controllable(records: &Records, org: &str, who: &Who, id: &str) -> ApiResult<Run> {
    let run = visible(records, org, who, id).await?;
    let w = records.get(org, "workflows", &run.workflow).await?;
    if who.manager || run.started_by == who.email || w.is_some_and(|w| who.may_edit(&w)) {
        return Ok(run);
    }
    Err(ApiError::forbidden(
        "Only whoever started the run, or an owner or admin, may do this.",
    ))
}

pub async fn runs(records: &Records, org: &str, who: &Who, q: &RunQuery) -> ApiResult<Value> {
    let mut filter = doc! { "orgId": org, "test": q.test };
    for (key, value) in [("workflow", &q.workflow), ("trigger", &q.trigger)] {
        if !value.is_empty() {
            filter.insert(key, value.as_str());
        }
    }
    match q.status.as_str() {
        "" => {}
        "open" => {
            filter.insert("status", doc! { "$in": OPEN.to_vec() });
        }
        one => {
            filter.insert("status", one);
        }
    }
    if !who.manager {
        let mine = theirs(records, org, who).await?;
        filter.insert(
            "$or",
            vec![
                doc! { "startedBy": &who.email },
                doc! { "person": &who.email },
                doc! { "workflow": { "$in": mine } },
            ],
        );
    }
    let size = if q.page_size <= 0 {
        25
    } else {
        q.page_size.min(100)
    };
    let page = q.page.max(1);
    let table = store::of(records).runs();
    let total = table.count_documents(filter.clone()).await?;
    let found: Vec<Run> = table
        .find(filter)
        .sort(doc! { "createdAt": -1, "_id": 1 })
        .skip((page - 1) * size.unsigned_abs())
        .limit(size)
        .await?
        .try_collect()
        .await?;
    Ok(
        json!({ "items": found.iter().map(Run::line).collect::<Vec<_>>(), "total": total, "page": page,
        "pageSize": size }),
    )
}

/// What is known of events and records for the pickers: the well-known ones and those this organization really had.
pub async fn catalog(records: &Records, org: &str) -> ApiResult<Value> {
    let seen: Vec<Document> = store::of(records)
        .raw(store::SEEN)
        .find(doc! { "orgId": org })
        .sort(doc! { "kind": 1 })
        .limit(500)
        .await?
        .try_collect()
        .await?;
    let seen: Vec<Value> = seen
        .iter()
        .map(|d| json!({ "event": d.get_str("kind").unwrap_or_default(),
            "fields": d.get_array("fields").map(|a| a.iter().filter_map(Bson::as_str).collect::<Vec<_>>()).unwrap_or_default() }))
        .collect();
    let portals: Vec<Value> = portal_engine::catalog::catalog()
        .apps
        .iter()
        .filter(|a| !["superadmin", "workflows", "logs"].contains(&a.id.as_str()))
        .map(|a| json!({ "id": a.id, "name": a.name }))
        .collect();
    let mut live = Vec::new();
    let on = Map::from_iter([("status".to_owned(), json!("live"))]);
    for w in records.all(org, "workflows", &on).await? {
        let Some(row) = crate::runs::live(records, org, &w.id).await? else {
            continue;
        };
        let revision = store::of(records)
            .revision(org, &w.id, row.revision)
            .await?;
        live.push(json!({ "id": w.id, "name": field(&w, "name"), "inputs": revision.map(|r| r.drawing.inputs) }));
    }
    let settings = store::of(records).settings(org).await?;
    Ok(
        json!({ "kinds": &*crate::kinds::KINDS, "operators": crate::values::OPERATORS, "pipes": crate::values::PIPES,
        "portals": portals, "known": &*crate::known::KNOWN, "seen": seen, "workflows": live,
        "categories": records.offered(org, "workflows", "category").into_iter()
            .map(|(value, label)| json!({ "value": value, "label": label })).collect::<Vec<_>>(), "blocked": settings.blocked,
        "askFirst": settings.ask_first, "now": iso(now()) }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scores_only_what_is_known() {
        assert_eq!(score(None, None, None), None);
        assert_eq!(score(Some(90), None, None), Some(90));
        assert_eq!(score(Some(100), Some(60), Some(80)), Some(85));
        assert_eq!(share(1, 3), Some(33));
        assert_eq!(share(0, 0), None);
        assert_eq!(offset(330), "+05:30");
        assert_eq!(offset(-90), "-01:30");
        assert_eq!(int(&doc! { "a": 2.6, "b": 3_i32, "c": "x" }, "a"), 3);
        assert_eq!(int(&doc! { "b": 3_i32, "c": "x" }, "c"), 0);
    }
}
