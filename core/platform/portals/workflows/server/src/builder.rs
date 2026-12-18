//! "Build it with AI": a person says what should happen, the model draws it, and the drawing goes through the same
//! checks as one drawn by hand. What is wrong goes back to the model once; what is still wrong is shown on the canvas.

use crate::check::{check, malformed};
use crate::drawing::{Drawing, Issue, Node};
use crate::kinds::KINDS;
use crate::known::KNOWN;
use crate::prompts;
use crate::steps::json_in;
use crate::store::{self, short, word};
use crate::values::OPERATORS;
use axum::http::StatusCode;
use portal_engine::ai::AiAsk;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::Records;
use serde_json::{Map, Value, json};

const MAX_REQUEST: usize = 4000;

/// The kinds of step, as the model reads them.
fn kinds_text() -> String {
    let mut out = String::new();
    for k in &KINDS.kinds {
        out.push_str(&format!(
            "- {} ({}): {} Exits: {}.{}\n",
            k.kind,
            k.label,
            k.description,
            if k.exits.is_empty() {
                "none".to_owned()
            } else {
                k.exits.join(", ").replace("@options", "one per option key")
            },
            if k.runs {
                " Also takes onError, retries and retryWait."
            } else {
                ""
            }
        ));
        for f in &k.fields {
            let choices: Vec<&str> = f.options.iter().map(|o| o.value.as_str()).collect();
            out.push_str(&format!(
                "    {}: {}{}{} {}\n",
                f.key,
                f.kind,
                if f.required { ", required" } else { "" },
                if choices.is_empty() {
                    String::new()
                } else {
                    format!(" ({})", choices.join(" | "))
                },
                f.help.as_deref().unwrap_or_default()
            ));
        }
    }
    out
}

/// The records workflows know, one line each, without those the organization keeps closed.
fn records_text(blocked: &[String]) -> String {
    KNOWN
        .iter()
        .filter(|k| !crate::check::closed(blocked, &k.portal, &k.module))
        .map(|k| {
            let fields: Vec<String> = k
                .fields
                .iter()
                .map(|f| {
                    let star = if f.required { "*" } else { "" };
                    if f.options.is_empty() {
                        format!("{}{star}", f.key)
                    } else {
                        format!("{}{star} ({})", f.key, f.options.join("|"))
                    }
                })
                .collect();
            format!(
                "- {}.{} ({}): {}",
                k.portal,
                k.module,
                if k.writable {
                    "read and change"
                } else {
                    "events only"
                },
                fields.join(", ")
            )
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// The drawing in a model's answer. Steps keep the place they had in the drawing it started from.
fn read(answer: &Value, before: Option<&Drawing>) -> Result<Drawing, String> {
    let mut v = answer.clone();
    for n in v["nodes"].as_array_mut().into_iter().flatten() {
        // Some models write the config as text.
        if let Some(Ok(config)) = n["config"].as_str().map(serde_json::from_str::<Value>) {
            n["config"] = config;
        }
        if !n["config"].is_object() {
            n["config"] = json!({});
        }
    }
    let mut d: Drawing =
        serde_json::from_value(v).map_err(|e| format!("The drawing cannot be read: {e}"))?;
    if d.start().is_none() && d.node("start").is_none() {
        d.nodes.insert(
            0,
            Node {
                id: "start".into(),
                kind: "start".into(),
                ..Node::default()
            },
        );
        if let Some(first) = d.nodes.get(1).map(|n| n.id.clone()) {
            d.edges.push(crate::drawing::Edge {
                from: "start".into(),
                exit: "next".into(),
                to: first,
            });
        }
    }
    if let Some(why) = malformed(&d) {
        return Err(why);
    }
    let mut d = d.cleaned();
    d.tidy();
    if let Some(b) = before {
        d.limits = b.limits.clone();
        d.starts.by_hand.clone_from(&b.starts.by_hand);
    }
    Ok(d)
}

fn problems(issues: &[Issue]) -> String {
    issues
        .iter()
        .filter(|i| i.level == "error")
        .map(|i| {
            format!(
                "- {}: {}",
                if i.node.is_empty() {
                    "the workflow"
                } else {
                    &i.node
                },
                i.message
            )
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// A drawing for `request`, new or changed from `current`: `{ name, description, drawing, issues }`.
pub async fn build(
    records: &Records,
    org: &str,
    by: &str,
    request: &str,
    current: Option<&Drawing>,
) -> ApiResult<Value> {
    let request = request.trim();
    if request.chars().count() < 10 {
        return Err(ApiError::bad_request(
            "Say in a sentence or two what should happen.",
        ));
    }
    if request.chars().count() > MAX_REQUEST {
        return Err(ApiError::bad_request(format!(
            "Use at most {MAX_REQUEST} characters."
        )));
    }
    let settings = store::of(records).settings(org).await?;
    let mut drawn = current
        .map(|d| serde_json::to_string(d).unwrap_or_default())
        .unwrap_or_default();
    let mut wrong = String::new();
    let mut best: Option<Value> = None;
    for _ in 0..2 {
        let vars = Map::from_iter([
            ("request".to_owned(), json!(request)),
            ("drawing".to_owned(), json!(drawn)),
            ("problems".to_owned(), json!(wrong)),
            ("kinds".to_owned(), json!(kinds_text())),
            ("operators".to_owned(), json!(OPERATORS.join(", "))),
            ("records".to_owned(), json!(records_text(&settings.blocked))),
        ]);
        let ask = AiAsk::new(prompts::BUILD)
            .system(prompts::BUILD_RULES)
            .vars(vars)
            .by(by)
            .max_tokens(8000)
            .schema(json!({ "type": "object", "required": ["name", "nodes", "edges"] }));
        let answer = match records.ai().ask_text(org, ask).await {
            Ok(a) => a,
            // The second round only repairs: without it the first drawing is still worth showing.
            Err(_) if best.is_some() => break,
            Err(e) => return Err(e),
        };
        let found = json_in(&answer.text).unwrap_or(Value::Null);
        match read(&found, current) {
            Ok(d) => {
                let issues = check(&d, &settings.blocked);
                wrong = problems(&issues);
                drawn = serde_json::to_string(&d).unwrap_or_default();
                best = Some(json!({ "name": short(&word(&found, "name"), 100),
                    "description": short(&word(&found, "description"), 1000), "drawing": d, "issues": issues }));
                if wrong.is_empty() {
                    break;
                }
            }
            Err(why) => {
                wrong = format!("- {why}");
                drawn = short(&answer.text, 20_000);
            }
        }
    }
    best.ok_or_else(|| {
        ApiError::new(
            StatusCode::BAD_GATEWAY,
            "AI could not draw this. Say it in other words, or start from a template.",
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_the_model_what_exists() {
        let kinds = kinds_text();
        assert!(
            kinds.contains("- approval (Ask a person)") && kinds.contains("one per option key")
        );
        let all = records_text(&[]);
        assert!(all.contains("- crm.leads (read and change)"));
        assert!(!records_text(&["crm".into()]).contains("crm.leads"));
    }

    #[test]
    fn reads_what_the_model_drew() {
        let v = json!({ "nodes": [{ "id": "say", "kind": "notify", "config": "{\"subject\":\"Hi\"}" }, { "id": "m", "kind": "merge" }],
            "edges": [{ "from": "say", "exit": "next", "to": "m" }] });
        let mut before = Drawing::blank();
        before.limits.at_once = 2;
        let d = read(&v, Some(&before)).unwrap();
        assert_eq!(d.node("say").unwrap().config["subject"], json!("Hi"));
        assert!(d.entering("say").any(|e| e.from == "start"));
        assert_eq!(d.limits.at_once, 2);
        assert!(read(&json!({ "nodes": 1 }), None).is_err());
        assert!(
            read(&json!({ "nodes": [{ "id": "a", "kind": "magic" }] }), None)
                .unwrap_err()
                .contains("magic")
        );
    }
}
