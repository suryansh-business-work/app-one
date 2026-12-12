//! The CRM API under `/api/o/{org}/crm/…` (behind the engine's write guard). Members of the organization use the
//! leads routes; settings and scoring models need an owner or admin.

use crate::Crm;
use crate::checks::{self, CheckInput};
use crate::quality::{self, Config, Evidence, Mode, Statuses};
use crate::rules::{self, CustomField, LeadFacts, text};
use crate::stages::{self, Stage};
use crate::{analytics, store};
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post, put};
use axum::{Extension, Json, Router};
use mongodb::bson::{self, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::records::{Actor, Outcome, RecordView, Records};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Arc;

type Ext = Extension<Arc<Crm>>;
type Res = ApiResult<Json<Value>>;

pub fn router(ext: Arc<Crm>) -> Router<AppState> {
    Router::new()
        .route(
            "/o/{org}/crm/settings/stages",
            get(get_stages).put(put_stages),
        )
        .route(
            "/o/{org}/crm/settings/fields",
            get(get_fields).put(put_fields),
        )
        .route("/o/{org}/crm/settings/email", get(get_email).put(put_email))
        .route("/o/{org}/crm/quality/validate", post(validate_model))
        .route("/o/{org}/crm/quality/analytics", get(quality_analytics))
        .route("/o/{org}/crm/quality/{kind}", get(get_models))
        .route(
            "/o/{org}/crm/quality/{kind}/draft",
            put(save_draft).delete(discard_draft),
        )
        .route("/o/{org}/crm/quality/{kind}/publish", post(publish))
        .route("/o/{org}/crm/leads/{id}", get(lead_detail))
        .route("/o/{org}/crm/leads/{id}/stage", post(move_stage))
        .route("/o/{org}/crm/leads/{id}/custom", put(save_custom))
        .route("/o/{org}/crm/leads/{id}/evidence", put(record_evidence))
        .route("/o/{org}/crm/leads/{id}/checks", post(run_checks))
        .route("/o/{org}/crm/pipeline", get(pipeline))
        .route("/o/{org}/crm/dashboard", get(dashboard))
        .route("/o/{org}/crm/funnel", get(funnel))
        .route("/o/{org}/crm/duplicates", post(find_duplicates))
        .route("/o/{org}/crm/research/{id}/promote", post(promote))
        .route("/o/{org}/crm/research/{id}/reject", post(reject))
        .route("/o/{org}/crm/tools/move", post(move_leads))
        .route("/o/{org}/crm/tools/import", post(import))
        .route("/o/{org}/crm/tools/verify", post(verify))
        .route("/o/{org}/crm/templates/render", post(render_template))
        .route(
            "/o/{org}/crm/broadcasts/{id}/preview",
            post(preview_broadcast),
        )
        .route("/o/{org}/crm/broadcasts/{id}/queue", post(queue_broadcast))
        .route(
            "/o/{org}/crm/broadcasts/{id}/cancel",
            post(cancel_broadcast),
        )
        .layer(Extension(ext))
}

// ---- Common ----

struct Who {
    email: String,
    manager: bool,
}

async fn who(state: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<Who> {
    let (user, access) = state.org(headers, org).await?;
    let manager = user.admin || matches!(access.role.as_str(), "owner" | "admin");
    Ok(Who {
        email: user.email,
        manager,
    })
}

async fn manager(state: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<Who> {
    let w = who(state, headers, org).await?;
    if !w.manager {
        return Err(ApiError::forbidden(
            "Only the organization's owners and admins can change CRM settings.",
        ));
    }
    Ok(w)
}

fn refuse(message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, message)
}

fn invalid(fields: BTreeMap<String, String>) -> ApiError {
    let first = fields
        .values()
        .next()
        .cloned()
        .unwrap_or_else(|| "Check the highlighted fields.".into());
    ApiError {
        status: StatusCode::UNPROCESSABLE_ENTITY,
        message: first,
        extra: Some(("fields", json!(fields))),
    }
}

fn with_issues(message: String, issues: Value) -> ApiError {
    ApiError {
        status: StatusCode::UNPROCESSABLE_ENTITY,
        message,
        extra: Some(("issues", issues)),
    }
}

fn changed_under_you(current: &RecordView) -> ApiError {
    ApiError::conflict(current.json())
}

fn view(r: &RecordView) -> Value {
    r.json()
}

/// The lead-type options of the definition: `[(value, label)]`.
fn lead_types(records: &Records) -> Vec<(String, String)> {
    records
        .def
        .module("leads")
        .and_then(|m| m.field("leadType"))
        .map(|f| {
            f.options
                .iter()
                .map(|o| (o.value.clone(), o.label.clone()))
                .collect()
        })
        .unwrap_or_default()
}

fn type_label(records: &Records, value: &str) -> String {
    lead_types(records)
        .into_iter()
        .find(|(v, _)| v == value)
        .map_or_else(|| value.to_owned(), |(_, l)| l)
}

fn check_type(records: &Records, kind: &str) -> ApiResult<()> {
    if lead_types(records).iter().any(|(v, _)| v == kind) {
        Ok(())
    } else {
        Err(ApiError::bad_request("Unknown lead type."))
    }
}

async fn leads_of(records: &Records, org: &str) -> ApiResult<Vec<RecordView>> {
    records.all(org, "leads", &Map::new()).await
}

async fn lead(records: &Records, org: &str, id: &str) -> ApiResult<RecordView> {
    records
        .get(org, "leads", id)
        .await?
        .filter(|r| r.deleted_at.is_none())
        .ok_or_else(|| ApiError::not_found("No such lead."))
}

/// Changes some values of a record, merging them into its current ones. With `version`, a stale one is refused
/// (409 with the current record); without, it retries on a concurrent change.
async fn patch(
    records: &Records,
    org: &str,
    module: &str,
    id: &str,
    changes: &Map<String, Value>,
    version: Option<i64>,
    actor: &str,
) -> ApiResult<RecordView> {
    for _ in 0..3 {
        let current = records
            .get(org, module, id)
            .await?
            .filter(|r| r.deleted_at.is_none())
            .ok_or_else(|| ApiError::not_found("No such record."))?;
        if version.is_some_and(|v| v != current.version) {
            return Err(changed_under_you(&current));
        }
        let mut values = current.values.clone();
        values.extend(changes.clone());
        match records
            .update(
                org,
                module,
                id,
                &values,
                current.version,
                &Actor::person(actor),
            )
            .await?
        {
            Outcome::Done(r) => return Ok(r),
            Outcome::NotFound => return Err(ApiError::not_found("No such record.")),
            Outcome::Conflict(r) if version.is_some() => return Err(changed_under_you(&r)),
            Outcome::Conflict(_) => {}
        }
    }
    Err(ApiError::new(
        StatusCode::CONFLICT,
        "This record keeps changing. Try again in a moment.",
    ))
}

fn obj(v: Value) -> Map<String, Value> {
    v.as_object().cloned().unwrap_or_default()
}

// ---- Settings: stages ----

async fn stage_counts(records: &Records, org: &str) -> ApiResult<BTreeMap<String, usize>> {
    let mut counts = BTreeMap::new();
    for l in leads_of(records, org).await? {
        *counts
            .entry(text(&l.values, "pipelineStage").unwrap_or_default())
            .or_default() += 1;
    }
    Ok(counts)
}

async fn get_stages(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    let (list, revision) = store::stages_of(&state.records.db, &org).await?;
    Ok(Json(
        json!({ "stages": list, "revision": revision, "counts": stage_counts(&state.records, &org).await?, "canManage": w.manager }),
    ))
}

#[derive(Deserialize)]
struct StagesBody {
    stages: Value,
    #[serde(default)]
    revision: i64,
    /// Removed stage key → the stage its leads move to.
    #[serde(default)]
    reassign: BTreeMap<String, String>,
}

async fn put_stages(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(body): Json<StagesBody>,
) -> Res {
    let w = manager(&state, &headers, &org).await?;
    let db = &state.records.db;
    let sent = stages::from_value(&body.stages)
        .ok_or_else(|| ApiError::bad_request("Send the stages as a list."))?;
    let issues = stages::validate(&sent);
    if let Some(first) = issues.first() {
        return Err(with_issues(first.message.clone(), json!(issues)));
    }
    let next = stages::clean(&sent);
    let (old, _) = store::stages_of(db, &org).await?;
    let counts = stage_counts(&state.records, &org).await?;
    let kept: HashSet<&str> = next.iter().map(|s| s.key.as_str()).collect();
    let mut moves = Vec::new();
    for gone in old.iter().filter(|s| !kept.contains(s.key.as_str())) {
        let n = counts.get(&gone.key).copied().unwrap_or(0);
        if n == 0 {
            continue;
        }
        match body.reassign.get(&gone.key) {
            Some(to) if kept.contains(to.as_str()) => moves.push((gone.key.clone(), to.clone())),
            _ => {
                return Err(refuse(format!(
                    "Pick where the {n} leads in “{}” go.",
                    gone.name
                )));
            }
        }
    }
    let revision =
        store::save_setting(db, &org, "stages", &json!(next), body.revision, &w.email).await?;
    let mut moved = 0;
    for (from, to) in &moves {
        let leads = state
            .records
            .all(&org, "leads", &obj(json!({ "pipelineStage": from })))
            .await?;
        for l in leads {
            let changes =
                obj(json!({ "pipelineStage": to, "stage": stages::status_for(&next, to) }));
            patch(
                &state.records,
                &org,
                "leads",
                &l.id,
                &changes,
                None,
                &w.email,
            )
            .await?;
            store::add_history(db, &org, &l.id, from, to, &w.email).await?;
            moved += 1;
        }
    }
    Ok(Json(
        json!({ "stages": next, "revision": revision, "moved": moved, "counts": stage_counts(&state.records, &org).await? }),
    ))
}

// ---- Settings: custom fields ----

async fn get_fields(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    let (fields, revision) = store::fields_of(&state.records.db, &org).await?;
    let types: Vec<Value> = lead_types(&state.records)
        .into_iter()
        .map(|(v, l)| json!({ "value": v, "label": l }))
        .collect();
    Ok(Json(
        json!({ "fields": fields, "revision": revision, "leadTypes": types, "canManage": w.manager }),
    ))
}

#[derive(Deserialize)]
struct FieldsBody {
    fields: Vec<CustomField>,
    #[serde(default)]
    revision: i64,
}

async fn put_fields(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(body): Json<FieldsBody>,
) -> Res {
    let w = manager(&state, &headers, &org).await?;
    let types: Vec<String> = lead_types(&state.records)
        .into_iter()
        .map(|(v, _)| v)
        .collect();
    let (old, _) = store::fields_of(&state.records.db, &org).await?;
    // A field's key never changes once made: values on leads are stored under it.
    let mut fields = body.fields;
    for f in &mut fields {
        if !f.key.is_empty() && !old.iter().any(|o| o.key == f.key) {
            f.key = String::new();
        }
    }
    let clean = rules::clean_fields(&fields, &types).map_err(invalid)?;
    let revision = store::save_setting(
        &state.records.db,
        &org,
        "fields",
        &json!(clean),
        body.revision,
        &w.email,
    )
    .await?;
    Ok(Json(json!({ "fields": clean, "revision": revision })))
}

// ---- Settings: email ----

async fn get_email(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    let (data, revision) = store::setting(&state.records.db, &org, "email").await?;
    let settings = data
        .unwrap_or_else(|| json!({ "fromName": "", "replyTo": "", "signature": "", "footer": "" }));
    Ok(Json(
        json!({ "settings": settings, "revision": revision, "variables": rules::LEAD_VARIABLES, "canManage": w.manager }),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EmailSettings {
    #[serde(default)]
    from_name: String,
    #[serde(default)]
    reply_to: String,
    #[serde(default)]
    signature: String,
    #[serde(default)]
    footer: String,
    #[serde(default)]
    revision: i64,
}

async fn put_email(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<EmailSettings>,
) -> Res {
    let w = manager(&state, &headers, &org).await?;
    let mut errors = BTreeMap::new();
    if b.from_name.trim().chars().count() > 80 {
        errors.insert(
            "fromName".into(),
            "Keep the sender name under 80 characters".into(),
        );
    }
    if !b.reply_to.trim().is_empty() && !portal_engine::values::is_email(b.reply_to.trim()) {
        errors.insert("replyTo".into(), "Enter a valid email".into());
    }
    if b.signature.chars().count() > 2000 {
        errors.insert(
            "signature".into(),
            "Keep the signature under 2000 characters".into(),
        );
    }
    if b.footer.chars().count() > 1000 {
        errors.insert(
            "footer".into(),
            "Keep the footer under 1000 characters".into(),
        );
    }
    if !errors.is_empty() {
        return Err(invalid(errors));
    }
    let data = json!({ "fromName": b.from_name.trim(), "replyTo": b.reply_to.trim().to_lowercase(), "signature": b.signature.trim(), "footer": b.footer.trim() });
    let revision = store::save_setting(
        &state.records.db,
        &org,
        "email",
        &data,
        b.revision,
        &w.email,
    )
    .await?;
    Ok(Json(json!({ "settings": data, "revision": revision })))
}

// ---- Quality models ----

async fn get_models(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, kind)): Path<(String, String)>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    check_type(&state.records, &kind)?;
    let db = &state.records.db;
    let published = store::published(db, &org, &kind).await?;
    let draft = store::draft(db, &org, &kind).await?;
    let versions: Vec<Value> = store::versions(db, &org, &kind)
        .await?
        .iter()
        .map(store::model_view)
        .collect();
    Ok(Json(json!({
        "published": store::model_view(&published),
        "draft": draft.as_ref().map(store::model_view),
        "versions": versions,
        "autoChecks": quality::AUTO_CHECKS,
        "canManage": w.manager,
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ValidateBody {
    config: Value,
    #[serde(default)]
    mode: String,
}

async fn validate_model(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<ValidateBody>,
) -> Res {
    who(&state, &headers, &org).await?;
    let cfg = quality::from_input(&b.config);
    let mode = if b.mode == "publish" {
        Mode::Publish
    } else {
        Mode::Draft
    };
    Ok(Json(
        json!({ "issues": quality::validate(&cfg, mode), "total": quality::weightage_total(&cfg.criteria), "config": cfg }),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DraftBody {
    config: Value,
    #[serde(default)]
    revision: Option<i64>,
    #[serde(default)]
    change_note: String,
}

fn refuse_issues(cfg: &Config, mode: Mode) -> ApiResult<()> {
    let issues = quality::validate(cfg, mode);
    match issues.first() {
        Some(first) => Err(with_issues(first.message.clone(), json!(issues))),
        None => Ok(()),
    }
}

/// Creates or replaces the draft. A draft may be short of 100% but never over it; a stale revision is refused.
async fn save_draft(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, kind)): Path<(String, String)>,
    Json(b): Json<DraftBody>,
) -> Res {
    let w = manager(&state, &headers, &org).await?;
    check_type(&state.records, &kind)?;
    let cfg = quality::from_input(&b.config);
    refuse_issues(&cfg, Mode::Draft)?;
    let note: String = b.change_note.trim().chars().take(300).collect();
    let db = &state.records.db;
    let config = store::to_bson(&serde_json::to_value(&cfg).map_err(|e| ApiError::internal(&e))?)?;
    let now = bson::DateTime::now();
    let coll = store::coll(db, store::QUALITY);
    let saved = match store::draft(db, &org, &kind).await? {
        Some(d) => {
            let rev = d.get_i64("revision").unwrap_or(0);
            if b.revision.is_some_and(|r| r != rev) {
                return Err(ApiError::new(
                    StatusCode::CONFLICT,
                    "Someone else saved this draft a moment ago. Reload it and try again.",
                ));
            }
            let id = d.get_str("_id").unwrap_or_default().to_owned();
            coll.update_one(doc! { "_id": &id, "revision": rev }, doc! { "$set": { "config": config, "changeNote": &note, "revision": rev + 1, "updatedBy": &w.email, "updatedAt": now } }).await?;
            coll.find_one(doc! { "_id": &id }).await?
        }
        None => {
            let id = uuid::Uuid::new_v4().simple().to_string();
            let version = store::next_version(db, &org, &kind).await?;
            coll.insert_one(doc! {
                "_id": &id, "org": &org, "leadType": &kind, "version": version, "status": "draft", "config": config, "changeNote": &note,
                "revision": 1_i64, "createdBy": &w.email, "updatedBy": &w.email, "createdAt": now, "updatedAt": now,
            })
            .await?;
            coll.find_one(doc! { "_id": &id }).await?
        }
    };
    Ok(Json(
        json!({ "draft": saved.as_ref().map(store::model_view) }),
    ))
}

async fn discard_draft(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, kind)): Path<(String, String)>,
) -> ApiResult<StatusCode> {
    manager(&state, &headers, &org).await?;
    store::coll(&state.records.db, store::QUALITY)
        .delete_many(doc! { "org": &org, "leadType": &kind, "status": "draft" })
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct PublishBody {
    #[serde(default)]
    revision: Option<i64>,
}

/// Publishes the draft (exactly 100%), archives the version before it and scores every lead of the type again.
async fn publish(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, kind)): Path<(String, String)>,
    Json(b): Json<PublishBody>,
) -> Res {
    let w = manager(&state, &headers, &org).await?;
    let db = &state.records.db;
    let draft = store::draft(db, &org, &kind)
        .await?
        .ok_or_else(|| refuse("There is no draft to publish."))?;
    if b.revision
        .is_some_and(|r| Some(r) != draft.get_i64("revision").ok())
    {
        return Err(ApiError::new(
            StatusCode::CONFLICT,
            "Someone else changed this draft a moment ago. Reload it and try again.",
        ));
    }
    let cfg = store::config_of(&draft);
    refuse_issues(&cfg, Mode::Publish)?;
    let coll = store::coll(db, store::QUALITY);
    let now = bson::DateTime::now();
    coll.update_many(
        doc! { "org": &org, "leadType": &kind, "status": "published" },
        doc! { "$set": { "status": "archived", "archivedAt": now } },
    )
    .await?;
    let id = draft.get_str("_id").unwrap_or_default().to_owned();
    coll.update_one(doc! { "_id": &id }, doc! { "$set": { "status": "published", "publishedBy": &w.email, "publishedAt": now, "updatedAt": now } }).await?;
    let leads = state
        .records
        .all(&org, "leads", &obj(json!({ "leadType": &kind })))
        .await?;
    let mut rescored = 0;
    for l in &leads {
        score_and_save(&state.records, &org, l, &cfg, None, &w.email).await?;
        rescored += 1;
    }
    let published = coll.find_one(doc! { "_id": &id }).await?;
    Ok(Json(
        json!({ "published": published.as_ref().map(store::model_view), "rescored": rescored }),
    ))
}

// ---- Scoring a lead ----

fn statuses_of(items: &Map<String, Value>) -> Statuses {
    items
        .iter()
        .filter_map(|(k, v)| Some((k.clone(), Evidence::parse(v.get("status")?.as_str()?)?)))
        .collect()
}

/// Scores the lead with `cfg` and its evidence (plus `items` when given), saves the evidence and result, and puts
/// the score, band and qualification on the lead when they changed.
async fn score_and_save(
    records: &Records,
    org: &str,
    lead: &RecordView,
    cfg: &Config,
    items: Option<Map<String, Value>>,
    actor: &str,
) -> ApiResult<(quality::Score, RecordView)> {
    let items = match items {
        Some(i) => i,
        None => store::evidence(&records.db, org, &lead.id).await?,
    };
    let score = quality::score_lead(cfg, &statuses_of(&items)).map_err(refuse)?;
    let result = serde_json::to_value(&score).map_err(|e| ApiError::internal(&e))?;
    store::save_evidence(&records.db, org, &lead.id, &items, &result).await?;
    let changes = obj(
        json!({ "score": score.score, "classification": score.classification_label, "qualification": score.qualification }),
    );
    let same = changes.iter().all(|(k, v)| {
        lead.values.get(k).unwrap_or(&Value::Null) == v
            || (k == "classification" && v == "" && lead.values.get(k).is_none_or(Value::is_null))
    });
    let saved = if same {
        lead.clone()
    } else {
        patch(records, org, "leads", &lead.id, &changes, None, actor).await?
    };
    Ok((score, saved))
}

async fn config_for(records: &Records, org: &str, lead: &RecordView) -> ApiResult<(Config, i64)> {
    let kind = text(&lead.values, "leadType").unwrap_or_else(|| "business".into());
    let d = store::published(&records.db, org, &kind).await?;
    Ok((store::config_of(&d), d.get_i64("version").unwrap_or(1)))
}

async fn duplicates_for(
    records: &Records,
    org: &str,
    values: &Map<String, Value>,
    exclude: Option<&str>,
) -> ApiResult<Vec<rules::Duplicate>> {
    let all = leads_of(records, org).await?;
    Ok(rules::duplicates(
        values,
        all.iter().map(|r| (r.id.as_str(), &r.values)),
        exclude,
    ))
}

async fn latest_email_status(
    records: &Records,
    org: &str,
    email: Option<&str>,
) -> ApiResult<Option<String>> {
    let Some(e) = email.and_then(rules::email_key) else {
        return Ok(None);
    };
    let found = records
        .all(org, "email-checks", &obj(json!({ "email": e })))
        .await?;
    Ok(found.last().and_then(|r| text(&r.values, "status")))
}

/// Runs the automatic checks and records what they found as evidence (`auto: true`), then scores the lead.
async fn auto_check(
    crm: Option<&Crm>,
    records: &Records,
    org: &str,
    lead: &RecordView,
    actor: &str,
) -> ApiResult<(quality::Score, RecordView)> {
    let (cfg, _) = config_for(records, org, lead).await?;
    let dups = duplicates_for(records, org, &lead.values, Some(&lead.id)).await?;
    let email_status =
        latest_email_status(records, org, text(&lead.values, "email").as_deref()).await?;
    let input = CheckInput {
        values: &lead.values,
        duplicates: &dups,
        latest_email: email_status.as_deref(),
    };
    let found = checks::run(crm, &cfg, &input).await;
    let mut items = store::evidence(&records.db, org, &lead.id).await?;
    for (key, status, note) in found {
        let st = serde_json::to_value(status).unwrap_or(Value::Null);
        items.insert(key, json!({ "status": st, "note": note, "source": "", "by": "automatic check", "at": store::now_iso(), "auto": true }));
    }
    score_and_save(records, org, lead, &cfg, Some(items), actor).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EvidenceBody {
    key: String,
    status: String,
    #[serde(default)]
    note: String,
    #[serde(default)]
    source: String,
}

async fn record_evidence(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(b): Json<EvidenceBody>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    let l = lead(&state.records, &org, &id).await?;
    let (cfg, _) = config_for(&state.records, &org, &l).await?;
    if !quality::enabled_items(&cfg).iter().any(|i| i.key == b.key) {
        return Err(refuse(
            "This item is not part of the published scoring model.",
        ));
    }
    let status = Evidence::parse(&b.status)
        .ok_or_else(|| ApiError::bad_request("Status must be verified, pending or failed."))?;
    let mut errors = BTreeMap::new();
    if b.note.chars().count() > 500 {
        errors.insert("note".into(), "Keep the note under 500 characters".into());
    }
    let source = b.source.trim();
    if !source.is_empty() && !(source.starts_with("https://") || source.starts_with("http://")) {
        errors.insert(
            "source".into(),
            "Enter a full link starting with https://".into(),
        );
    }
    if !errors.is_empty() {
        return Err(invalid(errors));
    }
    let mut items = store::evidence(&state.records.db, &org, &id).await?;
    if status == Evidence::Pending && b.note.trim().is_empty() && source.is_empty() {
        items.remove(&b.key);
    } else {
        items.insert(b.key.clone(), json!({ "status": b.status, "note": b.note.trim(), "source": source, "by": &w.email, "at": store::now_iso(), "auto": false }));
    }
    let (score, saved) = score_and_save(
        &state.records,
        &org,
        &l,
        &cfg,
        Some(items.clone()),
        &w.email,
    )
    .await?;
    Ok(Json(
        json!({ "score": score, "evidence": items, "lead": view(&saved) }),
    ))
}

async fn run_checks(
    State(state): State<AppState>,
    Extension(crm): Ext,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    let l = lead(&state.records, &org, &id).await?;
    let (score, saved) = auto_check(Some(&crm), &state.records, &org, &l, &w.email).await?;
    let items = store::evidence(&state.records.db, &org, &id).await?;
    Ok(Json(
        json!({ "score": score, "evidence": items, "lead": view(&saved) }),
    ))
}

// ---- One lead ----

fn for_type(r: &RecordView, kind: &str) -> bool {
    r.values.get("active").and_then(Value::as_bool) != Some(false)
        && matches!(text(&r.values, "audience").as_deref(), None | Some("any"))
        || text(&r.values, "audience").as_deref() == Some(kind)
}

async fn lead_detail(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> Res {
    who(&state, &headers, &org).await?;
    let records = &state.records;
    let db = &records.db;
    let l = lead(records, &org, &id).await?;
    let kind = text(&l.values, "leadType").unwrap_or_else(|| "business".into());
    let (stage_list, _) = store::stages_of(db, &org).await?;
    let (fields, _) = store::fields_of(db, &org).await?;
    let (cfg, version) = config_for(records, &org, &l).await?;
    let evidence = store::evidence(db, &org, &id).await?;
    let score = quality::score_lead(&cfg, &statuses_of(&evidence)).ok();
    let by_lead = obj(json!({ "lead": &id }));
    let mut reminders = records.all(&org, "reminders", &by_lead).await?;
    reminders.sort_by_key(|a| text(&a.values, "dueAt"));
    let mut calls = records.all(&org, "calls", &by_lead).await?;
    calls.reverse();
    let scripts: Vec<Value> = records
        .all(&org, "call-scripts", &Map::new())
        .await?
        .iter()
        .filter(|r| for_type(r, &kind))
        .map(view)
        .collect();
    let templates: Vec<Value> = records
        .all(&org, "email-templates", &Map::new())
        .await?
        .iter()
        .filter(|r| {
            for_type(r, &kind) && r.values.get("active").and_then(Value::as_bool) != Some(false)
        })
        .map(view)
        .collect();
    let dups = duplicates_for(records, &org, &l.values, Some(&id)).await?;
    let email_status =
        latest_email_status(records, &org, text(&l.values, "email").as_deref()).await?;
    let mut one = [l];
    records
        .with_refs(&org, records.module("leads")?, &mut one)
        .await?;
    let lead_view = view(&one[0]);
    Ok(Json(json!({
        "lead": lead_view,
        "stages": stage_list,
        "fields": fields.iter().filter(|f| f.active && (f.lead_types.is_empty() || f.lead_types.contains(&kind))).collect::<Vec<_>>(),
        "quality": { "score": score, "evidence": evidence, "version": version },
        "history": store::history_by(db, &org, &id).await?,
        "reminders": reminders.iter().map(view).collect::<Vec<_>>(),
        "calls": calls.iter().take(50).map(view).collect::<Vec<_>>(),
        "scripts": scripts,
        "templates": templates,
        "duplicates": dups,
        "emailStatus": email_status,
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StageBody {
    stage: String,
    #[serde(default)]
    version: Option<i64>,
    #[serde(default)]
    lost_reason: Option<String>,
}

async fn move_stage(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(b): Json<StageBody>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    let db = &state.records.db;
    let (list, _) = store::stages_of(db, &org).await?;
    let target = list
        .iter()
        .find(|s| s.key == b.stage)
        .ok_or_else(|| refuse("Pick one of the pipeline's stages."))?;
    let l = lead(&state.records, &org, &id).await?;
    let from = text(&l.values, "pipelineStage").unwrap_or_default();
    if from == target.key {
        return Ok(Json(json!({ "lead": view(&l) })));
    }
    let mut changes = obj(
        json!({ "pipelineStage": target.key, "stage": stages::status_for(&list, &target.key) }),
    );
    if target.outcome == "lost"
        && let Some(reason) = b.lost_reason.filter(|r| !r.is_empty())
    {
        changes.insert("lostReason".into(), json!(reason));
    }
    let saved = patch(
        &state.records,
        &org,
        "leads",
        &id,
        &changes,
        b.version,
        &w.email,
    )
    .await?;
    store::add_history(db, &org, &id, &from, &target.key, &w.email).await?;
    Ok(Json(json!({ "lead": view(&saved) })))
}

#[derive(Deserialize)]
struct CustomBody {
    values: Map<String, Value>,
    #[serde(default)]
    version: Option<i64>,
}

async fn save_custom(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(b): Json<CustomBody>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    let l = lead(&state.records, &org, &id).await?;
    let (fields, _) = store::fields_of(&state.records.db, &org).await?;
    let mut merged = rules::custom_values(&l.values);
    merged.extend(b.values);
    let clean = rules::check_custom(&fields, text(&l.values, "leadType").as_deref(), &merged)
        .map_err(invalid)?;
    let raw = if clean.is_empty() {
        Value::Null
    } else {
        json!(Value::Object(clean).to_string())
    };
    let saved = patch(
        &state.records,
        &org,
        "leads",
        &id,
        &obj(json!({ "customFields": raw })),
        b.version,
        &w.email,
    )
    .await?;
    Ok(Json(json!({ "lead": view(&saved) })))
}

// ---- Pipeline, dashboard, funnel ----

#[derive(Deserialize, Default)]
struct Filters {
    #[serde(default, rename = "type")]
    kind: Option<String>,
    #[serde(default)]
    q: Option<String>,
    #[serde(default)]
    owner: Option<String>,
    #[serde(default)]
    today: Option<String>,
}

fn matches(l: &RecordView, f: &Filters) -> bool {
    let kind_ok = f
        .kind
        .as_deref()
        .is_none_or(|k| k.is_empty() || text(&l.values, "leadType").as_deref() == Some(k));
    let owner_ok = f.owner.as_deref().is_none_or(|o| {
        o.is_empty() || text(&l.values, "owner").is_some_and(|x| x.eq_ignore_ascii_case(o))
    });
    let q_ok = f.q.as_deref().map(str::trim).is_none_or(|q| {
        q.is_empty() || {
            let q = q.to_lowercase();
            ["name", "company", "email", "phone", "city"]
                .iter()
                .any(|k| text(&l.values, k).is_some_and(|v| v.to_lowercase().contains(&q)))
        }
    });
    kind_ok && owner_ok && q_ok
}

fn today_of(f: &Filters) -> String {
    f.today
        .clone()
        .filter(|d| portal_engine::values::is_date(d))
        .unwrap_or_else(|| store::now_iso().chars().take(10).collect())
}

fn card(l: &RecordView) -> Value {
    let mut v = Map::new();
    for k in [
        "name",
        "company",
        "city",
        "owner",
        "leadType",
        "priority",
        "score",
        "classification",
        "qualification",
        "nextFollowUp",
        "pipelineStage",
    ] {
        v.insert(k.into(), l.values.get(k).cloned().unwrap_or(Value::Null));
    }
    json!({ "id": l.id, "version": l.version, "updatedAt": l.updated_at, "values": v })
}

async fn pipeline(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(f): Query<Filters>,
) -> Res {
    who(&state, &headers, &org).await?;
    let (list, _) = store::stages_of(&state.records.db, &org).await?;
    let mut leads: Vec<RecordView> = leads_of(&state.records, &org)
        .await?
        .into_iter()
        .filter(|l| matches(l, &f))
        .collect();
    leads.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    let column = |pick: &dyn Fn(&str) -> bool| -> (usize, Vec<Value>) {
        let mine: Vec<&RecordView> = leads
            .iter()
            .filter(|l| pick(&text(&l.values, "pipelineStage").unwrap_or_default()))
            .collect();
        (mine.len(), mine.iter().take(100).map(|l| card(l)).collect())
    };
    let mut columns: Vec<Value> = list
        .iter()
        .map(|s| {
            let (total, items) = column(&|k| k == s.key);
            json!({ "key": s.key, "name": s.name, "tone": s.tone, "outcome": s.outcome, "targetDays": s.target_days, "total": total, "items": items })
        })
        .collect();
    let known: HashSet<String> = list.iter().map(|s| s.key.clone()).collect();
    let (total, items) = column(&|k| !known.contains(k));
    if total > 0 {
        columns.push(json!({ "key": "", "name": "Not in a stage", "tone": "neutral", "outcome": "open", "targetDays": null, "total": total, "items": items }));
    }
    Ok(Json(
        json!({ "columns": columns, "stages": list, "leadTypes": lead_types(&state.records).into_iter().map(|(v, l)| json!({ "value": v, "label": l })).collect::<Vec<_>>() }),
    ))
}

fn facts(l: &RecordView) -> LeadFacts {
    let mut f = LeadFacts::of(&l.id, &l.values, &l.created_at);
    f.stage = text(&l.values, "pipelineStage").unwrap_or_default();
    f
}

async fn dashboard(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(f): Query<Filters>,
) -> Res {
    who(&state, &headers, &org).await?;
    let (list, _) = store::stages_of(&state.records.db, &org).await?;
    let leads: Vec<LeadFacts> = leads_of(&state.records, &org)
        .await?
        .iter()
        .filter(|l| matches(l, &f))
        .map(facts)
        .collect();
    let mut types = lead_types(&state.records);
    if let Some(k) = f.kind.as_deref().filter(|k| !k.is_empty()) {
        types.retain(|(v, _)| v == k);
    }
    Ok(Json(rules::dashboard(&leads, &list, &types, &today_of(&f))))
}

async fn funnel(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(f): Query<Filters>,
) -> Res {
    who(&state, &headers, &org).await?;
    let db = &state.records.db;
    let (list, _) = store::stages_of(db, &org).await?;
    let leads: Vec<stages::FunnelLead> = leads_of(&state.records, &org)
        .await?
        .iter()
        .filter(|l| matches(l, &f))
        .map(|l| stages::FunnelLead {
            id: l.id.clone(),
            stage: text(&l.values, "pipelineStage").unwrap_or_default(),
            created: store::ms_of(&l.created_at),
        })
        .collect();
    let history = store::history(db, &org, None).await?;
    Ok(Json(
        json!({ "funnel": stages::funnel(&list, &leads, &history, store::now_ms()), "stages": list }),
    ))
}

async fn quality_analytics(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(f): Query<Filters>,
) -> Res {
    who(&state, &headers, &org).await?;
    let db = &state.records.db;
    let (list, _) = store::stages_of(db, &org).await?;
    let leads: Vec<(LeadFacts, String)> = leads_of(&state.records, &org)
        .await?
        .iter()
        .filter(|l| matches(l, &f))
        .map(|l| {
            (
                facts(l),
                text(&l.values, "classification").unwrap_or_default(),
            )
        })
        .collect();
    let results: BTreeMap<String, Value> = store::evidence_all(db, &org)
        .await?
        .into_iter()
        .map(|(lead, _, result)| (lead, result))
        .collect();
    let research: Vec<String> = state
        .records
        .all(&org, "lead-research", &Map::new())
        .await?
        .iter()
        .map(|r| text(&r.values, "status").unwrap_or_default())
        .collect();
    let mut types = lead_types(&state.records);
    if let Some(k) = f.kind.as_deref().filter(|k| !k.is_empty()) {
        types.retain(|(v, _)| v == k);
    }
    Ok(Json(analytics::quality(
        &leads,
        &results,
        &list,
        &types,
        &research,
        &today_of(&f),
    )))
}

#[derive(Deserialize)]
struct DupBody {
    values: Map<String, Value>,
    #[serde(default)]
    exclude: Option<String>,
}

async fn find_duplicates(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<DupBody>,
) -> Res {
    who(&state, &headers, &org).await?;
    let found = duplicates_for(&state.records, &org, &b.values, b.exclude.as_deref()).await?;
    let messages: Vec<String> = found.iter().map(rules::duplicate_message).collect();
    Ok(Json(json!({ "duplicates": found, "messages": messages })))
}

// ---- Lead research ----

#[derive(Deserialize)]
struct PromoteBody {
    #[serde(default)]
    force: bool,
}

/// Adds a new candidate to the CRM as a lead: never a duplicate, and only once qualified unless `force`.
async fn promote(
    State(state): State<AppState>,
    Extension(crm): Ext,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(b): Json<PromoteBody>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    let records = &state.records;
    let c = records
        .get(&org, "lead-research", &id)
        .await?
        .filter(|r| r.deleted_at.is_none())
        .ok_or_else(|| ApiError::not_found("Candidate not found."))?;
    let status = text(&c.values, "status").unwrap_or_default();
    if status != "new" {
        return Err(refuse(format!("Already {status}.")));
    }
    let mut values = Map::new();
    for k in [
        "name",
        "company",
        "leadType",
        "email",
        "phone",
        "website",
        "socialProfile",
        "city",
    ] {
        if let Some(v) = c.values.get(k).filter(|v| !v.is_null()) {
            values.insert(k.into(), v.clone());
        }
    }
    let dups = duplicates_for(records, &org, &values, None).await?;
    if let Some(d) = dups.first() {
        patch(records, &org, "lead-research", &id, &obj(json!({ "status": "duplicate", "decisionNote": format!("Already in the CRM: {} ({}).", d.name, d.matched) })), None, &w.email).await?;
        return Err(refuse(format!(
            "Already in the CRM: {} ({}).",
            d.name, d.matched
        )));
    }
    let mut notes = format!("Added from lead research on {}.", &store::now_iso()[..10]);
    if let Some(found) = text(&c.values, "findings") {
        notes.push_str(&format!("\n{found}"));
    }
    if let Some(src) = text(&c.values, "sourceUrl") {
        notes.push_str(&format!("\nFound on: {src}"));
    }
    values.insert("notes".into(), json!(notes));
    values.insert("leadSource".into(), json!("outbound"));
    // Score what it would be before anything is saved: a candidate that does not qualify stays in the queue.
    let kind = text(&values, "leadType").unwrap_or_else(|| "business".into());
    let cfg = store::config_of(&store::published(&records.db, &org, &kind).await?);
    let input = CheckInput {
        values: &values,
        duplicates: &[],
        latest_email: None,
    };
    let preview: Statuses = checks::run(None, &cfg, &input)
        .await
        .into_iter()
        .map(|(k, s, _)| (k, s))
        .collect();
    let would = quality::score_lead(&cfg, &preview).map_err(refuse)?;
    if !b.force && would.qualification != "qualified" {
        let failed: Vec<&str> = would
            .gates
            .iter()
            .filter(|g| g.state == "failed")
            .map(|g| g.name.as_str())
            .collect();
        let pending: Vec<&str> = would
            .gates
            .iter()
            .filter(|g| g.state == "pending")
            .map(|g| g.name.as_str())
            .collect();
        let mut msg = format!(
            "Scored {}/100 ({}).",
            quality::show(would.score),
            would.classification_label
        );
        if !failed.is_empty() {
            msg.push_str(&format!(" Failed gates: {}.", failed.join(", ")));
        }
        if !pending.is_empty() {
            msg.push_str(&format!(" Gates still to verify: {}.", pending.join(", ")));
        }
        if let Some(min) = would.min_qualification_score {
            msg.push_str(&format!(" Needs at least {}.", quality::show(min)));
        }
        return Err(refuse(msg));
    }
    let created = records
        .create(&org, "leads", &values, None, &Actor::person(&w.email))
        .await?;
    let (score, saved) = auto_check(Some(&crm), records, &org, &created, &w.email).await?;
    let cand = patch(
        records,
        &org,
        "lead-research",
        &id,
        &obj(json!({ "status": "added", "lead": saved.id, "decisionNote": "Added to the CRM." })),
        None,
        &w.email,
    )
    .await?;
    Ok(Json(
        json!({ "lead": view(&saved), "candidate": view(&cand), "score": score }),
    ))
}

#[derive(Deserialize)]
struct RejectBody {
    #[serde(default)]
    note: String,
}

async fn reject(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(b): Json<RejectBody>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    if b.note.chars().count() > 300 {
        return Err(invalid(BTreeMap::from([(
            "note".into(),
            "Keep the reason under 300 characters.".into(),
        )])));
    }
    let c = state
        .records
        .get(&org, "lead-research", &id)
        .await?
        .filter(|r| r.deleted_at.is_none())
        .ok_or_else(|| ApiError::not_found("Candidate not found."))?;
    if text(&c.values, "status").as_deref() != Some("new") {
        return Err(refuse("Only new candidates can be rejected."));
    }
    let saved = patch(
        &state.records,
        &org,
        "lead-research",
        &id,
        &obj(json!({ "status": "rejected", "decisionNote": b.note.trim() })),
        None,
        &w.email,
    )
    .await?;
    Ok(Json(json!({ "candidate": view(&saved) })))
}

// ---- Tools ----

#[derive(Deserialize)]
struct MoveBody {
    ids: Vec<String>,
    to: String,
    #[serde(default)]
    reason: Option<String>,
}

async fn move_leads(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<MoveBody>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    let records = &state.records;
    if !lead_types(records).iter().any(|(v, _)| *v == b.to) {
        return Err(refuse("Pick the lead type to move them to."));
    }
    if b.ids.is_empty() {
        return Err(refuse("Pick at least one lead to move."));
    }
    if b.ids.len() > 100 {
        return Err(refuse("Move at most 100 leads at a time."));
    }
    if b.reason.as_deref().is_some_and(|r| r.chars().count() > 300) {
        return Err(refuse("Keep the reason under 300 characters."));
    }
    let (fields, _) = store::fields_of(&records.db, &org).await?;
    let to_label = type_label(records, &b.to);
    let today: String = store::now_iso().chars().take(10).collect();
    let mut rows = Vec::new();
    let (mut moved, mut skipped, mut failed) = (0, 0, 0);
    for id in &b.ids {
        let Some(l) = records
            .get(&org, "leads", id)
            .await?
            .filter(|r| r.deleted_at.is_none())
        else {
            failed += 1;
            rows.push(json!({ "id": id, "name": "", "outcome": "failed", "reason": "Not found among the leads.", "carried": [] }));
            continue;
        };
        let name = text(&l.values, "name").unwrap_or_default();
        let from = text(&l.values, "leadType").unwrap_or_default();
        if from == b.to {
            skipped += 1;
            rows.push(json!({ "id": id, "name": name, "outcome": "skipped", "reason": format!("Already a {} lead.", to_label.to_lowercase()), "carried": [] }));
            continue;
        }
        let from_label = type_label(records, &from);
        let (kept, lines, labels) = rules::carry_custom(&fields, &b.to, &l.values);
        let note = rules::move_note(
            &from_label,
            &to_label,
            &today,
            &w.email,
            b.reason.as_deref(),
            &lines,
        );
        let notes = match text(&l.values, "notes") {
            Some(old) => format!("{old}\n\n{note}"),
            None => note,
        };
        let custom = if kept.is_empty() {
            Value::Null
        } else {
            json!(Value::Object(kept).to_string())
        };
        let changes = obj(
            json!({ "leadType": &b.to, "customFields": custom, "notes": notes.chars().take(10_000).collect::<String>() }),
        );
        match patch(records, &org, "leads", id, &changes, None, &w.email).await {
            Ok(saved) => {
                let (cfg, _) = config_for(records, &org, &saved).await?;
                score_and_save(records, &org, &saved, &cfg, None, &w.email).await?;
                moved += 1;
                rows.push(json!({ "id": id, "name": name, "outcome": "moved", "reason": "", "carried": labels }));
            }
            Err(e) => {
                failed += 1;
                rows.push(json!({ "id": id, "name": name, "outcome": "failed", "reason": e.message, "carried": [] }));
            }
        }
    }
    Ok(Json(
        json!({ "to": b.to, "moved": moved, "skipped": skipped, "failed": failed, "rows": rows }),
    ))
}

/// Lead fields a CSV column may fill.
pub const IMPORT_FIELDS: [&str; 18] = [
    "name",
    "company",
    "leadType",
    "email",
    "phone",
    "whatsapp",
    "website",
    "socialProfile",
    "city",
    "area",
    "pipelineStage",
    "priority",
    "leadSource",
    "owner",
    "nextFollowUp",
    "value",
    "tags",
    "notes",
];
pub const MAX_IMPORT: usize = 2000;

#[derive(Deserialize)]
struct ImportBody {
    rows: Vec<Map<String, Value>>,
}

/// One row as lead values: choices match their value or label in any case, tags split on commas, the stage matches a
/// stage key or name, `custom.<key>` columns become custom field values.
fn import_values(
    records: &Records,
    row: &Map<String, Value>,
    stage_list: &[Stage],
) -> Map<String, Value> {
    let module = records.module("leads").ok();
    let mut values = Map::new();
    let mut custom = Map::new();
    for (k, v) in row {
        let s = v.as_str().map(str::trim).unwrap_or_default();
        if s.is_empty() {
            continue;
        }
        if let Some(ck) = k.strip_prefix("custom.") {
            custom.insert(ck.to_owned(), json!(s));
            continue;
        }
        if !IMPORT_FIELDS.contains(&k.as_str()) {
            continue;
        }
        let field = module.and_then(|m| m.field(k));
        let value = match (k.as_str(), field) {
            ("pipelineStage", _) => json!(
                stage_list
                    .iter()
                    .find(|st| st.key == s || st.name.eq_ignore_ascii_case(s))
                    .map_or(s, |st| st.key.as_str())
            ),
            ("tags", _) => json!(
                s.split([',', ';', '|'])
                    .map(str::trim)
                    .filter(|t| !t.is_empty())
                    .collect::<Vec<_>>()
            ),
            ("value", _) => s
                .replace(',', "")
                .parse::<f64>()
                .map_or_else(|_| json!(s), |n| json!(n)),
            (_, Some(f)) if !f.options.is_empty() => json!(
                f.options
                    .iter()
                    .find(|o| o.value.eq_ignore_ascii_case(s) || o.label.eq_ignore_ascii_case(s))
                    .map_or(s, |o| o.value.as_str())
            ),
            _ => json!(s),
        };
        values.insert(k.clone(), value);
    }
    if !values.contains_key("leadType") {
        values.insert("leadType".into(), json!("business"));
    }
    if !values.contains_key("leadSource") {
        values.insert("leadSource".into(), json!("other"));
    }
    let stage = text(&values, "pipelineStage").unwrap_or_else(|| "new".into());
    values.insert(
        "stage".into(),
        json!(stages::status_for(stage_list, &stage)),
    );
    if !custom.is_empty() {
        values.insert(
            "customFields".into(),
            json!(Value::Object(custom).to_string()),
        );
    }
    values
}

async fn import(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<ImportBody>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    if b.rows.is_empty() {
        return Err(refuse("The file has no rows to import."));
    }
    if b.rows.len() > MAX_IMPORT {
        return Err(refuse(format!(
            "This file has {} rows — split it into files of up to {MAX_IMPORT}.",
            b.rows.len()
        )));
    }
    let records = &state.records;
    let (stage_list, _) = store::stages_of(&records.db, &org).await?;
    let mut known: Vec<(String, Map<String, Value>)> = leads_of(records, &org)
        .await?
        .into_iter()
        .map(|r| (r.id, r.values))
        .collect();
    let (mut inserted, mut errors) = (0, Vec::new());
    for (i, row) in b.rows.iter().enumerate() {
        let n = i + 2;
        let values = import_values(records, row, &stage_list);
        if text(&values, "name").is_none() {
            errors.push(json!({ "row": n, "message": "name is required" }));
            continue;
        }
        let dups = rules::duplicates(&values, known.iter().map(|(id, v)| (id.as_str(), v)), None);
        if let Some(d) = dups.first() {
            errors.push(json!({ "row": n, "message": format!("{} Row skipped.", rules::duplicate_message(d)) }));
            continue;
        }
        match records
            .create(&org, "leads", &values, None, &Actor::person(&w.email))
            .await
        {
            Ok(created) => {
                let _ = auto_check(None, records, &org, &created, &w.email).await;
                known.push((created.id.clone(), created.values.clone()));
                inserted += 1;
            }
            Err(e) => {
                let fields: Vec<String> = e
                    .extra
                    .as_ref()
                    .and_then(|(_, v)| v.as_object())
                    .map(|m| {
                        m.iter()
                            .map(|(k, v)| {
                                format!(
                                    "\"{k}\" {}",
                                    v.as_str()
                                        .unwrap_or("is not valid")
                                        .trim_end_matches('.')
                                        .to_lowercase()
                                )
                            })
                            .collect()
                    })
                    .unwrap_or_default();
                let message = if fields.is_empty() {
                    e.message
                } else {
                    format!("Fix these fields: {}.", fields.join("; "))
                };
                errors.push(json!({ "row": n, "message": message }));
            }
        }
    }
    Ok(Json(
        json!({ "inserted": inserted, "failed": errors.len(), "total": b.rows.len(), "errors": errors }),
    ))
}

#[derive(Deserialize)]
struct VerifyBody {
    emails: Vec<String>,
    #[serde(default)]
    origin: Option<String>,
}

pub const MAX_VERIFY: usize = 200;

async fn verify(
    State(state): State<AppState>,
    Extension(crm): Ext,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<VerifyBody>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    let mut emails: Vec<String> = Vec::new();
    for e in &b.emails {
        let e = e.trim().to_lowercase();
        if !e.is_empty() && !emails.contains(&e) {
            emails.push(e);
        }
    }
    if emails.is_empty() {
        return Err(invalid(BTreeMap::from([(
            "email".into(),
            "Enter an email address".into(),
        )])));
    }
    if emails.len() > MAX_VERIFY {
        return Err(refuse(format!(
            "Check at most {MAX_VERIFY} emails at once."
        )));
    }
    let origin = if b.origin.as_deref() == Some("bulk") {
        "bulk"
    } else {
        "single"
    };
    let leads = leads_of(&state.records, &org).await?;
    let mut domains: HashMap<String, Option<bool>> = HashMap::new();
    let mut results = Vec::new();
    for e in emails {
        let facts = rules::email_facts(&e);
        let mx = if facts.valid_format {
            match domains.get(&facts.domain) {
                Some(v) => *v,
                None => {
                    let v = checks::has_mail_server(&crm, &facts.domain).await;
                    domains.insert(facts.domain.clone(), v);
                    v
                }
            }
        } else {
            Some(false)
        };
        let status = rules::email_status(&facts, mx);
        let lead = leads
            .iter()
            .find(|l| text(&l.values, "email").is_some_and(|x| x.eq_ignore_ascii_case(&e)))
            .map(|l| l.id.clone());
        let values = obj(json!({
            "email": facts.email, "status": status, "validFormat": facts.valid_format, "hasMailServer": mx,
            "disposable": facts.disposable, "roleAccount": facts.role_account, "suggestion": facts.suggestion, "origin": origin, "lead": lead,
        }));
        let saved = state
            .records
            .create(
                &org,
                "email-checks",
                &values,
                None,
                &Actor::person(&w.email),
            )
            .await?;
        results.push(view(&saved));
    }
    Ok(Json(json!({ "results": results })))
}

// ---- Templates and broadcasts ----

async fn sender(records: &Records, org: &str) -> ApiResult<(String, String, String)> {
    let (data, _) = store::setting(&records.db, org, "email").await?;
    let d = data
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default();
    Ok((
        text(&d, "fromName").unwrap_or_default(),
        text(&d, "signature").unwrap_or_default(),
        text(&d, "footer").unwrap_or_default(),
    ))
}

async fn vars_for(
    records: &Records,
    org: &str,
    lead: &RecordView,
    stage_list: &[Stage],
    from_name: &str,
) -> BTreeMap<String, String> {
    let stage_key = text(&lead.values, "pipelineStage").unwrap_or_default();
    let stage_name = stage_list
        .iter()
        .find(|s| s.key == stage_key)
        .map_or(stage_key.clone(), |s| s.name.clone());
    let kind = text(&lead.values, "leadType").unwrap_or_default();
    let _ = org;
    rules::lead_variables(
        &lead.values,
        &stage_name,
        &type_label(records, &kind),
        from_name,
    )
}

fn with_signature(body: &str, signature: &str, footer: &str) -> String {
    let mut out = body.to_owned();
    for part in [signature, footer] {
        if !part.is_empty() && !out.contains(part) {
            out.push_str("\n\n");
            out.push_str(part);
        }
    }
    out
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RenderBody {
    #[serde(default)]
    subject: String,
    #[serde(default)]
    body: String,
    #[serde(default)]
    lead_id: Option<String>,
    /// Values typed in for the preview; they win over the lead's.
    #[serde(default)]
    values: BTreeMap<String, String>,
}

async fn render_template(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<RenderBody>,
) -> Res {
    who(&state, &headers, &org).await?;
    let records = &state.records;
    let (stage_list, _) = store::stages_of(&records.db, &org).await?;
    let (from_name, signature, footer) = sender(records, &org).await?;
    let mut vars = BTreeMap::new();
    if let Some(id) = b.lead_id.as_deref().filter(|i| !i.is_empty()) {
        let l = lead(records, &org, id).await?;
        vars = vars_for(records, &org, &l, &stage_list, &from_name).await;
    }
    vars.extend(b.values);
    let mut found = rules::placeholders(&b.subject);
    for p in rules::placeholders(&b.body) {
        if !found.contains(&p) {
            found.push(p);
        }
    }
    let unknown: Vec<&String> = found
        .iter()
        .filter(|p| !rules::LEAD_VARIABLES.contains(&p.as_str()) && !p.starts_with("custom."))
        .collect();
    Ok(Json(json!({
        "subject": rules::render(&b.subject, &vars),
        "body": with_signature(&rules::render(&b.body, &vars), &signature, &footer),
        "placeholders": found,
        "unknown": unknown,
        "variables": vars,
    })))
}

pub const MAX_BROADCAST: usize = 10_000;

struct Audience {
    eligible: Vec<(RecordView, String)>,
    skipped: BTreeMap<&'static str, usize>,
    matched: usize,
}

fn address(l: &RecordView, channel: &str) -> Option<String> {
    match channel {
        "email" => text(&l.values, "email").filter(|e| portal_engine::values::is_email(e)),
        "whatsapp" => text(&l.values, "whatsapp").or_else(|| text(&l.values, "phone")),
        _ => text(&l.values, "phone").or_else(|| text(&l.values, "whatsapp")),
    }
}

async fn audience(records: &Records, org: &str, b: &RecordView) -> ApiResult<Audience> {
    let channel = text(&b.values, "channel").unwrap_or_else(|| "email".into());
    let kind = text(&b.values, "audienceType").filter(|k| k != "any");
    let stage = text(&b.values, "audienceStage");
    let leads: Vec<RecordView> = leads_of(records, org)
        .await?
        .into_iter()
        .filter(|l| {
            kind.as_ref()
                .is_none_or(|k| text(&l.values, "leadType").as_ref() == Some(k))
        })
        .filter(|l| {
            stage
                .as_ref()
                .is_none_or(|s| text(&l.values, "pipelineStage").as_ref() == Some(s))
        })
        .collect();
    if leads.len() > MAX_BROADCAST {
        return Err(refuse(format!(
            "One broadcast takes up to {MAX_BROADCAST} leads. Narrow the filter."
        )));
    }
    let mut skipped: BTreeMap<&'static str, usize> = BTreeMap::new();
    let mut seen = HashSet::new();
    let mut eligible = Vec::new();
    let matched = leads.len();
    for l in leads {
        let reason = if l.values.get("doNotContact").and_then(Value::as_bool) == Some(true) {
            Some("do-not-contact")
        } else {
            match address(&l, &channel) {
                None => Some("no-address"),
                Some(a) if !seen.insert(a.to_lowercase()) => Some("same-address"),
                Some(a) => {
                    eligible.push((l, a));
                    None
                }
            }
        };
        if let Some(r) = reason {
            *skipped.entry(r).or_default() += 1;
        }
    }
    Ok(Audience {
        eligible,
        skipped,
        matched,
    })
}

async fn content(records: &Records, org: &str, b: &RecordView) -> ApiResult<(String, String)> {
    let mut subject = text(&b.values, "subject").unwrap_or_default();
    let mut body = text(&b.values, "message").unwrap_or_default();
    if let Some(t) = text(&b.values, "template")
        && let Some(tpl) = records
            .get(org, "email-templates", &t)
            .await?
            .filter(|r| r.deleted_at.is_none())
    {
        if subject.is_empty() {
            subject = text(&tpl.values, "subject").unwrap_or_default();
        }
        if body.is_empty() {
            body = text(&tpl.values, "body").unwrap_or_default();
        }
    }
    let channel = text(&b.values, "channel").unwrap_or_else(|| "email".into());
    if body.is_empty() {
        return Err(refuse("Write a message first."));
    }
    if channel == "email" && subject.is_empty() {
        return Err(refuse("Add a subject for an email broadcast."));
    }
    Ok((subject, body))
}

async fn broadcast(records: &Records, org: &str, id: &str) -> ApiResult<RecordView> {
    records
        .get(org, "broadcasts", id)
        .await?
        .filter(|r| r.deleted_at.is_none())
        .ok_or_else(|| ApiError::not_found("No such broadcast."))
}

async fn preview_broadcast(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> Res {
    who(&state, &headers, &org).await?;
    let records = &state.records;
    let b = broadcast(records, &org, &id).await?;
    let a = audience(records, &org, &b).await?;
    let (stage_list, _) = store::stages_of(&records.db, &org).await?;
    let (from_name, signature, footer) = sender(records, &org).await?;
    let mut samples = Vec::new();
    if let Ok((subject, body)) = content(records, &org, &b).await {
        for (l, to) in a.eligible.iter().take(3) {
            let vars = vars_for(records, &org, l, &stage_list, &from_name).await;
            samples.push(json!({ "to": to, "subject": rules::render(&subject, &vars), "body": with_signature(&rules::render(&body, &vars), &signature, &footer) }));
        }
    }
    Ok(Json(
        json!({ "matched": a.matched, "eligible": a.eligible.len(), "skipped": a.skipped, "samples": samples }),
    ))
}

async fn queue_broadcast(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    let records = &state.records;
    let b = broadcast(records, &org, &id).await?;
    if text(&b.values, "status").as_deref() != Some("draft") {
        return Err(refuse("Only a draft broadcast can be queued."));
    }
    let (subject, body) = content(records, &org, &b).await?;
    let a = audience(records, &org, &b).await?;
    if a.eligible.is_empty() {
        return Err(refuse(
            "Nobody would get this message. Change who it is for.",
        ));
    }
    let channel = text(&b.values, "channel").unwrap_or_else(|| "email".into());
    let (stage_list, _) = store::stages_of(&records.db, &org).await?;
    let (from_name, signature, footer) = sender(records, &org).await?;
    // Claim it first, so two people pressing Queue at once cannot send twice.
    let skipped: usize = a.skipped.values().sum();
    let claimed = patch(records, &org, "broadcasts", &id, &obj(json!({ "status": "queued", "total": a.eligible.len(), "skipped": skipped, "queuedAt": store::now_iso() })), Some(b.version), &w.email).await?;
    for (l, to) in &a.eligible {
        let vars = vars_for(records, &org, l, &stage_list, &from_name).await;
        let values = obj(json!({
            "recipient": to, "broadcast": &id, "lead": l.id, "channel": &channel,
            "subject": rules::render(&subject, &vars).chars().take(500).collect::<String>(),
            "body": with_signature(&rules::render(&body, &vars), &signature, &footer).chars().take(10_000).collect::<String>(),
            "status": "queued",
        }));
        records
            .create(
                &org,
                "broadcast-messages",
                &values,
                Some(format!("crm.broadcasts:{id}")),
                &Actor::person(&w.email),
            )
            .await?;
    }
    Ok(Json(
        json!({ "broadcast": view(&claimed), "queued": a.eligible.len(), "skipped": a.skipped }),
    ))
}

async fn cancel_broadcast(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    let records = &state.records;
    let b = broadcast(records, &org, &id).await?;
    if !matches!(
        text(&b.values, "status").as_deref(),
        Some("draft" | "queued")
    ) {
        return Err(refuse("This broadcast has already been cancelled."));
    }
    let saved = patch(
        records,
        &org,
        "broadcasts",
        &id,
        &obj(json!({ "status": "cancelled" })),
        Some(b.version),
        &w.email,
    )
    .await?;
    let mut stopped = 0;
    for m in records
        .all(
            &org,
            "broadcast-messages",
            &obj(json!({ "broadcast": &id, "status": "queued" })),
        )
        .await?
    {
        patch(
            records,
            &org,
            "broadcast-messages",
            &m.id,
            &obj(json!({ "status": "skipped", "error": "Broadcast cancelled." })),
            None,
            &w.email,
        )
        .await?;
        stopped += 1;
    }
    Ok(Json(
        json!({ "broadcast": view(&saved), "stopped": stopped }),
    ))
}
