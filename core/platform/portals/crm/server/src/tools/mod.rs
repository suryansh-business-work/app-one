//! The CRM tools: the email verifier (one address, a file as a background job, the history, the badge statuses) and
//! moving leads to another lead type (the picker and the move). Any CRM member may use them.

pub mod email;
pub mod move_leads;

#[cfg(test)]
mod tests;

use crate::Crm;
use crate::data::table::{Sort, TableQuery};
use crate::quality::events::Via;
use crate::research::{table_query, who};
use axum::extract::{Extension, Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::mcp::{McpTool, ToolCall};
use portal_engine::records::Records;
use schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::Arc;

type Ext = Extension<Arc<Crm>>;
type Res = ApiResult<Json<Value>>;

pub fn router(crm: Arc<Crm>) -> Router<AppState> {
    Router::new()
        .route("/o/{org}/crm/tools/email/verify", post(verify_one))
        .route("/o/{org}/crm/tools/email/bulk", post(bulk))
        .route("/o/{org}/crm/tools/email/checks", get(history))
        .route("/o/{org}/crm/tools/email/running", get(running))
        .route("/o/{org}/crm/tools/email/statuses", post(statuses))
        .route("/o/{org}/crm/tools/move/leads", get(picker))
        .route("/o/{org}/crm/tools/move/run", post(move_run))
        .route(
            "/o/{org}/crm/tools/move/settings",
            get(get_equivalents).put(put_equivalents),
        )
        .layer(Extension(crm))
}

fn invalid(field: &str, message: &str) -> ApiError {
    ApiError {
        status: StatusCode::UNPROCESSABLE_ENTITY,
        message: message.to_owned(),
        extra: Some(("fields", json!({ field: message }))),
    }
}

/// Checks one address now and keeps it.
pub async fn verify_email(
    crm: &Crm,
    records: &Records,
    org: &str,
    by: &str,
    email: &str,
) -> ApiResult<Value> {
    let e = email.trim();
    if e.is_empty() {
        return Err(invalid("email", "Enter an email address"));
    }
    if !e.contains('@') || e.chars().count() > 254 {
        return Err(invalid("email", "Enter a valid email address"));
    }
    let c = email::check(crm, records, org, by, e).await?;
    let saved = email::record(records, org, by, &c, "single", None).await?;
    Ok(json!({ "check": email::row(&saved), "result": c }))
}

#[derive(Deserialize)]
struct VerifyBody {
    email: String,
}

async fn verify_one(
    State(state): State<AppState>,
    Extension(crm): Ext,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<VerifyBody>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    Ok(Json(
        verify_email(&crm, &state.records, &org, &w.email, &b.email).await?,
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BulkBody {
    #[serde(default)]
    file_name: String,
    data: String,
    #[serde(default)]
    url: Option<String>,
}

async fn bulk(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<BulkBody>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    Ok(Json(
        email::start_bulk(
            &state.records,
            &org,
            &w.email,
            &b.file_name,
            &b.data,
            b.url.as_deref(),
        )
        .await?,
    ))
}

async fn history(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<HashMap<String, String>>,
) -> Res {
    who(&state, &headers, &org).await?;
    Ok(Json(
        email::history(&state.records, &org, &table_query(&q)).await?,
    ))
}

async fn running(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    Ok(Json(email::running(&state.records, &org, &w.email).await?))
}

#[derive(Deserialize)]
struct StatusesBody {
    emails: Vec<String>,
}

async fn statuses(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<StatusesBody>,
) -> Res {
    who(&state, &headers, &org).await?;
    let s = crate::leads::service::email_statuses(&state.records, &org, &b.emails).await?;
    Ok(Json(json!({ "statuses": s })))
}

async fn picker(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<HashMap<String, String>>,
) -> Res {
    who(&state, &headers, &org).await?;
    let from = q.get("from").cloned().unwrap_or_default();
    let types = crate::research::service::lead_types(&state.records, &org);
    if !types.iter().any(|(v, _)| *v == from) {
        return Err(invalid("from", "Pick the lead type to move them from."));
    }
    Ok(Json(
        move_leads::picker(&state.records, &org, &from, &table_query(&q)).await?,
    ))
}

/// The MCP move: the caller's `reason` (the engine's audit reason) is also the move's reason in each lead's notes.
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct McpMoveArgs {
    /// The lead type they are now.
    pub from: String,
    /// The lead type to move them to.
    pub to: String,
    /// 1 to 100 lead ids the person picked.
    pub lead_ids: Vec<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct MoveArgs {
    /// The lead type they are now.
    pub from: String,
    /// The lead type to move them to.
    pub to: String,
    /// 1 to 100 lead ids.
    #[serde(alias = "leadIds")]
    pub lead_ids: Vec<String>,
    /// Why (at most 300 characters), kept in each lead's notes.
    #[serde(default)]
    pub reason: String,
}

/// Checks and runs a move.
pub async fn do_move(
    records: &Records,
    org: &str,
    by: &str,
    via: Via,
    a: &MoveArgs,
) -> ApiResult<Value> {
    let types = crate::research::service::lead_types(records, org);
    let input = move_leads::check_input(&a.from, &a.to, &a.lead_ids, &a.reason, &types)
        .map_err(|m| ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, m))?;
    if !records
        .offered(org, "leads", "leadType")
        .iter()
        .any(|(v, _)| *v == input.to)
    {
        return Err(ApiError::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "That lead type is switched off. Pick another one to move them to.",
        ));
    }
    move_leads::run(records, org, by, via, &input).await
}

async fn move_run(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(a): Json<MoveArgs>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    Ok(Json(
        do_move(&state.records, &org, &w.email, Via::Manual, &a).await?,
    ))
}

async fn get_equivalents(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> Res {
    who(&state, &headers, &org).await?;
    let (list, revision) = move_leads::equivalents(&state.records, &org).await?;
    Ok(Json(json!({ "equivalents": list, "revision": revision })))
}

#[derive(Deserialize)]
struct EquivalentsBody {
    equivalents: Vec<move_leads::Equivalent>,
    #[serde(default)]
    revision: i64,
}

async fn put_equivalents(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<EquivalentsBody>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    if !w.manager {
        return Err(ApiError::forbidden(
            "Only the organization's owners and admins can change CRM settings.",
        ));
    }
    Ok(Json(
        move_leads::save_equivalents(&state.records, &org, &b.equivalents, b.revision, &w.email)
            .await?,
    ))
}

// ---- MCP ----

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct EmailsArgs {
    /// Up to 200 addresses.
    pub emails: Vec<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ChecksArgs {
    /// Words in the email or who checked it.
    #[serde(default)]
    pub search: String,
    /// valid, risky, invalid or unknown (as stored; valid shows as verified).
    #[serde(default)]
    pub status: Option<String>,
    /// single or bulk.
    #[serde(default)]
    pub source: Option<String>,
    /// One bulk job's checks.
    #[serde(default)]
    pub job_id: Option<String>,
    #[serde(default)]
    pub page: Option<usize>,
    /// 1 to 100 (default 25).
    #[serde(default)]
    pub page_size: Option<usize>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct EmailArgs {
    pub email: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct BulkArgs {
    /// The file's name (.csv or .xlsx).
    pub file_name: String,
    /// The file, base64.
    pub data_base64: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct PickArgs {
    /// The lead type to list.
    pub from: String,
    /// Words in the name, city, phone or email.
    #[serde(default)]
    pub search: String,
    /// NEWEST (default), OLDEST, NAME, SCORE_DESC or SCORE_ASC.
    #[serde(default)]
    pub sort: Option<String>,
    #[serde(default)]
    pub page: Option<usize>,
    /// 1 to 100 (default 25).
    #[serde(default)]
    pub page_size: Option<usize>,
}

fn filter(field: &str, v: Option<String>) -> Option<crate::data::table::Filter> {
    v.filter(|v| !v.is_empty())
        .map(|v| crate::data::table::Filter {
            field: field.into(),
            op: "eq".into(),
            value: Some(v),
            values: None,
        })
}

#[allow(clippy::too_many_lines)]
pub fn mcp_tools(crm: Arc<Crm>) -> Vec<McpTool> {
    let c1 = crm.clone();
    vec![
        McpTool::read(
            "get_email_statuses",
            "The newest email-verifier status of up to 200 addresses (verified, risky, invalid, unknown or not-checked), \
             with when it was checked and any suggested spelling.",
            |call: ToolCall, a: EmailsArgs| async move {
                let s = crate::leads::service::email_statuses(&call.state.records, &call.org, &a.emails).await?;
                Ok(json!({ "statuses": s }))
            },
        ),
        McpTool::read(
            "list_email_checks",
            "The email verifier's history, newest first: email, status, source (single or bulk), who checked it and when, \
             and the flags. Search and filter by status, source or bulk job.",
            |call: ToolCall, a: ChecksArgs| async move {
                let q = TableQuery {
                    search: a.search,
                    page: a.page.unwrap_or(1),
                    page_size: a.page_size.unwrap_or(25),
                    sort: Some(Sort { field: "checkedAt".into(), dir: "desc".into() }),
                    filters: [filter("status", a.status.map(|s| if s == "valid" { "verified".into() } else { s })), filter("origin", a.source), filter("job", a.job_id)]
                        .into_iter()
                        .flatten()
                        .collect(),
                };
                email::history(&call.state.records, &call.org, &q).await
            },
        ),
        McpTool::write(
            "verify_email",
            "Checks one email address now (syntax, mail server, mailbox when the SMTP verifier is set up, disposable, \
             role address) and keeps the result.",
            move |call: ToolCall, a: EmailArgs| {
                let crm = c1.clone();
                async move { verify_email(&crm, &call.state.records, &call.org, &call.actor.email, &a.email).await }
            },
        ),
        McpTool::write(
            "verify_emails_bulk",
            "Checks every address in a CSV or XLSX file (base64, up to 5000 addresses) in a background job; follow it \
             with get_job_status.",
            |call: ToolCall, a: BulkArgs| async move {
                email::start_bulk(&call.state.records, &call.org, &call.actor.email, &a.file_name, &a.data_base64, None).await
            },
        ),
        McpTool::read(
            "list_crm_leads_to_move",
            "The leads of one lead type to pick from before moving them: name, area and city, stage, owner, quality score \
             and when added (no contact details).",
            |call: ToolCall, a: PickArgs| async move {
                let types = crate::research::service::lead_types(&call.state.records, &call.org);
                if !types.iter().any(|(v, _)| *v == a.from) {
                    return Err(ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, "Pick the lead type to move them from."));
                }
                let (field, dir) = match a.sort.as_deref().unwrap_or("NEWEST") {
                    "OLDEST" => ("createdAt", "asc"),
                    "NAME" => ("name", "asc"),
                    "SCORE_DESC" => ("score", "desc"),
                    "SCORE_ASC" => ("score", "asc"),
                    _ => ("createdAt", "desc"),
                };
                let q = TableQuery {
                    search: a.search,
                    page: a.page.unwrap_or(1),
                    page_size: a.page_size.unwrap_or(25).min(100),
                    sort: Some(Sort { field: field.into(), dir: dir.into() }),
                    filters: Vec::new(),
                };
                move_leads::picker(&call.state.records, &call.org, &a.from, &q).await
            },
        ),
        McpTool::write(
            "move_crm_leads",
            "Moves 1 to 100 leads the person picked from one lead type to another, only after they say yes. Answers each \
             lead's outcome (moved, skipped, failed), the reason, carried_fields (kept in its notes) and open_url.",
            |call: ToolCall, a: McpMoveArgs| async move {
                let reason: String = call.reason.clone().unwrap_or_default().chars().take(move_leads::MAX_REASON).collect();
                let a = MoveArgs { from: a.from, to: a.to, lead_ids: a.lead_ids, reason };
                let mut out = do_move(&call.state.records, &call.org, &call.actor.email, Via::Mcp, &a).await?;
                if let Some(rows) = out["rows"].as_array_mut() {
                    for r in rows {
                        r["carried_fields"] = r["carried"].clone();
                        r["open_url"] = r["openUrl"].clone();
                    }
                }
                Ok(out)
            },
        )
        .confirmed(),
    ]
}
