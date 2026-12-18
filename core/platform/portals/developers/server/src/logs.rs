//! The integration log: what went in and out, in one place. Filled by the webhook deliveries and the endpoint tests of
//! this portal, by the calls of AI apps every portal tells about (`<portal>.mcp-calls.created`) and by what the
//! Integrations portal sent (`integrations.deliveries.*`) and the forms visitors sent on the website. Everything is masked before it is stored, nobody can edit
//! it, and it is gone after 180 days.

use crate::common::{LOGS, REQUESTS, line, now, put, stamp, text, whole};
use crate::mask;
use mongodb::bson::{Bson, DateTime, Document, doc, to_bson};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::events::Envelope;
use portal_engine::links::token_hash;
use portal_engine::records::Records;
use portal_engine::{seal, values::normalize};
use serde_json::{Map, Value, json};

/// Who writes the log.
const BY: &str = "developers@dashapp.cloud";

/// One line of the integration log.
#[derive(Debug, Default)]
pub struct Line {
    pub kind: &'static str,
    pub status: &'static str,
    pub origin: &'static str,
    pub summary: String,
    pub integration: String,
    pub event: String,
    pub correlation: String,
    pub ms: i64,
    pub retries: i64,
    pub error: Option<String>,
    pub request: String,
    pub response: String,
    /// When it happened; now when left out.
    pub at: Option<String>,
}

impl Line {
    fn values(&self) -> Map<String, Value> {
        let mut v = Map::new();
        let mut set = |k: &str, value: Value| {
            if value.as_str() != Some("") && !value.is_null() {
                v.insert(k.into(), value);
            }
        };
        set("summary", json!(line(&mask::text(&self.summary), 200)));
        set("kind", json!(self.kind));
        set("status", json!(self.status));
        set("origin", json!(self.origin));
        set("integration", json!(line(&self.integration, 120)));
        set("eventType", json!(line(&self.event, 120)));
        set("correlationId", json!(line(&self.correlation, 80)));
        set("durationMs", json!(self.ms));
        set("retryCount", json!(self.retries));
        let error = self.error.as_deref().unwrap_or_default();
        set("error", json!(line(&mask::text(error), 300)));
        set("request", json!(self.request));
        set("response", json!(self.response));
        set("occurredAt", json!(self.at.clone().unwrap_or_else(now)));
        v
    }
}

/// Writes a line. A log that cannot be written never fails what it describes.
pub async fn write(records: &Records, org: &str, entry: &Line) {
    let id = seal::token(18);
    let done = put(records, org, LOGS, &id, &entry.values(), BY, doc! {}).await;
    if let Err(e) = done {
        tracing::warn!(error = %e.message, "writing the integration log failed");
    }
}

/// Writes a line that may come again with newer news (a message that was sent, then read): one row per `id`.
async fn keep(records: &Records, org: &str, id: &str, entry: &Line) -> ApiResult<()> {
    let values = normalize(records.module(LOGS)?, &entry.values()).map_err(ApiError::invalid)?;
    let values = to_bson(&values).map_err(|e| ApiError::internal(&e))?;
    let at = DateTime::now();
    records
        .coll(LOGS)
        .update_one(
            doc! { "_id": id, "orgId": org },
            doc! {
                "$set": { "values": values, "updatedAt": at, "updatedBy": BY },
                "$setOnInsert": { "createdAt": at, "createdBy": BY, "version": 1_i64, "deletedAt": Bson::Null, "source": Bson::Null },
            },
        )
        .upsert(true)
        .await?;
    Ok(())
}

/// How a channel of the Integrations portal is called here.
fn channel(name: &str) -> &'static str {
    match name {
        "whatsapp" => "whatsapp-out",
        "email" => "email",
        "ai" | "lookup" | "upload" => "api-request",
        _ => "message",
    }
}

fn outcome(status: &str) -> &'static str {
    match status {
        "failed" => "failed",
        "retrying" => "retrying",
        "cancelled" => "skipped",
        _ => "success",
    }
}

/// Takes the events that belong in the log; everything else is left alone.
pub async fn on_event(records: &Records, ev: &Envelope) -> ApiResult<()> {
    let Some(v) = ev.data["values"].as_object() else {
        return Ok(());
    };
    if ev.org_id.is_empty() {
        return Ok(());
    }
    let said = |k: &str| text(v, k).to_owned();
    let failed = |k: &str| Some(said(k)).filter(|e| !e.is_empty());
    let own = |start: &str, id: &str| format!("{start}_{}", &token_hash(id)[..32]);
    if ev.kind == format!("{}.mcp-calls.created", ev.source) {
        let ok = v.get("ok").and_then(Value::as_bool).unwrap_or(true);
        let request = json!({ "tool": said("tool"), "kind": said("kind"), "module": v.get("module"), "reason": v.get("reason") });
        let entry = Line {
            kind: "mcp-tool",
            status: if ok { "success" } else { "failed" },
            origin: "mcp",
            summary: format!("{} in {}", said("tool"), ev.source),
            integration: said("client"),
            event: format!("{}.{}", ev.source, said("tool")),
            ms: whole(v, "ms"),
            error: failed("error"),
            request: mask::body(&request),
            at: Some(ev.occurred_at.clone()),
            ..Line::default()
        };
        return keep(records, &ev.org_id, &own("mcp", &ev.id), &entry).await;
    }
    let forms = ["submissions", "applications", "subscribers"];
    if let Some(form) = forms
        .iter()
        .find(|f| ev.kind == format!("website.{f}.created"))
    {
        let request = json!({ "form": form, "kind": v.get("formType"), "page": v.get("pageUrl") });
        let entry = Line {
            kind: "website-form",
            status: "success",
            origin: "website",
            summary: format!("A visitor sent a form ({form})"),
            integration: "Website".into(),
            event: ev.kind.clone(),
            request: mask::body(&request),
            at: Some(ev.occurred_at.clone()),
            ..Line::default()
        };
        return keep(records, &ev.org_id, &own("web", &ev.id), &entry).await;
    }
    let sent = ["created", "updated"].map(|a| format!("integrations.deliveries.{a}"));
    if sent.contains(&ev.kind) {
        let id = ev.data["id"].as_str().unwrap_or(&ev.id);
        let request = json!({ "channel": said("channel"), "to": said("recipient"), "feature": v.get("feature") });
        let response = json!({ "status": said("status"), "provider": said("provider"), "reference": said("reference") });
        let entry = Line {
            kind: channel(&said("channel")),
            status: outcome(&said("status")),
            origin: "app",
            summary: format!("{} by {}", said("channel"), said("provider")),
            integration: said("connection"),
            event: format!("{}.{}", said("channel"), said("status")),
            ms: whole(v, "durationMs"),
            retries: (whole(v, "attempts") - 1).max(0),
            error: failed("error"),
            request: mask::body(&request),
            response: mask::body(&response),
            at: Some(ev.occurred_at.clone()),
            ..Line::default()
        };
        return keep(records, &ev.org_id, &own("int", id), &entry).await;
    }
    Ok(())
}

/// One call of the key API, for the request log.
pub struct Call<'a> {
    pub org: &'a str,
    pub method: &'a str,
    pub path: &'a str,
    pub status: u16,
    pub outcome: &'a str,
    pub ms: f64,
    pub key: &'a str,
    pub prefix: &'a str,
    pub client: &'a str,
    pub ip: String,
    pub agent: String,
    pub error: &'a str,
    pub correlation: &'a str,
    pub request: String,
    pub response: String,
}

/// Writes a call into the request log and the last success or failure onto its client.
pub async fn request(records: &Records, c: &Call<'_>) {
    let mut v = Map::new();
    let path = mask::text(c.path);
    v.insert(
        "summary".into(),
        json!(line(&format!("{} {path} {}", c.method, c.status), 200)),
    );
    v.insert("method".into(), json!(c.method.to_lowercase()));
    v.insert("path".into(), json!(line(&path, 200)));
    v.insert("statusCode".into(), json!(c.status));
    v.insert("outcome".into(), json!(c.outcome));
    v.insert("durationMs".into(), json!(c.ms));
    v.insert("occurredAt".into(), json!(now()));
    for (key, value) in [
        ("apiKey", c.key),
        ("client", c.client),
        ("keyPrefix", c.prefix),
        ("ip", c.ip.as_str()),
        ("userAgent", &line(&c.agent, 200)),
        ("error", c.error),
        ("correlationId", c.correlation),
        ("request", &c.request),
        ("response", &c.response),
    ] {
        if !value.is_empty() {
            v.insert(key.into(), json!(value));
        }
    }
    let by = format!("api-key:{}", c.prefix);
    let id = seal::token(18);
    if let Err(e) = put(records, c.org, REQUESTS, &id, &v, &by, doc! {}).await {
        tracing::warn!(error = %e.message, "writing the request log failed");
    }
    if c.client.is_empty() {
        return;
    }
    let set: Document = if c.outcome == "success" {
        doc! { "lastSuccessAt": now() }
    } else {
        doc! { "lastFailureAt": now(), "lastError": line(&format!("{}: {}", c.status, c.error), 300) }
    };
    let done = stamp(records, c.org, crate::common::CLIENTS, c.client, set).await;
    if let Err(e) = done {
        tracing::warn!(error = %e.message, "noting a client's last call failed");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn channels_and_outcomes_have_their_names_here() {
        assert_eq!(channel("whatsapp"), "whatsapp-out");
        assert_eq!(channel("sms"), "message");
        assert_eq!(channel("ai"), "api-request");
        assert_eq!(outcome("read"), "success");
        assert_eq!(outcome("cancelled"), "skipped");
        assert_eq!(outcome("failed"), "failed");
        assert_eq!(outcome("retrying"), "retrying");
    }

    #[test]
    fn a_line_is_masked_and_leaves_out_what_is_empty() {
        let v = Line {
            kind: "webhook",
            status: "failed",
            origin: "app",
            summary: "to olga@acme.com".into(),
            error: Some("no such\nphone +919876543210".into()),
            ..Line::default()
        }
        .values();
        assert_eq!(v["summary"], "to o•••@acme.com");
        assert_eq!(v["error"], "no such phone •••• 3210");
        assert!(!v.contains_key("integration") && v.contains_key("occurredAt"));
    }
}
