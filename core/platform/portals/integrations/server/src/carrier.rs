//! What a carrier keeps about the account: the credit left, the calls it placed, and the last two steps of a sign-in
//! code (send it again, check it).

use crate::Integrations;
use crate::calls::logged;
use crate::health::{TESTING, testing};
use crate::http::{Ctx, json_or_error};
use crate::messaging::{exotel_host, intl_digits, msg91_refusal};
use crate::oauth::value_str;
use crate::routes::{Ext, find, manager};
use crate::store::{self, Conn};
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::routing::{get, post};
use axum::{Extension, Json, Router};
use mongodb::bson::doc;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::records::Records;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::sync::Arc;

pub fn routes(ext: Arc<Integrations>) -> Router<AppState> {
    Router::new()
        .route("/o/{org}/connections/{id}/balance", get(balance_route))
        .route("/o/{org}/connections/{id}/call-records", get(records_route))
        .route("/o/{org}/connections/{id}/code", post(code_route))
        .layer(Extension(ext))
}

async fn send_json(req: crate::http::Req) -> Result<Value, String> {
    json_or_error(req.send().await.map_err(|e| e.to_string())?).await
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Balance {
    pub amount: f64,
    pub currency: String,
}

pub fn has_balance(provider: &str) -> bool {
    matches!(
        provider,
        "twilio-sms"
            | "twilio-voice"
            | "plivo-sms"
            | "plivo-voice"
            | "vobiz"
            | "vonage"
            | "fast2sms"
    )
}

pub fn has_records(provider: &str) -> bool {
    matches!(
        provider,
        "twilio-voice" | "plivo-voice" | "vobiz" | "exotel"
    )
}

fn number(v: &Value) -> Option<f64> {
    v.as_f64()
        .or_else(|| value_str(v).trim().replace(',', "").parse().ok())
}

/// Signs a request the way the carrier wants it.
fn signed(c: &Conn, req: crate::http::Req) -> crate::http::Req {
    match c.provider.id.as_str() {
        "twilio-sms" | "twilio-voice" => {
            req.basic_auth(c.cfg("account_sid"), Some(c.secret("auth_token")))
        }
        "exotel" => req.basic_auth(c.cfg("api_key"), Some(c.secret("api_token"))),
        "vobiz" => req
            .header("X-Auth-ID", c.cfg("auth_id"))
            .header("X-Auth-Token", c.secret("auth_token")),
        _ => req.basic_auth(c.cfg("auth_id"), Some(c.secret("auth_token"))),
    }
}

/// The credit left on the account.
pub async fn balance(ctx: &Ctx, c: &Conn) -> Result<Balance, String> {
    let of = |amount: &Value, currency: String| {
        number(amount)
            .map(|amount| Balance { amount, currency })
            .ok_or_else(|| format!("{} did not say how much is left.", c.provider.name))
    };
    let read = |url: String| send_json(signed(c, ctx.http.get(ctx.url(&url))));
    match c.provider.id.as_str() {
        "twilio-sms" | "twilio-voice" => {
            let v = read(format!(
                "https://api.twilio.com/2010-04-01/Accounts/{}/Balance.json",
                c.cfg("account_sid")
            ))
            .await?;
            of(&v["balance"], value_str(&v["currency"]))
        }
        "plivo-sms" | "plivo-voice" => {
            let v = read(format!(
                "https://api.plivo.com/v1/Account/{}/",
                c.cfg("auth_id")
            ))
            .await?;
            of(&v["cash_credits"], "USD".into())
        }
        "vobiz" => {
            let v = read(format!(
                "https://api.vobiz.ai/api/v1/Account/{}/balance/INR",
                c.cfg("auth_id")
            ))
            .await?;
            let left = if v["available_balance"].is_null() {
                &v["balance"]
            } else {
                &v["available_balance"]
            };
            let currency = value_str(&v["currency"]);
            of(
                left,
                if currency.is_empty() {
                    "INR".into()
                } else {
                    currency
                },
            )
        }
        "vonage" => {
            let v = send_json(
                ctx.http
                    .get(ctx.url("https://rest.nexmo.com/account/get-balance"))
                    .basic_auth(c.cfg("api_key"), Some(c.secret("api_secret"))),
            )
            .await?;
            of(&v["value"], "EUR".into())
        }
        "fast2sms" => {
            let v = send_json(
                ctx.http
                    .post(ctx.url("https://www.fast2sms.com/dev/wallet"))
                    .header("authorization", c.secret("api_key")),
            )
            .await?;
            of(&v["wallet"], "INR".into())
        }
        _ => Err(format!("{} does not tell its balance.", c.provider.name)),
    }
}

/// Below what the organization wants to be warned of?
pub fn is_low(c: &Conn, b: &Balance) -> bool {
    number(&json!(c.cfg("low_balance"))).is_some_and(|least| b.amount < least)
}

/// Asks for the balance and keeps it on the connection.
pub async fn keep_balance(ext: &Integrations, records: &Records, c: &Conn) -> ApiResult<Balance> {
    let b = logged(records, c, "balance", balance(&ext.ctx, c))
        .await
        .map_err(|e| ApiError::bad_request(crate::http::truncate(&e, 300)))?;
    store::coll(&records.db)
        .update_one(
            doc! { "_id": &c.id, "org": &c.org },
            doc! { "$set": { "balance": { "amount": b.amount, "currency": &b.currency, "low": is_low(c, &b),
                "at": store::now() } } },
        )
        .await?;
    Ok(b)
}

/// A call as the carrier billed it.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct CallRecord {
    pub id: String,
    pub from: String,
    pub to: String,
    pub direction: String,
    /// The carrier's own word for how it ended.
    pub status: String,
    pub seconds: f64,
    pub cost: Option<f64>,
    pub currency: String,
    pub at: String,
}

const PAGE: usize = 20;

/// One page of the calls the carrier has, newest first, of one number when given.
pub async fn records(
    ctx: &Ctx,
    c: &Conn,
    page: usize,
    who: &str,
) -> Result<(Vec<CallRecord>, bool), String> {
    let who = if who.trim().is_empty() {
        None
    } else {
        Some(intl_digits(who)?)
    };
    let mut query: Vec<(&str, String)> = Vec::new();
    let (url, list) = match c.provider.id.as_str() {
        "twilio-voice" => {
            query.push(("PageSize", PAGE.to_string()));
            query.push(("Page", page.to_string()));
            query.extend(who.map(|w| ("To", format!("+{w}"))));
            (
                format!(
                    "https://api.twilio.com/2010-04-01/Accounts/{}/Calls.json",
                    c.cfg("account_sid")
                ),
                "/calls",
            )
        }
        "exotel" => {
            query.push(("PageSize", PAGE.to_string()));
            query.push(("Page", page.to_string()));
            query.push(("SortBy", "DateCreated:desc".into()));
            query.extend(who.map(|w| ("To", format!("+{w}"))));
            (
                format!(
                    "{}/v1/Accounts/{}/Calls.json",
                    exotel_host(c),
                    c.cfg("account_sid")
                ),
                "/Calls",
            )
        }
        "plivo-voice" => {
            query.push(("limit", PAGE.to_string()));
            query.push(("offset", (page * PAGE).to_string()));
            query.extend(who.map(|w| ("to_number", w)));
            (
                format!(
                    "https://api.plivo.com/v1/Account/{}/Call/",
                    c.cfg("auth_id")
                ),
                "/objects",
            )
        }
        "vobiz" => {
            query.push(("per_page", PAGE.to_string()));
            query.push(("page", (page + 1).to_string()));
            query.extend(who.map(|w| ("to_number", w)));
            (
                format!(
                    "https://api.vobiz.ai/api/v1/Account/{}/cdr",
                    c.cfg("auth_id")
                ),
                "/data",
            )
        }
        _ => return Err(format!("{} has no call records.", c.provider.name)),
    };
    let v = send_json(signed(c, ctx.http.get(ctx.url(&url))).query(&query)).await?;
    let rows: Vec<CallRecord> = v
        .pointer(list)
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(record)
        .collect();
    let more = rows.len() >= PAGE;
    Ok((rows, more))
}

/// The same facts under each carrier's names.
fn record(v: &Value) -> CallRecord {
    let one = |keys: &[&str]| {
        keys.iter()
            .map(|k| value_str(&v[*k]))
            .find(|s| !s.is_empty())
            .unwrap_or_default()
    };
    let cost = one(&["price", "Price", "total_amount", "total_cost", "cost"]);
    CallRecord {
        id: one(&["sid", "Sid", "call_uuid", "uuid"]),
        from: one(&["from", "From", "from_number", "caller_id_number"]),
        to: one(&["to", "To", "to_number", "destination_number"]),
        direction: one(&["direction", "Direction", "call_direction"]),
        status: one(&[
            "status",
            "Status",
            "hangup_cause_name",
            "hangup_cause",
            "call_state",
        ]),
        seconds: number(&json!(one(&[
            "duration",
            "Duration",
            "call_duration",
            "billsec"
        ])))
        .unwrap_or(0.0),
        // Twilio writes what it took as a minus.
        cost: number(&json!(cost)).map(f64::abs),
        currency: one(&["price_unit", "currency", "Currency"]).to_uppercase(),
        at: one(&[
            "start_time",
            "StartTime",
            "initiation_time",
            "answer_time",
            "end_time",
        ]),
    }
}

/// How MSG91 names the ways of sending a code again.
fn channel(name: &str) -> Result<Option<u8>, String> {
    match name {
        "" => Ok(None),
        "sms" => Ok(Some(11)),
        "voice" => Ok(Some(4)),
        "email" => Ok(Some(3)),
        "whatsapp" => Ok(Some(12)),
        _ => Err("Send it again by sms, whatsapp, voice or email.".into()),
    }
}

/// The steps after a code was sent: `resend` or `check`. The access token a right code earns stays here.
pub async fn code_step(
    ctx: &Ctx,
    c: &Conn,
    step: &str,
    reference: &str,
    code: &str,
    by: &str,
) -> Result<String, String> {
    if c.provider.id != "msg91-otp" {
        return Err(format!("{} does not check sign-in codes.", c.provider.name));
    }
    if reference.trim().is_empty() {
        return Err("Send a code first.".into());
    }
    let mut body = json!({ "widgetId": c.cfg("widget_id"), "reqId": reference.trim() });
    let path = match step {
        "resend" => {
            if let Some(ch) = channel(by)? {
                body["retryChannel"] = json!(ch);
            }
            "retryOtp"
        }
        "check" => {
            let code = code.trim();
            if !(3..=10).contains(&code.len()) || !code.chars().all(|c| c.is_ascii_digit()) {
                return Err("Type the digits of the code.".into());
            }
            body["otp"] = json!(code);
            "verifyOtp"
        }
        _ => return Err("The step is resend or check.".into()),
    };
    let v = send_json(
        ctx.http
            .post(ctx.url(&format!("https://api.msg91.com/api/v5/widget/{path}")))
            .header("authkey", c.secret("authkey"))
            .json(&body),
    )
    .await?;
    if v["type"] == "success" {
        return Ok(if step == "check" {
            "The code is right.".into()
        } else {
            "Sent again.".into()
        });
    }
    let why = msg91_refusal(&v).unwrap_or_else(|| "no reason given".into());
    Err(format!("MSG91: {why}"))
}

async fn opened(
    state: &AppState,
    ext: &Integrations,
    headers: &HeaderMap,
    org: &str,
    id: &str,
) -> ApiResult<Conn> {
    manager(state, headers, org).await?;
    testing(state, headers, org, TESTING)?;
    let d = find(state, org, id).await?;
    store::open(&ext.vault, &d).map_err(ApiError::bad_request)
}

async fn balance_route(
    State(state): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let conn = opened(&state, &ext, &headers, &org, &id).await?;
    let b = keep_balance(&ext, &state.records, &conn).await?;
    Ok(Json(json!({ "balance": b, "low": is_low(&conn, &b) })))
}

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct RecordsQuery {
    pub page: usize,
    /// Only calls to this number.
    pub number: String,
}

pub async fn read_records(
    ext: &Integrations,
    r: &Records,
    conn: &Conn,
    q: &RecordsQuery,
) -> ApiResult<Value> {
    let page = q.page.min(500);
    let (rows, more) = logged(
        r,
        conn,
        "call records",
        records(&ext.ctx, conn, page, &q.number),
    )
    .await
    .map_err(|e| ApiError::bad_request(crate::http::truncate(&e, 300)))?;
    Ok(json!({ "records": rows, "page": page, "more": more }))
}

async fn records_route(
    State(state): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Query(q): Query<RecordsQuery>,
) -> ApiResult<Json<Value>> {
    let conn = opened(&state, &ext, &headers, &org, &id).await?;
    Ok(Json(read_records(&ext, &state.records, &conn, &q).await?))
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct CodeBody {
    step: String,
    /// The reference of the send.
    reference: String,
    code: String,
    channel: String,
}

async fn code_route(
    State(state): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(b): Json<CodeBody>,
) -> ApiResult<Json<Value>> {
    let conn = opened(&state, &ext, &headers, &org, &id).await?;
    let purpose = if b.step == "check" {
        "check code"
    } else {
        "send code again"
    };
    let said = logged(
        &state.records,
        &conn,
        purpose,
        code_step(&ext.ctx, &conn, &b.step, &b.reference, &b.code, &b.channel),
    )
    .await;
    Ok(Json(
        json!({ "ok": said.is_ok(), "message": said.unwrap_or_else(|e| e) }),
    ))
}
