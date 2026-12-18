//! Push around the notification centre: how many people a push reaches before it goes out, a test to chosen people,
//! and keeping the device list in step with Integrations, which sends the pushes: a device whose token the push
//! service dropped goes off the list, and Integrations gets every device again when it starts.

use crate::api_audiences::{clock, members_of};
use crate::campaign_engine::set;
use crate::common::{every, live, refuse, viewer};
use crate::engagement::{ACTOR, DEVICES, Note, notify, remove, takes};
use crate::util::{email_key, text};
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::{Json, Router, routing::post};
use futures::TryStreamExt;
use mongodb::bson::{Bson, Document, doc};
use portal_engine::error::ApiResult;
use portal_engine::events::{Envelope, OUTBOX};
use portal_engine::http::AppState;
use portal_engine::records::{RecordView, Records};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, BTreeSet, HashSet};

pub const EXPIRED: &str = "integrations.push-tokens.expired";
pub const SNAPSHOT: &str = "platform.snapshot.requested";

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/engagement/reach", post(reach_route))
        .route("/o/{org}/notifications/{id}/test", post(test_route))
}

/// Who a push goes to now: one contact per email address (with a device on the platform, when one is chosen), and
/// how many people of the audience are left out.
pub struct Reached {
    /// Email address and contact id.
    pub people: Vec<(String, String)>,
    pub left_out: usize,
}

pub async fn reached(records: &Records, org: &str, v: &Map<String, Value>) -> ApiResult<Reached> {
    let people = match text(v, "audience") {
        None => every(records, org, "contacts").await?,
        Some(a) => match live(records, org, "audiences", &a).await {
            Ok(list) => members_of(records, org, &list, clock(None)).await?,
            Err(_) => Vec::new(),
        },
    };
    let platform = text(v, "platform").filter(|p| p != "all");
    let on_platform: HashSet<String> = match &platform {
        None => HashSet::new(),
        Some(p) => records
            .all(org, DEVICES, &set(vec![("platform", json!(p))]))
            .await?
            .iter()
            .filter_map(|d| text(&d.values, "person"))
            .collect(),
    };
    let mut seen = HashSet::new();
    let mut out = Reached {
        people: Vec::new(),
        left_out: 0,
    };
    for c in &people {
        let email = text(&c.values, "email")
            .map(|e| email_key(&e))
            .filter(|e| takes(c) && (platform.is_none() || on_platform.contains(e)));
        match email {
            None => out.left_out += 1,
            Some(e) => {
                if seen.insert(e.clone()) {
                    out.people.push((e, c.id.clone()));
                }
            }
        }
    }
    Ok(out)
}

/// How many people a push would reach: everybody finds it in their notification centre, those with a device hear it.
pub async fn reach(
    records: &Records,
    org: &str,
    audience: &str,
    platform: &str,
) -> ApiResult<Value> {
    if !audience.is_empty() {
        live(records, org, "audiences", audience).await?;
    }
    let v = set(vec![
        ("audience", json!(audience)),
        ("platform", json!(platform)),
    ]);
    let r = reached(records, org, &v).await?;
    let emails: BTreeSet<&str> = r.people.iter().map(|(e, _)| e.as_str()).collect();
    let mut with_device = HashSet::new();
    let mut platforms: BTreeMap<String, usize> = BTreeMap::new();
    for d in every(records, org, DEVICES).await? {
        let on = text(&d.values, "platform").unwrap_or_default();
        if let Some(p) = text(&d.values, "person").filter(|p| emails.contains(p.as_str()))
            && (platform.is_empty() || platform == "all" || platform == on)
        {
            *platforms.entry(on).or_default() += 1;
            with_device.insert(p);
        }
    }
    Ok(json!({
        "people": r.people.len(), "leftOut": r.left_out, "withDevice": with_device.len(),
        "devices": platforms.into_iter().map(|(p, n)| json!({ "platform": p, "count": n })).collect::<Vec<_>>(),
    }))
}

#[derive(Deserialize)]
struct ReachInput {
    #[serde(default)]
    audience: Option<String>,
    #[serde(default)]
    platform: Option<String>,
}

async fn reach_route(
    State(st): State<AppState>,
    h: HeaderMap,
    Path(org): Path<String>,
    Json(i): Json<ReachInput>,
) -> ApiResult<Json<Value>> {
    viewer(&st, &h, &org).await?;
    let audience = i.audience.unwrap_or_default();
    let platform = i.platform.unwrap_or_default();
    Ok(Json(
        reach(&st.records, &org, audience.trim(), platform.trim()).await?,
    ))
}

/// Sends a push to chosen people now, marked as a test; the notification itself stays as it is.
pub async fn test(
    records: &Records,
    org: &str,
    id: &str,
    to: &[String],
    by: &str,
) -> ApiResult<Value> {
    let n = live(records, org, "notifications", id).await?;
    let v = &n.values;
    if text(v, "kind").as_deref() != Some("push") {
        return Err(refuse("Only a push notification can be tested this way."));
    }
    if to.len() > 10 {
        return Err(refuse("Test with at most 10 people."));
    }
    let title = format!("Test: {}", text(v, "title").unwrap_or_default());
    let note = Note {
        title: title.chars().take(120).collect(),
        body: text(v, "body").unwrap_or_default(),
        link: text(v, "linkUrl").unwrap_or_default(),
        actions: Vec::new(),
    };
    let mut done = notify(records, org, to, &note, by).await?;
    let devices: HashSet<String> = every(records, org, DEVICES)
        .await?
        .iter()
        .filter_map(|d| text(&d.values, "person"))
        .collect();
    let silent: Vec<Value> = done["sent"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|e| !e.as_str().is_some_and(|e| devices.contains(e)))
        .cloned()
        .collect();
    done["withoutDevice"] = json!(silent);
    Ok(done)
}

#[derive(Deserialize)]
struct TestInput {
    #[serde(default)]
    to: Vec<String>,
}

/// Nobody named: the person who asks gets it.
async fn test_route(
    State(st): State<AppState>,
    h: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(mut i): Json<TestInput>,
) -> ApiResult<Json<Value>> {
    let who = viewer(&st, &h, &org).await?;
    if i.to.is_empty() {
        i.to.push(who.email.clone());
    }
    Ok(Json(test(&st.records, &org, &id, &i.to, &who.email).await?))
}

/// The push service no longer knows a device: it goes off the list, so nobody counts on it.
pub async fn on_expired(records: &Records, ev: &Envelope) -> ApiResult<()> {
    let Some(id) = ev.data["values"]["device"].as_str() else {
        return Ok(());
    };
    if let Some(d) = records
        .get(&ev.org_id, DEVICES, id)
        .await?
        .filter(|d| d.deleted_at.is_none())
    {
        remove(records, &ev.org_id, &d, ACTOR).await?;
    }
    Ok(())
}

/// Integrations started: it hears of every device of every organization again.
pub async fn on_snapshot(records: &Records, ev: &Envelope) -> ApiResult<()> {
    if ev.source != "integrations" || !records.events {
        return Ok(());
    }
    let mut all = records
        .coll(DEVICES)
        .find(doc! { "deletedAt": Bson::Null })
        .await?;
    while let Some(d) = all.try_next().await? {
        let r = RecordView::from_doc(&d);
        let again = Envelope::new(
            "marketing.push-devices.updated",
            "marketing",
            d.get_str("orgId").unwrap_or_default(),
            ACTOR,
            0,
            json!({ "id": r.id, "title": r.values.get("title"), "values": r.values, "changed": [], "source": r.source }),
        );
        records
            .db
            .collection::<Document>(OUTBOX)
            .insert_one(again.outbox_doc())
            .await?;
    }
    records.outbox_ready.notify_one();
    Ok(())
}
