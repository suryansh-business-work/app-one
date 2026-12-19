//! Webhooks: who gets which events, and the secret every delivery is signed with. The secret is shown once, when it is
//! made; stored is only a sealed copy (the signature needs the real one), in a table no route answers from.

use crate::catalogue::check_events;
use crate::common::{HOOKS, SECRETS, known, live, short, text, words};
use crate::net;
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use hmac::{Hmac, KeyInit, Mac};
use mongodb::bson::{Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::mcp::schemars;
use portal_engine::records::{Actor, Outcome, RecordView, Records};
use portal_engine::seal::{self, Sealer};
use portal_engine::values::FieldErrors;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};

/// The most webhooks of one organization: each one is a call for every event it wants.
const MAX_HOOKS: u64 = 25;
/// A key of its own for the signing secrets (32 bytes, base64).
const SEAL_VAR: &str = "DEVELOPERS_SEAL_KEY";

/// What a form, the API or an AI app sends to make or change a webhook. When changing, what is left out stays.
#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
pub struct Change {
    /// What the webhook is for.
    #[serde(default)]
    pub name: Option<String>,
    /// A public https address.
    #[serde(default)]
    pub url: Option<String>,
    /// Names from the event list, such as `crm.deals.created`, or `crm.deals.*` for all of a module.
    #[serde(default)]
    pub events: Option<Vec<String>>,
    /// active or paused.
    #[serde(default)]
    pub status: Option<String>,
    /// The version that was read: refused when it changed since.
    #[serde(default)]
    pub version: Option<i64>,
}

/// The keys that seal secrets: the first one seals, every one may open. Without a key of its own the portal derives
/// one from its operator token, so webhooks work from the first day.
fn sealers() -> Vec<Sealer> {
    let mut all = Vec::new();
    if let Ok(s) = Sealer::from_env(SEAL_VAR) {
        all.push(s);
    }
    if let Ok(token) = std::env::var("MCP_TOKEN")
        && token.len() >= 24
    {
        let derived = Sha256::digest(format!("developers-webhook-secrets|{token}").as_bytes());
        all.extend(Sealer::from_base64(&STANDARD.encode(derived), SEAL_VAR));
    }
    if cfg!(test) {
        all.extend(Sealer::from_base64(seal::DEV_KEY, SEAL_VAR));
    }
    all
}

fn place(org: &str, id: &str) -> String {
    format!("{org}|webhook|{id}")
}

fn secrets(records: &Records) -> mongodb::Collection<Document> {
    records.db.collection(SECRETS)
}

/// Makes a new secret for a webhook in place of any old one, and answers it.
async fn make_secret(records: &Records, org: &str, id: &str) -> ApiResult<String> {
    let secret = format!("whsec_{}", seal::token(24));
    let keys = sealers();
    let sealer = keys.first().ok_or_else(|| {
        ApiError::internal(&format!(
            "{SEAL_VAR} is not set, so signing secrets cannot be kept"
        ))
    })?;
    let sealed = sealer
        .seal_text(&secret, &place(org, id))
        .map_err(|e| ApiError::internal(&e))?;
    secrets(records)
        .replace_one(
            doc! { "_id": id },
            doc! { "_id": id, "org": org, "sealed": sealed },
        )
        .upsert(true)
        .await?;
    Ok(secret)
}

/// The signing secret of a webhook, or why there is none to sign with.
pub async fn secret(records: &Records, org: &str, id: &str) -> ApiResult<Result<String, String>> {
    let row = secrets(records)
        .find_one(doc! { "_id": id, "org": org })
        .await?;
    let Some(row) = row else {
        return Ok(Err("It has no signing secret yet. Make one.".into()));
    };
    let sealed = row.get_str("sealed").unwrap_or_default();
    let opened = sealers()
        .iter()
        .find_map(|s| s.open_text(sealed, &place(org, id)).ok());
    Ok(opened.ok_or_else(|| "Its signing secret cannot be read any more. Make a new one.".into()))
}

/// `t=<seconds>,v1=<hex HMAC-SHA256 of "<seconds>.<body>">`: what the receiver checks with the secret.
pub fn signature(secret: &str, seconds: i64, body: &str) -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes())
        .unwrap_or_else(|_| unreachable!("HMAC takes a key of any length"));
    mac.update(format!("{seconds}.{body}").as_bytes());
    format!(
        "t={seconds},v1={}",
        hex::encode(mac.finalize().into_bytes())
    )
}

/// A webhook as the API and AI apps see it.
pub fn view(hook: &RecordView) -> Value {
    let v = &hook.values;
    json!({
        "id": hook.id, "name": v.get("name"), "url": v.get("url"), "events": words(v, "events"),
        "status": v.get("status"), "failures": v.get("failures"), "lastDelivery": v.get("lastDelivery"),
        "lastSuccessAt": v.get("lastSuccessAt"), "lastFailureAt": v.get("lastFailureAt"),
        "lastError": v.get("lastError"), "secretHint": v.get("secretHint"), "version": hook.version,
    })
}

fn gone() -> ApiError {
    ApiError::not_found("There is no webhook like that.")
}

pub async fn find(records: &Records, org: &str, id: &str) -> ApiResult<RecordView> {
    live(records, org, HOOKS, id).await?.ok_or_else(gone)
}

/// Checks what was sent and puts it into the values; every wrong field is named at once.
fn apply(
    records: &Records,
    values: &mut Map<String, Value>,
    c: &Change,
    new: bool,
) -> ApiResult<()> {
    let mut wrong = FieldErrors::new();
    if new || c.name.is_some() {
        let name = c.name.as_deref().unwrap_or_default().trim();
        if (1..=80).contains(&name.chars().count()) {
            values.insert("name".into(), json!(name));
        } else {
            wrong.insert(
                "name".into(),
                "Say what it is for, in 1 to 80 characters.".into(),
            );
        }
    }
    if new || c.url.is_some() {
        let url = c.url.as_deref().unwrap_or_default().trim();
        match net::address(url) {
            Ok(_) => {
                values.insert("url".into(), json!(url));
            }
            Err(e) => {
                wrong.insert("url".into(), e);
            }
        }
    }
    if new || c.events.is_some() {
        match check_events(
            &records.definitions(),
            c.events.as_deref().unwrap_or_default(),
        ) {
            Ok(events) => {
                values.insert("events".into(), json!(events));
            }
            Err(e) => {
                wrong.insert("events".into(), e);
            }
        }
    }
    match c.status.as_deref() {
        None => {}
        Some(s @ ("active" | "paused")) => {
            values.insert("status".into(), json!(s));
            values.insert("failures".into(), json!(0));
        }
        Some(_) => {
            wrong.insert("status".into(), "Choose active or paused.".into());
        }
    }
    if wrong.is_empty() {
        Ok(())
    } else {
        Err(ApiError::invalid(wrong))
    }
}

/// Makes a webhook. Its secret is in this one answer only.
pub async fn create(
    records: &Records,
    org: &str,
    c: &Change,
    actor: &Actor,
) -> ApiResult<(RecordView, String)> {
    let mut values = Map::new();
    values.insert("status".into(), json!("active"));
    apply(records, &mut values, c, true)?;
    let have = records
        .coll(HOOKS)
        .count_documents(doc! { "orgId": org, "deletedAt": null })
        .await?;
    if have >= MAX_HOOKS {
        return Err(ApiError::bad_request(format!(
            "An organization has at most {MAX_HOOKS} webhooks. Delete one first."
        )));
    }
    values.insert("failures".into(), json!(0));
    values.insert("owner".into(), json!(short(&actor.email, 200)));
    let made = records.create(org, HOOKS, &values, None, actor).await?;
    match new_secret_for(records, org, &made, actor).await {
        Ok(done) => Ok(done),
        Err(e) => {
            // Without a secret it would never send anything: take it away again.
            let _ = records
                .set_deleted(org, HOOKS, &made.id, true, None, actor)
                .await;
            Err(e)
        }
    }
}

async fn save(
    records: &Records,
    org: &str,
    hook: &RecordView,
    values: &Map<String, Value>,
    version: i64,
    actor: &Actor,
) -> ApiResult<RecordView> {
    let values = known(records, HOOKS, values)?;
    match records
        .update(org, HOOKS, &hook.id, &values, version, actor)
        .await?
    {
        Outcome::Done(r) => Ok(r),
        Outcome::NotFound => Err(gone()),
        Outcome::Conflict(now) => Err(ApiError::conflict(now.json())),
    }
}

pub async fn change(
    records: &Records,
    org: &str,
    id: &str,
    c: &Change,
    actor: &Actor,
) -> ApiResult<RecordView> {
    let hook = find(records, org, id).await?;
    let mut values = hook.values.clone();
    apply(records, &mut values, c, false)?;
    save(
        records,
        org,
        &hook,
        &values,
        c.version.unwrap_or(hook.version),
        actor,
    )
    .await
}

async fn new_secret_for(
    records: &Records,
    org: &str,
    hook: &RecordView,
    actor: &Actor,
) -> ApiResult<(RecordView, String)> {
    let secret = make_secret(records, org, &hook.id).await?;
    let mut values = hook.values.clone();
    values.insert("secretHint".into(), json!(seal::mask(&secret)));
    let saved = save(records, org, hook, &values, hook.version, actor).await?;
    Ok((saved, secret))
}

/// A new secret in place of the old one, which stops at once.
pub async fn new_secret(
    records: &Records,
    org: &str,
    id: &str,
    actor: &Actor,
) -> ApiResult<(RecordView, String)> {
    let hook = find(records, org, id).await?;
    new_secret_for(records, org, &hook, actor).await
}

pub async fn remove(records: &Records, org: &str, id: &str, actor: &Actor) -> ApiResult<()> {
    let hook = find(records, org, id).await?;
    records
        .set_deleted(org, HOOKS, &hook.id, true, None, actor)
        .await?;
    secrets(records)
        .delete_one(doc! { "_id": id, "org": org })
        .await?;
    Ok(())
}

/// Every webhook of the organization, by name.
pub async fn all(records: &Records, org: &str) -> ApiResult<Vec<RecordView>> {
    let mut list = records.all(org, HOOKS, &Map::new()).await?;
    list.sort_by_key(|h| text(&h.values, "name").to_lowercase());
    Ok(list)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_signature_is_the_hmac_of_time_and_body() {
        let s = signature("whsec_test", 1_700_000_000, "{\"a\":1}");
        assert_eq!(
            s,
            signature("whsec_test", 1_700_000_000, "{\"a\":1}"),
            "the same every time"
        );
        let hex = s.strip_prefix("t=1700000000,v1=").unwrap();
        assert_eq!(hex.len(), 64);
        for other in [
            signature("whsec_other", 1_700_000_000, "{\"a\":1}"),
            signature("whsec_test", 1_700_000_001, "{\"a\":1}"),
            signature("whsec_test", 1_700_000_000, "{\"a\":2}"),
        ] {
            assert_ne!(s, other);
        }
    }

    #[test]
    fn a_sealed_secret_opens_only_in_its_own_place() {
        let keys = sealers();
        let sealed = keys[0].seal_text("whsec_x", &place("acme", "h1")).unwrap();
        assert_eq!(
            keys[0].open_text(&sealed, &place("acme", "h1")).unwrap(),
            "whsec_x"
        );
        assert!(keys[0].open_text(&sealed, &place("other", "h1")).is_err());
    }
}
