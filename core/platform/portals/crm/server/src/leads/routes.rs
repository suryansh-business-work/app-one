//! The lead routes under `/api/o/{org}/crm/…`: the leads list, the lead form (create, edit, delete), the status
//! (forward only), the live duplicate check, recalculating every score, email statuses for the badges, the city
//! list, the AI stage suggestion and one-field dynamic field changes. Members of the organization work leads;
//! settings need an owner or admin.

use crate::leads::model::Contact;
use crate::leads::service::{self, Near};
use crate::leads::table::{Filter, Query};
use crate::leads::{RESCORE_JOB, settings};
use crate::rules::CustomField;
use axum::Json;
use axum::Router;
use axum::extract::{Path, Query as Params, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post, put};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::jobs::NewJob;
use serde::Deserialize;
use serde_json::{Map, Value, json};

type Res = ApiResult<Json<Value>>;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/crm/leads", get(list).post(create))
        .route("/o/{org}/crm/leads/meta", get(meta))
        .route("/o/{org}/crm/leads/duplicates", post(duplicates))
        .route("/o/{org}/crm/leads/rescore", post(rescore))
        .route(
            "/o/{org}/crm/leads/{id}/form",
            get(form).put(update).delete(remove),
        )
        .route(
            "/o/{org}/crm/leads/{id}/status",
            get(status).post(set_status),
        )
        .route("/o/{org}/crm/email-statuses", post(email_statuses))
        .route("/o/{org}/crm/places", get(places))
        .route("/o/{org}/crm/settings/stages/suggest", post(suggest))
        .route("/o/{org}/crm/settings/fields/reorder", post(reorder_fields))
        .route(
            "/o/{org}/crm/settings/fields/{key}",
            put(save_field).delete(delete_field),
        )
}

struct Who {
    email: String,
    manager: bool,
}

async fn who(state: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<Who> {
    let (user, access) = state.org(headers, org).await?;
    Ok(Who {
        manager: user.admin || matches!(access.role.as_str(), "owner" | "admin"),
        email: user.email,
    })
}

async fn manager(state: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<Who> {
    let w = who(state, headers, org).await?;
    if !w.manager {
        return Err(ApiError::forbidden(
            "Only the organization's owners and admins can change CRM settings.",
        ));
    }
    Ok(w)
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ListParams {
    #[serde(default)]
    q: String,
    #[serde(default)]
    page: Option<usize>,
    #[serde(default)]
    page_size: Option<usize>,
    #[serde(default)]
    sort: Option<String>,
    #[serde(default)]
    dir: Option<String>,
    /// The column filters as JSON (`[{ field, op, value?, values? }]`).
    #[serde(default)]
    filters: Option<String>,
    #[serde(default)]
    lat: Option<f64>,
    #[serde(default)]
    lng: Option<f64>,
    #[serde(default)]
    radius_km: Option<f64>,
}

async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Params(p): Params<ListParams>,
) -> Res {
    who(&state, &headers, &org).await?;
    let filters: Vec<Filter> = match p.filters.as_deref().filter(|f| !f.trim().is_empty()) {
        Some(f) => serde_json::from_str(f)
            .map_err(|_| ApiError::bad_request("filters must be a JSON list of column filters."))?,
        None => Vec::new(),
    };
    let q = Query {
        q: p.q,
        page: p.page.unwrap_or(1),
        page_size: p.page_size.unwrap_or(25),
        sort: p.sort,
        dir: p.dir,
        filters,
    };
    let near = match (p.lat, p.lng) {
        (Some(lat), Some(lng)) => Some(Near {
            lat,
            lng,
            radius_km: p.radius_km.unwrap_or(5.0),
        }),
        _ => None,
    };
    Ok(Json(service::table(&state.records, &org, &q, near).await?))
}

async fn meta(State(state): State<AppState>, headers: HeaderMap, Path(org): Path<String>) -> Res {
    let w = who(&state, &headers, &org).await?;
    let mut v = service::form_meta(&state.records, &org, None).await?;
    v["canManage"] = json!(w.manager);
    Ok(Json(v))
}

async fn form(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    let mut v = service::form_meta(&state.records, &org, Some(&id)).await?;
    v["canManage"] = json!(w.manager);
    Ok(Json(v))
}

#[derive(Deserialize)]
struct LeadBody {
    values: Map<String, Value>,
    #[serde(default)]
    version: Option<i64>,
}

async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<LeadBody>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let w = who(&state, &headers, &org).await?;
    let saved = service::create(&state.records, &org, &b.values, &w.email).await?;
    Ok((StatusCode::CREATED, Json(json!({ "lead": saved.json() }))))
}

async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(b): Json<LeadBody>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    let saved = service::update(&state.records, &org, &id, &b.values, b.version, &w.email).await?;
    Ok(Json(json!({ "lead": saved.json() })))
}

#[derive(Deserialize)]
struct VersionParam {
    #[serde(default)]
    version: Option<i64>,
}

async fn remove(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Params(p): Params<VersionParam>,
) -> ApiResult<StatusCode> {
    let w = who(&state, &headers, &org).await?;
    service::delete(&state.records, &org, &id, p.version, &w.email).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn status(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> Res {
    who(&state, &headers, &org).await?;
    Ok(Json(service::status(&state.records, &org, &id).await?))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StatusBody {
    #[serde(default)]
    stage: String,
    #[serde(default)]
    version: Option<i64>,
    #[serde(default)]
    lost_reason: Option<String>,
}

async fn set_status(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(b): Json<StatusBody>,
) -> Res {
    let w = who(&state, &headers, &org).await?;
    let (saved, view) = service::set_status(
        &state.records,
        &org,
        &id,
        &b.stage,
        b.version,
        b.lost_reason.as_deref(),
        &w.email,
    )
    .await?;
    Ok(Json(json!({ "lead": saved.json(), "status": view })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DupBody {
    #[serde(default)]
    contacts: Vec<Contact>,
    #[serde(default)]
    website: String,
    #[serde(default)]
    exclude: Option<String>,
}

async fn duplicates(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<DupBody>,
) -> Res {
    who(&state, &headers, &org).await?;
    let items = service::duplicates_check(
        &state.records,
        &org,
        &b.contacts,
        &b.website,
        b.exclude.as_deref(),
    )
    .await?;
    Ok(Json(json!({ "items": items })))
}

async fn rescore(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let w = who(&state, &headers, &org).await?;
    let job = state
        .records
        .jobs()
        .start(
            &org,
            NewJob::new(RESCORE_JOB, "Recalculate lead quality scores", &w.email).url("/leads"),
        )
        .await?;
    Ok((StatusCode::CREATED, Json(json!(job))))
}

#[derive(Deserialize)]
struct EmailsBody {
    emails: Vec<String>,
}

async fn email_statuses(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<EmailsBody>,
) -> Res {
    who(&state, &headers, &org).await?;
    let statuses = service::email_statuses(&state.records, &org, &b.emails).await?;
    Ok(Json(json!({ "statuses": statuses })))
}

async fn places(State(state): State<AppState>, headers: HeaderMap, Path(org): Path<String>) -> Res {
    who(&state, &headers, &org).await?;
    let items: Vec<Value> = crate::leads::places::CITIES
        .iter()
        .map(|(name, lat, lng)| json!({ "name": name, "lat": lat, "lng": lng }))
        .collect();
    Ok(Json(json!({ "items": items })))
}

#[derive(Deserialize)]
struct SuggestBody {
    #[serde(default)]
    goal: String,
}

async fn suggest(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<SuggestBody>,
) -> Res {
    let w = manager(&state, &headers, &org).await?;
    Ok(Json(
        settings::suggest_stages(&state.records, &org, &b.goal, &w.email).await?,
    ))
}

#[derive(Deserialize)]
struct ReorderBody {
    keys: Vec<String>,
}

async fn reorder_fields(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<ReorderBody>,
) -> Res {
    let w = manager(&state, &headers, &org).await?;
    let fields = settings::reorder_fields(&state.records, &org, &b.keys, &w.email).await?;
    let (_, revision) = crate::store::fields_of(&state.records.db, &org).await?;
    Ok(Json(json!({ "fields": fields, "revision": revision })))
}

async fn save_field(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, key)): Path<(String, String)>,
    Json(mut field): Json<CustomField>,
) -> Res {
    let w = manager(&state, &headers, &org).await?;
    field.key = if key == "new" { String::new() } else { key };
    let saved = settings::save_field(&state.records, &org, field, &w.email).await?;
    let (_, revision) = crate::store::fields_of(&state.records.db, &org).await?;
    Ok(Json(json!({ "field": saved, "revision": revision })))
}

async fn delete_field(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, key)): Path<(String, String)>,
) -> ApiResult<StatusCode> {
    let w = manager(&state, &headers, &org).await?;
    settings::delete_field(&state.records, &org, &key, &w.email).await?;
    Ok(StatusCode::NO_CONTENT)
}
