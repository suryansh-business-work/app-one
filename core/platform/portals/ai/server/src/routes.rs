//! The AI API (under /api, behind the engine's write guard). Reading the organization's usage and changing limits,
//! features, flows and monitoring is for owners and admins; every member may see their own allowance, ask for more,
//! and preview a prompt.

use crate::Ai;
use crate::flows::{self, Graph, TestInput};
use crate::limits::{
    self, Allowance, LimitInput, Rule, Scope, Settings, Target, Used, check_decision, check_extra,
    check_limit, check_request, check_target, period_bounds, period_key, refusal, resolve,
    stop_reason, targets_of,
};
use crate::monitor;
use crate::prompts;
use crate::stats::{self, Call};
use crate::util::{day_of, flag, iso, now_ms, num, range_days, same_email, text, text_or};
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use portal_engine::auth::User;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::{AppState, limited};
use portal_engine::records::{Actor, Outcome, RecordView, Records};
use portal_engine::values::FieldErrors;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Arc;

pub fn router(_ext: Arc<Ai>) -> Router<AppState> {
    Router::new()
        .route("/o/{org}/overview", get(overview))
        .route("/o/{org}/features/dashboard", get(features_dashboard))
        .route("/o/{org}/features/{id}", get(feature_detail))
        .route("/o/{org}/features/{id}/switch", post(feature_switch))
        .route("/o/{org}/calls", post(record_call))
        .route("/o/{org}/limits", get(limits_overview))
        .route("/o/{org}/limits/me", get(my_limit))
        .route("/o/{org}/limits/check", post(limit_check))
        .route("/o/{org}/limits/set", post(limit_set))
        .route("/o/{org}/limits/extra", post(limit_extra))
        .route("/o/{org}/limits/block", post(limit_block))
        .route("/o/{org}/limits/reset", post(limit_reset))
        .route("/o/{org}/limits/history", get(history))
        .route("/o/{org}/limits/subscriptions", get(subscriptions))
        .route("/o/{org}/limit-requests", post(request_more))
        .route("/o/{org}/limit-requests/{id}/decide", post(decide))
        .route("/o/{org}/models", get(models))
        .route("/o/{org}/prompts/dashboard", get(library))
        .route("/o/{org}/prompts/{id}/preview", post(prompt_preview))
        .route("/o/{org}/flows/{id}/validate", post(flow_validate))
        .route("/o/{org}/flows/{id}/graph", post(flow_graph))
        .route("/o/{org}/flows/{id}/status", post(flow_status))
        .route("/o/{org}/flows/{id}/test", post(flow_test))
        .route(
            "/o/{org}/monitoring/settings",
            get(monitoring_get).put(monitoring_put),
        )
        .route("/o/{org}/checks/{id}/verdict", post(check_verdict))
}

/* ------------------------------- plumbing -------------------------------- */

const DAY_MS: i64 = 24 * 60 * 60 * 1000;
const ADMINS_ONLY: &str = "Only an owner or admin of this organization can do this.";
const NOT_YOUR_OWN: &str = "You cannot change your own AI allowance. Ask another admin.";

fn refuse(message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, message)
}

fn clash(message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::CONFLICT, message)
}

fn invalid(errors: Map<String, Value>) -> ApiError {
    let fields: FieldErrors = errors
        .into_iter()
        .map(|(k, v)| (k, v.as_str().unwrap_or_default().to_owned()))
        .collect();
    ApiError::invalid(fields)
}

/// The signed-in member; refused unless they are an owner, admin or platform admin.
async fn admin(state: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<User> {
    let (user, access) = state.org(headers, org).await?;
    if limited(&user, &access) {
        return Err(ApiError::forbidden(ADMINS_ONLY));
    }
    Ok(user)
}

async fn every(records: &Records, org: &str, module: &str) -> ApiResult<Vec<RecordView>> {
    records.all(org, module, &Map::new()).await
}

async fn one(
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
        .ok_or_else(|| ApiError::not_found(format!("That {what} no longer exists.")))
}

/// Write `patch` over a record's current values (the engine replaces all values on update).
async fn patch(
    records: &Records,
    org: &str,
    module: &str,
    current: &RecordView,
    patch: Map<String, Value>,
    who: &str,
) -> ApiResult<RecordView> {
    let mut values = current.values.clone();
    values.extend(patch);
    match records
        .update(
            org,
            module,
            &current.id,
            &values,
            current.version,
            &Actor::person(who),
        )
        .await?
    {
        Outcome::Done(v) => Ok(v),
        Outcome::Conflict(_) => Err(clash(
            "This record was changed a moment ago. Reload it and try again.",
        )),
        Outcome::NotFound => Err(ApiError::not_found("That record no longer exists.")),
    }
}

fn obj(v: Value) -> Map<String, Value> {
    match v {
        Value::Object(m) => m,
        _ => Map::new(),
    }
}

fn days_of(q: &HashMap<String, String>, default: i64) -> i64 {
    range_days(q.get("days").and_then(|d| d.parse().ok()), default, 90)
}

async fn limit_settings(records: &Records, org: &str) -> ApiResult<(Settings, Option<RecordView>)> {
    let all = every(records, org, "limit-settings").await?;
    let pick = all
        .iter()
        .find(|r| text(&r.values, "name").as_deref() == Some("default"))
        .or_else(|| all.first())
        .cloned();
    Ok((
        Settings::from_values(pick.as_ref().map(|r| &r.values)),
        pick,
    ))
}

async fn calls(records: &Records, org: &str) -> ApiResult<Vec<Call>> {
    Ok(every(records, org, "usage")
        .await?
        .iter()
        .map(Call::from_record)
        .collect())
}

fn within(calls: &[Call], from: i64, until: i64) -> Vec<&Call> {
    calls
        .iter()
        .filter(|c| c.at_ms >= from && c.at_ms < until)
        .collect()
}

/// The feature names by id, for showing calls grouped by feature.
async fn feature_names(records: &Records, org: &str) -> ApiResult<HashMap<String, String>> {
    Ok(every(records, org, "features")
        .await?
        .into_iter()
        .map(|f| (f.id.clone(), text(&f.values, "name").unwrap_or(f.id)))
        .collect())
}

fn named(mut groups: Vec<stats::Group>, names: &HashMap<String, String>) -> Vec<stats::Group> {
    for g in &mut groups {
        if let Some(n) = names.get(&g.key) {
            g.name.clone_from(n);
        } else if g.key.is_empty() {
            g.name = "Not set".into();
        }
    }
    groups
}

fn refs(v: &[String]) -> Vec<&str> {
    v.iter().map(String::as_str).collect()
}

/* -------------------------------- overview ------------------------------- */

async fn overview(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<HashMap<String, String>>,
) -> ApiResult<Json<Value>> {
    admin(&state, &headers, &org).await?;
    let r = &state.records;
    let days = days_of(&q, 30);
    let (settings, _) = limit_settings(r, &org).await?;
    let now = now_ms();
    let since = now - days * DAY_MS;
    let all = calls(r, &org).await?;
    let current = within(&all, since, now + 1);
    let previous = within(&all, since - days * DAY_MS, since);
    let totals = stats::totals(&current);
    let before = stats::totals(&previous);
    let names = feature_names(r, &org).await?;
    let keys = stats::day_keys(since, now, settings.utc_offset_minutes);
    let mut failures: Vec<&&Call> = current.iter().filter(|c| c.failed()).collect();
    failures.sort_by_key(|c| std::cmp::Reverse(c.at_ms));
    let recent_errors: Vec<Value> = failures
        .iter()
        .take(10)
        .map(|c| json!({ "id": c.id, "at": iso(c.at_ms), "model": c.model, "task": c.task, "error": stats::trim_error(&c.error) }))
        .collect();
    let in_range = |rec: &RecordView| stats::Call::from_record(rec).at_ms >= since;
    let checks: Vec<RecordView> = every(r, &org, "checks")
        .await?
        .into_iter()
        .filter(|c| in_range(c))
        .collect();
    let field =
        |rec: &RecordView, k: &str, d: &str| text(&rec.values, k).unwrap_or_else(|| d.to_owned());
    let risks: Vec<String> = checks.iter().map(|c| field(c, "risk", "pending")).collect();
    let actions: Vec<String> = checks.iter().map(|c| field(c, "action", "none")).collect();
    let statuses: Vec<String> = checks
        .iter()
        .map(|c| field(c, "status", "pending"))
        .collect();
    let flows_all = every(r, &org, "flows").await?;
    let runs: Vec<RecordView> = every(r, &org, "flow-runs")
        .await?
        .into_iter()
        .filter(|x| in_range(x) && text(&x.values, "mode").as_deref() != Some("test"))
        .collect();
    let run_status: Vec<String> = runs.iter().map(|x| field(x, "status", "running")).collect();
    let run_channel: Vec<String> = runs
        .iter()
        .map(|x| field(x, "channel", "whatsapp"))
        .collect();
    let active = flows_all
        .iter()
        .filter(|f| text(&f.values, "status").as_deref() == Some("active"))
        .count() as u64;
    Ok(Json(json!({
        "rangeDays": days,
        "since": iso(since),
        "until": iso(now),
        "totals": totals,
        "previous": before,
        "change": stats::change_between(&totals, &before),
        "daily": stats::daily(&current, &keys, settings.utc_offset_minutes),
        "byModel": stats::group_by(&current, 8, |c| c.model.clone()),
        "byFeature": named(stats::group_by(&current, 8, |c| c.feature.clone().unwrap_or_default()), &names),
        "byPerson": stats::group_by(&current, 8, |c| c.person.clone()),
        "recentErrors": recent_errors,
        "unpricedModels": stats::unpriced_models(&current),
        "monitoring": stats::monitoring_summary(&refs(&risks), &refs(&actions), &refs(&statuses)),
        "automation": stats::automation_summary(&refs(&run_status), &refs(&run_channel), active, flows_all.len() as u64),
    })))
}

/* -------------------------------- features ------------------------------- */

async fn feature_rows(
    records: &Records,
    org: &str,
    since: i64,
) -> ApiResult<(Vec<stats::FeatureRow>, Vec<Call>)> {
    let features = every(records, org, "features").await?;
    let prompts = every(records, org, "prompts").await?;
    let all: Vec<Call> = calls(records, org)
        .await?
        .into_iter()
        .filter(|c| c.at_ms >= since)
        .collect();
    Ok((stats::feature_rows(&features, &prompts, &all), all))
}

async fn features_dashboard(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<HashMap<String, String>>,
) -> ApiResult<Json<Value>> {
    admin(&state, &headers, &org).await?;
    let days = days_of(&q, 30);
    let (settings, _) = limit_settings(&state.records, &org).await?;
    let now = now_ms();
    let since = now - days * DAY_MS;
    let (rows, all) = feature_rows(&state.records, &org, since).await?;
    let featured: Vec<&Call> = all.iter().filter(|c| c.feature.is_some()).collect();
    Ok(Json(json!({
        "rangeDays": days,
        "totals": stats::feature_totals(&rows),
        "areas": stats::feature_areas(&rows),
        "daily": stats::daily(&featured, &stats::day_keys(since, now, settings.utc_offset_minutes), settings.utc_offset_minutes),
        "features": rows,
    })))
}

async fn feature_detail(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Query(q): Query<HashMap<String, String>>,
) -> ApiResult<Json<Value>> {
    admin(&state, &headers, &org).await?;
    let days = days_of(&q, 30);
    let (settings, _) = limit_settings(&state.records, &org).await?;
    let now = now_ms();
    let since = now - days * DAY_MS;
    let (rows, all) = feature_rows(&state.records, &org, since).await?;
    let row = rows
        .into_iter()
        .find(|r| r.id == id)
        .ok_or_else(|| ApiError::not_found("That AI feature no longer exists."))?;
    let mut mine: Vec<&Call> = all
        .iter()
        .filter(|c| c.feature.as_deref() == Some(id.as_str()))
        .collect();
    let daily = stats::daily(
        &mine,
        &stats::day_keys(since, now, settings.utc_offset_minutes),
        settings.utc_offset_minutes,
    );
    let by_model = stats::group_by(&mine, 10, |c| c.model.clone());
    mine.sort_by_key(|c| std::cmp::Reverse(c.at_ms));
    let recent: Vec<Value> = mine
        .iter()
        .take(20)
        .map(|c| json!({ "id": c.id, "at": iso(c.at_ms), "status": c.status, "model": c.model, "person": c.person,
            "tokens": c.tokens(), "costUsd": c.cost, "durationMs": c.duration_ms, "error": stats::trim_error(&c.error) }))
        .collect();
    Ok(Json(
        json!({ "rangeDays": days, "feature": row, "daily": daily, "byModel": by_model, "recent": recent }),
    ))
}

#[derive(Deserialize)]
struct SwitchInput {
    enabled: bool,
}

async fn feature_switch(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<SwitchInput>,
) -> ApiResult<Json<Value>> {
    let user = admin(&state, &headers, &org).await?;
    let current = one(&state.records, &org, "features", &id, "AI feature").await?;
    let saved = patch(
        &state.records,
        &org,
        "features",
        &current,
        obj(json!({ "enabled": input.enabled, "switchedBy": user.email, "switchedAt": iso(now_ms()) })),
        &user.email,
    )
    .await?;
    Ok(Json(saved.json()))
}

/* ---------------------------------- calls --------------------------------- */

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct CallInput {
    task: String,
    feature: String,
    prompt: String,
    model: String,
    provider: String,
    status: String,
    person: String,
    agent: String,
    channel: String,
    app: String,
    device: String,
    tokens_in: f64,
    tokens_out: f64,
    duration_ms: Option<f64>,
    http_status: Option<f64>,
    request_preview: String,
    response_preview: String,
    error: String,
}

/// A feature by its id or its key.
fn find_feature<'a>(features: &'a [RecordView], wanted: &str) -> Option<&'a RecordView> {
    let wanted = wanted.trim();
    if wanted.is_empty() {
        return None;
    }
    features
        .iter()
        .find(|f| f.id == wanted || text(&f.values, "key").as_deref() == Some(wanted))
}

fn preview(s: &str) -> Value {
    let t: String = s.trim().chars().take(2000).collect();
    if t.is_empty() {
        Value::Null
    } else {
        Value::String(t)
    }
}

/// Write one model call to the log, priced on the rate card.
async fn write_call(
    records: &Records,
    org: &str,
    input: &CallInput,
    offset: i64,
    who: &str,
) -> ApiResult<RecordView> {
    let features = every(records, org, "features").await?;
    let feature = find_feature(&features, &input.feature);
    let status = if ["success", "failed", "skipped"].contains(&input.status.as_str()) {
        input.status.as_str()
    } else {
        "success"
    };
    let rates = every(records, org, "rate-cards").await?;
    let rate = rates
        .iter()
        .find(|r| {
            text(&r.values, "model").is_some_and(|m| m.eq_ignore_ascii_case(input.model.trim()))
        })
        .and_then(|r| {
            Some((
                num(&r.values, "inputPer1m")?,
                num(&r.values, "outputPer1m")?,
            ))
        });
    let (tokens_in, tokens_out) = (
        input.tokens_in.max(0.0).round(),
        input.tokens_out.max(0.0).round(),
    );
    let (cost, priced) = if status == "skipped" {
        (0.0, true)
    } else {
        stats::price(tokens_in, tokens_out, rate)
    };
    let now = now_ms();
    let task = if input.task.trim().is_empty() {
        feature
            .and_then(|f| text(&f.values, "key"))
            .unwrap_or_else(|| "other".into())
    } else {
        input.task.trim().to_owned()
    };
    let channel = if limits::CHANNELS.contains(&input.channel.as_str()) {
        input.channel.as_str()
    } else {
        "other"
    };
    let values = obj(json!({
        "task": task,
        "feature": feature.map(|f| f.id.clone()),
        "prompt": (!input.prompt.trim().is_empty()).then(|| input.prompt.trim()),
        "model": input.model.trim(),
        "provider": (!input.provider.is_empty()).then_some(input.provider.as_str()),
        "status": status,
        "person": (!input.person.trim().is_empty()).then(|| input.person.trim().to_lowercase()),
        "agent": preview(&input.agent),
        "channel": channel,
        "app": preview(&input.app),
        "device": preview(&input.device),
        "date": day_of(now, offset),
        "at": iso(now),
        "tokensIn": tokens_in,
        "tokensOut": tokens_out,
        "cost": cost,
        "priced": priced,
        "durationMs": input.duration_ms.map(|d| d.max(0.0).round()),
        "httpStatus": input.http_status,
        "requestPreview": preview(&input.request_preview),
        "responsePreview": preview(&input.response_preview),
        "error": preview(&input.error),
    }));
    records
        .create(org, "usage", &values, None, &Actor::person(who))
        .await
}

async fn record_call(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<CallInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let user = admin(&state, &headers, &org).await?;
    if input.model.trim().is_empty() {
        return Err(invalid(obj(json!({ "model": "Model is required" }))));
    }
    let (settings, _) = limit_settings(&state.records, &org).await?;
    let saved = write_call(
        &state.records,
        &org,
        &input,
        settings.utc_offset_minutes,
        &user.email,
    )
    .await?;
    Ok((StatusCode::CREATED, Json(saved.json())))
}

/* --------------------------------- limits -------------------------------- */

/// Everything the allowances are computed from, for one moment.
struct Book {
    settings: Settings,
    period: String,
    starts: i64,
    resets: i64,
    rules: HashMap<Target, (Rule, RecordView)>,
    used: HashMap<Target, Used>,
    in_period: Vec<Call>,
}

async fn book(records: &Records, org: &str) -> ApiResult<Book> {
    let (settings, _) = limit_settings(records, org).await?;
    let now = now_ms();
    let today = day_of(now, settings.utc_offset_minutes);
    let period = period_key(settings.period, &today);
    let (starts, resets) = period_bounds(settings.period, &today, settings.utc_offset_minutes);
    let mut rules = HashMap::new();
    for r in every(records, org, "limits").await? {
        let (Some(scope), Some(target)) = (
            text(&r.values, "scope").and_then(|s| Scope::parse(&s)),
            text(&r.values, "target"),
        ) else {
            continue;
        };
        rules.insert(
            Target::new(scope, &target),
            (Rule::from_values(&r.values), r),
        );
    }
    let in_period: Vec<Call> = calls(records, org)
        .await?
        .into_iter()
        .filter(|c| c.at_ms >= starts && c.at_ms < resets)
        .collect();
    let mut used: HashMap<Target, Used> = HashMap::new();
    for c in &in_period {
        for t in targets_of(&c.person, &c.channel, &c.app) {
            let u = used.entry(t).or_default();
            if c.skipped() {
                u.blocked_calls += 1;
            } else {
                u.calls += 1;
                u.cost_usd += c.cost;
                u.tokens += c.tokens();
            }
            let at = iso(c.at_ms);
            if u.last_at.as_ref().is_none_or(|l| *l < at) {
                u.last_at = Some(at);
            }
        }
    }
    Ok(Book {
        settings,
        period,
        starts,
        resets,
        rules,
        used,
        in_period,
    })
}

impl Book {
    fn allowance(&self, t: &Target) -> Allowance {
        let rule = self.rules.get(t).map(|(r, _)| r);
        resolve(
            t,
            &self.settings,
            rule,
            self.used.get(t).unwrap_or(&Used::default()),
            &self.period,
        )
    }

    fn row(&self, t: &Target) -> Value {
        let mut v = serde_json::to_value(self.allowance(t)).unwrap_or(Value::Null);
        if let (Some(o), Some((_, rec))) = (v.as_object_mut(), self.rules.get(t)) {
            o.insert("ruleId".into(), rec.id.clone().into());
        }
        v
    }

    fn keys(&self, scope: Scope) -> Vec<Target> {
        let mut keys: Vec<Target> = self
            .used
            .keys()
            .chain(self.rules.keys())
            .filter(|t| t.scope == scope)
            .cloned()
            .collect::<HashSet<_>>()
            .into_iter()
            .collect();
        keys.sort_by(|a, b| a.key.cmp(&b.key));
        keys
    }
}

async fn limits_overview(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    admin(&state, &headers, &org).await?;
    let b = book(&state.records, &org).await?;
    let channels: Vec<Target> = limits::CHANNELS
        .iter()
        .map(|c| Target::new(Scope::Channel, c))
        .collect();
    let apps = b.keys(Scope::App);
    let mut people = b.keys(Scope::Person);
    people.sort_by(|x, y| {
        let (ax, ay) = (b.allowance(x), b.allowance(y));
        ay.used_usd.total_cmp(&ax.used_usd).then(x.key.cmp(&y.key))
    });
    let states: Vec<limits::State> = channels
        .iter()
        .chain(&apps)
        .chain(&people)
        .map(|t| b.allowance(t).state)
        .collect();
    let count = |s: limits::State| states.iter().filter(|x| **x == s).count();
    let pending = every(&state.records, &org, "limit-requests")
        .await?
        .iter()
        .filter(|r| text(&r.values, "status").as_deref() == Some("pending"))
        .count();
    let own: Vec<&Call> = b
        .in_period
        .iter()
        .filter(|c| c.channel == limits::OWN_AI_APP)
        .collect();
    let all: Vec<&Call> = b.in_period.iter().collect();
    Ok(Json(json!({
        "settings": b.settings,
        "period": b.period,
        "periodStart": iso(b.starts),
        "resetsAt": iso(b.resets),
        "channels": channels.iter().map(|t| b.row(t)).collect::<Vec<_>>(),
        "apps": apps.iter().map(|t| b.row(t)).collect::<Vec<_>>(),
        "people": people.iter().map(|t| b.row(t)).collect::<Vec<_>>(),
        "counts": { "near": count(limits::State::Near), "reached": count(limits::State::Reached), "blocked": count(limits::State::Blocked) },
        "pendingRequests": pending,
        "totals": stats::totals(&all),
        "subscriptions": stats::totals(&own),
        "unpricedModels": stats::unpriced_models(&all),
    })))
}

async fn my_limit(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let (user, _) = state.org(&headers, &org).await?;
    let b = book(&state.records, &org).await?;
    let me = Target::new(Scope::Person, &user.email);
    let requests: Vec<Value> = every(&state.records, &org, "limit-requests")
        .await?
        .iter()
        .filter(|r| text(&r.values, "requestedBy").is_some_and(|e| same_email(&e, &user.email)))
        .map(RecordView::json)
        .collect();
    let a = b.allowance(&me);
    Ok(Json(json!({
        "allowance": a,
        "usedText": limits::used_text(&a),
        "limitText": limits::limit_text(&a),
        "period": b.period,
        "resetsAt": iso(b.resets),
        "enabled": b.settings.enabled,
        "requests": requests,
    })))
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct CheckInput {
    person: String,
    channel: String,
    app: String,
    feature: String,
    model: String,
}

/// May this call run? A switched-off feature or a used-up allowance refuses it, and the refused call is logged as
/// skipped so it shows in the history. Exempt features and a person's own AI apps are never stopped.
async fn limit_check(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<CheckInput>,
) -> ApiResult<Json<Value>> {
    let user = admin(&state, &headers, &org).await?;
    let r = &state.records;
    let features = every(r, &org, "features").await?;
    let feature = find_feature(&features, &input.feature);
    let b = book(r, &org).await?;
    let skipped = |message: &str| CallInput {
        task: feature
            .and_then(|f| text(&f.values, "key"))
            .unwrap_or_else(|| "limit-check".into()),
        feature: feature.map(|f| f.id.clone()).unwrap_or_default(),
        model: if input.model.trim().is_empty() {
            "none".into()
        } else {
            input.model.clone()
        },
        status: "skipped".into(),
        person: input.person.clone(),
        channel: input.channel.clone(),
        app: input.app.clone(),
        error: message.to_owned(),
        ..CallInput::default()
    };
    if let Some(f) = feature.filter(|f| !flag(&f.values, "enabled", true)) {
        let message = text(&f.values, "whenOff")
            .unwrap_or_else(|| format!("{} is switched off.", text_or(&f.values, "name")));
        write_call(
            r,
            &org,
            &skipped(&message),
            b.settings.utc_offset_minutes,
            &user.email,
        )
        .await?;
        return Ok(Json(
            json!({ "allowed": false, "reason": "feature-off", "message": message }),
        ));
    }
    let exempt = feature
        .and_then(|f| text(&f.values, "key"))
        .is_some_and(|k| b.settings.exempt_features.contains(&k));
    if !b.settings.enabled || exempt || input.channel == limits::OWN_AI_APP {
        return Ok(Json(json!({ "allowed": true })));
    }
    for t in targets_of(&input.person, &input.channel, &input.app) {
        let a = b.allowance(&t);
        if let Some(reason) = stop_reason(&a) {
            let refused = refusal(&a, reason, b.settings.period, b.resets);
            write_call(
                r,
                &org,
                &skipped(&refused.message),
                b.settings.utc_offset_minutes,
                &user.email,
            )
            .await?;
            queue_limit_alerts(r, &org, &b, &refused, &user.email).await?;
            return Ok(Json(
                json!({ "allowed": false, "reason": "limit", "message": refused.message, "refusal": refused }),
            ));
        }
    }
    Ok(Json(json!({ "allowed": true })))
}

/// Queues the emails saying an allowance is used up (`limit-alerts`, sent by the Communications portal): once per
/// recipient, allowance and period, however many calls it refuses.
async fn queue_limit_alerts(
    records: &Records,
    org: &str,
    b: &Book,
    refused: &limits::Refusal,
    actor: &str,
) -> ApiResult<()> {
    for alert in limits::limit_alerts(&b.settings, refused) {
        let key = Map::from_iter([
            ("recipient".to_owned(), json!(alert.recipient)),
            ("scope".to_owned(), json!(refused.scope.as_str())),
            ("target".to_owned(), json!(refused.key)),
            ("period".to_owned(), json!(b.period)),
        ]);
        if !records.all(org, "limit-alerts", &key).await?.is_empty() {
            continue;
        }
        let mut values = key;
        values.insert("subject".into(), json!(alert.subject));
        values.insert("body".into(), json!(alert.body));
        values.insert("status".into(), json!("queued"));
        records
            .create(org, "limit-alerts", &values, None, &Actor::person(actor))
            .await?;
    }
    Ok(())
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct TargetInput {
    scope: String,
    target: String,
    limit_usd: Option<f64>,
    limit_tokens: Option<f64>,
    unlimited: bool,
    blocked: bool,
    amount_usd: f64,
    note: String,
}

/// The target a limit change is about, once the actor may change it.
fn target_of(input: &TargetInput, user: &User) -> ApiResult<Target> {
    let scope = Scope::parse(&input.scope).ok_or_else(|| {
        invalid(obj(
            json!({ "scope": "Pick a person, a channel or an app." }),
        ))
    })?;
    check_target(scope, &input.target).map_err(|m| invalid(obj(json!({ "target": m }))))?;
    let t = Target::new(scope, &input.target);
    if limits::is_own(&t, &user.email) && !user.admin {
        return Err(ApiError::forbidden(NOT_YOUR_OWN));
    }
    Ok(t)
}

/// Write the rule of a target: the existing one patched, or a new one.
async fn save_rule(
    records: &Records,
    org: &str,
    b: &Book,
    t: &Target,
    values: Map<String, Value>,
    who: &str,
) -> ApiResult<()> {
    match b.rules.get(t) {
        Some((_, rec)) => {
            patch(records, org, "limits", rec, values, who).await?;
        }
        None => {
            let mut all = obj(json!({ "scope": t.scope.as_str(), "target": t.key }));
            all.extend(values);
            records
                .create(org, "limits", &all, None, &Actor::person(who))
                .await?;
        }
    }
    Ok(())
}

async fn after(records: &Records, org: &str, t: &Target) -> ApiResult<Json<Value>> {
    let b = book(records, org).await?;
    Ok(Json(b.row(t)))
}

async fn limit_set(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<TargetInput>,
) -> ApiResult<Json<Value>> {
    let user = admin(&state, &headers, &org).await?;
    let t = target_of(&input, &user)?;
    let li = LimitInput {
        limit_usd: input.limit_usd,
        limit_tokens: input.limit_tokens,
        unlimited: input.unlimited,
        note: input.note.trim().to_owned(),
    };
    let e = check_limit(&li);
    if !e.is_empty() {
        return Err(invalid(e));
    }
    let b = book(&state.records, &org).await?;
    let values = obj(
        json!({ "limitUsd": li.limit_usd, "limitTokens": li.limit_tokens, "unlimited": li.unlimited, "note": li.note }),
    );
    save_rule(&state.records, &org, &b, &t, values, &user.email).await?;
    after(&state.records, &org, &t).await
}

async fn limit_extra(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<TargetInput>,
) -> ApiResult<Json<Value>> {
    let user = admin(&state, &headers, &org).await?;
    let t = target_of(&input, &user)?;
    let e = check_extra(input.amount_usd, &input.note);
    if !e.is_empty() {
        return Err(invalid(e));
    }
    let b = book(&state.records, &org).await?;
    if b.allowance(&t).limit_usd.is_none() {
        return Err(refuse(
            "This has no dollar limit, so there is nothing to add to.",
        ));
    }
    let bonus = limits::added_bonus(b.rules.get(&t).map(|(r, _)| r), &b.period, input.amount_usd);
    let mut values = obj(json!({ "bonusUsd": bonus, "bonusPeriod": b.period }));
    if !input.note.trim().is_empty() {
        values.insert("note".into(), input.note.trim().into());
    }
    save_rule(&state.records, &org, &b, &t, values, &user.email).await?;
    after(&state.records, &org, &t).await
}

async fn limit_block(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<TargetInput>,
) -> ApiResult<Json<Value>> {
    let user = admin(&state, &headers, &org).await?;
    let t = target_of(&input, &user)?;
    if input.note.chars().count() > limits::MAX_NOTE {
        return Err(invalid(obj(
            json!({ "note": format!("Use {} characters at most.", limits::MAX_NOTE) }),
        )));
    }
    let b = book(&state.records, &org).await?;
    let mut values = obj(json!({ "blocked": input.blocked }));
    if !input.note.trim().is_empty() {
        values.insert("note".into(), input.note.trim().into());
    }
    save_rule(&state.records, &org, &b, &t, values, &user.email).await?;
    after(&state.records, &org, &t).await
}

/// Back to the default: the custom ceiling and this period's extra go; a block stays until it is lifted.
async fn limit_reset(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<TargetInput>,
) -> ApiResult<Json<Value>> {
    let user = admin(&state, &headers, &org).await?;
    let t = target_of(&input, &user)?;
    let b = book(&state.records, &org).await?;
    if let Some((rule, rec)) = b.rules.get(&t) {
        if rule.blocked {
            patch(&state.records, &org, "limits", rec, obj(json!({ "limitUsd": null, "limitTokens": null, "unlimited": false, "bonusUsd": null, "bonusPeriod": null })), &user.email).await?;
        } else {
            match state
                .records
                .set_deleted(
                    &org,
                    "limits",
                    &rec.id,
                    true,
                    Some(rec.version),
                    &Actor::person(&user.email),
                )
                .await?
            {
                Outcome::Done(_) | Outcome::NotFound => {}
                Outcome::Conflict(_) => {
                    return Err(clash(
                        "This limit was changed a moment ago. Reload it and try again.",
                    ));
                }
            }
        }
    }
    after(&state.records, &org, &t).await
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct RequestInput {
    amount_usd: f64,
    reason: String,
    scope: String,
    target: String,
    app: String,
}

/// Ask for more AI usage. A member asks for themselves; an admin may ask on behalf of a channel or an app. One
/// request at a time waits for an answer.
async fn request_more(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<RequestInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let (user, access) = state.org(&headers, &org).await?;
    let e = check_request(input.amount_usd, &input.reason);
    if !e.is_empty() {
        return Err(invalid(e));
    }
    let r = &state.records;
    let scope = if limited(&user, &access) || input.scope.is_empty() {
        Scope::Person
    } else {
        Scope::parse(&input.scope).ok_or_else(|| {
            invalid(obj(
                json!({ "scope": "Pick a person, a channel or an app." }),
            ))
        })?
    };
    let target = if scope == Scope::Person {
        user.email.to_lowercase()
    } else {
        input.target.trim().to_owned()
    };
    check_target(scope, &target).map_err(|m| invalid(obj(json!({ "target": m }))))?;
    let waiting = every(r, &org, "limit-requests")
        .await?
        .into_iter()
        .any(|q| {
            text(&q.values, "status").as_deref() == Some("pending")
                && text(&q.values, "requestedBy").is_some_and(|e| same_email(&e, &user.email))
        });
    if waiting {
        return Err(clash("You already have a request waiting for an answer."));
    }
    let b = book(r, &org).await?;
    let a = b.allowance(&Target::new(scope, &target));
    let values = obj(json!({
        "requestedBy": user.email.to_lowercase(),
        "scope": scope.as_str(),
        "target": target,
        "requestedUsd": input.amount_usd,
        "reason": input.reason.trim(),
        "app": (!input.app.trim().is_empty()).then(|| input.app.trim()),
        "limitUsd": a.limit_usd,
        "usedUsd": (a.used_usd * 100.0).round() / 100.0,
        "status": "pending",
    }));
    let saved = r
        .create(
            &org,
            "limit-requests",
            &values,
            None,
            &Actor::person(&user.email),
        )
        .await?;
    Ok((StatusCode::CREATED, Json(saved.json())))
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct DecideInput {
    approve: bool,
    amount_usd: Option<f64>,
    mode: String,
    note: String,
}

async fn decide(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<DecideInput>,
) -> ApiResult<Json<Value>> {
    let user = admin(&state, &headers, &org).await?;
    let r = &state.records;
    let req = one(r, &org, "limit-requests", &id, "request").await?;
    if text(&req.values, "status").as_deref() != Some("pending") {
        return Err(clash("This request was already answered."));
    }
    if text(&req.values, "requestedBy").is_some_and(|e| same_email(&e, &user.email)) && !user.admin
    {
        return Err(ApiError::forbidden(
            "You cannot answer your own request. Ask another admin.",
        ));
    }
    let e = check_decision(input.approve, input.amount_usd, &input.note);
    if !e.is_empty() {
        return Err(invalid(e));
    }
    let scope = text(&req.values, "scope")
        .and_then(|s| Scope::parse(&s))
        .unwrap_or(Scope::Person);
    let t = Target::new(scope, &text_or(&req.values, "target"));
    let amount = input
        .amount_usd
        .or_else(|| num(&req.values, "requestedUsd"))
        .unwrap_or(0.0);
    let mode = if input.mode == "always" {
        "always"
    } else {
        "this-period"
    };
    let b = book(r, &org).await?;
    if input.approve {
        let a = b.allowance(&t);
        let values = if mode == "always" {
            obj(json!({ "limitUsd": limits::raised_limit(&a, amount), "unlimited": false }))
        } else {
            obj(
                json!({ "bonusUsd": limits::added_bonus(b.rules.get(&t).map(|(x, _)| x), &b.period, amount), "bonusPeriod": b.period }),
            )
        };
        save_rule(r, &org, &b, &t, values, &user.email).await?;
    }
    let saved = patch(
        r,
        &org,
        "limit-requests",
        &req,
        obj(json!({
            "status": if input.approve { "approved" } else { "rejected" },
            "grantedUsd": input.approve.then_some(amount),
            "grantMode": input.approve.then_some(mode),
            "decisionNote": (!input.note.trim().is_empty()).then(|| input.note.trim()),
            "decidedBy": user.email.to_lowercase(),
            "decidedAt": iso(now_ms()),
        })),
        &user.email,
    )
    .await?;
    let now = book(r, &org).await?.allowance(&t);
    Ok(Json(
        json!({ "request": saved.json(), "allowance": now, "stillStopped": stop_reason(&now).is_some() }),
    ))
}

/* -------------------------------- history -------------------------------- */

async fn history(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<HashMap<String, String>>,
) -> ApiResult<Json<Value>> {
    admin(&state, &headers, &org).await?;
    let days = days_of(&q, 30);
    let (settings, _) = limit_settings(&state.records, &org).await?;
    let now = now_ms();
    let since = now - days * DAY_MS;
    let all = calls(&state.records, &org).await?;
    let pick = |k: &str| {
        q.get(k)
            .map(|v| v.trim().to_lowercase())
            .filter(|v| !v.is_empty())
    };
    let (person, channel, app) = (pick("person"), pick("channel"), pick("app"));
    let chosen: Vec<&Call> = within(&all, since, now + 1)
        .into_iter()
        .filter(|c| person.as_ref().is_none_or(|p| c.person == *p))
        .filter(|c| channel.as_ref().is_none_or(|x| c.channel == *x))
        .filter(|c| app.as_ref().is_none_or(|x| c.app.to_lowercase() == *x))
        .collect();
    let names = feature_names(&state.records, &org).await?;
    let blank = |s: &str| {
        if s.is_empty() {
            "other".to_owned()
        } else {
            s.to_owned()
        }
    };
    Ok(Json(json!({
        "rangeDays": days,
        "totals": stats::totals(&chosen),
        "daily": stats::daily(&chosen, &stats::day_keys(since, now, settings.utc_offset_minutes), settings.utc_offset_minutes),
        "byPerson": stats::group_by(&chosen, 50, |c| c.person.clone()),
        "byChannel": stats::group_by(&chosen, 10, |c| blank(&c.channel)),
        "byApp": stats::group_by(&chosen, 50, |c| blank(&c.app)),
        "byDevice": stats::group_by(&chosen, 20, |c| blank(&c.device)),
        "byFeature": named(stats::group_by(&chosen, 50, |c| c.feature.clone().unwrap_or_default()), &names),
        "byModel": stats::group_by(&chosen, 20, |c| c.model.clone()),
    })))
}

async fn subscriptions(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<HashMap<String, String>>,
) -> ApiResult<Json<Value>> {
    admin(&state, &headers, &org).await?;
    let days = days_of(&q, 30);
    let (settings, _) = limit_settings(&state.records, &org).await?;
    let now = now_ms();
    let since = now - days * DAY_MS;
    let all = calls(&state.records, &org).await?;
    let own: Vec<&Call> = within(&all, since, now + 1)
        .into_iter()
        .filter(|c| c.channel == limits::OWN_AI_APP)
        .collect();
    Ok(Json(json!({
        "rangeDays": days,
        "totals": stats::totals(&own),
        "daily": stats::daily(&own, &stats::day_keys(since, now, settings.utc_offset_minutes), settings.utc_offset_minutes),
        "byPerson": stats::group_by(&own, 50, |c| c.person.clone()),
        "byModel": stats::group_by(&own, 20, |c| c.model.clone()),
    })))
}

async fn models(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<HashMap<String, String>>,
) -> ApiResult<Json<Value>> {
    admin(&state, &headers, &org).await?;
    let days = days_of(&q, 30);
    let now = now_ms();
    let all = calls(&state.records, &org).await?;
    let chosen = within(&all, now - days * DAY_MS, now + 1);
    let rates: Vec<Value> = every(&state.records, &org, "rate-cards")
        .await?
        .iter()
        .map(RecordView::json)
        .collect();
    Ok(Json(json!({
        "rangeDays": days,
        "totals": stats::totals(&chosen),
        "byTask": stats::group_by(&chosen, 50, |c| c.task.clone()),
        "byModel": stats::group_by(&chosen, 50, |c| c.model.clone()),
        "unpricedModels": stats::unpriced_models(&chosen),
        "rates": rates,
    })))
}

/* -------------------------------- prompts -------------------------------- */

async fn library(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<HashMap<String, String>>,
) -> ApiResult<Json<Value>> {
    admin(&state, &headers, &org).await?;
    let days = days_of(&q, 30);
    let since = now_ms() - days * DAY_MS;
    let (rows, _) = feature_rows(&state.records, &org, since).await?;
    let prompts = every(&state.records, &org, "prompts").await?;
    Ok(Json(
        serde_json::to_value(stats::summarise_library(&prompts, &rows, days))
            .unwrap_or(Value::Null),
    ))
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct PreviewInput {
    vars: BTreeMap<String, String>,
}

async fn prompt_preview(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<PreviewInput>,
) -> ApiResult<Json<Value>> {
    state.org(&headers, &org).await?;
    let p = one(&state.records, &org, "prompts", &id, "prompt").await?;
    let body = text_or(&p.values, "prompt");
    let rendered = prompts::render(&body, &input.vars);
    Ok(Json(json!({
        "variables": prompts::extract_variables(&body),
        "missing": prompts::missing(&body, &input.vars),
        "rendered": rendered,
        "tokens": stats::estimate_tokens(&rendered),
    })))
}

/* --------------------------------- flows --------------------------------- */

fn flow_issues(flow: &RecordView, graph: &Graph) -> Vec<flows::Issue> {
    let channel = text(&flow.values, "channel").unwrap_or_else(|| "whatsapp".into());
    flows::validate(&channel, &text_or(&flow.values, "trigger"), graph)
}

fn graph_of(flow: &RecordView) -> ApiResult<Graph> {
    Graph::parse(&text_or(&flow.values, "graph")).map_err(refuse)
}

async fn flow_validate(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    admin(&state, &headers, &org).await?;
    let flow = one(&state.records, &org, "flows", &id, "flow").await?;
    let channel = text(&flow.values, "channel").unwrap_or_else(|| "whatsapp".into());
    let issues = flow_issues(&flow, &graph_of(&flow)?);
    Ok(Json(
        json!({ "issues": issues, "kinds": flows::kinds_for(&channel), "triggers": flows::triggers_for(&channel) }),
    ))
}

#[derive(Deserialize)]
struct GraphInput {
    graph: Graph,
    #[serde(default)]
    trigger: Option<String>,
}

/// Save a drawn graph with its issue count. A flow that is on and now has issues is paused, so it never runs broken.
async fn flow_graph(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<GraphInput>,
) -> ApiResult<Json<Value>> {
    let user = admin(&state, &headers, &org).await?;
    let flow = one(&state.records, &org, "flows", &id, "flow").await?;
    if input.graph.nodes.len() > flows::MAX_NODES {
        return Err(refuse("A flow has at most 60 steps"));
    }
    let mut probe = flow.clone();
    if let Some(t) = &input.trigger {
        probe.values.insert("trigger".into(), t.clone().into());
    }
    let issues = flow_issues(&probe, &input.graph);
    let mut values = obj(json!({
        "graph": serde_json::to_string(&input.graph).unwrap_or_default(),
        "issues": issues.len(),
    }));
    if let Some(t) = &input.trigger {
        values.insert("trigger".into(), t.clone().into());
    }
    if !issues.is_empty() && text(&flow.values, "status").as_deref() == Some("active") {
        values.insert("status".into(), "paused".into());
    }
    let saved = patch(&state.records, &org, "flows", &flow, values, &user.email).await?;
    Ok(Json(json!({ "flow": saved.json(), "issues": issues })))
}

#[derive(Deserialize)]
struct StatusInput {
    status: String,
}

async fn flow_status(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<StatusInput>,
) -> ApiResult<Json<Value>> {
    let user = admin(&state, &headers, &org).await?;
    if !["draft", "active", "paused"].contains(&input.status.as_str()) {
        return Err(invalid(obj(
            json!({ "status": "Pick draft, active or paused." }),
        )));
    }
    let flow = one(&state.records, &org, "flows", &id, "flow").await?;
    let issues = flow_issues(&flow, &graph_of(&flow)?);
    if input.status == "active" && !issues.is_empty() {
        let mut e = refuse("Fix the flow's problems before you switch it on.");
        e.extra = Some((
            "issues",
            serde_json::to_value(&issues).unwrap_or(Value::Null),
        ));
        return Err(e);
    }
    let saved = patch(
        &state.records,
        &org,
        "flows",
        &flow,
        obj(json!({ "status": input.status, "issues": issues.len() })),
        &user.email,
    )
    .await?;
    Ok(Json(saved.json()))
}

/// A test run: walks the flow against a sample message and keeps the transcript as a test run record. Nothing is
/// sent and no model is called.
async fn flow_test(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<TestInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let user = admin(&state, &headers, &org).await?;
    if input.text.trim().is_empty() {
        return Err(invalid(obj(json!({ "text": "Write the test message." }))));
    }
    let r = &state.records;
    let flow = one(r, &org, "flows", &id, "flow").await?;
    let run = flows::simulate(&graph_of(&flow)?, &input);
    let now = iso(now_ms());
    let contact = [
        input.contact_name.trim(),
        input.contact_phone.trim(),
        input.contact_email.trim(),
    ]
    .into_iter()
    .find(|s| !s.is_empty())
    .unwrap_or("test contact")
    .to_owned();
    let values = obj(json!({
        "title": format!("Test: {} with {contact}", text_or(&flow.values, "name")),
        "flow": flow.id,
        "mode": "test",
        "status": run.status,
        "channel": text(&flow.values, "channel"),
        "contactName": (!input.contact_name.trim().is_empty()).then(|| input.contact_name.trim()),
        "contactEmail": (!input.contact_email.trim().is_empty()).then(|| input.contact_email.trim()),
        "contactPhone": (!input.contact_phone.trim().is_empty()).then(|| input.contact_phone.trim()),
        "message": input.text.trim(),
        "steps": run.steps.len(),
        "transcript": serde_json::to_string(&run.steps).unwrap_or_default(),
        "error": run.error,
        "finishedAt": (run.status != "waiting-reply").then_some(now.clone()),
    }));
    let saved = r
        .create(
            &org,
            "flow-runs",
            &values,
            None,
            &Actor::person(&user.email),
        )
        .await?;
    let runs = num(&flow.values, "runCount").unwrap_or(0.0) + 1.0;
    patch(
        r,
        &org,
        "flows",
        &flow,
        obj(json!({ "runCount": runs, "lastRunAt": now })),
        &user.email,
    )
    .await?;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "run": run, "record": saved.json() })),
    ))
}

/* ------------------------------- monitoring ------------------------------ */

const IMAGE_PROMPT_KEY: &str = "monitoring.image-check";

fn default_monitoring() -> Map<String, Value> {
    obj(json!({
        "name": "default",
        "chipEnabled": true,
        "chipLabel": "AI checks uploads",
        "dialogTitle": "How uploaded images are checked",
        "dialogIntro": "Images you upload are checked by an AI model for content that breaks the rules. Most uploads go through at once.",
        "dialogPoints": "Low risk images are published straight away.\nImages that may break the rules wait for a person to look.\nNothing is shared outside the organization.",
        "dialogFootnote": "A person makes the final call on anything the model flags.",
        "dismissLabel": "Got it",
        "scanModel": null,
        "imagePrompt": null,
    }))
}

async fn monitoring_view(records: &Records, org: &str) -> ApiResult<Value> {
    let saved = every(records, org, "monitoring-settings")
        .await?
        .into_iter()
        .next();
    let mut values = default_monitoring();
    if let Some(s) = &saved {
        values.extend(s.values.clone());
    }
    let prompt = match text(&values, "imagePrompt") {
        Some(id) => records
            .get(org, "prompts", &id)
            .await?
            .filter(|p| p.deleted_at.is_none()),
        None => None,
    };
    Ok(json!({
        "id": saved.as_ref().map(|s| s.id.clone()),
        "version": saved.as_ref().map(|s| s.version),
        "values": values,
        "imagePromptText": prompt.as_ref().map(|p| text_or(&p.values, "prompt")).unwrap_or_default(),
    }))
}

async fn monitoring_get(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    admin(&state, &headers, &org).await?;
    Ok(Json(monitoring_view(&state.records, &org).await?))
}

/// Save the notice and the image prompt. The prompt text lives in the library (`monitoring.image-check`), so its
/// history and approval work like every other prompt's.
async fn monitoring_put(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<Map<String, Value>>,
) -> ApiResult<Json<Value>> {
    let user = admin(&state, &headers, &org).await?;
    let e = monitor::check_settings(&input);
    if !e.is_empty() {
        return Err(invalid(e));
    }
    let r = &state.records;
    let actor = Actor::person(&user.email);
    let mut values = Map::new();
    for key in [
        "chipEnabled",
        "chipLabel",
        "dialogTitle",
        "dialogIntro",
        "dialogPoints",
        "dialogFootnote",
        "dismissLabel",
        "scanModel",
    ] {
        if let Some(v) = input.get(key) {
            values.insert(key.into(), v.clone());
        }
    }
    if let Some(body) = input.get("imagePromptText").and_then(Value::as_str) {
        let found = r
            .all(&org, "prompts", &obj(json!({ "key": IMAGE_PROMPT_KEY })))
            .await?
            .into_iter()
            .next();
        let prompt = match found {
            Some(p) => {
                patch(
                    r,
                    &org,
                    "prompts",
                    &p,
                    obj(json!({ "prompt": body.trim() })),
                    &user.email,
                )
                .await?
            }
            None => {
                let new = obj(
                    json!({ "title": "Image upload check", "key": IMAGE_PROMPT_KEY, "kind": "feature", "role": "system",
                    "category": "moderation", "prompt": body.trim(), "defaultPrompt": body.trim(), "status": "approved" }),
                );
                r.create(&org, "prompts", &new, None, &actor).await?
            }
        };
        values.insert("imagePrompt".into(), prompt.id.into());
    }
    match every(r, &org, "monitoring-settings")
        .await?
        .into_iter()
        .next()
    {
        Some(current) => {
            patch(
                r,
                &org,
                "monitoring-settings",
                &current,
                values,
                &user.email,
            )
            .await?;
        }
        None => {
            let mut all = default_monitoring();
            all.extend(values);
            r.create(&org, "monitoring-settings", &all, None, &actor)
                .await?;
        }
    }
    Ok(Json(monitoring_view(r, &org).await?))
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct VerdictInput {
    content: String,
    failed: bool,
    error: String,
    model: String,
    duration_ms: Option<f64>,
}

/// File the model's verdict on an uploaded image. An answer that is not a strict verdict fails the check rather
/// than guessing a risk.
async fn check_verdict(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<VerdictInput>,
) -> ApiResult<Json<Value>> {
    let user = admin(&state, &headers, &org).await?;
    let check = one(&state.records, &org, "checks", &id, "upload check").await?;
    let verdict = (!input.failed)
        .then(|| monitor::parse_verdict(&input.content))
        .flatten();
    let mut values = obj(json!({
        "model": (!input.model.trim().is_empty()).then(|| input.model.trim()),
        "durationMs": input.duration_ms.map(|d| d.max(0.0).round()),
        "checkedAt": iso(now_ms()),
    }));
    match verdict {
        Some(v) => values.extend(obj(json!({ "status": "completed", "risk": v.risk, "action": monitor::action_for(&v.risk), "summary": v.summary, "error": null }))),
        None => {
            let error = if input.error.trim().is_empty() { "The model did not give a verdict." } else { input.error.trim() };
            values.extend(obj(json!({ "status": "failed", "error": error })));
        }
    }
    let saved = patch(&state.records, &org, "checks", &check, values, &user.email).await?;
    Ok(Json(saved.json()))
}
