//! The routes over the logs, the composer, the dashboards, the sending rules, the notices and the ready-made
//! templates. Every one needs access to the organization in this portal; deleting logs and changing the sending rules
//! or which notices go out needs an owner or admin.

use crate::routes::{Params, TestBody, today, vars_of, viewer};
use crate::{catalogue, compose, library, logs, notices, outbox, traffic};
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::{AppState, limited};
use portal_engine::records::Actor;
use serde::Deserialize;
use serde_json::{Value, json};

type Answer = ApiResult<Json<Value>>;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/logs/{module}", get(list))
        .route("/o/{org}/logs/{module}/delete", post(delete))
        .route("/o/{org}/messages/retry", post(retry))
        .route("/o/{org}/messages/cancel", post(cancel))
        .route("/o/{org}/messages/{id}/delivery", get(delivery))
        .route("/o/{org}/compose", get(compose_options))
        .route("/o/{org}/compose/check", post(compose_check))
        .route("/o/{org}/compose/send", post(compose_send))
        .route("/o/{org}/whatsapp/catalogue", get(provider_templates))
        .route("/o/{org}/notices", get(notice_list))
        .route("/o/{org}/notices/{kind}", put(notice_save))
        .route("/o/{org}/notices/{kind}/preview", get(notice_preview))
        .route("/o/{org}/traffic", get(dashboard))
        .route("/o/{org}/sending-rules", get(sending))
        .route("/o/{org}/sending-rules/{channel}", put(save_sending))
        .route("/o/{org}/library", get(library_list).post(library_install))
        .route(
            "/o/{org}/library/templates/{id}/reset",
            post(template_reset),
        )
        .route(
            "/o/{org}/library/fragments/{id}/reset",
            post(fragment_reset),
        )
        .route("/o/{org}/library/fragments/{id}/connect", post(connect))
        .route("/o/{org}/library/draft", post(draft))
        .route(
            "/o/{org}/library/templates/{id}/test-message",
            post(test_message),
        )
}

/// The signed-in owner, admin or platform admin.
async fn manager(state: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<Actor> {
    let (user, access) = state.org(headers, org).await?;
    if limited(&user, &access) {
        return Err(ApiError::forbidden(
            "Only an owner or admin of the organization can do this.",
        ));
    }
    Ok(Actor::person(&user.email))
}

async fn person(state: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<Actor> {
    Ok(Actor::person(&viewer(state, headers, org).await?))
}

async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, module)): Path<(String, String)>,
    Query(q): Params,
) -> Answer {
    viewer(&state, &headers, &org).await?;
    let query = logs::LogQuery::from_params(&q)?;
    Ok(Json(
        logs::list(&state.records, &org, &module, &query).await?,
    ))
}

async fn delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, module)): Path<(String, String)>,
    Json(b): Json<logs::DeleteInput>,
) -> Answer {
    let actor = manager(&state, &headers, &org).await?;
    Ok(Json(
        logs::delete(&state.records, &org, &module, &b, &actor).await?,
    ))
}

#[derive(Deserialize)]
struct RetryBody {
    ids: Vec<String>,
}

async fn retry(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<RetryBody>,
) -> Answer {
    let actor = person(&state, &headers, &org).await?;
    Ok(Json(
        logs::retry(&state.records, &org, &b.ids, &actor).await?,
    ))
}

async fn cancel(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<RetryBody>,
) -> Answer {
    let actor = person(&state, &headers, &org).await?;
    Ok(Json(
        logs::cancel(&state.records, &org, &b.ids, &actor).await?,
    ))
}

async fn compose_options(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> Answer {
    viewer(&state, &headers, &org).await?;
    Ok(Json(compose::options(&state.records, &org).await?))
}

async fn compose_check(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<compose::Compose>,
) -> Answer {
    viewer(&state, &headers, &org).await?;
    Ok(Json(compose::check(&state.records, &org, &b).await?))
}

async fn compose_send(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<compose::Compose>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let actor = person(&state, &headers, &org).await?;
    let done = compose::send(&state.records, &org, &b, &actor).await?;
    Ok((StatusCode::CREATED, Json(done)))
}

async fn provider_templates(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Params,
) -> Answer {
    viewer(&state, &headers, &org).await?;
    let text = |k: &str| q.get(k).cloned().unwrap_or_default();
    let query = catalogue::CatalogueQuery {
        status: text("status"),
        search: text("q"),
    };
    Ok(Json(catalogue::list(&state.records, &org, &query).await?))
}

async fn notice_list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> Answer {
    viewer(&state, &headers, &org).await?;
    Ok(Json(notices::list(&state.records, &org).await?))
}

async fn notice_preview(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, kind)): Path<(String, String)>,
) -> Answer {
    viewer(&state, &headers, &org).await?;
    Ok(Json(notices::preview(&state.records, &org, &kind).await?))
}

#[derive(Deserialize)]
struct NoticeBody {
    version: i64,
    enabled: bool,
}

async fn notice_save(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, kind)): Path<(String, String)>,
    Json(b): Json<NoticeBody>,
) -> Answer {
    let actor = manager(&state, &headers, &org).await?;
    let version = Some(b.version);
    let saved = notices::save(&state.records, &org, &kind, b.enabled, version, &actor);
    Ok(Json(saved.await?))
}

async fn delivery(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> Answer {
    viewer(&state, &headers, &org).await?;
    Ok(Json(logs::delivery(&state.records, &org, &id).await?))
}

async fn dashboard(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Params,
) -> Answer {
    viewer(&state, &headers, &org).await?;
    let text = |k: &str| q.get(k).map_or("", String::as_str);
    let range = traffic::Range::parse(text("from"), text("to"), &today(&q))?;
    Ok(Json(
        traffic::dashboard(&state.records, &org, text("channel"), &range).await?,
    ))
}

async fn sending(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> Answer {
    viewer(&state, &headers, &org).await?;
    Ok(Json(
        json!({ "items": outbox::overview(&state.records, &org).await? }),
    ))
}

#[derive(Deserialize)]
struct SendingBody {
    version: i64,
    rules: outbox::RuleChange,
}

async fn save_sending(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, channel)): Path<(String, String)>,
    Json(b): Json<SendingBody>,
) -> Answer {
    let actor = manager(&state, &headers, &org).await?;
    Ok(Json(
        outbox::save(
            &state.records,
            &org,
            &channel,
            &b.rules,
            Some(b.version),
            &actor,
        )
        .await?,
    ))
}

async fn library_list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> Answer {
    viewer(&state, &headers, &org).await?;
    Ok(Json(library::list(&state.records, &org).await?))
}

#[derive(Deserialize)]
struct InstallBody {
    #[serde(default)]
    names: Vec<String>,
}

async fn library_install(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<InstallBody>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let actor = person(&state, &headers, &org).await?;
    let done = library::install(&state.records, &org, &b.names, &actor).await?;
    Ok((StatusCode::CREATED, Json(done)))
}

async fn template_reset(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> Answer {
    let actor = person(&state, &headers, &org).await?;
    let r = library::reset_template(&state.records, &org, &id, &actor).await?;
    Ok(Json(json!(r)))
}

async fn fragment_reset(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> Answer {
    let actor = person(&state, &headers, &org).await?;
    let r = library::reset_fragment(&state.records, &org, &id, &actor).await?;
    Ok(Json(json!(r)))
}

async fn connect(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(b): Json<library::ConnectInput>,
) -> Answer {
    let actor = person(&state, &headers, &org).await?;
    Ok(Json(
        library::connect(&state.records, &org, &id, &b, &actor).await?,
    ))
}

async fn draft(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<library::DraftInput>,
) -> Answer {
    let by = viewer(&state, &headers, &org).await?;
    Ok(Json(library::draft(&state.records, &org, &b, &by).await?))
}

async fn test_message(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(b): Json<TestBody>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let actor = person(&state, &headers, &org).await?;
    let vars = vars_of(&b.vars)?;
    let made = library::test_message(&state.records, &org, &id, &b.to, &vars, &actor).await?;
    Ok((StatusCode::CREATED, Json(json!({ "record": made }))))
}
