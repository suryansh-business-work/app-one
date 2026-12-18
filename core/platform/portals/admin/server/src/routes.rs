//! The Admin API (under /api, behind the engine's write guard). Reads need a member of the organization; every write
//! needs an organization owner or admin (or a platform admin), as the pages that call them do.

use crate::Admin;
use crate::approvals::{self, Decision, Refusal};
use crate::categories;
use crate::email;
use crate::people::{self, Caller};
use crate::people_routes;
use crate::rbac;
use crate::settings;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post, put};
use axum::{Extension, Json, Router};
use portal_engine::catalog::catalog;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::{AppState, limited};
use portal_engine::records::{Actor, Outcome, RecordView, Records};
use portal_engine::values::{FieldErrors, civil_from_days, days_from_civil, parse_date};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

type Ext = Extension<Arc<Admin>>;

pub fn router(ext: Arc<Admin>) -> Router<AppState> {
    Router::new()
        .route("/o/{org}/admin/roles", post(create_role))
        .route(
            "/o/{org}/admin/roles/{id}/permissions",
            put(save_permissions),
        )
        .route(
            "/o/{org}/admin/roles/{id}",
            put(update_role).delete(delete_role),
        )
        .route("/o/{org}/admin/approvals", post(raise_approval))
        .route("/o/{org}/admin/access", get(access))
        .route("/o/{org}/admin/approvals/{id}/decide", post(decide))
        .route(
            "/o/{org}/admin/settings/branding",
            get(get_branding).put(put_branding),
        )
        .route("/o/{org}/admin/settings/app", get(get_app).put(put_app))
        .route("/o/{org}/admin/categories", post(create_category))
        .route(
            "/o/{org}/admin/categories/{id}",
            put(update_category).delete(delete_category),
        )
        .route("/o/{org}/admin/email-validations", post(check_email))
        .route("/o/{org}/admin/email-validations/stats", get(email_stats))
        .route(
            "/o/{org}/admin/email-validations/{id}/revalidate",
            post(revalidate_email),
        )
        .merge(people_routes::router())
        .layer(Extension(ext))
}

// ---- Helpers ----

fn since_epoch() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

/// Now as RFC 3339 (UTC, whole seconds).
pub fn now_rfc3339() -> String {
    let secs = since_epoch();
    let days = i64::try_from(secs / 86_400).unwrap_or(0);
    let rest = secs % 86_400;
    format!(
        "{}T{:02}:{:02}:{:02}Z",
        civil_from_days(days),
        rest / 3600,
        rest % 3600 / 60,
        rest % 60
    )
}

pub fn today() -> String {
    civil_from_days(i64::try_from(since_epoch() / 86_400).unwrap_or(0))
}

/// The signed-in member's email (any role).
async fn member(state: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<String> {
    Ok(state.org(headers, org).await?.0.email)
}

/// The signed-in person's email, if they may manage the organization (owner, admin or platform admin).
async fn manager(state: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<String> {
    let (user, access) = state.org(headers, org).await?;
    if limited(&user, &access) {
        return Err(manager_only());
    }
    Ok(user.email)
}

pub fn manager_only() -> ApiError {
    ApiError::forbidden("Only organization owners and admins can do this.")
}

pub fn invalid(fields: FieldErrors) -> ApiError {
    ApiError::invalid(fields)
}

pub fn one(key: &str, message: &str) -> ApiError {
    let mut e = FieldErrors::new();
    e.insert(key.into(), message.into());
    invalid(e)
}

fn conflict_of(current: &RecordView) -> ApiError {
    ApiError::conflict(current.json())
}

pub async fn live(records: &Records, org: &str, module: &str, id: &str) -> ApiResult<RecordView> {
    records
        .get(org, module, id)
        .await?
        .filter(|r| r.deleted_at.is_none())
        .ok_or_else(|| ApiError::not_found("That record no longer exists."))
}

/// Writes `set` over the current values at `version`.
pub async fn save(
    records: &Records,
    org: &str,
    module: &str,
    current: &RecordView,
    set: Map<String, Value>,
    version: i64,
    email: &str,
) -> ApiResult<RecordView> {
    let mut values = current.values.clone();
    values.extend(set);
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
        Outcome::Conflict(c) => Err(conflict_of(&c)),
        Outcome::NotFound => Err(ApiError::not_found("That record no longer exists.")),
    }
}

pub async fn answer(
    records: &Records,
    org: &str,
    module: &str,
    view: RecordView,
) -> ApiResult<Value> {
    let m = records.module(module)?;
    let mut views = [view];
    records.with_refs(org, m, &mut views).await?;
    Ok(views[0].json())
}

#[derive(Deserialize)]
struct Versioned {
    version: Option<i64>,
}

// ---- Roles ----

#[derive(Deserialize)]
pub struct RecordInput {
    pub values: Map<String, Value>,
    pub version: Option<i64>,
}

/// The values a person may give a role (its permissions change only through `save_permissions`).
fn role_values(input: &Map<String, Value>) -> Map<String, Value> {
    ["name", "key", "description", "status"]
        .iter()
        .filter_map(|k| input.get(*k).map(|v| ((*k).to_owned(), v.clone())))
        .collect()
}

/// A new custom role, with no access until its permissions are saved.
pub async fn add_role(
    records: &Records,
    org: &str,
    by: &str,
    input: &Map<String, Value>,
) -> ApiResult<RecordView> {
    let mut values = role_values(input);
    values.insert("system".into(), json!(false));
    values.insert("permissions".into(), json!("{}"));
    values.insert("permissionCount".into(), json!(0));
    records
        .create(org, "roles", &values, None, &Actor::person(by))
        .await
}

async fn create_role(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<RecordInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let email = manager(&state, &headers, &org).await?;
    let view = add_role(&state.records, &org, &email, &input.values).await?;
    Ok((
        StatusCode::CREATED,
        Json(answer(&state.records, &org, "roles", view).await?),
    ))
}

/// A role's name, description and status. The key never changes; a system role keeps its name.
pub async fn edit_role(
    records: &Records,
    org: &str,
    by: &str,
    id: &str,
    input: &Map<String, Value>,
    version: Option<i64>,
) -> ApiResult<RecordView> {
    let current = live(records, org, "roles", id).await?;
    let mut set = role_values(input);
    set.remove("key");
    if current.values.get("system").and_then(Value::as_bool) == Some(true) {
        set.remove("name");
    }
    let version = version.unwrap_or(current.version);
    save(records, org, "roles", &current, set, version, by).await
}

async fn update_role(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<RecordInput>,
) -> ApiResult<Json<Value>> {
    let email = manager(&state, &headers, &org).await?;
    if input.version.is_none() {
        return Err(ApiError::bad_request("version is required."));
    }
    let records = &state.records;
    let view = edit_role(records, &org, &email, &id, &input.values, input.version).await?;
    Ok(Json(answer(records, &org, "roles", view).await?))
}

#[derive(Deserialize)]
struct PermissionsInput {
    permissions: Map<String, Value>,
    version: i64,
}

/// What a role may do in each portal, instead of what it could before.
pub async fn set_permissions(
    records: &Records,
    org: &str,
    by: &str,
    id: &str,
    permissions: &Map<String, Value>,
    version: Option<i64>,
) -> ApiResult<RecordView> {
    let matrix = rbac::normalize(permissions, &catalog().ids()).map_err(invalid)?;
    let current = live(records, org, "roles", id).await?;
    let set = Map::from_iter([
        (
            "permissions".to_owned(),
            json!(serde_json::to_string(&matrix).unwrap_or_default()),
        ),
        ("permissionCount".to_owned(), json!(matrix.len())),
    ]);
    let version = version.unwrap_or(current.version);
    save(records, org, "roles", &current, set, version, by).await
}

async fn save_permissions(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<PermissionsInput>,
) -> ApiResult<Json<Value>> {
    let email = manager(&state, &headers, &org).await?;
    let records = &state.records;
    let version = Some(input.version);
    let view = set_permissions(records, &org, &email, &id, &input.permissions, version).await?;
    Ok(Json(answer(records, &org, "roles", view).await?))
}

pub async fn remove_role(
    records: &Records,
    org: &str,
    by: &str,
    id: &str,
    version: Option<i64>,
) -> ApiResult<()> {
    let current = live(records, org, "roles", id).await?;
    if current.values.get("system").and_then(Value::as_bool) == Some(true) {
        return Err(ApiError::forbidden("A system role cannot be deleted."));
    }
    match records
        .set_deleted(org, "roles", id, true, version, &Actor::person(by))
        .await?
    {
        Outcome::Done(_) => Ok(()),
        Outcome::Conflict(c) => Err(conflict_of(&c)),
        Outcome::NotFound => Err(ApiError::not_found("That record no longer exists.")),
    }
}

async fn delete_role(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Query(q): Query<Versioned>,
) -> ApiResult<StatusCode> {
    let email = manager(&state, &headers, &org).await?;
    remove_role(&state.records, &org, &email, &id, q.version).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct AccessQuery {
    keys: Option<String>,
}

/// The access a set of roles gives (`?keys=a,b`), per portal: what someone holding them may do.
async fn access(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<AccessQuery>,
) -> ApiResult<Json<Value>> {
    member(&state, &headers, &org).await?;
    let wanted: Vec<String> = q
        .keys
        .unwrap_or_default()
        .split(',')
        .map(|k| k.trim().to_owned())
        .filter(|k| rbac::key_ok(k))
        .collect();
    let roles: Vec<BTreeMap<String, String>> = state
        .records
        .all(&org, "roles", &Map::new())
        .await?
        .iter()
        .filter(|r| r.values.get("status").and_then(Value::as_str) != Some("archived"))
        .filter(|r| {
            r.values
                .get("key")
                .and_then(Value::as_str)
                .is_some_and(|k| wanted.iter().any(|w| w == k))
        })
        .map(|r| rbac::parse(r.values.get("permissions")))
        .collect();
    let portals: Map<String, Value> = catalog()
        .ids()
        .into_iter()
        .map(|p| {
            let level = rbac::effective(&roles, &p);
            (p, json!(level))
        })
        .collect();
    Ok(Json(json!({ "roles": roles.len(), "portals": portals })))
}

// ---- Approvals ----

/// A new request. It starts pending, asked by `by`, and undecided, whatever is sent. Asking for access goes through
/// [`people::ask_portals`], which knows what the person has.
pub async fn raise(
    records: &Records,
    org: &str,
    by: &str,
    input: &Map<String, Value>,
) -> ApiResult<RecordView> {
    let mut values: Map<String, Value> = [
        "title",
        "type",
        "sourcePortal",
        "summary",
        "details",
        "subjectName",
        "subjectEmail",
        "dueDate",
        "attachment",
    ]
    .iter()
    .filter_map(|k| input.get(*k).map(|v| ((*k).to_owned(), v.clone())))
    .collect();
    values.insert("status".into(), json!("pending"));
    values.insert("requestedBy".into(), json!(people::address(by)));
    records
        .create(org, "approvals", &values, None, &Actor::person(by))
        .await
}

async fn raise_approval(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<RecordInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let email = member(&state, &headers, &org).await?;
    let view = raise(&state.records, &org, &email, &input.values).await?;
    Ok((
        StatusCode::CREATED,
        Json(answer(&state.records, &org, "approvals", view).await?),
    ))
}

#[derive(Deserialize)]
struct DecideInput {
    decision: String,
    notes: Option<String>,
    version: i64,
}

/// Approves or denies a request. Approving a request for portals also asks for that change of access, under the
/// reviewer's name and the same rules as on the Members page; when those refuse it, nothing is decided.
pub async fn settle(
    records: &Records,
    org: &str,
    who: &Caller,
    id: &str,
    decision: &str,
    notes: Option<&str>,
    version: Option<i64>,
) -> ApiResult<RecordView> {
    who.must_manage()?;
    let decision = Decision::parse(decision)
        .ok_or_else(|| ApiError::bad_request("Decide approve or deny."))?;
    let current = live(records, org, "approvals", id).await?;
    let version = version.unwrap_or(current.version);
    let reviewer = people::address(&who.email);
    let mut set = approvals::decide(&current.values, &reviewer, decision, notes, &now_rfc3339())
        .map_err(|r| match r {
            Refusal::AlreadyReviewed => ApiError::new(StatusCode::CONFLICT, r.message()),
            Refusal::OwnRequest => ApiError::forbidden(r.message()),
            Refusal::NotesTooLong => one("reviewNotes", r.message()),
        })?;
    if current.version != version {
        return Err(conflict_of(&current));
    }
    if str_of(&current.values, "requestedBy").is_empty() {
        set.insert(
            "requestedBy".into(),
            json!(people::address(&current.created_by)),
        );
    }
    if decision == Decision::Approve {
        people::grant_portals(records, org, who, &current).await?;
    }
    save(
        records,
        org,
        "approvals",
        &current,
        set,
        version,
        &who.email,
    )
    .await
}

async fn decide(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<DecideInput>,
) -> ApiResult<Json<Value>> {
    let who = Caller::signed_in(&state, &headers, &org).await?;
    let records = &state.records;
    let view = settle(
        records,
        &org,
        &who,
        &id,
        &input.decision,
        input.notes.as_deref(),
        Some(input.version),
    )
    .await?;
    Ok(Json(answer(records, &org, "approvals", view).await?))
}

// ---- Settings ----

/// The record of `module` whose `field` is `value` (the settings record of its kind).
pub async fn settings_record(
    records: &Records,
    org: &str,
    module: &str,
    field: &str,
    value: &str,
) -> ApiResult<Option<RecordView>> {
    let mut m = Map::new();
    m.insert(field.into(), json!(value));
    Ok(records.all(org, module, &m).await?.into_iter().next())
}

#[derive(Deserialize)]
struct SettingsInput {
    values: Map<String, Value>,
    /// The version the page edited; absent when it created the record.
    version: Option<i64>,
}

/// Saves the organization's brand; values left out stay as they are.
pub async fn save_branding(
    records: &Records,
    org: &str,
    by: &str,
    mut values: Map<String, Value>,
    version: Option<i64>,
) -> ApiResult<RecordView> {
    let errors = settings::check_branding(&values);
    if !errors.is_empty() {
        return Err(invalid(errors));
    }
    values.insert("key".into(), json!("default"));
    let existing = settings_record(records, org, "branding", "key", "default").await?;
    upsert(records, org, "branding", existing, values, version, by).await
}

/// Saves the app settings; values left out stay as they are.
pub async fn save_app(
    records: &Records,
    org: &str,
    by: &str,
    mut values: Map<String, Value>,
    version: Option<i64>,
) -> ApiResult<RecordView> {
    let errors = settings::check_app(&values);
    if !errors.is_empty() {
        return Err(invalid(errors));
    }
    values.insert("key".into(), json!("default"));
    values
        .entry("name")
        .or_insert_with(|| json!("App settings"));
    let existing = settings_record(records, org, "app-settings", "key", "default").await?;
    upsert(records, org, "app-settings", existing, values, version, by).await
}

/// Creates the settings record, or writes over it (at the page's version).
async fn upsert(
    records: &Records,
    org: &str,
    module: &str,
    existing: Option<RecordView>,
    values: Map<String, Value>,
    version: Option<i64>,
    email: &str,
) -> ApiResult<RecordView> {
    match existing {
        Some(current) => {
            let version = version.unwrap_or(current.version);
            save(records, org, module, &current, values, version, email).await
        }
        None => {
            records
                .create(org, module, &values, None, &Actor::person(email))
                .await
        }
    }
}

fn settings_answer(record: Option<&RecordView>) -> Value {
    json!({ "record": record.map(RecordView::json) })
}

async fn get_branding(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    member(&state, &headers, &org).await?;
    let r = settings_record(&state.records, &org, "branding", "key", "default").await?;
    Ok(Json(settings_answer(r.as_ref())))
}

async fn put_branding(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<SettingsInput>,
) -> ApiResult<Json<Value>> {
    let email = manager(&state, &headers, &org).await?;
    let view = save_branding(&state.records, &org, &email, input.values, input.version).await?;
    Ok(Json(settings_answer(Some(&view))))
}

async fn get_app(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    member(&state, &headers, &org).await?;
    let r = settings_record(&state.records, &org, "app-settings", "key", "default").await?;
    let mut out = settings_answer(r.as_ref());
    out["presets"] = json!({ "date": settings::DATE_PRESETS, "time": settings::TIME_PRESETS });
    out["defaults"] = json!({ "minSignupAge": settings::DEFAULT_AGE });
    Ok(Json(out))
}

async fn put_app(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<SettingsInput>,
) -> ApiResult<Json<Value>> {
    let email = manager(&state, &headers, &org).await?;
    let view = save_app(&state.records, &org, &email, input.values, input.version).await?;
    Ok(Json(settings_answer(Some(&view))))
}

// ---- Categories ----

#[derive(Deserialize)]
struct CategoryInput {
    values: Map<String, Value>,
    version: Option<i64>,
}

pub fn str_of<'a>(v: &'a Map<String, Value>, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("").trim()
}

/// Field checks and the sibling-name rule; the parent is checked by the caller.
async fn check_category(
    records: &Records,
    org: &str,
    values: &Map<String, Value>,
    parent: Option<&str>,
    except: Option<&str>,
) -> ApiResult<String> {
    let name = str_of(values, "name");
    let errors = categories::check_fields(
        name,
        str_of(values, "description"),
        str_of(values, "icon"),
        values.get("sortOrder").and_then(Value::as_f64),
    );
    if !errors.is_empty() {
        return Err(invalid(errors));
    }
    let slug = categories::slugify(name);
    let clash = records
        .all(org, "categories", &Map::new())
        .await?
        .into_iter()
        .any(|c| {
            Some(c.id.as_str()) != except
                && c.values.get("parent").and_then(Value::as_str) == parent
                && categories::slugify(str_of(&c.values, "name")) == slug
        });
    if clash {
        return Err(one("name", "A sibling with that name already exists"));
    }
    Ok(slug)
}

/// A new category; the level decides what may be its parent.
pub async fn add_category(
    records: &Records,
    org: &str,
    by: &str,
    mut values: Map<String, Value>,
) -> ApiResult<RecordView> {
    let level = str_of(&values, "level").to_owned();
    let parent_id = Some(str_of(&values, "parent").to_owned()).filter(|s| !s.is_empty());
    let parent_level = match &parent_id {
        Some(id) => {
            let p = records
                .get(org, "categories", id)
                .await?
                .filter(|r| r.deleted_at.is_none())
                .ok_or_else(|| one("parent", "Choose an existing category."))?;
            Some(str_of(&p.values, "level").to_owned())
        }
        None => None,
    };
    categories::check_parent(&level, parent_level.as_deref()).map_err(|m| one("parent", &m))?;
    let slug = check_category(records, org, &values, parent_id.as_deref(), None).await?;
    values.insert("slug".into(), json!(slug));
    values.insert("parent".into(), json!(parent_id));
    records
        .create(org, "categories", &values, None, &Actor::person(by))
        .await
}

async fn create_category(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<CategoryInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let email = manager(&state, &headers, &org).await?;
    let view = add_category(&state.records, &org, &email, input.values).await?;
    Ok((
        StatusCode::CREATED,
        Json(answer(&state.records, &org, "categories", view).await?),
    ))
}

/// Changes a category. The level and the parent stay as created: moving a branch would break the levels under it.
pub async fn edit_category(
    records: &Records,
    org: &str,
    by: &str,
    id: &str,
    mut set: Map<String, Value>,
    version: Option<i64>,
) -> ApiResult<RecordView> {
    let current = live(records, org, "categories", id).await?;
    set.remove("level");
    set.remove("parent");
    let mut merged = current.values.clone();
    merged.extend(set.clone());
    let parent = Some(str_of(&current.values, "parent")).filter(|p| !p.is_empty());
    let slug = check_category(records, org, &merged, parent, Some(id)).await?;
    set.insert("slug".into(), json!(slug));
    let version = version.unwrap_or(current.version);
    save(records, org, "categories", &current, set, version, by).await
}

async fn update_category(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<CategoryInput>,
) -> ApiResult<Json<Value>> {
    let email = manager(&state, &headers, &org).await?;
    let records = &state.records;
    let view = edit_category(records, &org, &email, &id, input.values, input.version).await?;
    Ok(Json(answer(records, &org, "categories", view).await?))
}

/// Deletes a category and everything under it (soft: each can be restored). Answers how many went.
pub async fn remove_category(
    records: &Records,
    org: &str,
    by: &str,
    id: &str,
    version: Option<i64>,
) -> ApiResult<usize> {
    let root = live(records, org, "categories", id).await?;
    if version.is_some_and(|v| v != root.version) {
        return Err(conflict_of(&root));
    }
    let all = records.all(org, "categories", &Map::new()).await?;
    let nodes: Vec<(String, Option<String>)> = all
        .iter()
        .map(|c| {
            (
                c.id.clone(),
                c.values
                    .get("parent")
                    .and_then(Value::as_str)
                    .map(str::to_owned),
            )
        })
        .collect();
    let under = categories::descendants(&nodes, id);
    let actor = Actor::person(by);
    for child in &under {
        records
            .set_deleted(org, "categories", child, true, None, &actor)
            .await?;
    }
    match records
        .set_deleted(org, "categories", id, true, Some(root.version), &actor)
        .await?
    {
        Outcome::Done(_) => Ok(under.len() + 1),
        Outcome::Conflict(c) => Err(conflict_of(&c)),
        Outcome::NotFound => Err(ApiError::not_found("That record no longer exists.")),
    }
}

async fn delete_category(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Query(q): Query<Versioned>,
) -> ApiResult<Json<Value>> {
    let email = manager(&state, &headers, &org).await?;
    let deleted = remove_category(&state.records, &org, &email, &id, q.version).await?;
    Ok(Json(json!({ "deleted": deleted })))
}

// ---- Email validations ----

#[derive(Deserialize)]
struct CheckInput {
    email: String,
    portal: Option<String>,
}

fn validation_answer(view: &RecordView) -> Value {
    let f = email::flags_of(&view.values);
    let checks: Vec<Value> = email::checks_of(&f)
        .into_iter()
        .map(|(key, passed)| json!({ "key": key, "passed": passed }))
        .collect();
    json!({ "record": view.json(), "checks": checks })
}

async fn run_check(
    ext: &Admin,
    records: &Records,
    org: &str,
    raw: &str,
    portal: &str,
    by: &str,
    from: Option<&str>,
) -> ApiResult<Value> {
    let (address, flags) = email::check(ext.verifier.as_ref(), raw).await;
    let values = email::record_values(&address, &flags, portal, &people::address(by), from);
    let view = records
        .create(org, "email-validations", &values, None, &Actor::person(by))
        .await?;
    Ok(validation_answer(&view))
}

/// Checks an address and keeps the result; `portal` is where it was asked.
pub async fn new_check(
    ext: &Admin,
    records: &Records,
    org: &str,
    by: &str,
    address: &str,
    portal: Option<&str>,
) -> ApiResult<Value> {
    let address = address.trim();
    if address.is_empty() {
        return Err(one("email", "Enter an email address"));
    }
    if !email::is_email_address(&address.to_lowercase()) {
        return Err(one("email", "Enter a valid email address"));
    }
    let portal = portal
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .unwrap_or("admin");
    if !catalog().ids().iter().any(|p| p == portal) {
        return Err(ApiError::forbidden(
            "You cannot validate emails from this console",
        ));
    }
    run_check(ext, records, org, address, portal, by, None).await
}

async fn check_email(
    State(state): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<CheckInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let email = manager(&state, &headers, &org).await?;
    let portal = input.portal.as_deref();
    let out = new_check(&ext, &state.records, &org, &email, &input.email, portal).await?;
    Ok((StatusCode::CREATED, Json(out)))
}

async fn revalidate_email(
    State(state): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let email = manager(&state, &headers, &org).await?;
    let previous = state
        .records
        .get(&org, "email-validations", &id)
        .await?
        .filter(|r| r.deleted_at.is_none())
        .ok_or_else(|| ApiError::not_found("That validation no longer exists"))?;
    let address = str_of(&previous.values, "email").to_owned();
    let out = run_check(
        &ext,
        &state.records,
        &org,
        &address,
        "admin",
        &email,
        Some(&id),
    )
    .await?;
    Ok((StatusCode::CREATED, Json(out)))
}

#[derive(Deserialize)]
struct StatsQuery {
    days: Option<i64>,
    today: Option<String>,
}

/// Figures for the dashboard over the last `days` (7 to 365, default 30) up to `today`.
pub fn summarize(rows: &[(String, Map<String, Value>)], today: &str, days: i64) -> Value {
    let end = parse_date(today).map_or(0, |(y, m, d)| days_from_civil(y, m, d));
    let start = end - days + 1;
    let day_keys: Vec<String> = (start..=end).map(civil_from_days).collect();
    let mut per_day: HashMap<&str, [u64; 3]> = HashMap::new();
    let mut verdicts: BTreeMap<String, u64> = BTreeMap::new();
    let mut portals: BTreeMap<String, [u64; 3]> = BTreeMap::new();
    let mut failing: BTreeMap<&'static str, u64> = BTreeMap::new();
    let mut total = 0_u64;
    let index = |v: &str| match v {
        "valid" => 0,
        "risky" => 1,
        _ => 2,
    };
    for (day, values) in rows {
        let Some(pos) = day_keys.iter().position(|d| d == day) else {
            continue;
        };
        total += 1;
        let verdict = str_of(values, "verdict");
        let i = index(verdict);
        per_day.entry(day_keys[pos].as_str()).or_default()[i] += 1;
        *verdicts.entry(verdict.to_owned()).or_default() += 1;
        let portal = match str_of(values, "portal") {
            "" => "crm",
            p => p,
        };
        portals.entry(portal.to_owned()).or_default()[i] += 1;
        for (key, passed) in email::checks_of(&email::flags_of(values)) {
            if passed == Some(false) {
                *failing.entry(key).or_default() += 1;
            }
        }
    }
    let series = |i: usize| -> Vec<u64> {
        day_keys
            .iter()
            .map(|d| per_day.get(d.as_str()).map_or(0, |c| c[i]))
            .collect()
    };
    json!({
        "from": day_keys.first(),
        "to": today,
        "total": total,
        "verdicts": {
            "valid": verdicts.get("valid").copied().unwrap_or(0),
            "risky": verdicts.get("risky").copied().unwrap_or(0),
            "invalid": verdicts.get("invalid").copied().unwrap_or(0),
        },
        "days": day_keys,
        "trend": { "valid": series(0), "risky": series(1), "invalid": series(2) },
        "portals": portals.iter().map(|(p, c)| json!({ "portal": p, "valid": c[0], "risky": c[1], "invalid": c[2], "total": c[0] + c[1] + c[2] })).collect::<Vec<_>>(),
        "failing": email::CHECK_KEYS.iter().map(|k| json!({ "key": k, "count": failing.get(k).copied().unwrap_or(0) })).collect::<Vec<_>>(),
    })
}

async fn email_stats(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<StatsQuery>,
) -> ApiResult<Json<Value>> {
    member(&state, &headers, &org).await?;
    let days = q.days.unwrap_or(30).clamp(7, 365);
    let today = q
        .today
        .filter(|t| parse_date(t).is_some())
        .unwrap_or_else(today);
    let rows: Vec<(String, Map<String, Value>)> = state
        .records
        .all(&org, "email-validations", &Map::new())
        .await?
        .into_iter()
        .map(|r| (r.created_at.get(..10).unwrap_or("").to_owned(), r.values))
        .collect();
    Ok(Json(summarize(&rows, &today, days)))
}

#[cfg(test)]
mod unit {
    use super::*;

    #[test]
    fn now_is_rfc3339() {
        let now = now_rfc3339();
        assert_eq!(now.len(), 20);
        assert!(now.ends_with('Z'));
        assert!(parse_date(&now[..10]).is_some());
        assert_eq!(today(), now[..10]);
    }

    #[test]
    fn summarizes_a_window_of_checks() {
        let row = |day: &str, verdict: &str, portal: &str, syntax: bool| {
            (
                day.to_owned(),
                json!({ "verdict": verdict, "portal": portal, "validSyntax": syntax, "acceptsMail": syntax,
                    "smtpConnected": syntax, "deliverable": verdict == "valid" })
                .as_object()
                .unwrap()
                .clone(),
            )
        };
        let rows = vec![
            row("2026-12-12", "valid", "admin", true),
            row("2026-12-12", "invalid", "crm", false),
            row("2026-12-10", "risky", "", true),
            row("2026-11-01", "valid", "admin", true), // outside the window
        ];
        let s = summarize(&rows, "2026-12-12", 7);
        assert_eq!(s["total"], 3);
        assert_eq!(s["from"], "2026-12-06");
        assert_eq!(s["verdicts"]["valid"], 1);
        assert_eq!(s["verdicts"]["risky"], 1);
        assert_eq!(s["verdicts"]["invalid"], 1);
        assert_eq!(s["days"].as_array().unwrap().len(), 7);
        assert_eq!(s["trend"]["valid"][6], 1);
        assert_eq!(s["trend"]["risky"][4], 1);
        let portals = s["portals"].as_array().unwrap();
        // A check with no portal is the CRM's (where checks ran first).
        let crm = portals.iter().find(|p| p["portal"] == "crm").unwrap();
        assert_eq!(crm["total"], 2);
        let syntax = s["failing"]
            .as_array()
            .unwrap()
            .iter()
            .find(|f| f["key"] == "syntax")
            .unwrap();
        assert_eq!(syntax["count"], 1);
        let exists = s["failing"]
            .as_array()
            .unwrap()
            .iter()
            .find(|f| f["key"] == "mailbox-exists")
            .unwrap();
        assert_eq!(
            exists["count"], 1,
            "the risky one's mailbox was not confirmed"
        );
    }
}
