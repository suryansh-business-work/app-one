//! Attendance: a copy of HR's marks, and marking today yourself. A day HR marked stays as HR marked it.

use crate::rules::{self, Problems, REASON_MAX, text};
use crate::store::{self, Me, clash};
use portal_engine::calendar::parse_month;
use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::records::{Actor, RecordView, Records};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::HashMap;

const MODULE: &str = "attendance";
/// HR's marks; a mark made here comes back with them, so the copy finds it by person and day.
pub const EVENTS: [&str; 3] = [
    "hr.attendance.created",
    "hr.attendance.updated",
    "hr.attendance.deleted",
];
const COPIED: [&str; 6] = [
    "status",
    "firstIn",
    "lastOut",
    "hours",
    "markedFrom",
    "note",
];

async fn of_day(
    records: &Records,
    org: &str,
    email: &str,
    day: &str,
) -> ApiResult<Option<RecordView>> {
    let key = store::set([("day", json!(day))]);
    Ok(records
        .all(org, MODULE, &key)
        .await?
        .into_iter()
        .find(|r| text(&r.values, "employee").is_some_and(|e| rules::same_email(&e, email))))
}

/// Follows HR's mark of a day.
pub async fn on_event(records: &Records, ev: &Envelope, actor: &Actor) -> ApiResult<()> {
    let org = ev.org_id.as_str();
    let empty = Map::new();
    let v = ev.data["values"].as_object().unwrap_or(&empty);
    let (Some(email), Some(day)) = (text(v, "employee"), text(v, "day")) else {
        return Ok(());
    };
    let now = of_day(records, org, &email, &day).await?;
    if ev.kind == EVENTS[2] {
        if let Some(r) = now {
            records
                .set_deleted(org, MODULE, &r.id, true, None, actor)
                .await?;
        }
        return Ok(());
    }
    let mut set: Map<String, Value> = COPIED
        .iter()
        .map(|k| ((*k).to_owned(), v.get(*k).cloned().unwrap_or(Value::Null)))
        .collect();
    match now {
        Some(r) => {
            store::save(records, org, MODULE, &r, set, actor).await?;
        }
        None => {
            set.insert("employee".into(), json!(email));
            set.insert("day".into(), json!(day));
            records.create(org, MODULE, &set, None, actor).await?;
        }
    }
    Ok(())
}

#[derive(Debug, Default, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MarkInput {
    /// A value of the attendance-marks list.
    pub status: Option<String>,
    pub note: Option<String>,
}

/// Marks today for the signed-in person, or changes their mark of today.
pub async fn mark(me: &Me<'_>, input: &MarkInput) -> ApiResult<RecordView> {
    let profile = me
        .working("Your employment has ended, so you cannot mark a day")
        .await?;
    let mut p = Problems::default();
    let status = input.status.as_deref().unwrap_or_default().trim();
    let offered = me.records.choices(me.org, MODULE, "status");
    if !offered.iter().any(|(value, _)| value == status) {
        p.fail("status", "Choose a mark");
    }
    let note = p.longest("note", input.note.as_ref(), REASON_MAX);
    p.done()?;
    let today = store::today(me.records, me.org).await;
    let email = text(&profile.values, "email").unwrap_or_else(|| me.email.to_owned());
    let set = store::set([
        ("status", json!(status)),
        ("note", json!(note)),
        ("markedFrom", json!("employee")),
        ("markedAt", json!(rules::moment())),
    ]);
    me.alone("attendance", async {
        match of_day(me.records, me.org, &email, &today).await? {
            Some(r) if text(&r.values, "markedFrom").as_deref() == Some("hr") => {
                Err(clash("HR already marked today. Ask HR to change it"))
            }
            Some(r) => me.save(MODULE, &r, set).await,
            None => {
                let mut values = set;
                values.insert("employee".into(), json!(email));
                values.insert("day".into(), json!(today));
                let actor = me.actor();
                me.records
                    .create(me.org, MODULE, &values, None, &actor)
                    .await
            }
        }
    })
    .await
}

/// A month of the person's days: the marks, days on leave, holidays and days off.
pub async fn month(me: &Me<'_>, month: Option<String>) -> ApiResult<Value> {
    let today = store::today(me.records, me.org).await;
    let month = month.unwrap_or_else(|| today[..7].to_owned());
    let mut p = Problems::default();
    if parse_month(&month).is_none() {
        p.fail("month", "Use a YYYY-MM month");
    }
    p.done()?;
    let (from, to) = rules::month_range(&month).unwrap_or_default();
    let mine = me.mine(MODULE).await?;
    let inside = |r: &&RecordView| text(&r.values, "day").is_some_and(|d| d >= from && d <= to);
    let marks: Vec<RecordView> = mine.iter().filter(inside).cloned().collect();
    let now = mine
        .iter()
        .find(|r| text(&r.values, "day").as_deref() == Some(today.as_str()));
    let leave: Vec<Value> = me
        .mine("leave-requests")
        .await?
        .iter()
        .filter(|r| store::status_is(r, "approved"))
        .filter_map(|r| {
            let (start, end) = (text(&r.values, "startDate")?, text(&r.values, "endDate")?);
            (start <= to && end >= from).then(|| {
                json!({ "from": start, "to": end, "halfDay": text(&r.values, "halfDay"), "leaveType": text(&r.values, "leaveType") })
            })
        })
        .collect();
    let rules = store::work_rules(me.records, me.org).await?;
    let holidays = rules::holidays_between(
        &store::holiday_values(me.records, me.org).await?,
        &from,
        &to,
    );
    let days: Vec<Value> = holidays
        .iter()
        .map(|(date, name, optional)| json!({ "date": date, "name": name, "optional": optional }))
        .collect();
    let choices: Vec<Value> = me
        .records
        .choices(me.org, MODULE, "status")
        .iter()
        .map(|(value, label)| json!({ "value": value, "label": label }))
        .collect();
    Ok(json!({
        "month": month, "today": today, "marks": store::views(&marks), "now": now.map(store::view), "leave": leave,
        "holidays": days, "weeklyOffs": rules.weekly_offs, "choices": choices,
    }))
}

/// Everyone's mark of a day, by email in small letters.
pub async fn marks_of_day(me: &Me<'_>, day: &str) -> ApiResult<HashMap<String, String>> {
    let key = store::set([("day", json!(day))]);
    Ok(me
        .records
        .all(me.org, MODULE, &key)
        .await?
        .iter()
        .filter_map(|r| {
            let email = text(&r.values, "employee")?.to_lowercase();
            Some((email, text(&r.values, "status")?))
        })
        .collect())
}
