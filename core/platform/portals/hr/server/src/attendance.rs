//! Attendance: one mark per person and day, from HR, the employee (Employee portal) or a time tracker. HR's mark is
//! never changed by the other two; the tracker only adds times to a mark somebody made.

use crate::routes::desk_user;
use crate::rules::input::Check;
use crate::store::{self, Settings, employee_by_email, leave_data, n, opt, s, save};
use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use portal_engine::calendar::{each_day, first_day_of, is_working_day, last_day_of, parse_month};
use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::http::AppState;
use portal_engine::records::{Actor, RecordView, Records};
use portal_engine::values::is_date;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashMap};

const MODULE: &str = "attendance";
/// Someone marked a day on the Employee portal, or the time tracker saw them work.
pub const EVENTS: [&str; 4] = [
    "employee.attendance.created",
    "employee.attendance.updated",
    "tracker.attendance.created",
    "tracker.attendance.updated",
];
/// The most people one request marks.
const PEOPLE_MAX: usize = 500;

/// One mark to make or to add to.
#[derive(Debug, Default)]
pub struct Mark {
    pub email: String,
    pub day: String,
    /// The mark itself; None: only times are known.
    pub status: Option<String>,
    pub first_in: Option<String>,
    pub last_out: Option<String>,
    pub hours: Option<f64>,
    pub note: Option<String>,
    /// hr, employee or tracker.
    pub from: &'static str,
}

/// What a mark changes on the record that is there (None: no record yet).
fn patch_of(m: &Mark, now: Option<&Map<String, Value>>) -> Map<String, Value> {
    let mut p = Map::new();
    let was = now.map_or("", |v| s(v, "markedFrom"));
    let decides = match m.from {
        "hr" => true,
        "employee" => was != "hr",
        _ => now.is_none(),
    };
    if decides {
        let status = m.status.as_deref().unwrap_or("present");
        p.insert("status".into(), json!(status));
        p.insert("markedFrom".into(), json!(m.from));
        p.insert("note".into(), json!(m.note));
    }
    let time = |key: &str| now.and_then(|v| opt(v, key)).map(str::to_owned);
    if let Some(at) = &m.first_in {
        let first = time("firstIn").map_or(at.clone(), |old| old.min(at.clone()));
        p.insert("firstIn".into(), json!(first));
    }
    if let Some(at) = &m.last_out {
        let last = time("lastOut").map_or(at.clone(), |old| old.max(at.clone()));
        p.insert("lastOut".into(), json!(last));
    }
    if let Some(h) = m.hours {
        p.insert("hours".into(), json!(h));
    }
    p
}

async fn marked(
    records: &Records,
    org: &str,
    email: &str,
    day: &str,
) -> ApiResult<Option<RecordView>> {
    let mut key = Map::new();
    key.insert("employee".into(), json!(email));
    key.insert("day".into(), json!(day));
    Ok(records.all(org, MODULE, &key).await?.into_iter().next())
}

/// Makes the mark or adds to the one that is there. None when nobody on record has that email.
pub async fn mark(
    records: &Records,
    org: &str,
    m: &Mark,
    actor: &Actor,
) -> ApiResult<Option<RecordView>> {
    let Some(person) = employee_by_email(records, org, &m.email).await? else {
        return Ok(None);
    };
    let email = s(&person.values, "email");
    // A second try for a mark that someone else makes at the same moment.
    for again in [true, false] {
        if let Some(rec) = marked(records, org, email, &m.day).await? {
            let mut patch = patch_of(m, Some(&rec.values));
            patch.retain(|k, v| rec.values.get(k).unwrap_or(&Value::Null) != v);
            if patch.is_empty() {
                return Ok(Some(rec));
            }
            match save(records, org, MODULE, &rec, patch, actor).await {
                Err(e) if again && e.status == StatusCode::CONFLICT => continue,
                done => return done.map(Some),
            }
        }
        let mut v = patch_of(m, None);
        v.insert("employee".into(), json!(email));
        v.insert("employeeName".into(), json!(s(&person.values, "name")));
        v.insert("day".into(), json!(m.day));
        match records.create(org, MODULE, &v, None, actor).await {
            Err(e) if again && e.status == StatusCode::UNPROCESSABLE_ENTITY => {}
            done => return done.map(Some),
        }
    }
    Ok(None)
}

/// The first of `keys` with a text.
fn first<'a>(v: &'a Map<String, Value>, keys: &[&str]) -> Option<&'a str> {
    keys.iter().find_map(|k| opt(v, k)).map(str::trim)
}

/// The mark an event tells about; None when it has no person or day.
fn from_event(ev: &Envelope, offered: &[(String, String)]) -> Option<Mark> {
    let v = ev.data.get("values")?.as_object()?;
    let tracker = ev.source == "tracker";
    let at = first(v, &["at", "firstIn"]);
    let day = first(v, &["day", "date"]).or_else(|| at.and_then(|a| a.get(..10)))?;
    let known = |x: &&str| offered.iter().any(|(o, _)| o == x);
    Some(Mark {
        email: first(v, &["employee", "employeeEmail", "email"])?.to_owned(),
        day: Some(day).filter(|d| is_date(d))?.to_owned(),
        status: opt(v, "status").filter(known).map(str::to_owned),
        first_in: at.filter(|_| tracker).map(str::to_owned),
        last_out: opt(v, "lastOut").filter(|_| tracker).map(str::to_owned),
        hours: n(v, "hours").filter(|h| tracker && (0.0..=24.0).contains(h)),
        note: opt(v, "note").filter(|_| !tracker).map(str::to_owned),
        from: if tracker { "tracker" } else { "employee" },
    })
}

/// Takes a mark from the Employee portal or a time tracker. The same event twice changes nothing the second time.
pub async fn on_event(records: &Records, ev: &Envelope, actor: &Actor) -> ApiResult<()> {
    let changed = ev.data.get("changed").and_then(Value::as_array);
    let own = changed.is_some_and(|c| c.iter().any(|k| k == "markedAt"));
    // The Employee portal's copy of our own mark says nothing new.
    if ev.source == "employee" && !own {
        return Ok(());
    }
    let offered = records.choices(&ev.org_id, MODULE, "status");
    let Some(m) = from_event(ev, &offered) else {
        return Ok(());
    };
    if let Err(e) = mark(records, &ev.org_id, &m, actor).await {
        tracing::warn!(org = ev.org_id, day = m.day, why = %e.message, "attendance not marked");
    }
    Ok(())
}

#[derive(Deserialize)]
pub struct MonthQuery {
    pub month: Option<String>,
}

pub async fn month(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<MonthQuery>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    read_month(&st.records, &org, &actor, q.month)
        .await
        .map(Json)
}

/// A month: every person employed in it with their marks and approved leave by day.
pub async fn read_month(
    records: &Records,
    org: &str,
    actor: &Actor,
    month: Option<String>,
) -> ApiResult<Value> {
    let today = store::today(records, org).await;
    let month = month.unwrap_or_else(|| today[..7].to_owned());
    if parse_month(&month).is_none() {
        let mut c = Check::default();
        c.fail("month", "Use a YYYY-MM month");
        c.done()?;
    }
    let (from, to) = (first_day_of(&month), last_day_of(&month));
    let none = Map::new();
    let settings = Settings::from(&store::settings(records, org, actor).await?);
    let data = leave_data(records, org).await?;
    let mut marks: HashMap<String, BTreeMap<String, Value>> = HashMap::new();
    for m in records.all(org, MODULE, &none).await? {
        let day = s(&m.values, "day");
        if day >= from.as_str() && day <= to.as_str() {
            marks
                .entry(s(&m.values, "employee").to_lowercase())
                .or_default()
                .insert(
                    day.to_owned(),
                    json!({ "id": m.id, "status": s(&m.values, "status"), "hours": n(&m.values, "hours"), "from": s(&m.values, "markedFrom") }),
                );
        }
    }
    let mut away: HashMap<String, Vec<String>> = HashMap::new();
    for l in data
        .leave
        .iter()
        .filter(|l| s(&l.values, "status") == "approved")
    {
        let days = data.days_of(l, &settings).into_iter().map(|(day, _)| day);
        away.entry(s(&l.values, "employee").to_lowercase())
            .or_default()
            .extend(days.filter(|d| *d >= from && *d <= to));
    }
    let employed = |v: &Map<String, Value>| {
        opt(v, "joinDate").is_none_or(|d| d <= to.as_str())
            && opt(v, "exitDate").is_none_or(|d| d >= from.as_str())
    };
    let mut people = records.all(org, "employees", &none).await?;
    people.retain(|p| employed(&p.values));
    people.sort_by_key(|p| s(&p.values, "name").to_lowercase());
    let days = each_day(&from, &to);
    let rows: Vec<Value> = people
        .iter()
        .map(|p| {
            let email = s(&p.values, "email").to_lowercase();
            let (offs, holidays) = data.days_off(&email, &settings);
            let off: Vec<&String> = days
                .iter()
                .filter(|d| !is_working_day(d, &offs, &holidays))
                .collect();
            json!({
                "id": p.id, "name": s(&p.values, "name"), "email": email, "department": opt(&p.values, "department"),
                "joinDate": opt(&p.values, "joinDate"), "exitDate": opt(&p.values, "exitDate"),
                "marks": marks.remove(&email).unwrap_or_default(),
                "leave": away.remove(&email).unwrap_or_default(), "off": off,
            })
        })
        .collect();
    let holidays: Vec<&String> = data
        .holidays
        .iter()
        .map(|h| &h.date)
        .filter(|h| **h >= from && **h <= to)
        .collect();
    Ok(json!({
        "month": month, "from": from, "to": to, "today": today, "weeklyOffs": settings.weekly_offs, "holidays": holidays,
        "rows": rows,
    }))
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
pub struct MarkBody {
    pub employees: Vec<String>,
    pub day: String,
    pub status: String,
    pub note: Option<String>,
}

pub async fn mark_people(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(body): Json<MarkBody>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    mark_day(&st.records, &org, &actor, &body).await.map(Json)
}

/// HR marks one day for some people (their work emails).
pub async fn mark_day(
    records: &Records,
    org: &str,
    actor: &Actor,
    body: &MarkBody,
) -> ApiResult<Value> {
    let mut c = Check::default();
    let day = body.day.trim();
    c.date("day", day, "The day");
    if c.ok("day") && day > store::today(records, org).await.as_str() {
        c.fail("day", "A day to come cannot be marked yet");
    }
    let offered = records.choices(org, MODULE, "status");
    c.choice("status", &body.status, &offered, "Choose a mark");
    c.opt_max("note", body.note.as_ref(), 500);
    if body.employees.is_empty() {
        c.fail("employees", "Choose at least one person");
    } else if body.employees.len() > PEOPLE_MAX {
        c.fail(
            "employees",
            format!("Mark at most {PEOPLE_MAX} people at once"),
        );
    }
    c.done()?;
    let mut unknown = Vec::new();
    let mut saved = 0;
    for email in &body.employees {
        let m = Mark {
            email: email.clone(),
            day: day.to_owned(),
            status: Some(body.status.clone()),
            note: body.note.clone().filter(|t| !t.trim().is_empty()),
            from: "hr",
            ..Mark::default()
        };
        match mark(records, org, &m, actor).await? {
            Some(_) => saved += 1,
            None => unknown.push(email),
        }
    }
    Ok(json!({ "marked": saved, "unknown": unknown }))
}

/// How many people each mark has today, for the desk.
pub async fn today_counts(
    records: &Records,
    org: &str,
    today: &str,
) -> ApiResult<BTreeMap<String, usize>> {
    let mut day = Map::new();
    day.insert("day".into(), json!(today));
    let mut counts = BTreeMap::new();
    for m in records.all(org, MODULE, &day).await? {
        *counts.entry(s(&m.values, "status").to_owned()).or_default() += 1;
    }
    Ok(counts)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mark_from(from: &'static str) -> Mark {
        Mark {
            status: Some("remote".into()),
            first_in: Some("2026-01-05T04:00:00Z".into()),
            last_out: Some("2026-01-05T10:00:00Z".into()),
            hours: Some(6.0),
            from,
            ..Mark::default()
        }
    }

    #[test]
    fn hr_outranks_the_employee_and_the_tracker_only_adds_times() {
        let hr = json!({ "status": "absent", "markedFrom": "hr", "firstIn": "2026-01-05T05:00:00Z", "lastOut": "2026-01-05T12:00:00Z" });
        let hr = hr.as_object();
        assert!(!patch_of(&mark_from("employee"), hr).contains_key("status"));
        let tracker = patch_of(&mark_from("tracker"), hr);
        assert!(!tracker.contains_key("status"));
        assert_eq!(tracker["firstIn"], "2026-01-05T04:00:00Z");
        assert_eq!(tracker["lastOut"], "2026-01-05T12:00:00Z");
        assert_eq!(patch_of(&mark_from("hr"), hr)["status"], "remote");
        assert_eq!(
            patch_of(&mark_from("tracker"), None)["markedFrom"],
            "tracker"
        );
        let bare = Mark {
            from: "tracker",
            ..Mark::default()
        };
        assert_eq!(patch_of(&bare, None)["status"], "present");
    }
}
