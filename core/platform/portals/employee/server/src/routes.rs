//! The Employee API (under /api, behind the engine's write guard): every route acts for the signed-in person, found
//! by their email, never by an id the page sends.

use crate::Employee;
use crate::rules::{
    self, BankInput, Booked, ContactInput, LeaveInput, TargetInput, WorkRules, same_email, text,
};
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Extension, Json, Router};
use portal_engine::calendar::total_days;
use portal_engine::def::Dir;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::records::{Actor, Outcome, RecordView, Records};
use portal_engine::seal;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::sync::Arc;

/// The routes; the bank change seals its account number with the extension's key.
pub fn router(ext: Arc<Employee>) -> Router<AppState> {
    Router::new()
        .route("/o/{org}/me", get(me))
        .route("/o/{org}/me/contact", put(contact))
        .route("/o/{org}/me/leave/preview", post(preview))
        .route("/o/{org}/me/leave", post(apply))
        .route("/o/{org}/me/leave/{id}/cancel", post(cancel))
        .route("/o/{org}/me/records/{module}", get(mine))
        .route("/o/{org}/me/team", get(team))
        .route("/o/{org}/me/calendar", get(calendar))
        .route("/o/{org}/me/targets/{id}/submit", post(submit_target))
        .route("/o/{org}/me/bank-changes", post(bank_change))
        .layer(Extension(ext))
}

const NO_RECORD: &str = "HR has not added your employee record yet";

fn refuse(message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, message)
}

fn clash(message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::CONFLICT, message)
}

fn changed_under_you() -> ApiError {
    clash("This record was changed a moment ago. Reload it and try again.")
}

/// The signed-in person's email, once they are a member of the organization.
async fn viewer(state: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<String> {
    let (user, _) = state.org(headers, org).await?;
    Ok(user.email)
}

async fn every(records: &Records, org: &str, module: &str) -> ApiResult<Vec<RecordView>> {
    records.all(org, module, &Map::new()).await
}

/// Records of `module` whose `field` holds `email` (any letter case).
async fn owned_by(
    records: &Records,
    org: &str,
    module: &str,
    field: &str,
    email: &str,
) -> ApiResult<Vec<RecordView>> {
    Ok(every(records, org, module)
        .await?
        .into_iter()
        .filter(|r| text(&r.values, field).is_some_and(|e| same_email(&e, email)))
        .collect())
}

async fn profile_of(records: &Records, org: &str, email: &str) -> ApiResult<Option<RecordView>> {
    Ok(owned_by(records, org, "profiles", "email", email)
        .await?
        .into_iter()
        .next())
}

async fn own_profile(records: &Records, org: &str, email: &str) -> ApiResult<RecordView> {
    profile_of(records, org, email)
        .await?
        .ok_or_else(|| ApiError::not_found(NO_RECORD))
}

fn exited(p: &RecordView) -> bool {
    text(&p.values, "status").as_deref() == Some("exited")
}

async fn work_rules(records: &Records, org: &str) -> ApiResult<WorkRules> {
    let all = every(records, org, "work-rules").await?;
    let pick = all
        .iter()
        .find(|r| text(&r.values, "name").as_deref() == Some("default"))
        .or_else(|| all.first());
    Ok(WorkRules::from_values(pick.map(|r| &r.values)))
}

async fn holiday_values(records: &Records, org: &str) -> ApiResult<Vec<Map<String, Value>>> {
    Ok(every(records, org, "holidays")
        .await?
        .into_iter()
        .map(|r| r.values)
        .collect())
}

/// HR's balances for the person (`profiles.leaveBalances`, JSON text).
fn balances_of(p: &RecordView) -> Option<Value> {
    text(&p.values, "leaveBalances").and_then(|s| serde_json::from_str(&s).ok())
}

fn view(r: &RecordView) -> Value {
    serde_json::to_value(r).unwrap_or(Value::Null)
}

fn is_live(r: &RecordView) -> bool {
    matches!(
        text(&r.values, "status").as_deref(),
        Some("pending" | "approved")
    )
}

async fn me(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let email = viewer(&state, &headers, &org).await?;
    let records = &state.records;
    let profile = profile_of(records, &org, &email).await?;
    let rules = work_rules(records, &org).await?;
    let types: Vec<Value> = every(records, &org, "leave-types")
        .await?
        .iter()
        .filter(|t| t.values.get("active").and_then(Value::as_bool) != Some(false))
        .map(view)
        .collect();
    let reports = every(records, &org, "profiles")
        .await?
        .iter()
        .filter(|p| text(&p.values, "managerEmail").is_some_and(|m| same_email(&m, &email)))
        .count();
    Ok(Json(json!({
        "profile": profile.as_ref().map(view),
        "balances": profile.as_ref().and_then(balances_of),
        "rules": {
            "weeklyOffs": rules.weekly_offs,
            "leaveYearStartMonth": rules.leave_year_start_month,
            "backdateDays": rules.backdate_days,
        },
        "leaveTypes": types,
        "reports": reports,
    })))
}

async fn save(
    records: &Records,
    org: &str,
    module: &str,
    current: &RecordView,
    set: Map<String, Value>,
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
            current.version,
            &Actor::person(email),
        )
        .await?
    {
        Outcome::Done(v) => Ok(v),
        Outcome::Conflict(_) => Err(changed_under_you()),
        Outcome::NotFound => Err(ApiError::not_found("That record no longer exists.")),
    }
}

async fn contact(
    State(state): State<AppState>,

    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<ContactInput>,
) -> ApiResult<Json<Value>> {
    let email = viewer(&state, &headers, &org).await?;
    let profile = own_profile(&state.records, &org, &email).await?;
    if exited(&profile) {
        return Err(refuse(
            "Your employment has ended, so your record is read-only",
        ));
    }
    let mut set = rules::check_contact(&input).map_err(ApiError::invalid)?;
    set.insert(
        "contactUpdatedAt".into(),
        Value::String(rules::now_rfc3339()),
    );
    let saved = save(&state.records, &org, "profiles", &profile, set, &email).await?;
    Ok(Json(json!({ "profile": view(&saved) })))
}

/// The dates a request covers and what they cost, with the holidays inside them.
struct Costed {
    dates: rules::LeaveDates,
    days: Vec<(String, f64)>,
    holidays: Vec<(String, String, bool)>,
}

async fn cost(
    records: &Records,
    org: &str,
    input: &LeaveInput,
    need_summary: bool,
) -> ApiResult<(Costed, WorkRules)> {
    let dates = rules::check_leave(input, need_summary).map_err(ApiError::invalid)?;
    let rules = work_rules(records, org).await?;
    let holidays = rules::holidays_between(
        &holiday_values(records, org).await?,
        &dates.start,
        &dates.end,
    );
    let keys: Vec<String> = holidays.iter().map(|h| h.0.clone()).collect();
    let days = rules::request_days(&dates, &rules, &keys);
    Ok((
        Costed {
            dates,
            days,
            holidays,
        },
        rules,
    ))
}

async fn preview(
    State(state): State<AppState>,

    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<LeaveInput>,
) -> ApiResult<Json<Value>> {
    viewer(&state, &headers, &org).await?;
    let (c, _) = cost(&state.records, &org, &input, false).await?;
    Ok(Json(json!({
        "days": total_days(&c.days),
        "dates": c.days,
        "holidays": c.holidays.iter().map(|(date, name, _)| json!({ "date": date, "name": name })).collect::<Vec<_>>(),
    })))
}

async fn apply(
    State(state): State<AppState>,

    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<LeaveInput>,
) -> ApiResult<Response> {
    let email = viewer(&state, &headers, &org).await?;
    let records = &state.records;
    let (c, rules) = cost(records, &org, &input, true).await?;
    let profile = own_profile(records, &org, &email).await?;
    if exited(&profile) {
        return Err(refuse(
            "Your employment has ended, so you cannot ask for leave",
        ));
    }
    let types = every(records, &org, "leave-types").await?;
    let kind = types
        .iter()
        .find(|t| text(&t.values, "code").as_deref() == Some(c.dates.leave_type.as_str()));
    let name = kind
        .and_then(|t| text(&t.values, "name"))
        .unwrap_or_else(|| c.dates.leave_type.clone());
    match kind {
        None if !types.is_empty() => {
            return Err(refuse(format!("{name} is not offered")));
        }
        Some(t) if t.values.get("active").and_then(Value::as_bool) == Some(false) => {
            return Err(refuse(format!("{name} is no longer offered")));
        }
        Some(t)
            if c.dates.half_day.is_some()
                && t.values.get("allowHalfDay").and_then(Value::as_bool) == Some(false) =>
        {
            return Err(refuse(format!("{name} cannot be taken as a half day")));
        }
        _ => {}
    }
    rules::check_window(
        &c.dates,
        &rules::today(),
        rules.backdate_days,
        text(&profile.values, "joinDate").as_deref(),
        text(&profile.values, "exitDate").as_deref(),
    )
    .map_err(refuse)?;
    if c.days.is_empty() {
        return Err(refuse("Every date you picked is a weekly off or a holiday"));
    }
    let booked: Vec<Booked> = owned_by(records, &org, "leave-requests", "employee", &email)
        .await?
        .iter()
        .filter(|r| is_live(r))
        .filter_map(|r| {
            Some(Booked {
                start: text(&r.values, "startDate")?,
                end: text(&r.values, "endDate")?,
                half_day: text(&r.values, "halfDay"),
            })
        })
        .collect();
    if let Some(date) = rules::taken_date(&c.days, c.dates.half_day.as_deref(), &booked) {
        return Err(clash(format!("You already have leave on {date}")));
    }
    let paid = kind.is_none_or(|t| t.values.get("paid").and_then(Value::as_bool) != Some(false));
    if paid
        && let Some(problem) =
            rules::balance_problem(balances_of(&profile).as_ref(), &c.dates.leave_type, &c.days)
    {
        return Err(refuse(problem));
    }
    let mut values = Map::new();
    values.insert(
        "summary".into(),
        json!(input.summary.as_deref().map(str::trim)),
    );
    values.insert(
        "employee".into(),
        json!(text(&profile.values, "email").unwrap_or(email.clone())),
    );
    values.insert("employeeName".into(), json!(text(&profile.values, "name")));
    values.insert("leaveType".into(), json!(c.dates.leave_type));
    values.insert("startDate".into(), json!(c.dates.start));
    values.insert("endDate".into(), json!(c.dates.end));
    values.insert("halfDay".into(), json!(c.dates.half_day));
    values.insert("days".into(), json!(total_days(&c.days)));
    values.insert("status".into(), json!("pending"));
    let handover = input
        .handover
        .as_deref()
        .map(str::trim)
        .filter(|h| !h.is_empty());
    values.insert("handover".into(), json!(handover));
    let made = records
        .create(
            &org,
            "leave-requests",
            &values,
            None,
            &Actor::person(&email),
        )
        .await?;
    Ok((StatusCode::CREATED, Json(json!({ "request": view(&made) }))).into_response())
}

/// A live record of `module` that belongs to the viewer (its `field` holds their email), or 404 with `missing`.
async fn own_record(
    records: &Records,
    org: &str,
    module: &str,
    id: &str,
    field: &str,
    email: &str,
    missing: &str,
) -> ApiResult<RecordView> {
    records
        .get(org, module, id)
        .await?
        .filter(|r| r.deleted_at.is_none())
        .filter(|r| text(&r.values, field).is_some_and(|e| same_email(&e, email)))
        .ok_or_else(|| ApiError::not_found(missing))
}

async fn cancel(
    State(state): State<AppState>,

    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let email = viewer(&state, &headers, &org).await?;
    let r = own_record(
        &state.records,
        &org,
        "leave-requests",
        &id,
        "employee",
        &email,
        "Leave request not found",
    )
    .await?;
    if !is_live(&r) {
        return Err(refuse("This request is already closed"));
    }
    if text(&r.values, "status").as_deref() == Some("approved")
        && text(&r.values, "startDate").is_some_and(|s| s <= rules::today())
    {
        return Err(refuse(
            "Leave that has already started can only be cancelled by HR",
        ));
    }
    let mut set = Map::new();
    set.insert("status".into(), json!("cancelled"));
    let saved = save(&state.records, &org, "leave-requests", &r, set, &email).await?;
    Ok(Json(json!({ "request": view(&saved) })))
}

/// The viewer's own records of a module with an owner field, in the module's default order. Members get the same
/// from the module API; owners and admins, who see everyone's there, need this for their own page.
async fn mine(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, module)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let email = viewer(&state, &headers, &org).await?;
    let m = state.records.module(&module)?;
    let owner = m
        .owner
        .clone()
        .ok_or_else(|| ApiError::not_found("No such module."))?;
    let mut items = owned_by(&state.records, &org, &module, &owner, &email).await?;
    let sort = m.default_sort.field.clone();
    items.sort_by(|a, b| {
        let (x, y) = (a.values.get(&sort), b.values.get(&sort));
        let order = rules::compare(x, y);
        if m.default_sort.dir == Dir::Desc {
            order.reverse()
        } else {
            order
        }
    });
    Ok(Json(
        json!({ "items": items.iter().map(view).collect::<Vec<_>>() }),
    ))
}

fn person(p: &RecordView) -> Value {
    json!({
        "name": text(&p.values, "name"),
        "email": text(&p.values, "email"),
        "jobTitle": text(&p.values, "jobTitle"),
    })
}

fn reports_of<'a>(profiles: &'a [RecordView], email: &str) -> Vec<&'a RecordView> {
    profiles
        .iter()
        .filter(|p| text(&p.values, "managerEmail").is_some_and(|m| same_email(&m, email)))
        .collect()
}

fn holds(emails: &[String], r: &RecordView) -> bool {
    text(&r.values, "employee").is_some_and(|e| emails.iter().any(|x| same_email(x, &e)))
}

async fn team(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let email = viewer(&state, &headers, &org).await?;
    let profiles = every(&state.records, &org, "profiles").await?;
    let reports = reports_of(&profiles, &email);
    let emails: Vec<String> = reports
        .iter()
        .filter_map(|p| text(&p.values, "email"))
        .collect();
    let mut leave: Vec<RecordView> = if emails.is_empty() {
        Vec::new()
    } else {
        every(&state.records, &org, "leave-requests")
            .await?
            .into_iter()
            .filter(|r| holds(&emails, r))
            .collect()
    };
    leave.sort_by_key(|r| std::cmp::Reverse(text(&r.values, "startDate")));
    Ok(Json(json!({
        "members": reports.iter().map(|p| person(p)).collect::<Vec<_>>(),
        "leave": leave.iter().map(view).collect::<Vec<_>>(),
    })))
}

#[derive(Deserialize)]
struct MonthQuery {
    month: Option<String>,
}

async fn calendar(
    State(state): State<AppState>,

    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<MonthQuery>,
) -> ApiResult<Json<Value>> {
    let email = viewer(&state, &headers, &org).await?;
    let month = q.month.unwrap_or_else(|| rules::today()[..7].to_owned());
    let (from, to) = rules::month_range(&month).ok_or_else(|| {
        let mut e = portal_engine::values::FieldErrors::new();
        e.insert("month".into(), "Use a YYYY-MM month".into());
        ApiError::invalid(e)
    })?;
    let records = &state.records;
    let rules = work_rules(records, &org).await?;
    let profiles = every(records, &org, "profiles").await?;
    let mine = profiles
        .iter()
        .find(|p| text(&p.values, "email").is_some_and(|e| same_email(&e, &email)));
    let mut people: Vec<String> = vec![email.clone()];
    people.extend(
        reports_of(&profiles, &email)
            .iter()
            .filter_map(|p| text(&p.values, "email")),
    );
    if let Some(manager) = mine.and_then(|p| text(&p.values, "managerEmail")) {
        people.extend(
            reports_of(&profiles, &manager)
                .iter()
                .filter_map(|p| text(&p.values, "email")),
        );
    }
    let name_of = |e: &str| {
        profiles
            .iter()
            .find(|p| text(&p.values, "email").is_some_and(|x| same_email(&x, e)))
            .and_then(|p| text(&p.values, "name"))
    };
    let mut leave: Vec<Value> = every(records, &org, "leave-requests")
        .await?
        .iter()
        .filter(|r| is_live(r) && holds(&people, r))
        .filter_map(|r| {
            let start = text(&r.values, "startDate")?;
            let end = text(&r.values, "endDate")?;
            if start > to || end < from {
                return None;
            }
            let who = text(&r.values, "employee")?;
            Some(json!({
                "id": r.id,
                "from": start,
                "to": end,
                "name": text(&r.values, "employeeName").or_else(|| name_of(&who)).unwrap_or_else(|| who.clone()),
                "email": who,
                "status": text(&r.values, "status"),
                "leaveType": text(&r.values, "leaveType"),
                "halfDay": text(&r.values, "halfDay"),
                "mine": same_email(&who, &email),
            }))
        })
        .collect();
    leave.sort_by(|a, b| a["from"].as_str().cmp(&b["from"].as_str()));
    let holidays = rules::holidays_between(&holiday_values(records, &org).await?, &from, &to);
    Ok(Json(json!({
        "month": month,
        "weeklyOffs": rules.weekly_offs,
        "holidays": holidays.iter().map(|(date, name, optional)| json!({ "date": date, "name": name, "optional": optional })).collect::<Vec<_>>(),
        "leave": leave,
    })))
}

async fn submit_target(
    State(state): State<AppState>,

    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<TargetInput>,
) -> ApiResult<Json<Value>> {
    let email = viewer(&state, &headers, &org).await?;
    let t = own_record(
        &state.records,
        &org,
        "targets",
        &id,
        "employee",
        &email,
        "Target not found",
    )
    .await?;
    if text(&t.values, "status").as_deref() != Some("assigned") {
        return Err(clash("This target is no longer open for a report"));
    }
    let mut set = rules::check_target(&input).map_err(ApiError::invalid)?;
    set.insert("status".into(), json!("submitted"));
    set.insert("submittedAt".into(), json!(rules::now_rfc3339()));
    let saved = save(&state.records, &org, "targets", &t, set, &email).await?;
    Ok(Json(json!({ "target": view(&saved) })))
}

async fn bank_change(
    State(state): State<AppState>,
    Extension(ext): Extension<Arc<Employee>>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<BankInput>,
) -> ApiResult<Response> {
    let email = viewer(&state, &headers, &org).await?;
    let records = &state.records;
    let mut values = rules::check_bank(&input).map_err(ApiError::invalid)?;
    let profile = own_profile(records, &org, &email).await?;
    if exited(&profile) {
        return Err(refuse(
            "Your employment has ended, so your bank details are read-only",
        ));
    }
    let waiting = owned_by(records, &org, "bank-changes", "employee", &email)
        .await?
        .iter()
        .any(|r| text(&r.values, "status").as_deref() == Some("pending"));
    if waiting {
        return Err(clash("You already have a bank change waiting for HR"));
    }
    let number = values["accountNumber"]
        .as_str()
        .unwrap_or_default()
        .to_owned();
    let ifsc = values["ifsc"].as_str().unwrap_or_default().to_owned();
    if rules::same_account(&profile.values, &number, &ifsc) {
        return Err(refuse("This is already your salary account"));
    }
    let employee = text(&profile.values, "email").unwrap_or(email.clone());
    // The record, its events and the audit log carry the masked number and one only HR can open.
    let sealed = ext
        .transit
        .seal_text(&number, &seal::bank_transit_place(&org, &employee))
        .map_err(|e| ApiError::internal(&format!("bank change: {e}")))?;
    values.insert("accountNumber".into(), json!(seal::mask(&number)));
    values.insert("accountSealed".into(), json!(sealed));
    values.insert("employee".into(), json!(employee));
    values.insert("employeeName".into(), json!(text(&profile.values, "name")));
    values.insert("status".into(), json!("pending"));
    let made = records
        .create(&org, "bank-changes", &values, None, &Actor::person(&email))
        .await?;
    Ok((StatusCode::CREATED, Json(json!({ "change": view(&made) }))).into_response())
}
