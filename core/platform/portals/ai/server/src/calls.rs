//! The log of model calls (`usage` records): writing a call with its price, reading the calls of a window, the log
//! page with its filters, one call in full, and deleting old calls.

use crate::desk::{DAY_MS, Desk, bad_field, obj, pick, settings_values};
use crate::limits;
use crate::stats::{self, Call};
use crate::util::{day_of, instant_ms, iso, now_ms, num, text};
use mongodb::IndexModel;
use mongodb::bson::{Bson, DateTime, Document, Regex, doc};
use mongodb::options::IndexOptions;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::{Actor, RecordView, Records};
use portal_engine::schedule;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::HashMap;
use std::time::Duration;

/// The prompt and answer of a call, by the source of the call; only when the organization keeps them.
pub const TEXTS: &str = "_call_texts";
/// More calls than this in one window are not read; the newest count.
const READ_MAX: i64 = 100_000;
const PAGE_MAX: i64 = 100;
/// Days of calls kept: by default, at least (a whole month of limits) and at most.
pub const KEEP_DAYS: (f64, f64, f64) = (180.0, 35.0, 730.0);

pub async fn ensure_indexes(records: &Records) -> Result<(), mongodb::error::Error> {
    let keys = |d: Document| IndexModel::builder().keys(d).build();
    records
        .coll("usage")
        .create_indexes([
            keys(doc! { "orgId": 1, "values.at": -1 }),
            keys(doc! { "orgId": 1, "values.feature": 1, "values.at": -1 }),
        ])
        .await?;
    records
        .db
        .collection::<Document>(TEXTS)
        .create_index(expiring())
        .await?;
    Ok(())
}

/// Documents leave when their own `expireAt` has passed.
pub fn expiring() -> IndexModel {
    IndexModel::builder()
        .keys(doc! { "expireAt": 1 })
        .options(IndexOptions::builder().expire_after(Duration::ZERO).build())
        .build()
}

/// The filter of live calls from `from` until `until`.
fn between(org: &str, from: i64, until: i64) -> Document {
    doc! { "orgId": org, "deletedAt": Bson::Null, "values.at": { "$gte": iso(from), "$lt": iso(until) } }
}

/// The calls from `from` until `until`, newest first.
pub async fn calls_in(records: &Records, org: &str, from: i64, until: i64) -> ApiResult<Vec<Call>> {
    let mut rows = records
        .coll("usage")
        .find(between(org, from, until))
        .projection(doc! { "values.requestPreview": 0, "values.responsePreview": 0 })
        .sort(doc! { "values.at": -1 })
        .limit(READ_MAX)
        .await?;
    let mut out = Vec::new();
    while rows.advance().await? {
        out.push(Call::from_record(&RecordView::from_doc(
            &rows.deserialize_current()?,
        )));
    }
    Ok(out)
}

/// What one mix of person, channel and app used in a window.
pub struct Spent {
    pub person: String,
    pub channel: String,
    pub app: String,
    pub skipped: bool,
    pub calls: u64,
    pub cost_usd: f64,
    pub tokens: f64,
    pub last_at: Option<String>,
}

#[allow(clippy::cast_precision_loss)]
fn number(d: &Document, key: &str) -> f64 {
    match d.get(key) {
        Some(Bson::Double(n)) => *n,
        Some(Bson::Int32(n)) => f64::from(*n),
        Some(Bson::Int64(n)) => *n as f64,
        _ => 0.0,
    }
}

#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
fn count(d: &Document, key: &str) -> u64 {
    number(d, key).max(0.0) as u64
}

/// The usage of a window added up in the database, however many calls it holds.
pub async fn spent_in(
    records: &Records,
    org: &str,
    from: i64,
    until: i64,
) -> ApiResult<Vec<Spent>> {
    let mut rows = records
        .coll("usage")
        .aggregate([
            doc! { "$match": between(org, from, until) },
            doc! { "$group": {
                "_id": { "person": "$values.person", "channel": "$values.channel", "app": "$values.app",
                    "skipped": { "$eq": ["$values.status", "skipped"] } },
                "calls": { "$sum": 1 },
                "cost": { "$sum": "$values.cost" },
                "tokens": { "$sum": { "$add": [{ "$ifNull": ["$values.tokensIn", 0] }, { "$ifNull": ["$values.tokensOut", 0] }] } },
                "last": { "$max": "$values.at" },
            } },
        ])
        .await?;
    let mut out = Vec::new();
    while rows.advance().await? {
        let d: Document = rows.deserialize_current()?;
        let mix = d.get_document("_id").cloned().unwrap_or_default();
        let part = |k: &str| mix.get_str(k).unwrap_or_default().to_owned();
        out.push(Spent {
            person: part("person").to_lowercase(),
            channel: part("channel"),
            app: part("app"),
            skipped: mix.get_bool("skipped").unwrap_or(false),
            calls: count(&d, "calls"),
            cost_usd: number(&d, "cost"),
            tokens: number(&d, "tokens"),
            last_at: d.get_str("last").ok().map(str::to_owned),
        });
    }
    Ok(out)
}

/// Calls, tokens and cost since the log began (what the retention setting left).
pub async fn all_time(records: &Records, org: &str) -> ApiResult<Value> {
    let total: Vec<Spent> = spent_in(records, org, 0, now_ms() + DAY_MS).await?;
    let made = || total.iter().filter(|s| !s.skipped);
    Ok(json!({
        "calls": made().map(|s| s.calls).sum::<u64>(),
        "totalTokens": made().map(|s| s.tokens).sum::<f64>(),
        "costUsd": crate::util::round6(made().map(|s| s.cost_usd).sum()),
    }))
}

/* --------------------------------- writing -------------------------------- */

/// A model call as it is reported.
#[derive(Deserialize, Default, Clone)]
#[serde(rename_all = "camelCase", default)]
pub struct CallInput {
    pub task: String,
    pub feature: String,
    pub prompt: String,
    pub model: String,
    pub provider: String,
    pub status: String,
    pub person: String,
    pub agent: String,
    pub channel: String,
    pub app: String,
    pub device: String,
    pub tokens_in: f64,
    pub tokens_out: f64,
    pub duration_ms: Option<f64>,
    pub http_status: Option<f64>,
    pub request_preview: String,
    pub response_preview: String,
    pub error: String,
}

/// Who wrote a call down, where it comes from and when it ran.
pub struct Origin {
    pub by: String,
    pub source: Option<String>,
    pub at: i64,
    /// The organization's time zone, minutes east of UTC.
    pub offset: i64,
}

/// A feature by its id or its key.
pub fn find_feature<'a>(features: &'a [RecordView], wanted: &str) -> Option<&'a RecordView> {
    let wanted = wanted.trim();
    features.iter().find(|f| {
        !wanted.is_empty() && (f.id == wanted || text(&f.values, "key").as_deref() == Some(wanted))
    })
}

fn preview(s: &str) -> Value {
    let t: String = s.trim().chars().take(2000).collect();
    if t.is_empty() {
        Value::Null
    } else {
        Value::String(t)
    }
}

/// Write one model call to the log, priced on the rate card.
pub async fn write_call(
    records: &Records,
    org: &str,
    input: &CallInput,
    origin: Origin,
) -> ApiResult<RecordView> {
    let features = records.all(org, "features", &Map::new()).await?;
    let feature = find_feature(&features, &input.feature);
    let one_of = |value: &str, known: &[&str], other: &'static str| {
        if known.contains(&value) {
            value.to_owned()
        } else {
            other.to_owned()
        }
    };
    let status = one_of(&input.status, &["success", "failed", "skipped"], "success");
    let model = input.model.trim();
    let rate = records
        .all(org, "rate-cards", &Map::new())
        .await?
        .iter()
        .find(|r| text(&r.values, "model").is_some_and(|m| m.eq_ignore_ascii_case(model)))
        .and_then(|r| num(&r.values, "inputPer1m").zip(num(&r.values, "outputPer1m")));
    let tokens_in = input.tokens_in.max(0.0).round();
    let tokens_out = input.tokens_out.max(0.0).round();
    let (cost, priced) = if status == "skipped" {
        (0.0, true)
    } else {
        stats::price(tokens_in, tokens_out, rate)
    };
    let task = match input.task.trim() {
        "" => feature
            .and_then(|f| text(&f.values, "key"))
            .unwrap_or_else(|| "other".into()),
        named => named.to_owned(),
    };
    let filled = |s: &str| (!s.trim().is_empty()).then(|| s.trim().to_owned());
    let values = obj(json!({
        "task": task,
        "feature": feature.map(|f| f.id.clone()),
        "prompt": filled(&input.prompt),
        "model": model,
        "provider": filled(&input.provider),
        "status": status,
        "person": filled(&input.person).map(|p| p.to_lowercase()),
        "agent": preview(&input.agent),
        "channel": one_of(&input.channel, &limits::CHANNELS, "other"),
        "app": preview(&input.app),
        "device": preview(&input.device),
        "date": day_of(origin.at, origin.offset),
        "at": iso(origin.at),
        "tokensIn": tokens_in,
        "tokensOut": tokens_out,
        "cost": cost,
        "priced": priced,
        "durationMs": input.duration_ms.map(|d| d.max(0.0).round()),
        "httpStatus": input.http_status,
        "requestPreview": preview(&input.request_preview),
        "responsePreview": preview(&input.response_preview),
        "error": preview(&input.error),
    }));
    records
        .create(
            org,
            "usage",
            &values,
            origin.source,
            &Actor::person(&origin.by),
        )
        .await
}

impl Desk {
    /// A call reported by a service, as it ran just now.
    pub async fn report_call(&self, input: &CallInput) -> ApiResult<RecordView> {
        if input.model.trim().is_empty() {
            return Err(bad_field("model", "Model is required"));
        }
        self.log_call(input).await
    }

    pub async fn log_call(&self, input: &CallInput) -> ApiResult<RecordView> {
        let origin = Origin {
            by: self.email.clone(),
            source: None,
            at: now_ms(),
            offset: self.limit_settings().await?.utc_offset_minutes,
        };
        write_call(&self.records, &self.org, input, origin).await
    }
}

/* --------------------------------- reading -------------------------------- */

/// A call as lists show it.
pub fn row(c: &Call, names: &HashMap<String, String>) -> Value {
    let feature = c.feature.as_deref().unwrap_or_default();
    json!({
        "id": c.id, "at": iso(c.at_ms), "status": c.status, "task": c.task,
        "feature": c.feature, "featureName": names.get(feature), "model": c.model, "provider": c.provider,
        "person": c.person, "channel": c.channel, "app": c.app, "tokens": c.tokens(), "tokensIn": c.tokens_in,
        "tokensOut": c.tokens_out, "costUsd": c.cost, "priced": !c.unpriced(), "durationMs": c.duration_ms,
        "error": stats::trim_error(&c.error),
    })
}

/// Text to look for anywhere, taken literally.
pub fn contains(q: &str) -> Bson {
    let mut pattern = String::with_capacity(q.len() + 8);
    for c in q.chars() {
        if !c.is_alphanumeric() && !c.is_whitespace() {
            pattern.push('\\');
        }
        pattern.push(c);
    }
    Bson::RegularExpression(Regex {
        pattern,
        options: "i".into(),
    })
}

/// A page number and size from a query: the first page has number 0.
pub fn page_of(q: &HashMap<String, String>) -> (u64, i64) {
    (
        pick(q, "page").and_then(|p| p.parse().ok()).unwrap_or(0),
        pick(q, "pageSize")
            .and_then(|p| p.parse().ok())
            .unwrap_or(25)
            .clamp(1, PAGE_MAX),
    )
}

/// What the log may be narrowed to by an exact value.
const FILTERS: [&str; 6] = ["status", "feature", "model", "channel", "app", "provider"];

fn log_filter(org: &str, from: i64, until: i64, q: &HashMap<String, String>) -> Document {
    let mut filter = between(org, from, until);
    for key in FILTERS {
        if let Some(v) = pick(q, key) {
            filter.insert(format!("values.{key}"), v);
        }
    }
    if let Some(p) = pick(q, "person") {
        filter.insert("values.person", p.to_lowercase());
    }
    if pick(q, "unpriced") == Some("true") {
        filter.insert("values.priced", false);
    }
    if let Some(words) = pick(q, "q") {
        let like = contains(words);
        let any: Vec<Document> = ["task", "model", "person", "app", "error"]
            .iter()
            .map(|k| doc! { format!("values.{k}"): like.clone() })
            .collect();
        filter.insert("$or", any);
    }
    filter
}

impl Desk {
    pub async fn feature_names(&self) -> ApiResult<HashMap<String, String>> {
        Ok(self
            .every("features")
            .await?
            .into_iter()
            .map(|f| (f.id.clone(), text(&f.values, "name").unwrap_or(f.id)))
            .collect())
    }

    /// One page of the call log, newest first (or by cost, tokens or time taken), with what the whole selection used.
    pub async fn call_log(&self, q: &HashMap<String, String>) -> ApiResult<Value> {
        let w = self.window(crate::desk::days_of(q)).await?;
        let (page, size) = page_of(q);
        let filter = log_filter(&self.org, w.since, w.now + DAY_MS, q);
        let sort = match pick(q, "sort") {
            Some("cost") => "values.cost",
            Some("duration") => "values.durationMs",
            Some("tokens") => "values.tokensIn",
            _ => "values.at",
        };
        let dir = if pick(q, "dir") == Some("asc") { 1 } else { -1 };
        let coll = self.records.coll("usage");
        let total = coll.count_documents(filter.clone()).await?;
        let names = self.feature_names().await?;
        let mut rows = coll
            .find(filter)
            .sort(doc! { sort: dir, "_id": 1 })
            .skip(page.saturating_mul(size.unsigned_abs()))
            .limit(size)
            .await?;
        let mut items = Vec::new();
        while rows.advance().await? {
            let call = Call::from_record(&RecordView::from_doc(&rows.deserialize_current()?));
            items.push(row(&call, &names));
        }
        Ok(
            json!({ "items": items, "total": total, "page": page, "pageSize": size, "rangeDays": w.days }),
        )
    }

    /// One call in full, with the prompt and the answer when they were kept.
    pub async fn call_detail(&self) -> ApiResult<Value> {
        let rec = self.one("usage", "model call").await?;
        let call = Call::from_record(&rec);
        let mut out = row(&call, &self.feature_names().await?);
        let mut request = text(&rec.values, "requestPreview");
        let mut answer = text(&rec.values, "responsePreview");
        let mut system = None;
        if let Some(source) = &rec.source
            && let Some(kept) = self
                .records
                .db
                .collection::<Document>(TEXTS)
                .find_one(doc! { "_id": text_id(&self.org, source) })
                .await?
        {
            let part = |k: &str| kept.get_str(k).ok().map(str::to_owned);
            request = part("prompt").or(request);
            answer = part("answer").or(answer);
            system = part("system");
        }
        let v = &rec.values;
        out["error"] = json!(call.error);
        out["system"] = json!(system);
        out["request"] = json!(request);
        out["answer"] = json!(answer);
        out["device"] = json!(call.device);
        out["agent"] = json!(text(v, "agent"));
        out["httpStatus"] = json!(num(v, "httpStatus"));
        out["prompt"] = json!(call.prompt);
        out["reported"] = json!(rec.source.is_none());
        Ok(out)
    }
}

/* -------------------------------- retention ------------------------------- */

pub fn text_id(org: &str, source: &str) -> String {
    format!("{org}/{source}")
}

/// How many days of calls the organization keeps.
pub async fn keep_days(records: &Records, org: &str) -> ApiResult<i64> {
    let (default, least, most) = KEEP_DAYS;
    let days = num(&settings_values(records, org).await?, "keepCallsDays").unwrap_or(default);
    #[allow(clippy::cast_possible_truncation)]
    Ok(days.clamp(least, most).round() as i64)
}

/// Deletes calls older than the organization keeps them; runs every day.
pub async fn tidy(records: Records) -> Result<(), String> {
    let why = |e: ApiError| e.message;
    for org in schedule::orgs(&records).await? {
        let before = now_ms() - keep_days(&records, &org).await.map_err(why)? * DAY_MS;
        for (module, at) in [
            ("usage", "values.at"),
            ("assistant-questions", "values.askedAt"),
        ] {
            records
                .coll(module)
                .delete_many(doc! { "orgId": &org, at: { "$lt": iso(before) } })
                .await
                .map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// A time some days from now, for `expireAt`.
pub fn in_days(days: i64) -> DateTime {
    DateTime::from_millis(now_ms() + days * DAY_MS)
}

/// When an event says something happened, else now.
pub fn moment(at: Option<&str>) -> i64 {
    at.and_then(instant_ms).unwrap_or_else(now_ms)
}
