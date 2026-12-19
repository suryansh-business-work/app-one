//! `/api/o/{org}/crm/call-prompts…`, `/services-offered…` and `/option-lists…`. Every member with CRM access
//! works on them.

use super::options::{self, ListChange, NewList, OptionInput};
use super::services::{self, NewServices, ServiceChange, ServiceFilter};
use super::{call_prompts, table::TableQuery};
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use portal_engine::error::ApiResult;
use portal_engine::http::AppState;
use serde::Deserialize;
use serde_json::{Value, json};

type Res = ApiResult<Json<Value>>;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/crm/call-prompts/table", post(prompt_table))
        .route(
            "/o/{org}/crm/call-prompts/{id}/context",
            get(prompt_context),
        )
        .route(
            "/o/{org}/crm/services-offered",
            get(service_list).post(service_create),
        )
        .route("/o/{org}/crm/services-offered/table", post(service_table))
        .route("/o/{org}/crm/services-offered/groups", get(service_groups))
        .route(
            "/o/{org}/crm/services-offered/titles/{lead_type}",
            get(service_titles),
        )
        .route(
            "/o/{org}/crm/services-offered/{id}",
            put(service_update).delete(service_delete),
        )
        .route("/o/{org}/crm/option-lists", get(lists).post(list_create))
        .route(
            "/o/{org}/crm/option-lists/{key}",
            get(list_read).put(list_update).delete(list_delete),
        )
        .route(
            "/o/{org}/crm/option-lists/{key}/values",
            get(values).post(value_create),
        )
        .route(
            "/o/{org}/crm/option-lists/{key}/values/table",
            post(value_table),
        )
        .route("/o/{org}/crm/option-lists/{key}/names", get(names))
        .route("/o/{org}/crm/option-lists/{key}/seed", post(seed))
        .route(
            "/o/{org}/crm/option-lists/{key}/values/{id}",
            put(value_update).delete(value_delete),
        )
}

/// The signed-in member's email (any member with CRM access).
async fn who(state: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<String> {
    let (user, _) = state.org(headers, org).await?;
    Ok(user.email)
}

// ---- Call prompts ----

async fn prompt_table(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(q): Json<TableQuery>,
) -> Res {
    who(&state, &headers, &org).await?;
    Ok(Json(call_prompts::table(&state.records, &org, &q).await?))
}

async fn prompt_context(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> Res {
    who(&state, &headers, &org).await?;
    Ok(Json(
        call_prompts::context(&state.records, &org, &id).await?,
    ))
}

// ---- Services offered ----

async fn service_table(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(q): Json<TableQuery>,
) -> Res {
    who(&state, &headers, &org).await?;
    Ok(Json(services::table(&state.records, &org, &q).await?))
}

async fn service_list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(f): Query<ServiceFilter>,
) -> Res {
    who(&state, &headers, &org).await?;
    Ok(Json(
        json!({ "items": services::list(&state.records, &org, &f).await? }),
    ))
}

async fn service_groups(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> Res {
    who(&state, &headers, &org).await?;
    Ok(Json(services::groups(&state.records, &org).await?))
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct GroupQuery {
    group: Option<String>,
}

/// The active titles a lead form of this type offers (the lead form's "services" picker).
async fn service_titles(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, lead_type)): Path<(String, String)>,
    Query(q): Query<GroupQuery>,
) -> Res {
    who(&state, &headers, &org).await?;
    services::check_lead_type(&state.records, &org, &lead_type)?;
    let titles = services::titles_for(&state.records, &org, &lead_type, q.group).await?;
    Ok(Json(json!({ "titles": titles })))
}

async fn service_create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<NewServices>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let by = who(&state, &headers, &org).await?;
    let out = services::create_many(&state.records, &org, &input, &by).await?;
    Ok((StatusCode::CREATED, Json(out)))
}

async fn service_update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(change): Json<ServiceChange>,
) -> Res {
    let by = who(&state, &headers, &org).await?;
    Ok(Json(
        services::update(&state.records, &org, &id, &change, &by).await?,
    ))
}

async fn service_delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<StatusCode> {
    let by = who(&state, &headers, &org).await?;
    services::remove(&state.records, &org, &id, &by).await?;
    Ok(StatusCode::NO_CONTENT)
}

// ---- Option lists ----

async fn lists(State(state): State<AppState>, headers: HeaderMap, Path(org): Path<String>) -> Res {
    who(&state, &headers, &org).await?;
    Ok(Json(
        json!({ "items": options::lists(&state.records, &org).await? }),
    ))
}

async fn list_read(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, key)): Path<(String, String)>,
) -> Res {
    who(&state, &headers, &org).await?;
    Ok(Json(options::list_row(
        &options::list(&state.records, &org, &key).await?,
    )))
}

async fn list_create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<NewList>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let by = who(&state, &headers, &org).await?;
    let out = options::create_list(&state.records, &org, &input, &by).await?;
    Ok((StatusCode::CREATED, Json(out)))
}

async fn list_update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, key)): Path<(String, String)>,
    Json(change): Json<ListChange>,
) -> Res {
    let by = who(&state, &headers, &org).await?;
    Ok(Json(
        options::update_list(&state.records, &org, &key, &change, &by).await?,
    ))
}

async fn list_delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, key)): Path<(String, String)>,
) -> ApiResult<StatusCode> {
    let by = who(&state, &headers, &org).await?;
    options::delete_list(&state.records, &org, &key, &by).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct ValuesQuery {
    /// `1`: the inactive entries too, with how many leads have each (the editor); otherwise only active ones.
    inactive: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct DeleteQuery {
    /// The entry (by name) that the leads with the deleted one get instead.
    move_to: Option<String>,
}

async fn values(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, key)): Path<(String, String)>,
    Query(q): Query<ValuesQuery>,
) -> Res {
    who(&state, &headers, &org).await?;
    let items = if matches!(q.inactive.as_deref(), Some("1" | "true")) {
        options::values_in_use(&state.records, &org, &key).await?
    } else {
        options::values(&state.records, &org, &key, false).await?
    };
    Ok(Json(json!({ "items": items })))
}

async fn value_table(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, key)): Path<(String, String)>,
    Json(q): Json<TableQuery>,
) -> Res {
    who(&state, &headers, &org).await?;
    Ok(Json(options::table(&state.records, &org, &key, &q).await?))
}

async fn names(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, key)): Path<(String, String)>,
) -> Res {
    who(&state, &headers, &org).await?;
    Ok(Json(
        json!({ "names": options::names(&state.records, &org, &key).await? }),
    ))
}

#[derive(Deserialize)]
struct SeedBody {
    names: Vec<String>,
}

async fn seed(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, key)): Path<(String, String)>,
    Json(body): Json<SeedBody>,
) -> Res {
    let by = who(&state, &headers, &org).await?;
    let added = options::seed_list(&state.records, &org, &key, &body.names, &by).await?;
    Ok(Json(json!({ "added": added })))
}

async fn value_create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, key)): Path<(String, String)>,
    Json(input): Json<OptionInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let by = who(&state, &headers, &org).await?;
    let out = options::create_value(&state.records, &org, &key, &input, &by).await?;
    Ok((StatusCode::CREATED, Json(out)))
}

async fn value_update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, key, id)): Path<(String, String, String)>,
    Json(input): Json<OptionInput>,
) -> Res {
    let by = who(&state, &headers, &org).await?;
    Ok(Json(
        options::update_value(&state.records, &org, &key, &id, &input, &by).await?,
    ))
}

async fn value_delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, key, id)): Path<(String, String, String)>,
    Query(q): Query<DeleteQuery>,
) -> ApiResult<Response> {
    let by = who(&state, &headers, &org).await?;
    let to = q.move_to.as_deref();
    let job = options::delete_value(&state.records, &org, &key, &id, to, &by).await?;
    Ok(if job.is_null() {
        StatusCode::NO_CONTENT.into_response()
    } else {
        Json(json!({ "job": job })).into_response()
    })
}
