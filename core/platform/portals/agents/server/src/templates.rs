//! The WhatsApp templates Integrations knows: kept as it tells them, so people pick one instead of typing its name, and
//! a bot with a template WhatsApp refuses does not go live.

use crate::flow::{self, Graph, Issue, s};
use crate::store::text;
use futures::TryStreamExt;
use mongodb::Collection;
use mongodb::bson::{Bson, doc};
use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::records::Records;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

const TEMPLATES: &str = "bot_templates";
/// What WhatsApp does not send.
const REFUSED: [&str; 4] = ["pending", "rejected", "paused", "disabled"];

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Template {
    #[serde(rename = "_id")]
    pub key: String,
    pub org_id: String,
    pub name: String,
    /// The provider's own id; some providers send by it.
    pub template_id: String,
    pub language: String,
    pub category: String,
    /// approved, pending, rejected, paused, disabled or other.
    pub status: String,
    pub reason: String,
    /// What it opens with: text, image, video, document or nothing.
    pub header: String,
    pub header_text: String,
    pub body: String,
    pub footer: String,
    pub buttons: String,
    /// How many values it needs.
    pub variables: i64,
    pub variable_names: Vec<String>,
    pub connection: String,
    pub connection_name: String,
}

impl Template {
    fn told(org: &str, id: &str, v: &Map<String, Value>) -> Self {
        let t = |key: &str| text(v, key).trim().to_owned();
        #[allow(clippy::cast_possible_truncation)]
        let variables = v
            .get("variables")
            .and_then(Value::as_f64)
            .map_or(0, |n| n.clamp(0.0, 100.0) as i64);
        Self {
            key: format!("{org}|{id}"),
            org_id: org.to_owned(),
            name: t("name"),
            template_id: t("templateId"),
            language: t("language"),
            category: t("category"),
            status: t("status"),
            reason: t("reason"),
            header: t("header"),
            header_text: t("headerText"),
            body: t("body"),
            footer: t("footer"),
            buttons: t("buttons"),
            variables,
            variable_names: t("variableNames")
                .split(", ")
                .filter(|n| !n.is_empty())
                .map(str::to_owned)
                .collect(),
            connection: t("connection"),
            connection_name: t("connectionName"),
        }
    }

    fn opens_with_file(&self) -> bool {
        ["image", "video", "document"].contains(&self.header.as_str())
    }

    fn refused(&self) -> bool {
        REFUSED.contains(&self.status.as_str())
    }

    fn json(&self) -> Value {
        json!({
            "id": self.key.split_once('|').map_or("", |(_, id)| id), "name": self.name, "language": self.language,
            "category": self.category, "status": self.status, "reason": self.reason, "header": self.header,
            "headerText": self.header_text, "body": self.body, "footer": self.footer, "buttons": self.buttons,
            "variables": self.variables, "variableNames": self.variable_names, "connection": self.connection,
            "connectionName": self.connection_name, "file": self.opens_with_file(), "sendable": !self.refused(),
        })
    }
}

fn coll(records: &Records) -> Collection<Template> {
    records.db.collection(TEMPLATES)
}

/// Integrations read a template, saw it change, or it is gone at the provider.
pub async fn on_template(records: &Records, ev: &Envelope) -> ApiResult<()> {
    let id = ev.data["id"].as_str().unwrap_or_default();
    let empty = Map::new();
    let told = Template::told(
        &ev.org_id,
        id,
        ev.data["values"].as_object().unwrap_or(&empty),
    );
    if id.is_empty() {
        return Ok(());
    }
    let one = doc! { "_id": &told.key };
    if ev.kind.ends_with(".deleted") || told.name.is_empty() {
        coll(records).delete_one(one).await?;
    } else {
        coll(records).replace_one(one, &told).upsert(true).await?;
    }
    Ok(())
}

pub async fn all(records: &Records, org: &str) -> ApiResult<Vec<Template>> {
    Ok(coll(records)
        .find(doc! { "orgId": org })
        .sort(doc! { "name": 1, "language": 1, "_id": 1 })
        .limit(2000)
        .await?
        .try_collect()
        .await?)
}

/// The templates with a name or text like `q`, those that may be sent first.
pub async fn list(records: &Records, org: &str, q: &str) -> ApiResult<Value> {
    let q = q.trim().to_lowercase();
    let mut found = all(records, org).await?;
    found.retain(|t| t.name.to_lowercase().contains(&q) || t.body.to_lowercase().contains(&q));
    found.sort_by_key(Template::refused);
    Ok(json!({ "items": found.iter().map(Template::json).collect::<Vec<_>>() }))
}

/// What WhatsApp would refuse about a template with so many values. One Integrations does not know stays as it is: not every
/// provider lists its templates.
pub fn refusal(known: &[Template], name: &str, values: usize, url: &str) -> Option<String> {
    let same: Vec<&Template> = known
        .iter()
        .filter(|t| t.name == name || (!name.is_empty() && t.template_id == name))
        .collect();
    let first = same.first()?;
    let Some(fits) = same.iter().find(|t| !t.refused()) else {
        let why = if first.reason.is_empty() {
            String::new()
        } else {
            format!(" ({})", first.reason)
        };
        return Some(format!(
            "WhatsApp does not send the template \"{name}\": it is {}{why}",
            first.status
        ));
    };
    let has = i64::try_from(values).unwrap_or(i64::MAX);
    if same.iter().all(|t| t.refused() || t.variables != has) {
        return Some(format!(
            "The template \"{name}\" needs {} value{}, {has} given",
            fits.variables,
            if fits.variables == 1 { "" } else { "s" }
        ));
    }
    (fits.opens_with_file() && url.is_empty()).then(|| {
        format!(
            "The template \"{name}\" opens with a file ({}): enter its address",
            fits.header
        )
    })
}

/// [`refusal`] of every template step of a bot.
pub fn issues(known: &[Template], graph: &Graph) -> Vec<Issue> {
    let wrong = |c: &Map<String, Value>| {
        let values = flow::lines(c, "params").len();
        refusal(known, &s(c, "template"), values, &s(c, "url"))
    };
    graph
        .nodes
        .iter()
        .filter(|n| n.kind == "template")
        .filter_map(|n| {
            Some(Issue {
                node: Some(n.id.clone()),
                message: wrong(&n.config)?,
            })
        })
        .collect()
}

pub async fn ensure(records: &Records) -> Result<(), mongodb::error::Error> {
    let keys = doc! { "orgId": Bson::Int32(1), "name": 1 };
    coll(records)
        .create_index(mongodb::IndexModel::builder().keys(keys).build())
        .await
        .map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_step_with_a_template_whatsapp_refuses_is_a_problem() {
        let t = |name: &str, status: &str, variables: i64, header: &str| Template {
            name: name.into(),
            template_id: format!("id-{name}"),
            status: status.into(),
            reason: if status == "rejected" { "Promises" } else { "" }.into(),
            variables,
            header: header.into(),
            ..Template::default()
        };
        let known = [
            t("hello", "approved", 2, "text"),
            t("bye", "rejected", 0, ""),
            t("soon", "pending", 0, ""),
            t("menu", "approved", 1, "image"),
            // One language waits, the other may go out.
            t("both", "pending", 0, ""),
            t("both", "approved", 0, ""),
        ];
        let said = |config: Value| {
            let graph: Graph = serde_json::from_value(json!({ "nodes": [
                { "id": "start", "kind": "trigger" }, { "id": "t", "kind": "template", "config": config }
            ], "edges": [] }))
            .unwrap();
            issues(&known, &graph).first().map(|i| i.message.clone())
        };
        for (config, want) in [
            (json!({}), None),
            (json!({ "template": "unknown", "params": "a" }), None),
            (json!({ "template": "hello", "params": "a\nb" }), None),
            (json!({ "template": "id-hello", "params": "a\nb" }), None),
            (json!({ "template": "both" }), None),
            (
                json!({ "template": "hello", "params": "a" }),
                Some("The template \"hello\" needs 2 values, 1 given"),
            ),
            (
                json!({ "template": "menu" }),
                Some("The template \"menu\" needs 1 value, 0 given"),
            ),
            (
                json!({ "template": "menu", "params": "a" }),
                Some("The template \"menu\" opens with a file (image): enter its address"),
            ),
            (
                json!({ "template": "menu", "params": "a", "url": "https://x.test/a.png" }),
                None,
            ),
            (
                json!({ "template": "bye" }),
                Some("WhatsApp does not send the template \"bye\": it is rejected (Promises)"),
            ),
            (
                json!({ "template": "soon" }),
                Some("WhatsApp does not send the template \"soon\": it is pending"),
            ),
        ] {
            assert_eq!(said(config.clone()).as_deref(), want, "{config}");
        }
    }
}
