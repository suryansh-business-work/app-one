//! Finding passages: MongoDB's text index gives the candidates, then a record rises by how many of the wanted words it
//! has, by its title and, when the question asks for what is newest, by its age. The start of a title word is enough
//! ("acm" finds Acme).

use crate::index::{docs, passages};
use crate::known::{Known, place, portal_name};
use crate::reach::{Reach, viewer};
use crate::rules;
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::routing::get;
use axum::{Json, Router};
use futures::TryStreamExt;
use mongodb::Database;
use mongodb::bson::{DateTime, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashMap};

/// How many passages the text index may offer.
const CANDIDATES: i64 = 200;
const YEAR_MS: f64 = 365.0 * 86_400_000.0;

/// A record that fits, with its best passages first.
#[derive(Debug, Clone)]
pub struct Hit {
    pub doc: String,
    pub portal: String,
    pub module: String,
    pub record: String,
    pub title: String,
    pub passages: Vec<String>,
    /// The fields its text comes from.
    pub keys: Vec<String>,
    pub flagged: bool,
    pub at: i64,
    pub score: f64,
}

impl Hit {
    /// As a search result or a source under an answer.
    pub fn json(&self, known: &Known, wanted: &[String]) -> Value {
        json!({
            "id": self.doc, "portal": self.portal, "portalName": place(&self.portal, &self.module), "module": self.module,
            "kind": known.singular(&self.portal, &self.module), "record": self.record, "title": self.title,
            "snippet": rules::snippet(self.passages.first().map_or("", String::as_str), wanted, 260),
            "at": self.at, "flagged": self.flagged,
        })
    }
}

fn text(d: &Document, key: &str) -> String {
    d.get_str(key).unwrap_or_default().to_owned()
}

struct Found {
    texts: Vec<(f64, String)>,
    best: f64,
}

/// The documents of these records the person may see, files of their questions included.
pub async fn by_ids(db: &Database, reach: &Reach, ids: &[String]) -> ApiResult<Vec<Document>> {
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let mut filter = reach.seen_filter();
    filter.insert("_id", doc! { "$in": ids });
    Ok(docs(db).find(filter).await?.try_collect().await?)
}

/// The records that fit `wanted` best, at most `limit`, each with up to `per_record` passages.
pub async fn find(
    db: &Database,
    reach: &Reach,
    wanted: &[String],
    newest: bool,
    limit: usize,
    per_record: usize,
) -> ApiResult<Vec<Hit>> {
    if wanted.is_empty() || reach.portals.is_empty() {
        return Ok(Vec::new());
    }
    let mut filter = reach.filter();
    filter.insert("$text", doc! { "$search": wanted.join(" ") });
    let rows: Vec<Document> = passages(db)
        .find(filter)
        .projection(doc! { "doc": 1, "text": 1, "eventAt": 1, "score": { "$meta": "textScore" } })
        .sort(doc! { "score": { "$meta": "textScore" } })
        .limit(CANDIDATES)
        .await?
        .try_collect()
        .await?;
    let top = rows
        .first()
        .and_then(|d| d.get_f64("score").ok())
        .unwrap_or(1.0)
        .max(0.1);
    // Keyed by the record and the version of its text: a passage of an older version is not used.
    let mut found: HashMap<(String, i64), Found> = HashMap::new();
    for d in &rows {
        let score = d.get_f64("score").unwrap_or(0.0) / top;
        let at = d.get_i64("eventAt").unwrap_or(0);
        let f = found.entry((text(d, "doc"), at)).or_insert(Found {
            texts: Vec::new(),
            best: 0.0,
        });
        f.best = f.best.max(score);
        f.texts.push((score, text(d, "text")));
    }
    let starts: Vec<Document> = wanted
        .iter()
        .filter(|w| w.chars().count() >= 3)
        .take(6)
        .map(|w| doc! { "words": { "$regex": format!("^{w}") } })
        .collect();
    let ids: Vec<String> = found.keys().map(|(id, _)| id.clone()).collect();
    let mut rows = by_ids(db, reach, &ids).await?;
    if !starts.is_empty() {
        let mut filter = reach.docs_filter();
        filter.insert("$or", starts);
        filter.insert("_id", doc! { "$nin": ids });
        let more: Vec<Document> = docs(db)
            .find(filter)
            .sort(doc! { "eventAt": -1 })
            .limit(CANDIDATES)
            .await?
            .try_collect()
            .await?;
        rows.extend(more);
    }
    let now = DateTime::now().timestamp_millis();
    let mut hits: Vec<Hit> = rows
        .iter()
        .map(|d| {
            let at = d.get_i64("eventAt").unwrap_or(0);
            let id = text(d, "_id");
            let title = text(d, "title");
            let (mut texts, best) = found
                .remove(&(id.clone(), at))
                .map_or((Vec::new(), 0.0), |f| (f.texts, f.best));
            let body = stored_text(d);
            if texts.is_empty() {
                texts.push((
                    0.0,
                    rules::passages(&body)
                        .into_iter()
                        .next()
                        .unwrap_or_default(),
                ));
            }
            texts.sort_by(|a, b| b.0.total_cmp(&a.0));
            let covered = rules::coverage(wanted, &format!("{title} {} {body}", text(d, "where")));
            #[allow(clippy::cast_precision_loss)]
            let age = ((now - at).max(0) as f64 / YEAR_MS).min(1.0);
            Hit {
                score: 3.0 * covered
                    + best
                    + 1.5 * rules::coverage(wanted, &title)
                    + (1.0 - age) * if newest { 2.0 } else { 0.3 },
                doc: id,
                portal: text(d, "portal"),
                module: text(d, "module"),
                record: text(d, "record"),
                title,
                passages: texts.into_iter().take(per_record).map(|(_, t)| t).collect(),
                keys: keys_of(d),
                flagged: d.get_bool("flagged").unwrap_or(false),
                at,
            }
        })
        .collect();
    hits.sort_by(|a, b| b.score.total_cmp(&a.score).then(b.at.cmp(&a.at)));
    hits.truncate(limit);
    Ok(hits)
}

/// The keys of a document's fields.
pub fn keys_of(d: &Document) -> Vec<String> {
    d.get_array("fields")
        .map(|a| {
            a.iter()
                .filter_map(|f| f.as_document())
                .map(|f| text(f, "key"))
                .collect()
        })
        .unwrap_or_default()
}

pub fn title_of(d: &Document) -> &str {
    d.get_str("title").unwrap_or_default()
}

/// A document's fields as lines of "Label: text".
pub fn stored_text(d: &Document) -> String {
    d.get_array("fields")
        .map(|a| {
            a.iter()
                .filter_map(|f| f.as_document())
                .map(|f| format!("{}: {}", text(f, "label"), text(f, "text")))
                .collect::<Vec<_>>()
                .join("\n")
        })
        .unwrap_or_default()
}

/// A search for a page or an MCP client: results and how many there are per source.
pub async fn answer(db: &Database, reach: &Reach, q: &str, limit: usize) -> ApiResult<Value> {
    let q = q.trim();
    if q.chars().count() > 300 {
        return Err(ApiError::bad_request("Search for at most 300 characters."));
    }
    let mut wanted = rules::words(q);
    if wanted.is_empty() {
        wanted = rules::all_words(q);
    }
    let hits = find(db, reach, &wanted, rules::wants_newest(q), 100, 1).await?;
    let mut per: BTreeMap<&str, u64> = BTreeMap::new();
    for h in &hits {
        *per.entry(h.portal.as_str()).or_default() += 1;
    }
    let sources: Vec<Value> = per
        .iter()
        .map(|(id, n)| json!({ "id": id, "name": portal_name(id), "count": n }))
        .collect();
    let results = hits.iter().take(limit);
    let results: Vec<Value> = results.map(|h| h.json(&reach.known, &wanted)).collect();
    Ok(json!({ "total": hits.len(), "results": results, "sources": sources }))
}

#[derive(Debug, Default, Deserialize)]
struct SearchQuery {
    #[serde(default)]
    q: String,
    /// Comma-separated.
    #[serde(default)]
    portals: String,
}

/// `crm,hr` as a list.
pub fn csv(text: &str) -> Vec<String> {
    text.split(',')
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .map(str::to_owned)
        .collect()
}

pub fn router() -> Router<AppState> {
    Router::new().route("/o/{org}/intel/search", get(search))
}

async fn search(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<SearchQuery>,
) -> ApiResult<Json<Value>> {
    let reach = viewer(&s, &headers, &org).await?.only(&csv(&q.portals));
    Ok(Json(answer(&s.records.db, &reach, &q.q, 50).await?))
}
