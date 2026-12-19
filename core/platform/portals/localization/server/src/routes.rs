//! The portal's own routes, under `/api/o/{org}/l10n`. Every member reads, translates and asks the AI; what they write
//! waits for approval. Owners and admins approve, change the languages, rename words and publish.

use crate::Localization;
use crate::catalog::{Catalog, SHARED};
use crate::check::{self, Rename};
use crate::languages::{self, Choice, Settings};
use crate::publish::{self, Published};
use crate::store::{self, Change, Coverage, Query, Row, Saved, Wording};
use crate::translate::{self, Order};
use axum::body::Body;
use axum::extract::{Path, Query as Params, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::Response;
use axum::routing::{get, post, put};
use axum::{Extension, Json, Router};
use futures::TryStreamExt;
use mongodb::bson::{Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::{AppState, limited};
use portal_engine::i18n::{PEOPLE, SOURCE};
use portal_engine::jobs::Job;
use portal_engine::records::Records;
use portal_engine::{sheets, tenancy};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

type Ext = Extension<Arc<Localization>>;
type Answer = ApiResult<Json<Value>>;

pub fn router(ext: Arc<Localization>) -> Router<AppState> {
    let routes = Router::new()
        .route("/languages", get(read_languages).put(save_languages))
        .route("/texts", get(read_texts))
        .route("/texts/review", post(review))
        .route("/texts/{id}", get(read_text))
        .route("/texts/{id}/history", get(history))
        .route("/texts/{id}/{language}", put(save).delete(remove))
        .route("/translate", post(start))
        .route("/rename", post(rename))
        .route("/rename/preview", post(preview))
        .route("/export", get(export))
        .route("/import", post(import))
        .route("/publish", post(publish_now))
        .layer(Extension(ext));
    Router::new().nest("/o/{org}/l10n", routes)
}

/// Who asks, and may they approve and change the languages?
pub struct Who {
    pub email: String,
    pub manages: bool,
}

impl Who {
    pub fn managing(&self) -> ApiResult<()> {
        if self.manages {
            return Ok(());
        }
        Err(ApiError::forbidden(
            "Only an owner or admin of this organization can do this.",
        ))
    }
}

async fn who(s: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<Who> {
    let (user, access) = s.org(headers, org).await?;
    Ok(Who {
        manages: !limited(&user, &access),
        email: user.email,
    })
}

// ---- What the routes and the MCP tools do ----

/// The languages with how far each one is, in all and per portal, and what can be added.
pub async fn overview(ext: &Localization, records: &Records, org: &str) -> ApiResult<Value> {
    let settings = languages::load(records, org).await?;
    let catalog = ext.catalog.get(records, org).await?;
    let wording = Wording::load(records, org).await?;
    let mut all = Vec::new();
    let mut per_portal: BTreeMap<&str, serde_json::Map<String, Value>> = BTreeMap::new();
    let people = people(records, org, &settings).await?;
    for l in &settings.choice.languages {
        let code = &l.language.code;
        let mut row = json!(l);
        row["people"] = json!(people.get(code).copied().unwrap_or(0));
        if code != SOURCE {
            let rows = store::of_locale(records, org, code).await?;
            let known = store::everywhere(&rows);
            let mut total = Coverage::default();
            let mut parts: HashMap<&str, Coverage> = HashMap::new();
            for e in &catalog.entries {
                let state = known
                    .get(e.id.as_str())
                    .map_or(store::MISSING, |t| t.state_now(e, &wording));
                if store::covered(&settings, e) {
                    total.add(state);
                }
                for p in e.portals() {
                    parts.entry(p).or_default().add(state);
                }
            }
            row["coverage"] = json!(total);
            for (portal, coverage) in parts {
                per_portal
                    .entry(portal_of(&catalog, portal))
                    .or_default()
                    .insert(code.clone(), json!(coverage));
            }
        }
        all.push(row);
    }
    let portals: Vec<Value> = catalog
        .portals
        .iter()
        .map(|p| {
            json!({
                "id": p.id, "name": p.name, "texts": p.texts, "on": p.id == SHARED || settings.covers(&p.id),
                "coverage": per_portal.get(p.id.as_str()),
            })
        })
        .collect();
    Ok(json!({
        "default": settings.choice.default, "autoPublish": settings.choice.auto_publish,
        "autoTranslate": settings.choice.auto_translate, "chosenPortals": settings.choice.portals,
        "version": settings.version, "unpublished": settings.unpublished,
        "languages": all, "portals": portals,
    }))
}

/// The id as the catalog keeps it.
fn portal_of<'a>(catalog: &'a Catalog, id: &str) -> &'a str {
    catalog
        .portals
        .iter()
        .find(|p| p.id == id)
        .map_or(SHARED, |p| p.id.as_str())
}

/// How many members of the organization read in each language.
async fn people(
    records: &Records,
    org: &str,
    settings: &Settings,
) -> ApiResult<HashMap<String, usize>> {
    let members = tenancy::members(&records.db, org).await?;
    let emails: Vec<String> = members.iter().map(|m| m.email.to_lowercase()).collect();
    let rows: Vec<Document> = records
        .db
        .collection::<Document>(PEOPLE)
        .find(doc! { "_id": { "$in": &emails } })
        .await?
        .try_collect()
        .await?;
    let chosen: HashMap<&str, &str> = rows
        .iter()
        .filter_map(|r| Some((r.get_str("_id").ok()?, r.get_str("language").ok()?)))
        .collect();
    let mut out = HashMap::new();
    for e in &emails {
        let own = chosen
            .get(e.as_str())
            .filter(|c| settings.on().iter().any(|l| l.code == **c));
        let code = own.map_or(settings.choice.default.as_str(), |c| *c);
        *out.entry(code.to_owned()).or_default() += 1;
    }
    Ok(out)
}

pub async fn change_languages(
    ext: &Localization,
    records: &Records,
    org: &str,
    by: &str,
    choice: Choice,
    version: i64,
) -> ApiResult<Value> {
    let catalog = ext.catalog.get(records, org).await?;
    let saved = languages::save(records, org, by, choice, version, &catalog.portal_ids()).await?;
    publish::tell_languages(records, org, &saved).await?;
    overview(ext, records, org).await
}

/// What a person sends for a text.
#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SaveInput {
    /// The translation, or its plural forms ({"one": "…", "other": "…"}) for a text that counts something.
    #[schemars(with = "Value")]
    pub value: Value,
    /// Only for one portal, module or field the text stands in (crm, crm/leads, crm/leads.stage); left out:
    /// everywhere.
    #[serde(default)]
    pub place: String,
    /// Approve it right away (owners and admins).
    #[serde(default)]
    pub approve: bool,
    /// The version that was read; left out: the newest is replaced.
    #[serde(default)]
    pub version: Option<i64>,
}

pub async fn save_text(
    ext: &Localization,
    records: &Records,
    org: &str,
    who: &Who,
    id: &str,
    language: &str,
    input: SaveInput,
) -> ApiResult<Value> {
    if input.approve {
        who.managing()?;
    }
    let settings = languages::load(records, org).await?;
    if language != SOURCE && settings.language(language).is_none() {
        return Err(ApiError::not_found("Add this language first."));
    }
    let catalog = ext.catalog.get(records, org).await?;
    let entry = catalog.known(id)?;
    let wording = Wording::load(records, org).await?;
    let terms = store::terms(records, org, language).await?;
    let warnings = if language == SOURCE {
        Vec::new()
    } else {
        store::warnings(&terms, wording.of(entry), &input.value)
    };
    let change = Change {
        locale: language,
        entry,
        place: input.place.trim(),
        value: input.value,
        origin: "person",
        approve: input.approve,
        version: input.version,
    };
    let saved = store::save(records, org, &who.email, &wording, change).await?;
    Ok(json!({ "translation": saved.translation(), "warnings": warnings }))
}

/// The texts to approve or send back: named, or all that match a search.
#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase", default)]
pub struct ReviewInput {
    /// The language's code.
    pub language: String,
    /// The texts' ids, at most 500.
    pub ids: Vec<String>,
    /// Instead of ids: every waiting text of this portal (an id such as crm, or `all`).
    pub all_of: String,
    /// true approves them; false sends them back.
    pub approve: bool,
}

pub async fn review_texts(
    ext: &Localization,
    records: &Records,
    org: &str,
    by: &str,
    input: &ReviewInput,
) -> ApiResult<usize> {
    let catalog = ext.catalog.get(records, org).await?;
    let ids = if input.all_of.is_empty() {
        if input.ids.is_empty() || input.ids.len() > store::BULK_MAX {
            return Err(ApiError::bad_request(format!(
                "Choose 1 to {} texts.",
                store::BULK_MAX
            )));
        }
        input.ids.clone()
    } else {
        let settings = languages::load(records, org).await?;
        let query = Query {
            language: input.language.clone(),
            portal: if input.all_of == "all" {
                String::new()
            } else {
                input.all_of.clone()
            },
            state: store::REVIEW.into(),
            ..Query::default()
        };
        let (found, ..) = store::search(records, org, &catalog, &settings, &query).await?;
        found.iter().map(|f| f.entry.id.clone()).collect()
    };
    store::review(
        records,
        org,
        by,
        &catalog,
        &input.language,
        &ids,
        input.approve,
    )
    .await
}

/// One word for another in every English text.
#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase", default)]
pub struct RenameInput {
    /// The word in use, for one: Lead.
    pub from: String,
    /// The organization's own word, for one: Enquiry.
    pub to: String,
    /// The plurals, when they are not the usual ones.
    pub from_many: String,
    pub to_many: String,
    /// Only in this portal's texts; empty: everywhere.
    pub portal: String,
    /// Only these texts (ids from the preview); empty: all of them.
    pub ids: Vec<String>,
}

/// The texts a renaming changes: how they read now and then.
async fn renamed(
    ext: &Localization,
    records: &Records,
    org: &str,
    input: &RenameInput,
) -> ApiResult<(Rename, Vec<(Arc<crate::catalog::Entry>, Value, Value)>)> {
    let words = Rename::new(&input.from, &input.to, &input.from_many, &input.to_many)
        .map_err(ApiError::bad_request)?;
    let catalog = ext.catalog.get(records, org).await?;
    let rows = store::of_locale(records, org, SOURCE).await?;
    let known = store::everywhere(&rows);
    let mut out = Vec::new();
    for e in &catalog.entries {
        let wanted = (input.portal.is_empty() || e.in_portal(&input.portal))
            && (input.ids.is_empty() || input.ids.contains(&e.id));
        if !wanted {
            continue;
        }
        let now = known
            .get(e.id.as_str())
            .and_then(|t| t.live.clone())
            .unwrap_or_else(|| match &e.one {
                Some(one) => json!({ "one": one, "other": e.text }),
                None => json!(e.text),
            });
        if let Some(new) = words.apply_value(&now) {
            out.push((e.clone(), now, new));
        }
    }
    Ok((words, out))
}

pub async fn preview_rename(
    ext: &Localization,
    records: &Records,
    org: &str,
    input: &RenameInput,
) -> ApiResult<Value> {
    let (words, found) = renamed(ext, records, org, input).await?;
    let items: Vec<Value> = found
        .iter()
        .map(|(e, now, new)| {
            json!({ "id": e.id, "now": check::reads(now), "then": check::reads(new), "portals": e.portals() })
        })
        .collect();
    Ok(json!({ "fromMany": words.from_many, "toMany": words.to_many, "items": items }))
}

/// Changes the word in the organization's own wording, approved. How many texts.
pub async fn apply_rename(
    ext: &Localization,
    records: &Records,
    org: &str,
    by: &str,
    input: &RenameInput,
) -> ApiResult<usize> {
    let (_, found) = renamed(ext, records, org, input).await?;
    let wording = Wording::default();
    let mut done = 0;
    for (entry, _, value) in found {
        let change = Change {
            locale: SOURCE,
            entry: &entry,
            place: "",
            value,
            origin: "rename",
            approve: true,
            version: None,
        };
        if let Saved::Done(_) = store::save(records, org, by, &wording, change).await? {
            done += 1;
        }
    }
    Ok(done)
}

// ---- HTTP ----

async fn read_languages(
    State(s): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> Answer {
    let who = who(&s, &headers, &org).await?;
    let mut all = overview(&ext, &s.records, &org).await?;
    all["known"] = json!(languages::known());
    all["manages"] = json!(who.manages);
    Ok(Json(all))
}

#[derive(Deserialize)]
struct LanguagesInput {
    #[serde(flatten)]
    choice: Choice,
    version: i64,
}

async fn save_languages(
    State(s): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<LanguagesInput>,
) -> Answer {
    let who = who(&s, &headers, &org).await?;
    who.managing()?;
    let mut all = change_languages(
        &ext,
        &s.records,
        &org,
        &who.email,
        input.choice,
        input.version,
    )
    .await?;
    all["known"] = json!(languages::known());
    all["manages"] = json!(true);
    Ok(Json(all))
}

async fn read_texts(
    State(s): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path(org): Path<String>,
    Params(query): Params<Query>,
) -> Answer {
    who(&s, &headers, &org).await?;
    let settings = languages::load(&s.records, &org).await?;
    let catalog = ext.catalog.get(&s.records, &org).await?;
    store::page(&s.records, &org, &catalog, &settings, &query)
        .await
        .map(Json)
}

async fn read_text(
    State(s): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> Answer {
    who(&s, &headers, &org).await?;
    let settings = languages::load(&s.records, &org).await?;
    let catalog = ext.catalog.get(&s.records, &org).await?;
    store::one(&s.records, &org, &catalog, &settings, &id)
        .await
        .map(Json)
}

async fn history(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Params(q): Params<HashMap<String, String>>,
) -> Answer {
    who(&s, &headers, &org).await?;
    let language = q.get("language").map(String::as_str);
    let items = store::history_of(&s.records, &org, &id, language).await?;
    Ok(Json(json!({ "items": items })))
}

async fn save(
    State(s): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path((org, id, language)): Path<(String, String, String)>,
    Json(input): Json<SaveInput>,
) -> Answer {
    let who = who(&s, &headers, &org).await?;
    save_text(&ext, &s.records, &org, &who, &id, &language, input)
        .await
        .map(Json)
}

async fn remove(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, id, language)): Path<(String, String, String)>,
    Params(q): Params<HashMap<String, String>>,
) -> ApiResult<StatusCode> {
    let who = who(&s, &headers, &org).await?;
    who.managing()?;
    let place = q.get("place").map_or("", String::as_str);
    store::remove(&s.records, &org, &who.email, &language, &id, place).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn review(
    State(s): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<ReviewInput>,
) -> Answer {
    let who = who(&s, &headers, &org).await?;
    who.managing()?;
    let changed = review_texts(&ext, &s.records, &org, &who.email, &input).await?;
    Ok(Json(json!({ "changed": changed })))
}

async fn start(
    State(s): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(order): Json<Order>,
) -> ApiResult<(StatusCode, Json<Job>)> {
    let who = who(&s, &headers, &org).await?;
    let job = translate::start(&ext, &s.records, &org, &who.email, &order).await?;
    Ok((
        StatusCode::CREATED,
        Json(job.for_viewer(&who.email, who.manages)),
    ))
}

async fn preview(
    State(s): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<RenameInput>,
) -> Answer {
    who(&s, &headers, &org).await?;
    preview_rename(&ext, &s.records, &org, &input)
        .await
        .map(Json)
}

async fn rename(
    State(s): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<RenameInput>,
) -> Answer {
    let who = who(&s, &headers, &org).await?;
    who.managing()?;
    let changed = apply_rename(&ext, &s.records, &org, &who.email, &input).await?;
    Ok(Json(json!({ "changed": changed })))
}

#[derive(Deserialize)]
struct ImportInput {
    language: String,
    rows: Vec<Row>,
    #[serde(default)]
    approve: bool,
}

async fn import(
    State(s): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<ImportInput>,
) -> Answer {
    let who = who(&s, &headers, &org).await?;
    if input.approve {
        who.managing()?;
    }
    if input.rows.len() > store::BULK_MAX {
        return Err(ApiError::bad_request(format!(
            "Send at most {} rows at a time.",
            store::BULK_MAX
        )));
    }
    let settings = languages::load(&s.records, &org).await?;
    if input.language != SOURCE && settings.language(&input.language).is_none() {
        return Err(ApiError::not_found("Add this language first."));
    }
    let catalog = ext.catalog.get(&s.records, &org).await?;
    store::import(
        &s.records,
        &org,
        &who.email,
        &catalog,
        &input.language,
        &input.rows,
        input.approve,
    )
    .await
    .map(Json)
}

const COLUMNS: [&str; 12] = [
    "id",
    "portals",
    "english",
    "english (one)",
    "your wording",
    "translation",
    "zero",
    "one",
    "two",
    "few",
    "many",
    "state",
];

/// The texts of a search as a file people can translate in and import again.
async fn export(
    State(s): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path(org): Path<String>,
    Params(q): Params<HashMap<String, String>>,
) -> ApiResult<Response> {
    who(&s, &headers, &org).await?;
    let of = |k: &str| q.get(k).cloned().unwrap_or_default();
    let query = Query {
        language: of("language"),
        portal: of("portal"),
        state: of("state"),
        kind: of("kind"),
        q: of("q"),
        ..Query::default()
    };
    let settings = languages::load(&s.records, &org).await?;
    let catalog = ext.catalog.get(&s.records, &org).await?;
    let (found, _, wording) = store::search(&s.records, &org, &catalog, &settings, &query).await?;
    let name = |ending: &str| format!("texts-{}.{ending}", query.language);
    let (kind, file, bytes) = match of("format").as_str() {
        "csv" | "" => {
            let rows: Vec<Vec<Value>> = found
                .iter()
                .map(|f| {
                    let value = f.translation.as_ref().map(|t| &t.value);
                    let form =
                        |k: &str| value.and_then(|v| v.get(k)).cloned().unwrap_or(Value::Null);
                    let e = &f.entry;
                    let mut row = vec![
                        json!(e.id),
                        json!(e.portals().join(", ")),
                        json!(e.text),
                        json!(e.one),
                        json!(wording.of(e)),
                        json!(value.map(check::reads)),
                    ];
                    row.extend(check::FORMS[..5].iter().map(|k| form(k)));
                    row.push(json!(f.state));
                    row
                })
                .collect();
            let bytes = sheets::write_csv(&COLUMNS, &rows).map_err(|e| ApiError::internal(&e))?;
            ("text/csv; charset=utf-8", name("csv"), bytes)
        }
        "json" => {
            let texts: Vec<Value> = found
                .iter()
                .map(|f| {
                    let value = f.translation.as_ref().map(|t| &t.value);
                    json!({ "id": f.entry.id, "english": f.entry.text, "one": f.entry.one, "value": value, "state": f.state })
                })
                .collect();
            let body = json!({ "language": query.language, "texts": texts });
            let bytes = serde_json::to_vec_pretty(&body).map_err(|e| ApiError::internal(&e))?;
            ("application/json", name("json"), bytes)
        }
        _ => return Err(ApiError::bad_request("format must be csv or json.")),
    };
    Response::builder()
        .header(header::CONTENT_TYPE, kind)
        .header(
            header::CONTENT_DISPOSITION,
            format!("attachment; filename=\"{file}\""),
        )
        .body(Body::from(bytes))
        .map_err(|e| ApiError::internal(&e))
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct PublishInput {
    note: String,
}

async fn publish_now(
    State(s): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<PublishInput>,
) -> ApiResult<Json<Published>> {
    let who = who(&s, &headers, &org).await?;
    who.managing()?;
    if input.note.chars().count() > 500 {
        return Err(ApiError::bad_request(
            "Use a note of at most 500 characters.",
        ));
    }
    publish::publish(&ext, &s.records, &org, &who.email, &input.note, false)
        .await
        .map(Json)
}
