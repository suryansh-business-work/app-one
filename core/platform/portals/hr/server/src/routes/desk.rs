//! The HR desk's overview and the HR settings.

use super::desk_user;
use crate::rules::employee::{TemplateLine, template_problem};
use crate::rules::payroll::{BLOCKING, months_due_for_draft};
use crate::store::{self, Settings, b, n, opt, s, save, sweep_exits};
use axum::Json;
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use portal_engine::calendar::add_days;
use portal_engine::error::ApiResult;
use portal_engine::http::AppState;
use portal_engine::records::{Actor, RecordView};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashSet};

/// People with a date (joining, last day, probation end) in the next 30 days, soonest first.
fn upcoming(
    people: &[RecordView],
    field: &str,
    today: &str,
    keep: impl Fn(&RecordView) -> bool,
) -> Vec<Value> {
    let until = add_days(today, 30);
    let mut out: Vec<(&str, Value)> = people
        .iter()
        .filter(|p| keep(p))
        .filter_map(|p| {
            let d = opt(&p.values, field)?;
            (d >= today && d <= until.as_str()).then(|| {
                (d, json!({ "id": p.id, "name": s(&p.values, "name"), "jobTitle": opt(&p.values, "jobTitle"), "date": d }))
            })
        })
        .collect();
    out.sort_by(|a, b| a.0.cmp(b.0));
    out.into_iter().map(|(_, v)| v).collect()
}

/// Head count by department, largest first; people without one come under an empty name.
fn departments(people: &[RecordView]) -> Vec<Value> {
    let mut sizes: BTreeMap<&str, usize> = BTreeMap::new();
    for p in people {
        if s(&p.values, "status") != "exited" {
            *sizes.entry(s(&p.values, "department").trim()).or_default() += 1;
        }
    }
    let mut rows: Vec<(&str, usize)> = sizes.into_iter().collect();
    // Stable: departments of one size stay in name order.
    rows.sort_by_key(|row| std::cmp::Reverse(row.1));
    rows.into_iter()
        .map(|(name, count)| json!({ "name": name, "count": count }))
        .collect()
}

/// Members who were given the Employee portal but have no employee record, so it has nothing to show them.
async fn unrecorded(st: &AppState, org: &str, people: &[RecordView]) -> ApiResult<Vec<String>> {
    let known: HashSet<String> = people
        .iter()
        .map(|p| s(&p.values, "email").to_lowercase())
        .collect();
    let mut missing: Vec<String> = portal_engine::tenancy::members(&st.records.db, org)
        .await?
        .into_iter()
        .filter(|m| m.portals.iter().any(|p| p == "employee"))
        .map(|m| m.email.to_lowercase())
        .filter(|email| !known.contains(email))
        .collect();
    missing.sort();
    Ok(missing)
}

pub async fn overview(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    desk_overview(&st, &org, &actor).await.map(Json)
}

pub async fn desk_overview(st: &AppState, org: &str, actor: &Actor) -> ApiResult<Value> {
    let records = &st.records;
    sweep_exits(records, org, actor).await?;
    let day = store::today(records, org).await;
    let none = Map::new();
    let people = records.all(org, "employees", &none).await?;
    let count = |status: &str| {
        people
            .iter()
            .filter(|p| s(&p.values, "status") == status)
            .count()
    };
    let mut waiting = Map::new();
    waiting.insert("status".into(), json!("pending"));
    let pending_leave = records.all(org, "leave", &waiting).await?.len();
    let pending_bank = records.all(org, "bank-requests", &waiting).await?.len();
    let mut runs = records.all(org, "payroll-runs", &none).await?;
    runs.sort_by(|a, b| s(&b.values, "month").cmp(s(&a.values, "month")));
    let draft_runs = runs
        .iter()
        .filter(|r| s(&r.values, "status") == "draft")
        .count();
    let payroll = runs.first().map(|r| {
        json!({
            "id": r.id, "month": s(&r.values, "month"), "status": s(&r.values, "status"), "payOn": opt(&r.values, "payOn"),
            "net": n(&r.values, "net").unwrap_or(0.0), "blocking": n(&r.values, "blocking").unwrap_or(0.0),
        })
    });
    let settings = Settings::from(&store::settings(records, org, actor).await?);
    let due: Vec<String> = months_due_for_draft(&day, &settings.schedule)
        .into_iter()
        .filter(|m| !runs.iter().any(|r| s(&r.values, "month") == m))
        .collect();
    let mut holidays: Vec<Value> = records
        .all(org, "holidays", &none)
        .await?
        .iter()
        .filter(|h| s(&h.values, "date") >= day.as_str())
        .map(|h| json!({ "id": h.id, "name": s(&h.values, "name"), "date": s(&h.values, "date"), "optional": b(&h.values, "optional") }))
        .collect();
    holidays.sort_by(|a, b| a["date"].as_str().cmp(&b["date"].as_str()));
    holidays.truncate(5);
    let working = |p: &RecordView| s(&p.values, "status") != "exited";
    let month = &day[..7];
    let joined = people
        .iter()
        .filter(|p| {
            opt(&p.values, "joinDate").is_some_and(|d| d.starts_with(month) && d <= day.as_str())
        })
        .count();
    let left = people
        .iter()
        .filter(|p| !working(p) && s(&p.values, "exitDate").starts_with(month))
        .count();
    Ok(json!({
        "counts": {
            "headcount": count("onboarding") + count("active") + count("on-notice"),
            "onboarding": count("onboarding"), "active": count("active"), "onNotice": count("on-notice"), "exited": count("exited"),
            "pendingLeave": pending_leave, "pendingBank": pending_bank, "draftRuns": draft_runs,
            "joinedThisMonth": joined, "exitedThisMonth": left,
        },
        "departments": departments(&people),
        "unrecorded": unrecorded(st, org, &people).await?,
        "upcomingExits": upcoming(&people, "exitDate", &day, |p| s(&p.values, "status") == "on-notice"),
        "upcomingJoiners": upcoming(&people, "joinDate", &day, working),
        "probationEnding": upcoming(&people, "probationEndDate", &day, working),
        "holidays": holidays,
        "payroll": payroll,
        "dueMonths": due,
        "blockingIssues": BLOCKING,
    }))
}

pub async fn get_settings(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    let records = &st.records;
    let settings = store::settings(records, &org, &actor).await?;
    let (next, _) = super::people::next_code(records, &org, &Settings::from(&settings)).await?;
    Ok(Json(json!({ "settings": settings, "nextCode": next })))
}

#[derive(Deserialize)]
pub struct SettingsBody {
    values: Map<String, Value>,
}

/// The settings a save may change.
const KEYS: [&str; 22] = [
    "codePrefix",
    "codeDigits",
    "nextCode",
    "defaultNoticeDays",
    "probationMonths",
    "departments",
    "locations",
    "weeklyOffDays",
    "leaveYearStartMonth",
    "backdateDays",
    "trackingStartYear",
    "payTiming",
    "payDay",
    "draftLeadDays",
    "autoDraft",
    "managerDecides",
    "salaryTemplate",
    "timeZone",
    "targetReminders",
    "targetRemindBefore",
    "targetRemindAfter",
    "name",
];

/// A list trimmed, without blanks or repeats (ignoring case), in the order given.
pub fn clean_list(list: &[Value]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for item in list
        .iter()
        .filter_map(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if !out.iter().any(|o| o.eq_ignore_ascii_case(item)) {
            out.push(item.to_owned());
        }
    }
    out
}

fn whole_in(
    c: &mut crate::rules::input::Check,
    v: &Map<String, Value>,
    key: &str,
    min: f64,
    max: f64,
    message: &str,
) {
    if let Some(x) = v.get(key).filter(|x| !x.is_null()) {
        match x.as_f64() {
            Some(x) if x.fract() == 0.0 && (min..=max).contains(&x) => {}
            _ => c.fail(key, message),
        }
    }
}

pub async fn put_settings(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(body): Json<SettingsBody>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    let records = &st.records;
    let current = store::settings(records, &org, &actor).await?;
    let mut patch: Map<String, Value> = body
        .values
        .into_iter()
        .filter(|(k, _)| KEYS.contains(&k.as_str()))
        .collect();
    patch.remove("name");
    let mut c = crate::rules::input::Check::default();
    whole_in(&mut c, &patch, "codeDigits", 2.0, 8.0, "Use 2 to 8 digits");
    whole_in(&mut c, &patch, "nextCode", 1.0, 1e9, "Start from 1 or more");
    whole_in(
        &mut c,
        &patch,
        "defaultNoticeDays",
        0.0,
        365.0,
        "Notice period is 0 to 365 days",
    );
    whole_in(
        &mut c,
        &patch,
        "probationMonths",
        0.0,
        24.0,
        "Probation is 0 to 24 months",
    );
    whole_in(
        &mut c,
        &patch,
        "backdateDays",
        0.0,
        90.0,
        "At most 90 days back",
    );
    whole_in(
        &mut c,
        &patch,
        "trackingStartYear",
        2000.0,
        2100.0,
        "Choose a year",
    );
    whole_in(
        &mut c,
        &patch,
        "payDay",
        1.0,
        31.0,
        "Choose a day from 1 to 31",
    );
    whole_in(
        &mut c,
        &patch,
        "draftLeadDays",
        0.0,
        28.0,
        "Draft 0 to 28 days ahead",
    );
    for key in ["targetRemindBefore", "targetRemindAfter"] {
        whole_in(&mut c, &patch, key, 0.0, 28.0, "Choose 0 to 28 days");
    }
    if let Some(zone) = patch.get("timeZone").and_then(Value::as_str) {
        let zone = zone.trim().to_owned();
        if !zone.is_empty() && !store::is_zone(records, &org, &zone).await {
            c.fail("timeZone", "Use a time zone such as Asia/Kolkata");
        }
        patch.insert("timeZone".into(), json!(zone));
    }
    if patch
        .get("weeklyOffDays")
        .and_then(Value::as_array)
        .is_some_and(|a| a.len() > 6)
    {
        c.fail(
            "weeklyOffDays",
            "At least one day of the week must be a working day",
        );
    }
    for key in ["departments", "locations"] {
        if let Some(list) = patch.get(key).and_then(Value::as_array) {
            let cleaned = clean_list(list);
            if cleaned.len() > 100 {
                c.fail(key, "At most 100 entries");
            }
            patch.insert(key.into(), json!(cleaned));
        }
    }
    if let Some(t) = patch
        .get("salaryTemplate")
        .and_then(Value::as_str)
        .filter(|t| !t.trim().is_empty())
    {
        match serde_json::from_str::<Vec<TemplateLine>>(t) {
            Ok(lines) => {
                if let Some(problem) = template_problem(&lines) {
                    c.fail("salaryTemplate", problem);
                }
            }
            Err(_) => c.fail("salaryTemplate", "The salary template could not be read"),
        }
    }
    if let Some(p) = patch.get("codePrefix").and_then(Value::as_str) {
        patch.insert("codePrefix".into(), json!(p.trim().to_uppercase()));
    }
    c.done()?;
    let saved = save(records, &org, "settings", &current, patch, &actor).await?;
    Ok(Json(json!({ "settings": saved })))
}

#[cfg(test)]
mod tests {
    use super::clean_list;
    use serde_json::json;

    #[test]
    fn cleans_lists_trimmed_without_blanks_or_case_insensitive_repeats_in_order() {
        let list = json!([" Ops", "growth", "OPS", "", "Growth ", "Sales"]);
        assert_eq!(
            clean_list(list.as_array().unwrap()),
            ["Ops", "growth", "Sales"]
        );
    }
}
