//! The recalculation job (`lead-quality-recalc`): rescores leads in batches of 25 (5 when the outside checks run),
//! from a cursor, up to the last lead id that existed when it started, keeping the first 20 failures. Started by a
//! publish, by "recalculate scores" (all leads, or up to 500 chosen ones) and by a lead's deep verification.

use crate::Crm;
use crate::quality::engine::{self, Run};
use crate::quality::events::{Trigger, Via};
use crate::quality::providers::Outside;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::jobs::{JobCtx, JobKind, NewJob, Step};
use portal_engine::records::{RecordView, Records};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::sync::Arc;

pub const KIND: &str = "lead-quality-recalc";
pub const BATCH: usize = 25;
pub const BATCH_EXTERNAL: usize = 5;
pub const MAX_IDS: usize = 500;

/// What the job is started with (kept for a retry).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Params {
    pub trigger: String,
    /// Only these leads (at most 500); empty: every lead.
    pub ids: Vec<String>,
    /// Only leads of these types; empty: every type.
    pub types: Vec<String>,
    /// Not the leads of these types.
    pub except_types: Vec<String>,
    /// Run the checks that call out (website, maps, social).
    pub external: bool,
    /// Also check email servers live.
    pub deep: bool,
    /// Only leads without a score yet.
    pub only_unscored: bool,
    /// The last lead id when the job started; leads made later are scored on save anyway.
    pub max_id: String,
    pub via: String,
}

/// What `start` answers.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Started {
    pub job_id: Option<String>,
    pub total: u64,
}

async fn targets(records: &Records, org: &str, p: &Params) -> ApiResult<Vec<RecordView>> {
    let mut all: Vec<RecordView> = records
        .all(org, "leads", &Map::new())
        .await?
        .into_iter()
        .filter(|r| r.deleted_at.is_none())
        .collect();
    if !p.ids.is_empty() {
        all.retain(|r| p.ids.contains(&r.id));
    }
    if !p.types.is_empty() || !p.except_types.is_empty() {
        all.retain(|r| {
            let t = engine::lead_type(r);
            (p.types.is_empty() || p.types.contains(&t)) && !p.except_types.contains(&t)
        });
    }
    if p.only_unscored {
        let scored = engine::summaries(&records.db, org).await?;
        all.retain(|r| !scored.get(&r.id).is_some_and(engine::Record::scored));
    }
    if !p.max_id.is_empty() {
        all.retain(|r| r.id <= p.max_id);
    }
    all.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(all)
}

/// Starts the job when there is something to score; `job_id` is None when there is not.
pub async fn start(
    records: &Records,
    org: &str,
    by: &str,
    mut p: Params,
    label: &str,
) -> ApiResult<Started> {
    if p.ids.len() > MAX_IDS {
        return Err(ApiError::bad_request(format!(
            "Recalculate at most {MAX_IDS} leads at a time."
        )));
    }
    p.ids.sort();
    p.ids.dedup();
    let leads = targets(records, org, &p).await?;
    let total = leads.len() as u64;
    if total == 0 {
        return Ok(Started {
            job_id: None,
            total: 0,
        });
    }
    p.max_id = leads.last().map(|l| l.id.clone()).unwrap_or_default();
    if p.trigger.is_empty() {
        p.trigger = "recalculate".into();
    }
    let job = records
        .jobs()
        .start(
            org,
            NewJob::new(KIND, label, by)
                .params(serde_json::to_value(&p).map_err(|e| ApiError::internal(&e))?)
                .url("/quality")
                .total(total),
        )
        .await?;
    Ok(Started {
        job_id: Some(job.id),
        total,
    })
}

pub fn kind(crm: Arc<Crm>) -> JobKind {
    JobKind::new(KIND, move |ctx| step(crm.clone(), ctx)).shared()
}

async fn step(crm: Arc<Crm>, ctx: JobCtx) -> Result<Step, String> {
    let p: Params = serde_json::from_value(ctx.params.clone()).unwrap_or_default();
    let after = ctx
        .cursor
        .as_ref()
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned();
    let leads = targets(&ctx.records, &ctx.org, &p)
        .await
        .map_err(|e| e.message)?;
    let batch = if p.external || p.deep {
        BATCH_EXTERNAL
    } else {
        BATCH
    };
    let todo: Vec<&RecordView> = leads.iter().filter(|l| l.id > after).take(batch).collect();
    let trigger = Trigger::parse(&p.trigger).unwrap_or(Trigger::Recalculate);
    let via = match p.via.as_str() {
        "mcp" => Via::Mcp,
        "manual" => Via::Manual,
        "ai" => Via::Ai,
        _ => Via::System,
    };
    let outside = Outside::when(p.external || p.deep, &crm, &ctx.records, &ctx.org).await;
    let mut ok = 0;
    let mut failures: Vec<(String, String)> = Vec::new();
    let mut last = after.clone();
    for l in &todo {
        if ctx.cancelled().await {
            return Ok(Step::done()
                .succeeded(ok)
                .result(json!({ "cancelled": true })));
        }
        let mut run = Run::new(trigger, via, &ctx.started_by);
        run.outside = outside.as_ref();
        run.deep = p.deep;
        match engine::score(&ctx.records, &ctx.org, l, run).await {
            Ok(_) => ok += 1,
            Err(e) => failures.push((l.id.clone(), e.message)),
        }
        last.clone_from(&l.id);
    }
    let more = leads.iter().any(|l| l.id > last);
    let mut next = if more {
        Step::more(json!(last))
    } else {
        Step::done().result(json!({ "leads": leads.len() }))
    };
    for (item, error) in failures {
        next = next.failure(item, error);
    }
    Ok(next.succeeded(ok))
}
