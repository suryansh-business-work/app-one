//! The tech API, under `/api/o/{org}/tech/...` (behind the engine's write guard), plus the table API that a personal
//! token opens (`/api/tech/table/{org}/{module}`). Records stay in the portal's modules; these routes add the checks,
//! calculations and workflows the plain module API cannot do.

use crate::Tech;
use crate::clock::{flag, format, now_ms, parse, text, today};
use crate::deletions::{self, RequestInput};
use crate::dns::{self, CERTIFICATE, DOMAIN, Rec};
use crate::domains;
use crate::flags::{self, Flag, FlagInput, Subject};
use crate::packages;
use crate::ratelimit::{self, Request, Rule, RuleInput};
use crate::runtime::{self, Event};
use crate::schedule;
use crate::settings;
use crate::store;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use portal_engine::auth::User;
use portal_engine::catalog::catalog;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::{AppState, limited, list_query};
use portal_engine::records::{Actor, Outcome, RecordView, Records};
use portal_engine::tenancy::OrgAccess;
use portal_engine::values::FieldErrors;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

pub fn router(_ext: Arc<Tech>) -> Router<AppState> {
    let t = "/o/{org}/tech";
    Router::new()
        .route(&format!("{t}/flags"), get(list_flags).post(create_flag))
        .route(&format!("{t}/flags/export"), get(export_flags))
        .route(&format!("{t}/flags/import"), post(import_flags))
        .route(&format!("{t}/flags/evaluate"), post(evaluate_flags))
        .route(
            &format!("{t}/flags/{{id}}"),
            put(update_flag).delete(delete_flag),
        )
        .route(&format!("{t}/flags/{{id}}/toggle"), post(toggle_flag))
        .route(&format!("{t}/expiry"), get(expiry))
        .route(&format!("{t}/dns/staging"), get(staging))
        .route(&format!("{t}/dns/staging/sync"), post(sync_staging))
        .route(&format!("{t}/dns/routes"), get(port_map))
        .route(&format!("{t}/rate-limits/rules"), post(create_rule))
        .route(&format!("{t}/rate-limits/rules/{{id}}"), put(update_rule))
        .route(&format!("{t}/rate-limits/test"), post(test_request))
        .route(&format!("{t}/rate-limits/simulate"), post(simulate))
        .route(&format!("{t}/rate-limits/systems"), get(systems))
        .route(&format!("{t}/blocked/{{id}}/lift"), post(lift_block))
        .route(&format!("{t}/settings"), get(get_settings))
        .route(&format!("{t}/settings/{{section}}"), put(put_settings))
        .route(
            &format!("{t}/deletions"),
            get(list_deletions).post(create_deletion),
        )
        .route(
            &format!("{t}/deletions/{{id}}/complete"),
            post(complete_deletion),
        )
        .route(
            &format!("{t}/deletions/{{id}}/reject"),
            post(reject_deletion),
        )
        .route(&format!("{t}/backups/summary"), get(backup_summary))
        .route(&format!("{t}/backups/prune"), post(prune_backups))
        .route(&format!("{t}/runtime"), get(runtime_health))
        .route(&format!("{t}/runtime/failures"), get(route_failures))
        .route(&format!("{t}/packages"), get(package_report))
        .route(&format!("{t}/packages/refresh"), post(refresh_packages))
        .route(&format!("{t}/packages/check"), post(check_package))
        .route(&format!("{t}/verifications"), get(list_verifications))
        .route(
            &format!("{t}/verifications/{{id}}/decide"),
            post(decide_verification),
        )
        .route(&format!("{t}/environments"), get(environments))
        .route(
            &format!("{t}/table-token"),
            get(token_info).post(rotate_token).delete(revoke_token),
        )
        .route("/tech/table/{org}/{module}", get(table_api))
}

// ---- Shared helpers ----

fn view(r: &RecordView) -> Value {
    serde_json::to_value(r).unwrap_or(Value::Null)
}

fn views(rs: &[RecordView]) -> Vec<Value> {
    rs.iter().map(view).collect()
}

pub fn refuse(message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, message)
}

fn clash(message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::CONFLICT, message)
}

pub fn field_error(key: &str, message: impl Into<String>) -> ApiError {
    let mut e = FieldErrors::new();
    e.insert(key.into(), message.into());
    ApiError::invalid(e)
}

/// Owners, admins and platform admins manage settings and decide requests; members work the records.
pub fn can_manage(user: &User, access: &OrgAccess) -> bool {
    user.admin || matches!(access.role.as_str(), "owner" | "admin")
}

pub async fn member(
    state: &AppState,
    headers: &HeaderMap,
    org: &str,
) -> ApiResult<(User, OrgAccess)> {
    state.org(headers, org).await
}

pub async fn manager(state: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<User> {
    let (user, access) = state.org(headers, org).await?;
    if !can_manage(&user, &access) {
        return Err(ApiError::forbidden(
            "Only the organization's owners and admins can do this.",
        ));
    }
    Ok(user)
}

/// What dashapp runs for everyone (servers, backups, rate limits, certificates, builds): the platform team's alone.
pub async fn platform(state: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<User> {
    let (user, _) = state.org(headers, org).await?;
    if user.admin {
        Ok(user)
    } else {
        Err(ApiError::forbidden("This is for dashapp's platform team."))
    }
}

pub async fn every(records: &Records, org: &str, module: &str) -> ApiResult<Vec<RecordView>> {
    records.all(org, module, &Map::new()).await
}

pub async fn live_record(
    records: &Records,
    org: &str,
    module: &str,
    id: &str,
    missing: &str,
) -> ApiResult<RecordView> {
    records
        .get(org, module, id)
        .await?
        .filter(|r| r.deleted_at.is_none())
        .ok_or_else(|| ApiError::not_found(missing))
}

fn changed_under_you() -> ApiError {
    clash("This record was changed a moment ago. Reload it and try again.")
}

/// Writes `values` over `current` (all of them: the module API's full-record update).
pub async fn write(
    records: &Records,
    org: &str,
    module: &str,
    current: &RecordView,
    values: &Map<String, Value>,
    version: i64,
    email: &str,
) -> ApiResult<RecordView> {
    match records
        .update(
            org,
            module,
            &current.id,
            values,
            version,
            &Actor::person(email),
        )
        .await?
    {
        Outcome::Done(v) => Ok(v),
        Outcome::Conflict(_) => Err(changed_under_you()),
        Outcome::NotFound => Err(ApiError::not_found("That record no longer exists.")),
    }
}

/// Sets some values of `current`, at its own version.
pub async fn set(
    records: &Records,
    org: &str,
    module: &str,
    current: &RecordView,
    changes: Map<String, Value>,
    email: &str,
) -> ApiResult<RecordView> {
    let mut values = current.values.clone();
    values.extend(changes);
    write(
        records,
        org,
        module,
        current,
        &values,
        current.version,
        email,
    )
    .await
}

fn created(key: &str, r: &RecordView) -> Response {
    (StatusCode::CREATED, Json(json!({ key: view(r) }))).into_response()
}

async fn all_settings(state: &AppState, org: &str) -> ApiResult<Map<String, Value>> {
    Ok(settings::merged(
        store::settings(&state.records.db, org).await?.as_ref(),
    ))
}

#[derive(Deserialize)]
struct Versioned<T> {
    version: i64,
    #[serde(flatten)]
    input: T,
}

// ---- Feature flags ----

const FLAGS: &str = "feature-flags";

async fn flag_set(records: &Records, org: &str) -> ApiResult<(Vec<RecordView>, Vec<Flag>)> {
    let rs = every(records, org, FLAGS).await?;
    let fs = rs.iter().map(Flag::from_record).collect();
    Ok((rs, fs))
}

async fn list_flags(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    member(&state, &headers, &org).await?;
    let (rs, fs) = flag_set(&state.records, &org).await?;
    let effective = flags::effective_states(&fs);
    let key_of: HashMap<&str, &str> = fs.iter().map(|f| (f.id.as_str(), f.key.as_str())).collect();
    let items: Vec<Value> = rs
        .iter()
        .zip(&fs)
        .map(|(r, f)| {
            let mut v = view(r);
            v["effective"] = json!(effective.get(&f.id) == Some(&true));
            v["groupKey"] = json!(f.group.as_deref().and_then(|g| key_of.get(g)).copied());
            v["children"] = json!(
                fs.iter()
                    .filter(|c| c.group.as_deref() == Some(f.id.as_str()))
                    .count()
            );
            v
        })
        .collect();
    Ok(Json(json!({ "items": items })))
}

/// Only owners and admins touch a protected flag, or say which flags are protected.
fn may_change(
    user: &User,
    access: &OrgAccess,
    current: Option<&RecordView>,
    protect: Option<bool>,
) -> ApiResult<()> {
    let is = current.is_some_and(|c| flag(&c.values, "protected"));
    if !can_manage(user, access) && (is || protect.is_some_and(|p| p != is)) {
        return Err(ApiError::forbidden(
            "This flag is protected: only the organization's owners and admins change it.",
        ));
    }
    Ok(())
}

/// The input checked, with its group checked against every flag.
fn checked_flag(
    input: &FlagInput,
    current: Option<&RecordView>,
    fs: &[Flag],
) -> ApiResult<Map<String, Value>> {
    let mut errors = FieldErrors::new();
    let mut v = match flags::check_input(input, current.map(|c| &c.values)) {
        Ok(v) => v,
        Err(e) => {
            errors = e;
            Map::new()
        }
    };
    let group = match &input.group {
        Some(g) => Some(g.as_str()),
        None => current
            .and_then(|c| c.values.get("group"))
            .and_then(Value::as_str),
    };
    match flags::check_group(fs, current.map(|c| c.id.as_str()), group) {
        Ok(g) => {
            v.insert("group".into(), json!(g));
        }
        Err(e) => {
            errors.insert("group".into(), e);
        }
    }
    if errors.is_empty() {
        Ok(v)
    } else {
        Err(ApiError::invalid(errors))
    }
}

async fn create_flag(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<FlagInput>,
) -> ApiResult<Response> {
    let (user, access) = member(&state, &headers, &org).await?;
    may_change(&user, &access, None, input.protected)?;
    let (_, fs) = flag_set(&state.records, &org).await?;
    let values = checked_flag(&input, None, &fs)?;
    let made = state
        .records
        .create(&org, FLAGS, &values, None, &Actor::person(&user.email))
        .await?;
    Ok(created("flag", &made))
}

async fn update_flag(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(body): Json<Versioned<FlagInput>>,
) -> ApiResult<Json<Value>> {
    let (user, access) = member(&state, &headers, &org).await?;
    let current = live_record(&state.records, &org, FLAGS, &id, "Feature flag not found").await?;
    may_change(&user, &access, Some(&current), body.input.protected)?;
    let (_, fs) = flag_set(&state.records, &org).await?;
    let values = checked_flag(&body.input, Some(&current), &fs)?;
    let saved = write(
        &state.records,
        &org,
        FLAGS,
        &current,
        &values,
        body.version,
        &user.email,
    )
    .await?;
    Ok(Json(json!({ "flag": view(&saved) })))
}

#[derive(Deserialize)]
struct Toggle {
    enabled: bool,
    version: i64,
}

async fn toggle_flag(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(body): Json<Toggle>,
) -> ApiResult<Json<Value>> {
    let (user, access) = member(&state, &headers, &org).await?;
    let current = live_record(&state.records, &org, FLAGS, &id, "Feature flag not found").await?;
    may_change(&user, &access, Some(&current), None)?;
    let mut values = current.values.clone();
    values.insert("enabled".into(), json!(body.enabled));
    let saved = write(
        &state.records,
        &org,
        FLAGS,
        &current,
        &values,
        body.version,
        &user.email,
    )
    .await?;
    Ok(Json(json!({ "flag": view(&saved) })))
}

async fn delete_flag(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<StatusCode> {
    let (user, _) = member(&state, &headers, &org).await?;
    let (rs, fs) = flag_set(&state.records, &org).await?;
    if rs
        .iter()
        .any(|r| r.id == id && flag(&r.values, "protected"))
    {
        return Err(clash(
            "This flag is protected. An owner or admin has to take the protection off first.",
        ));
    }
    flags::check_delete(&fs, &id).map_err(clash)?;
    match state
        .records
        .set_deleted(&org, FLAGS, &id, true, None, &Actor::person(&user.email))
        .await?
    {
        Outcome::Done(_) => Ok(StatusCode::NO_CONTENT),
        Outcome::Conflict(_) => Err(changed_under_you()),
        Outcome::NotFound => Err(ApiError::not_found("Feature flag not found")),
    }
}

async fn export_flags(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    member(&state, &headers, &org).await?;
    let (rs, fs) = flag_set(&state.records, &org).await?;
    Ok(Json(flags::export(&fs, &rs, &format(now_ms()))))
}

#[derive(Deserialize)]
struct ImportQuery {
    #[serde(default)]
    preview: bool,
}

/// An export file: new keys are created, known keys updated (their own rollout, targeting and owner stay), then
/// groups are set by key. A file with any unreadable flag is refused whole. `?preview=true` only says what would
/// happen to each flag.
async fn import_flags(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<ImportQuery>,
    Json(file): Json<Value>,
) -> ApiResult<Json<Value>> {
    let (user, access) = member(&state, &headers, &org).await?;
    let entries = flags::parse_import(&file).map_err(refuse)?;
    for e in &entries {
        flags::check_key(&e.key).map_err(|m| refuse(format!("\"{}\": {m}", e.key)))?;
        flags::check_name(&e.name).map_err(|m| refuse(format!("\"{}\": {m}", e.key)))?;
    }
    let records = &state.records;
    let actor = Actor::person(&user.email);
    let (rs, fs) = flag_set(records, &org).await?;
    let own = |e: &flags::ImportEntry| {
        let key = e.key.trim().to_lowercase();
        rs.iter()
            .find(|r| text(&r.values, "key").as_deref() == Some(key.as_str()))
    };
    if q.preview {
        let group_of = |r: &RecordView| {
            let id = text(&r.values, "group")?;
            fs.iter().find(|f| f.id == id).map(|f| f.key.as_str())
        };
        let plan: Vec<Value> = entries
            .iter()
            .map(|e| {
                let mine = own(e);
                flags::planned(e, mine.map(|r| &r.values), mine.and_then(group_of))
            })
            .collect();
        return Ok(Json(json!({ "plan": plan })));
    }
    for e in &entries {
        may_change(&user, &access, own(e), None)?;
    }
    let (mut made, mut updated) = (0, 0);
    for e in &entries {
        let existing = own(e);
        let mut values =
            flags::imported(e, &existing.map(|r| r.values.clone()).unwrap_or_default());
        match existing {
            Some(r) => {
                write(records, &org, FLAGS, r, &values, r.version, &user.email).await?;
                updated += 1;
            }
            None => {
                values.insert("group".into(), Value::Null);
                records.create(&org, FLAGS, &values, None, &actor).await?;
                made += 1;
            }
        }
    }
    // Groups, now every key exists.
    let mut skipped: Vec<String> = Vec::new();
    for e in entries.iter().filter(|e| e.parent_key.is_some()) {
        let (rs, fs) = flag_set(records, &org).await?;
        let key = e.key.trim().to_lowercase();
        let Some(me) = rs
            .iter()
            .find(|r| text(&r.values, "key").as_deref() == Some(key.as_str()))
        else {
            continue;
        };
        let parent = e.parent_key.clone().flatten();
        let parent_id = match &parent {
            Some(pk) => match fs.iter().find(|f| &f.key == pk) {
                Some(p) => Some(p.id.clone()),
                None => {
                    skipped.push(format!("{key}: there is no group \"{pk}\"."));
                    continue;
                }
            },
            None => None,
        };
        if text(&me.values, "group") == parent_id {
            continue;
        }
        match flags::check_group(&fs, Some(&me.id), parent_id.as_deref()) {
            Ok(g) => {
                let mut values = me.values.clone();
                values.insert("group".into(), json!(g));
                write(records, &org, FLAGS, me, &values, me.version, &user.email).await?;
            }
            Err(m) => skipped.push(format!("{key}: {m}")),
        }
    }
    Ok(Json(
        json!({ "created": made, "updated": updated, "skipped": skipped }),
    ))
}

async fn evaluate_flags(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(subject): Json<Subject>,
) -> ApiResult<Json<Value>> {
    member(&state, &headers, &org).await?;
    if let Some(email) = subject
        .email
        .as_deref()
        .map(str::trim)
        .filter(|e| !e.is_empty())
        && !portal_engine::values::is_email(email)
    {
        return Err(field_error(
            "email",
            "Enter an email address like name@example.com.",
        ));
    }
    let (_, fs) = flag_set(&state.records, &org).await?;
    Ok(Json(
        json!({ "decisions": flags::decide_all(&fs, &subject) }),
    ))
}

// ---- Domains, DNS and certificates ----

async fn expiry(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let (user, _) = member(&state, &headers, &org).await?;
    Ok(Json(expiry_of(&state.records, &org, user.admin).await?))
}

/// When domains and certificates run out, soonest first. A domain also says what the internet answered last, and the
/// registry's date counts before the typed one. The server's own certificates are the platform team's (`platform`).
pub async fn expiry_of(records: &Records, org: &str, platform: bool) -> ApiResult<Value> {
    let today = today();
    let live = domains::answers(records, org).await?;
    let row = |r: &RecordView, title: &str, t: dns::Thresholds| {
        let said = live.get(&r.id);
        let ends = domains::ends_on(text(&r.values, "expiresOn"), said);
        let days = ends
            .as_deref()
            .and_then(|d| crate::clock::days_between(&today, d));
        let level = dns::expiry_level(days, t);
        let auto = flag(&r.values, "autoRenew");
        json!({
            "id": r.id,
            "name": text(&r.values, title),
            "expiresOn": ends,
            "typed": text(&r.values, "expiresOn"),
            "live": said,
            "daysLeft": days,
            "level": level,
            "autoRenew": auto,
            "renewWarning": dns::renew_warning(auto, level),
        })
    };
    let by_days = |a: &Value, b: &Value| {
        let k = |v: &Value| v["daysLeft"].as_i64().unwrap_or(i64::MAX);
        k(a).cmp(&k(b))
    };
    let mut domains: Vec<Value> = every(records, org, "domains")
        .await?
        .iter()
        .map(|r| row(r, "domain", DOMAIN))
        .collect();
    let held = if platform {
        every(records, org, "ssl-certificates").await?
    } else {
        Vec::new()
    };
    let mut certificates: Vec<Value> = held
        .iter()
        .map(|r| row(r, "hostname", CERTIFICATE))
        .collect();
    domains.sort_by(by_days);
    certificates.sort_by(by_days);
    Ok(json!({ "today": today, "domains": domains, "certificates": certificates }))
}

#[derive(Deserialize)]
struct DomainQuery {
    domain: Option<String>,
}

async fn domain_records(
    records: &Records,
    org: &str,
    domain_id: &str,
) -> ApiResult<Vec<RecordView>> {
    let mut m = Map::new();
    m.insert("domain".into(), json!(domain_id));
    records.all(org, "dns-records", &m).await
}

async fn staging(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<DomainQuery>,
) -> ApiResult<Json<Value>> {
    platform(&state, &headers, &org).await?;
    let domains = every(&state.records, &org, "domains").await?;
    let list: Vec<Value> = domains
        .iter()
        .map(|d| json!({ "id": d.id, "domain": text(&d.values, "domain") }))
        .collect();
    let Some(id) = q.domain.filter(|d| !d.is_empty()) else {
        return Ok(Json(json!({ "domains": list, "compare": null })));
    };
    let d = domains
        .iter()
        .find(|d| d.id == id)
        .ok_or_else(|| ApiError::not_found("Domain not found"))?;
    let recs: Vec<Rec> = domain_records(&state.records, &org, &id)
        .await?
        .iter()
        .map(Rec::from_record)
        .collect();
    let name = text(&d.values, "domain").unwrap_or_default();
    Ok(Json(
        json!({ "domains": list, "domain": { "id": id, "domain": name }, "compare": dns::compare(&recs, &name) }),
    ))
}

#[derive(Deserialize)]
struct SyncInput {
    domain: String,
    #[serde(rename = "type")]
    kind: String,
    name: String,
}

/// Makes one host's staging records hold exactly production's values.
async fn sync_staging(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<SyncInput>,
) -> ApiResult<Json<Value>> {
    let user = platform(&state, &headers, &org).await?;
    let records = &state.records;
    let d = live_record(records, &org, "domains", &input.domain, "Domain not found").await?;
    let all = domain_records(records, &org, &d.id).await?;
    let recs: Vec<Rec> = all.iter().map(Rec::from_record).collect();
    let domain = text(&d.values, "domain").unwrap_or_default();
    let kind = input.kind.to_uppercase();
    let name = input.name.trim().to_lowercase();
    let pair = dns::host_pairs(&recs, &domain)
        .into_iter()
        .find(|p| p.kind == kind && p.name == name)
        .ok_or_else(|| ApiError::not_found("That host has no records to compare."))?;
    if !pair.fixable {
        return Err(refuse(
            "Production has no record for this host, so there is nothing to copy to staging.",
        ));
    }
    let staging: Vec<Rec> = recs
        .iter()
        .filter(|r| r.kind == kind && r.name == pair.staging_name)
        .cloned()
        .collect();
    let plan = dns::sync_plan(&pair, &staging);
    let actor = Actor::person(&user.email);
    for (id, value) in &plan.update {
        if let Some(r) = all.iter().find(|r| &r.id == id) {
            let mut changes = Map::new();
            changes.insert("value".into(), json!(value));
            set(records, &org, "dns-records", r, changes, &user.email).await?;
        }
    }
    for value in &plan.create {
        let mut v = Map::new();
        v.insert("domain".into(), json!(d.id));
        v.insert("type".into(), json!(kind.to_lowercase()));
        v.insert("name".into(), json!(pair.staging_name));
        v.insert("value".into(), json!(value));
        if let Some(ttl) = pair.ttl {
            v.insert("ttl".into(), json!(ttl));
        }
        records
            .create(&org, "dns-records", &v, None, &actor)
            .await?;
    }
    for id in &plan.remove {
        records
            .set_deleted(&org, "dns-records", id, true, None, &actor)
            .await?;
    }
    Ok(Json(
        json!({ "updated": plan.update.len(), "created": plan.create.len(), "removed": plan.remove.len() }),
    ))
}

async fn port_map(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    platform(&state, &headers, &org).await?;
    let names: BTreeMap<String, String> = every(&state.records, &org, "domains")
        .await?
        .iter()
        .filter_map(|d| Some((d.id.clone(), text(&d.values, "domain")?)))
        .collect();
    let recs = every(&state.records, &org, "dns-records").await?;
    Ok(Json(json!({ "routes": dns::routes(&recs, &names) })))
}

// ---- Rate limits ----

const RULES: &str = "rate-limit-rules";

async fn rules_of(records: &Records, org: &str) -> ApiResult<Vec<Rule>> {
    Ok(every(records, org, RULES)
        .await?
        .iter()
        .map(Rule::from_record)
        .collect())
}

async fn create_rule(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<RuleInput>,
) -> ApiResult<Response> {
    let user = platform(&state, &headers, &org).await?;
    let values = ratelimit::check_rule(&input).map_err(ApiError::invalid)?;
    let made = state
        .records
        .create(&org, RULES, &values, None, &Actor::person(&user.email))
        .await?;
    Ok(created("rule", &made))
}

async fn update_rule(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(body): Json<Versioned<RuleInput>>,
) -> ApiResult<Json<Value>> {
    let user = platform(&state, &headers, &org).await?;
    let current = live_record(&state.records, &org, RULES, &id, "Rule not found").await?;
    let values = ratelimit::check_rule(&body.input).map_err(ApiError::invalid)?;
    let saved = write(
        &state.records,
        &org,
        RULES,
        &current,
        &values,
        body.version,
        &user.email,
    )
    .await?;
    Ok(Json(json!({ "rule": view(&saved) })))
}

async fn test_request(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(req): Json<Request>,
) -> ApiResult<Json<Value>> {
    platform(&state, &headers, &org).await?;
    let global = settings::global(&all_settings(&state, &org).await?);
    let rules = rules_of(&state.records, &org).await?;
    Ok(Json(ratelimit::decide(&global, &rules, &req)))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SimulateInput {
    rule_id: String,
    offsets: Vec<i64>,
}

const MAX_STEPS: usize = 500;

async fn simulate(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<SimulateInput>,
) -> ApiResult<Json<Value>> {
    platform(&state, &headers, &org).await?;
    if input.offsets.is_empty() || input.offsets.len() > MAX_STEPS {
        return Err(field_error(
            "offsets",
            format!("Send from 1 to {MAX_STEPS} request times."),
        ));
    }
    if input.offsets.iter().any(|o| !(0..=86_400_000).contains(o)) {
        return Err(field_error(
            "offsets",
            "Request times run from 0 to 86400000 ms after the first.",
        ));
    }
    let r = live_record(
        &state.records,
        &org,
        RULES,
        &input.rule_id,
        "Rule not found",
    )
    .await?;
    let rule = Rule::from_record(&r);
    let global = settings::global(&all_settings(&state, &org).await?);
    let mut offsets = input.offsets;
    offsets.sort_unstable();
    let monitor = global.monitor_only || rule.mode == "monitor";
    // The first request lands at the start of a window, so a fixed window reads the same every run.
    let window = rule.window_seconds.max(1) * 1000;
    let start = now_ms().div_euclid(window) * window;
    let steps = ratelimit::simulate(&rule, start, &offsets, monitor);
    let allowed = steps.iter().filter(|s| s.allowed).count();
    Ok(Json(
        json!({ "monitor": monitor, "allowed": allowed, "refused": steps.len() - allowed, "steps": steps }),
    ))
}

async fn systems(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    platform(&state, &headers, &org).await?;
    let rules = rules_of(&state.records, &org).await?;
    let blocked = every(&state.records, &org, "blocked-clients").await?;
    Ok(Json(
        json!({ "systems": ratelimit::systems(&rules, &blocked) }),
    ))
}

async fn lift_block(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let user = platform(&state, &headers, &org).await?;
    let r = live_record(
        &state.records,
        &org,
        "blocked-clients",
        &id,
        "Blocked client not found",
    )
    .await?;
    if text(&r.values, "status").as_deref() != Some("blocked") {
        return Err(clash("This client is no longer blocked."));
    }
    let mut changes = Map::new();
    changes.insert("status".into(), json!("lifted"));
    changes.insert("liftedBy".into(), json!(user.email));
    changes.insert("liftedAt".into(), json!(format(now_ms())));
    let saved = set(
        &state.records,
        &org,
        "blocked-clients",
        &r,
        changes,
        &user.email,
    )
    .await?;
    Ok(Json(json!({ "client": view(&saved) })))
}

// ---- Settings ----

/// The settings `user` sees: the platform team's sections are left out for everyone else.
async fn shown_settings(state: &AppState, org: &str, user: &User) -> ApiResult<Map<String, Value>> {
    let mut all = all_settings(state, org).await?;
    all.retain(|section, _| user.admin || !settings::PLATFORM.contains(&section.as_str()));
    Ok(all)
}

async fn get_settings(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let (user, access) = member(&state, &headers, &org).await?;
    Ok(Json(
        json!({ "settings": shown_settings(&state, &org, &user).await?, "canManage": can_manage(&user, &access) }),
    ))
}

async fn put_settings(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, section)): Path<(String, String)>,
    Json(input): Json<Value>,
) -> ApiResult<Json<Value>> {
    let user = manager(&state, &headers, &org).await?;
    if !settings::SECTIONS.contains(&section.as_str()) {
        return Err(ApiError::not_found("There is no such settings section."));
    }
    if !user.admin && settings::PLATFORM.contains(&section.as_str()) {
        return Err(ApiError::forbidden(
            "Only dashapp's platform team changes these settings.",
        ));
    }
    let value = settings::check(&section, &input).map_err(ApiError::invalid)?;
    store::save_section(&state.records.db, &org, &section, &value, &user.email).await?;
    Ok(Json(
        json!({ "settings": shown_settings(&state, &org, &user).await? }),
    ))
}

// ---- Account deletions ----

const DELETIONS: &str = "deletion-requests";

async fn list_deletions(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let (user, access) = member(&state, &headers, &org).await?;
    let today = today();
    let mut items: Vec<Value> = every(&state.records, &org, DELETIONS)
        .await?
        .iter()
        .map(|r| {
            let mut v = view(r);
            v["daysRemaining"] = json!(deletions::days_remaining(&r.values, &today));
            v
        })
        .collect();
    // Pending first, soonest deletion first; then the closed ones, newest request first.
    items.sort_by(|a, b| {
        let pending = |v: &Value| v["values"]["status"] == "pending";
        pending(b).cmp(&pending(a)).then_with(|| {
            if pending(a) {
                a["values"]["scheduledDeleteAt"]
                    .as_str()
                    .cmp(&b["values"]["scheduledDeleteAt"].as_str())
            } else {
                b["values"]["requestedAt"]
                    .as_str()
                    .cmp(&a["values"]["requestedAt"].as_str())
            }
        })
    });
    let retention = settings::retention_days(&all_settings(&state, &org).await?);
    Ok(Json(
        json!({ "items": items, "retentionDays": retention, "canManage": can_manage(&user, &access) }),
    ))
}

async fn create_deletion(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<RequestInput>,
) -> ApiResult<Response> {
    let (user, _) = member(&state, &headers, &org).await?;
    let retention = settings::retention_days(&all_settings(&state, &org).await?);
    let values =
        deletions::check_request(&input, &today(), retention).map_err(ApiError::invalid)?;
    let email = values["email"].as_str().unwrap_or_default().to_owned();
    let waiting = every(&state.records, &org, DELETIONS)
        .await?
        .iter()
        .any(|r| {
            text(&r.values, "status").as_deref() == Some("pending")
                && text(&r.values, "email").is_some_and(|e| crate::clock::same_email(&e, &email))
        });
    if waiting {
        return Err(clash("This person already has a deletion request waiting."));
    }
    let made = state
        .records
        .create(&org, DELETIONS, &values, None, &Actor::person(&user.email))
        .await?;
    Ok(created("request", &made))
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct CloseInput {
    note: Option<String>,
    purge_log: Option<String>,
}

async fn close_deletion(
    state: &AppState,
    headers: &HeaderMap,
    org: &str,
    id: &str,
    input: &CloseInput,
    status: &str,
) -> ApiResult<Json<Value>> {
    let user = manager(state, headers, org).await?;
    let note = deletions::check_note(input.note.as_deref(), status == "rejected")
        .map_err(ApiError::invalid)?;
    let r = live_record(
        &state.records,
        org,
        DELETIONS,
        id,
        "Deletion request not found",
    )
    .await?;
    if text(&r.values, "status").as_deref() != Some("pending") {
        return Err(clash("This request is already closed."));
    }
    let mut changes = Map::new();
    changes.insert("status".into(), json!(status));
    changes.insert("completedAt".into(), json!(today()));
    changes.insert("decidedBy".into(), json!(user.email));
    changes.insert("note".into(), json!(note));
    if status == "completed"
        && let Some(log) = input
            .purge_log
            .as_deref()
            .map(str::trim)
            .filter(|l| !l.is_empty())
    {
        changes.insert("purgeLog".into(), json!(log));
    }
    let saved = set(&state.records, org, DELETIONS, &r, changes, &user.email).await?;
    Ok(Json(json!({ "request": view(&saved) })))
}

async fn complete_deletion(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<CloseInput>,
) -> ApiResult<Json<Value>> {
    close_deletion(&state, &headers, &org, &id, &input, "completed").await
}

async fn reject_deletion(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<CloseInput>,
) -> ApiResult<Json<Value>> {
    close_deletion(&state, &headers, &org, &id, &input, "rejected").await
}

// ---- Backups ----

const BACKUPS: &str = "backups";

fn started(r: &RecordView) -> Option<i64> {
    text(&r.values, "startedAt").as_deref().and_then(parse)
}

fn to_expire(backups: &[RecordView], keep: usize) -> Vec<String> {
    let done: Vec<(String, i64)> = backups
        .iter()
        .filter(|r| text(&r.values, "kind").as_deref() == Some("scheduled"))
        .filter(|r| text(&r.values, "status").as_deref() == Some("completed"))
        .filter_map(|r| Some((r.id.clone(), started(r)?)))
        .collect();
    schedule::prune(&done, keep)
}

async fn backup_summary(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    platform(&state, &headers, &org).await?;
    let (sched, keep) = settings::backup_schedule(&all_settings(&state, &org).await?);
    let backups = every(&state.records, &org, BACKUPS).await?;
    let now = now_ms();
    let last_run = backups
        .iter()
        .filter(|r| text(&r.values, "kind").as_deref() == Some("scheduled"))
        .filter(|r| text(&r.values, "status").as_deref() != Some("failed"))
        .filter_map(started)
        .max();
    let mut by_status: BTreeMap<String, i64> = BTreeMap::new();
    let mut size = 0.0;
    for r in &backups {
        *by_status
            .entry(text(&r.values, "status").unwrap_or_default())
            .or_default() += 1;
        if text(&r.values, "status").as_deref() == Some("completed") {
            size += crate::clock::number(&r.values, "sizeMb").unwrap_or(0.0);
        }
    }
    Ok(Json(json!({
        "enabled": sched.enabled,
        "lastRunAt": last_run.map(format),
        "lastDueAt": schedule::last_due_at(&sched, now).map(format),
        "nextRunAt": schedule::next_run_at(&sched, now).map(format),
        "due": schedule::is_due(&sched, last_run, now),
        "keepLast": keep,
        "toExpire": to_expire(&backups, keep).len(),
        "byStatus": by_status,
        "completedSizeMb": size,
        "canManage": true,
    })))
}

/// Marks the finished scheduled backups beyond the newest `keepLast` as expired; manual and uploaded ones stay.
async fn prune_backups(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let user = platform(&state, &headers, &org).await?;
    let (_, keep) = settings::backup_schedule(&all_settings(&state, &org).await?);
    let backups = every(&state.records, &org, BACKUPS).await?;
    let ids = to_expire(&backups, keep);
    for id in &ids {
        if let Some(r) = backups.iter().find(|r| &r.id == id) {
            let mut changes = Map::new();
            changes.insert("status".into(), json!("expired"));
            set(&state.records, &org, BACKUPS, r, changes, &user.email).await?;
        }
    }
    Ok(Json(json!({ "expired": ids.len() })))
}

// ---- Runtime health ----

#[derive(Deserialize)]
struct HoursQuery {
    hours: Option<String>,
}

async fn runtime_health(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<HoursQuery>,
) -> ApiResult<Json<Value>> {
    platform(&state, &headers, &org).await?;
    let hours = runtime::clamp_hours(q.hours.as_deref());
    let events: Vec<Event> = every(&state.records, &org, "runtime-errors")
        .await?
        .iter()
        .filter_map(Event::from_record)
        .collect();
    let releases = every(&state.records, &org, "releases").await?;
    Ok(Json(runtime::overview(&events, &releases, now_ms(), hours)))
}

#[derive(Deserialize)]
struct FailuresQuery {
    hours: Option<String>,
    page: Option<String>,
    operation: Option<String>,
}

/// The failures of one page or operation in the window: each message with how often and when, and the latest ones whole.
async fn route_failures(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<FailuresQuery>,
) -> ApiResult<Json<Value>> {
    platform(&state, &headers, &org).await?;
    let (key, wanted) = match (q.page, q.operation) {
        (Some(p), _) => ("page", p),
        (None, Some(o)) => ("operation", o),
        (None, None) => return Err(field_error("page", "Say which page or operation.")),
    };
    let since = now_ms() - runtime::clamp_hours(q.hours.as_deref()) * crate::clock::HOUR_MS;
    let mut matching = Map::new();
    matching.insert(key.into(), json!(wanted));
    let rows = state.records.all(&org, "runtime-errors", &matching).await?;
    Ok(Json(runtime::failures(rows, since)))
}

// ---- Package updates ----

const PACKAGES: &str = "package-updates";

fn grade(r: &RecordView) -> packages::UpdateType {
    packages::update_type(
        &text(&r.values, "range").unwrap_or_default(),
        text(&r.values, "latest").as_deref(),
    )
}

async fn package_report(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    platform(&state, &headers, &org).await?;
    let rs = every(&state.records, &org, PACKAGES).await?;
    let mut counts: BTreeMap<&str, i64> = BTreeMap::new();
    let mut projects: BTreeMap<String, (i64, i64, i64)> = BTreeMap::new();
    let mut items = Vec::new();
    for r in &rs {
        let g = grade(r);
        *counts.entry(g.value()).or_default() += 1;
        let p = projects
            .entry(text(&r.values, "project").unwrap_or_default())
            .or_default();
        p.0 += 1;
        if g.outdated() {
            p.1 += 1;
        }
        if g == packages::UpdateType::Major {
            p.2 += 1;
        }
        let mut v = view(r);
        v["grade"] = json!(g.value());
        v["stale"] = json!(text(&r.values, "updateType").as_deref() != Some(g.value()));
        items.push(v);
    }
    Ok(Json(json!({
        "counts": counts,
        "projects": projects.into_iter().map(|(project, (total, outdated, major))| json!({ "project": project, "total": total, "outdated": outdated, "major": major })).collect::<Vec<_>>(),
        "items": items,
    })))
}

/// Grades every package again from its declared range and latest version; returns how many changed.
async fn refresh_packages(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let user = platform(&state, &headers, &org).await?;
    let rs = every(&state.records, &org, PACKAGES).await?;
    let now = format(now_ms());
    let mut changed = 0;
    for r in &rs {
        let g = grade(r);
        let mut changes = Map::new();
        changes.insert("checkedAt".into(), json!(now));
        if text(&r.values, "updateType").as_deref() != Some(g.value()) {
            changes.insert("updateType".into(), json!(g.value()));
            changed += 1;
        }
        set(&state.records, &org, PACKAGES, r, changes, &user.email).await?;
    }
    Ok(Json(json!({ "checked": rs.len(), "changed": changed })))
}

#[derive(Deserialize)]
struct CheckInput {
    range: String,
    latest: Option<String>,
}

async fn check_package(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<CheckInput>,
) -> ApiResult<Json<Value>> {
    platform(&state, &headers, &org).await?;
    let g = packages::update_type(&input.range, input.latest.as_deref());
    Ok(Json(
        json!({ "updateType": g.value(), "registry": packages::is_registry_range(input.range.trim()) }),
    ))
}

// ---- Login verifications ----

const VERIFICATIONS: &str = "login-verifications";

async fn list_verifications(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let (user, access) = member(&state, &headers, &org).await?;
    let mut items: Vec<RecordView> = every(&state.records, &org, VERIFICATIONS)
        .await?
        .into_iter()
        .filter(|r| text(&r.values, "exceptionStatus").is_some_and(|s| s != "none"))
        .collect();
    // Waiting first, then newest attempt first.
    items.sort_by(|a, b| {
        let waiting =
            |r: &RecordView| text(&r.values, "exceptionStatus").as_deref() == Some("pending");
        waiting(b)
            .cmp(&waiting(a))
            .then_with(|| text(&b.values, "attemptedAt").cmp(&text(&a.values, "attemptedAt")))
    });
    Ok(Json(
        json!({ "items": views(&items), "canManage": can_manage(&user, &access), "me": user.email }),
    ))
}

#[derive(Deserialize)]
struct DecideInput {
    approve: bool,
    note: Option<String>,
}

/// Why `email` may not decide the request in `values`: it is closed, or it is their own.
pub fn decide_problem(
    values: &Map<String, Value>,
    email: &str,
) -> Option<(StatusCode, &'static str)> {
    if text(values, "exceptionStatus").as_deref() != Some("pending") {
        return Some((StatusCode::CONFLICT, "This request was already decided."));
    }
    if text(values, "email").is_some_and(|e| crate::clock::same_email(&e, email)) {
        return Some((StatusCode::FORBIDDEN, "You cannot decide your own request."));
    }
    None
}

async fn decide_verification(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<DecideInput>,
) -> ApiResult<Json<Value>> {
    let user = manager(&state, &headers, &org).await?;
    let note = input.note.as_deref().map(str::trim).unwrap_or("");
    if note.chars().count() > 300 {
        return Err(field_error("note", "Use at most 300 characters."));
    }
    let r = live_record(
        &state.records,
        &org,
        VERIFICATIONS,
        &id,
        "Verification request not found",
    )
    .await?;
    if let Some((status, message)) = decide_problem(&r.values, &user.email) {
        return Err(ApiError::new(status, message));
    }
    let mut changes = Map::new();
    changes.insert(
        "exceptionStatus".into(),
        json!(if input.approve {
            "approved"
        } else {
            "rejected"
        }),
    );
    changes.insert("decidedBy".into(), json!(user.email));
    changes.insert("decidedAt".into(), json!(format(now_ms())));
    changes.insert(
        "decisionNote".into(),
        if note.is_empty() {
            Value::Null
        } else {
            json!(note)
        },
    );
    let saved = set(
        &state.records,
        &org,
        VERIFICATIONS,
        &r,
        changes,
        &user.email,
    )
    .await?;
    Ok(Json(json!({ "request": view(&saved) })))
}

// ---- Environments ----

/// Every key by service, with each environment's cell: whether it is set and required. Values never leave the
/// servers, so there are none to show.
pub fn environment_matrix(keys: &[RecordView]) -> Value {
    let mut rows: BTreeMap<(String, String), Map<String, Value>> = BTreeMap::new();
    let mut missing = 0;
    for k in keys {
        let (Some(name), Some(env)) = (text(&k.values, "name"), text(&k.values, "environment"))
        else {
            continue;
        };
        let service = text(&k.values, "service").unwrap_or_default();
        let (present, required) = (flag(&k.values, "present"), flag(&k.values, "required"));
        if required && !present {
            missing += 1;
        }
        rows.entry((service, name)).or_default().insert(
            env,
            json!({ "id": k.id, "present": present, "required": required, "secret": flag(&k.values, "secret"), "rotatedOn": text(&k.values, "rotatedOn") }),
        );
    }
    let services: Vec<String> = {
        let mut s: Vec<String> = rows.keys().map(|(s, _)| s.clone()).collect();
        s.dedup();
        s
    };
    json!({
        "environments": flags::ENVIRONMENTS,
        "services": services,
        "missing": missing,
        "rows": rows.into_iter().map(|((service, name), cells)| json!({ "service": service, "name": name, "cells": cells })).collect::<Vec<_>>(),
    })
}

async fn environments(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    platform(&state, &headers, &org).await?;
    let keys = every(&state.records, &org, "env-keys").await?;
    Ok(Json(environment_matrix(&keys)))
}

// ---- Table API ----

async fn token_info(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let (user, _) = member(&state, &headers, &org).await?;
    Ok(Json(
        store::token_info(&state.records.db, &org, &user.email).await?,
    ))
}

async fn rotate_token(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let (user, _) = member(&state, &headers, &org).await?;
    let token = store::rotate(&state.records.db, &org, &user.email).await?;
    let mut info = store::token_info(&state.records.db, &org, &user.email).await?;
    info["token"] = json!(token);
    Ok(Json(info))
}

async fn revoke_token(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let (user, _) = member(&state, &headers, &org).await?;
    store::revoke(&state.records.db, &org, &user.email).await?;
    Ok(Json(
        store::token_info(&state.records.db, &org, &user.email).await?,
    ))
}

/// One page of a module's records for whoever owns the token, read exactly as they would see it themselves: a
/// token whose owner has left the organization (or this portal) opens nothing.
async fn table_api(
    State(state): State<AppState>,
    Path((org, module)): Path<(String, String)>,
    Query(mut q): Query<HashMap<String, String>>,
) -> ApiResult<Json<Value>> {
    let denied = || {
        ApiError::new(
            StatusCode::UNAUTHORIZED,
            "The token is missing, revoked or not for this organization.",
        )
    };
    let token = q.remove("token").ok_or_else(denied)?;
    let email = store::token_owner(&state.records.db, &org, token.trim())
        .await?
        .ok_or_else(denied)?;
    let user = User {
        email: email.clone(),
        name: String::new(),
        admin: false,
    };
    let access = portal_engine::tenancy::access(
        &state.records.db,
        &user,
        &state.records.def.id,
        &org,
        &catalog().ids(),
    )
    .await
    .map_err(|e| ApiError::internal(&e))?
    .ok_or_else(denied)?;
    let m = state.records.module(&module)?;
    if state.records.def.admin_only(&module) {
        return Err(ApiError::forbidden("This is for dashapp's platform team."));
    }
    let mut lq = list_query(&q)?;
    if m.owner.is_some() && limited(&user, &access) {
        lq.owner = Some(email);
    }
    let (items, total) = state.records.list(&org, &module, &lq).await?;
    Ok(Json(
        json!({ "items": views(&items), "total": total, "page": lq.page, "pageSize": lq.page_size }),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rec(values: Value) -> RecordView {
        RecordView {
            id: values["id"].as_str().unwrap_or("r").into(),
            values: values.as_object().cloned().unwrap_or_default(),
            created_at: String::new(),
            updated_at: String::new(),
            created_by: String::new(),
            updated_by: String::new(),
            version: 1,
            deleted_at: None,
            source: None,
            refs: Map::new(),
        }
    }

    #[test]
    fn a_request_is_decided_once_and_never_by_its_owner() {
        let pending = rec(json!({ "email": "ana@example.com", "exceptionStatus": "pending" }));
        assert_eq!(decide_problem(&pending.values, "lead@example.com"), None);
        assert_eq!(
            decide_problem(&pending.values, "ANA@example.com").map(|p| p.0),
            Some(StatusCode::FORBIDDEN)
        );
        let done = rec(json!({ "email": "ana@example.com", "exceptionStatus": "approved" }));
        assert_eq!(
            decide_problem(&done.values, "lead@example.com").map(|p| p.0),
            Some(StatusCode::CONFLICT)
        );
    }

    #[test]
    fn the_environment_matrix_lists_names_and_counts_missing_keys() {
        let keys = vec![
            rec(
                json!({ "id": "1", "name": "DATABASE_URL", "environment": "production", "service": "api", "present": true, "required": true }),
            ),
            rec(
                json!({ "id": "2", "name": "DATABASE_URL", "environment": "staging", "service": "api", "present": false, "required": true }),
            ),
            rec(
                json!({ "id": "3", "name": "SENTRY_DSN", "environment": "production", "service": "web", "present": false, "required": false }),
            ),
        ];
        let m = environment_matrix(&keys);
        assert_eq!(m["missing"], 1);
        assert_eq!(m["services"], json!(["api", "web"]));
        assert_eq!(m["rows"][0]["name"], "DATABASE_URL");
        assert_eq!(m["rows"][0]["cells"]["staging"]["present"], false);
        assert!(m["rows"][0]["cells"].get("development").is_none());
        assert!(!m.to_string().contains("value"));
    }

    #[test]
    fn only_finished_scheduled_backups_beyond_keep_last_expire() {
        let b = |id: &str, kind: &str, status: &str, day: u32| {
            rec(
                json!({ "id": id, "kind": kind, "status": status, "startedAt": format!("2026-12-{day:02}T03:00:00Z") }),
            )
        };
        let backups = vec![
            b("s1", "scheduled", "completed", 1),
            b("s2", "scheduled", "completed", 2),
            b("s3", "scheduled", "completed", 3),
            b("s4", "scheduled", "failed", 4),
            b("m1", "manual", "completed", 1),
            b("u1", "uploaded", "completed", 1),
        ];
        assert_eq!(to_expire(&backups, 2), vec!["s1".to_owned()]);
        assert!(to_expire(&backups, 5).is_empty());
    }
}
