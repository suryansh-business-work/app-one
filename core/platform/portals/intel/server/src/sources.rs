//! Where answers come from: which portals send records, how many Intel has, how fresh they are, switching a source
//! off, asking the portals to send what existed before Intel listened, and writing the index again.

use crate::audit;
use crate::index::{self, PASSAGES, SOURCES, docs};
use crate::known::{FILES, INTEL, Known, NOTES, is_source, place, portal_name};
use crate::reach::{Reach, managers_only, viewer};
use crate::settings;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use futures::TryStreamExt;
use mongodb::Database;
use mongodb::bson::{Bson, DateTime, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::events::{Envelope, OUTBOX};
use portal_engine::http::AppState;
use portal_engine::jobs::{Job, NewJob};
use portal_engine::setup::SNAPSHOT_REQUEST;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashMap;

/// How long to wait before asking the portals again.
const ASK_AGAIN_MS: i64 = 10 * 60_000;
const PAGE: u64 = 25;

/// How many records of one module the person may be quoted from.
#[derive(Debug, Clone)]
pub struct Count {
    pub portal: String,
    pub module: String,
    pub records: u64,
    pub newest: i64,
}

fn text(d: &Document, key: &str) -> String {
    d.get_str(key).unwrap_or_default().to_owned()
}

fn number(d: &Document, key: &str) -> i64 {
    d.get_i64(key)
        .or_else(|_| d.get_i32(key).map(i64::from))
        .unwrap_or(0)
}

pub async fn counts(db: &Database, reach: &Reach) -> ApiResult<Vec<Count>> {
    let rows: Vec<Document> = docs(db)
        .aggregate([
            doc! { "$match": reach.docs_filter() },
            doc! { "$group": { "_id": { "p": "$portal", "m": "$module" }, "n": { "$sum": 1 }, "newest": { "$max": "$eventAt" } } },
        ])
        .await?
        .try_collect()
        .await?;
    Ok(rows
        .iter()
        .map(|d| {
            let id = d.get_document("_id").cloned().unwrap_or_default();
            Count {
                portal: text(&id, "p"),
                module: text(&id, "m"),
                records: u64::try_from(number(d, "n")).unwrap_or(0),
                newest: number(d, "newest"),
            }
        })
        .collect())
}

/// Every source of the person with its modules. Owners and admins also see the sources that are switched off.
pub async fn list(s: &AppState, reach: &Reach) -> ApiResult<Value> {
    let db = &s.records.db;
    let have: HashMap<(String, String), Count> = counts(db, reach)
        .await?
        .into_iter()
        .map(|c| ((c.portal.clone(), c.module.clone()), c))
        .collect();
    let seen: HashMap<String, Document> = db
        .collection::<Document>(SOURCES)
        .find(doc! { "org": &reach.org })
        .await?
        .try_collect::<Vec<_>>()
        .await?
        .into_iter()
        .map(|d| (format!("{}/{}", text(&d, "portal"), text(&d, "module")), d))
        .collect();
    let when = |portal: &str, module: &str, key: &str| -> Option<i64> {
        seen.get(&format!("{portal}/{module}"))
            .and_then(|d| d.get_i64(key).ok())
    };
    let off = &reach.settings.sources_off;
    let mut out = Vec::new();
    for source in &reach.known.sources {
        let on = !off.contains(&source.id);
        if !reach.portals.contains(&source.id) && (on || !reach.manager) {
            continue;
        }
        let modules: Vec<Value> = source
            .kinds
            .iter()
            .map(|k| {
                let c = have.get(&(k.portal.clone(), k.module.clone()));
                json!({
                    "id": k.module, "name": k.name, "records": c.map_or(0, |c| c.records),
                    "own": k.owner.is_some() && !reach.manager, "lastEventAt": when(&k.portal, &k.module, "lastEventAt"),
                })
            })
            .collect();
        let latest = |key: &str| {
            source
                .kinds
                .iter()
                .filter_map(|k| when(&k.portal, &k.module, key))
                .max()
        };
        out.push(json!({
            "id": source.id, "name": source.name, "on": on, "url": s.cfg.app_url(&source.id),
            "records": modules.iter().filter_map(|m| m["records"].as_u64()).sum::<u64>(), "modules": modules,
            "leftOut": source.left_out, "lastEventAt": latest("lastEventAt"), "lastSnapshotAt": latest("lastSnapshotAt"),
        }));
    }
    let library_on = !off.iter().any(|p| p == INTEL);
    if library_on && reach.portals.iter().any(|p| p == INTEL) || !library_on && reach.manager {
        let c = have.get(&(INTEL.to_owned(), NOTES.to_owned()));
        let n = c.map_or(0, |c| c.records);
        out.push(json!({
            "id": INTEL, "name": portal_name(INTEL), "on": library_on, "url": "", "records": n,
            "modules": [{ "id": NOTES, "name": "Notes", "records": n, "own": false, "lastEventAt": c.map(|c| c.newest) }],
            "leftOut": [], "lastEventAt": c.map(|c| c.newest), "lastSnapshotAt": null,
        }));
    }
    let state = state(db, &reach.org).await?;
    Ok(json!({
        "sources": out, "events": s.records.events, "askedAt": state.get_i64("askedAt").ok(), "manager": reach.manager,
    }))
}

async fn state(db: &Database, org: &str) -> ApiResult<Document> {
    Ok(db
        .collection::<Document>(settings::STATE)
        .find_one(doc! { "_id": org })
        .await?
        .unwrap_or_default())
}

/// Switches a source on or off for the whole organization. Its records stay in the index and stay up to date, but
/// nobody finds them while it is off.
pub async fn switch(db: &Database, reach: &Reach, portal: &str, on: bool) -> ApiResult<Value> {
    managers_only(reach)?;
    if !is_source(portal) {
        return Err(ApiError::not_found(format!("{portal} is not a source.")));
    }
    let mut s = reach.settings.clone();
    s.sources_off.retain(|p| p != portal);
    if !on {
        s.sources_off.push(portal.to_owned());
    }
    settings::save(db, &reach.org, &reach.email, s).await?;
    let action = if on { "source-on" } else { "source-off" };
    audit::note(db, reach, action, &portal_name(portal)).await;
    Ok(json!({ "id": portal, "on": on }))
}

/// Asks every portal to send the records it already has (`platform.snapshot.requested`). What a portal sends back as
/// `<portal>.<module>.snapshot` enters the index; a portal that does not answer fills it as its records change.
pub async fn ask_portals(s: &AppState, reach: &Reach) -> ApiResult<Value> {
    managers_only(reach)?;
    let records = &s.records;
    if !records.events {
        return Err(ApiError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "This portal runs without events, so it cannot ask the others.",
        ));
    }
    let now = DateTime::now().timestamp_millis();
    let asked = state(&records.db, &reach.org).await?.get_i64("askedAt");
    if asked.is_ok_and(|at| now - at < ASK_AGAIN_MS) {
        return Err(ApiError::new(
            StatusCode::TOO_MANY_REQUESTS,
            "The portals were asked a moment ago. Wait ten minutes before asking again.",
        ));
    }
    let ev = Envelope::new(
        SNAPSHOT_REQUEST,
        &records.def.id,
        &reach.org,
        &reach.email,
        0,
        json!({ "portal": records.def.id, "org": reach.org }),
    );
    records
        .db
        .collection::<Document>(OUTBOX)
        .insert_one(ev.outbox_doc())
        .await?;
    records.outbox_ready.notify_one();
    settings::remember(&records.db, &reach.org, doc! { "askedAt": now }).await?;
    audit::note(&records.db, reach, "asked-portals", "").await;
    Ok(json!({ "askedAt": now }))
}

/// Starts writing every record of the organization again by today's rules.
pub async fn rebuild(s: &AppState, reach: &Reach) -> ApiResult<Job> {
    managers_only(reach)?;
    let total = docs(&s.records.db)
        .count_documents(doc! {
            "org": &reach.org, "deleted": false, "portal": { "$nin": reach.known.all_unheard() },
        })
        .await?;
    let job = s
        .records
        .jobs()
        .start(
            &reach.org,
            NewJob::new(
                index::REBUILD,
                "Writing the search index again",
                &reach.email,
            )
            .url("/sources")
            .total(total),
        )
        .await?;
    let what = format!("{total} records");
    audit::note(&s.records.db, reach, "rebuilt", &what).await;
    Ok(job)
}

/// Is everything an answer needs working?
pub async fn health(s: &AppState, reach: &Reach) -> ApiResult<Value> {
    managers_only(reach)?;
    let db = &s.records.db;
    let org = &reach.org;
    let count = async |f: Document| docs(db).count_documents(f).await;
    let outdated =
        count(doc! { "org": org, "deleted": false, "policy": { "$nin": reach.known.policies() } })
            .await?;
    let newest = db
        .collection::<Document>(SOURCES)
        .find_one(doc! { "org": org })
        .sort(doc! { "lastEventAt": -1 })
        .await?
        .and_then(|d| d.get_i64("lastEventAt").ok());
    let mut ai = settings::ai_state(db, org).await?;
    if !s.records.events {
        ai["state"] = json!("offline");
    }
    Ok(json!({
        "events": if s.records.events { s.status.get() } else { "off" }, "ai": ai, "lastEventAt": newest,
        "records": count(doc! { "org": org, "deleted": false, "module": { "$ne": FILES } }).await?,
        "passages": db.collection::<Document>(PASSAGES).count_documents(doc! { "org": org }).await?,
        "suspicious": count(doc! { "org": org, "deleted": false, "flagged": true }).await?,
        "outdated": outdated,
    }))
}

/// What a browse of the index asks for.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Browse {
    #[serde(default)]
    pub portal: String,
    #[serde(default)]
    pub module: String,
    /// The start of a word in the title.
    #[serde(default)]
    pub q: String,
    /// Only records that read like orders to an AI.
    #[serde(default)]
    pub flagged: bool,
    #[serde(default)]
    pub page: u64,
}

/// The records Intel keeps that the person may see, the last changed first.
pub async fn browse(db: &Database, reach: &Reach, b: &Browse) -> ApiResult<Value> {
    let mut filter = reach.docs_filter();
    let mut also: Vec<Document> = crate::rules::all_words(&b.q)
        .iter()
        .map(|w| doc! { "words": { "$regex": format!("^{w}") } })
        .collect();
    if !b.portal.is_empty() {
        also.push(doc! { "portal": &b.portal });
    }
    if !also.is_empty() {
        filter.insert("$and", also);
    }
    if !b.module.is_empty() {
        filter.insert("module", &b.module);
    }
    if b.flagged {
        filter.insert("flagged", true);
    }
    let total = docs(db).count_documents(filter.clone()).await?;
    let rows: Vec<Document> = docs(db)
        .find(filter)
        .sort(doc! { "eventAt": -1, "_id": 1 })
        .skip(b.page * PAGE)
        .limit(25)
        .await?
        .try_collect()
        .await?;
    let items: Vec<Value> = rows.iter().map(|d| row_json(&reach.known, d)).collect();
    Ok(json!({ "total": total, "page": b.page, "pageSize": PAGE, "items": items }))
}

fn row_json(known: &Known, d: &Document) -> Value {
    let (portal, module) = (text(d, "portal"), text(d, "module"));
    json!({
        "id": text(d, "_id"), "portal": portal, "portalName": place(&portal, &module), "module": module,
        "kind": known.singular(&portal, &module), "record": text(d, "record"), "title": text(d, "title"),
        "at": number(d, "eventAt"), "flagged": d.get_bool("flagged").unwrap_or(false),
    })
}

/// One record as Intel knows it: exactly the text an answer may quote, and where the portal shows it.
pub async fn record(
    s: &AppState,
    reach: &Reach,
    portal: &str,
    module: &str,
    record: &str,
) -> ApiResult<Value> {
    let id = index::doc_id(&reach.org, portal, module, record);
    let mut filter = reach.seen_filter();
    filter.insert("_id", id);
    let d = docs(&s.records.db).find_one(filter).await?.ok_or_else(|| {
        ApiError::not_found("Intel does not know this record, or you cannot open it.")
    })?;
    let mut out = row_json(&reach.known, &d);
    out["url"] = json!(
        reach
            .known
            .opens(&reach.org, portal, module, record)
            .map(|path| format!("{}{path}", s.cfg.app_url(portal)))
            .unwrap_or_default()
    );
    out["fields"] = json!(
        d.get_array("fields")
            .map(|a| {
                a.iter()
                    .filter_map(Bson::as_document)
                    .map(|f| json!({ "label": text(f, "label"), "text": text(f, "text") }))
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default()
    );
    Ok(out)
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/intel/sources", get(list_route))
        .route("/o/{org}/intel/sources/ask", post(ask_route))
        .route("/o/{org}/intel/sources/rebuild", post(rebuild_route))
        .route("/o/{org}/intel/sources/{portal}", put(switch_route))
        .route("/o/{org}/intel/health", get(health_route))
        .route("/o/{org}/intel/ai/check", post(check_route))
        .route("/o/{org}/intel/records", get(browse_route))
        .route(
            "/o/{org}/intel/records/{portal}/{module}/{record}",
            get(record_route),
        )
}

async fn list_route(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let reach = viewer(&s, &headers, &org).await?;
    Ok(Json(list(&s, &reach).await?))
}

async fn ask_route(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let reach = viewer(&s, &headers, &org).await?;
    Ok(Json(ask_portals(&s, &reach).await?))
}

async fn rebuild_route(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Job>> {
    let reach = viewer(&s, &headers, &org).await?;
    Ok(Json(rebuild(&s, &reach).await?))
}

#[derive(Debug, Deserialize)]
struct SwitchBody {
    on: bool,
}

async fn switch_route(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, portal)): Path<(String, String)>,
    Json(body): Json<SwitchBody>,
) -> ApiResult<Json<Value>> {
    let reach = viewer(&s, &headers, &org).await?;
    Ok(Json(switch(&s.records.db, &reach, &portal, body.on).await?))
}

async fn health_route(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let reach = viewer(&s, &headers, &org).await?;
    Ok(Json(health(&s, &reach).await?))
}

/// Asks the AI for one word, so that an admin sees whether questions would be answered.
async fn check_route(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let reach = viewer(&s, &headers, &org).await?;
    managers_only(&reach)?;
    Ok(Json(check_ai(&s, &reach).await?))
}

pub async fn check_ai(s: &AppState, reach: &Reach) -> ApiResult<Value> {
    let ask = portal_engine::ai::AiAsk::new(crate::answer::CHECK)
        .by(&reach.email)
        .max_tokens(20);
    let (state, message) = match s.records.ai().ask_text(&reach.org, ask).await {
        Ok(a) => ("ok", a.model),
        Err(e) => (crate::answer::failure(&e), e.message),
    };
    settings::remember_ai(&s.records.db, &reach.org, state, &message).await?;
    audit::note(&s.records.db, reach, "ai-checked", state).await;
    settings::ai_state(&s.records.db, &reach.org).await
}

async fn browse_route(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(b): Query<Browse>,
) -> ApiResult<Json<Value>> {
    let reach = viewer(&s, &headers, &org).await?;
    Ok(Json(browse(&s.records.db, &reach, &b).await?))
}

async fn record_route(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, portal, module, id)): Path<(String, String, String, String)>,
) -> ApiResult<Json<Value>> {
    let reach = viewer(&s, &headers, &org).await?;
    Ok(Json(record(&s, &reach, &portal, &module, &id).await?))
}
