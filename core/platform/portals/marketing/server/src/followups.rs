//! After a campaign: steps that run by themselves some hours after it started going out, once every message is out (put the people who did not open it in
//! a sequence, keep them as an audience list, or send them a notification), and campaigns next to each other.

use crate::api_campaigns::{Figures, group_of, save_audience};
use crate::api_outreach::{EnrollInput, enroll_into};
use crate::campaign_engine::recipients;
use crate::campaigns::SENDS;
use crate::common::{RunStep, conflict, fields, live, log_run, manager, refuse, viewer};
use crate::engagement::{Note, notify};
use crate::util::{HOUR_MS, instant, now_ms, parse_instant, percent, text};
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::{Json, Router, routing::get, routing::post};
use futures::TryStreamExt;
use mongodb::bson::{Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::mcp::schemars::JsonSchema;
use portal_engine::records::Records;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

/// Steps after campaigns, one document each.
pub const FOLLOWUPS: &str = "_campaign_followups";
/// The people of a campaign a step can be for.
const GROUPS: [&str; 6] = [
    "reached",
    "opened",
    "not-opened",
    "clicked",
    "converted",
    "failed",
];
const MAX_STEPS: u64 = 10;
/// People told in one hand-over to the notification centre.
const CHUNK: usize = 100;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/campaign-compare", get(compare_route))
        .route(
            "/o/{org}/campaigns/{id}/followups",
            get(list_route).post(add_route),
        )
        .route(
            "/o/{org}/campaigns/{id}/followups/{step}/remove",
            post(remove_route),
        )
}

/// A step after a campaign.
#[derive(Debug, Clone, Default, Serialize, Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(default, deny_unknown_fields)]
pub struct Step {
    /// Who it is for: reached, opened, not-opened, clicked, converted or failed.
    pub group: String,
    /// Hours after the campaign started going out, 1 to 720; it also waits until every message is out.
    pub hours: i64,
    /// "sequence", "audience" or "notification".
    pub action: String,
    /// "sequence": the id of a `sequences` record.
    pub sequence: String,
    /// "audience": the new list's name.
    pub name: String,
    /// "notification": its title, message and link.
    pub title: String,
    pub body: String,
    pub link: String,
}

impl Step {
    fn note(&self) -> Note {
        Note {
            title: self.title.clone(),
            body: self.body.clone(),
            link: self.link.clone(),
            actions: Vec::new(),
        }
    }

    fn problems(&self) -> Vec<(&'static str, &'static str)> {
        let mut out = Vec::new();
        if !GROUPS.contains(&self.group.as_str()) {
            out.push(("group", "Pick who it is for"));
        }
        if !(1..=720).contains(&self.hours) {
            out.push(("hours", "Wait 1 to 720 hours"));
        }
        match self.action.as_str() {
            "sequence" if self.sequence.trim().is_empty() => {
                out.push(("sequence", "Pick a sequence"));
            }
            "audience" if !(1..=120).contains(&self.name.trim().chars().count()) => {
                out.push(("name", "Give the list a name of up to 120 characters"));
            }
            "notification" => out.extend(self.note().problems()),
            "sequence" | "audience" => {}
            _ => out.push(("action", "Pick what happens")),
        }
        out
    }
}

fn row(d: &Document) -> Value {
    let step: Value = d
        .get_document("step")
        .ok()
        .and_then(|s| mongodb::bson::from_document(s.clone()).ok())
        .unwrap_or_default();
    let mut v = step;
    v["id"] = json!(d.get_str("_id").unwrap_or_default());
    v["status"] = json!(d.get_str("status").unwrap_or_default());
    v["result"] = json!(d.get_str("result").ok());
    v["doneAt"] = json!(d.get_i64("doneAt").ok().map(instant));
    v
}

fn coll(records: &Records) -> mongodb::Collection<Document> {
    records.db.collection(FOLLOWUPS)
}

pub async fn steps_of(records: &Records, org: &str, campaign: &str) -> ApiResult<Value> {
    live(records, org, "campaigns", campaign).await?;
    let docs: Vec<Document> = coll(records)
        .find(doc! { "orgId": org, "campaign": campaign })
        .sort(doc! { "at": 1, "_id": 1 })
        .await?
        .try_collect()
        .await?;
    Ok(json!({ "items": docs.iter().map(row).collect::<Vec<_>>() }))
}

/// Plans a step; it runs once, when its hours have passed since the campaign went out.
pub async fn add(
    records: &Records,
    org: &str,
    campaign: &str,
    step: &Step,
    by: &str,
) -> ApiResult<Value> {
    let problems = step.problems();
    if !problems.is_empty() {
        return Err(fields(&problems));
    }
    let c = live(records, org, "campaigns", campaign).await?;
    if !SENDS.contains(&text(&c.values, "channel").unwrap_or_default().as_str()) {
        return Err(refuse(
            "Only email and WhatsApp campaigns have people to follow up.",
        ));
    }
    if text(&c.values, "status").as_deref() == Some("cancelled") {
        return Err(conflict("This campaign was cancelled."));
    }
    if step.action == "sequence" {
        live(records, org, "sequences", &step.sequence).await?;
    }
    let there = coll(records)
        .count_documents(doc! { "orgId": org, "campaign": campaign })
        .await?;
    if there >= MAX_STEPS {
        return Err(refuse("A campaign has at most 10 follow-up steps."));
    }
    let body = mongodb::bson::to_bson(step).map_err(|e| ApiError::internal(&e))?;
    coll(records)
        .insert_one(doc! {
            "_id": uuid::Uuid::new_v4().simple().to_string(), "orgId": org, "campaign": campaign, "step": body,
            "status": "waiting", "by": by, "at": now_ms(),
        })
        .await?;
    steps_of(records, org, campaign).await
}

pub async fn drop_step(
    records: &Records,
    org: &str,
    campaign: &str,
    step: &str,
) -> ApiResult<Value> {
    let gone = coll(records)
        .delete_one(
            doc! { "_id": step, "orgId": org, "campaign": campaign, "status": { "$ne": "running" } },
        )
        .await?;
    if gone.deleted_count == 0 {
        return Err(ApiError::not_found("This step no longer exists."));
    }
    steps_of(records, org, campaign).await
}

async fn perform(
    records: &Records,
    org: &str,
    campaign: &str,
    step: &Step,
    by: &str,
) -> ApiResult<String> {
    if step.action == "audience" {
        let r = save_audience(records, org, campaign, &step.group, &step.name, by).await?;
        return Ok(format!("{} people saved as a list", r["people"]));
    }
    let rows = group_of(records, org, campaign, &step.group, "").await?;
    if rows.is_empty() {
        return Ok("Nobody was in this group".into());
    }
    if step.action == "sequence" {
        let contacts: Vec<String> = rows
            .iter()
            .filter_map(|r| text(&r.values, "contact"))
            .collect();
        let (mut added, mut other) = (0, 0);
        for part in contacts.chunks(crate::sequences::MAX_ENROLL) {
            let input = EnrollInput {
                contacts: part.to_vec(),
                ..EnrollInput::default()
            };
            let r = enroll_into(records, org, &step.sequence, &input, by).await?;
            let n = |k: &str| r[k].as_i64().unwrap_or(0);
            added += n("enrolled");
            other += n("already") + n("skipped");
        }
        return Ok(format!(
            "{added} people enrolled, {other} left out (in it already or finished)"
        ));
    }
    let people: Vec<String> = rows
        .iter()
        .filter_map(|r| text(&r.values, "email"))
        .filter(|e| portal_engine::values::is_email(e))
        .collect();
    let mut sent = 0;
    for part in people.chunks(CHUNK) {
        let r = notify(records, org, part, &step.note(), by).await?;
        sent += r["sent"].as_array().map_or(0, Vec::len);
    }
    Ok(format!("{sent} people notified"))
}

/// Runs the steps whose time has come. Each one is claimed first, so it never runs twice.
pub async fn run(records: &Records, org: &str, now: i64) -> ApiResult<()> {
    let waiting: Vec<Document> = coll(records)
        .find(doc! { "orgId": org, "status": "waiting" })
        .await?
        .try_collect()
        .await?;
    for d in waiting {
        let id = d.get_str("_id").unwrap_or_default();
        let campaign = d.get_str("campaign").unwrap_or_default();
        let step: Step = d
            .get_document("step")
            .ok()
            .and_then(|s| mongodb::bson::from_document(s.clone()).ok())
            .unwrap_or_default();
        let close = |status: &'static str, result: String| async move {
            coll(records)
                .update_one(
                    doc! { "_id": id },
                    doc! { "$set": { "status": status, "result": result, "doneAt": now } },
                )
                .await
        };
        let c = live(records, org, "campaigns", campaign).await.ok();
        let status = c.as_ref().and_then(|c| text(&c.values, "status"));
        if c.is_none() || status.as_deref() == Some("cancelled") {
            close("cancelled", "The campaign was cancelled".into()).await?;
            continue;
        }
        let name = c.as_ref().and_then(|c| text(&c.values, "name"));
        let due = c
            .as_ref()
            .filter(|_| status.as_deref() == Some("completed"))
            .and_then(|c| text(&c.values, "sentAt"))
            .and_then(|t| parse_instant(&t))
            .is_some_and(|t| t + step.hours * HOUR_MS <= now);
        if !due {
            continue;
        }
        let claimed = coll(records)
            .update_one(
                doc! { "_id": id, "status": "waiting" },
                doc! { "$set": { "status": "running" } },
            )
            .await?;
        if claimed.modified_count == 0 {
            continue;
        }
        let by = d.get_str("by").unwrap_or_default();
        let (ok, detail) = match perform(records, org, campaign, &step, by).await {
            Ok(m) => (true, m),
            Err(e) => (false, e.message),
        };
        close(if ok { "done" } else { "failed" }, detail.clone()).await?;
        let label = format!("{} ({})", step.action, step.group);
        let title = format!("After “{}”", name.unwrap_or_default());
        log_run(
            &records.db,
            org,
            "campaigns",
            &title,
            "schedule",
            now,
            &[RunStep { label, ok, detail }],
        )
        .await;
    }
    Ok(())
}

// ---- Campaigns next to each other ----

/// Two to five campaigns with the same figures, and which one did best at each.
pub async fn compare(records: &Records, org: &str, ids: &[String]) -> ApiResult<Value> {
    let mut ids = ids.to_vec();
    ids.retain(|i| !i.trim().is_empty());
    let mut seen = std::collections::HashSet::new();
    ids.retain(|i| seen.insert(i.clone()));
    if !(2..=5).contains(&ids.len()) {
        return Err(refuse("Pick two to five campaigns."));
    }
    let mut items = Vec::new();
    for id in &ids {
        let c = live(records, org, "campaigns", id).await?;
        let mut f = Figures::default();
        let mut delivered = 0;
        for r in recipients(records, org, id).await? {
            f.add(&r.values);
            delivered += i64::from(crate::campaigns::in_group(&r.values, "delivered"));
        }
        let mut v = f.json();
        let count = |k: &str| v[k].as_i64().unwrap_or(0);
        let (reached, unsubscribed, failed) =
            (count("reached"), count("unsubscribed"), count("failed"));
        v["id"] = json!(id);
        v["delivered"] = json!(delivered);
        v["deliveredRate"] = json!(percent(delivered, reached));
        v["unsubscribeRate"] = json!(percent(unsubscribed, reached));
        v["failedRate"] = json!(percent(failed, reached + failed));
        for k in [
            "name",
            "channel",
            "status",
            "subject",
            "sentAt",
            "launchedAt",
        ] {
            v[k] = json!(text(&c.values, k));
        }
        items.push(v);
    }
    let mut best = Map::new();
    for (k, low) in [
        ("deliveredRate", false),
        ("openRate", false),
        ("clickRate", false),
        ("conversionRate", false),
        ("revenue", false),
        ("unsubscribeRate", true),
        ("failedRate", true),
    ] {
        let of = |v: &Value| v[k].as_f64().unwrap_or(0.0) * if low { -1.0 } else { 1.0 };
        let mut sent: Vec<&Value> = items.iter().filter(|v| v["reached"] != 0).collect();
        sent.sort_by(|a, b| of(b).total_cmp(&of(a)));
        // A draw has no winner.
        if let [a, b, ..] = sent[..]
            && of(a) > of(b)
        {
            best.insert(k.into(), a["id"].clone());
        }
    }
    Ok(json!({ "items": items, "best": best }))
}

type Res = ApiResult<Json<Value>>;

#[derive(Deserialize)]
struct CompareQuery {
    /// Campaign ids with commas between them.
    ids: String,
}

async fn compare_route(
    State(st): State<AppState>,
    h: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<CompareQuery>,
) -> Res {
    viewer(&st, &h, &org).await?;
    let ids: Vec<String> = q.ids.split(',').map(str::to_owned).collect();
    Ok(Json(compare(&st.records, &org, &ids).await?))
}

async fn list_route(
    State(st): State<AppState>,
    h: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> Res {
    viewer(&st, &h, &org).await?;
    Ok(Json(steps_of(&st.records, &org, &id).await?))
}

async fn add_route(
    State(st): State<AppState>,
    h: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(step): Json<Step>,
) -> Res {
    let who = manager(&st, &h, &org).await?;
    Ok(Json(add(&st.records, &org, &id, &step, &who.email).await?))
}

async fn remove_route(
    State(st): State<AppState>,
    h: HeaderMap,
    Path((org, id, step)): Path<(String, String, String)>,
) -> Res {
    manager(&st, &h, &org).await?;
    Ok(Json(drop_step(&st.records, &org, &id, &step).await?))
}
