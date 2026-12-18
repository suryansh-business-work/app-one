//! Payroll runs: a month drafted into one salary line per person, checked (issues, adjustments, holds), approved,
//! sent back or released. Releasing publishes the payable lines, which become payslips on the Employee portal.

use super::{desk_user, not_own};
use crate::rules::employee::{Kind, lines_of};
use crate::rules::input::{
    Check, LineAdjustmentInput, Said, check_line_adjustment, clean, is_month,
};
use crate::rules::payroll::{
    BLOCKING, IssueFacts, NOTE_MAX, Revision, can_edit_run, can_release_run, can_return_run,
    earn_month, employed_window, is_fixed, is_payable, is_target_linked, issues_for, line_totals,
    months_due_for_draft, pay_date_for, variable_for,
};
use crate::rules::{now, to_paise, to_rupees, today};
use crate::store::{
    self, LeaveData, Settings, b, conflict, event, leave_data, n, opt, push_json, s, save,
};
use axum::Json;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use portal_engine::calendar::{first_day_of, last_day_of};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::records::{Actor, RecordView, Records};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::{HashMap, HashSet};

fn not_draft() -> ApiError {
    conflict("Only a draft run can change. Send it back to draft first.")
}

fn by_run(run_id: &str) -> Map<String, Value> {
    let mut m = Map::new();
    m.insert("run".into(), json!(run_id));
    m
}

fn issues_of(v: &Map<String, Value>) -> Vec<&str> {
    v.get("issues")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default()
}

fn is_blocked(line: &RecordView) -> bool {
    !b(&line.values, "held") && issues_of(&line.values).iter().any(|i| BLOCKING.contains(i))
}

/// What a recompute keeps of a line: HR's adjustments and a hold.
struct Kept {
    adjustments: Value,
    held: bool,
    hold_reason: Value,
}

/// Everything a month's lines are worked out from, loaded in a fixed number of reads.
struct MonthInputs {
    people: Vec<RecordView>,
    revisions: HashMap<String, Vec<Revision>>,
    /// email → day → unpaid share
    unpaid: HashMap<String, HashMap<String, f64>>,
    pending: HashSet<String>,
    /// email → reviewed targets not paid in another run
    reviewed: HashMap<String, Vec<RecordView>>,
    unreviewed: HashSet<String>,
    /// What salaries are paid in: the organization's currency.
    currency: String,
}

async fn load_inputs(
    records: &Records,
    org: &str,
    month: &str,
    run_id: &str,
    settings: &Settings,
    data: &LeaveData,
) -> ApiResult<MonthInputs> {
    let none = Map::new();
    let currency = records.currency(org);
    let (first, last) = (first_day_of(month), last_day_of(month));
    let people: Vec<RecordView> = records
        .all(org, "employees", &none)
        .await?
        .into_iter()
        .filter(|p| {
            let v = &p.values;
            opt(v, "joinDate").is_some_and(|j| j <= last.as_str())
                && match s(v, "status") {
                    "exited" => opt(v, "exitDate").is_some_and(|e| e >= first.as_str()),
                    _ => true,
                }
        })
        .collect();
    let mut revisions: HashMap<String, Vec<Revision>> = HashMap::new();
    for c in records.all(org, "compensation", &none).await? {
        revisions
            .entry(s(&c.values, "employee").to_owned())
            .or_default()
            .push(Revision {
                id: c.id.clone(),
                effective_from: s(&c.values, "effectiveFrom").to_owned(),
                currency: opt(&c.values, "currency")
                    .map_or_else(|| currency.clone(), str::to_owned),
                lines: lines_of(c.values.get("lines")),
            });
    }
    let people: Vec<RecordView> = people
        .into_iter()
        .filter(|p| revisions.contains_key(&p.id))
        .collect();
    // Variable pay never reaches back before the first run: earlier months were paid outside payroll.
    let other_runs = records.all(org, "payroll-runs", &none).await?;
    let floor = other_runs
        .iter()
        .filter(|r| r.id != run_id)
        .map(|r| s(&r.values, "month").to_owned())
        .filter(|m| m.as_str() < month)
        .min()
        .unwrap_or_else(|| month.to_owned());
    let floor_first = first_day_of(&floor);
    let mut unpaid: HashMap<String, HashMap<String, f64>> = HashMap::new();
    let mut pending = HashSet::new();
    for l in &data.leave {
        let v = &l.values;
        let email = s(v, "employee").to_lowercase();
        let (start, end) = (s(v, "startDate"), s(v, "endDate"));
        if s(v, "status") == "pending" && end >= first.as_str() && start <= last.as_str() {
            pending.insert(email.clone());
        }
        if s(v, "status") == "approved"
            && !data.paid(s(v, "leaveType"))
            && end >= floor_first.as_str()
            && start <= last.as_str()
        {
            let days = unpaid.entry(email).or_default();
            for (day, d) in data.days_of(l, settings) {
                *days.entry(day).or_insert(0.0) += d;
            }
        }
    }
    let claimed: HashSet<String> = records
        .all(org, "payroll-lines", &none)
        .await?
        .iter()
        .filter(|l| s(&l.values, "run") != run_id)
        .flat_map(|l| {
            serde_json::from_str::<Vec<Value>>(s(&l.values, "breakdown"))
                .unwrap_or_default()
                .into_iter()
                .filter_map(|e| e.get("target").and_then(Value::as_str).map(str::to_owned))
        })
        .collect();
    let mut reviewed: HashMap<String, Vec<RecordView>> = HashMap::new();
    let mut unreviewed = HashSet::new();
    for t in records.all(org, "targets", &none).await? {
        let v = &t.values;
        let (tm, email) = (s(v, "month").to_owned(), s(v, "employee").to_lowercase());
        if tm.as_str() < floor.as_str() || tm.as_str() > month {
            continue;
        }
        if s(v, "status") == "reviewed"
            && n(v, "completionPercent").is_some()
            && !claimed.contains(&t.id)
        {
            reviewed.entry(email).or_default().push(t);
        } else if s(v, "status") != "reviewed" && tm == month {
            unreviewed.insert(email);
        }
    }
    Ok(MonthInputs {
        currency,
        people,
        revisions,
        unpaid,
        pending,
        reviewed,
        unreviewed,
    })
}

/// One person's salary line for the month, or None when they were not employed on any of its days.
fn line_for(
    p: &RecordView,
    month: &str,
    run_id: &str,
    pay_on: &str,
    inputs: &MonthInputs,
    kept: Option<&Kept>,
) -> Option<Map<String, Value>> {
    let v = &p.values;
    let email = s(v, "email").to_lowercase();
    let joining = s(v, "joinDate");
    let last = opt(v, "exitDate");
    let window = employed_window(month, joining, last)?;
    let revisions = inputs.revisions.get(&p.id).map_or(&[][..], Vec::as_slice);
    let none = HashMap::new();
    let unpaid = inputs.unpaid.get(&email).unwrap_or(&none);
    let fixed = earn_month(month, Some(&window), revisions, unpaid, is_fixed);
    let mut breakdown: Vec<Value> = Vec::new();
    let mut parts: Vec<(Kind, i64)> = Vec::new();
    for l in &fixed.lines {
        parts.push((l.kind, l.amount_paise));
        breakdown.push(json!({ "label": l.label, "kind": l.kind, "amount": to_rupees(l.amount_paise), "monthly": to_rupees(l.monthly_paise) }));
    }
    for t in inputs.reviewed.get(&email).map_or(&[][..], Vec::as_slice) {
        let tm = s(&t.values, "month");
        let tw = employed_window(tm, joining, last);
        let earned = earn_month(tm, tw.as_ref(), revisions, unpaid, is_target_linked);
        let percent = n(&t.values, "completionPercent").unwrap_or(0.0);
        for (label, base, amount) in variable_for(&earned, percent) {
            parts.push((Kind::Earning, amount));
            breakdown.push(json!({
                "label": format!("{label} ({tm})"), "kind": "earning", "amount": to_rupees(amount), "base": to_rupees(base),
                "targetLinked": true, "percent": percent.clamp(0.0, 100.0), "targetMonth": tm, "target": t.id,
            }));
        }
    }
    let adjustments = kept.map_or_else(|| json!("[]"), |k| k.adjustments.clone());
    parts.extend(adjustment_parts(&adjustments));
    let totals = line_totals(&parts);
    let currency = fixed
        .last_revision
        .as_ref()
        .map_or(inputs.currency.as_str(), |r| r.currency.as_str());
    let has_target_pay = revisions
        .iter()
        .any(|r| r.lines.iter().any(is_target_linked));
    let issues: Vec<&str> = issues_for(&IssueFacts {
        covered_days: fixed.covered_days,
        currency,
        paid_in: &inputs.currency,
        has_bank: opt(v, "bankAccountMasked").is_some() && opt(v, "ifsc").is_some(),
        net_paise: totals.net,
        pending_leave: inputs.pending.contains(&email),
        unreviewed_variable: has_target_pay && inputs.unreviewed.contains(&email),
    })
    .into_iter()
    .map(|i| i.as_str())
    .collect();
    let mut out = Map::new();
    out.insert("employeeName".into(), json!(s(v, "name")));
    out.insert("run".into(), json!(run_id));
    out.insert("employee".into(), json!(p.id));
    out.insert("employeeEmail".into(), json!(email));
    out.insert(
        "employeeCode".into(),
        opt(v, "employeeCode").map_or(Value::Null, |c| json!(c)),
    );
    out.insert("month".into(), json!(month));
    out.insert("payOn".into(), json!(pay_on));
    out.insert("daysInMonth".into(), json!(fixed.days_in_month));
    out.insert("payableDays".into(), json!(fixed.payable_days));
    out.insert("lopDays".into(), json!(fixed.lop_days));
    out.insert("gross".into(), json!(to_rupees(totals.gross)));
    out.insert("deductions".into(), json!(to_rupees(totals.deductions)));
    out.insert("net".into(), json!(to_rupees(totals.net)));
    out.insert("employer".into(), json!(to_rupees(totals.employer)));
    out.insert("held".into(), json!(kept.is_some_and(|k| k.held)));
    out.insert(
        "holdReason".into(),
        kept.map_or(Value::Null, |k| k.hold_reason.clone()),
    );
    out.insert("issues".into(), json!(issues));
    out.insert(
        "breakdown".into(),
        json!(Value::Array(breakdown).to_string()),
    );
    out.insert("adjustments".into(), adjustments);
    out.insert("published".into(), json!(false));
    Some(out)
}

/// HR's one-off additions and deductions of a line, as totals parts.
fn adjustment_parts(adjustments: &Value) -> Vec<(Kind, i64)> {
    adjustments
        .as_str()
        .and_then(|t| serde_json::from_str::<Vec<Value>>(t).ok())
        .unwrap_or_default()
        .iter()
        .map(|a| {
            let kind = if a["kind"] == "deduction" {
                Kind::Deduction
            } else {
                Kind::Earning
            };
            (kind, to_paise(a["amount"].as_f64().unwrap_or(0.0)))
        })
        .collect()
}

/// A line's totals and its negative-net issue again, after its adjustments changed.
fn retotal(line: &RecordView, adjustments: Value) -> Map<String, Value> {
    let mut parts: Vec<(Kind, i64)> =
        serde_json::from_str::<Vec<Value>>(s(&line.values, "breakdown"))
            .unwrap_or_default()
            .iter()
            .map(|e| {
                let kind = match e["kind"].as_str() {
                    Some("deduction") => Kind::Deduction,
                    Some("employer") => Kind::Employer,
                    _ => Kind::Earning,
                };
                (kind, to_paise(e["amount"].as_f64().unwrap_or(0.0)))
            })
            .collect();
    parts.extend(adjustment_parts(&adjustments));
    let t = line_totals(&parts);
    let mut issues: Vec<&str> = issues_of(&line.values)
        .into_iter()
        .filter(|i| *i != "negative-net")
        .collect();
    if t.net < 0 {
        // Keep the order of the rules: after no-bank, before the currency.
        let at = issues
            .iter()
            .position(|i| !matches!(*i, "no-compensation" | "no-bank"))
            .unwrap_or(issues.len());
        issues.insert(at, "negative-net");
    }
    let mut patch = Map::new();
    patch.insert("gross".into(), json!(to_rupees(t.gross)));
    patch.insert("deductions".into(), json!(to_rupees(t.deductions)));
    patch.insert("net".into(), json!(to_rupees(t.net)));
    patch.insert("employer".into(), json!(to_rupees(t.employer)));
    patch.insert("issues".into(), json!(issues));
    patch.insert("adjustments".into(), adjustments);
    patch
}

async fn lines_of_run(records: &Records, org: &str, run_id: &str) -> ApiResult<Vec<RecordView>> {
    let mut lines = records.all(org, "payroll-lines", &by_run(run_id)).await?;
    lines.sort_by_key(|l| s(&l.values, "employeeName").to_lowercase());
    Ok(lines)
}

/// The run's totals from its lines, saved with `extra` (status, history…).
async fn save_totals(
    records: &Records,
    org: &str,
    run: &RecordView,
    mut extra: Map<String, Value>,
    actor: &Actor,
) -> ApiResult<(RecordView, Vec<RecordView>)> {
    let lines = lines_of_run(records, org, &run.id).await?;
    let sum = |k: &str| {
        to_rupees(
            lines
                .iter()
                .map(|l| to_paise(n(&l.values, k).unwrap_or(0.0)))
                .sum(),
        )
    };
    extra.insert("employees".into(), json!(lines.len()));
    extra.insert(
        "held".into(),
        json!(lines.iter().filter(|l| b(&l.values, "held")).count()),
    );
    extra.insert("gross".into(), json!(sum("gross")));
    extra.insert("deductions".into(), json!(sum("deductions")));
    extra.insert("net".into(), json!(sum("net")));
    extra.insert("employer".into(), json!(sum("employer")));
    extra.insert(
        "blocking".into(),
        json!(lines.iter().filter(|l| is_blocked(l)).count()),
    );
    let run = save(records, org, "payroll-runs", run, extra, actor).await?;
    Ok((run, lines))
}

/// Works the run's lines out again, keeping adjustments and holds; lines of people no longer paid go.
async fn compute(records: &Records, org: &str, run: &RecordView, actor: &Actor) -> ApiResult<()> {
    let month = s(&run.values, "month").to_owned();
    let settings = Settings::from(&store::settings(records, org, actor).await?);
    let data = leave_data(records, org).await?;
    let inputs = load_inputs(records, org, &month, &run.id, &settings, &data).await?;
    let pay_on = pay_date_for(&month, settings.schedule.timing, settings.schedule.pay_day);
    let existing = records.all(org, "payroll-lines", &by_run(&run.id)).await?;
    let mut by_employee: HashMap<String, RecordView> = existing
        .into_iter()
        .map(|l| (s(&l.values, "employee").to_owned(), l))
        .collect();
    for p in &inputs.people {
        let old = by_employee.remove(&p.id);
        let kept = old.as_ref().map(|l| Kept {
            adjustments: l
                .values
                .get("adjustments")
                .cloned()
                .filter(|a| !a.is_null())
                .unwrap_or_else(|| json!("[]")),
            held: b(&l.values, "held"),
            hold_reason: l.values.get("holdReason").cloned().unwrap_or(Value::Null),
        });
        let Some(values) = line_for(p, &month, &run.id, &pay_on, &inputs, kept.as_ref()) else {
            if let Some(l) = old {
                store::remove(records, org, "payroll-lines", &l.id, actor).await?;
            }
            continue;
        };
        match old {
            Some(l) => {
                save(records, org, "payroll-lines", &l, values, actor).await?;
            }
            None => {
                records
                    .create(org, "payroll-lines", &values, None, actor)
                    .await?;
            }
        }
    }
    for (_, l) in by_employee {
        store::remove(records, org, "payroll-lines", &l.id, actor).await?;
    }
    Ok(())
}

async fn run_of(records: &Records, org: &str, id: &str) -> ApiResult<RecordView> {
    store::live(records, org, "payroll-runs", id, "No such payroll run.").await
}

fn answer(run: RecordView, lines: Vec<RecordView>) -> Json<Value> {
    Json(json!({ "run": run, "lines": lines }))
}

pub async fn runs(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    let records = &st.records;
    let mut runs = records.all(&org, "payroll-runs", &Map::new()).await?;
    runs.sort_by(|a, b| s(&b.values, "month").cmp(s(&a.values, "month")));
    let settings = Settings::from(&store::settings(records, &org, &actor).await?);
    let due: Vec<String> = months_due_for_draft(&today(), &settings.schedule)
        .into_iter()
        .filter(|m| !runs.iter().any(|r| s(&r.values, "month") == m))
        .collect();
    Ok(Json(json!({ "runs": runs, "dueMonths": due })))
}

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct MonthBody {
    month: String,
}

pub async fn create_run(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(body): Json<MonthBody>,
) -> ApiResult<Response> {
    let actor = desk_user(&st, &headers, &org).await?;
    let records = &st.records;
    let month = body.month.trim().to_owned();
    let mut c = Check::default();
    if !is_month(&month) {
        c.fail("month", "Use a YYYY-MM month");
    }
    c.done()?;
    let mut same = Map::new();
    same.insert("month".into(), json!(month));
    if !records.all(&org, "payroll-runs", &same).await?.is_empty() {
        return Err(conflict(format!(
            "There is already a payroll run for {month}"
        )));
    }
    let settings = Settings::from(&store::settings(records, &org, &actor).await?);
    let mut v = Map::new();
    v.insert("month".into(), json!(month));
    v.insert("status".into(), json!("draft"));
    v.insert(
        "payOn".into(),
        json!(pay_date_for(
            &month,
            settings.schedule.timing,
            settings.schedule.pay_day
        )),
    );
    v.insert(
        "history".into(),
        push_json(None, event(&actor.email, "drafted", None)),
    );
    let run = records
        .create(&org, "payroll-runs", &v, None, &actor)
        .await?;
    compute(records, &org, &run, &actor).await?;
    let (run, lines) = save_totals(records, &org, &run, Map::new(), &actor).await?;
    Ok((StatusCode::CREATED, answer(run, lines)).into_response())
}

pub async fn run(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    desk_user(&st, &headers, &org).await?;
    let run = run_of(&st.records, &org, &id).await?;
    let lines = lines_of_run(&st.records, &org, &id).await?;
    Ok(answer(run, lines))
}

pub async fn recompute(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    let records = &st.records;
    let run = run_of(records, &org, &id).await?;
    if !can_edit_run(s(&run.values, "status")) {
        return Err(not_draft());
    }
    compute(records, &org, &run, &actor).await?;
    let mut extra = Map::new();
    extra.insert(
        "history".into(),
        push_json(
            run.values.get("history"),
            event(&actor.email, "recomputed", None),
        ),
    );
    let (run, lines) = save_totals(records, &org, &run, extra, &actor).await?;
    Ok(answer(run, lines))
}

pub async fn approve(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    let records = &st.records;
    let run = run_of(records, &org, &id).await?;
    if !can_edit_run(s(&run.values, "status")) {
        return Err(conflict("Only a draft run can be approved"));
    }
    let lines = lines_of_run(records, &org, &id).await?;
    if lines.iter().any(is_blocked) {
        return Err(conflict(
            "Some salaries have issues that stop payment. Fix them or hold those salaries first.",
        ));
    }
    let mut extra = Map::new();
    extra.insert("status".into(), json!("approved"));
    extra.insert("approvedBy".into(), json!(actor.email));
    extra.insert("approvedAt".into(), json!(now()));
    extra.insert("returnNote".into(), Value::Null);
    extra.insert(
        "history".into(),
        push_json(
            run.values.get("history"),
            event(&actor.email, "approved", None),
        ),
    );
    let (run, lines) = save_totals(records, &org, &run, extra, &actor).await?;
    Ok(answer(run, lines))
}

pub async fn send_back(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(body): Json<Said>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    let records = &st.records;
    let run = run_of(records, &org, &id).await?;
    if !can_return_run(s(&run.values, "status")) {
        return Err(conflict("Only an approved run can be sent back"));
    }
    let mut c = Check::default();
    c.note(
        "note",
        body.note.as_ref(),
        Some("Say what needs to change"),
        NOTE_MAX,
    );
    c.done()?;
    let note = clean(body.note.as_ref()).unwrap_or_default();
    let mut extra = Map::new();
    extra.insert("status".into(), json!("draft"));
    extra.insert("approvedBy".into(), Value::Null);
    extra.insert("approvedAt".into(), Value::Null);
    extra.insert("returnNote".into(), json!(note));
    extra.insert(
        "history".into(),
        push_json(
            run.values.get("history"),
            event(&actor.email, "returned", Some(&note)),
        ),
    );
    let (run, lines) = save_totals(records, &org, &run, extra, &actor).await?;
    Ok(answer(run, lines))
}

pub async fn release(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    let records = &st.records;
    let run = run_of(records, &org, &id).await?;
    if !can_release_run(s(&run.values, "status")) {
        return Err(conflict("Only an approved run can be released"));
    }
    let pay_on = s(&run.values, "payOn").to_owned();
    for line in lines_of_run(records, &org, &id).await? {
        let v = &line.values;
        if is_payable(
            b(v, "held"),
            &issues_of(v),
            to_paise(n(v, "net").unwrap_or(0.0)),
        ) {
            let mut patch = Map::new();
            patch.insert("published".into(), json!(true));
            if !pay_on.is_empty() {
                patch.insert("payOn".into(), json!(pay_on));
            }
            save(records, &org, "payroll-lines", &line, patch, &actor).await?;
        }
    }
    let mut extra = Map::new();
    extra.insert("status".into(), json!("released"));
    extra.insert("releasedAt".into(), json!(now()));
    extra.insert(
        "history".into(),
        push_json(
            run.values.get("history"),
            event(&actor.email, "released", None),
        ),
    );
    let (run, lines) = save_totals(records, &org, &run, extra, &actor).await?;
    Ok(answer(run, lines))
}

pub async fn delete_run(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<StatusCode> {
    let actor = desk_user(&st, &headers, &org).await?;
    let records = &st.records;
    let run = run_of(records, &org, &id).await?;
    if !can_edit_run(s(&run.values, "status")) {
        return Err(conflict("Only a draft run can be deleted"));
    }
    for l in lines_of_run(records, &org, &id).await? {
        store::remove(records, &org, "payroll-lines", &l.id, &actor).await?;
    }
    store::remove(records, &org, "payroll-runs", &id, &actor).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// The line and its run, when the run is still a draft and the line is not the actor's own salary.
async fn draft_line(
    st: &AppState,
    org: &str,
    id: &str,
    actor: &Actor,
) -> ApiResult<(RecordView, RecordView)> {
    let records = &st.records;
    let line = store::live(records, org, "payroll-lines", id, "No such salary line.").await?;
    let run = run_of(records, org, s(&line.values, "run")).await?;
    if !can_edit_run(s(&run.values, "status")) {
        return Err(not_draft());
    }
    not_own(
        st,
        org,
        actor,
        s(&line.values, "employeeEmail"),
        "change your own salary line",
    )
    .await?;
    Ok((line, run))
}

/// Saves the line, then the run's totals with a history entry.
async fn line_changed(
    records: &Records,
    org: &str,
    (line, run): (&RecordView, &RecordView),
    patch: Map<String, Value>,
    action: &str,
    note: Option<&str>,
    actor: &Actor,
) -> ApiResult<Json<Value>> {
    let line = save(records, org, "payroll-lines", line, patch, actor).await?;
    let mut extra = Map::new();
    let what = format!(
        "{} · {}",
        s(&line.values, "employeeName"),
        note.unwrap_or_default()
    );
    extra.insert(
        "history".into(),
        push_json(
            run.values.get("history"),
            event(&actor.email, action, Some(what.trim_end_matches(" · "))),
        ),
    );
    let (run, _) = save_totals(records, org, run, extra, actor).await?;
    Ok(Json(json!({ "run": run, "line": line })))
}

fn adjustments_list(line: &RecordView) -> Vec<Value> {
    serde_json::from_str(s(&line.values, "adjustments")).unwrap_or_default()
}

pub async fn add_adjustment(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(a): Json<LineAdjustmentInput>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    let records = &st.records;
    check_line_adjustment(&a).done()?;
    let (line, run) = draft_line(&st, &org, &id, &actor).await?;
    let mut list = adjustments_list(&line);
    let mut item = json!({ "label": a.label.trim(), "kind": a.kind, "amount": a.amount, "by": actor.email, "at": now() });
    if let Some(note) = clean(a.note.as_ref()) {
        item["note"] = json!(note);
    }
    list.push(item);
    let patch = retotal(&line, json!(Value::Array(list).to_string()));
    line_changed(
        records,
        &org,
        (&line, &run),
        patch,
        "adjusted",
        Some(a.label.trim()),
        &actor,
    )
    .await
}

pub async fn remove_adjustment(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id, index)): Path<(String, String, usize)>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    let records = &st.records;
    let (line, run) = draft_line(&st, &org, &id, &actor).await?;
    let mut list = adjustments_list(&line);
    if index >= list.len() {
        return Err(ApiError::not_found("No such adjustment."));
    }
    let gone = list.remove(index);
    let patch = retotal(&line, json!(Value::Array(list).to_string()));
    let label = format!("removed {}", gone["label"].as_str().unwrap_or_default());
    line_changed(
        records,
        &org,
        (&line, &run),
        patch,
        "adjusted",
        Some(&label),
        &actor,
    )
    .await
}

pub async fn hold(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(body): Json<Said>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    let records = &st.records;
    let mut c = Check::default();
    c.note(
        "reason",
        body.reason.as_ref(),
        Some("Say why this salary is held"),
        NOTE_MAX,
    );
    c.done()?;
    let (line, run) = draft_line(&st, &org, &id, &actor).await?;
    let reason = clean(body.reason.as_ref()).unwrap_or_default();
    let mut patch = Map::new();
    patch.insert("held".into(), json!(true));
    patch.insert("holdReason".into(), json!(reason));
    line_changed(
        records,
        &org,
        (&line, &run),
        patch,
        "held",
        Some(&reason),
        &actor,
    )
    .await
}

pub async fn unhold(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    let records = &st.records;
    let (line, run) = draft_line(&st, &org, &id, &actor).await?;
    let mut patch = Map::new();
    patch.insert("held".into(), json!(false));
    patch.insert("holdReason".into(), Value::Null);
    line_changed(
        records,
        &org,
        (&line, &run),
        patch,
        "released-hold",
        None,
        &actor,
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(values: Value) -> RecordView {
        let mut r = RecordView::from_doc(&mongodb::bson::doc! { "_id": "l1", "version": 1_i64 });
        r.values = values.as_object().cloned().unwrap_or_default();
        r
    }

    #[test]
    fn retotals_a_line_after_an_adjustment_and_flags_a_net_below_zero() {
        let l = line(json!({
            "breakdown": r#"[{"label":"Basic","kind":"earning","amount":1000},{"label":"PF","kind":"deduction","amount":120},{"label":"Employer PF","kind":"employer","amount":120}]"#,
            "issues": ["no-bank", "pending-leave"],
        }));
        let patch = retotal(
            &l,
            json!(r#"[{"label":"Bonus","kind":"earning","amount":10.5}]"#),
        );
        assert_eq!(patch["gross"], json!(1010.5));
        assert_eq!(patch["net"], json!(890.5));
        assert_eq!(patch["employer"], json!(120.0));
        assert_eq!(patch["issues"], json!(["no-bank", "pending-leave"]));
        let patch = retotal(
            &l,
            json!(r#"[{"label":"Advance","kind":"deduction","amount":2000}]"#),
        );
        assert_eq!(patch["net"], json!(-1120.0));
        assert_eq!(
            patch["issues"],
            json!(["no-bank", "negative-net", "pending-leave"])
        );
    }

    #[test]
    fn a_held_line_does_not_block_the_run() {
        assert!(is_blocked(&line(
            json!({ "issues": ["no-bank"], "held": false })
        )));
        assert!(!is_blocked(&line(
            json!({ "issues": ["no-bank"], "held": true })
        )));
        assert!(!is_blocked(&line(json!({ "issues": ["pending-leave"] }))));
    }
}
