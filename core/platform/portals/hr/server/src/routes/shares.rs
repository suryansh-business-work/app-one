//! Public links to a team of the org chart (`/s/<token>`): who sits where, without sign-in. Pay and scorecards are
//! only on it when the link says so; notes, contact details and record ids of people never are.

use super::desk_user;
use super::org::{TEAMS, seats_in};
use crate::rules::input::Check;
use crate::store::{self, n, opt, s};
use axum::Json;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use futures::TryStreamExt;
use mongodb::bson::{Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::links::{LINKS, NewLink, PageCtx, PublicLink, PublicPage};
use portal_engine::records::{Actor, Records};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::collections::HashMap;
use std::time::Duration;

/// The kind of page, and of the links that open it.
const KIND: &str = "org-chart";
const DAY: Duration = Duration::from_secs(24 * 3600);
const ACTIVE_MAX: usize = 20;

/// What a link shows; kept with it.
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct ShareInput {
    /// Who the link is for.
    pub label: String,
    /// Shows what each seat pays and costs.
    pub pay: bool,
    /// Shows each seat's key results and their measures.
    pub scorecard: bool,
    /// Days until it stops working (1 to 365); without it the link works until it is revoked.
    pub expires_in_days: Option<u64>,
}

/// A link as the desk lists it: the address is only in the answer that made it.
fn view(link: &PublicLink, what: &ShareInput) -> Value {
    json!({
        "id": link.id, "label": what.label, "pay": what.pay, "scorecard": what.scorecard, "status": link.status,
        "url": link.url, "createdBy": link.created_by, "createdAt": link.created_at, "expiresAt": link.expires_at,
    })
}

pub async fn make(
    records: &Records,
    org: &str,
    actor: &Actor,
    team: &str,
    input: &ShareInput,
) -> ApiResult<Value> {
    store::live(records, org, TEAMS, team, "No such team structure.").await?;
    let what = ShareInput {
        label: input.label.trim().to_owned(),
        ..input.clone()
    };
    let mut c = Check::default();
    if what.label.chars().count() > 80 {
        c.fail("label", "At most 80 characters");
    }
    if what
        .expires_in_days
        .is_some_and(|d| !(1..=365).contains(&d))
    {
        c.fail("expiresInDays", "Choose 1 to 365 days");
    }
    c.done()?;
    let links = records.links();
    let open = links.list(org, Some(KIND), Some(team)).await?;
    if open.iter().filter(|l| l.status == "active").count() >= ACTIVE_MAX {
        return Err(store::conflict(
            "This team has 20 working links. Revoke one that is no longer needed.",
        ));
    }
    let mut new = NewLink::new(KIND, team, &actor.email).data(json!(what));
    if let Some(days) = what.expires_in_days {
        new = new.expires_in(DAY * u32::try_from(days).unwrap_or(1));
    }
    Ok(view(&links.create(org, new).await?, &what))
}

pub async fn list_of(records: &Records, org: &str, team: &str) -> ApiResult<Value> {
    store::live(records, org, TEAMS, team, "No such team structure.").await?;
    let links = records.links().list(org, Some(KIND), Some(team)).await?;
    let rows: Vec<Document> = records
        .db
        .collection::<Document>(LINKS)
        .find(doc! { "orgId": org, "kind": KIND, "subject": team })
        .await?
        .try_collect()
        .await?;
    let shown: HashMap<&str, ShareInput> = rows
        .iter()
        .filter_map(|d| {
            let what = serde_json::from_str(d.get_str("data").ok()?).ok()?;
            Some((d.get_str("_id").ok()?, what))
        })
        .collect();
    let none = ShareInput::default();
    let shares: Vec<Value> = links
        .iter()
        .map(|l| view(l, shown.get(l.id.as_str()).unwrap_or(&none)))
        .collect();
    Ok(json!({ "shares": shares }))
}

pub async fn stop(records: &Records, org: &str, id: &str) -> ApiResult<Value> {
    let links = records.links();
    let ours = links.list(org, Some(KIND), None).await?;
    if !ours.iter().any(|l| l.id == id) {
        return Err(ApiError::not_found("This link does not exist."));
    }
    let link = links.revoke(org, id).await?;
    Ok(json!({ "id": link.id, "status": link.status }))
}

/// A team that goes takes its links along.
pub async fn stop_all(records: &Records, org: &str, team: &str) -> ApiResult<()> {
    let links = records.links();
    for l in links.list(org, Some(KIND), Some(team)).await? {
        if l.status == "active" {
            links.revoke(org, &l.id).await?;
        }
    }
    Ok(())
}

// Routes

pub async fn list(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, team)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    desk_user(&st, &headers, &org).await?;
    list_of(&st.records, &org, &team).await.map(Json)
}

pub async fn create(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, team)): Path<(String, String)>,
    Json(body): Json<ShareInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let actor = desk_user(&st, &headers, &org).await?;
    let made = make(&st.records, &org, &actor, &team, &body).await?;
    Ok((StatusCode::CREATED, Json(made)))
}

pub async fn revoke(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    desk_user(&st, &headers, &org).await?;
    stop(&st.records, &org, &id).await.map(Json)
}

// The page

pub fn page() -> PublicPage {
    PublicPage::new(KIND, |ctx: PageCtx| async move { chart(&ctx).await })
}

/// The team as the link shows it.
async fn chart(ctx: &PageCtx) -> ApiResult<Value> {
    let (records, org) = (&ctx.records, ctx.org.as_str());
    let what: ShareInput = serde_json::from_value(ctx.data.clone()).unwrap_or_default();
    let team = store::live(
        records,
        org,
        TEAMS,
        &ctx.link.subject,
        "This team is no longer here.",
    )
    .await?;
    let names: HashMap<String, String> = records
        .all(org, "employees", &Map::new())
        .await?
        .into_iter()
        .map(|e| (e.id, s(&e.values, "name").to_owned()))
        .collect();
    let employment = records.choices(org, "team-seats", "employmentType");
    let seats: Vec<Value> = seats_in(records, org, &team.id)
        .await?
        .iter()
        .map(|seat| {
            let v = &seat.values;
            let kind = s(v, "employmentType");
            let mut out = json!({
                "id": seat.id, "parent": opt(v, "parent"), "title": s(v, "title"), "kind": s(v, "kind"),
                "status": s(v, "status"), "person": opt(v, "person").and_then(|p| names.get(p)),
                "incomingName": opt(v, "incomingName"), "department": opt(v, "department"),
                "employment": employment.iter().find(|(value, _)| value == kind).map(|(_, label)| label),
                "responsibilities": opt(v, "responsibilities"), "sortOrder": n(v, "sortOrder"),
            });
            if what.pay {
                out["payLines"] = json!(opt(v, "payLines"));
                out["monthlyCost"] = json!(n(v, "monthlyCost"));
            }
            if what.scorecard {
                out["kras"] = json!(opt(v, "kras"));
            }
            out
        })
        .collect();
    Ok(json!({
        "team": { "name": s(&team.values, "name"), "description": opt(&team.values, "description") },
        "seats": seats, "pay": what.pay, "currency": records.currency(org),
    }))
}
