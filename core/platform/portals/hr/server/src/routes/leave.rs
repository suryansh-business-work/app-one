//! Leave decisions, balances and adjustments, and decisions on bank-account changes.

use super::{desk_user, not_own};
use crate::rules::input::{
    BankInput, Decision, LeaveAdjustInput, bank_values, check_decision, check_leave_adjustment,
    clean,
};
use crate::rules::today;
use crate::store::{
    self, Change, Settings, conflict, employee_by_email, history, leave_data, refresh_balances, s,
    save,
};
use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::seal::Sealer;
use serde::Deserialize;
use serde_json::{Map, Value, json};

#[derive(Deserialize)]
pub struct YearQuery {
    year: Option<i64>,
}

/// Everyone's balances for a leave year (the current one by default).
pub async fn balances(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<YearQuery>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    let records = &st.records;
    let settings = Settings::from(&store::settings(records, &org, &actor).await?);
    let data = leave_data(records, &org).await?;
    let day = today();
    let mut people = records.all(&org, "employees", &Map::new()).await?;
    people.retain(|p| s(&p.values, "status") != "exited");
    people.sort_by_key(|p| s(&p.values, "name").to_lowercase());
    let mut head = json!({});
    let rows: Vec<Value> = people
        .iter()
        .map(|p| {
            let b = data.balances(p, &settings, q.year, &day);
            head = json!({ "year": b["year"], "from": b["from"], "to": b["to"] });
            json!({
                "employee": { "id": p.id, "name": s(&p.values, "name"), "email": s(&p.values, "email"), "employeeCode": store::opt(&p.values, "employeeCode") },
                "balances": b["balances"],
            })
        })
        .collect();
    if rows.is_empty() {
        let year = q
            .year
            .unwrap_or_else(|| crate::rules::leave::leave_year_of(&day, settings.start_month));
        let (from, to) = crate::rules::leave::leave_year_range(year, settings.start_month);
        head = json!({ "year": year, "from": from, "to": to });
    }
    head["rows"] = json!(rows);
    Ok(Json(head))
}

pub async fn adjust(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(a): Json<LeaveAdjustInput>,
) -> ApiResult<Response> {
    let actor = desk_user(&st, &headers, &org).await?;
    let records = &st.records;
    let mut c = check_leave_adjustment(&a);
    c.choice(
        "leaveType",
        &a.leave_type,
        &records.choices(&org, "leave", "leaveType"),
        "Choose a leave type",
    );
    let emp = records
        .get(&org, "employees", a.employee_id.trim())
        .await?
        .filter(|r| r.deleted_at.is_none());
    if c.ok("employeeId") && emp.is_none() {
        c.fail("employeeId", "Choose the employee");
    }
    let mut by_code = Map::new();
    by_code.insert("code".into(), json!(a.leave_type));
    if c.ok("leaveType") && records.all(&org, "leave-types", &by_code).await?.is_empty() {
        c.fail("leaveType", "Choose a leave type");
    }
    c.done()?;
    let emp = emp.ok_or_else(|| ApiError::not_found("No such employee."))?;
    not_own(
        &st,
        &org,
        &actor,
        s(&emp.values, "email"),
        "change your own leave balance",
    )
    .await?;
    let mut v = Map::new();
    v.insert(
        "note".into(),
        json!(clean(a.note.as_ref()).unwrap_or_default()),
    );
    v.insert("employee".into(), json!(emp.id));
    v.insert("leaveType".into(), json!(a.leave_type));
    v.insert("leaveYear".into(), json!(a.leave_year));
    v.insert("days".into(), json!(a.days));
    let adjustment = records
        .create(&org, "leave-adjustments", &v, None, &actor)
        .await?;
    let balances = refresh_balances(records, &org, &emp.id, &actor).await?;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "adjustment": adjustment, "balances": balances })),
    )
        .into_response())
}

pub async fn decide(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(d): Json<Decision>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    let records = &st.records;
    let leave = store::live(records, &org, "leave", &id, "No such leave request.").await?;
    not_own(
        &st,
        &org,
        &actor,
        s(&leave.values, "employee"),
        "decide your own leave request",
    )
    .await?;
    if s(&leave.values, "status") != "pending" {
        return Err(conflict("This request has already been decided"));
    }
    check_decision(&d, "Say why the request is declined").done()?;
    let mut patch = Map::new();
    patch.insert(
        "status".into(),
        json!(if d.approve { "approved" } else { "rejected" }),
    );
    patch.insert("approver".into(), json!(actor.email));
    patch.insert(
        "decisionNote".into(),
        clean(d.note.as_ref()).map_or(Value::Null, Value::String),
    );
    let saved = save(records, &org, "leave", &leave, patch, &actor).await?;
    if let Some(emp) = employee_by_email(records, &org, s(&leave.values, "employee")).await? {
        refresh_balances(records, &org, &emp.id, &actor).await?;
    }
    Ok(Json(json!({ "leave": saved })))
}

/// Approving a bank change puts the new account on the employee's record (and history); rejecting needs a reason.
pub async fn bank_decision(
    State(st): State<AppState>,
    axum::Extension(sealer): axum::Extension<Sealer>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(d): Json<Decision>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    let records = &st.records;
    let req = store::live(records, &org, "bank-requests", &id, "No such bank change.").await?;
    if s(&req.values, "status") != "pending" {
        return Err(conflict("This request has already been decided"));
    }
    not_own(
        &st,
        &org,
        &actor,
        s(&req.values, "employee"),
        "decide your own bank change",
    )
    .await?;
    check_decision(&d, "Say why the request is rejected").done()?;
    let emp = employee_by_email(records, &org, s(&req.values, "employee")).await?;
    if d.approve {
        let Some(emp) = &emp else {
            return Err(conflict(
                "There is no employee record with this work email, so the account cannot be saved",
            ));
        };
        let v = &req.values;
        let number = crate::bank::request_number(records, &sealer, &org, &req.id, v).await?;
        crate::bank::put(records, &sealer, &org, "employees", &emp.id, &number).await?;
        let bank = BankInput {
            account_name: Some(s(v, "accountName").to_owned()),
            account_number: Some(number),
            ifsc: Some(s(v, "ifsc").to_owned()),
            bank_name: store::opt(v, "bankName").map(str::to_owned),
            pan: store::opt(&emp.values, "pan").map(str::to_owned),
            uan: store::opt(&emp.values, "uan").map(str::to_owned),
            reason: None,
        };
        let patch = bank_values(&bank);
        let labels = [
            ("bankAccountName", "Account holder"),
            ("bankAccountMasked", "Account"),
            ("ifsc", "IFSC"),
            ("bankName", "Bank"),
        ];
        let details: Vec<Change> = store::changes(&emp.values, &patch, &labels);
        save(records, &org, "employees", emp, patch, &actor).await?;
        history(
            records,
            &org,
            &emp.id,
            "bank-updated",
            "Bank account changed at the employee's request",
            Some(&today()),
            store::opt(v, "reason"),
            &details,
            &actor,
        )
        .await?;
    }
    let mut patch = Map::new();
    patch.insert(
        "status".into(),
        json!(if d.approve { "approved" } else { "rejected" }),
    );
    patch.insert(
        "decisionNote".into(),
        clean(d.note.as_ref()).map_or(Value::Null, Value::String),
    );
    patch.insert("decidedBy".into(), json!(actor.email));
    let saved = save(records, &org, "bank-requests", &req, patch, &actor).await?;
    Ok(Json(json!({ "request": saved })))
}
