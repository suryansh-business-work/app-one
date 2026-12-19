//! The catalogue of AI models: what each AI connection's key can use, what a model costs and when it is switched off.
//! It is read from the providers once a day and kept as the `ai-models` module, so the other portals hear
//! `integrations.ai-models.created`, `.updated` and `.deleted`.
//!
//! Most providers tell no prices. Those come from the public price list, unless the organization wrote its own. Which
//! model answers which kind of question is in `ai_defaults.rs`.

use crate::ai_defaults;
use crate::calls::logged;
use crate::http::{Ctx, json_or_error, truncate};
use crate::models::{self, date_of};
use crate::oauth::value_str;
use crate::providers::{self, Category};
use crate::routes::{Ext, can_manage, find, manager};
use crate::store::{self, Conn, Status};
use crate::templates::differs;
use crate::{Integrations, health};
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::routing::{get, post, put};
use axum::{Extension, Json, Router};
use futures::TryStreamExt;
use mongodb::Database;
use mongodb::bson::{Bson, DateTime, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::records::{Actor, Outcome, RecordView, Records};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

pub const MODULE: &str = "ai-models";
/// What counts as dear and what as soon, one document per organization.
const LIMITS: &str = "_ai_model_limits";
/// The public price list as it was last read.
const PRICES: &str = "_ai_price_list";
const PRICE_LIST: &str =
    "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";
const DAY: Duration = Duration::from_secs(24 * 3600);
const AFTER_ERROR: Duration = Duration::from_secs(3 * 3600);
/// Models kept of one connection.
const MOST: usize = 600;
/// Connections read in one run of the schedule.
const BATCH: i64 = 10;

pub fn routes(ext: Arc<Integrations>) -> Router<AppState> {
    Router::new()
        .route("/o/{org}/ai-models", get(overview_route))
        .route("/o/{org}/ai-models/sync", post(sync_route))
        .route("/o/{org}/ai-models/{id}/price", put(price_route))
        .route("/o/{org}/ai-model-limits", put(limits_route))
        .layer(Extension(ext))
}

/* ---------------------------------- limits --------------------------------- */

/// From when on a model is dear, in dollars for a million tokens, and how long before its end people are warned.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Limits {
    #[serde(default)]
    pub dear_input: Option<f64>,
    #[serde(default)]
    pub dear_output: Option<f64>,
    pub warn_days: i64,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            dear_input: None,
            dear_output: Some(25.0),
            warn_days: 90,
        }
    }
}

impl Limits {
    pub fn json(&self) -> Value {
        json!({ "dearInput": self.dear_input, "dearOutput": self.dear_output, "warnDays": self.warn_days })
    }
}

pub async fn limits(db: &Database, org: &str) -> ApiResult<Limits> {
    let Some(d) = db
        .collection::<Document>(LIMITS)
        .find_one(doc! { "_id": org })
        .await?
    else {
        return Ok(Limits::default());
    };
    Ok(Limits {
        dear_input: d.get_f64("dearInput").ok(),
        dear_output: d.get_f64("dearOutput").ok(),
        warn_days: d.get_i64("warnDays").unwrap_or(90),
    })
}

/// A price in dollars for a million tokens a person typed.
fn checked(price: Option<f64>) -> ApiResult<Option<f64>> {
    match price {
        Some(p) if !p.is_finite() || !(0.0..=100_000.0).contains(&p) => Err(ApiError::bad_request(
            "A price is a number between 0 and 100,000.",
        )),
        p => Ok(p),
    }
}

/// Keeps the limits and judges every model by them again.
pub async fn set_limits(records: &Records, org: &str, l: Limits) -> ApiResult<()> {
    checked(l.dear_input)?;
    checked(l.dear_output)?;
    if !(1..=365).contains(&l.warn_days) {
        return Err(ApiError::bad_request("Warn between 1 and 365 days before."));
    }
    records
        .db
        .collection::<Document>(LIMITS)
        .update_one(
            doc! { "_id": org },
            doc! { "$set": { "dearInput": l.dear_input, "dearOutput": l.dear_output, "warnDays": l.warn_days } },
        )
        .upsert(true)
        .await?;
    for r in rows(records, org, doc! {}).await? {
        judge_again(records, org, &r, &l).await?;
    }
    Ok(())
}

/* -------------------------------- price list ------------------------------- */

/// What the public list calls a kind of model.
fn kind_of_mode(mode: &str) -> &'static str {
    match mode {
        "chat" | "completion" | "responses" => "text",
        "embedding" => "embedding",
        "image_generation" | "image_edit" => "image",
        "audio_transcription" | "audio_speech" | "realtime" => "audio",
        "video_generation" => "video",
        "moderation" => "moderation",
        _ => "other",
    }
}

/// The kind of a model the list does not know, from its name.
fn kind_of_name(id: &str) -> &'static str {
    let id = id.to_lowercase();
    let has = |words: &[&str]| words.iter().any(|w| id.contains(w));
    if has(&["embed"]) {
        "embedding"
    } else if has(&["moderation", "guard"]) {
        "moderation"
    } else if has(&["veo", "sora", "video"]) {
        "video"
    } else if has(&["image", "imagen", "dall-e", "flux"]) {
        "image"
    } else if has(&[
        "whisper",
        "transcribe",
        "tts",
        "audio",
        "speech",
        "realtime",
        "voxtral",
    ]) {
        "audio"
    } else {
        "text"
    }
}

/// The public list, cut down to this portal's AI providers: `{provider: {model: facts}}`.
fn read_list(v: &Value) -> Value {
    let mut out: Map<String, Value> = Map::new();
    for (key, m) in v.as_object().into_iter().flatten() {
        let provider = value_str(&m["litellm_provider"]);
        if !providers::provider(&provider).is_some_and(|p| p.category == Category::Ai) {
            continue;
        }
        let id = key.strip_prefix(&format!("{provider}/")).unwrap_or(key);
        // A handful of keys carry a region or a size in front ("1024-x-1024/dall-e-3"): not a model's id.
        if id.contains("-x-") {
            continue;
        }
        let per_million = |k: &str| {
            m[k].as_f64()
                .filter(|p| *p >= 0.0)
                .map(|p| (p * 1e6 * 1e4).round() / 1e4)
        };
        let facts = json!({
            "input": per_million("input_cost_per_token"), "output": per_million("output_cost_per_token"),
            "reads": m["max_input_tokens"].as_u64(), "ends": date_of(&value_str(&m["deprecation_date"])),
            "kind": kind_of_mode(&value_str(&m["mode"])), "next": m["successor_model"].as_str(),
            "vision": m["supports_vision"] == true, "reasoning": m["supports_reasoning"] == true,
        });
        let of = out.entry(provider).or_insert_with(|| json!({}));
        of[id] = facts;
    }
    Value::Object(out)
}

/// The public price list, read at most once a day. Without it the catalogue has what the providers tell.
pub async fn price_list(ctx: &Ctx, db: &Database) -> Value {
    let coll = db.collection::<Document>(PRICES);
    let kept = coll
        .find_one(doc! { "_id": "public" })
        .await
        .unwrap_or_default();
    let old = kept.as_ref().map_or_else(
        || json!({}),
        |d| serde_json::from_str(d.get_str("list").unwrap_or("{}")).unwrap_or_default(),
    );
    let now = DateTime::now();
    if kept
        .as_ref()
        .and_then(|d| d.get_datetime("nextAt").ok())
        .is_some_and(|at| *at > now)
    {
        return old;
    }
    let answer = async {
        let res = ctx.http.get(ctx.url(PRICE_LIST)).send().await;
        json_or_error(res.map_err(|e| e.to_string())?).await
    }
    .await;
    let (list, next) = match answer.map(|v| read_list(&v)) {
        Ok(new) if new.as_object().is_some_and(|o| !o.is_empty()) => (new, DAY),
        Ok(_) => (old, AFTER_ERROR),
        Err(e) => {
            tracing::warn!(error = %e, "reading the public list of model prices failed");
            (old, AFTER_ERROR)
        }
    };
    let set =
        doc! { "$set": { "list": list.to_string(), "nextAt": crate::webhooks::expiry(next) } };
    if let Err(e) = coll
        .update_one(doc! { "_id": "public" }, set)
        .upsert(true)
        .await
    {
        tracing::warn!(error = %e, "keeping the public list of model prices failed");
    }
    list
}

/* ---------------------------------- a model -------------------------------- */

/// What somebody should know before choosing a model: `(status, dear, warning)`. `status` is available, ending or
/// ended.
pub fn judge(
    ends: &str,
    input: Option<f64>,
    output: Option<f64>,
    l: &Limits,
) -> (&'static str, bool, String) {
    let now = DateTime::now().timestamp_millis();
    let left = DateTime::parse_rfc3339_str(format!("{ends}T00:00:00Z"))
        .ok()
        .map(|t| (t.timestamp_millis() - now).div_euclid(86_400_000));
    let over =
        |p: Option<f64>, max: Option<f64>| p.zip(max).filter(|(p, max)| p >= max).map(|(p, _)| p);
    let dear = match (over(output, l.dear_output), over(input, l.dear_input)) {
        (Some(p), _) => format!("Dear: ${p} for a million tokens of answer."),
        (None, Some(p)) => format!("Dear: ${p} for a million tokens of question."),
        _ => String::new(),
    };
    let (status, end) = match left {
        Some(d) if d < 0 => ("ended", format!("Switched off since {ends}.")),
        Some(d) if d <= l.warn_days => ("ending", format!("Will be switched off on {ends}.")),
        _ => ("available", String::new()),
    };
    let warning = [end.as_str(), dear.as_str()]
        .into_iter()
        .filter(|t| !t.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    (status, !dear.is_empty(), warning)
}

fn number(v: &Map<String, Value>, k: &str) -> Option<f64> {
    v.get(k).and_then(Value::as_f64)
}

fn text(v: &Map<String, Value>, k: &str) -> String {
    v.get(k).map(value_str).unwrap_or_default()
}

/// Works out the price, the end and the warnings from what was read and what the organization wrote itself.
fn settle(v: &mut Map<String, Value>, l: &Limits) {
    let own = number(v, "ownPriceIn").is_some() || number(v, "ownPriceOut").is_some();
    let price = |own: &str, read: &str| number(v, own).or_else(|| number(v, read));
    let input = price("ownPriceIn", "readPriceIn");
    let output = price("ownPriceOut", "readPriceOut");
    let source = if own {
        json!("own")
    } else if input.is_some() || output.is_some() {
        v.get("readFrom").cloned().unwrap_or(Value::Null)
    } else {
        Value::Null
    };
    let ends = Some(text(v, "ownEnds"))
        .filter(|e| !e.is_empty())
        .unwrap_or_else(|| text(v, "readEnds"));
    let (status, dear, mut warning) = judge(&ends, input, output, l);
    let gone = v.get("missing") == Some(&json!(true));
    if gone {
        warning = "The provider does not offer it any more.".into();
    }
    for (k, x) in [
        ("priceIn", json!(input)),
        ("priceOut", json!(output)),
        ("priceSource", source),
        ("ends", json!(Some(ends).filter(|e| !e.is_empty()))),
        ("status", json!(if gone { "gone" } else { status })),
        ("dear", json!(dear)),
        ("warning", json!(warning)),
    ] {
        v.insert(k.into(), x);
    }
}

/// One model of the provider's list as a record, with what the public list adds.
fn record(m: &Value, known: &Value, conn: &Conn) -> Map<String, Value> {
    let id = value_str(&m["id"]);
    let pick = |k: &str| [&m[k], &known[k]].into_iter().find(|v| !v.is_null());
    let told = !m["input"].is_null() || !m["output"].is_null();
    let listed = !known["input"].is_null() || !known["output"].is_null();
    let price = |k: &str| {
        if told { m[k].clone() } else { known[k].clone() }
    };
    let kind = known["kind"].as_str().unwrap_or_else(|| kind_of_name(&id));
    let mut v = Map::new();
    for (k, x) in [
        ("name", m["name"].clone()),
        ("model", m["id"].clone()),
        ("kind", json!(kind)),
        ("vision", json!(known["vision"] == true)),
        ("reasoning", json!(known["reasoning"] == true)),
        ("contextTokens", pick("reads").cloned().unwrap_or_default()),
        ("replacement", known["next"].clone()),
        ("readPriceIn", price("input")),
        ("readPriceOut", price("output")),
        (
            "readFrom",
            match (told, listed) {
                (true, _) => json!("provider"),
                (false, true) => json!("list"),
                _ => Value::Null,
            },
        ),
        ("readEnds", pick("ends").cloned().unwrap_or_default()),
        ("missing", json!(false)),
        ("provider", json!(conn.provider.name)),
        ("providerId", json!(conn.provider.id)),
        ("connection", json!(conn.id)),
        ("connectionName", json!(conn.name)),
    ] {
        v.insert(k.into(), x);
    }
    v
}

/// The facts the public list has of a model; dated versions ("gpt-5-2026-08-07") share those of the model itself.
pub fn known<'a>(list: &'a Value, provider: &str, model: &str) -> &'a Value {
    let of = &list[provider];
    let found = &of[model];
    if !found.is_null() {
        return found;
    }
    // "-2026-08-07" or "-20260807" at the end.
    let base = [11, 9].into_iter().find_map(|n| {
        let (base, day) = model.split_at_checked(model.len().checked_sub(n)?)?;
        let day = day.strip_prefix('-')?;
        let digits = day.chars().filter(char::is_ascii_digit).count();
        (digits == 8 && day.chars().all(|c| c.is_ascii_digit() || c == '-')).then_some(base)
    });
    base.map_or(&Value::Null, |b| &of[b])
}

/* --------------------------------- keeping --------------------------------- */

fn actor() -> Actor {
    Actor::person("integrations@events")
}

pub async fn rows(records: &Records, org: &str, more: Document) -> ApiResult<Vec<RecordView>> {
    let mut f = doc! { "orgId": org, "deletedAt": Bson::Null };
    f.extend(more);
    let docs: Vec<Document> = records
        .coll(MODULE)
        .find(f)
        .sort(doc! { "values.provider": 1, "values.model": 1, "_id": 1 })
        .limit(5000)
        .await?
        .try_collect()
        .await?;
    Ok(docs.iter().map(RecordView::from_doc).collect())
}

/// What is kept of one model of a connection.
pub async fn one(
    records: &Records,
    org: &str,
    conn: &str,
    model: &str,
) -> ApiResult<Option<Map<String, Value>>> {
    let only = doc! { "values.connection": conn, "values.model": model };
    Ok(rows(records, org, only).await?.pop().map(|r| r.values))
}

async fn write(
    records: &Records,
    org: &str,
    r: &RecordView,
    values: &Map<String, Value>,
) -> ApiResult<()> {
    if differs(&r.values, values) {
        records
            .update(org, MODULE, &r.id, values, r.version, &actor())
            .await?;
    }
    Ok(())
}

async fn judge_again(records: &Records, org: &str, r: &RecordView, l: &Limits) -> ApiResult<()> {
    let mut v = r.values.clone();
    settle(&mut v, l);
    write(records, org, r, &v).await
}

const OWN: [&str; 3] = ["ownPriceIn", "ownPriceOut", "ownEnds"];

/// Brings the kept models of a connection in line with the provider's list. A model that is no longer offered stays,
/// marked, for as long as something uses it.
async fn store_all(
    records: &Records,
    conn: &Conn,
    list: Vec<Map<String, Value>>,
    used: &[String],
) -> ApiResult<usize> {
    let l = limits(&records.db, &conn.org).await?;
    let kept = rows(records, &conn.org, doc! { "values.connection": &conn.id }).await?;
    let mut old: HashMap<String, RecordView> = kept
        .into_iter()
        .map(|r| (text(&r.values, "model"), r))
        .collect();
    let count = list.len();
    for mut v in list {
        match old.remove(&text(&v, "model")) {
            None => {
                settle(&mut v, &l);
                records
                    .create(&conn.org, MODULE, &v, None, &actor())
                    .await?;
            }
            Some(r) => {
                for k in OWN {
                    v.insert(k.into(), r.values.get(k).cloned().unwrap_or_default());
                }
                settle(&mut v, &l);
                write(records, &conn.org, &r, &v).await?;
            }
        }
    }
    for (model, r) in old {
        if used.contains(&model) {
            let mut v = r.values.clone();
            v.insert("missing".into(), json!(true));
            settle(&mut v, &l);
            write(records, &conn.org, &r, &v).await?;
        } else {
            records
                .set_deleted(&conn.org, MODULE, &r.id, true, None, &actor())
                .await?;
        }
    }
    Ok(count)
}

/// The connection was removed: its models and the tasks they were chosen for go too.
pub async fn forget(records: &Records, org: &str, conn: &str) -> ApiResult<()> {
    for r in rows(records, org, doc! { "values.connection": conn }).await? {
        records
            .set_deleted(org, MODULE, &r.id, true, None, &actor())
            .await?;
    }
    ai_defaults::forget(&records.db, org, conn).await
}

/// Reads one connection's models and keeps them. `None` when another run is reading them right now.
pub async fn sync(ext: &Integrations, records: &Records, d: &Document) -> ApiResult<Option<usize>> {
    let conn = store::open(&ext.vault, d).map_err(ApiError::bad_request)?;
    if conn.provider.category != Category::Ai {
        return Err(ApiError::bad_request("This is not an AI connection."));
    }
    let coll = store::coll(&records.db);
    let turn = coll
        .update_one(
            doc! { "_id": &conn.id, "$or": [
            { "models.busyUntil": { "$exists": false } },
            { "models.busyUntil": { "$lte": DateTime::now() } }] },
            doc! { "$set": { "models.busyUntil": crate::webhooks::expiry(Duration::from_secs(300)) } },
        )
        .await?;
    if turn.matched_count == 0 {
        return Ok(None);
    }
    let mut used = ai_defaults::used(&records.db, &conn.org, &conn.id).await?;
    used.push(conn.cfg("model"));
    let result = match logged(records, &conn, "models", models::fetch(&ext.ctx, &conn)).await {
        Ok(mut all) => {
            let list = price_list(&ext.ctx, &records.db).await;
            // The ones in use are kept whatever the number.
            all.sort_by_key(|m| !used.contains(&value_str(&m["id"])));
            all.truncate(MOST);
            let all = all
                .iter()
                .map(|m| {
                    let more = known(&list, &conn.provider.id, &value_str(&m["id"]));
                    record(m, more, &conn)
                })
                .collect();
            store_all(records, &conn, all, &used).await
        }
        Err(e) => Err(ApiError::bad_request(truncate(&e, 300))),
    };
    let set = match &result {
        Ok(n) => {
            doc! { "models.at": store::now(), "models.count": i64::try_from(*n).unwrap_or(i64::MAX),
            "models.error": "", "models.nextAt": crate::webhooks::expiry(DAY) }
        }
        Err(e) => {
            doc! { "models.error": &e.message, "models.nextAt": crate::webhooks::expiry(AFTER_ERROR) }
        }
    };
    coll.update_one(
        doc! { "_id": &conn.id },
        doc! { "$set": set, "$unset": { "models.busyUntil": "" } },
    )
    .await?;
    if result.is_ok() {
        tell_endings(ext, records, d, &conn).await?;
    }
    result.map(Some)
}

/// The schedule: every working AI connection whose list is older than a day.
pub async fn sweep(ext: &Integrations, records: &Records) -> Result<(), String> {
    let due: Vec<Document> = store::coll(&records.db)
        .find(doc! { "slot": Category::Ai.id(), "active": { "$ne": false },
            "status": Status::Connected.as_str(),
            "$or": [{ "models.nextAt": { "$exists": false } }, { "models.nextAt": { "$lte": DateTime::now() } }] })
        .sort(doc! { "models.nextAt": 1 })
        .limit(BATCH)
        .await
        .map_err(|e| e.to_string())?
        .try_collect()
        .await
        .map_err(|e| e.to_string())?;
    for d in &due {
        if let Err(e) = sync(ext, records, d).await {
            tracing::debug!(error = %e.message, "reading the models of a connection failed");
        }
    }
    Ok(())
}

/* --------------------------------- warnings -------------------------------- */

/// The models in use that end or ended: `(connection, model, status, what to say)`.
pub async fn endings(
    records: &Records,
    org: &str,
    used: &[(String, String)],
) -> ApiResult<Vec<(String, String, String, String)>> {
    let bad = doc! { "values.status": { "$in": ["ending", "ended", "gone"] } };
    let mut out = Vec::new();
    for r in rows(records, org, bad).await? {
        let (conn, model) = (text(&r.values, "connection"), text(&r.values, "model"));
        if !used.iter().any(|(c, m)| *c == conn && *m == model) {
            continue;
        }
        let next = text(&r.values, "replacement");
        let mut say = format!("It answers with {model}. {}", text(&r.values, "warning"));
        if !next.is_empty() {
            say.push_str(&format!(" Its successor is {next}."));
        }
        out.push((conn, model, text(&r.values, "status"), say));
    }
    Ok(out)
}

/// An alert for each model in use that will end, or ended, told once for each of the two.
async fn tell_endings(
    ext: &Integrations,
    records: &Records,
    d: &Document,
    conn: &Conn,
) -> ApiResult<()> {
    let mut used: Vec<(String, String)> = ai_defaults::used(&records.db, &conn.org, &conn.id)
        .await?
        .into_iter()
        .map(|m| (conn.id.clone(), m))
        .collect();
    used.push((conn.id.clone(), conn.cfg("model")));
    let told: Vec<String> = d
        .get_document("alerted")
        .ok()
        .and_then(|a| a.get_array("models").ok())
        .into_iter()
        .flatten()
        .filter_map(|b| b.as_str().map(str::to_owned))
        .collect();
    let mut now = Vec::new();
    for (_, model, status, say) in endings(records, &conn.org, &used).await? {
        let key = format!("{model}|{status}");
        if !told.contains(&key) {
            health::alert(ext, records, conn, d, "model-ending", &say).await?;
        }
        now.push(key);
    }
    if now != told {
        store::coll(&records.db)
            .update_one(
                doc! { "_id": &conn.id },
                doc! { "$set": { "alerted.models": now } },
            )
            .await?;
    }
    Ok(())
}

/* ----------------------------------- API ----------------------------------- */

/// The whole page: models, when each connection was read, what is dear and which model does what.
pub async fn overview(ext: &Integrations, records: &Records, org: &str) -> ApiResult<Value> {
    let models: Vec<Value> = rows(records, org, doc! {})
        .await?
        .into_iter()
        .map(|r| {
            let mut v = Value::Object(r.values);
            v["id"] = json!(r.id);
            v
        })
        .collect();
    let docs: Vec<Document> = store::coll(&records.db)
        .find(doc! { "org": org, "slot": Category::Ai.id() })
        .sort(doc! { "isDefault": -1, "createdAt": 1, "_id": 1 })
        .await?
        .try_collect()
        .await?;
    let connections: Vec<Value> = docs
        .iter()
        .filter_map(|d| store::open(&ext.vault, d).ok().map(|c| (d, c)))
        .map(|(d, c)| {
            let m = d.get_document("models").ok();
            let at = m
                .and_then(|m| m.get_datetime("at").ok())
                .and_then(|t| t.try_to_rfc3339_string().ok());
            json!({ "id": c.id, "name": c.name, "provider": c.provider.name, "model": c.cfg("model"),
                "isDefault": d.get_bool("isDefault").unwrap_or(false), "active": d.get_bool("active").unwrap_or(true),
                "status": d.get_str("status").unwrap_or_default(), "at": at,
                "count": m.and_then(|m| m.get_i64("count").ok()).unwrap_or(0),
                "error": m.and_then(|m| m.get_str("error").ok()).unwrap_or_default() })
        })
        .collect();
    Ok(json!({ "models": models, "connections": connections,
        "limits": limits(&records.db, org).await?.json(),
        "defaults": ai_defaults::json(records, org).await? }))
}

/// Reads one connection's models now, or every AI connection's.
pub async fn sync_now(
    ext: &Integrations,
    state: &AppState,
    org: &str,
    connection: &str,
) -> ApiResult<Value> {
    let docs = if connection.is_empty() {
        store::coll(&state.records.db)
            .find(doc! { "org": org, "slot": Category::Ai.id(), "active": { "$ne": false } })
            .await?
            .try_collect()
            .await?
    } else {
        vec![find(state, org, connection).await?]
    };
    let mut results = Vec::new();
    for d in &docs {
        let name = d.get_str("name").unwrap_or_default();
        results.push(match sync(ext, &state.records, d).await {
            Ok(n) => json!({ "name": name, "count": n, "busy": n.is_none() }),
            Err(e) => json!({ "name": name, "error": e.message }),
        });
    }
    Ok(json!({ "results": results }))
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct OwnPrice {
    /// Dollars for a million tokens; nothing takes the provider's or the public price again.
    pub input: Option<f64>,
    pub output: Option<f64>,
    /// The day it is switched off.
    pub ends: String,
}

/// The organization's own price or end of a model, for every connection to the same provider.
pub async fn set_price(records: &Records, org: &str, id: &str, p: &OwnPrice) -> ApiResult<()> {
    checked(p.input)?;
    checked(p.output)?;
    let ends = p.ends.trim();
    if !ends.is_empty() && date_of(ends).as_deref() != Some(ends) {
        return Err(ApiError::bad_request("Write the last day like 2027-03-31."));
    }
    let r = records
        .get(org, MODULE, id)
        .await?
        .filter(|r| r.deleted_at.is_none())
        .ok_or_else(|| ApiError::not_found("No such model."))?;
    let l = limits(&records.db, org).await?;
    let same = doc! { "values.providerId": text(&r.values, "providerId"), "values.model": text(&r.values, "model") };
    for twin in rows(records, org, same).await? {
        let mut v = twin.values.clone();
        v.insert("ownPriceIn".into(), json!(p.input));
        v.insert("ownPriceOut".into(), json!(p.output));
        v.insert(
            "ownEnds".into(),
            json!(Some(ends).filter(|e| !e.is_empty())),
        );
        settle(&mut v, &l);
        if !differs(&twin.values, &v) {
            continue;
        }
        let done = records
            .update(org, MODULE, &twin.id, &v, twin.version, &actor())
            .await?;
        if !matches!(done, Outcome::Done(_)) {
            return Err(ApiError::bad_request(
                "The model was read again at the same moment. Try once more.",
            ));
        }
    }
    Ok(())
}

async fn overview_route(
    State(state): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let (user, access) = state.org(&headers, &org).await?;
    let mut v = overview(&ext, &state.records, &org).await?;
    v["canManage"] = json!(can_manage(&user, &access));
    Ok(Json(v))
}

#[derive(Deserialize, Default)]
#[serde(default, deny_unknown_fields)]
struct SyncBody {
    connection: String,
}

async fn sync_route(
    State(state): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<SyncBody>,
) -> ApiResult<Json<Value>> {
    manager(&state, &headers, &org).await?;
    health::testing(&state, &headers, &org, health::TESTING)?;
    Ok(Json(sync_now(&ext, &state, &org, &b.connection).await?))
}

async fn price_route(
    State(state): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(b): Json<OwnPrice>,
) -> ApiResult<Json<Value>> {
    manager(&state, &headers, &org).await?;
    set_price(&state.records, &org, &id, &b).await?;
    Ok(Json(overview(&ext, &state.records, &org).await?))
}

async fn limits_route(
    State(state): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<Limits>,
) -> ApiResult<Json<Value>> {
    manager(&state, &headers, &org).await?;
    set_limits(&state.records, &org, b).await?;
    Ok(Json(overview(&ext, &state.records, &org).await?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_public_list_is_cut_down_to_what_is_used() {
        let list = read_list(&json!({
            "sample_spec": { "litellm_provider": "one of https://docs", "mode": "chat" },
            "gpt-9": { "litellm_provider": "openai", "mode": "chat", "input_cost_per_token": 0.00000125,
                "output_cost_per_token": 0.00001, "max_input_tokens": 400_000, "supports_vision": true,
                "deprecation_date": "2030-01-31", "successor_model": "gpt-10" },
            "1024-x-1024/dall-e-3": { "litellm_provider": "openai", "mode": "image_generation" },
            "groq/whisper-9": { "litellm_provider": "groq", "mode": "audio_transcription" },
            "bedrock/x": { "litellm_provider": "bedrock", "mode": "chat" },
        }));
        assert_eq!(list.as_object().unwrap().len(), 2);
        assert_eq!(
            list["openai"],
            json!({ "gpt-9": { "input": 1.25, "output": 10.0, "reads": 400_000, "ends": "2030-01-31", "kind": "text",
                "next": "gpt-10", "vision": true, "reasoning": false } })
        );
        assert_eq!(list["groq"]["whisper-9"]["kind"], "audio");
        // A dated version costs what the model does; another size does not.
        assert_eq!(known(&list, "openai", "gpt-9-2029-08-07")["input"], 1.25);
        assert_eq!(known(&list, "openai", "gpt-9-20290807")["input"], 1.25);
        for other in ["gpt-9-mini", "gpt-9-1", "o9"] {
            assert!(known(&list, "openai", other).is_null(), "{other}");
        }
    }

    #[test]
    fn a_name_tells_the_kind_when_the_list_does_not() {
        for (id, kind) in [
            ("text-embedding-9", "embedding"),
            ("omni-moderation", "moderation"),
            ("veo-4", "video"),
            ("gpt-image-3", "image"),
            ("whisper-9", "audio"),
            ("claude-opus-9", "text"),
        ] {
            assert_eq!(kind_of_name(id), kind, "{id}");
        }
        for (mode, kind) in [
            ("responses", "text"),
            ("embedding", "embedding"),
            ("image_generation", "image"),
            ("audio_speech", "audio"),
            ("video_generation", "video"),
            ("moderation", "moderation"),
            ("rerank", "other"),
        ] {
            assert_eq!(kind_of_mode(mode), kind, "{mode}");
        }
    }

    #[test]
    fn warnings_follow_the_limits() {
        let day = |n: i64| {
            let at = DateTime::from_millis(DateTime::now().timestamp_millis() + n * 86_400_000);
            at.try_to_rfc3339_string().unwrap()[..10].to_owned()
        };
        let l = Limits {
            dear_input: Some(10.0),
            dear_output: Some(50.0),
            warn_days: 30,
        };
        assert_eq!(
            judge("", Some(9.0), Some(49.0), &l),
            ("available", false, String::new())
        );
        assert_eq!(judge(&day(40), None, None, &l).0, "available");
        let soon = day(20);
        let (status, dear, say) = judge(&soon, Some(10.0), Some(50.5), &l);
        assert_eq!((status, dear), ("ending", true));
        assert_eq!(
            say,
            format!("Will be switched off on {soon}. Dear: $50.5 for a million tokens of answer.")
        );
        assert_eq!(
            judge("", Some(12.0), None, &l).2,
            "Dear: $12 for a million tokens of question."
        );
        assert_eq!(judge(&day(-3), None, None, &l).0, "ended");
    }
}
