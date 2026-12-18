//! The organization's content for its live site: published blog posts, newsroom items, solutions and the entries of a
//! site's collections, as lists (searched, filtered, paged) and one at a time; and the schedule that publishes what
//! is due.

use crate::public::{open_org, site_by_key};
use crate::rules::{self, text};
use crate::store;
use axum::Json;
use axum::extract::{Path, Query, State};
use futures::TryStreamExt;
use mongodb::bson::{Bson, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::records::{Actor, RecordView, Records};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;

/// How many items a list answers unless asked, and at most.
const PAGE: usize = 12;
const PAGE_MAX: usize = 50;

/// The public name of an organization's own content and the module that holds it.
fn module_of(kind: &str) -> ApiResult<&'static str> {
    match kind {
        "blog" => Ok("posts"),
        "newsroom" => Ok("press-releases"),
        "solutions" => Ok("solutions"),
        _ => Err(ApiError::not_found("No such content.")),
    }
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ListQuery {
    q: String,
    category: String,
    tag: String,
    /// A solution's audience.
    audience: String,
    /// A newsroom item's kind.
    kind: String,
    page: usize,
    page_size: usize,
}

/// A choice's name as the organization writes it.
fn label(records: &Records, org: &str, module: &str, field: &str, value: &str) -> String {
    records
        .choices(org, module, field)
        .into_iter()
        .find(|(v, _)| v == value)
        .map_or_else(|| value.to_owned(), |(_, l)| l)
}

fn tags(values: &Map<String, Value>) -> Vec<&str> {
    values
        .get("tags")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default()
}

fn summary_of(v: &Map<String, Value>) -> Option<String> {
    text(v, "excerpt").or_else(|| text(v, "summary"))
}

/// An item as the live site shows it; `full` adds the text and the search settings.
fn public_item(records: &Records, org: &str, module: &str, r: &RecordView, full: bool) -> Value {
    let v = &r.values;
    let image = text(v, "imageUrl").or_else(|| text(v, "coverImageUrl"));
    let mut out = json!({
        "id": r.id,
        "title": text(v, "title"),
        "slug": text(v, "slug"),
        "summary": summary_of(v),
        "image": image,
        "publishDate": text(v, "publishDate"),
        "updatedAt": r.updated_at,
        "tags": tags(v),
        "comingSoon": rules::flag(v, "comingSoon"),
    });
    for key in ["author", "outlet", "mediaContact"] {
        if let Some(value) = text(v, key) {
            out[key] = json!(value);
        }
    }
    for key in ["kind", "audience", "category"] {
        if let Some(value) = text(v, key) {
            out[format!("{key}Label")] = json!(label(records, org, module, key, &value));
            out[key] = json!(value);
        }
    }
    if let Some(url) = text(v, "ctaUrl") {
        let name = text(v, "ctaLabel").unwrap_or_else(|| "Read more".into());
        out["button"] = json!({ "label": name, "url": url });
    }
    if let Some(extra) = text(v, "customFields") {
        // One per line, as "Client: Acme".
        let fields: Map<String, Value> = extra
            .lines()
            .filter_map(|l| l.split_once(':'))
            .map(|(k, x)| (k.trim().to_owned(), json!(x.trim())))
            .collect();
        out["fields"] = Value::Object(fields);
    }
    if full {
        out["html"] = json!(rules::body_html(&text(v, "body").unwrap_or_default()));
        out["seo"] = json!({
            "title": text(v, "seoTitle").or_else(|| text(v, "title")),
            "description": text(v, "seoDescription").or_else(|| summary_of(v)),
            "image": text(v, "ogImageUrl").or(image),
            "canonical": text(v, "canonicalUrl"),
            "noindex": rules::flag(v, "noindex"),
        });
    }
    out
}

/// The published records of `module`: solutions in their order, everything else newest first.
async fn published(
    records: &Records,
    org: &str,
    module: &str,
    mut matching: Map<String, Value>,
) -> ApiResult<Vec<RecordView>> {
    matching.insert("status".into(), json!("published"));
    let mut list = records.all(org, module, &matching).await?;
    if module == "solutions" {
        let order = |r: &RecordView| rules::number(&r.values, "sortOrder").unwrap_or(f64::MAX);
        list.sort_by(|a, b| order(a).total_cmp(&order(b)));
    } else {
        let date = |r: &RecordView| text(&r.values, "publishDate").unwrap_or_default();
        list.sort_by(|a, b| {
            date(b)
                .cmp(&date(a))
                .then_with(|| b.created_at.cmp(&a.created_at))
        });
    }
    Ok(list)
}

fn answer_list(
    records: &Records,
    org: &str,
    module: &str,
    list: &[RecordView],
    q: &ListQuery,
) -> Value {
    let mut categories: BTreeMap<String, usize> = BTreeMap::new();
    for c in list.iter().filter_map(|r| text(&r.values, "category")) {
        *categories.entry(c).or_default() += 1;
    }
    let is = |r: &RecordView, key: &str, want: &str| {
        want.trim().is_empty() || text(&r.values, key).as_deref() == Some(want.trim())
    };
    let tag = q.tag.trim();
    let needle = q.q.trim().to_lowercase();
    let says = |t: Option<String>| t.is_some_and(|t| t.to_lowercase().contains(&needle));
    let found: Vec<&RecordView> = list
        .iter()
        .filter(|r| is(r, "category", &q.category))
        .filter(|r| is(r, "audience", &q.audience))
        .filter(|r| is(r, "kind", &q.kind))
        .filter(|r| tag.is_empty() || tags(&r.values).iter().any(|t| t.eq_ignore_ascii_case(tag)))
        .filter(|r| says(text(&r.values, "title")) || says(summary_of(&r.values)))
        .collect();
    let size = if q.page_size == 0 { PAGE } else { q.page_size }.min(PAGE_MAX);
    let page = q.page.max(1);
    let items: Vec<Value> = found
        .iter()
        .skip((page - 1).saturating_mul(size))
        .take(size)
        .map(|r| public_item(records, org, module, r, false))
        .collect();
    let categories: Vec<Value> = categories
        .into_iter()
        .map(|(value, count)| {
            let name = label(records, org, module, "category", &value);
            json!({ "value": value, "label": name, "count": count })
        })
        .collect();
    json!({
        "items": items,
        "total": found.len(),
        "page": page,
        "pageSize": size,
        "categories": categories,
    })
}

/// The first published record at `slug`, as the live site shows it.
async fn answer_one(
    records: &Records,
    org: &str,
    module: &str,
    mut matching: Map<String, Value>,
    slug: &str,
) -> ApiResult<Json<Value>> {
    matching.insert("slug".into(), json!(slug.trim().to_lowercase()));
    let found = published(records, org, module, matching).await?;
    let r = found
        .first()
        .ok_or_else(|| ApiError::not_found("Nothing is published at this address."))?;
    Ok(Json(public_item(records, org, module, r, true)))
}

/// `GET content/{kind}`: the published blog posts, newsroom items or solutions.
pub async fn list(
    State(state): State<AppState>,
    Path((org, kind)): Path<(String, String)>,
    Query(q): Query<ListQuery>,
) -> ApiResult<Json<Value>> {
    let records = &state.records;
    open_org(records, &org).await?;
    let module = module_of(&kind)?;
    let all = published(records, &org, module, Map::new()).await?;
    Ok(Json(answer_list(records, &org, module, &all, &q)))
}

/// `GET content/{kind}/{slug}`: one of them. Solutions of two categories may share a slug: `?category=` picks one.
pub async fn item(
    State(state): State<AppState>,
    Path((org, kind, slug)): Path<(String, String, String)>,
    Query(q): Query<ListQuery>,
) -> ApiResult<Json<Value>> {
    let records = &state.records;
    open_org(records, &org).await?;
    let module = module_of(&kind)?;
    let mut matching = Map::new();
    if !q.category.trim().is_empty() {
        matching.insert("category".into(), json!(q.category.trim()));
    }
    answer_one(records, &org, module, matching, &slug).await
}

/// What the entries of a collection match, when the site publishes it.
async fn collection(
    records: &Records,
    org: &str,
    site: &str,
    collection: &str,
) -> ApiResult<Map<String, Value>> {
    open_org(records, org).await?;
    let site = site_by_key(records, org, site).await?;
    if !rules::publishes(&site.values, collection) {
        return Err(ApiError::not_found("This site has no such collection."));
    }
    let mut matching = Map::new();
    matching.insert("site".into(), json!(site.id));
    matching.insert("collection".into(), json!(collection));
    Ok(matching)
}

/// `GET sites/{site}/collections/{collection}`: the published entries of a collection the site has.
pub async fn entries(
    State(state): State<AppState>,
    Path((org, site, name)): Path<(String, String, String)>,
    Query(q): Query<ListQuery>,
) -> ApiResult<Json<Value>> {
    let records = &state.records;
    let matching = collection(records, &org, &site, &name).await?;
    let all = published(records, &org, "entries", matching).await?;
    Ok(Json(answer_list(records, &org, "entries", &all, &q)))
}

/// `GET sites/{site}/collections/{collection}/{slug}`: one of them.
pub async fn entry(
    State(state): State<AppState>,
    Path((org, site, name, slug)): Path<(String, String, String, String)>,
) -> ApiResult<Json<Value>> {
    let records = &state.records;
    let matching = collection(records, &org, &site, &name).await?;
    answer_one(records, &org, "entries", matching, &slug).await
}

/// Publishes every scheduled post, entry and press release whose time has come. Someone saving the same record at that
/// moment wins; the next run looks again.
pub async fn publish_due(records: &Records) -> Result<(), String> {
    let now = rules::now_rfc3339();
    let open = portal_engine::schedule::orgs(records).await?;
    for module in store::SCHEDULED {
        let due: Vec<Document> = records
            .coll(module)
            .find(doc! {
                "orgId": { "$in": &open },
                "deletedAt": Bson::Null,
                "values.status": "scheduled",
                "values.publishAt": { "$lte": &now },
            })
            .sort(doc! { "values.publishAt": 1 })
            .limit(500)
            .await
            .map_err(|e| e.to_string())?
            .try_collect()
            .await
            .map_err(|e| e.to_string())?;
        for d in &due {
            let org = d.get_str("orgId").unwrap_or_default();
            let r = RecordView::from_doc(d);
            let mut values = r.values.clone();
            values.insert("status".into(), json!("published"));
            // As the person who scheduled it: it is their publish, later.
            let by = Actor::person(&r.updated_by);
            // One record that cannot be saved must not hold back the others.
            if let Err(e) = records
                .update(org, module, &r.id, &values, r.version, &by)
                .await
            {
                eprintln!(
                    "website: publishing {module} {} failed: {}",
                    r.id, e.message
                );
            }
        }
    }
    Ok(())
}
