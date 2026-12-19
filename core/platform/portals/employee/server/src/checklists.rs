//! Onboarding and exit checklists: a copy of HR's (`hr.checklists.*`). The employee ticks their own steps here and
//! the manager theirs; HR hears it (`tick` and `tickedAt`) and answers with the checklist as it stands.

use crate::rules::{self, Problems, REASON_MAX, text};
use crate::store::{self, Me, clash, status_is};
use crate::team;
use portal_engine::calendar::calendar_days;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::events::Envelope;
use portal_engine::records::{Actor, RecordView, Records};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

const MODULE: &str = "checklists";
pub const EVENTS: [&str; 3] = [
    "hr.checklists.created",
    "hr.checklists.updated",
    "hr.checklists.deleted",
];
const COPIED: [&str; 7] = [
    "title",
    "purpose",
    "employee",
    "employeeName",
    "baseDate",
    "status",
    "items",
];

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Step {
    pub key: String,
    pub label: String,
    /// hr, it, manager or employee.
    pub owner: String,
    pub due: String,
    pub done: bool,
    pub by: Option<String>,
    pub at: Option<String>,
    pub note: Option<String>,
}

pub fn steps_of(r: &RecordView) -> Vec<Step> {
    text(&r.values, "items")
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

/// Follows HR's checklist: one copy for each, found by where it came from.
pub async fn on_event(records: &Records, ev: &Envelope, actor: &Actor) -> ApiResult<()> {
    let org = ev.org_id.as_str();
    let source = format!(
        "hr.checklists:{}",
        ev.data["id"].as_str().unwrap_or_default()
    );
    let now = records.find_by_source(org, MODULE, &source).await?;
    let empty = Map::new();
    let v = ev.data["values"].as_object().unwrap_or(&empty);
    let mut set: Map<String, Value> = COPIED
        .iter()
        .filter_map(|k| Some(((*k).to_owned(), v.get(*k)?.clone())))
        .collect();
    set.insert("removed".into(), json!(ev.kind == EVENTS[2]));
    match now {
        Some(r) => {
            store::save(records, org, MODULE, &r, set, actor).await?;
        }
        None if ev.kind != EVENTS[2] => {
            records
                .create(org, MODULE, &set, Some(source), actor)
                .await?;
        }
        None => {}
    }
    Ok(())
}

/// Equipment the person has not given back.
async fn held(me: &Me<'_>) -> ApiResult<Vec<String>> {
    Ok(me
        .mine("documents")
        .await?
        .iter()
        .filter(|d| text(&d.values, "area").as_deref() == Some("equipment"))
        .filter(|d| text(&d.values, "returnedOn").is_none())
        .filter_map(|d| text(&d.values, "title"))
        .collect())
}

fn view(r: &RecordView, today: &str) -> Value {
    let steps = steps_of(r);
    let late = |s: &&Step| !s.done && s.due.as_str() < today;
    json!({
        "id": r.id, "title": text(&r.values, "title"), "purpose": text(&r.values, "purpose"),
        "employeeName": text(&r.values, "employeeName"), "baseDate": text(&r.values, "baseDate"),
        "status": text(&r.values, "status"),
        "done": steps.iter().filter(|s| s.done).count(), "total": steps.len(), "late": steps.iter().filter(late).count(),
        "steps": steps,
    })
}

/// The person's checklists, the steps they owe as a manager, and where they stand when they are leaving.
pub async fn page(me: &Me<'_>) -> ApiResult<Value> {
    let today = store::today(me.records, me.org).await;
    let profile = me.profile().await?;
    let last_day = profile.and_then(|p| text(&p.values, "exitDate"));
    let left = last_day
        .as_ref()
        .map(|d| calendar_days(&today, d).saturating_sub(1).max(0));
    let mine = me.mine(MODULE).await?;
    let people = team::emails(&team::answers_for(me).await?);
    Ok(json!({
        "today": today,
        "items": mine.iter().map(|r| view(r, &today)).collect::<Vec<_>>(),
        "team": manager_steps(me, &people).await?,
        "leaving": last_day.map(|d| json!({ "lastDay": d, "daysLeft": left })),
        "held": held(me).await?,
        "exit": crate::people::exit_of(me).await?,
    }))
}

/// Open steps that the manager of `people` does.
pub async fn manager_steps(me: &Me<'_>, people: &[String]) -> ApiResult<Vec<Value>> {
    let today = store::today(me.records, me.org).await;
    let mut out: Vec<Value> = Vec::new();
    for r in team::about(me, MODULE, people).await? {
        let open = steps_of(&r)
            .into_iter()
            .filter(|s| s.owner == "manager" && !s.done);
        out.extend(open.map(|s| {
            json!({
                "checklist": r.id, "title": text(&r.values, "title"), "employeeName": text(&r.values, "employeeName"),
                "key": s.key, "label": s.label, "due": s.due, "late": s.due < today,
            })
        }));
    }
    out.sort_by(|a, b| a["due"].as_str().cmp(&b["due"].as_str()));
    Ok(out)
}

#[derive(Debug, Default, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TickInput {
    pub done: bool,
    pub note: Option<String>,
}

/// Ticks a step: the person's own, or the manager's on the checklist of someone they answer for.
pub async fn tick(me: &Me<'_>, id: &str, key: &str, input: &TickInput) -> ApiResult<RecordView> {
    let missing = || ApiError::not_found("No such step.");
    let (r, owner) = match me.own_record(MODULE, id, "No such checklist.").await {
        Ok(r) => (r, "employee"),
        Err(gone) => {
            let people = team::emails(&team::answers_for(me).await?);
            let all = team::about(me, MODULE, &people).await?;
            let r = all.into_iter().find(|r| r.id == id).ok_or(gone)?;
            (r, "manager")
        }
    };
    let mut p = Problems::default();
    let note = p.longest("note", input.note.as_ref(), REASON_MAX);
    p.done()?;
    let mut steps = steps_of(&r);
    let step = steps
        .iter_mut()
        .find(|s| s.key == key && s.owner == owner)
        .ok_or_else(missing)?;
    if step.done == input.done {
        return Ok(r);
    }
    step.done = input.done;
    step.by = input.done.then(|| me.email.to_owned());
    step.at = input.done.then(rules::moment);
    step.note = note.clone().filter(|_| input.done);
    let finished = steps.iter().all(|s| s.done);
    if finished && owner == "employee" && text(&r.values, "purpose").as_deref() == Some("leaving") {
        let has = held(me).await?;
        if !has.is_empty() {
            return Err(clash(format!(
                "HR still has to take back: {}",
                has.join(", ")
            )));
        }
    }
    let said = json!({ "key": key, "done": input.done, "note": note });
    let set = store::set([
        (
            "items",
            json!(serde_json::to_string(&steps).unwrap_or_default()),
        ),
        ("status", json!(if finished { "done" } else { "open" })),
        ("tick", json!(said.to_string())),
        ("tickedAt", json!(rules::moment())),
    ]);
    me.save(MODULE, &r, set).await
}

/// Own open steps of the person, with their checklist.
pub async fn own_steps(me: &Me<'_>) -> ApiResult<Vec<(RecordView, Step)>> {
    let mut out = Vec::new();
    for r in me.mine(MODULE).await? {
        if status_is(&r, "done") {
            continue;
        }
        for s in steps_of(&r) {
            if s.owner == "employee" && !s.done {
                out.push((r.clone(), s));
            }
        }
    }
    Ok(out)
}
