//! What each tool of the assistant does: lookups, changes a person said yes to, and taking a change back. They call
//! the same steps as the pages, as the same person.

use super::access::{READ, SEARCH, Tool};
use super::context::Source;
use super::knowledge::{ARCHIVED, ArticleInput};
use super::short;
use crate::allowances::RequestInput;
use crate::desk::{Desk, obj, refuse};
use crate::limits;
use crate::util::{num, text, text_or};
use portal_engine::error::{ApiError, ApiResult};
use serde_json::{Map, Value, json};
use std::collections::HashMap;

/// Characters of a result the model reads.
const LONGEST: usize = 6000;

type Args = Map<String, Value>;

/// A change as the person reads it before they say yes: written here from the records, never by the model.
pub struct Plan {
    pub summary: String,
    pub details: Vec<(&'static str, String)>,
}

/// A change that was made, with what it takes to take it back.
pub struct Done {
    pub text: String,
    pub undo: Option<Value>,
}

fn days(a: &Args) -> Option<f64> {
    num(a, "days")
}

/// The first `n` of a list, with the fields that help.
fn some(list: &Value, n: usize, fields: &[&str]) -> Vec<Value> {
    let rows = list.as_array().cloned().unwrap_or_default();
    rows.iter()
        .take(n)
        .map(|r| {
            fields
                .iter()
                .map(|f| ((*f).to_owned(), r[*f].clone()))
                .collect::<Map<_, _>>()
                .into()
        })
        .collect()
}

/// The article's number among the sources the answer may name.
fn number(seen: &mut Vec<Source>, id: &str, title: &str) -> usize {
    if let Some(i) = seen.iter().position(|s| s.id == id) {
        return i + 1;
    }
    seen.push(Source {
        id: id.to_owned(),
        title: title.to_owned(),
    });
    seen.len()
}

impl Desk {
    /// Runs a lookup; the answer is short enough to send to a model.
    pub async fn look_up(
        &self,
        tool: &Tool,
        a: &Args,
        seen: &mut Vec<Source>,
    ) -> ApiResult<String> {
        let query = text_or(a, "query");
        let id = text_or(a, "id");
        let v = match tool.id {
            SEARCH => {
                let mut found = self.search_articles(&query).await?;
                for item in found["items"].as_array_mut().into_iter().flatten() {
                    let (id, title) = (
                        item["id"].as_str().unwrap_or_default(),
                        item["title"].as_str().unwrap_or_default(),
                    );
                    item["number"] = number(seen, id, title).into();
                }
                found
            }
            READ => {
                let article = self.readable_article(&id).await?;
                json!({ "number": number(seen, &article.id, &article.title), "title": article.title, "text": article.body })
            }
            "find_page" => self.find_pages(&query).await?["items"]
                .as_array()
                .map(|all| all.iter().take(8).cloned().collect())
                .unwrap_or_default(),
            "my_usage" => {
                let mut v = self.my_usage().await?;
                v["requests"] = some(
                    &json!(
                        v["requests"]
                            .as_array()
                            .map(|r| r.iter().map(|r| r["values"].clone()).collect::<Vec<_>>())
                    ),
                    5,
                    &["requestedUsd", "reason", "status", "decisionNote"],
                )
                .into();
                v
            }
            "find_prompts" => {
                let q = HashMap::from([
                    ("tab".to_owned(), "library".to_owned()),
                    ("q".to_owned(), query),
                ]);
                some(
                    &self.prompt_list(&q).await?["items"],
                    10,
                    &["id", "title", "description", "category"],
                )
                .into()
            }
            "read_prompt" => {
                let p = self.clone().with_id(id).prompt().await?;
                json!({ "title": text_or(&p.values, "title"), "description": text_or(&p.values, "description"), "prompt": text_or(&p.values, "prompt") })
            }
            "ai_overview" => {
                let v = self.overview(days(a)).await?;
                json!({ "rangeDays": v["rangeDays"], "totals": v["totals"], "unpricedModels": v["unpricedModels"],
                    "byModel": some(&v["byModel"], 5, &["key", "calls", "costUsd"]), "recentErrors": some(&v["recentErrors"], 5, &["task", "error", "at"]) })
            }
            "ai_features" => {
                let v = self.features_dashboard(days(a)).await?;
                json!({ "totals": v["totals"], "features": some(&v["features"], 40, &["id", "name", "enabled", "calls", "costUsd"]) })
            }
            "ai_limits" => {
                let v = self.limits_overview().await?;
                let of = |key: &str| some(&v[key], 15, &["key", "usedUsd", "limitUsd", "state"]);
                json!({ "counts": v["counts"], "resetsAt": v["resetsAt"], "people": of("people"), "channels": of("channels"), "apps": of("apps") })
            }
            "limit_requests" => {
                let waiting = self
                    .records
                    .all(
                        &self.org,
                        "limit-requests",
                        &obj(json!({ "status": "pending" })),
                    )
                    .await?;
                let rows: Vec<Value> = waiting
                    .iter()
                    .map(|r| Value::Object(r.values.clone()))
                    .collect();
                some(
                    &rows.into(),
                    20,
                    &["requestedBy", "scope", "target", "requestedUsd", "reason"],
                )
                .into()
            }
            _ => {
                let flows = self.every("flows").await?;
                let rows: Vec<Value> = flows
                    .iter()
                    .take(30)
                    .map(|f| json!({ "id": f.id, "name": f.values.get("name"), "status": f.values.get("status"), "channel": f.values.get("channel"), "issues": f.values.get("issues") }))
                    .collect();
                rows.into()
            }
        };
        Ok(short(&v.to_string(), LONGEST))
    }

    /// Reads a change before it becomes a proposal: is it complete, what does it touch, in words of the records.
    pub async fn plan(&self, tool: &Tool, a: &Args) -> ApiResult<Plan> {
        let id = text_or(a, "id");
        Ok(match tool.id {
            "request_more_usage" => {
                let (amount, reason) = (
                    num(a, "amountUsd").unwrap_or_default(),
                    text_or(a, "reason"),
                );
                let wrong = limits::check_request(amount, &reason);
                if let Some(why) = wrong.values().next().and_then(Value::as_str) {
                    return Err(refuse(why));
                }
                Plan {
                    summary: format!("Ask the admins for {} more AI usage", limits::money(amount)),
                    details: vec![("Why", reason)],
                }
            }
            "create_prompt" => {
                let (title, prompt) = (text_or(a, "title"), text_or(a, "prompt"));
                if title.is_empty() || prompt.is_empty() {
                    return Err(refuse("A prompt needs a title and a text."));
                }
                Plan {
                    summary: format!("Add the prompt \"{title}\" to the library"),
                    details: vec![
                        ("Description", text_or(a, "description")),
                        ("Prompt", prompt),
                    ],
                }
            }
            "switch_feature" => {
                let feature = self
                    .clone()
                    .with_id(id)
                    .one("features", "AI feature")
                    .await?;
                let on = a
                    .get("enabled")
                    .and_then(Value::as_bool)
                    .ok_or_else(|| refuse("Say whether it goes on or off."))?;
                Plan {
                    summary: format!(
                        "Switch \"{}\" {} for everybody",
                        text_or(&feature.values, "name"),
                        if on { "on" } else { "off" }
                    ),
                    details: vec![("What it does", text_or(&feature.values, "description"))],
                }
            }
            "set_flow_status" => {
                let flow = self.clone().with_id(id).one("flows", "flow").await?;
                let status = text_or(a, "status");
                if !["active", "paused"].contains(&status.as_str()) {
                    return Err(refuse("A flow becomes active or paused."));
                }
                Plan {
                    summary: format!(
                        "Make the flow \"{}\" {status}",
                        text_or(&flow.values, "name")
                    ),
                    details: vec![("Now", text_or(&flow.values, "status"))],
                }
            }
            _ => {
                let (title, body) = (text_or(a, "title"), text_or(a, "body"));
                if title.is_empty() || body.is_empty() {
                    return Err(refuse("An article needs a title and a text."));
                }
                Plan {
                    summary: format!("Write \"{title}\" as a draft article"),
                    details: vec![("Topic", text_or(a, "topic")), ("Text", body)],
                }
            }
        })
    }

    /// Makes a change the person said yes to.
    pub async fn perform(&self, tool: &str, a: &Args) -> ApiResult<Done> {
        let id = text_or(a, "id");
        let done = |text: &str, undo: Option<Value>| Done {
            text: text.to_owned(),
            undo,
        };
        Ok(match tool {
            "request_more_usage" => {
                let input = RequestInput {
                    amount_usd: num(a, "amountUsd").unwrap_or_default(),
                    reason: text_or(a, "reason"),
                    app: "ai".into(),
                    ..RequestInput::default()
                };
                self.request_more(&input).await?;
                done("The admins have your request.", None)
            }
            "create_prompt" => {
                let values = obj(json!({
                    "title": text_or(a, "title"), "prompt": text_or(a, "prompt"), "description": text_or(a, "description"),
                    "kind": "library", "owner": self.email,
                    "category": text(a, "category").unwrap_or_else(|| "general".into()),
                }));
                let made = self.create("prompts", &values).await?;
                done(
                    "The prompt is in the library.",
                    Some(json!({ "id": made.id })),
                )
            }
            "switch_feature" => {
                let on = a
                    .get("enabled")
                    .and_then(Value::as_bool)
                    .unwrap_or_default();
                self.clone().with_id(&id).switch_feature(on).await?;
                done(
                    if on {
                        "The feature is on."
                    } else {
                        "The feature is off."
                    },
                    Some(json!({ "id": id, "enabled": !on })),
                )
            }
            "set_flow_status" => {
                let desk = self.clone().with_id(&id);
                let was = text_or(&desk.one("flows", "flow").await?.values, "status");
                let status = text_or(a, "status");
                desk.set_flow_status(&status).await?;
                done(
                    &format!("The flow is {status}."),
                    Some(json!({ "id": id, "status": was })),
                )
            }
            _ => {
                let input = ArticleInput {
                    title: text_or(a, "title"),
                    body: text_or(a, "body"),
                    topic: text_or(a, "topic"),
                    ..ArticleInput::default()
                };
                let made = self.save_article(None, &input).await.map_err(plain)?;
                done(
                    "The draft is under Articles.",
                    Some(json!({ "id": made.id })),
                )
            }
        })
    }

    /// Takes a change back.
    pub async fn take_back(&self, tool: &str, undo: &Args) -> ApiResult<()> {
        let id = text_or(undo, "id");
        let desk = self.clone().with_id(&id);
        match tool {
            "create_prompt" => {
                desk.archive_prompt(true).await?;
            }
            "switch_feature" => {
                let on = undo
                    .get("enabled")
                    .and_then(Value::as_bool)
                    .unwrap_or_default();
                desk.switch_feature(on).await?;
            }
            "set_flow_status" => {
                desk.set_flow_status(&text_or(undo, "status")).await?;
            }
            _ => {
                let a = self.article(&id).await?;
                let input = ArticleInput {
                    title: a.title,
                    body: a.body,
                    topic: a.topic,
                    tags: a.tags,
                    status: ARCHIVED.into(),
                    audience: a.audience,
                    version: a.version,
                };
                self.save_article(Some(&id), &input).await?;
            }
        }
        Ok(())
    }
}

/// A refusal of fields as one sentence: there is no form to show them in.
pub fn plain(e: ApiError) -> ApiError {
    let why = why_of(&e);
    ApiError { message: why, ..e }
}

pub fn why_of(e: &ApiError) -> String {
    let fields = e.extra.as_ref().and_then(|(_, v)| v.as_object()).map(|o| {
        o.iter()
            .filter_map(|(k, v)| v.as_str().map(|v| format!("{k}: {v}")))
            .collect::<Vec<_>>()
            .join(" ")
    });
    match fields.filter(|f| !f.is_empty()) {
        Some(f) => f,
        None => e.message.clone(),
    }
}
