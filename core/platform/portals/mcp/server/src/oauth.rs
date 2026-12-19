//! Signing people in for AI apps: OAuth 2.1 as the MCP authorization specification asks for it.
//!
//! - An app registers itself (RFC 7591) as a public client: no secret, PKCE (S256) instead, exact redirect addresses.
//! - It sends the person to `/authorize` (a page of the web app) with the portal it wants as `resource` (RFC 8707).
//!   The page shows who asks and lets the person pick the organization and read or write; nothing happens before that.
//! - It exchanges the code (one minute, once) for a signed access token of ten minutes that works only in that portal,
//!   and a refresh token that is replaced at every use. A code or refresh token used twice ends the connection.

use crate::Mcp;
use crate::connections::{self, End, New, PORTAL, membership, problem};
use crate::store::{CLIENTS, CODES, REFRESH, coll, now_ms};
use axum::extract::rejection::{FormRejection, JsonRejection};
use axum::extract::{Query, State};
use axum::http::{HeaderMap, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, get, post};
use axum::{Extension, Form, Json, Router};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use mongodb::bson::{Bson, DateTime, Document, doc};
use mongodb::options::ReturnDocument;
use portal_engine::auth::User;
use portal_engine::catalog::catalog;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::mcp_access::{
    self, ACCESS_TTL, Claims, Grant, OrgSettings, SCOPE_READ, SCOPE_WRITE,
};
use portal_engine::ratelimit::{Limit, client_ip};
use portal_engine::seal::token;
use portal_engine::tenancy;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;
use url::Url;

/// How long a code can be exchanged.
const CODE_MS: i64 = 60_000;
/// A connection nobody uses for this long has to sign in again.
const IDLE_MS: i64 = 30 * 86_400_000;
/// Every connection signs in again after this long.
const LONGEST_MS: i64 = 90 * 86_400_000;
const MAX_REDIRECTS: usize = 10;
const MAX_URI: usize = 1000;
const MAX_STATE: usize = 4000;
/// Redirect schemes of desktop apps that are no reverse domain name (RFC 8252 asks for one).
const APP_SCHEMES: [&str; 8] = [
    "cursor",
    "vscode",
    "vscode-insiders",
    "windsurf",
    "zed",
    "claude",
    "raycast",
    "warp",
];

const REGISTER_LIMIT: Limit = Limit {
    per_ip: 100,
    per_org: 1000,
    window: Duration::from_secs(3600),
};
const TOKEN_LIMIT: Limit = Limit::per_minute(600, 6000);

/// Routes an AI app calls itself, from anywhere and without a sign-in.
pub fn app_routes(ext: Arc<Mcp>) -> Router<AppState> {
    Router::new()
        .route("/oauth/register", any(register))
        .route("/oauth/token", any(exchange))
        .route("/oauth/revoke", any(give_back))
        .layer(Extension(ext))
}

/// Routes of the consent page.
pub fn signed_in_routes() -> Router<AppState> {
    Router::new()
        .route("/oauth/request", get(asked))
        .route("/oauth/decision", post(decide))
}

/// `/.well-known/oauth-authorization-server` (RFC 8414).
pub fn discovery() -> Router<AppState> {
    Router::new().route(
        "/.well-known/oauth-authorization-server",
        get(|State(s): State<AppState>| async move {
            let me = mcp_access::issuer(&s.cfg);
            (
                [
                    (header::ACCESS_CONTROL_ALLOW_ORIGIN, "*"),
                    (header::CACHE_CONTROL, "public, max-age=3600"),
                ],
                Json(json!({
                    "issuer": me,
                    "authorization_endpoint": format!("{me}/authorize"),
                    "token_endpoint": format!("{me}/api/oauth/token"),
                    "registration_endpoint": format!("{me}/api/oauth/register"),
                    "revocation_endpoint": format!("{me}/api/oauth/revoke"),
                    "response_types_supported": ["code"],
                    "response_modes_supported": ["query"],
                    "grant_types_supported": ["authorization_code", "refresh_token"],
                    "token_endpoint_auth_methods_supported": ["none"],
                    "revocation_endpoint_auth_methods_supported": ["none"],
                    "code_challenge_methods_supported": ["S256"],
                    "scopes_supported": [SCOPE_READ, SCOPE_WRITE],
                    "authorization_response_iss_parameter_supported": true,
                    "service_documentation": format!("{me}/guide"),
                })),
            )
        }),
    )
}

/// An answer to an app in OAuth's own form.
#[derive(Debug)]
struct Refused(StatusCode, &'static str, String);

impl IntoResponse for Refused {
    fn into_response(self) -> Response {
        (
            self.0,
            Json(json!({ "error": self.1, "error_description": self.2 })),
        )
            .into_response()
    }
}

fn refused(code: &'static str, why: impl Into<String>) -> Refused {
    Refused(StatusCode::BAD_REQUEST, code, why.into())
}

impl From<ApiError> for Refused {
    fn from(e: ApiError) -> Self {
        let code = match e.status {
            StatusCode::TOO_MANY_REQUESTS => "temporarily_unavailable",
            _ => "server_error",
        };
        Self(e.status, code, e.message)
    }
}

impl From<mongodb::error::Error> for Refused {
    fn from(e: mongodb::error::Error) -> Self {
        ApiError::internal(&e).into()
    }
}

fn only_post(method: &Method) -> Result<(), Refused> {
    if method == Method::POST {
        Ok(())
    } else {
        Err(Refused(
            StatusCode::METHOD_NOT_ALLOWED,
            "invalid_request",
            "Use POST.".into(),
        ))
    }
}

/// A name someone typed, for showing: one line, without invisible or direction-changing characters.
pub fn clean(text: &str, max: usize) -> String {
    let shown: String = text
        .chars()
        .map(|c| if c.is_whitespace() { ' ' } else { c })
        .filter(|c| {
            !c.is_control()
                && !matches!(c, '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}')
        })
        .collect();
    let one_line = shown.split_whitespace().collect::<Vec<_>>().join(" ");
    one_line
        .chars()
        .take(max)
        .collect::<String>()
        .trim_end()
        .to_owned()
}

/// Where an app sends people back to, as people see it and as `trustedHosts` names it: the host of an https address,
/// `localhost` for an app on the person's own computer, or the scheme of a desktop app (`cursor`). `None` for an
/// address this portal never sends anyone to.
pub fn return_place(uri: &str) -> Option<String> {
    if uri.len() > MAX_URI || uri.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return None;
    }
    let url = Url::parse(uri).ok()?;
    if url.fragment().is_some() || !url.username().is_empty() || url.password().is_some() {
        return None;
    }
    let host = url.host_str().unwrap_or_default();
    match url.scheme() {
        "https" => Some(host.to_owned()),
        "http" => matches!(host, "localhost" | "127.0.0.1" | "[::1]").then(|| "localhost".into()),
        app if APP_SCHEMES.contains(&app) || app.contains('.') => Some(app.to_owned()),
        _ => None,
    }
}

/// May `trustedHosts` hold this? A host name, `localhost`, or an app scheme.
pub fn known_return(text: &str) -> bool {
    text == "localhost"
        || APP_SCHEMES.contains(&text)
        || (text.contains('.')
            && text.len() <= 253
            && text.split('.').all(|part| {
                !part.is_empty()
                    && !part.starts_with('-')
                    && !part.ends_with('-')
                    && part.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
            }))
}

fn trusted(settings: &OrgSettings, place: &str) -> bool {
    settings.trusted_hosts.is_empty() || settings.trusted_hosts.iter().any(|h| h == place)
}

// Registration

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Client {
    #[serde(rename = "_id")]
    id: String,
    name: String,
    redirects: Vec<String>,
}

async fn client(state: &AppState, id: &str) -> Result<Option<Client>, mongodb::error::Error> {
    state
        .records
        .db
        .collection::<Client>(CLIENTS)
        .find_one(doc! { "_id": id })
        .await
}

/// `POST /api/oauth/register`
async fn register(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    body: Result<Json<Value>, JsonRejection>,
) -> Result<Response, Refused> {
    only_post(&method)?;
    state.limiter.check(
        "mcp-register",
        client_ip(&headers).as_deref(),
        "all",
        REGISTER_LIMIT,
    )?;
    let bad = |why: &str| refused("invalid_client_metadata", why);
    let Json(body) = body.map_err(|_| bad("Send the app's details as JSON."))?;
    let redirects: Vec<String> = body["redirect_uris"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(Value::as_str)
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default();
    if redirects.is_empty() || redirects.len() > MAX_REDIRECTS {
        return Err(refused(
            "invalid_redirect_uri",
            format!("Give 1 to {MAX_REDIRECTS} redirect_uris."),
        ));
    }
    if let Some(uri) = redirects.iter().find(|u| return_place(u).is_none()) {
        return Err(refused(
            "invalid_redirect_uri",
            format!(
                "{} is not allowed: use https, http on localhost, or an app's own scheme, without a fragment.",
                clean(uri, 200)
            ),
        ));
    }
    let lists = |key: &str, value: &str| {
        body[key]
            .as_array()
            .is_none_or(|a| a.iter().any(|v| v == value))
    };
    if !lists("grant_types", "authorization_code") || !lists("response_types", "code") {
        return Err(bad("This server only signs people in with a code."));
    }
    let mut name = clean(body["client_name"].as_str().unwrap_or_default(), 60);
    if name.is_empty() {
        "AI app".clone_into(&mut name);
    }
    let id = format!("app_{}", token(18));
    coll(&state.records.db, CLIENTS)
        .insert_one(doc! { "_id": &id, "name": &name, "redirects": &redirects, "createdAt": DateTime::now(), "usedAt": null })
        .await?;
    Ok((
        StatusCode::CREATED,
        Json(json!({
            "client_id": id, "client_id_issued_at": now_ms() / 1000, "client_name": name,
            "redirect_uris": redirects, "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"], "token_endpoint_auth_method": "none",
            "scope": format!("{SCOPE_READ} {SCOPE_WRITE}"),
        })),
    )
        .into_response())
}

// The question to the person

/// What an app puts on the address of `/authorize`.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Asked {
    response_type: String,
    client_id: String,
    redirect_uri: String,
    code_challenge: String,
    code_challenge_method: String,
    state: Option<String>,
    scope: Option<String>,
    resource: String,
}

/// A request that may be shown to the person.
#[derive(Debug)]
struct Request {
    client: Client,
    /// Where the answer goes, as people see it.
    place: String,
    /// The portal's id.
    portal: String,
    /// The app also wants to change data.
    write: bool,
}

/// The app's address with an answer on it.
fn back(asked: &Asked, issuer: &str, answer: &[(&str, &str)]) -> ApiResult<String> {
    let mut url = Url::parse(&asked.redirect_uri).map_err(|e| ApiError::internal(&e))?;
    {
        let mut q = url.query_pairs_mut();
        q.extend_pairs(answer);
        if let Some(state) = &asked.state {
            q.append_pair("state", state);
        }
        q.append_pair("iss", issuer);
    }
    Ok(url.into())
}

fn is_challenge(text: &str) -> bool {
    text.len() == 43
        && text
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// The portal whose `/mcp` is `resource`.
fn portal_of(state: &AppState, resource: &str) -> Option<String> {
    let wanted = resource.strip_suffix('/').unwrap_or(resource);
    catalog()
        .apps
        .iter()
        .find(|a| mcp_access::resource(&state.cfg, &a.id) == wanted)
        .map(|a| a.id.clone())
}

/// Checks a request. An app that is not known, or an address it did not register, never gets an answer: nobody is sent
/// there. Everything else that is wrong says so to the person, with a way back to the app (`back`).
async fn checked(state: &AppState, asked: &Asked) -> ApiResult<Request> {
    let client = client(state, &asked.client_id).await?.ok_or_else(|| {
        ApiError::bad_request(
            "This AI app is not known here any more. Remove the connection in the app and add it again.",
        )
    })?;
    let place = return_place(&asked.redirect_uri)
        .filter(|_| client.redirects.contains(&asked.redirect_uri))
        .ok_or_else(|| {
            ApiError::bad_request(
                "This sign-in wants to send you to an address the AI app did not register. For your safety it stops here.",
            )
        })?;
    if asked.state.as_ref().is_some_and(|s| s.len() > MAX_STATE) {
        return Err(ApiError::bad_request("This sign-in address is too long."));
    }
    let wrong = |code: &str, why: &str| -> ApiError {
        let link = back(
            asked,
            &mcp_access::issuer(&state.cfg),
            &[("error", code), ("error_description", why)],
        );
        ApiError {
            extra: link.ok().map(|l| ("back", json!(l))),
            ..ApiError::bad_request(why)
        }
    };
    if asked.response_type != "code" {
        return Err(wrong(
            "unsupported_response_type",
            "The AI app asked for a kind of sign-in this server does not have.",
        ));
    }
    if asked.code_challenge_method != "S256" || !is_challenge(&asked.code_challenge) {
        return Err(wrong(
            "invalid_request",
            "The AI app did not protect this sign-in (PKCE with S256 is needed).",
        ));
    }
    let portal = portal_of(state, &asked.resource).ok_or_else(|| {
        wrong(
            "invalid_target",
            "The AI app did not say which portal it wants. Check the address you gave it.",
        )
    })?;
    let scopes: Vec<&str> = asked
        .scope
        .as_deref()
        .unwrap_or_default()
        .split_whitespace()
        .collect();
    let has = |s: &str| scopes.is_empty() || scopes.contains(&s);
    if !has(SCOPE_READ) && !has(SCOPE_WRITE) {
        return Err(wrong(
            "invalid_scope",
            "The AI app asked for permissions this server does not know.",
        ));
    }
    Ok(Request {
        write: has(SCOPE_WRITE),
        client,
        place,
        portal,
    })
}

/// Why this person may not connect this app in `org`, if they may not.
async fn refusal(
    state: &AppState,
    user: &User,
    org: &str,
    portal: &str,
    place: &str,
) -> ApiResult<(OrgSettings, Option<String>)> {
    let settings = mcp_access::settings(&state.records.db, org).await?;
    let member = membership(state, user, org).await?;
    let name = member.as_ref().map_or(org, |(_, a)| a.name.as_str());
    let why = problem(&settings, portal, member.as_ref(), name).or_else(|| {
        (!trusted(&settings, place)).then(|| {
            format!("{name} allows only AI apps it trusts, and {place} is not one of them.")
        })
    });
    Ok((settings, why))
}

/// `GET /api/oauth/request`: what the consent page shows.
async fn asked(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(asked): Query<Asked>,
) -> ApiResult<Json<Value>> {
    let user = state.user(&headers)?;
    let req = checked(&state, &asked).await?;
    let plain = mcp_access::plain_user(&state.auth, &user.email, &user.name);
    let mut orgs = Vec::new();
    for access in
        tenancy::orgs_for(&state.records.db, &plain, &req.portal, &catalog().ids()).await?
    {
        let (settings, why) = refusal(&state, &user, &access.slug, &req.portal, &req.place).await?;
        orgs.push(
            json!({ "slug": access.slug, "name": access.name, "role": access.role, "problem": why,
            "readOnly": settings.read_only }),
        );
    }
    let app = catalog().app(&req.portal);
    Ok(Json(json!({
        "app": { "name": req.client.name, "place": req.place },
        "portal": { "id": req.portal, "name": app.map(|a| &a.name), "summary": app.map(|a| &a.summary) },
        "person": { "email": user.email, "name": user.name },
        "write": req.write, "orgs": orgs, "days": LONGEST_MS / 86_400_000,
    })))
}

#[derive(Debug, Deserialize)]
struct Decision {
    request: Asked,
    allow: bool,
    #[serde(default)]
    org: String,
    #[serde(default)]
    write: bool,
}

/// `POST /api/oauth/decision`: the person said yes or no; answers where to go next. The write guard makes sure that
/// only our own page can send this.
async fn decide(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(d): Json<Decision>,
) -> ApiResult<Json<Value>> {
    let user = state.user(&headers)?;
    let req = checked(&state, &d.request).await?;
    let issuer = mcp_access::issuer(&state.cfg);
    if !d.allow {
        let no = [
            ("error", "access_denied"),
            ("error_description", "The person said no."),
        ];
        return Ok(Json(json!({ "redirect": back(&d.request, &issuer, &no)? })));
    }
    state.limiter.check(
        "mcp-consent",
        None,
        &user.email,
        Limit {
            per_ip: 0,
            per_org: 60,
            window: Duration::from_secs(3600),
        },
    )?;
    let (settings, why) = refusal(&state, &user, &d.org, &req.portal, &req.place).await?;
    if let Some(why) = why {
        return Err(ApiError::forbidden(why));
    }
    if d.write && settings.read_only {
        return Err(ApiError::forbidden(
            "This organization lets AI apps only read.",
        ));
    }
    if d.write && !req.write {
        return Err(ApiError::forbidden(
            "The AI app did not ask to change data.",
        ));
    }
    let code = token(32);
    coll(&state.records.db, CODES)
        .insert_one(doc! {
            "_id": mcp_access::hash(&code), "client": &req.client.id, "name": &req.client.name,
            "redirect": &d.request.redirect_uri, "place": &req.place, "challenge": &d.request.code_challenge,
            "portal": &req.portal, "org": &d.org, "email": &user.email, "person": &user.name, "write": d.write,
            "createdAt": DateTime::now(), "usedAt": null, "grant": null, "reused": false,
        })
        .await?;
    Ok(Json(
        json!({ "redirect": back(&d.request, &issuer, &[("code", &code)])? }),
    ))
}

// Tokens

type Params = HashMap<String, String>;

fn param<'a>(p: &'a Params, key: &str) -> Result<&'a str, Refused> {
    p.get(key)
        .map(String::as_str)
        .filter(|v| !v.is_empty() && v.len() <= MAX_STATE)
        .ok_or_else(|| refused("invalid_request", format!("{key} is missing.")))
}

/// `POST /api/oauth/token`
async fn exchange(
    State(state): State<AppState>,
    Extension(ext): Extension<Arc<Mcp>>,
    method: Method,
    headers: HeaderMap,
    body: Result<Form<Params>, FormRejection>,
) -> Result<Json<Value>, Refused> {
    let p = form(&state, &method, &headers, body)?;
    match param(&p, "grant_type")? {
        "authorization_code" => from_code(&state, &ext, &p).await,
        "refresh_token" => from_refresh(&state, &ext, &p).await,
        _ => Err(refused(
            "unsupported_grant_type",
            "Use authorization_code or refresh_token.",
        )),
    }
}

fn form(
    state: &AppState,
    method: &Method,
    headers: &HeaderMap,
    body: Result<Form<Params>, FormRejection>,
) -> Result<Params, Refused> {
    only_post(method)?;
    state.limiter.check(
        "mcp-token",
        client_ip(headers).as_deref(),
        "all",
        TOKEN_LIMIT,
    )?;
    body.map(|Form(p)| p).map_err(|_| {
        refused(
            "invalid_request",
            "Send the request as application/x-www-form-urlencoded.",
        )
    })
}

/// A secret that was used twice may be in wrong hands: the connection ends.
async fn stolen(state: &AppState, org: &str, grant: &str, what: &str) -> Result<(), Refused> {
    tracing::warn!(org, grant, what, "used twice; the connection was ended");
    let how = End {
        status: "revoked",
        by: PORTAL,
        why: "Its sign-in was used twice, so it may have been copied.",
    };
    connections::end(&state.records, org, grant, how).await?;
    Ok(())
}

fn text(d: &Document, key: &str) -> String {
    d.get_str(key).unwrap_or_default().to_owned()
}

/// `resource` may be repeated when asking for tokens; it must name the portal the person allowed.
fn same_portal(state: &AppState, p: &Params, portal: &str) -> Result<(), Refused> {
    match p.get("resource") {
        Some(r) if portal_of(state, r).as_deref() != Some(portal) => Err(refused(
            "invalid_target",
            "The person allowed another portal.",
        )),
        _ => Ok(()),
    }
}

/// What a refresh token remembers next to its grant.
struct Session {
    client: String,
    portal: String,
    place: String,
}

async fn from_code(state: &AppState, ext: &Mcp, p: &Params) -> Result<Json<Value>, Refused> {
    let gone = || {
        refused(
            "invalid_grant",
            "This code is not valid any more. Sign in again.",
        )
    };
    let code = param(p, "code")?;
    let codes = coll(&state.records.db, CODES);
    let id = mcp_access::hash(code);
    // Whatever is wrong below, the code is used up now.
    let Some(d) = codes
        .find_one_and_update(
            doc! { "_id": &id, "usedAt": null },
            doc! { "$set": { "usedAt": DateTime::now() } },
        )
        .await?
    else {
        // Marked first, for a first use that is still making its connection.
        if let Some(d) = codes
            .find_one_and_update(doc! { "_id": &id }, doc! { "$set": { "reused": true } })
            .await?
            && let Ok(grant) = d.get_str("grant")
        {
            stolen(state, &text(&d, "org"), grant, "code").await?;
        }
        return Err(gone());
    };
    let client_id = param(p, "client_id")?;
    let age = now_ms()
        - d.get_datetime("createdAt")
            .map_or(0, |t| t.timestamp_millis());
    if age > CODE_MS
        || text(&d, "client") != client_id
        || p.get("redirect_uri").map(String::as_str) != d.get_str("redirect").ok()
    {
        return Err(gone());
    }
    let verifier = param(p, "code_verifier")?;
    let proof = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    if !(43..=128).contains(&verifier.len()) || proof != text(&d, "challenge") {
        return Err(refused(
            "invalid_grant",
            "The code_verifier does not match.",
        ));
    }
    let session = Session {
        client: client_id.to_owned(),
        portal: text(&d, "portal"),
        place: text(&d, "place"),
    };
    same_portal(state, p, &session.portal)?;
    let user = mcp_access::plain_user(&state.auth, &text(&d, "email"), &text(&d, "person"));
    let org = text(&d, "org");
    let (_, why) = refusal(state, &user, &org, &session.portal, &session.place).await?;
    if let Some(why) = why {
        return Err(refused("invalid_grant", why));
    }
    let grant = connections::open(
        &state.records,
        New {
            org: &org,
            user: &user,
            name: &text(&d, "name"),
            portals: vec![session.portal.clone()],
            write: d.get_bool("write").unwrap_or(false),
            hash: None,
            expires_at: DateTime::from_millis(now_ms() + LONGEST_MS),
            returns_to: Some(&session.place),
        },
    )
    .await?
    .1;
    let marked = codes
        .find_one_and_update(doc! { "_id": &id }, doc! { "$set": { "grant": &grant.id } })
        .return_document(ReturnDocument::After)
        .await?;
    if marked.is_some_and(|d| d.get_bool("reused").unwrap_or(false)) {
        stolen(state, &org, &grant.id, "code").await?;
        return Err(gone());
    }
    replace_older(state, &user, &org, &session).await?;
    coll(&state.records.db, CLIENTS)
        .update_one(
            doc! { "_id": client_id },
            doc! { "$set": { "usedAt": DateTime::now() } },
        )
        .await?;
    tokens(state, ext, &grant, &session, grant.write).await
}

/// The same app signing in again replaces its older connection of this person to this portal. The new one has no
/// refresh token yet, so it is not among them.
async fn replace_older(
    state: &AppState,
    user: &User,
    org: &str,
    session: &Session,
) -> Result<(), Refused> {
    let older: Vec<Bson> = coll(&state.records.db, REFRESH)
        .distinct(
            "grant",
            doc! { "client": &session.client, "org": org, "email": &user.email, "portal": &session.portal },
        )
        .await?;
    for old in older.iter().filter_map(Bson::as_str) {
        let how = End {
            status: "revoked",
            by: &user.email,
            why: "The app was connected again.",
        };
        connections::end(&state.records, org, old, how).await?;
    }
    Ok(())
}

async fn from_refresh(state: &AppState, ext: &Mcp, p: &Params) -> Result<Json<Value>, Refused> {
    let gone = || {
        refused(
            "invalid_grant",
            "This connection does not work any more. Sign in again.",
        )
    };
    let refresh = coll(&state.records.db, REFRESH);
    let (old, client_id) = (param(p, "refresh_token")?, param(p, "client_id")?);
    let id = mcp_access::hash(old);
    let Some(d) = refresh.find_one(doc! { "_id": &id }).await? else {
        return Err(gone());
    };
    let (org, grant_id) = (text(&d, "org"), text(&d, "grant"));
    if d.get_datetime("usedAt").is_ok() {
        stolen(state, &org, &grant_id, "refresh token").await?;
        return Err(gone());
    }
    let expires = d
        .get_datetime("expiresAt")
        .map_or(0, |t| t.timestamp_millis());
    if expires <= now_ms() || text(&d, "client") != client_id {
        return Err(gone());
    }
    let grant = mcp_access::grant(&state.records.db, &grant_id)
        .await?
        .filter(|g| !g.revoked && g.expires_at > now_ms())
        .ok_or_else(gone)?;
    let session = Session {
        client: client_id.to_owned(),
        portal: text(&d, "portal"),
        place: text(&d, "place"),
    };
    same_portal(state, p, &session.portal)?;
    // The app may ask for less than the person allowed, never for more.
    let write = p.get("scope").map_or(grant.write, |s| {
        s.split_whitespace().any(|s| s == SCOPE_WRITE)
    });
    if write && !grant.write {
        return Err(refused("invalid_scope", "The person allowed only reading."));
    }
    let user = mcp_access::plain_user(&state.auth, &grant.email, &grant.name);
    let (_, why) = refusal(state, &user, &org, &session.portal, &session.place).await?;
    if let Some(why) = why {
        return Err(refused("invalid_grant", why));
    }
    let burnt = refresh
        .update_one(
            doc! { "_id": &id, "usedAt": null },
            doc! { "$set": { "usedAt": DateTime::now() } },
        )
        .await?;
    if burnt.modified_count == 0 {
        stolen(state, &org, &grant_id, "refresh token").await?;
        return Err(gone());
    }
    tokens(state, ext, &grant, &session, write).await
}

async fn tokens(
    state: &AppState,
    ext: &Mcp,
    grant: &Grant,
    session: &Session,
    write: bool,
) -> Result<Json<Value>, Refused> {
    let now = now_ms();
    let refresh = token(32);
    coll(&state.records.db, REFRESH)
        .insert_one(doc! {
            "_id": mcp_access::hash(&refresh), "grant": &grant.id, "client": &session.client, "org": &grant.org,
            "email": &grant.email, "portal": &session.portal, "place": &session.place, "usedAt": null,
            "createdAt": DateTime::now(), "expiresAt": DateTime::from_millis((now + IDLE_MS).min(grant.expires_at)),
        })
        .await?;
    let scope = if write {
        format!("{SCOPE_READ} {SCOPE_WRITE}")
    } else {
        SCOPE_READ.to_owned()
    };
    let iat = u64::try_from(now / 1000).unwrap_or(0);
    let claims = Claims {
        iss: mcp_access::issuer(&state.cfg),
        aud: mcp_access::resource(&state.cfg, &session.portal),
        sub: grant.email.clone(),
        name: grant.name.clone(),
        org: grant.org.clone(),
        scope: scope.clone(),
        gid: grant.id.clone(),
        client_id: session.client.clone(),
        client: grant.client.clone(),
        iat,
        exp: iat + ACCESS_TTL,
        jti: token(12),
    };
    let signed = ext
        .signer()
        .and_then(|s| s.sign(&claims))
        .map_err(|e| ApiError::internal(&e))?;
    Ok(Json(json!({
        "access_token": signed, "token_type": "Bearer", "expires_in": ACCESS_TTL, "refresh_token": refresh, "scope": scope,
    })))
}

/// `POST /api/oauth/revoke` (RFC 7009): an app that gives its refresh token back ends its connection. The answer is the
/// same for a token that is not known.
async fn give_back(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    body: Result<Form<Params>, FormRejection>,
) -> Result<StatusCode, Refused> {
    let p = form(&state, &method, &headers, body)?;
    let given = param(&p, "token")?;
    let row = coll(&state.records.db, REFRESH)
        .find_one(doc! { "_id": mcp_access::hash(given) })
        .await?;
    if let Some(d) =
        row.filter(|d| p.get("client_id").map(String::as_str) == d.get_str("client").ok())
    {
        let how = End {
            status: "revoked",
            by: PORTAL,
            why: "The app signed out.",
        };
        connections::end(&state.records, &text(&d, "org"), &text(&d, "grant"), how).await?;
    }
    Ok(StatusCode::OK)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn apps_send_people_only_to_safe_places() {
        for (uri, place) in [
            ("https://claude.ai/api/mcp/auth_callback", Some("claude.ai")),
            (
                "https://chatgpt.com/connector_platform_oauth_redirect",
                Some("chatgpt.com"),
            ),
            ("http://localhost:33418/callback", Some("localhost")),
            ("http://127.0.0.1:1234/", Some("localhost")),
            ("http://[::1]:1234/cb", Some("localhost")),
            (
                "cursor://anysphere.cursor-retrieval/oauth/callback",
                Some("cursor"),
            ),
            ("com.example.app:/oauth", Some("com.example.app")),
            ("http://evil.example/cb", None),
            ("http://localhost.evil.example/cb", None),
            ("https://claude.ai@evil.example/cb", None),
            ("https://claude.ai/cb#part", None),
            ("javascript:alert(1)", None),
            ("data:text/html,hi", None),
            ("file:///etc/passwd", None),
            ("https://a.example/ b", None),
            ("not an address", None),
            ("/relative", None),
        ] {
            assert_eq!(return_place(uri).as_deref(), place, "{uri}");
        }
        assert_eq!(
            return_place(&format!("https://a.example/{}", "x".repeat(1000))),
            None
        );
        for ok in ["claude.ai", "localhost", "cursor", "a-b.example"] {
            assert!(known_return(ok), "{ok}");
        }
        for bad in [
            "",
            "claude-x",
            "https://claude.ai",
            "claude.ai/x",
            "-a.example",
            "a..b",
            "a-.example",
        ] {
            assert!(!known_return(bad), "{bad}");
        }
    }

    #[test]
    fn names_are_cleaned_for_showing() {
        assert_eq!(
            clean("  Cl\u{202e}au\u{200b}de\n  Desktop ", 60),
            "Claude Desktop"
        );
        assert_eq!(clean("abcdef", 3), "abc");
        assert_eq!(clean("\u{0000}", 3), "");
    }

    #[test]
    fn answers_go_back_with_state_and_issuer() {
        let asked = Asked {
            redirect_uri: "https://a.example/cb?keep=1".into(),
            state: Some("s&1".into()),
            ..Asked::default()
        };
        assert_eq!(
            back(&asked, "https://mcp.example", &[("code", "c")]).unwrap(),
            "https://a.example/cb?keep=1&code=c&state=s%261&iss=https%3A%2F%2Fmcp.example"
        );
    }
}
