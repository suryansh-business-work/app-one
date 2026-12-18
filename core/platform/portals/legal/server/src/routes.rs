//! The Legal API (under /api, behind the engine's write guard). These routes do what a plain record write cannot:
//! hand out reference numbers, keep every superseded wording of a document or policy, lock a record once it is
//! signed, record acceptances once per wording, and close grievances and appeals with who did it and when.

use crate::Legal;
use crate::rules::{
    self, AcceptanceInput, AppealInput, ContractInput, DocumentInput, GrievanceInput, OfficerInput,
    PolicyInput, SignatureInput, Wording, text,
};
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use mongodb::bson::doc;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::{AppState, limited};
use portal_engine::records::{Actor, Outcome, RecordView, Records};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::sync::Arc;

/// The routes; the extension itself holds no state.
pub fn router(_ext: Arc<Legal>) -> Router<AppState> {
    Router::new()
        .route("/o/{org}/legal/documents", post(create_document))
        .route(
            "/o/{org}/legal/documents/{id}",
            put(edit_document).delete(delete_document),
        )
        .route("/o/{org}/legal/documents/{id}/active", post(set_active))
        .route("/o/{org}/legal/documents/{id}/clone", post(clone_document))
        .route(
            "/o/{org}/legal/documents/{id}/versions",
            get(document_versions),
        )
        .route("/o/{org}/legal/contracts", post(create_contract))
        .route("/o/{org}/legal/contracts/{id}", put(edit_contract))
        .route(
            "/o/{org}/legal/contracts/{id}/archive",
            post(archive_contract),
        )
        .route("/o/{org}/legal/sign/{module}/{id}", post(sign))
        .route("/o/{org}/legal/policies", post(create_policy))
        .route("/o/{org}/legal/policies/{id}", put(edit_policy))
        .route(
            "/o/{org}/legal/policies/{id}/versions",
            get(policy_versions),
        )
        .route("/o/{org}/legal/policies/{id}/reach", get(reach))
        .route("/o/{org}/legal/policies/{id}/notify", post(notify))
        .route("/o/{org}/legal/acceptances", post(accept))
        .route(
            "/o/{org}/legal/acceptances/{id}/detail",
            get(acceptance_detail),
        )
        .route(
            "/o/{org}/legal/grievance-officer",
            get(officer).put(save_officer),
        )
        .route("/o/{org}/legal/grievances", post(create_grievance))
        .route(
            "/o/{org}/legal/grievances/{id}/status",
            post(grievance_status),
        )
        .route("/o/{org}/legal/appeals", post(create_appeal))
        .route("/o/{org}/legal/appeals/{id}/decide", post(decide))
}

pub const MANAGERS_ONLY: &str = "Only owners and admins of the organization can do this";
pub const DOCUMENT_LOCKED: &str = "This document is signed and can no longer be edited.";
pub const CONTRACT_LOCKED: &str = "This contract is signed and can no longer be edited.";
pub const SLUG_TAKEN: &str = "A policy with this slug already exists";
pub const POLICY_NOT_FOUND: &str = "Policy not found";
pub const ALREADY_DECIDED: &str = "This appeal has already been decided";
pub const ALREADY_NOTIFIED: &str =
    "Everyone who accepted this policy has already been told about this wording";

fn refuse(message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, message)
}

fn clash(message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::CONFLICT, message)
}

fn field_error(key: &str, message: &str) -> ApiError {
    ApiError::invalid([(key.to_owned(), message.to_owned())].into_iter().collect())
}

/// The signed-in member's email.
async fn viewer(state: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<String> {
    let (user, _) = state.org(headers, org).await?;
    Ok(user.email)
}

/// The signed-in owner's or admin's email; plain members are refused.
async fn manager(state: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<String> {
    let (user, access) = state.org(headers, org).await?;
    if limited(&user, &access) {
        return Err(ApiError::forbidden(MANAGERS_ONLY));
    }
    Ok(user.email)
}

async fn find(
    records: &Records,
    org: &str,
    module: &str,
    id: &str,
    what: &str,
) -> ApiResult<RecordView> {
    records
        .get(org, module, id)
        .await?
        .filter(|r| r.deleted_at.is_none())
        .ok_or_else(|| ApiError::not_found(format!("{what} not found")))
}

/// Writes `set` over the record's current values, refusing when someone else saved it since `version` was read.
async fn save(
    records: &Records,
    org: &str,
    module: &str,
    current: &RecordView,
    set: Map<String, Value>,
    version: Option<i64>,
    email: &str,
) -> ApiResult<RecordView> {
    let mut values = current.values.clone();
    values.extend(set);
    let version = version.unwrap_or(current.version);
    match records
        .update(
            org,
            module,
            &current.id,
            &values,
            version,
            &Actor::person(email),
        )
        .await?
    {
        Outcome::Done(v) => Ok(v),
        Outcome::Conflict(now) => Err(ApiError::conflict(now.json())),
        Outcome::NotFound => Err(ApiError::not_found("That record no longer exists.")),
    }
}

/// The highest reference handed out in `module` (deleted records included, so a number is never reused).
async fn last_number(
    records: &Records,
    org: &str,
    module: &str,
    field: &str,
    prefix: &str,
) -> ApiResult<Option<String>> {
    let path = format!("values.{field}");
    let found = records
        .coll(module)
        .find_one(doc! { "orgId": org, &path: { "$regex": format!("^{prefix}-[0-9]+$") } })
        .sort(doc! { &path: -1 })
        .await?;
    Ok(found
        .as_ref()
        .and_then(|d| d.get_document("values").ok())
        .and_then(|v| v.get_str(field).ok())
        .map(str::to_owned))
}

/// Creates a record with the next reference number in `field`, trying again when two people took the same one.
async fn create_numbered(
    records: &Records,
    org: &str,
    module: &str,
    field: &str,
    prefix: &str,
    mut values: Map<String, Value>,
    email: &str,
) -> ApiResult<RecordView> {
    let mut tries = 0;
    loop {
        let last = last_number(records, org, module, field, prefix).await?;
        values.insert(
            field.into(),
            json!(rules::next_number(prefix, last.as_deref())),
        );
        match records
            .create(org, module, &values, None, &Actor::person(email))
            .await
        {
            Err(e) if tries < 4 && taken(&e, field) => tries += 1,
            other => return other,
        }
    }
}

fn taken(e: &ApiError, field: &str) -> bool {
    e.status == StatusCode::UNPROCESSABLE_ENTITY
        && e.extra
            .as_ref()
            .and_then(|(_, v)| v.get(field))
            .and_then(Value::as_str)
            .is_some_and(|m| m.contains("already uses"))
}

/// Keeps at most [`rules::MAX_VERSIONS`] versions of a record: the oldest beyond that are deleted.
async fn trim_versions(
    records: &Records,
    org: &str,
    module: &str,
    link: &str,
    id: &str,
    email: &str,
) -> ApiResult<()> {
    let all = records
        .all(org, module, &Map::from_iter([(link.to_owned(), json!(id))]))
        .await?;
    let extra = all.len().saturating_sub(rules::MAX_VERSIONS);
    for old in all.iter().take(extra) {
        records
            .set_deleted(org, module, &old.id, true, None, &Actor::person(email))
            .await?;
    }
    Ok(())
}

fn count(values: &Map<String, Value>, key: &str) -> i64 {
    values
        .get(key)
        .and_then(Value::as_f64)
        .map_or(0, |n| n as i64)
}

fn is_signed(r: &RecordView) -> bool {
    text(&r.values, "signingStatus").as_deref() == Some("signed")
}

// ---- Documents ----

async fn create_document(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<DocumentInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let email = viewer(&state, &headers, &org).await?;
    let mut values = rules::check_new_document(
        &input,
        &state.records.choices(&org, "documents", "category"),
    )
    .map_err(ApiError::invalid)?;
    values.insert("active".into(), json!(true));
    values.insert("signingStatus".into(), json!("unsigned"));
    values.insert("versionCount".into(), json!(0));
    let doc = create_numbered(
        &state.records,
        &org,
        "documents",
        "documentNo",
        "DOC",
        values,
        &email,
    )
    .await?;
    Ok((StatusCode::CREATED, Json(doc.json())))
}

/// An edit of a document's wording keeps what it replaced as a version; a signed document cannot change.
async fn edit_document(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<DocumentInput>,
) -> ApiResult<Json<Value>> {
    let email = viewer(&state, &headers, &org).await?;
    let records = &state.records;
    let current = find(records, &org, "documents", &id, "Document").await?;
    if is_signed(&current) {
        return Err(refuse(DOCUMENT_LOCKED));
    }
    let mut set = rules::check_document_edit(
        &input,
        &state.records.choices(&org, "documents", "category"),
    )
    .map_err(ApiError::invalid)?;
    let before = rules::document_snapshot(&current.values);
    let mut after = current.values.clone();
    after.extend(set.clone());
    let changed = before != rules::document_snapshot(&after);
    if changed {
        set.insert(
            "versionCount".into(),
            json!(count(&current.values, "versionCount") + 1),
        );
    }
    let saved = save(
        records,
        &org,
        "documents",
        &current,
        set,
        input.version,
        &email,
    )
    .await?;
    if changed {
        let mut version = before;
        version.insert("document".into(), json!(id));
        version.insert(
            "versionNo".into(),
            json!(count(&current.values, "versionCount") + 1),
        );
        version.insert("editedBy".into(), json!(email));
        records
            .create(
                &org,
                "document-versions",
                &version,
                None,
                &Actor::person(&email),
            )
            .await?;
        trim_versions(records, &org, "document-versions", "document", &id, &email).await?;
    }
    Ok(Json(saved.json()))
}

#[derive(Deserialize)]
struct ActiveInput {
    active: bool,
    version: Option<i64>,
}

async fn set_active(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<ActiveInput>,
) -> ApiResult<Json<Value>> {
    let email = viewer(&state, &headers, &org).await?;
    let current = find(&state.records, &org, "documents", &id, "Document").await?;
    let set = Map::from_iter([("active".to_owned(), json!(input.active))]);
    Ok(Json(
        save(
            &state.records,
            &org,
            "documents",
            &current,
            set,
            input.version,
            &email,
        )
        .await?
        .json(),
    ))
}

#[derive(Deserialize)]
struct VersionQuery {
    version: Option<i64>,
}

/// Deletes a document (soft, like every record). Any member may delete an unsigned document; a signed one only an
/// owner or admin, since it is a record of what people agreed to.
async fn delete_document(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    axum::extract::Query(q): axum::extract::Query<VersionQuery>,
) -> ApiResult<StatusCode> {
    let email = viewer(&state, &headers, &org).await?;
    let current = find(&state.records, &org, "documents", &id, "Document").await?;
    if is_signed(&current) {
        manager(&state, &headers, &org).await?;
    }
    match state
        .records
        .set_deleted(
            &org,
            "documents",
            &id,
            true,
            Some(q.version.unwrap_or(current.version)),
            &Actor::person(&email),
        )
        .await?
    {
        Outcome::Done(_) => Ok(StatusCode::NO_CONTENT),
        Outcome::NotFound => Err(ApiError::not_found("Document not found")),
        Outcome::Conflict(_) => Err(clash(
            "Someone else changed this document. Reload it and try again.",
        )),
    }
}

/// A new, unsigned document with the same wording, under its own number and without the history.
async fn clone_document(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let email = viewer(&state, &headers, &org).await?;
    let source = find(&state.records, &org, "documents", &id, "Document").await?;
    let mut values = rules::clone_values(&source.values);
    values.insert("active".into(), json!(true));
    values.insert("signingStatus".into(), json!("unsigned"));
    values.insert("versionCount".into(), json!(0));
    let doc = create_numbered(
        &state.records,
        &org,
        "documents",
        "documentNo",
        "DOC",
        values,
        &email,
    )
    .await?;
    Ok((StatusCode::CREATED, Json(doc.json())))
}

/// The document's earlier wordings, newest first.
async fn document_versions(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    viewer(&state, &headers, &org).await?;
    find(&state.records, &org, "documents", &id, "Document").await?;
    let mut all = state
        .records
        .all(
            &org,
            "document-versions",
            &Map::from_iter([("document".to_owned(), json!(id))]),
        )
        .await?;
    all.reverse();
    Ok(Json(
        json!({ "items": all.iter().map(RecordView::json).collect::<Vec<_>>() }),
    ))
}

// ---- Contracts ----

async fn create_contract(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<ContractInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let email = viewer(&state, &headers, &org).await?;
    let mut values = rules::check_contract(
        &input,
        true,
        &state.records.choices(&org, "contracts", "type"),
    )
    .map_err(ApiError::invalid)?;
    values.insert("signingStatus".into(), json!("unsigned"));
    let c = create_numbered(
        &state.records,
        &org,
        "contracts",
        "contractNo",
        "CTR",
        values,
        &email,
    )
    .await?;
    Ok((StatusCode::CREATED, Json(c.json())))
}

async fn edit_contract(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<ContractInput>,
) -> ApiResult<Json<Value>> {
    let email = viewer(&state, &headers, &org).await?;
    let current = find(&state.records, &org, "contracts", &id, "Contract").await?;
    if is_signed(&current) {
        return Err(refuse(CONTRACT_LOCKED));
    }
    let set = rules::check_contract(
        &input,
        false,
        &state.records.choices(&org, "contracts", "type"),
    )
    .map_err(ApiError::invalid)?;
    Ok(Json(
        save(
            &state.records,
            &org,
            "contracts",
            &current,
            set,
            input.version,
            &email,
        )
        .await?
        .json(),
    ))
}

#[derive(Deserialize, Default)]
struct VersionInput {
    version: Option<i64>,
}

/// Archiving keeps the contract (and its signatures) but takes it out of force.
async fn archive_contract(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    body: Option<Json<VersionInput>>,
) -> ApiResult<Json<Value>> {
    let email = viewer(&state, &headers, &org).await?;
    let current = find(&state.records, &org, "contracts", &id, "Contract").await?;
    let set = Map::from_iter([("status".to_owned(), json!("archived"))]);
    let version = body.and_then(|b| b.0.version);
    Ok(Json(
        save(
            &state.records,
            &org,
            "contracts",
            &current,
            set,
            version,
            &email,
        )
        .await?
        .json(),
    ))
}

/// The signed-in person signs a document or contract. Once nobody listed is left unsigned the record locks: a
/// draft contract becomes active.
async fn sign(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, module, id)): Path<(String, String, String)>,
    Json(input): Json<SignatureInput>,
) -> ApiResult<Json<Value>> {
    let what = match module.as_str() {
        "documents" => "document",
        "contracts" => "contract",
        _ => {
            return Err(ApiError::not_found(
                "Only documents and contracts are signed",
            ));
        }
    };
    let email = viewer(&state, &headers, &org).await?;
    let current = find(
        &state.records,
        &org,
        &module,
        &id,
        if what == "document" {
            "Document"
        } else {
            "Contract"
        },
    )
    .await?;
    if is_signed(&current) {
        return Err(clash(format!("This {what} is already signed.")));
    }
    let clean = rules::check_signature(&input).map_err(ApiError::invalid)?;
    let now = rules::now_rfc3339();
    let mut list = rules::signatories_of(&current.values);
    let finalized = rules::apply_signature(&mut list, &email, &clean, &now);
    let mut files: Vec<Value> = match current.values.get("signatures") {
        Some(Value::Array(a)) => a.clone(),
        _ => Vec::new(),
    };
    files.retain(|f| f.get("id").and_then(Value::as_str) != Some(clean.file_id.as_str()));
    files.push(json!({ "id": clean.file_id }));
    let keep = files.len().saturating_sub(10);
    files.drain(..keep);
    let mut set = Map::from_iter([
        (
            "signatories".to_owned(),
            json!(serde_json::to_string(&list).unwrap_or_default()),
        ),
        ("signatures".to_owned(), Value::Array(files)),
    ]);
    if finalized {
        set.insert("signingStatus".into(), json!("signed"));
        set.insert("signedAt".into(), json!(now));
        if module == "contracts" {
            let status = text(&current.values, "status").unwrap_or_default();
            set.insert("status".into(), json!(rules::status_after_signing(&status)));
        }
    }
    Ok(Json(
        save(&state.records, &org, &module, &current, set, None, &email)
            .await?
            .json(),
    ))
}

// ---- Policies ----

async fn slug_taken(
    records: &Records,
    org: &str,
    slug: &str,
    except: Option<&str>,
) -> ApiResult<bool> {
    Ok(records
        .all(
            org,
            "policies",
            &Map::from_iter([("slug".to_owned(), json!(slug))]),
        )
        .await?
        .iter()
        .any(|p| Some(p.id.as_str()) != except))
}

fn consent_errors(values: &Map<String, Value>) -> ApiResult<()> {
    if text(values, "category").as_deref() != Some("consent") {
        return Ok(());
    }
    let e = rules::check_consent(
        &text(values, "title").unwrap_or_default(),
        values
            .get("content")
            .and_then(Value::as_str)
            .unwrap_or_default(),
    );
    if e.is_empty() {
        Ok(())
    } else {
        Err(ApiError::invalid(e))
    }
}

async fn create_policy(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<PolicyInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let email = viewer(&state, &headers, &org).await?;
    let mut values = rules::check_policy(
        &input,
        true,
        &state.records.choices(&org, "policies", "category"),
    )
    .map_err(ApiError::invalid)?;
    consent_errors(&values)?;
    let slug = text(&values, "slug").unwrap_or_default();
    if slug_taken(&state.records, &org, &slug, None).await? {
        return Err(field_error("slug", SLUG_TAKEN));
    }
    values.insert("editedBy".into(), json!(email));
    values.insert("versionCount".into(), json!(0));
    let p = create_numbered(
        &state.records,
        &org,
        "policies",
        "policyNo",
        "POL",
        values,
        &email,
    )
    .await?;
    Ok((StatusCode::CREATED, Json(p.json())))
}

/// Saving new wording keeps the old one as a version, written by whoever wrote it; when asked, everyone who
/// accepted the policy is told.
async fn edit_policy(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<PolicyInput>,
) -> ApiResult<Json<Value>> {
    let (user, access) = state.org(&headers, &org).await?;
    let email = user.email.clone();
    let records = &state.records;
    let current = find(records, &org, "policies", &id, "Policy").await?;
    let mut set = rules::check_policy(
        &input,
        false,
        &state.records.choices(&org, "policies", "category"),
    )
    .map_err(ApiError::invalid)?;
    let mut after = current.values.clone();
    after.extend(set.clone());
    consent_errors(&after)?;
    if let Some(slug) = text(&set, "slug")
        && slug_taken(records, &org, &slug, Some(&id)).await?
    {
        return Err(field_error("slug", SLUG_TAKEN));
    }
    let before_hash = rules::content_hash(
        current
            .values
            .get("content")
            .and_then(Value::as_str)
            .unwrap_or_default(),
    );
    let after_hash = rules::content_hash(
        after
            .get("content")
            .and_then(Value::as_str)
            .unwrap_or_default(),
    );
    let reworded =
        before_hash != after_hash || text(&current.values, "title") != text(&after, "title");
    let wants_notice = input.notify == Some(true) && before_hash != after_hash;
    if wants_notice && limited(&user, &access) {
        return Err(ApiError::forbidden(MANAGERS_ONLY));
    }
    if reworded {
        set.insert("editedBy".into(), json!(email));
        set.insert(
            "versionCount".into(),
            json!(count(&current.values, "versionCount") + 1),
        );
    }
    let saved = save(
        records,
        &org,
        "policies",
        &current,
        set,
        input.version,
        &email,
    )
    .await?;
    if reworded {
        let mut version = rules::policy_snapshot(&current.values);
        version.insert("policy".into(), json!(id));
        version.insert(
            "versionNo".into(),
            json!(count(&current.values, "versionCount") + 1),
        );
        if text(&version, "editedBy").is_none() {
            version.insert("editedBy".into(), json!(current.created_by));
        }
        records
            .create(
                &org,
                "policy-versions",
                &version,
                None,
                &Actor::person(&email),
            )
            .await?;
        trim_versions(records, &org, "policy-versions", "policy", &id, &email).await?;
    }
    let mut notified = 0;
    let mut policy = saved;
    if wants_notice && text(&policy.values, "status").as_deref() == Some("published") {
        let summary = input.notify_summary.clone().unwrap_or_default();
        (policy, notified) = send_notices(records, &org, &policy, &summary, &email).await?;
    }
    Ok(Json(
        json!({ "policy": policy.json(), "notified": notified }),
    ))
}

fn wording_of(r: &RecordView, current: bool) -> Wording {
    Wording {
        id: r.id.clone(),
        version_no: 0,
        title: text(&r.values, "title").unwrap_or_default(),
        slug: text(&r.values, "slug").unwrap_or_default(),
        content: r
            .values
            .get("content")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned(),
        content_hash: text(&r.values, "contentHash").unwrap_or_default(),
        edited_by: text(&r.values, "editedBy").unwrap_or_else(|| r.created_by.clone()),
        created_at: if current {
            r.updated_at.clone()
        } else {
            r.created_at.clone()
        },
        is_current: current,
    }
}

async fn history(records: &Records, org: &str, policy: &RecordView) -> ApiResult<Vec<Wording>> {
    let stored = records
        .all(
            org,
            "policy-versions",
            &Map::from_iter([("policy".to_owned(), json!(policy.id))]),
        )
        .await?
        .iter()
        .map(|v| wording_of(v, false))
        .collect();
    Ok(rules::policy_history(stored, wording_of(policy, true)))
}

async fn policy_versions(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    viewer(&state, &headers, &org).await?;
    let policy = find(&state.records, &org, "policies", &id, "Policy").await?;
    let mut all = history(&state.records, &org, &policy).await?;
    all.reverse();
    Ok(Json(json!({ "items": all })))
}

/// Everyone who accepted any wording of the policy, once each.
async fn audience(records: &Records, org: &str, policy: &str) -> ApiResult<Vec<(String, String)>> {
    let rows: Vec<(String, String)> = records
        .all(
            org,
            "acceptances",
            &Map::from_iter([("policy".to_owned(), json!(policy))]),
        )
        .await?
        .iter()
        .map(|a| {
            (
                text(&a.values, "email").unwrap_or_default(),
                text(&a.values, "name").unwrap_or_default(),
            )
        })
        .collect();
    Ok(rules::recipients(&rows))
}

/// How many people a change notice would reach.
async fn reach(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    viewer(&state, &headers, &org).await?;
    let policy = find(&state.records, &org, "policies", &id, "Policy").await?;
    let people = audience(&state.records, &org, &id).await?;
    let hash = rules::content_hash(
        policy
            .values
            .get("content")
            .and_then(Value::as_str)
            .unwrap_or_default(),
    );
    Ok(Json(json!({
        "count": people.len(),
        "alreadyNotified": text(&policy.values, "lastNotifiedHash").as_deref() == Some(hash.as_str()),
        "lastNotifiedAt": policy.values.get("lastNotifiedAt"),
        "lastNotifiedCount": policy.values.get("lastNotifiedCount"),
    })))
}

/// Queues one notice per person (the Communications portal sends them) and stamps the policy.
async fn send_notices(
    records: &Records,
    org: &str,
    policy: &RecordView,
    summary: &str,
    email: &str,
) -> ApiResult<(RecordView, usize)> {
    let people = audience(records, org, &policy.id).await?;
    let hash = rules::content_hash(
        policy
            .values
            .get("content")
            .and_then(Value::as_str)
            .unwrap_or_default(),
    );
    let title = text(&policy.values, "title").unwrap_or_default();
    for (to, name) in &people {
        let values = Map::from_iter([
            ("email".to_owned(), json!(to)),
            ("name".to_owned(), json!(name)),
            ("policy".to_owned(), json!(policy.id)),
            ("policyTitle".to_owned(), json!(title)),
            ("summary".to_owned(), json!(summary.trim())),
            (
                "policyUrl".to_owned(),
                policy.values.get("url").cloned().unwrap_or(Value::Null),
            ),
            ("contentHash".to_owned(), json!(hash)),
            ("status".to_owned(), json!("queued")),
        ]);
        records
            .create(org, "notices", &values, None, &Actor::person(email))
            .await?;
    }
    let set = Map::from_iter([
        ("lastNotifiedAt".to_owned(), json!(rules::now_rfc3339())),
        ("lastNotifiedCount".to_owned(), json!(people.len())),
        ("lastNotifiedHash".to_owned(), json!(hash)),
    ]);
    let saved = save(records, org, "policies", policy, set, None, email).await?;
    Ok((saved, people.len()))
}

#[derive(Deserialize, Default)]
struct NotifyInput {
    summary: Option<String>,
}

async fn notify(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<NotifyInput>,
) -> ApiResult<Json<Value>> {
    let email = manager(&state, &headers, &org).await?;
    let policy = find(&state.records, &org, "policies", &id, "Policy").await?;
    if text(&policy.values, "status").as_deref() != Some("published") {
        return Err(refuse("Publish the policy before telling people about it"));
    }
    let hash = rules::content_hash(
        policy
            .values
            .get("content")
            .and_then(Value::as_str)
            .unwrap_or_default(),
    );
    if text(&policy.values, "lastNotifiedHash").as_deref() == Some(hash.as_str()) {
        return Err(clash(ALREADY_NOTIFIED));
    }
    let summary = input.summary.unwrap_or_default();
    if summary.chars().count() > rules::NOTE_MAX {
        return Err(field_error(
            "summary",
            "Please keep the summary under 1000 characters",
        ));
    }
    let (policy, notified) = send_notices(&state.records, &org, &policy, &summary, &email).await?;
    Ok(Json(
        json!({ "policy": policy.json(), "notified": notified }),
    ))
}

// ---- Acceptances ----

/// Records that someone accepted the current wording of each policy: accepting the same wording again refreshes
/// the record instead of adding another.
async fn accept(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<AcceptanceInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let email = viewer(&state, &headers, &org).await?;
    let clean = rules::check_acceptance(&input).map_err(ApiError::invalid)?;
    let records = &state.records;
    let mut policies = Vec::new();
    for id in &clean.policy_ids {
        let p = records
            .get(&org, "policies", id)
            .await?
            .filter(|p| {
                p.deleted_at.is_none() && text(&p.values, "status").as_deref() == Some("published")
            })
            .ok_or_else(|| field_error("policyIds", POLICY_NOT_FOUND))?;
        policies.push(p);
    }
    let now = rules::now_rfc3339();
    let mut saved = Vec::new();
    for p in &policies {
        let hash = rules::content_hash(
            p.values
                .get("content")
                .and_then(Value::as_str)
                .unwrap_or_default(),
        );
        let values = Map::from_iter([
            ("email".to_owned(), json!(clean.email)),
            ("name".to_owned(), json!(clean.name)),
            ("policy".to_owned(), json!(p.id)),
            (
                "policyNo".to_owned(),
                p.values.get("policyNo").cloned().unwrap_or(Value::Null),
            ),
            (
                "policyTitle".to_owned(),
                p.values.get("title").cloned().unwrap_or(Value::Null),
            ),
            (
                "policySlug".to_owned(),
                p.values.get("slug").cloned().unwrap_or(Value::Null),
            ),
            ("contentHash".to_owned(), json!(hash)),
            ("policyUpdatedAt".to_owned(), json!(p.updated_at)),
            ("method".to_owned(), json!(clean.method)),
            ("surface".to_owned(), json!(clean.surface)),
            ("signedName".to_owned(), json!(clean.signed_name)),
            ("organization".to_owned(), json!(clean.organization)),
            ("acceptedAt".to_owned(), json!(now)),
        ]);
        let existing = records
            .all(
                &org,
                "acceptances",
                &Map::from_iter([
                    ("email".to_owned(), json!(clean.email)),
                    ("policy".to_owned(), json!(p.id)),
                    ("contentHash".to_owned(), json!(hash)),
                ]),
            )
            .await?
            .into_iter()
            .next();
        let row = match existing {
            Some(a) => save(records, &org, "acceptances", &a, values, None, &email).await?,
            None => {
                records
                    .create(&org, "acceptances", &values, None, &Actor::person(&email))
                    .await?
            }
        };
        saved.push(row.json());
    }
    Ok((StatusCode::CREATED, Json(json!({ "items": saved }))))
}

/// One acceptance in full: the wording that was accepted, every wording since, the person's other acceptances and
/// the published policies they have not accepted in their current wording.
async fn acceptance_detail(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    viewer(&state, &headers, &org).await?;
    let records = &state.records;
    let acceptance = find(records, &org, "acceptances", &id, "Acceptance").await?;
    let email = text(&acceptance.values, "email").unwrap_or_default();
    let hash = text(&acceptance.values, "contentHash").unwrap_or_default();
    let policy = match text(&acceptance.values, "policy") {
        Some(p) => records
            .get(&org, "policies", &p)
            .await?
            .filter(|p| p.deleted_at.is_none()),
        None => None,
    };
    let versions = match &policy {
        Some(p) => history(records, &org, p).await?,
        None => Vec::new(),
    };
    let accepted_version = versions
        .iter()
        .rev()
        .find(|w| w.content_hash == hash)
        .cloned();
    let mut mine = records
        .all(
            &org,
            "acceptances",
            &Map::from_iter([("email".to_owned(), json!(email))]),
        )
        .await?;
    mine.sort_by_key(|a| std::cmp::Reverse(text(&a.values, "acceptedAt")));
    let accepted: Vec<String> = mine
        .iter()
        .map(|a| {
            rules::acceptance_key(
                &text(&a.values, "policy").unwrap_or_default(),
                &text(&a.values, "contentHash").unwrap_or_default(),
            )
        })
        .collect();
    let outstanding: Vec<Value> = records
        .all(
            &org,
            "policies",
            &Map::from_iter([("status".to_owned(), json!("published"))]),
        )
        .await?
        .iter()
        .filter(|p| p.values.get("requiresAcceptance").and_then(Value::as_bool) != Some(false))
        .filter(|p| {
            let h = rules::content_hash(
                p.values
                    .get("content")
                    .and_then(Value::as_str)
                    .unwrap_or_default(),
            );
            !accepted.contains(&rules::acceptance_key(&p.id, &h))
        })
        .map(RecordView::json)
        .collect();
    mine.truncate(rules::PERSON_ACCEPTANCES);
    Ok(Json(json!({
        "acceptance": acceptance.json(),
        "policy": policy.as_ref().map(RecordView::json),
        "acceptedVersion": accepted_version,
        "isCurrent": accepted_version.as_ref().is_some_and(|w| w.is_current),
        "policyHistory": versions,
        "personAcceptances": mine.iter().map(RecordView::json).collect::<Vec<_>>(),
        "outstanding": outstanding,
    })))
}

// ---- Grievance officer ----

async fn current_officer(records: &Records, org: &str) -> ApiResult<Option<RecordView>> {
    Ok(records
        .all(org, "grievance-officer", &Map::new())
        .await?
        .into_iter()
        .next())
}

async fn officer(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    viewer(&state, &headers, &org).await?;
    let found = current_officer(&state.records, &org).await?;
    Ok(Json(
        json!({ "officer": found.as_ref().map(RecordView::json) }),
    ))
}

#[derive(Deserialize)]
struct OfficerBody {
    #[serde(flatten)]
    input: OfficerInput,
    version: Option<i64>,
}

/// The one grievance officer the organization publishes: saved over the last one.
async fn save_officer(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(body): Json<OfficerBody>,
) -> ApiResult<Json<Value>> {
    let email = manager(&state, &headers, &org).await?;
    let values = rules::check_officer(&body.input).map_err(ApiError::invalid)?;
    let saved = match current_officer(&state.records, &org).await? {
        Some(o) => {
            save(
                &state.records,
                &org,
                "grievance-officer",
                &o,
                values,
                body.version,
                &email,
            )
            .await?
        }
        None => {
            state
                .records
                .create(
                    &org,
                    "grievance-officer",
                    &values,
                    None,
                    &Actor::person(&email),
                )
                .await?
        }
    };
    Ok(Json(json!({ "officer": saved.json() })))
}

// ---- Grievances ----

async fn create_grievance(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<GrievanceInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let email = viewer(&state, &headers, &org).await?;
    let values = rules::check_grievance(&input).map_err(ApiError::invalid)?;
    let g = create_numbered(
        &state.records,
        &org,
        "grievances",
        "grievanceNo",
        "GRV",
        values,
        &email,
    )
    .await?;
    Ok((StatusCode::CREATED, Json(g.json())))
}

#[derive(Deserialize)]
struct StatusInput {
    status: String,
    resolution: Option<String>,
    version: Option<i64>,
}

/// The officer moves a grievance along; closing it stamps when and by whom.
async fn grievance_status(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<StatusInput>,
) -> ApiResult<Json<Value>> {
    let email = manager(&state, &headers, &org).await?;
    if !rules::GRIEVANCE_STATUSES.contains(&input.status.as_str()) {
        return Err(field_error("status", "Unknown grievance status"));
    }
    let current = find(&state.records, &org, "grievances", &id, "Grievance").await?;
    let now = rules::now_rfc3339();
    let before = text(&current.values, "resolvedAt");
    let resolved_at = rules::closed_at(&input.status, before.as_deref(), &now);
    let mut set = Map::from_iter([
        ("status".to_owned(), json!(input.status)),
        (
            "resolvedAt".to_owned(),
            resolved_at.map_or(Value::Null, Value::String),
        ),
        ("handledBy".to_owned(), json!(email)),
    ]);
    if let Some(r) = &input.resolution {
        set.insert("resolution".into(), json!(rules::clip_resolution(r.trim())));
    }
    Ok(Json(
        save(
            &state.records,
            &org,
            "grievances",
            &current,
            set,
            input.version,
            &email,
        )
        .await?
        .json(),
    ))
}

// ---- Appeals ----

async fn create_appeal(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<AppealInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let email = viewer(&state, &headers, &org).await?;
    let values = rules::check_appeal(&input).map_err(ApiError::invalid)?;
    let a = create_numbered(
        &state.records,
        &org,
        "appeals",
        "appealNo",
        "APL",
        values,
        &email,
    )
    .await?;
    Ok((StatusCode::CREATED, Json(a.json())))
}

#[derive(Deserialize)]
struct DecisionInput {
    decision: String,
    note: Option<String>,
}

/// Accepts or denies a pending appeal, once.
async fn decide(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<DecisionInput>,
) -> ApiResult<Json<Value>> {
    let email = manager(&state, &headers, &org).await?;
    let current = find(&state.records, &org, "appeals", &id, "Appeal").await?;
    if text(&current.values, "status").as_deref() != Some("pending") {
        return Err(clash(ALREADY_DECIDED));
    }
    let (status, note) =
        rules::check_decision(&input.decision, input.note.as_deref()).map_err(|m| {
            field_error(
                if m.starts_with("Choose") {
                    "decision"
                } else {
                    "note"
                },
                &m,
            )
        })?;
    let set = Map::from_iter([
        ("status".to_owned(), json!(status)),
        ("decisionNote".to_owned(), json!(note)),
        ("decidedBy".to_owned(), json!(email)),
        ("decidedAt".to_owned(), json!(rules::now_rfc3339())),
    ]);
    // Two officers deciding at once: the second sees the first's decision, not a silent overwrite.
    match save(
        &state.records,
        &org,
        "appeals",
        &current,
        set,
        Some(current.version),
        &email,
    )
    .await
    {
        Err(e) if e.status == StatusCode::CONFLICT => Err(clash(ALREADY_DECIDED)),
        other => Ok(Json(other?.json())),
    }
}
