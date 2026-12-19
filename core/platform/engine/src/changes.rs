//! The change log of every module (README "Change log"): who created, changed, deleted or restored a record and when,
//! with the old and the new value of each field. Each write keeps its row in `_changes` in the same transaction.
//! Whoever may see a list may see the changes of the records in it, and no others.
//!
//! Values of `private` fields are never kept here, only that they changed. Rows go after a year.

use crate::def::{Field, Module};
use crate::error::{ApiError, ApiResult};
use crate::http::{AppState, list_query, page_of};
use crate::records::{ListQuery, RecordView, Records};
use crate::values::stamp;
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::routing::get;
use axum::{Json, Router};
use futures::TryStreamExt;
use mongodb::IndexModel;
use mongodb::bson::{self, Bson, DateTime, Document, Regex, doc};
use mongodb::options::IndexOptions;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::time::Duration;

pub const CHANGES: &str = "_changes";
const KEEP_DAYS: u64 = 365;
/// A view narrower than its module shows the history of at most this many records.
pub const MOST_RECORDS: i64 = 10_000;
/// Characters kept of one value.
const LONGEST: usize = 300;
pub const ACTIONS: [&str; 4] = ["created", "updated", "deleted", "restored"];

pub(crate) async fn ensure_indexes(db: &mongodb::Database) -> mongodb::error::Result<()> {
    let year = IndexOptions::builder()
        .expire_after(Duration::from_secs(KEEP_DAYS * 86_400))
        .build();
    db.collection::<Document>(CHANGES)
        .create_indexes([
            IndexModel::builder()
                .keys(doc! { "orgId": 1, "module": 1, "at": -1 })
                .build(),
            IndexModel::builder()
                .keys(doc! { "orgId": 1, "module": 1, "record": 1, "at": -1 })
                .build(),
            IndexModel::builder()
                .keys(doc! { "at": 1 })
                .options(year)
                .build(),
        ])
        .await
        .map(|_| ())
}

/// A value as the log keeps it: long texts and lists only their start.
fn short(v: Option<&Value>) -> Value {
    let cut = |s: &str| -> String {
        let mut start: String = s.chars().take(LONGEST).collect();
        if start.len() < s.len() {
            start.push('…');
        }
        start
    };
    match v {
        None => Value::Null,
        Some(Value::String(s)) => json!(cut(s)),
        Some(v @ (Value::Array(_) | Value::Object(_))) => {
            let text = v.to_string();
            if text.chars().count() <= LONGEST {
                v.clone()
            } else {
                json!(cut(&text))
            }
        }
        Some(v) => v.clone(),
    }
}

/// The row of one write, or `None` for records that only appear by the portal's own work (a log, a delivery).
pub(crate) fn row(
    module: &Module,
    org: &str,
    action: &str,
    before: Option<&RecordView>,
    after: &RecordView,
) -> Option<Document> {
    if action == "created" && !module.generic_writes() {
        return None;
    }
    let one = |f: &Field| -> Option<Value> {
        let old = before.and_then(|b| b.values.get(&f.key));
        let new = after.values.get(&f.key);
        if old.unwrap_or(&Value::Null) == new.unwrap_or(&Value::Null) {
            return None;
        }
        Some(if f.private {
            json!({ "field": f.key, "hidden": true })
        } else {
            json!({ "field": f.key, "old": short(old), "new": short(new) })
        })
    };
    let fields: Vec<Value> = match action {
        "updated" => module.fields.iter().filter_map(one).collect(),
        _ => Vec::new(),
    };
    if action == "updated" && fields.is_empty() {
        return None;
    }
    let title = after.values.get(&module.title_field);
    Some(doc! {
        "_id": uuid::Uuid::new_v4().simple().to_string(), "orgId": org, "module": &module.id, "record": &after.id,
        "title": title.and_then(Value::as_str).unwrap_or_default().chars().take(200).collect::<String>(),
        "action": action, "by": &after.updated_by, "at": DateTime::now(), "version": after.version,
        "fields": bson::to_bson(&fields).unwrap_or(Bson::Null),
    })
}

/// Which changes of a module.
#[derive(Debug, Default)]
pub struct Wanted {
    /// The records on screen: search, filters, whose they are.
    pub view: ListQuery,
    /// Only this record.
    pub record: Option<String>,
    /// Only changes of this field, of this kind, by whoever matches.
    pub field: Option<String>,
    pub action: Option<String>,
    pub by: Option<String>,
    pub page: u64,
    pub page_size: i64,
}

fn narrow(q: &ListQuery) -> bool {
    let searched = q.q.as_deref().is_some_and(|t| !t.trim().is_empty());
    searched || q.deleted || q.owner.is_some() || !q.filters.is_empty()
}

impl Records {
    /// The changes of the records a view shows, newest first. The view's `owner` limits a member to their own records.
    pub async fn changes(&self, org: &str, module: &str, w: &Wanted) -> ApiResult<Value> {
        let def = self.def_for(org);
        let m = crate::records::module_of(&def, module)?;
        let mut filter = doc! { "orgId": org, "module": &m.id };
        if narrow(&w.view) || w.record.is_some() {
            let mut which = Self::list_filter(m, org, &w.view)?;
            if let Some(id) = &w.record {
                // One record keeps its history while it is deleted.
                let owner = w.view.owner.as_deref();
                let seen = self.get(org, module, id).await?;
                if !seen.is_some_and(|r| Self::owns(m, owner, &r)) {
                    return Err(ApiError::not_found("This record does not exist."));
                }
                which = doc! { "orgId": org, "_id": id };
            }
            let rows: Vec<Document> = self
                .coll(&m.id)
                .find(which)
                .sort(doc! { "updatedAt": -1 })
                .projection(doc! { "_id": 1 })
                .limit(MOST_RECORDS)
                .await?
                .try_collect()
                .await?;
            let ids: Vec<Bson> = rows.iter().filter_map(|d| d.get("_id").cloned()).collect();
            filter.insert("record", doc! { "$in": ids });
        }
        if let Some(a) = w.action.as_deref().filter(|a| !a.is_empty()) {
            if !ACTIONS.contains(&a) {
                return Err(ApiError::bad_request(
                    "action must be created, updated, deleted or restored.",
                ));
            }
            filter.insert("action", a);
        }
        if let Some(f) = w.field.as_deref().filter(|f| !f.is_empty()) {
            filter.insert("fields.field", f);
        }
        if let Some(by) = w.by.as_deref().map(str::trim).filter(|b| !b.is_empty()) {
            let pattern = regex::escape(&by.chars().take(100).collect::<String>());
            let options = "i".to_owned();
            filter.insert("by", Regex { pattern, options });
        }
        let coll = self.db.collection::<Document>(CHANGES);
        let total = coll.count_documents(filter.clone()).await?;
        #[allow(clippy::cast_sign_loss)]
        let rows: Vec<Document> = coll
            .find(filter)
            .sort(doc! { "at": -1, "_id": -1 })
            .skip((w.page.max(1) - 1) * w.page_size as u64)
            .limit(w.page_size)
            .await?
            .try_collect()
            .await?;
        let text = |d: &Document, k: &str| d.get_str(k).unwrap_or_default().to_owned();
        let items: Vec<Value> = rows
            .iter()
            .map(|d| {
                let fields = d.get("fields").cloned().unwrap_or(Bson::Null);
                json!({ "id": text(d, "_id"), "record": text(d, "record"), "title": text(d, "title"), "action": text(d, "action"),
                    "by": text(d, "by"), "at": d.get_datetime("at").ok().map(|t| stamp(*t)), "fields": fields.into_relaxed_extjson() })
            })
            .collect();
        Ok(json!({ "items": items, "total": total, "page": w.page, "pageSize": w.page_size }))
    }
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new().route("/o/{org}/changes/{module}", get(list))
}

/// `GET /o/{org}/changes/{module}`: `q`, `f.<field>` and `deleted` as the list on screen has them, plus `record`,
/// `field`, `action`, `by`, `page` and `pageSize`.
async fn list(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, module)): Path<(String, String)>,
    Query(q): Query<HashMap<String, String>>,
) -> ApiResult<Json<Value>> {
    let (_, _, owner) = s.scoped(&headers, &org, &module).await?;
    let (page, page_size) = page_of(&q)?;
    let mut view = list_query(&q)?;
    view.owner = owner;
    let of = |k: &str| q.get(k).filter(|v| !v.is_empty()).cloned();
    let wanted = Wanted {
        view,
        record: of("record"),
        field: of("field"),
        action: of("action"),
        by: of("by"),
        page,
        page_size,
    };
    Ok(Json(s.records.changes(&org, &module, &wanted).await?))
}
