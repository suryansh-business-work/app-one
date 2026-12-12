//! The Integrations API (under /api, behind the engine's write guard).

use crate::Integrations;
use crate::adapters::{self, Outbound};
use crate::dispatch;
use crate::oauth;
use crate::providers::{self, AuthKind, Category, SOURCE};
use crate::store::{self, Conn, Status};
use crate::vault;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Redirect, Response};
use axum::routing::{get, post, put};
use axum::{Extension, Json, Router};
use mongodb::bson::{self, Bson, Document, doc};
use portal_engine::auth::User;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::tenancy::OrgAccess;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::Arc;

type Ext = Extension<Arc<Integrations>>;

pub fn router(ext: Arc<Integrations>) -> Router<AppState> {
    Router::new()
        .route("/integrations/providers", get(provider_list))
        .route("/o/{org}/connections", get(list).post(create))
        .route("/o/{org}/connections/{id}", put(update).delete(remove))
        .route("/o/{org}/connections/{id}/test", post(test))
        .route("/o/{org}/connections/{id}/send", post(send_test))
        .route("/o/{org}/connections/{id}/authorize", post(authorize))
        .route("/o/{org}/maps", get(maps))
        .route("/oauth/callback", get(callback))
        .route("/voice/answer", get(voice_answer))
        .layer(Extension(ext))
}

fn redirect_uri(state: &AppState) -> String {
    format!(
        "{}{}",
        state.cfg.public_origin.trim_end_matches('/'),
        providers::registry().redirect_path
    )
}

fn can_manage(user: &User, access: &OrgAccess) -> bool {
    user.admin || matches!(access.role.as_str(), "owner" | "admin")
}

async fn manager(state: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<(User, OrgAccess)> {
    let (user, access) = state.org(headers, org).await?;
    if !can_manage(&user, &access) {
        return Err(ApiError::forbidden(
            "Only the organization's owners and admins can change integrations.",
        ));
    }
    Ok((user, access))
}

fn invalid(fields: Map<String, Value>) -> ApiError {
    ApiError {
        status: StatusCode::UNPROCESSABLE_ENTITY,
        message: "Check the highlighted fields.".into(),
        extra: Some(("fields", Value::Object(fields))),
    }
}

async fn find(state: &AppState, org: &str, id: &str) -> ApiResult<Document> {
    store::coll(&state.records.db)
        .find_one(doc! { "_id": id, "org": org })
        .await?
        .ok_or_else(|| ApiError::not_found("No such connection."))
}

async fn provider_list(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Response> {
    state.user(&headers)?;
    let mut reg: Value = serde_json::from_str(SOURCE).map_err(|e| ApiError::internal(&e))?;
    reg["redirectUri"] = json!(redirect_uri(&state));
    Ok(Json(reg).into_response())
}

async fn list(
    State(state): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let (user, access) = state.org(&headers, &org).await?;
    use futures::TryStreamExt;
    let docs: Vec<Document> = store::coll(&state.records.db)
        .find(doc! { "org": &org })
        .sort(doc! { "createdAt": 1 })
        .await?
        .try_collect()
        .await?;
    Ok(Json(
        json!({ "connections": docs.iter().map(|d| store::view(&ext.vault, d)).collect::<Vec<_>>(), "canManage": can_manage(&user, &access) }),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Body {
    #[serde(default)]
    provider: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    values: Map<String, Value>,
    #[serde(default)]
    portals: Vec<String>,
    #[serde(default)]
    is_default: bool,
    #[serde(default)]
    version: i64,
}

fn check_common(body: &Body) -> Result<(), Map<String, Value>> {
    let mut e = Map::new();
    if body.name.trim().is_empty() || body.name.len() > 80 {
        e.insert(
            "name".into(),
            json!("Give the connection a name (up to 80 characters)."),
        );
    }
    let ids = portal_engine::catalog::catalog().ids();
    if body.portals.iter().any(|p| !ids.contains(p)) {
        e.insert("portals".into(), json!("Unknown portal."));
    }
    if e.is_empty() { Ok(()) } else { Err(e) }
}

/// Only one default per organization and category.
async fn clear_default(
    state: &AppState,
    org: &str,
    category: Category,
    except: &str,
) -> ApiResult<()> {
    let same: Vec<String> = providers::registry()
        .providers
        .iter()
        .filter(|p| p.category == category)
        .map(|p| p.id.clone())
        .collect();
    store::coll(&state.records.db)
        .update_many(
            doc! { "org": org, "provider": { "$in": same }, "_id": { "$ne": except } },
            doc! { "$set": { "isDefault": false } },
        )
        .await?;
    Ok(())
}

async fn create(
    State(state): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(body): Json<Body>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let (user, _) = manager(&state, &headers, &org).await?;
    let provider = providers::provider(&body.provider)
        .ok_or_else(|| ApiError::bad_request("Unknown provider."))?;
    let mut errors = check_common(&body).err().unwrap_or_default();
    let split = store::split(provider, &body.values, None);
    if let Err(e) = &split {
        errors.extend(e.clone());
    }
    if !errors.is_empty() {
        return Err(invalid(errors));
    }
    let (config, secrets) = split.expect("checked");
    let id = uuid::Uuid::new_v4().simple().to_string();
    let sealed = ext
        .vault
        .seal(&secrets, &Conn::aad(&org, &id, &provider.id))
        .map_err(|e| ApiError::internal(&e))?;
    let status = store::initial_status(provider, &secrets);
    let count = store::coll(&state.records.db).count_documents(doc! { "org": &org, "provider": { "$in": providers::registry().providers.iter().filter(|p| p.category == provider.category).map(|p| p.id.clone()).collect::<Vec<_>>() } }).await?;
    let is_default = body.is_default || count == 0;
    let now = store::now();
    let d = doc! {
        "_id": &id, "org": &org, "provider": &provider.id, "name": body.name.trim(), "config": bson::to_document(&config).unwrap_or_default(),
        "secret": store::binary(sealed), "portals": &body.portals, "isDefault": is_default, "status": status.as_str(),
        "statusMessage": if status == Status::NeedsAuthorization { Bson::String("Press Authorize to sign in to the provider.".into()) } else { Bson::Null },
        "account": {}, "tokenExpiresAt": Bson::Null, "lastTest": Bson::Null, "createdBy": &user.email, "createdAt": now, "updatedAt": now, "version": 1_i64,
    };
    store::coll(&state.records.db).insert_one(&d).await?;
    if is_default {
        clear_default(&state, &org, provider.category, &id).await?;
    }
    Ok((StatusCode::CREATED, Json(store::view(&ext.vault, &d))))
}

async fn update(
    State(state): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(body): Json<Body>,
) -> ApiResult<Json<Value>> {
    manager(&state, &headers, &org).await?;
    let current = find(&state, &org, &id).await?;
    if current.get_i64("version").unwrap_or(1) != body.version {
        return Err(ApiError::conflict(store::view(&ext.vault, &current)));
    }
    let previous = store::open(&ext.vault, &current).map_err(ApiError::bad_request)?;
    let mut errors = check_common(&body).err().unwrap_or_default();
    let split = store::split(previous.provider, &body.values, Some(&previous));
    if let Err(e) = &split {
        errors.extend(e.clone());
    }
    if !errors.is_empty() {
        return Err(invalid(errors));
    }
    let (config, secrets) = split.expect("checked");
    // New app credentials invalidate the old authorization.
    let reauth = previous.provider.auth == AuthKind::Oauth
        && (config.get("client_id") != previous.config.get("client_id")
            || secrets.get("client_secret") != previous.secrets.get("client_secret")
            || config.get("tenant") != previous.config.get("tenant"));
    let mut secrets = secrets;
    let mut set = doc! { "name": body.name.trim(), "config": bson::to_document(&config).unwrap_or_default(), "portals": &body.portals, "isDefault": body.is_default, "updatedAt": store::now() };
    if reauth {
        for k in ["access_token", "refresh_token", "expires_at", "page_token"] {
            secrets.remove(k);
        }
        set.insert("status", Status::NeedsAuthorization.as_str());
        set.insert(
            "statusMessage",
            "The app credentials changed: press Authorize again.",
        );
        set.insert("account", doc! {});
        set.insert("tokenExpiresAt", Bson::Null);
    }
    let sealed = ext
        .vault
        .seal(&secrets, &Conn::aad(&org, &id, &previous.provider.id))
        .map_err(|e| ApiError::internal(&e))?;
    set.insert("secret", store::binary(sealed));
    let res = store::coll(&state.records.db)
        .find_one_and_update(
            doc! { "_id": &id, "org": &org, "version": body.version },
            doc! { "$set": set, "$inc": { "version": 1 } },
        )
        .return_document(mongodb::options::ReturnDocument::After)
        .await?;
    let updated = res.ok_or_else(|| ApiError::conflict(store::view(&ext.vault, &current)))?;
    if body.is_default {
        clear_default(&state, &org, previous.provider.category, &id).await?;
    }
    Ok(Json(store::view(&ext.vault, &updated)))
}

async fn remove(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<StatusCode> {
    manager(&state, &headers, &org).await?;
    let res = store::coll(&state.records.db)
        .delete_one(doc! { "_id": &id, "org": &org })
        .await?;
    if res.deleted_count == 0 {
        return Err(ApiError::not_found("No such connection."));
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn record_test(
    state: &AppState,
    ext: &Integrations,
    org: &str,
    id: &str,
    conn: &Conn,
    before: &Map<String, Value>,
    result: &Result<String, String>,
) -> ApiResult<Document> {
    if &conn.secrets != before {
        store::save_secrets(&state.records.db, &ext.vault, conn).await?;
    }
    let (ok, message) = match result {
        Ok(m) => (true, m.clone()),
        Err(e) => (false, crate::http::truncate(e, 400)),
    };
    let mut set = doc! { "lastTest": { "ok": ok, "message": &message, "at": store::now() }, "account": bson::to_document(&conn.account).unwrap_or_default() };
    if ok {
        set.insert("status", Status::Connected.as_str());
        set.insert("statusMessage", Bson::Null);
    } else if conn.provider.auth != AuthKind::Oauth || !conn.secret("access_token").is_empty() {
        // Sends skip it until a test passes; an unauthorized OAuth connection keeps asking for authorization.
        set.insert("status", Status::Error.as_str());
        set.insert("statusMessage", &message);
    }
    store::coll(&state.records.db)
        .find_one_and_update(doc! { "_id": id, "org": org }, doc! { "$set": set })
        .return_document(mongodb::options::ReturnDocument::After)
        .await?
        .ok_or_else(|| ApiError::not_found("No such connection."))
}

async fn test(
    State(state): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    manager(&state, &headers, &org).await?;
    let d = find(&state, &org, &id).await?;
    let mut conn = store::open(&ext.vault, &d).map_err(ApiError::bad_request)?;
    let before = conn.secrets.clone();
    let result = adapters::test(&ext.ctx, &mut conn).await;
    let after = record_test(&state, &ext, &org, &id, &conn, &before, &result).await?;
    Ok(Json(
        json!({ "ok": result.is_ok(), "message": result.unwrap_or_else(|e| e), "connection": store::view(&ext.vault, &after) }),
    ))
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct SendBody {
    to: String,
    subject: String,
    body: String,
    template: String,
    agent: String,
    title: String,
    media_url: String,
    link: String,
}

/// "Send a test" from the connection card; logged as a delivery like any other.
async fn send_test(
    State(state): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(b): Json<SendBody>,
) -> ApiResult<Json<Value>> {
    let (user, _) = manager(&state, &headers, &org).await?;
    let d = find(&state, &org, &id).await?;
    let provider = providers::provider(d.get_str("provider").unwrap_or_default())
        .ok_or_else(|| ApiError::bad_request("Unknown provider."))?;
    let opt = |s: &str| Some(s.trim().to_owned()).filter(|v| !v.is_empty());
    let (channel, out, recipient) = match provider.category {
        Category::Email | Category::Sms | Category::Whatsapp => {
            let template = opt(&b.template);
            let params = if template.is_some() {
                b.body
                    .lines()
                    .map(str::trim)
                    .filter(|l| !l.is_empty())
                    .map(str::to_owned)
                    .collect()
            } else {
                vec![]
            };
            let ch = match provider.category {
                Category::Email => "email",
                Category::Sms if crate::dispatch::DEDICATED.contains(&provider.id.as_str()) => {
                    "otp"
                }
                Category::Sms => "sms",
                _ => "whatsapp",
            };
            (
                ch,
                Outbound::Message {
                    to: b.to.clone(),
                    subject: b.subject.clone(),
                    body: b.body.clone(),
                    template,
                    params,
                },
                b.to.clone(),
            )
        }
        Category::Voice => (
            "call",
            Outbound::Call {
                to: b.to.clone(),
                agent: b.agent.clone(),
            },
            b.to.clone(),
        ),
        Category::Social => (
            "post",
            Outbound::Post {
                text: b.body.clone(),
                title: b.title.clone(),
                media_url: opt(&b.media_url),
                link: opt(&b.link),
            },
            provider.name.clone(),
        ),
        Category::Chat => (
            "slack",
            Outbound::Message {
                to: b.to.clone(),
                subject: String::new(),
                body: b.body.clone(),
                template: None,
                params: vec![],
            },
            b.to.clone(),
        ),
        Category::Maps => {
            return Err(ApiError::bad_request(
                "Maps connections do not send anything.",
            ));
        }
    };
    if recipient.trim().is_empty() || (channel == "call" && b.agent.trim().is_empty()) {
        return Err(ApiError::bad_request(if channel == "call" {
            "Enter both phone numbers."
        } else {
            "Enter who to send it to."
        }));
    }
    let result = dispatch::send_with(&ext, &state.records, &d, &out).await;
    let mut delivery = Map::new();
    delivery.insert("summary".into(), json!(format!("Test from {}", user.email)));
    delivery.insert("channel".into(), json!(channel));
    delivery.insert("recipient".into(), json!(recipient));
    delivery.insert("requestedBy".into(), json!("Integrations"));
    delivery.insert("provider".into(), json!(provider.name));
    delivery.insert(
        "connection".into(),
        json!(d.get_str("name").unwrap_or_default()),
    );
    let response = match &result {
        Ok((sent, _, _)) => {
            delivery.insert("status".into(), json!(sent.status));
            delivery.insert("reference".into(), json!(sent.reference));
            delivery.insert(
                "sentAt".into(),
                json!(
                    mongodb::bson::DateTime::now()
                        .try_to_rfc3339_string()
                        .unwrap_or_default()
                ),
            );
            if let Some(l) = &sent.link {
                delivery.insert("link".into(), json!(l));
            }
            json!({ "ok": true, "message": format!("Sent ({}).", sent.status), "reference": sent.reference, "link": sent.link })
        }
        Err(e) => {
            delivery.insert("status".into(), json!("failed"));
            delivery.insert("error".into(), json!(crate::http::truncate(e, 400)));
            json!({ "ok": false, "message": e })
        }
    };
    let actor = portal_engine::records::Actor::person(&user.email);
    state
        .records
        .create(&org, dispatch::MODULE, &delivery, None, &actor)
        .await?;
    Ok(Json(response))
}

/// Starts OAuth: remembers a hashed state (and the PKCE verifier, sealed) and returns the consent URL.
async fn authorize(
    State(state): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let (user, _) = manager(&state, &headers, &org).await?;
    let d = find(&state, &org, &id).await?;
    let conn = store::open(&ext.vault, &d).map_err(ApiError::bad_request)?;
    let spec = oauth::spec(&conn).map_err(ApiError::bad_request)?;
    let st = vault::token(32);
    let verifier = spec.pkce.then(|| vault::token(48));
    let url = oauth::authorize_url(&conn, &redirect_uri(&state), &st, verifier.as_deref())
        .map_err(ApiError::bad_request)?;
    let mut pending = doc! { "state": hex::encode(Sha256::digest(st.as_bytes())), "by": &user.email, "at": store::now() };
    if let Some(v) = verifier {
        let mut m = Map::new();
        m.insert("verifier".into(), json!(v));
        pending.insert(
            "verifier",
            store::binary(
                ext.vault
                    .seal(&m, &format!("oauth|{id}"))
                    .map_err(|e| ApiError::internal(&e))?,
            ),
        );
    }
    store::coll(&state.records.db)
        .update_one(
            doc! { "_id": &id, "org": &org },
            doc! { "$set": { "oauth": pending } },
        )
        .await?;
    Ok(Json(json!({ "url": url })))
}

fn back(state: &AppState, org: &str, query: &[(&str, &str)]) -> Response {
    let q = url::form_urlencoded::Serializer::new(String::new())
        .extend_pairs(query)
        .finish();
    Redirect::to(&format!(
        "{}/o/{}/connections?{q}",
        state.cfg.public_origin.trim_end_matches('/'),
        org
    ))
    .into_response()
}

/// The provider sends the browser back here.
async fn callback(
    State(state): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Query(q): Query<HashMap<String, String>>,
) -> Response {
    let Some(st) = q.get("state") else {
        return (StatusCode::BAD_REQUEST, "Missing state.").into_response();
    };
    let hash = hex::encode(Sha256::digest(st.as_bytes()));
    let Ok(Some(d)) = store::coll(&state.records.db)
        .find_one(doc! { "oauth.state": &hash })
        .await
    else {
        return (
            StatusCode::BAD_REQUEST,
            "This authorization link has expired. Start again from Integrations.",
        )
            .into_response();
    };
    let org = d.get_str("org").unwrap_or_default().to_owned();
    let id = d.get_str("_id").unwrap_or_default().to_owned();
    let pending = d.get_document("oauth").cloned().unwrap_or_default();
    let _ = store::coll(&state.records.db)
        .update_one(doc! { "_id": &id }, doc! { "$unset": { "oauth": "" } })
        .await;
    let fresh = pending.get_datetime("at").is_ok_and(|t| {
        mongodb::bson::DateTime::now().timestamp_millis() - t.timestamp_millis() < 15 * 60 * 1000
    });
    let same_person = state
        .user(&headers)
        .is_ok_and(|u| Some(u.email.as_str()) == pending.get_str("by").ok());
    if !fresh || !same_person {
        return back(
            &state,
            &org,
            &[(
                "error",
                "The authorization expired or was started by someone else. Try again.",
            )],
        );
    }
    if let Some(e) = q.get("error") {
        let why = q
            .get("error_description")
            .map_or(e.as_str(), String::as_str);
        return back(
            &state,
            &org,
            &[("error", &format!("The provider said: {why}"))],
        );
    }
    let Some(code) = q.get("code") else {
        return back(&state, &org, &[("error", "The provider sent no code.")]);
    };
    let verifier = store::sealed_bytes(&pending, "verifier")
        .and_then(|b| ext.vault.open(&b, &format!("oauth|{id}")).ok())
        .and_then(|m| m.get("verifier").and_then(Value::as_str).map(str::to_owned));
    let mut conn = match store::open(&ext.vault, &d) {
        Ok(c) => c,
        Err(e) => return back(&state, &org, &[("error", &e)]),
    };
    let result = oauth::complete(&ext.ctx, &mut conn, code, &redirect_uri(&state), verifier).await;
    match result {
        Ok(()) => {
            if let Err(e) = store::save_secrets(&state.records.db, &ext.vault, &conn).await {
                return back(&state, &org, &[("error", &e.to_string())]);
            }
            let _ = store::coll(&state.records.db).update_one(doc! { "_id": &id }, doc! { "$set": { "status": Status::Connected.as_str(), "statusMessage": Bson::Null } }).await;
            back(&state, &org, &[("connected", &id)])
        }
        Err(e) => {
            let _ = store::coll(&state.records.db).update_one(doc! { "_id": &id }, doc! { "$set": { "status": Status::Error.as_str(), "statusMessage": crate::http::truncate(&e, 300) } }).await;
            back(&state, &org, &[("error", &e)])
        }
    }
}

/// Map settings for the organization's default maps connection (nothing secret).
async fn maps(
    State(state): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    state.org(&headers, &org).await?;
    let ids: Vec<String> = providers::registry()
        .providers
        .iter()
        .filter(|p| p.category == Category::Maps)
        .map(|p| p.id.clone())
        .collect();
    let d = store::coll(&state.records.db)
        .find_one(
            doc! { "org": &org, "provider": { "$in": ids }, "status": Status::Connected.as_str() },
        )
        .sort(doc! { "isDefault": -1, "createdAt": 1 })
        .await?;
    let config = d
        .and_then(|d| store::open(&ext.vault, &d).ok())
        .and_then(|c| adapters::browser_config(&c));
    Ok(Json(json!({ "map": config })))
}

async fn voice_answer(Query(q): Query<HashMap<String, String>>) -> Response {
    let get = |k: &str| q.get(k).map_or("", String::as_str);
    match crate::voice::answer(
        get("from"),
        get("to"),
        get("exp").parse().unwrap_or(0),
        get("sig"),
    ) {
        Some(xml) => ([(header::CONTENT_TYPE, "application/xml")], xml).into_response(),
        None => (StatusCode::FORBIDDEN, "Invalid or expired call link.").into_response(),
    }
}
