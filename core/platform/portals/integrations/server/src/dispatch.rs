//! Other portals ask Integrations to send by saving a record with status "queued": a Communications message, Slack
//! message or OTP request, a CRM call or a Marketing post. Integrations picks the organization's connection for that channel, sends, and writes a
//! delivery whose `source` is the request; the requesting portal's reaction copies the result back.

use crate::Integrations;
use crate::adapters::{self, Outbound, Sent};
use crate::providers::{self, Category};
use crate::store::{self, Status};
use mongodb::bson::{Document, doc};
use portal_engine::catalog::catalog;
use portal_engine::events::Envelope;
use portal_engine::reactions::source_ref;
use portal_engine::records::{Actor, Outcome, Records};
use serde_json::{Map, Value, json};

pub const MODULE: &str = "deliveries";

/// (portal, module) whose records request a send.
pub const REQUESTS: [(&str, &str); 5] = [
    ("communications", "messages"),
    ("communications", "slack-messages"),
    ("communications", "otp-logs"),
    ("crm", "calls"),
    ("marketing", "posts"),
];

pub fn bindings() -> Vec<String> {
    REQUESTS
        .iter()
        .flat_map(|(p, m)| [format!("{p}.{m}.created"), format!("{p}.{m}.updated")])
        .collect()
}

/// Providers that only send what they are named for (an OTP widget sends codes, not text): never picked for a
/// plain message of their category.
pub const DEDICATED: [&str; 1] = ["msg91-otp"];

/// What to send and through which kind of connection.
#[derive(Debug, PartialEq)]
pub struct Plan {
    pub channel: &'static str,
    pub categories: Vec<Category>,
    /// For posts: the one provider of the chosen network.
    pub provider: Option<&'static str>,
    pub recipient: String,
    pub summary: String,
    pub outbound: Outbound,
}

impl PartialEq for Outbound {
    fn eq(&self, other: &Self) -> bool {
        format!("{self:?}") == format!("{other:?}")
    }
}

fn s(values: &Map<String, Value>, key: &str) -> String {
    values
        .get(key)
        .and_then(Value::as_str)
        .unwrap_or_default()
        .trim()
        .to_owned()
}

fn lines(text: &str) -> Vec<String> {
    text.lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .map(str::to_owned)
        .collect()
}

/// Reads a request record. An error is shown on the delivery and copied back to the request.
pub fn plan(portal: &str, module: &str, values: &Map<String, Value>) -> Result<Plan, String> {
    match (portal, module) {
        ("communications", "messages") => {
            let (channel, cat) = match s(values, "channel").as_str() {
                "email" => ("email", Category::Email),
                "sms" => ("sms", Category::Sms),
                "whatsapp" => ("whatsapp", Category::Whatsapp),
                other => return Err(format!("Unknown channel \"{other}\".")),
            };
            let to = s(values, "recipient");
            let template = Some(s(values, "template")).filter(|t| !t.is_empty());
            let body = s(values, "body");
            let params = if template.is_some() {
                lines(&body)
            } else {
                Vec::new()
            };
            Ok(Plan {
                channel,
                categories: vec![cat],
                provider: None,
                summary: if s(values, "subject").is_empty() {
                    crate::http::truncate(&body, 80)
                } else {
                    s(values, "subject")
                },
                recipient: to.clone(),
                outbound: Outbound::Message {
                    to,
                    subject: s(values, "subject"),
                    body,
                    template,
                    params,
                },
            })
        }
        ("communications", "slack-messages") => {
            let text = s(values, "text");
            let link = s(values, "link");
            let body = if link.is_empty() || text.contains(&link) {
                text
            } else {
                format!("{text}\n{link}")
            };
            let channel = s(values, "channel");
            Ok(Plan {
                channel: "slack",
                categories: vec![Category::Chat],
                provider: None,
                summary: if s(values, "title").is_empty() {
                    crate::http::truncate(&body, 80)
                } else {
                    s(values, "title")
                },
                recipient: channel.clone(),
                outbound: Outbound::Message {
                    to: channel,
                    subject: s(values, "title"),
                    body,
                    template: None,
                    params: Vec::new(),
                },
            })
        }
        ("communications", "otp-logs") => {
            let to = s(values, "identifier");
            if to.is_empty() {
                return Err("Add the phone number the code goes to.".into());
            }
            Ok(Plan {
                channel: "otp",
                categories: vec![Category::Sms],
                provider: Some("msg91-otp"),
                summary: format!("Sign-in code to {to}"),
                recipient: to.clone(),
                outbound: Outbound::Message {
                    to,
                    subject: String::new(),
                    body: String::new(),
                    template: None,
                    params: Vec::new(),
                },
            })
        }
        ("crm", "calls") => {
            let (to, agent) = (s(values, "phone"), s(values, "agentPhone"));
            if agent.is_empty() {
                return Err("Add the agent's phone: it rings first, then the customer.".into());
            }
            Ok(Plan {
                channel: "call",
                categories: vec![Category::Voice],
                provider: None,
                summary: format!("Call {}", s(values, "contact")),
                recipient: to.clone(),
                outbound: Outbound::Call { to, agent },
            })
        }
        ("marketing", "posts") => {
            let network = s(values, "network");
            let provider = match network.as_str() {
                "facebook" => "facebook",
                "instagram" => "instagram",
                "threads" => "threads",
                "linkedin" => "linkedin",
                "x" => "x",
                "youtube" => "youtube",
                other => return Err(format!("Unknown network \"{other}\".")),
            };
            let opt = |k: &str| Some(s(values, k)).filter(|v| !v.is_empty());
            Ok(Plan {
                channel: "post",
                categories: vec![Category::Social],
                provider: Some(provider),
                summary: if s(values, "title").is_empty() {
                    crate::http::truncate(&s(values, "text"), 80)
                } else {
                    s(values, "title")
                },
                recipient: network,
                outbound: Outbound::Post {
                    text: s(values, "text"),
                    title: s(values, "title"),
                    media_url: opt("mediaUrl"),
                    link: opt("link"),
                },
            })
        }
        _ => Err("Not a send request.".into()),
    }
}

/// The organization's connection for a plan, preferring the default, usable by the requesting portal.
pub async fn pick(
    records: &Records,
    org: &str,
    portal: &str,
    plan: &Plan,
) -> mongodb::error::Result<Option<Document>> {
    let ids: Vec<String> = match plan.provider {
        Some(p) => vec![p.to_owned()],
        None => providers::registry()
            .providers
            .iter()
            .filter(|p| {
                plan.categories.contains(&p.category) && !DEDICATED.contains(&p.id.as_str())
            })
            .map(|p| p.id.clone())
            .collect(),
    };
    let mut cursor = store::coll(&records.db)
        .find(doc! { "org": org, "status": Status::Connected.as_str(), "provider": { "$in": ids }, "$or": [{ "portals": { "$size": 0 } }, { "portals": portal }] })
        .sort(doc! { "isDefault": -1, "createdAt": 1 })
        .limit(1)
        .await?;
    use futures::TryStreamExt;
    cursor.try_next().await
}

fn now_iso() -> String {
    mongodb::bson::DateTime::now()
        .try_to_rfc3339_string()
        .unwrap_or_default()
}

/// Sends through one stored connection and keeps refreshed tokens.
pub async fn send_with(
    ext: &Integrations,
    records: &Records,
    doc: &Document,
    out: &Outbound,
) -> Result<(Sent, String, String), String> {
    let mut conn = store::open(&ext.vault, doc)?;
    let before = conn.secrets.clone();
    let result = adapters::send(&ext.ctx, &mut conn, out).await;
    if conn.secrets != before {
        store::save_secrets(&records.db, &ext.vault, &conn)
            .await
            .map_err(|e| e.to_string())?;
    }
    result.map(|sent| (sent, conn.provider.name.clone(), conn.name.clone()))
}

pub async fn handle(ext: &Integrations, records: &Records, ev: &Envelope) -> Result<(), String> {
    let mut parts = ev.kind.split('.');
    let (Some(portal), Some(module), Some(action)) = (parts.next(), parts.next(), parts.next())
    else {
        return Ok(());
    };
    if !REQUESTS.contains(&(portal, module)) || !matches!(action, "created" | "updated") {
        return Ok(());
    }
    let values = ev
        .data
        .get("values")
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    if s(&values, "status") != "queued" {
        return Ok(());
    }
    if action == "updated"
        && !ev
            .data
            .get("changed")
            .and_then(Value::as_array)
            .is_some_and(|c| c.iter().any(|k| k == "status"))
    {
        return Ok(());
    }
    let source = source_ref(ev).ok_or("the event has no record id")?;
    let org = ev.org_id.as_str();
    let existing = records
        .find_by_source(org, MODULE, &source)
        .await
        .map_err(|e| e.message)?;
    if existing
        .as_ref()
        .is_some_and(|d| d.values.get("status").and_then(Value::as_str) != Some("failed"))
    {
        return Ok(()); // already sent
    }
    let requester = catalog()
        .apps
        .iter()
        .find(|a| a.id == portal)
        .map_or(portal.to_owned(), |a| a.name.clone());
    let mut delivery = Map::new();
    delivery.insert("requestedBy".into(), json!(requester));
    let outcome: Result<(Sent, String, String), String> = match plan(portal, module, &values) {
        Err(e) => Err(e),
        Ok(p) => {
            delivery.insert(
                "summary".into(),
                json!(if p.summary.is_empty() {
                    "(empty)".to_owned()
                } else {
                    p.summary.clone()
                }),
            );
            delivery.insert("channel".into(), json!(p.channel));
            delivery.insert("recipient".into(), json!(p.recipient));
            match pick(records, org, portal, &p)
                .await
                .map_err(|e| e.to_string())?
            {
                None => Err(format!(
                    "No {} connection is available to {requester}: connect one in Integrations.",
                    p.provider
                        .and_then(providers::provider)
                        .map_or_else(|| p.categories[0].label().to_owned(), |x| x.name.clone())
                )),
                Some(doc) => send_with(ext, records, &doc, &p.outbound).await,
            }
        }
    };
    delivery.entry("summary").or_insert(json!("Request"));
    delivery.entry("channel").or_insert(json!(match module {
        "calls" => "call",
        "posts" => "post",
        "slack-messages" => "slack",
        "otp-logs" => "otp",
        _ => "email",
    }));
    match outcome {
        Ok((sent, provider, connection)) => {
            delivery.insert("status".into(), json!(sent.status));
            delivery.insert("provider".into(), json!(provider));
            delivery.insert("connection".into(), json!(connection));
            delivery.insert("reference".into(), json!(sent.reference));
            delivery.insert("sentAt".into(), json!(now_iso()));
            delivery.insert("error".into(), json!(""));
            if let Some(l) = sent.link {
                delivery.insert("link".into(), json!(l));
            }
        }
        Err(e) => {
            tracing::warn!(org, source = %source, error = %e, "send failed");
            delivery.insert("status".into(), json!("failed"));
            delivery.insert("error".into(), json!(crate::http::truncate(&e, 400)));
        }
    }
    let actor = Actor {
        email: "integrations@events".into(),
        hops: ev.hops + 1,
    };
    match existing {
        None => {
            records
                .create(org, MODULE, &delivery, Some(source), &actor)
                .await
                .map_err(|e| format!("{}: {:?}", e.message, e.extra))?;
        }
        Some(d) => {
            let mut values = d.values.clone();
            values.extend(delivery);
            if let Outcome::Conflict(_) = records
                .update(org, MODULE, &d.id, &values, d.version, &actor)
                .await
                .map_err(|e| e.message)?
            {
                return Err("the delivery changed meanwhile".into());
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(x: Value) -> Map<String, Value> {
        x.as_object().unwrap().clone()
    }

    #[test]
    fn plans_requests() {
        let p = plan("communications", "messages", &v(json!({ "channel": "whatsapp", "recipient": "+919876543210", "template": "order_update", "body": "Asha\n\n#1234\n", "status": "queued" }))).unwrap();
        assert_eq!(p.categories, vec![Category::Whatsapp]);
        assert_eq!(
            p.outbound,
            Outbound::Message {
                to: "+919876543210".into(),
                subject: String::new(),
                body: "Asha\n\n#1234".into(),
                template: Some("order_update".into()),
                params: vec!["Asha".into(), "#1234".into()]
            }
        );
        assert!(
            plan(
                "communications",
                "messages",
                &v(json!({ "channel": "fax" }))
            )
            .is_err()
        );
        assert!(
            plan("crm", "calls", &v(json!({ "phone": "98765 43210" })))
                .unwrap_err()
                .contains("agent")
        );
        let post = plan(
            "marketing",
            "posts",
            &v(json!({ "network": "linkedin", "text": "Hello", "link": "" })),
        )
        .unwrap();
        assert_eq!(post.provider, Some("linkedin"));
        assert_eq!(
            post.outbound,
            Outbound::Post {
                text: "Hello".into(),
                title: String::new(),
                media_url: None,
                link: None
            }
        );
        let slack = plan(
            "communications",
            "slack-messages",
            &v(json!({ "title": "New ticket", "channel": "#support", "text": "Ticket 42 is waiting", "link": "https://example.com/t/42" })),
        )
        .unwrap();
        assert_eq!(
            (slack.channel, slack.categories.clone()),
            ("slack", vec![Category::Chat])
        );
        assert_eq!(
            slack.outbound,
            Outbound::Message {
                to: "#support".into(),
                subject: "New ticket".into(),
                body: "Ticket 42 is waiting\nhttps://example.com/t/42".into(),
                template: None,
                params: vec![]
            }
        );
        let otp = plan(
            "communications",
            "otp-logs",
            &v(json!({ "identifier": "+91 98765 43210", "channel": "sms" })),
        )
        .unwrap();
        assert_eq!((otp.channel, otp.provider), ("otp", Some("msg91-otp")));
        assert_eq!(otp.recipient, "+91 98765 43210");
        assert!(plan("communications", "otp-logs", &v(json!({}))).is_err());
        assert_eq!(bindings().len(), 10);
    }
}
