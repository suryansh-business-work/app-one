//! Starting live workflows on a clock, in the schedule's own time zone.

use crate::cron;
use crate::runs::{self, busy};
use crate::store::{self, Plan, Run, iso, later, new_id, now, short};
use futures::TryStreamExt;
use mongodb::bson::{DateTime, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::Records;
use portal_engine::values::parse_date;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::BTreeMap;

/// A start missed by more than this (the portal was down) is skipped, not made up for.
const LATE_SECONDS: i64 = 3600;

#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase", default)]
pub struct Wanted {
    /// The workflow's id.
    pub workflow: String,
    pub name: String,
    /// Minute, hour, day, month and weekday: `30 9 * * mon-fri`.
    pub cron: String,
    /// `Asia/Kolkata`.
    pub zone: String,
    /// The run's inputs by key.
    pub inputs: Value,
    /// First and last day (YYYY-MM-DD), or empty.
    pub starts_on: String,
    pub ends_on: String,
    /// Stop after so many runs; 0 = no limit.
    pub max_runs: i64,
    pub enabled: bool,
    /// The version being changed; 0 for a new one.
    pub version: i64,
}

async fn next_at(records: &Records, p: &Plan, after: DateTime) -> Result<Option<DateTime>, String> {
    if p.max_runs > 0 && p.runs >= p.max_runs {
        return Ok(None);
    }
    let mut from = after;
    if !p.starts_on.is_empty() {
        let first = [format!("{}T00:00", p.starts_on)];
        let first = cron::moments(&records.db, &p.org_id, &first, &p.zone).await?;
        if let Some(first) = first.first() {
            // The first minute itself counts.
            from = from.max(DateTime::from_millis(first.timestamp_millis() - 1));
        }
    }
    let at = cron::upcoming(&records.db, &p.org_id, &p.cron, &p.zone, from, 1).await?;
    let Some(at) = at.first().copied() else {
        return Ok(None);
    };
    if !p.ends_on.is_empty() {
        let day = cron::local(&records.db, &p.org_id, at, &p.zone).await?;
        if day.get(..10).unwrap_or_default() > p.ends_on.as_str() {
            return Ok(None);
        }
    }
    Ok(Some(at))
}

pub async fn preview(records: &Records, org: &str, text: &str, zone: &str) -> ApiResult<Value> {
    let next = cron::upcoming(&records.db, org, text, zone, now(), 5)
        .await
        .map_err(ApiError::bad_request)?;
    let mut items = Vec::new();
    for at in next {
        let local = cron::local(&records.db, org, at, zone)
            .await
            .map_err(ApiError::bad_request)?;
        items.push(json!({ "at": iso(at), "local": local }));
    }
    Ok(json!({ "next": items }))
}

pub async fn list(records: &Records, org: &str) -> ApiResult<Value> {
    let all: Vec<Plan> = store::of(records)
        .schedules()
        .find(doc! { "orgId": org })
        .sort(doc! { "enabled": -1, "nextAt": 1 })
        .limit(500)
        .await?
        .try_collect()
        .await?;
    Ok(json!({ "items": all.iter().map(Plan::json).collect::<Vec<_>>() }))
}

async fn find(records: &Records, org: &str, id: &str) -> ApiResult<Plan> {
    store::of(records)
        .schedules()
        .find_one(doc! { "_id": id, "orgId": org })
        .await?
        .ok_or_else(|| ApiError::not_found("This schedule does not exist."))
}

/// Saves a schedule (a new one when `id` is None), checked: the workflow is live and takes these inputs.
pub async fn save(
    records: &Records,
    org: &str,
    id: Option<&str>,
    w: Wanted,
    by: &str,
) -> ApiResult<Value> {
    let old = match id {
        Some(id) => Some(find(records, org, id).await?),
        None => None,
    };
    let mut wrong = BTreeMap::new();
    let name = w.name.trim();
    if name.is_empty() {
        wrong.insert("name".to_owned(), "Give it a name.".to_owned());
    }
    if let Err(e) = cron::parse(&w.cron) {
        wrong.insert("cron".into(), e);
    }
    if let Err(e) = cron::local(&records.db, org, now(), &w.zone).await {
        wrong.insert("zone".into(), e);
    }
    for (key, day) in [("startsOn", &w.starts_on), ("endsOn", &w.ends_on)] {
        if !day.is_empty() && parse_date(day).is_none() {
            wrong.insert(key.into(), "Enter a date (YYYY-MM-DD).".into());
        }
    }
    if !w.ends_on.is_empty() && w.ends_on < w.starts_on {
        wrong.insert("endsOn".into(), "The last day is before the first.".into());
    }
    if w.max_runs < 0 {
        wrong.insert("maxRuns".into(), "This cannot be below 0.".into());
    }
    let live = runs::live(records, org, &w.workflow).await?;
    if live.is_none() {
        wrong.insert("workflow".into(), "Pick a workflow that is live.".into());
    }
    if !wrong.is_empty() {
        return Err(ApiError::invalid(wrong));
    }
    if let Some(live) = &live {
        let run = runs::of_live(records, live).await?;
        runs::inputs(&run.drawing, &w.inputs)?;
    }
    let mut plan = Plan {
        id: old.as_ref().map_or_else(new_id, |o| o.id.clone()),
        org_id: org.to_owned(),
        workflow: w.workflow,
        name: short(name, 200),
        cron: w.cron.split_whitespace().collect::<Vec<_>>().join(" "),
        zone: w.zone,
        inputs: w.inputs,
        starts_on: w.starts_on,
        ends_on: w.ends_on,
        max_runs: w.max_runs,
        runs: old.as_ref().map_or(0, |o| o.runs),
        enabled: w.enabled,
        next_at: None,
        last_at: old.as_ref().and_then(|o| o.last_at),
        last_run: old.as_ref().map(|o| o.last_run.clone()).unwrap_or_default(),
        note: String::new(),
        by: by.to_owned(),
        version: w.version + 1,
        updated_at: now(),
    };
    if plan.enabled {
        plan.next_at = next_at(records, &plan, now())
            .await
            .map_err(ApiError::bad_request)?;
        if plan.next_at.is_none() {
            plan.enabled = false;
            plan.note = "There is no next time.".into();
        }
    }
    let table = store::of(records).schedules();
    let Some(old) = old else {
        table.insert_one(&plan).await?;
        return Ok(plan.json());
    };
    let done = table
        .replace_one(
            doc! { "_id": &plan.id, "orgId": org, "version": w.version },
            &plan,
        )
        .await?;
    if done.matched_count == 0 {
        return Err(ApiError::conflict(old.json()));
    }
    Ok(plan.json())
}

pub async fn remove(records: &Records, org: &str, id: &str) -> ApiResult<Value> {
    let plan = find(records, org, id).await?;
    store::of(records)
        .schedules()
        .delete_one(doc! { "_id": id, "orgId": org })
        .await?;
    Ok(plan.json())
}

/// Starts everything that is due.
pub async fn tick(records: &Records) -> ApiResult<()> {
    let due: Vec<Plan> = store::of(records)
        .schedules()
        .find(doc! { "enabled": true, "nextAt": { "$lte": now() } })
        .limit(200)
        .await?
        .try_collect()
        .await?;
    for plan in due {
        start(records, plan).await?;
    }
    Ok(())
}

async fn start(records: &Records, mut plan: Plan) -> ApiResult<()> {
    let was = plan.next_at;
    let late = was.is_some_and(|t| t < later(-LATE_SECONDS));
    let started = if late {
        Err(busy("Skipped: the portal was not running at that time."))
    } else {
        run(records, &plan).await
    };
    match started {
        Ok(run) => {
            plan.runs += 1;
            plan.last_run = run.id;
            plan.last_at = Some(now());
            plan.note = String::new();
        }
        Err(e) if e.status.is_server_error() => return Err(e),
        Err(e) => plan.note = short(&runs::with_fields(&e).message, 300),
    }
    match next_at(records, &plan, now()).await {
        Ok(at) => plan.next_at = at,
        Err(why) => {
            plan.next_at = None;
            plan.note = why;
        }
    }
    plan.enabled = plan.next_at.is_some();
    if !plan.enabled && plan.note.is_empty() {
        plan.note = "Finished: there is no next time.".into();
    }
    // A change by a person in the meantime wins.
    store::of(records)
        .schedules()
        .replace_one(
            doc! { "_id": &plan.id, "orgId": &plan.org_id, "version": plan.version, "nextAt": was },
            &plan,
        )
        .await?;
    Ok(())
}

async fn run(records: &Records, plan: &Plan) -> ApiResult<Run> {
    let live = runs::live(records, &plan.org_id, &plan.workflow)
        .await?
        .ok_or_else(|| busy("Skipped: the workflow is not live."))?;
    let base = runs::of_live(records, &live).await?;
    let at = plan.next_at.map(iso).unwrap_or_default();
    let run = Run {
        inputs: runs::inputs(&base.drawing, &plan.inputs)?,
        trigger: "schedule".into(),
        trigger_label: plan.name.clone(),
        dedupe: Some(format!("{}|{at}", plan.id)),
        ..base
    };
    runs::begin(records, run).await
}
