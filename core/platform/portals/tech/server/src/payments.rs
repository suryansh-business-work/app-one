//! Payments: the Razorpay account DashApp collects its clients' invoices with, set by platform admins only. The key
//! secret and the webhook secret are sealed with `PAYMENTS_KEY` (shared with the Client portal and nobody else) before
//! they are saved, so the record, its `tech.payment-gateways.*` events and the audit log hold only ciphertext. The
//! Client portal learns the settings from those events: portals never call each other.

use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::routing::get;
use axum::{Json, Router};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::records::{Actor, Outcome, RecordView};
use portal_engine::seal::{Sealer, mask};
use portal_engine::values::FieldErrors;
use serde_json::{Map, Value, json};
use std::sync::Arc;

pub const MODULE: &str = "payment-gateways";
/// The associated data of the sealed credentials; the Client portal opens them with the same.
pub const AAD: &str = "dashapp-payments:razorpay";
/// Where Razorpay sends payment events (Razorpay Dashboard → Webhooks).
pub const WEBHOOK_URL: &str = "https://client.dashapp.cloud/api/client/razorpay/webhook";

/// `PAYMENTS_KEY`, when the deployment sets one (with `PORTAL_DEV=1`, the engine's development key).
#[derive(Clone, Default)]
pub struct Payments(pub Option<Arc<Sealer>>);

impl Payments {
    pub fn from_env() -> Self {
        Self(Sealer::from_env("PAYMENTS_KEY").ok().map(Arc::new))
    }
}

pub fn router(p: Payments) -> Router<AppState> {
    Router::new()
        .route("/o/{org}/tech/payments", get(read).put(write))
        .layer(axum::Extension(p))
}

async fn platform_admin(state: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<String> {
    let (user, _) = state.org(headers, org).await?;
    if user.admin {
        Ok(user.email)
    } else {
        Err(ApiError::forbidden(
            "Only dashapp platform admins can change how clients pay.",
        ))
    }
}

/// The one Razorpay record (the newest, should there ever be more).
async fn current(state: &AppState, org: &str) -> ApiResult<Option<RecordView>> {
    let mut all = state.records.all(org, MODULE, &Map::new()).await?;
    all.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    Ok(all.into_iter().next())
}

fn s(v: &Map<String, Value>, k: &str) -> String {
    v.get(k)
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned()
}

/// What the page shows: never a secret, only whether each is set and the key id masked past its prefix.
pub fn view(r: Option<&RecordView>, sealer: Option<&Sealer>) -> Value {
    let open = |r: &RecordView| -> Map<String, Value> {
        let sealed = s(&r.values, "credentials");
        URL_SAFE_NO_PAD
            .decode(sealed)
            .ok()
            .and_then(|b| sealer.and_then(|k| k.open(&b, AAD).ok()))
            .unwrap_or_default()
    };
    let creds = r.map(open).unwrap_or_default();
    let set = |k: &str| {
        creds
            .get(k)
            .and_then(Value::as_str)
            .is_some_and(|v| !v.is_empty())
    };
    json!({
        "configured": sealer.is_some(),
        "provider": "razorpay",
        "enabled": r.is_some_and(|r| r.values.get("enabled") == Some(&Value::Bool(true))),
        "keyId": r.map(|r| s(&r.values, "keyId")).unwrap_or_default(),
        "mode": r.map(|r| s(&r.values, "mode")).unwrap_or_else(|| "test".into()),
        "keySecretSet": set("keySecret"),
        "webhookSecretSet": set("webhookSecret"),
        "keySecretHint": creds.get("keySecret").and_then(Value::as_str).map(mask),
        "webhookUrl": WEBHOOK_URL,
        "updatedAt": r.map(|r| r.updated_at.clone()),
        "updatedBy": r.map(|r| r.updated_by.clone()),
        "version": r.map(|r| r.version),
    })
}

/// The checked form: key id, mode, the new key secret and webhook secret (None keeps the stored one), enabled.
pub type Checked = (String, String, Option<String>, Option<String>, bool);

/// Checks the form: a Razorpay key id (`rzp_test_…` or `rzp_live_…`), and both secrets the first time.
pub fn check(body: &Value, had_secret: bool, had_webhook: bool) -> Result<Checked, FieldErrors> {
    let text = |k: &str| {
        body.get(k)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_owned)
    };
    let mut errors = FieldErrors::new();
    let key_id = text("keyId").unwrap_or_default();
    let mode = if key_id.starts_with("rzp_live_") {
        "live"
    } else if key_id.starts_with("rzp_test_") {
        "test"
    } else {
        errors.insert("keyId".into(), "Paste the Key Id from Razorpay → Account & Settings → API Keys (rzp_live_… or rzp_test_…).".into());
        ""
    };
    if key_id.len() > 60
        || key_id
            .chars()
            .any(|c| !c.is_ascii_alphanumeric() && c != '_')
    {
        errors.insert(
            "keyId".into(),
            "A Razorpay key id has only letters, digits and underscores.".into(),
        );
    }
    let secret = text("keySecret");
    if secret.is_none() && !had_secret {
        errors.insert(
            "keySecret".into(),
            "Paste the Key Secret shown when the key was generated.".into(),
        );
    }
    if secret.as_ref().is_some_and(|v| v.len() > 200) {
        errors.insert(
            "keySecret".into(),
            "This is too long for a Razorpay key secret.".into(),
        );
    }
    let webhook = text("webhookSecret");
    if webhook.is_none() && !had_webhook {
        errors.insert(
            "webhookSecret".into(),
            "Set a webhook secret in Razorpay → Webhooks and paste it here.".into(),
        );
    }
    if webhook.as_ref().is_some_and(|v| v.len() > 200) {
        errors.insert(
            "webhookSecret".into(),
            "Keep the webhook secret under 200 characters.".into(),
        );
    }
    let enabled = body.get("enabled").and_then(Value::as_bool).unwrap_or(true);
    if errors.is_empty() {
        Ok((key_id, mode.into(), secret, webhook, enabled))
    } else {
        Err(errors)
    }
}

async fn read(
    State(state): State<AppState>,
    axum::Extension(p): axum::Extension<Payments>,
    Path(org): Path<String>,
    headers: HeaderMap,
) -> ApiResult<Json<Value>> {
    platform_admin(&state, &headers, &org).await?;
    let r = current(&state, &org).await?;
    Ok(Json(view(r.as_ref(), p.0.as_deref())))
}

async fn write(
    State(state): State<AppState>,
    axum::Extension(p): axum::Extension<Payments>,
    Path(org): Path<String>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> ApiResult<Json<Value>> {
    let by = platform_admin(&state, &headers, &org).await?;
    let Some(sealer) = p.0.as_deref() else {
        return Err(ApiError::new(
            axum::http::StatusCode::SERVICE_UNAVAILABLE,
            "PAYMENTS_KEY is not set on the server, so keys cannot be stored safely.",
        ));
    };
    let r = current(&state, &org).await?;
    let mut creds = r
        .as_ref()
        .map(|r| s(&r.values, "credentials"))
        .and_then(|c| URL_SAFE_NO_PAD.decode(c).ok())
        .and_then(|b| sealer.open(&b, AAD).ok())
        .unwrap_or_default();
    let had = |k: &str| {
        creds
            .get(k)
            .and_then(Value::as_str)
            .is_some_and(|v| !v.is_empty())
    };
    let (key_id, mode, secret, webhook, enabled) =
        check(&body, had("keySecret"), had("webhookSecret")).map_err(ApiError::invalid)?;
    if let Some(v) = secret {
        creds.insert("keySecret".into(), Value::String(v));
    }
    if let Some(v) = webhook {
        creds.insert("webhookSecret".into(), Value::String(v));
    }
    let sealed = URL_SAFE_NO_PAD.encode(
        sealer
            .seal(&creds, AAD)
            .map_err(|e| ApiError::internal(&e))?,
    );
    let mut values = Map::new();
    values.insert("name".into(), json!("Razorpay"));
    values.insert("provider".into(), json!("razorpay"));
    values.insert("keyId".into(), json!(key_id));
    values.insert("mode".into(), json!(mode));
    values.insert("enabled".into(), json!(enabled));
    values.insert("credentials".into(), json!(sealed));
    let actor = Actor::person(&by);
    let saved = match &r {
        None => {
            state
                .records
                .create(&org, MODULE, &values, None, &actor)
                .await?
        }
        Some(r) => match state
            .records
            .update(&org, MODULE, &r.id, &values, r.version, &actor)
            .await?
        {
            Outcome::Done(v) => v,
            Outcome::NotFound => {
                return Err(ApiError::not_found(
                    "The payment settings were removed. Reload.",
                ));
            }
            Outcome::Conflict(_) => return Err(ApiError::conflict(json!(null))),
        },
    };
    Ok(Json(view(Some(&saved), Some(sealer))))
}
