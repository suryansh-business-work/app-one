//! The org chart: what each team's seats cost, taking seats and whole teams away, and the checks every write of a
//! seat passes, whether it comes from a page, a tool or a workflow.

use super::desk_user;
use crate::rules::input::Check;
use crate::rules::org::{SEATS_MAX, branch, goes_round, kras, monthly_cost, pay_lines};
use crate::store::{self, conflict, n, opt, s};
use axum::Json;
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use portal_engine::error::ApiResult;
use portal_engine::extension::{Draft, WriteKind};
use portal_engine::http::AppState;
use portal_engine::records::{Actor, RecordView, Records};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashMap};

const SEATS: &str = "team-seats";
pub const TEAMS: &str = "team-structures";

pub async fn seats_in(records: &Records, org: &str, team: &str) -> ApiResult<Vec<RecordView>> {
    let mut of_team = Map::new();
    of_team.insert("structure".into(), json!(team));
    records.all(org, SEATS, &of_team).await
}

fn parents_of(seats: &[RecordView]) -> HashMap<String, String> {
    seats
        .iter()
        .filter_map(|r| Some((r.id.clone(), opt(&r.values, "parent")?.to_owned())))
        .collect()
}

/// The seats someone fills, with the team each belongs to.
pub async fn seats_of(records: &Records, org: &str, employee: &str) -> ApiResult<Vec<Value>> {
    let mut mine = Map::new();
    mine.insert("person".into(), json!(employee));
    let seats = records.all(org, SEATS, &mine).await?;
    if seats.is_empty() {
        return Ok(Vec::new());
    }
    let teams = records.all(org, TEAMS, &Map::new()).await?;
    Ok(seats
        .iter()
        .filter_map(|seat| {
            let team = teams
                .iter()
                .find(|t| t.id == s(&seat.values, "structure"))?;
            Some(json!({
                "id": seat.id, "title": s(&seat.values, "title"),
                "structure": { "id": team.id, "name": s(&team.values, "name") },
            }))
        })
        .collect())
}

pub async fn teams(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    desk_user(&st, &headers, &org).await?;
    list_teams(&st.records, &org).await.map(Json)
}

/// Every team with its seats counted and what they cost a month. Optional seats are counted, never budgeted.
pub async fn list_teams(records: &Records, org: &str) -> ApiResult<Value> {
    let none = Map::new();
    let mut teams = records.all(org, TEAMS, &none).await?;
    teams.sort_by_key(|t| s(&t.values, "name").to_lowercase());
    let seats = records.all(org, SEATS, &none).await?;
    let rows: Vec<Value> = teams
        .iter()
        .map(|team| {
            let mine: Vec<&Map<String, Value>> = seats
                .iter()
                .map(|r| &r.values)
                .filter(|v| s(v, "structure") == team.id)
                .collect();
            team_row(team, &mine)
        })
        .collect();
    Ok(json!({ "teams": rows }))
}

fn team_row(team: &RecordView, seats: &[&Map<String, Value>]) -> Value {
    let count = |status: &str| seats.iter().filter(|v| s(v, "status") == status).count();
    let cost = |status: &str| -> f64 {
        seats
            .iter()
            .filter(|v| s(v, "status") == status)
            .filter_map(|v| n(v, "monthlyCost"))
            .sum()
    };
    let mut types: BTreeMap<&str, (usize, f64)> = BTreeMap::new();
    for v in seats.iter().filter(|v| s(v, "status") != "optional") {
        let row = types.entry(s(v, "employmentType")).or_default();
        row.0 += 1;
        row.1 += n(v, "monthlyCost").unwrap_or(0.0);
    }
    let by_type: Vec<Value> = types
        .into_iter()
        .map(
            |(t, (seats, cost))| json!({ "employmentType": t, "seats": seats, "monthlyCost": cost }),
        )
        .collect();
    json!({
        "id": team.id, "name": s(&team.values, "name"), "description": opt(&team.values, "description"),
        "active": team.values.get("active").and_then(Value::as_bool).unwrap_or(true),
        "seats": seats.len(), "filled": count("filled"), "open": count("vacant"), "optional": count("optional"),
        "filledCost": cost("filled"), "openCost": cost("vacant"), "byEmployment": by_type,
    })
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct RemoveSeat {
    /// Take the seats under it away too; otherwise they move up to its parent.
    pub with_team: bool,
}

pub async fn remove_seat(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(body): Json<RemoveSeat>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    take_seat(&st.records, &org, &actor, &id, body.with_team)
        .await
        .map(Json)
}

/// Removes a seat. The seats under it move up to where it sat, or go with it. Answers the ids of both, so a page
/// can put everything back.
pub async fn take_seat(
    records: &Records,
    org: &str,
    actor: &Actor,
    id: &str,
    with_team: bool,
) -> ApiResult<Value> {
    let seat = store::live(records, org, SEATS, id, "No such seat.").await?;
    let seats = seats_in(records, org, s(&seat.values, "structure")).await?;
    let mut moved = Vec::new();
    let removed = if with_team {
        branch(&parents_of(&seats), id)
    } else {
        let parent = seat.values.get("parent").cloned().unwrap_or(Value::Null);
        for under in seats.iter().filter(|r| s(&r.values, "parent") == id) {
            let mut patch = Map::new();
            patch.insert("parent".into(), parent.clone());
            store::save(records, org, SEATS, under, patch, actor).await?;
            moved.push(under.id.clone());
        }
        vec![id.to_owned()]
    };
    // From the bottom up, so a stop half way leaves no seat without its parent.
    for gone in removed.iter().rev() {
        store::remove(records, org, SEATS, gone, actor).await?;
    }
    Ok(json!({ "removed": removed, "moved": moved }))
}

pub async fn remove_team(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    take_team(&st.records, &org, &actor, &id).await.map(Json)
}

/// Removes a team with every seat in it, and its public links.
pub async fn take_team(records: &Records, org: &str, actor: &Actor, id: &str) -> ApiResult<Value> {
    store::live(records, org, TEAMS, id, "No such team structure.").await?;
    let seats = seats_in(records, org, id).await?;
    for seat in &seats {
        store::remove(records, org, SEATS, &seat.id, actor).await?;
    }
    store::remove(records, org, TEAMS, id, actor).await?;
    super::shares::stop_all(records, org, id).await?;
    Ok(json!({ "seats": seats.len() }))
}

/// The seats and teams of the generic record API, MCP and workflows: a seat keeps to its team and never sits under
/// itself, its pay gives the monthly cost, its scorecard adds up, and nothing with seats under it disappears.
pub async fn before_write(records: &Records, draft: &mut Draft) -> ApiResult<()> {
    match (draft.module.as_str(), draft.kind) {
        (SEATS, WriteKind::Create | WriteKind::Update) => check_seat(records, draft).await,
        (SEATS, WriteKind::Delete) => {
            let id = draft.current.as_ref().map(|r| r.id.clone());
            let seats = seats_in(records, &draft.org, draft.was("structure")).await?;
            if seats
                .iter()
                .any(|r| opt(&r.values, "parent").is_some_and(|p| Some(p) == id.as_deref()))
            {
                return Err(conflict(
                    "Other seats report to this one. Remove it on the org chart, which says what happens to them.",
                ));
            }
            Ok(())
        }
        (TEAMS, WriteKind::Delete) => {
            let id = draft.current.as_ref().map_or("", |r| r.id.as_str());
            if seats_in(records, &draft.org, id).await?.is_empty() {
                return Ok(());
            }
            Err(conflict(
                "This team still has seats. Remove it on the org chart, with its seats.",
            ))
        }
        _ => Ok(()),
    }
}

async fn check_seat(records: &Records, draft: &mut Draft) -> ApiResult<()> {
    let mut c = Check::default();
    let seats = seats_in(records, &draft.org, draft.text("structure")).await?;
    let id = draft.current.as_ref().map(|r| r.id.clone());
    let new_here = id
        .as_ref()
        .is_none_or(|id| !seats.iter().any(|r| r.id == *id));
    if new_here && seats.len() >= SEATS_MAX {
        c.fail("structure", format!("A team has at most {SEATS_MAX} seats"));
    }
    if let Some(id) = id.as_deref().filter(|_| new_here) {
        let old = seats_in(records, &draft.org, draft.was("structure")).await?;
        if old.iter().any(|r| s(&r.values, "parent") == id) {
            c.fail(
                "structure",
                "Move or remove the seats under this one before it changes teams",
            );
        }
    }
    let parent = draft.text("parent").to_owned();
    if !parent.is_empty() {
        if !seats.iter().any(|r| r.id == parent) {
            c.fail("parent", "Choose a seat of the same team");
        } else if id
            .as_deref()
            .is_some_and(|id| goes_round(&parents_of(&seats), id, &parent))
        {
            c.fail("parent", "A seat cannot sit under itself or its own team");
        }
    }
    // An AI agent fills its seat without a person; a seat from before this rule may stay as it is.
    let unnamed = draft.text("status") == "filled"
        && draft.text("person").is_empty()
        && draft.text("kind") != "ai-agent";
    if unnamed && !(draft.was("status") == "filled" && draft.was("person").is_empty()) {
        c.fail("person", "Choose who fills this seat");
    }
    let given = |text: &str| Some(text.to_owned()).filter(|t| !t.trim().is_empty());
    if let Some(text) = given(draft.text("payLines")) {
        match pay_lines(&text) {
            Err(problem) => c.fail("payLines", problem),
            Ok(lines) if lines.is_empty() => {
                draft.values.insert("payLines".into(), Value::Null);
            }
            Ok(lines) => {
                let cost = monthly_cost(&lines);
                draft.values.insert("monthlyCost".into(), json!(cost));
            }
        }
    }
    if let Some(text) = given(draft.text("kras")) {
        match kras(&text) {
            Err(problem) => c.fail("kras", problem),
            Ok(all) if all.is_empty() => {
                draft.values.insert("kras".into(), Value::Null);
            }
            Ok(_) => {}
        }
    }
    c.done()
}
