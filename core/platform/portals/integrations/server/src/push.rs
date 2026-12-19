//! Push: a customer's notification of the Marketing portal, sent to the phones and browsers that customer allowed
//! notifications on. Apps get it through Firebase Cloud Messaging; browsers that subscribed with the organization's
//! own VAPID keys get a push without content, and the site's service worker shows the newest notification.
//!
//! Marketing tells of every device (`marketing.push-devices.*`); their tokens are kept sealed. A token the push
//! service no longer knows is dropped and told (`integrations.push-tokens.expired`).

use crate::Integrations;
use crate::adapters::Sent;
use crate::calls;
use crate::dispatch;
use crate::http::{Ctx, may_retry, provider_message, truncate};
use crate::inbound;
use crate::oauth::value_str;
use crate::store::{self, Conn};
use crate::stores::{google_token, pem, service_account};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use futures::TryStreamExt;
use jsonwebtoken::{Algorithm, DecodingKey, EncodingKey, Header, encode};
use mongodb::bson::{Document, doc};
use mongodb::{Database, IndexModel};
use portal_engine::events::Envelope;
use portal_engine::records::Records;
use serde_json::{Map, Value, json};
use std::time::{SystemTime, UNIX_EPOCH};

const DEVICES: &str = "_push_devices";
pub const MODULE: &str = "customer-notifications";
/// More devices than one person has: the newest get it.
const MAX_DEVICES: i64 = 20;
const FCM_SCOPE: &str = "https://www.googleapis.com/auth/firebase.messaging";

#[cfg(test)]
pub fn supported(id: &str) -> bool {
    matches!(id, "fcm" | "web-push")
}

pub fn bindings() -> Vec<String> {
    let mut all = vec![format!("marketing.{MODULE}.created")];
    all.extend(
        ["created", "updated", "deleted", "restored"]
            .map(|a| format!("marketing.push-devices.{a}")),
    );
    all
}

pub async fn init(db: &Database) -> mongodb::error::Result<()> {
    db.collection::<Document>(DEVICES)
        .create_index(
            IndexModel::builder()
                .keys(doc! { "org": 1, "person": 1, "at": -1 })
                .build(),
        )
        .await?;
    Ok(())
}

fn devices(records: &Records) -> mongodb::Collection<Document> {
    records.db.collection(DEVICES)
}

fn aad(org: &str, id: &str) -> String {
    format!("push|{org}|{id}")
}

fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

/// Keeps, changes or forgets a device Marketing tells of.
pub async fn on_device(ext: &Integrations, records: &Records, ev: &Envelope) -> Result<(), String> {
    let Some(id) = ev.data.get("id").and_then(Value::as_str) else {
        return Ok(());
    };
    let org = ev.org_id.as_str();
    let key = format!("{org}|{id}");
    if ev.kind.ends_with(".deleted") {
        devices(records)
            .delete_one(doc! { "_id": key })
            .await
            .map_err(|e| e.to_string())?;
        return Ok(());
    }
    let values = ev.data.get("values").cloned().unwrap_or_default();
    let person = value_str(&values["person"]).trim().to_lowercase();
    let token = value_str(&values["token"]).trim().to_owned();
    if person.is_empty() || token.is_empty() {
        // Nobody's device gets nothing: after a sign-out it is nobody's.
        devices(records)
            .delete_one(doc! { "_id": key })
            .await
            .map_err(|e| e.to_string())?;
        return Ok(());
    }
    let mut secret = Map::new();
    let slot = slot_of(&token);
    secret.insert("token".into(), json!(token));
    let sealed = ext.vault.seal(&secret, &aad(org, id))?;
    devices(records)
        .update_one(
            doc! { "_id": key },
            doc! { "$set": { "org": org, "device": id, "person": person, "slot": slot,
                "platform": value_str(&values["platform"]), "token": store::binary(sealed), "at": store::now() } },
        )
        .upsert(true)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Does the notification's customer have a device that takes push?
pub async fn has_device(
    records: &Records,
    org: &str,
    values: &Map<String, Value>,
) -> Result<bool, String> {
    let person = values
        .get("person")
        .map(value_str)
        .unwrap_or_default()
        .trim()
        .to_lowercase();
    if person.is_empty() {
        return Ok(false);
    }
    let found = devices(records)
        .find_one(doc! { "org": org, "person": person })
        .await
        .map_err(|e| e.to_string())?;
    Ok(found.is_some())
}

/// A browser's own subscription is JSON with an endpoint; everything else is an FCM token.
fn slot_of(token: &str) -> &'static str {
    if token.starts_with('{') {
        "web-push"
    } else {
        "push"
    }
}

/// What a notification says.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Note {
    pub id: String,
    pub title: String,
    pub body: String,
    pub link: String,
    pub actions: String,
}

/// How a device answered.
#[derive(Debug, PartialEq)]
pub enum Answer {
    Took(String),
    /// The push service no longer knows the device.
    Gone(String),
    Failed(String),
}

/// The FCM access token, kept until it runs out.
async fn fcm_token(ctx: &Ctx, conn: &mut Conn, account: &Value) -> Result<String, String> {
    let of = value_str(&account["private_key_id"]);
    let until = conn
        .secrets
        .get("fcm_until")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    if until > unix_now() + 120 && conn.secret("fcm_key") == of {
        return Ok(conn.secret("fcm_token"));
    }
    let token = google_token(ctx, account, FCM_SCOPE).await?;
    conn.secrets.insert("fcm_token".into(), json!(token));
    conn.secrets
        .insert("fcm_until".into(), json!(unix_now() + 3500));
    conn.secrets.insert("fcm_key".into(), json!(of));
    Ok(token)
}

async fn fcm(
    ctx: &Ctx,
    conn: &mut Conn,
    message: Value,
    only_check: bool,
) -> Result<Answer, String> {
    let account = service_account(conn)?;
    let token = fcm_token(ctx, conn, &account).await?;
    let project = value_str(&account["project_id"]);
    let res = ctx
        .http
        .post(ctx.url(&format!(
            "https://fcm.googleapis.com/v1/projects/{project}/messages:send"
        )))
        .bearer_auth(token)
        .json(&json!({ "validate_only": only_check, "message": message }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let ok = res.status().is_success();
    let v: Value = res.json().await.unwrap_or_default();
    if ok {
        return Ok(Answer::Took(value_str(&v["name"])));
    }
    let code = v["error"]["details"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|d| value_str(&d["errorCode"]))
        .find(|c| !c.is_empty())
        .unwrap_or_else(|| value_str(&v["error"]["status"]));
    let why = provider_message(&v).unwrap_or_else(|| "Firebase refused it.".into());
    let bad_token = code == "UNREGISTERED"
        || (code == "INVALID_ARGUMENT" && why.to_lowercase().contains("registration token"));
    Ok(if bad_token {
        Answer::Gone(why)
    } else {
        Answer::Failed(format!("Firebase: {why}"))
    })
}

/// The browser companies' push services: a subscription naming another address is not asked.
fn push_service(host: &str) -> bool {
    host == "fcm.googleapis.com"
        || [
            ".push.services.mozilla.com",
            ".notify.windows.com",
            ".push.apple.com",
        ]
        .iter()
        .any(|end| host.ends_with(end))
}

/// The private key as it is usually given (32 bytes in base64url) or as PEM, ready to sign with.
fn vapid_key(conn: &Conn) -> Result<EncodingKey, String> {
    let bad = || "The VAPID private key does not look right.".to_owned();
    let given = conn.secret("private_key");
    if given.contains("BEGIN") {
        return EncodingKey::from_ec_pem(pem(&given).as_bytes()).map_err(|_| bad());
    }
    let raw = URL_SAFE_NO_PAD
        .decode(given.trim().trim_end_matches('='))
        .map_err(|_| bad())?;
    if raw.len() != 32 {
        return Err(bad());
    }
    // PKCS#8 around the bare number: P-256, version 1, no public key.
    let mut der =
        hex::decode("3041020100301306072a8648ce3d020106082a8648ce3d030107042730250201010420")
            .map_err(|_| bad())?;
    der.extend(raw);
    Ok(EncodingKey::from_ec_der(&der))
}

/// The `Authorization` a push service wants (RFC 8292).
fn vapid(conn: &Conn, endpoint: &url::Url, now: u64) -> Result<String, String> {
    let contact = conn.cfg("contact");
    if !contact.starts_with("mailto:") && !contact.starts_with("https://") {
        return Err("The contact has to start with mailto: or https://.".into());
    }
    let claims = json!({
        "aud": endpoint.origin().ascii_serialization(), "exp": now + 12 * 3600, "sub": contact,
    });
    let jwt = encode(&Header::new(Algorithm::ES256), &claims, &vapid_key(conn)?)
        .map_err(|_| "The VAPID private key does not look right.".to_owned())?;
    Ok(format!(
        "vapid t={jwt}, k={}",
        conn.cfg("public_key").trim().trim_end_matches('=')
    ))
}

async fn web_push(ctx: &Ctx, conn: &Conn, subscription: &str) -> Result<Answer, String> {
    let v: Value = serde_json::from_str(subscription).unwrap_or_default();
    let endpoint = url::Url::parse(&value_str(&v["endpoint"]))
        .ok()
        .filter(|u| u.scheme() == "https" && u.host_str().is_some_and(push_service));
    let Some(endpoint) = endpoint else {
        return Ok(Answer::Gone(
            "The browser's subscription names no known push service.".into(),
        ));
    };
    let res = ctx
        .http
        .post(ctx.url(endpoint.as_str()))
        .header("authorization", vapid(conn, &endpoint, unix_now())?)
        .header("ttl", "86400")
        .header("urgency", "normal")
        .header("content-length", "0")
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = res.status().as_u16();
    let header = |k: &str| {
        res.headers()
            .get(k)
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default()
            .to_owned()
    };
    Ok(match status {
        200..=299 => Answer::Took(
            header("location")
                .rsplit('/')
                .next()
                .unwrap_or_default()
                .to_owned(),
        ),
        404 | 410 => Answer::Gone("The browser's subscription has ended.".into()),
        _ => {
            let why = res.text().await.unwrap_or_default();
            Answer::Failed(format!(
                "The browser's push service answered {status}: {}",
                truncate(why.trim(), 200)
            ))
        }
    })
}

/// One notification to one device.
pub async fn one(ctx: &Ctx, conn: &mut Conn, token: &str, note: &Note) -> Result<Answer, String> {
    if conn.provider.id == "web-push" {
        return web_push(ctx, conn, token).await;
    }
    let mut message = json!({
        "token": token,
        "notification": { "title": note.title, "body": note.body },
        "data": { "id": note.id, "link": note.link, "actions": note.actions },
        "android": { "priority": "high" },
    });
    if note.link.starts_with("https://") {
        message["webpush"] = json!({ "fcm_options": { "link": note.link } });
    }
    fcm(ctx, conn, message, false).await
}

/// A test send from the connection card: the address is a device token or a browser's subscription.
pub async fn send(
    ctx: &Ctx,
    conn: &mut Conn,
    to: &str,
    title: &str,
    body: &str,
) -> Result<Sent, String> {
    let note = Note {
        title: if title.is_empty() { "Test" } else { title }.to_owned(),
        body: body.to_owned(),
        ..Note::default()
    };
    match one(ctx, conn, to.trim(), &note).await? {
        Answer::Took(reference) => Ok(Sent::new(reference, "sent")),
        Answer::Gone(e) | Answer::Failed(e) => Err(e),
    }
}

pub async fn test(ctx: &Ctx, conn: &mut Conn) -> Result<String, String> {
    if conn.provider.id == "web-push" {
        let bad = || "The VAPID public key does not look right.".to_owned();
        let point = URL_SAFE_NO_PAD
            .decode(conn.cfg("public_key").trim().trim_end_matches('='))
            .map_err(|_| bad())?;
        if point.len() != 65 || point[0] != 4 {
            return Err(bad());
        }
        let (x, y) = point[1..].split_at(32);
        let key =
            DecodingKey::from_ec_components(&URL_SAFE_NO_PAD.encode(x), &URL_SAFE_NO_PAD.encode(y))
                .map_err(|_| bad())?;
        let somewhere =
            url::Url::parse("https://fcm.googleapis.com/").map_err(|e| e.to_string())?;
        let auth = vapid(conn, &somewhere, unix_now())?;
        let jwt = auth
            .trim_start_matches("vapid t=")
            .split(',')
            .next()
            .unwrap_or_default();
        let (said, signature) = jwt.rsplit_once('.').unwrap_or_default();
        let fits = jsonwebtoken::crypto::verify(signature, said.as_bytes(), &key, Algorithm::ES256)
            .unwrap_or(false);
        return if fits {
            Ok("The two keys belong together. Push services have no test call: send a test to a browser.".into())
        } else {
            Err("The private key does not belong to the public key.".into())
        };
    }
    // Checked by Firebase, sent to nobody.
    let message = json!({ "topic": "integrations-test", "notification": { "title": "Test" } });
    match fcm(ctx, conn, message, true).await? {
        Answer::Took(_) => Ok(format!(
            "Firebase takes notifications for the project {}.",
            value_str(&service_account(conn)?["project_id"])
        )),
        Answer::Gone(e) | Answer::Failed(e) => Err(e),
    }
}

/// What a notification came to over the devices of its customer.
#[derive(Debug, Default)]
pub struct Told {
    /// Devices that took it, with those of earlier tries.
    pub took: u64,
    pub reference: String,
    pub reason: String,
    /// Devices to try again, and how long their push service wants to be left alone.
    pub left: Vec<String>,
    pub wait: u64,
    pub provider: String,
    pub connection: String,
    pub connection_id: String,
}

/// Sends a notification to its customer's devices (only those of `left`, when an earlier try reached the others).
/// `None` when there is nothing to do: no device, or no push connection at all.
pub async fn tell(
    ext: &Integrations,
    records: &Records,
    org: &str,
    requester: &str,
    note: &Note,
    values: &Map<String, Value>,
) -> Result<Option<Told>, String> {
    let person = values
        .get("person")
        .map(value_str)
        .unwrap_or_default()
        .trim()
        .to_lowercase();
    if person.is_empty() {
        return Ok(None);
    }
    let mut filter = doc! { "org": org, "person": person };
    if let Some(left) = values.get("left").and_then(Value::as_array) {
        let ids: Vec<&str> = left.iter().filter_map(Value::as_str).collect();
        filter.insert("device", doc! { "$in": ids });
    }
    let found: Vec<Document> = devices(records)
        .find(filter)
        .sort(doc! { "at": -1 })
        .limit(MAX_DEVICES)
        .await
        .map_err(|e| e.to_string())?
        .try_collect()
        .await
        .map_err(|e| e.to_string())?;
    let mut told = Told {
        took: values.get("took").and_then(Value::as_u64).unwrap_or(0),
        ..Told::default()
    };
    let mut tried = false;
    for slot in ["push", "web-push"] {
        let mine: Vec<&Document> = found
            .iter()
            .filter(|d| d.get_str("slot") == Ok(slot))
            .collect();
        if mine.is_empty()
            || store::coll(&records.db)
                .count_documents(doc! { "org": org, "slot": slot })
                .await
                .map_err(|e| e.to_string())?
                == 0
        {
            continue;
        }
        tried = true;
        let d = match dispatch::pick(records, org, "marketing", requester, slot).await {
            Ok(d) => d,
            Err(e) => {
                told.reason = e;
                continue;
            }
        };
        let mut conn = store::open(&ext.vault, &d)?;
        told.provider.clone_from(&conn.provider.name);
        told.connection.clone_from(&conn.name);
        told.connection_id.clone_from(&conn.id);
        let before = conn.secrets.clone();
        for device in mine {
            let id = device.get_str("device").unwrap_or_default();
            let token = store::sealed_bytes(device, "token")
                .and_then(|b| ext.vault.open(&b, &aad(org, id)).ok())
                .and_then(|m| m.get("token").map(value_str))
                .unwrap_or_default();
            let shadow = conn.clone();
            let (answer, made) = calls::watched(
                records,
                &shadow,
                "push",
                one(&ext.ctx, &mut conn, &token, note),
            )
            .await;
            match answer {
                Ok(Answer::Took(reference)) => {
                    told.took += 1;
                    told.reference = reference;
                }
                Ok(Answer::Gone(why)) => {
                    gone(records, org, id, &why).await?;
                    told.reason = why;
                }
                Ok(Answer::Failed(why)) | Err(why) => {
                    if let Some(wait) = may_retry(&made) {
                        told.left.push(id.to_owned());
                        told.wait = told.wait.max(wait);
                    }
                    told.reason = why;
                }
            }
        }
        if conn.secrets != before
            && let Err(e) = store::save_secrets(&records.db, &ext.vault, &conn).await
        {
            tracing::warn!(org, error = %e, "keeping a push token failed");
        }
    }
    Ok(tried.then_some(told))
}

/// Forgets a device its push service no longer knows, and tells the portal that keeps it.
async fn gone(records: &Records, org: &str, device: &str, why: &str) -> Result<(), String> {
    devices(records)
        .delete_one(doc! { "_id": format!("{org}|{device}") })
        .await
        .map_err(|e| e.to_string())?;
    let ev = Envelope::new(
        "integrations.push-tokens.expired",
        "integrations",
        org,
        "integrations@events",
        0,
        json!({ "id": device, "title": "Push device", "changed": [],
            "source": format!("marketing.push-devices:{device}"),
            "values": { "device": device, "reason": truncate(why, 200) } }),
    );
    inbound::queue(records, &ev).await.map_err(|e| e.message)
}

pub fn note_of(id: &str, values: &Map<String, Value>) -> Note {
    let s = |k: &str| values.get(k).map(value_str).unwrap_or_default();
    Note {
        id: id.to_owned(),
        title: s("title"),
        body: truncate(&s("body"), 1000),
        link: s("link"),
        actions: s("actions"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mock_tests::conn;

    #[test]
    fn asks_only_the_browsers_push_services() {
        for good in [
            "fcm.googleapis.com",
            "updates.push.services.mozilla.com",
            "wns2-par02p.notify.windows.com",
            "web.push.apple.com",
        ] {
            assert!(push_service(good), "{good}");
        }
        for bad in [
            "fcm.googleapis.com.evil.example",
            "push.apple.com.evil.example",
            "169.254.169.254",
            "localhost",
        ] {
            assert!(!push_service(bad), "{bad}");
        }
    }

    /// The example of RFC 8292 (its public key), and a private key that is not its pair.
    #[tokio::test]
    async fn knows_whether_the_keys_belong_together() {
        let ctx = Ctx::new();
        let c = |public: &str, private: &str, contact: &str| {
            conn(
                "web-push",
                json!({ "public_key": public, "contact": contact }),
                json!({ "private_key": private }),
            )
        };
        // RFC 8291, appendix A: a key pair of the example.
        let (public, private) = (
            "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
            "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
        );
        let mail = "mailto:a@example.com";
        assert!(test(&ctx, &mut c(public, private, mail)).await.is_ok());
        let other = "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94";
        assert!(
            test(&ctx, &mut c(public, other, mail))
                .await
                .unwrap_err()
                .contains("does not belong")
        );
        assert!(test(&ctx, &mut c("short", private, mail)).await.is_err());
        assert!(test(&ctx, &mut c(public, "short", mail)).await.is_err());
        assert!(
            test(&ctx, &mut c(public, private, "a@example.com"))
                .await
                .unwrap_err()
                .contains("mailto:")
        );
    }
}
