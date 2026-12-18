//! The CRM home dashboard, the leads dashboard and the leads funnel read on the server (Duncit computes the home
//! dashboard in the browser; dashapp does not), with the funnel's AI insights (prompt `crm.lead_funnel.insights`).
//!
//! Routes under `/api/o/{org}/crm/…` (any member of the organization):
//! `GET home?range=&from=&to=&utcOffset=`, `GET leads-dashboard?type=&from=&to=&source=&city=&assignee=&priority=&utcOffset=`,
//! `GET leads-funnel?…` (the same filters without priority), `POST leads-funnel/insights` (the filters as JSON).

use crate::data::lead_types;
use crate::leads::insights::{self, DashboardCtx, LeadFilter, RawInsight};
use crate::leads::service;
use crate::rules::{LeadFacts, text};
use crate::store;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use portal_engine::ai::{AiAsk, PromptDef};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::records::Records;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashMap;

pub const INSIGHTS_PROMPT: &str = "crm.lead_funnel.insights";

type Res = ApiResult<Json<Value>>;

pub fn prompts() -> Vec<PromptDef> {
    vec![
        PromptDef::system(
            INSIGHTS_PROMPT,
            "CRM lead funnel insights",
            &[
                "You are a sales-operations analyst for a CRM. The CRM tracks leads (the people and businesses a team wants to win) through stages.",
                "It is now {{now}}. The funnel covers: {{scope}}.",
                "Use ONLY the numbers below. Never invent counts, names, causes or dates. Rates are fractions from 0 to 1. A stage with few leads (under 5 arriving) is not evidence of anything: say so instead of drawing conclusions.",
                "Return strict JSON only: { \"summary\": string, \"bottleneck\": string | null, \"actions\": [{ \"title\": string, \"detail\": string, \"stage\": string | null, \"priority\": \"HIGH\" | \"MEDIUM\" | \"LOW\" }], \"risks\": string[] }.",
                "\"summary\": two or three plain sentences on how the funnel is doing. \"bottleneck\": the name of the stage where most leads are lost, exactly as written in the numbers, or null when the data is too thin.",
                "\"actions\": two to five specific things the team can do this week, each tied to a stage name from the numbers when it is about one stage (stale leads to chase, a step with a low conversion, a stage where leads wait too long). \"risks\": up to three short warnings, or an empty list.",
                "Plain text only in every string: no markdown, no HTML.",
                "",
                "{{funnel}}",
            ]
            .join("\n"),
        )
        .describe("Reads one leads funnel (stage counts, conversions, days in stage, stale and lost leads) and returns a summary, the bottleneck and concrete next actions (Leads funnel › AI insights).")
        .require(&["scope", "now", "funnel"]),
    ]
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/crm/home", get(home_route))
        .route("/o/{org}/crm/leads-dashboard", get(dashboard_route))
        .route("/o/{org}/crm/leads-funnel", get(funnel_route))
        .route("/o/{org}/crm/leads-funnel/insights", post(insights_route))
}

fn invalid(e: insights::Errors) -> ApiError {
    ApiError::invalid(e)
}

/// Every lead as the reports read it (the status is the pipeline stage).
pub async fn facts(records: &Records, org: &str) -> ApiResult<Vec<LeadFacts>> {
    Ok(
        service::every_lead(records, org, insights::MAX_FUNNEL_LEADS + 1)
            .await?
            .iter()
            .map(|l| {
                let mut f = LeadFacts::of(&l.id, &l.values, &l.created_at);
                f.stage = text(&l.values, "pipelineStage").unwrap_or_default();
                f
            })
            .collect(),
    )
}

fn scope_label(records: &Records, org: &str, f: &LeadFilter) -> Option<String> {
    let t = f.lead_type.trim();
    (!t.is_empty()).then(|| {
        lead_types(records, org)
            .into_iter()
            .find(|(v, _)| v == t)
            .map_or_else(|| t.to_owned(), |(_, l)| l)
    })
}

/// The home dashboard for a range (today, week, month, year, all, custom with from/to).
pub async fn home(
    records: &Records,
    org: &str,
    range: &str,
    from: &str,
    to: &str,
    offset: Option<i32>,
) -> ApiResult<Value> {
    let offset = offset.unwrap_or(portal_engine::ai::DEFAULT_OFFSET);
    let now = store::now_ms();
    let window = insights::range_window(range, from, to, now, offset).map_err(invalid)?;
    let all = facts(records, org).await?;
    let picked: Vec<&LeadFacts> = all.iter().filter(|l| window.holds(l.created_ms)).collect();
    let stage_list = store::pipelines_of(&records.db, org).await?.merged();
    let mut v = insights::home(&picked, &stage_list, &lead_types(records, org));
    v["range"] = json!(if range.is_empty() { "all" } else { range });
    v["from"] = json!(window.from.map(insights::iso));
    v["to"] = json!(window.to.map(insights::iso));
    v["generatedAt"] = json!(insights::iso(now));
    Ok(v)
}

/// The leads dashboard for the filters.
pub async fn dashboard(records: &Records, org: &str, f: &LeadFilter) -> ApiResult<Value> {
    let window = f.window().map_err(invalid)?;
    let all = facts(records, org).await?;
    let picked: Vec<&LeadFacts> = all
        .iter()
        .filter(|l| window.holds(l.created_ms) && f.picks(l))
        .collect();
    let pipelines = store::pipelines_of(&records.db, org).await?;
    let stage_list = match f.lead_type.trim() {
        "" => pipelines.merged(),
        t => pipelines.of(t).to_vec(),
    };
    let mut types = lead_types(records, org);
    if !f.lead_type.trim().is_empty() {
        types.retain(|(v, _)| v == f.lead_type.trim());
    }
    let emails: Vec<String> = picked
        .iter()
        .filter(|l| !l.assignee.is_empty())
        .map(|l| l.assignee.to_lowercase())
        .collect::<std::collections::BTreeSet<_>>()
        .into_iter()
        .collect();
    let mut names: HashMap<String, String> = HashMap::new();
    for chunk in emails.chunks(50) {
        for s in records.staff().search(org, None, chunk, 50).await? {
            names.insert(s.email.to_lowercase(), s.name.clone());
        }
    }
    let replied = if f.counts_whatsapp() {
        Some(crate::leads::broadcasts::replied_leads(records, org).await?)
    } else {
        None
    };
    let now = store::now_ms();
    let ctx = DashboardCtx {
        stages: &stage_list,
        types: &types,
        names: &names,
        now_ms: now,
        offset: f.offset(),
        window,
        replied: replied.as_ref(),
    };
    let mut v = insights::leads_dashboard(&picked, &ctx);
    v["entityType"] = json!(Some(f.lead_type.trim()).filter(|t| !t.is_empty()));
    v["generatedAt"] = json!(insights::iso(now));
    Ok(v)
}

/// The leads funnel for the filters: `{ funnel, stages, byType, truncated, maxLeads, generatedAt, entityType }`.
pub async fn funnel(records: &Records, org: &str, f: &LeadFilter) -> ApiResult<Value> {
    let (report, _) = funnel_parts(records, org, f).await?;
    Ok(report)
}

async fn funnel_parts(
    records: &Records,
    org: &str,
    f: &LeadFilter,
) -> ApiResult<(Value, crate::stages::Funnel)> {
    let window = f.window().map_err(invalid)?;
    let f = LeadFilter {
        priority: String::new(),
        ..f.clone()
    };
    let all = facts(records, org).await?;
    let picked: Vec<&LeadFacts> = all
        .iter()
        .filter(|l| window.holds(l.created_ms) && f.picks(l))
        .collect();
    let pipelines = store::pipelines_of(&records.db, org).await?;
    let history = store::history(&records.db, org, None).await?;
    let mut types = lead_types(records, org);
    if !f.lead_type.trim().is_empty() {
        types.retain(|(v, _)| v == f.lead_type.trim());
    }
    let (report, mut extra) =
        insights::funnel_report(&picked, &pipelines, &history, &types, store::now_ms());
    extra["funnel"] = serde_json::to_value(&report).map_err(|e| ApiError::internal(&e))?;
    extra["stages"] = json!(match f.lead_type.trim() {
        "" => pipelines.merged(),
        t => pipelines.of(t).to_vec(),
    });
    extra["entityType"] = json!(Some(f.lead_type.trim()).filter(|t| !t.is_empty()));
    Ok((extra, report))
}

/// The AI's reading of the funnel (advice, never fact): summary, bottleneck, up to 5 actions and 3 risks.
pub async fn funnel_insights(
    records: &Records,
    org: &str,
    f: &LeadFilter,
    by: &str,
) -> ApiResult<Value> {
    let (report, funnel) = funnel_parts(records, org, f).await?;
    let label = scope_label(records, org, f);
    let by_type = label.is_none().then(|| report["byType"].clone());
    let now = store::now_ms();
    let ask = AiAsk::new(INSIGHTS_PROMPT)
        .var("scope", f.scope_line(label.as_deref()))
        .var(
            "now",
            format!(
                "{} (UTC{:+}:{:02})",
                insights::iso(now + i64::from(f.offset()) * 60_000).trim_end_matches('Z'),
                f.offset() / 60,
                (f.offset() % 60).abs()
            ),
        )
        .var(
            "funnel",
            insights::funnel_context(&funnel, by_type.as_ref()),
        )
        .by(by);
    let raw: RawInsight = records.ai().ask_json(org, ask).await?;
    insights::parse_insight(&raw, &funnel, now).ok_or_else(|| {
        ApiError::new(
            StatusCode::BAD_GATEWAY,
            "The AI answer was not in the expected format. Try again.",
        )
    })
}

// ---- Routes ----

async fn member(state: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<String> {
    let (user, _) = state.org(headers, org).await?;
    Ok(user.email)
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct HomeParams {
    range: String,
    from: String,
    to: String,
    utc_offset: Option<i32>,
}

async fn home_route(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(p): Query<HomeParams>,
) -> Res {
    member(&state, &headers, &org).await?;
    Ok(Json(
        home(&state.records, &org, &p.range, &p.from, &p.to, p.utc_offset).await?,
    ))
}

async fn dashboard_route(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(f): Query<LeadFilter>,
) -> Res {
    member(&state, &headers, &org).await?;
    Ok(Json(dashboard(&state.records, &org, &f).await?))
}

async fn funnel_route(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(f): Query<LeadFilter>,
) -> Res {
    member(&state, &headers, &org).await?;
    Ok(Json(funnel(&state.records, &org, &f).await?))
}

async fn insights_route(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(f): Json<LeadFilter>,
) -> Res {
    let by = member(&state, &headers, &org).await?;
    Ok(Json(funnel_insights(&state.records, &org, &f, &by).await?))
}
