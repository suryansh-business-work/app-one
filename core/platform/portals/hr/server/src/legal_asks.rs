//! Papers of the Legal portal for the employees: which documents, contracts and policies there are to sign, who was
//! asked and what became of it. The wording, the signature and its proof stay with Legal. HR knows the papers from
//! Legal's events (`_legal_papers`), asks for a signature with `hr.legal-assignments.created`, and follows the
//! answer (`_legal_asks`).

use crate::routes::desk_user;
use crate::rules::input::Check;
use crate::rules::now;
use crate::store::{self, conflict, opt, s};
use axum::Json;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use futures::TryStreamExt;
use mongodb::bson::doc;
use mongodb::{Collection, IndexModel};
use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::http::AppState;
use portal_engine::records::{Actor, RecordView, Records};
use portal_engine::seal::token;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

const PAPERS: &str = "_legal_papers";
const ASKS: &str = "_legal_asks";
const SIGNING: &str = "legal.signature-requests.";
/// The modules of Legal that people sign, and the kind a signature request gives them.
const SIGNED: [(&str, &str); 3] = [
    ("legal.documents.", "document"),
    ("legal.contracts.", "contract"),
    ("legal.policies.", "policy"),
];
/// Asked and not answered yet.
const WAITING: [&str; 3] = ["asked", "sent", "opened"];
const AT_ONCE: usize = 200;

pub fn bindings() -> Vec<String> {
    let prefixes = SIGNED.iter().map(|(p, _)| *p).chain([SIGNING]);
    prefixes.map(|p| format!("{p}*")).collect()
}

pub fn is_ours(kind: &str) -> bool {
    kind.starts_with(SIGNING) || SIGNED.iter().any(|(p, _)| kind.starts_with(p))
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Paper {
    /// `<org>.<record id>`
    #[serde(rename = "_id")]
    id: String,
    org_id: String,
    record: String,
    /// document, contract or policy
    kind: String,
    title: String,
    /// It can be signed: not retired, ended or deleted.
    open: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Ask {
    /// Our own id, or Legal's for a request that was made there.
    #[serde(rename = "_id")]
    id: String,
    org_id: String,
    email: String,
    paper: String,
    kind: String,
    title: String,
    /// asked, then what Legal says: sent, opened, signed, declined, cancelled or expired.
    status: String,
    by: String,
    at: String,
    closed_at: String,
    reason: String,
}

fn papers(records: &Records) -> Collection<Paper> {
    records.db.collection(PAPERS)
}
fn asks(records: &Records) -> Collection<Ask> {
    records.db.collection(ASKS)
}

pub async fn ensure_indexes(records: &Records) -> Result<(), mongodb::error::Error> {
    let of_org = IndexModel::builder().keys(doc! { "orgId": 1 }).build();
    papers(records).create_index(of_org).await?;
    let of_person = IndexModel::builder()
        .keys(doc! { "orgId": 1, "email": 1 })
        .build();
    asks(records).create_index(of_person).await.map(|_| ())
}

pub async fn on_event(records: &Records, ev: &Envelope) -> ApiResult<()> {
    let id = ev.data["id"].as_str().unwrap_or_default();
    if id.is_empty() || ev.source != "legal" {
        return Ok(());
    }
    let v = ev.data["values"].as_object().cloned().unwrap_or_default();
    let title = ev.data["title"].as_str().unwrap_or_default();
    if ev.kind.starts_with(SIGNING) {
        return signed(records, ev, id, title, &v).await;
    }
    let Some((_, kind)) = SIGNED.iter().find(|(p, _)| ev.kind.starts_with(p)) else {
        return Ok(());
    };
    let status = s(&v, "status");
    let ended = matches!(status, "retired" | "archived" | "terminated" | "expired");
    let off = v.get("active") == Some(&Value::Bool(false));
    let paper = Paper {
        id: format!("{}.{id}", ev.org_id),
        org_id: ev.org_id.clone(),
        record: id.to_owned(),
        kind: (*kind).to_owned(),
        title: title.to_owned(),
        open: !ended && !off && !ev.kind.ends_with(".deleted"),
    };
    papers(records)
        .replace_one(doc! { "_id": &paper.id }, &paper)
        .upsert(true)
        .await?;
    Ok(())
}

/// A signature request changed: it answers one of ours, or Legal made it itself.
async fn signed(
    records: &Records,
    ev: &Envelope,
    id: &str,
    title: &str,
    v: &Map<String, Value>,
) -> ApiResult<()> {
    let (email, kind, org) = (s(v, "signerEmail").to_lowercase(), s(v, "kind"), &ev.org_id);
    let paper = s(v, kind);
    if email.is_empty() || paper.is_empty() {
        return Ok(());
    }
    let status = if ev.kind.ends_with(".deleted") {
        "cancelled"
    } else {
        s(v, "status")
    };
    let set = doc! { "$set": { "legalId": id, "status": status, "closedAt": s(v, "closedAt"),
    "reason": s(v, "declineReason") } };
    // Legal's own id once we know it, else the question we asked about this paper.
    let by_id = doc! { "orgId": org, "$or": [{ "_id": id }, { "legalId": id }] };
    let by_paper = doc! { "orgId": org, "email": &email, "paper": paper, "status": "asked" };
    for find in [by_id, by_paper] {
        let known = asks(records).update_one(find, set.clone()).await?;
        if known.matched_count > 0 {
            return Ok(());
        }
    }
    let made = Ask {
        id: id.to_owned(),
        org_id: org.clone(),
        email,
        paper: paper.to_owned(),
        kind: kind.to_owned(),
        title: title.to_owned(),
        status: status.to_owned(),
        by: "Legal".into(),
        at: opt(v, "sentAt").map_or_else(now, str::to_owned),
        closed_at: s(v, "closedAt").to_owned(),
        reason: s(v, "declineReason").to_owned(),
    };
    asks(records)
        .replace_one(doc! { "_id": id, "orgId": org }, &made)
        .upsert(true)
        .await?;
    Ok(())
}

/// The papers people can sign, and with `email` what one person was asked.
pub async fn read_all(records: &Records, org: &str, email: Option<&str>) -> ApiResult<Value> {
    let all: Vec<Paper> = papers(records)
        .find(doc! { "orgId": org, "open": true })
        .sort(doc! { "title": 1 })
        .await?
        .try_collect()
        .await?;
    let row = |p: &Paper| json!({ "id": p.record, "kind": p.kind, "title": p.title });
    let mut out = json!({ "papers": all.iter().map(row).collect::<Vec<_>>() });
    if let Some(email) = email {
        let asked: Vec<Ask> = asks(records)
            .find(doc! { "orgId": org, "email": email.to_lowercase() })
            .sort(doc! { "at": -1 })
            .limit(100)
            .await?
            .try_collect()
            .await?;
        let row = |a: &Ask| {
            json!({ "id": a.id, "paper": a.paper, "kind": a.kind, "title": a.title, "status": a.status,
                "by": a.by, "at": a.at, "closedAt": a.closed_at, "reason": a.reason })
        };
        out["asked"] = asked.iter().map(row).collect();
    }
    Ok(out)
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
pub struct AssignInput {
    /// Employee record ids.
    pub employees: Vec<String>,
    /// Papers of Legal, by their id there.
    pub papers: Vec<String>,
    pub message: String,
}

/// Asks Legal to have these people sign these papers. Who was asked and has not answered is not asked again.
pub async fn assign(
    records: &Records,
    org: &str,
    actor: &Actor,
    i: &AssignInput,
) -> ApiResult<Value> {
    let mut c = Check::default();
    if i.employees.is_empty() {
        c.fail("employees", "Choose at least one person");
    }
    if i.papers.is_empty() {
        c.fail("papers", "Choose at least one paper");
    }
    if i.employees.len() * i.papers.len() > AT_ONCE {
        c.fail("employees", "At most 200 requests at once");
    }
    c.max("message", &i.message, 1000);
    c.done()?;
    let find = doc! { "orgId": org, "open": true, "record": { "$in": &i.papers } };
    let chosen: Vec<Paper> = papers(records).find(find).await?.try_collect().await?;
    let mut people: Vec<RecordView> = records.all(org, "employees", &Map::new()).await?;
    people.retain(|p| i.employees.contains(&p.id) && s(&p.values, "status") != "exited");
    if chosen.len() != i.papers.len() || people.len() != i.employees.len() {
        return Err(conflict(
            "Something you chose is no longer there. Reload and try again.",
        ));
    }
    let (mut asked, mut waiting) = (0, 0);
    for p in &people {
        for paper in &chosen {
            let email = s(&p.values, "email").to_lowercase();
            let open = doc! { "orgId": org, "email": &email, "paper": &paper.record, "status": { "$in": WAITING.to_vec() } };
            if asks(records).count_documents(open).await? > 0 {
                waiting += 1;
                continue;
            }
            let a = Ask {
                id: token(12),
                org_id: org.to_owned(),
                email,
                paper: paper.record.clone(),
                kind: paper.kind.clone(),
                title: paper.title.clone(),
                status: "asked".into(),
                by: actor.email.clone(),
                at: now(),
                ..Ask::default()
            };
            asks(records).insert_one(&a).await?;
            let data = json!({
                "id": a.id, "title": a.title, "source": null, "changed": [],
                "values": { "kind": a.kind, "paper": a.paper, "signerName": s(&p.values, "name"),
                    "signerEmail": a.email, "designation": opt(&p.values, "jobTitle"), "message": i.message.trim() },
            });
            store::tell(records, org, "hr.legal-assignments.created", data, actor).await?;
            asked += 1;
        }
    }
    Ok(json!({ "asked": asked, "waiting": waiting }))
}

// ---- routes ----

pub async fn list(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    desk_user(&st, &headers, &org).await?;
    read_all(&st.records, &org, None).await.map(Json)
}

pub async fn of_person(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    desk_user(&st, &headers, &org).await?;
    let emp = store::employee(&st.records, &org, &id).await?;
    let email = s(&emp.values, "email");
    read_all(&st.records, &org, Some(email)).await.map(Json)
}

pub async fn send(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(i): Json<AssignInput>,
) -> ApiResult<Response> {
    let actor = desk_user(&st, &headers, &org).await?;
    let out = assign(&st.records, &org, &actor, &i).await?;
    Ok((StatusCode::CREATED, Json(out)).into_response())
}
