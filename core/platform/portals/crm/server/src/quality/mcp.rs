//! The lead-quality MCP tools: the scoring model (read, draft, publish, discard, change log), each lead's quality
//! (details, history, diagnostics, evidence, recalculate, reverify, preview), search by quality, bulk recalculation
//! and the analytics. Reads answer what the pages show; writes need a reason; publishing and discarding the draft
//! also need `confirm: true`. The engine adds `get_job_status` and `cancel_job` (confirmed) for the jobs started here.

use crate::Crm;
use crate::quality::engine::{self, Decision, Run};
use crate::quality::events::{self, Trigger, Via};
use crate::quality::providers::Outside;
use crate::quality::routes::{decide_as, reverify_as, validate_json};
use crate::quality::search::{self, Search};
use crate::quality::{analytics, model, preview, recalc};
use portal_engine::mcp::{McpTool, ToolCall};
use schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ModelArgs {
    /// The lead type whose own model is meant; leave out for the shared one.
    #[serde(default)]
    pub lead_type: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ShareArgs {
    /// The lead type that goes back to the shared model.
    pub lead_type: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ChangeLogArgs {
    /// The lead type whose own model is meant; leave out for the shared one.
    #[serde(default)]
    pub lead_type: Option<String>,
    /// How many, 1 to 200 (default 50).
    #[serde(default)]
    pub limit: Option<i64>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ValidateArgs {
    /// The model: `{ criteria: [{ key, name, weightage, enabled, mandatory, autoCheck, threshold, guidance,
    /// subCriteria: [{ key, name, points, mandatory, autoCheck, threshold, guidance }] }], minQualificationScore,
    /// bands: [{ key, label, min, tone }] }`.
    pub config: Value,
    /// draft (may be short of 100%) or publish (exactly 100%). Default draft.
    #[serde(default)]
    pub mode: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct DraftArgs {
    /// The lead type whose own model is meant; leave out for the shared one.
    #[serde(default)]
    pub lead_type: Option<String>,
    /// The whole model (see validate_lead_quality_model).
    pub config: Value,
    /// The draft's revision as read; a stale one is refused. Leave out to start a draft.
    #[serde(default)]
    pub revision: Option<i64>,
    /// What changed, at most 300 characters.
    #[serde(default)]
    pub change_note: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct VersionArgs {
    /// The lead type whose own model is meant; leave out for the shared one.
    #[serde(default)]
    pub lead_type: Option<String>,
    /// The version to copy into the draft.
    pub version: i64,
    /// The version is one of the shared model's (how a lead type's first own model starts).
    #[serde(default)]
    pub shared: bool,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct PublishArgs {
    /// The lead type whose own model is meant; leave out for the shared one.
    #[serde(default)]
    pub lead_type: Option<String>,
    /// The draft's revision as read; a stale one is refused.
    #[serde(default)]
    pub revision: Option<i64>,
    /// What changed (default: the draft's note).
    #[serde(default)]
    pub change_note: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct AnalyticsArgs {
    /// One lead type (leave out for all).
    #[serde(default)]
    pub lead_type: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct LeadArgs {
    /// The lead's id.
    pub lead_id: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct HistoryArgs {
    /// The lead's id.
    pub lead_id: String,
    /// How many events, 1 to 200 (default 50).
    #[serde(default)]
    pub limit: Option<i64>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct PreviewArgs {
    /// One lead; leave out to preview many.
    #[serde(default)]
    pub lead_id: Option<String>,
    /// Many leads: how many (newest first), 1 to 300 (default 100).
    #[serde(default)]
    pub limit: Option<usize>,
    /// Use the draft model instead of the published one.
    #[serde(default)]
    pub use_draft: bool,
    /// Many leads: only those this lead type's own model scores (with use_draft: by its draft).
    #[serde(default)]
    pub lead_type: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct VerifyArgs {
    /// The lead's id.
    pub lead_id: String,
    /// 1 to 50 decisions. verified needs evidence (3+ characters) and, from an agent, the public source link;
    /// failed needs the reason; pending clears a decision.
    pub decisions: Vec<Decision>,
    /// Also run the checks that call out (website, maps listing, social profile).
    #[serde(default)]
    pub run_external_checks: bool,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ScoreArgs {
    /// The lead's id.
    pub lead_id: String,
    /// Also run the checks that call out (website, maps listing, social profile).
    #[serde(default)]
    pub run_external_checks: bool,
    /// Also check the email's mail server live.
    #[serde(default)]
    pub deep: bool,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct RecalcArgs {
    /// Only these leads (at most 500); leave out for every lead.
    #[serde(default)]
    pub lead_ids: Vec<String>,
    /// Also run the checks that call out (slower: 5 leads a step).
    #[serde(default)]
    pub external: bool,
    /// Also check mail servers live.
    #[serde(default)]
    pub deep: bool,
    /// Only leads without a score yet.
    #[serde(default)]
    pub only_unscored: bool,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ReverifyArgs {
    /// The lead's id.
    pub lead_id: String,
    /// Deep verification: also check the mail servers live.
    #[serde(default)]
    pub deep: bool,
}

fn by(call: &ToolCall) -> String {
    call.actor.email.clone()
}

async fn score_lead(
    crm: &Crm,
    call: &ToolCall,
    a: ScoreArgs,
) -> portal_engine::error::ApiResult<Value> {
    let l = engine::lead(&call.state.records, &call.org, &a.lead_id).await?;
    let outside = Outside::when(
        a.run_external_checks || a.deep,
        crm,
        &call.state.records,
        &call.org,
    )
    .await;
    let who = by(call);
    let mut run = Run::new(Trigger::Recalculate, Via::Mcp, &who);
    run.outside = outside.as_ref();
    run.deep = a.deep;
    Ok(engine::score(&call.state.records, &call.org, &l, run)
        .await?
        .json())
}

async fn preview_any(call: &ToolCall, a: PreviewArgs) -> portal_engine::error::ApiResult<Value> {
    match a.lead_id {
        Some(id) => {
            let l = engine::lead(&call.state.records, &call.org, &id).await?;
            preview::lead(&call.state.records, &call.org, &l, a.use_draft).await
        }
        None => {
            let scope =
                model::scope_of(&call.state.records, &call.org, a.lead_type.as_deref()).await?;
            preview::bulk(
                &call.state.records,
                &call.org,
                scope.as_deref(),
                a.limit,
                a.use_draft,
            )
            .await
        }
    }
}

async fn lead_quality(
    call: &ToolCall,
    id: &str,
    limit: Option<i64>,
) -> portal_engine::error::ApiResult<Value> {
    let l = engine::lead(&call.state.records, &call.org, id).await?;
    let mut v = engine::details(&call.state.records, &call.org, &l).await?;
    v["history"] = json!(events::of_lead(&call.state.records.db, &call.org, id, limit).await?);
    Ok(v)
}

#[allow(clippy::too_many_lines)]
pub fn tools(crm: Arc<Crm>) -> Vec<McpTool> {
    let c2 = crm.clone();
    let c3 = crm.clone();
    let c4 = crm.clone();
    let c5 = crm;
    vec![
        // ---- The scoring model ----
        McpTool::read(
            "get_lead_quality_settings",
            "A lead quality score model: the published version leads are scored with, the draft (if any), every \
             version, the automatic checks and which take a threshold, and the limits. Without lead_type the shared \
             model; leadTypes says which types have their own (a type without one shows the shared model, own false).",
            |call: ToolCall, a: ModelArgs| async move {
                let scope = model::scope_of(&call.state.records, &call.org, a.lead_type.as_deref()).await?;
                model::settings(&call.state.records, &call.org, scope.as_deref(), true).await
            },
        ),
        McpTool::read(
            "list_lead_quality_versions",
            "Every version of a lead quality score model (the shared one, or a lead type's own), newest first: status (draft, published, archived), \
             weightage total, who published it and when, and the change note.",
            |call: ToolCall, a: ModelArgs| async move {
                let scope = model::scope_of(&call.state.records, &call.org, a.lead_type.as_deref()).await?;
                let v: Vec<Value> = model::versions(&call.state.records.db, &call.org, scope.as_deref()).await?.iter().map(model::view).collect();
                Ok(json!({ "versions": v }))
            },
        ),
        McpTool::read(
            "get_lead_quality_change_log",
            "A scoring model's change log, newest first: drafts saved, versions published, drafts discarded and a lead \
             type going back to the shared model, with who, when, through what (manual or mcp) and the note.",
            |call: ToolCall, a: ChangeLogArgs| async move {
                let scope = model::scope_of(&call.state.records, &call.org, a.lead_type.as_deref()).await?;
                Ok(json!({ "events": events::change_log(&call.state.records.db, &call.org, scope.as_deref(), a.limit).await? }))
            },
        ),
        McpTool::read(
            "validate_lead_quality_model",
            "Checks a scoring model without saving it: answers every issue (path, code, message) and the weightage total.",
            |_call: ToolCall, a: ValidateArgs| async move { Ok(validate_json(&a.config, &a.mode)) },
        ),
        McpTool::write(
            "save_lead_quality_draft",
            "Saves the scoring model's draft (it may be short of 100%, never over). Read get_lead_quality_settings first \
             and pass the draft's revision; a stale one is refused.",
            |call: ToolCall, a: DraftArgs| async move {
                let scope = model::scope_of(&call.state.records, &call.org, a.lead_type.as_deref()).await?;
                model::save_draft(&call.state.records.db, &call.org, scope.as_deref(), &a.config, a.revision, &a.change_note, &by(&call), Via::Mcp).await
            },
        ),
        McpTool::write(
            "start_lead_quality_draft_from_version",
            "Copies any version of the scoring model into the draft (noted \"Started from version N\"). To give a lead \
             type its own model, pass lead_type with shared true and the shared model's version, change the draft, \
             then publish it.",
            |call: ToolCall, a: VersionArgs| async move {
                let scope = model::scope_of(&call.state.records, &call.org, a.lead_type.as_deref()).await?;
                model::draft_from_version(&call.state.records.db, &call.org, scope.as_deref(), a.version, a.shared, &by(&call), Via::Mcp).await
            },
        ),
        McpTool::write(
            "publish_lead_quality_model",
            "Publishes the draft (its weightage must add up to exactly 100). The version before it is archived and every \
             lead the model covers is scored again in a background job (recalculationJobId; follow it with get_job_status). Show the user \
             the change first.",
            |call: ToolCall, a: PublishArgs| async move {
                let scope = model::scope_of(&call.state.records, &call.org, a.lead_type.as_deref()).await?;
                model::publish(&call.state.records, &call.org, scope.as_deref(), a.revision, a.change_note.as_deref(), &by(&call), Via::Mcp).await
            },
        )
        .confirmed(),
        McpTool::write(
            "discard_lead_quality_draft",
            "Deletes the scoring model's draft; the published version stays in use. Ask the user first.",
            |call: ToolCall, a: ModelArgs| async move {
                let scope = model::scope_of(&call.state.records, &call.org, a.lead_type.as_deref()).await?;
                model::discard(&call.state.records.db, &call.org, scope.as_deref(), &by(&call), Via::Mcp).await
            },
        )
        .confirmed(),
        McpTool::write(
            "share_lead_quality_model",
            "Sends a lead type back to the shared scoring model: its own draft is deleted, its published version archived \
             (it can be restored), and its leads scored again in a background job. Ask the user first.",
            |call: ToolCall, a: ShareArgs| async move {
                let scope = model::scope_of(&call.state.records, &call.org, Some(&a.lead_type)).await?;
                model::share(&call.state.records, &call.org, scope.as_deref(), &by(&call), Via::Mcp).await
            },
        )
        .confirmed(),
        // ---- Analytics and many leads ----
        McpTool::read(
            "get_lead_quality_analytics",
            "Lead quality analytics, the same figures as the page: totals, qualification, failed-gate leads, pending items, \
             score distribution, classifications, the 12-week trend, top leads, cities, conversion by classification, \
             research vs manual, missing evidence, duplicate leads and the research queue. A null figure means no data.",
            |call: ToolCall, a: AnalyticsArgs| async move {
                analytics::load(&call.state.records, &call.org, a.lead_type.as_deref().filter(|t| !t.is_empty())).await
            },
        ),
        McpTool::read(
            "search_crm_leads",
            "Finds leads by quality: lead types, words, city, score range, classification, qualification, verification, \
             failed gates or not scored yet; sorted score-desc (default), score-asc or newest; pages of at most 100.",
            |call: ToolCall, a: Search| async move { search::search(&call.state.records, &call.org, &a).await },
        ),
        McpTool::write(
            "recalculate_lead_scores",
            "Starts a background job that scores leads again (every lead, or up to 500 lead_ids; external and deep run the \
             checks that call out). Answers job_id and total; follow it with get_job_status, stop it with cancel_job.",
            |call: ToolCall, a: RecalcArgs| {
                async move {
                    let p = recalc::Params {
                        trigger: "recalculate".into(),
                        ids: a.lead_ids,
                        external: a.external,
                        deep: a.deep,
                        only_unscored: a.only_unscored,
                        via: "mcp".into(),
                        ..recalc::Params::default()
                    };
                    Ok(json!(recalc::start(&call.state.records, &call.org, &by(&call), p, "Recalculate lead quality scores").await?))
                }
            },
        ),
        McpTool::read(
            "preview_lead_quality_recalculation",
            "What a recheck would change, saving nothing and calling nothing outside: one lead (lead_id) item by item, or \
             many (limit, default 100, at most 300) with higher/lower/unchanged, newly and no longer qualified, averages \
             and the top 20 changes. use_draft previews the draft model.",
            |call: ToolCall, a: PreviewArgs| async move { preview_any(&call, a).await },
        ),
        // ---- One lead ----
        McpTool::read(
            "get_lead_quality_details",
            "One lead's quality: score, classification, qualification, gates, breakdown by criterion and item with its \
             evidence and provenance, whether it is stale (scored with an older model), completeness, diagnostics and \
             findings. The item keys are what verify_lead_evidence takes.",
            |call: ToolCall, a: LeadArgs| async move {
                let l = engine::lead(&call.state.records, &call.org, &a.lead_id).await?;
                engine::details(&call.state.records, &call.org, &l).await
            },
        ),
        McpTool::read(
            "get_lead_quality_history",
            "One lead's quality events, newest first: scores (with trigger, before, after), evidence decisions.",
            |call: ToolCall, a: HistoryArgs| async move {
                engine::lead(&call.state.records, &call.org, &a.lead_id).await?;
                Ok(json!({ "events": events::of_lead(&call.state.records.db, &call.org, &a.lead_id, a.limit).await? }))
            },
        ),
        McpTool::read(
            "get_lead_verification_diagnostics",
            "Why checks could not decide items of a lead, split into API trouble (the provider's fault, never counted \
             against the lead) and evidence problems. Read it before reverifying.",
            |call: ToolCall, a: LeadArgs| async move {
                let l = engine::lead(&call.state.records, &call.org, &a.lead_id).await?;
                engine::diagnostics(&call.state.records, &call.org, &l).await
            },
        ),
        McpTool::write(
            "verify_lead_evidence",
            "Records 1 to 50 evidence decisions on a lead and scores it again. Only record what you verified from a public \
             source: verified needs the evidence and the source link, failed needs the reason. A person's earlier \
             decision is replaced only by yours on the same item.",
            move |call: ToolCall, a: VerifyArgs| {
                let crm = c2.clone();
                async move {
                    decide_as(&crm, &call.state, &call.org, &a.lead_id, &a.decisions, a.run_external_checks, &by(&call), Via::Mcp).await
                }
            },
        ),
        McpTool::write(
            "calculate_lead_quality_score",
            "Scores one lead now with the published model (run_external_checks and deep also call the outside checks).",
            move |call: ToolCall, a: ScoreArgs| {
                let crm = c3.clone();
                async move { score_lead(&crm, &call, a).await }
            },
        ),
        // ---- The lead page's Quality tab ----
        McpTool::read(
            "crm_lead_quality",
            "Everything the lead's Quality tab shows: summary, gates, breakdown, items with evidence, diagnostics, \
             findings and the latest 50 history events.",
            |call: ToolCall, a: LeadArgs| async move { lead_quality(&call, &a.lead_id, None).await },
        ),
        McpTool::write(
            "crm_recalculate_lead_quality",
            "The Quality tab's Recalculate: scores the lead again (run_external_checks: also the outside checks).",
            move |call: ToolCall, a: ScoreArgs| {
                let crm = c4.clone();
                async move { score_lead(&crm, &call, a).await }
            },
        ),
        McpTool::read(
            "crm_preview_lead_quality",
            "The Quality tab's Preview changes: what a recheck of the lead would change, saving nothing.",
            |call: ToolCall, a: PreviewArgs| async move {
                if a.lead_id.is_none() {
                    return Err(portal_engine::error::ApiError::bad_request("Give the lead_id to preview."));
                }
                preview_any(&call, a).await
            },
        ),
        McpTool::write(
            "crm_record_evidence",
            "The Quality tab's Record evidence: 1 to 50 decisions on the lead's items (same rules as verify_lead_evidence).",
            move |call: ToolCall, a: VerifyArgs| {
                let crm = c5.clone();
                async move {
                    decide_as(&crm, &call.state, &call.org, &a.lead_id, &a.decisions, a.run_external_checks, &by(&call), Via::Mcp).await
                }
            },
        ),
        McpTool::write(
            "crm_reverify_lead",
            "The Quality tab's Reverify (deep: Deep verification): starts a job that checks the lead with the outside \
             providers again. Answers job_id; follow it with get_job_status.",
            |call: ToolCall, a: ReverifyArgs| async move { reverify_as(&call.state, &call.org, &a.lead_id, a.deep, &by(&call), "mcp").await },
        ),
    ]
}
