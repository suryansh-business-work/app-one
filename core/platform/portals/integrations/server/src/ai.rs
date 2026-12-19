//! Language models. A test proves the key (and, where the provider lists them, that the model is there); a test
//! prompt returns the model's answer.
//!
//! Three request shapes cover the providers: the Responses API (OpenAI, xAI, Perplexity's Agent API), Chat
//! Completions (DeepSeek, Mistral, Groq, OpenRouter) and each of Anthropic's and Gemini's own APIs. No sampling
//! settings are sent: current reasoning models refuse or ignore them.

use crate::adapters::Sent;
use crate::http::{Ctx, json_or_error, truncate};
use crate::oauth::value_str;
use crate::store::Conn;
use reqwest::Method;
use serde::Deserialize;
use serde_json::{Value, json};
use std::time::Duration;

/// The Messages API version this adapter is written against.
const ANTHROPIC_VERSION: &str = "2026-10-21";
/// Models that take `fallbacks: "default"`: a prompt a safety classifier declines is re-run on a fallback model in
/// the same call instead of ending with nothing.
const ANTHROPIC_FALLBACK_MODELS: [&str; 6] = [
    "claude-fable-5-2",
    "claude-fable-5-1",
    "claude-fable-5",
    "claude-opus-5-5",
    "claude-opus-5",
    "claude-sonnet-5-5",
];
/// Anthropic requires a limit; thinking counts against it, so leave room.
const ANTHROPIC_MAX_TOKENS: u32 = 8192;
/// Added to the length a portal asks for, so thinking does not eat the answer.
const THINKING_ROOM: u32 = 4096;
/// A portal waits at most 120 seconds for an answer (`portal_engine::ai`), so a call gets a little less.
const ASK_TIMEOUT: Duration = Duration::from_secs(110);

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Shape {
    Responses,
    Chat,
}

/// The API root and request shape of the providers that speak OpenAI's formats.
fn openai_like(conn: &Conn) -> Option<(&'static str, Shape)> {
    Some(match conn.provider.id.as_str() {
        "openai" => ("https://api.openai.com/v1", Shape::Responses),
        "xai" => ("https://api.x.ai/v1", Shape::Responses),
        "perplexity" => ("https://api.perplexity.ai/v1", Shape::Responses),
        "deepseek" => ("https://api.deepseek.com", Shape::Chat),
        "mistral" if conn.cfg("region") == "eu" => ("https://api.eu.mistral.ai/v1", Shape::Chat),
        "mistral" => ("https://api.mistral.ai/v1", Shape::Chat),
        "groq" => ("https://api.groq.com/openai/v1", Shape::Chat),
        "openrouter" => ("https://openrouter.ai/api/v1", Shape::Chat),
        _ => return None,
    })
}

#[cfg(test)]
pub fn supported(id: &str) -> bool {
    matches!(
        id,
        "anthropic"
            | "gemini"
            | "openai"
            | "xai"
            | "perplexity"
            | "deepseek"
            | "mistral"
            | "groq"
            | "openrouter"
    )
}

async fn call(req: crate::http::Req) -> Result<Value, String> {
    json_or_error(req.send().await.map_err(|e| e.to_string())?).await
}

fn anthropic(ctx: &Ctx, conn: &Conn, method: Method, path: &str) -> crate::http::Req {
    ctx.http
        .request(method, ctx.url(&format!("https://api.anthropic.com{path}")))
        .header("x-api-key", conn.secret("api_key"))
        .header("anthropic-version", ANTHROPIC_VERSION)
}

fn gemini(ctx: &Ctx, conn: &Conn, method: Method, path: &str) -> crate::http::Req {
    ctx.http
        .request(
            method,
            ctx.url(&format!(
                "https://generativelanguage.googleapis.com/v1beta{path}"
            )),
        )
        // The header keeps the key out of URLs and logs.
        .header("x-goog-api-key", conn.secret("api_key"))
}

fn openai(ctx: &Ctx, conn: &Conn, method: Method, path: &str) -> Result<crate::http::Req, String> {
    let (base, _) =
        openai_like(conn).ok_or_else(|| format!("{} is not an AI provider.", conn.provider.id))?;
    let mut req = ctx
        .http
        .request(method, ctx.url(&format!("{base}{path}")))
        .bearer_auth(conn.secret("api_key"));
    if conn.provider.id == "openai" && !conn.cfg("organization").is_empty() {
        req = req.header("OpenAI-Organization", conn.cfg("organization"));
    }
    if conn.provider.id == "openrouter" {
        // OpenRouter's optional app attribution.
        req = req
            .header("HTTP-Referer", "https://dashapp.cloud")
            .header("X-OpenRouter-Title", "dashapp.cloud");
    }
    Ok(req)
}

/// The text of a Responses-API answer: every `output_text` of every `message` item (a reasoning item often comes
/// first, so never just the first).
fn responses_text(v: &Value) -> String {
    v["output"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|item| item["type"] == "message")
        .flat_map(|item| item["content"].as_array().cloned().unwrap_or_default())
        .filter(|c| c["type"] == "output_text")
        .map(|c| value_str(&c["text"]))
        .collect::<Vec<_>>()
        .join("")
}

/// `choices[0].message.content`: a string, or (Mistral with reasoning) a list of chunks of which the `text` ones
/// are the answer.
fn chat_text(v: &Value) -> String {
    let content = &v["choices"][0]["message"]["content"];
    match content {
        Value::Array(chunks) => chunks
            .iter()
            .filter(|c| c["type"] == "text")
            .map(|c| value_str(&c["text"]))
            .collect::<Vec<_>>()
            .join(""),
        other => value_str(other),
    }
}

/// OpenRouter and others report some failures inside a 200 answer.
fn embedded_error(v: &Value) -> Option<String> {
    let e = if v["error"].is_object() {
        &v["error"]
    } else {
        &v["choices"][0]["error"]
    };
    e.is_object().then(|| value_str(&e["message"]))
}

pub async fn test(ctx: &Ctx, conn: &mut Conn) -> Result<String, String> {
    let model = conn.cfg("model");
    let name = conn.provider.name.clone();
    let fail = |e: String| format!("{name}: {e}");
    match conn.provider.id.as_str() {
        "anthropic" => {
            let v = call(anthropic(
                ctx,
                conn,
                Method::GET,
                &format!("/v1/models/{model}"),
            ))
            .await
            .map_err(fail)?;
            Ok(format!(
                "The key works; prompts go to {}.",
                value_str(&v["display_name"])
            ))
        }
        "gemini" => {
            let v = call(gemini(ctx, conn, Method::GET, &format!("/models/{model}")))
                .await
                .map_err(fail)?;
            Ok(format!(
                "The key works; prompts go to {}.",
                value_str(&v["displayName"])
            ))
        }
        "openrouter" => {
            // OpenRouter's model list is public: the key endpoint is what proves the key.
            let v = call(openai(ctx, conn, Method::GET, "/key")?)
                .await
                .map_err(fail)?;
            let left = &v["data"]["limit_remaining"];
            Ok(format!(
                "The key works{}; prompts go to {model}.",
                if left.is_number() {
                    format!(" ({left} credits left on it)")
                } else {
                    String::new()
                }
            ))
        }
        "xai" => {
            // xAI may answer a wrong key with 400 rather than 401.
            let v = call(openai(ctx, conn, Method::GET, "/api-key")?)
                .await
                .map_err(fail)?;
            if ["team_blocked", "api_key_blocked", "api_key_disabled"]
                .iter()
                .any(|k| v[*k] == json!(true))
            {
                return Err(format!(
                    "{name}: the key or its team is blocked or disabled."
                ));
            }
            Ok(format!("The key works; prompts go to {model}."))
        }
        "perplexity" => {
            // Perplexity has no read-only call that checks a key: a tiny prompt is the test.
            call(
                openai(ctx, conn, Method::POST, "/agent")?
                    .json(&json!({ "model": model, "input": "ping", "max_output_tokens": 16 })),
            )
            .await
            .map_err(fail)?;
            Ok(format!("The key works; prompts go to {model}."))
        }
        _ => {
            let v = call(openai(ctx, conn, Method::GET, "/models")?)
                .await
                .map_err(fail)?;
            let models = v["data"].as_array().cloned().unwrap_or_default();
            let known = |m: &Value| {
                m["id"] == json!(model)
                    || m["aliases"]
                        .as_array()
                        .is_some_and(|a| a.iter().any(|x| x == &json!(model)))
            };
            if !models.is_empty() && !models.iter().any(known) {
                return Err(format!(
                    "The key works, but it cannot use the model {model}. Some it can: {}.",
                    truncate(
                        &models
                            .iter()
                            .take(12)
                            .map(|m| value_str(&m["id"]))
                            .collect::<Vec<_>>()
                            .join(", "),
                        300
                    )
                ));
            }
            Ok(format!("The key works; prompts go to {model}."))
        }
    }
}

/// The provider's own list of models, as it writes them.
pub async fn models(ctx: &Ctx, conn: &Conn) -> Result<Vec<Value>, String> {
    let name = conn.provider.name.clone();
    let (req, list) = match conn.provider.id.as_str() {
        "anthropic" => (
            anthropic(ctx, conn, Method::GET, "/v1/models").query(&[("limit", "1000")]),
            "data",
        ),
        "gemini" => (
            gemini(ctx, conn, Method::GET, "/models").query(&[("pageSize", "1000")]),
            "models",
        ),
        _ => (openai(ctx, conn, Method::GET, "/models")?, "data"),
    };
    let v = call(req).await.map_err(|e| format!("{name}: {e}"))?;
    let all = v[list].as_array().cloned();
    let all = all.ok_or_else(|| format!("{name} did not send a list of models."))?;
    // Gemini lists models that only make embeddings or pictures too.
    let writes = |m: &Value| {
        m["supportedGenerationMethods"]
            .as_array()
            .is_none_or(|a| a.iter().any(|x| x == "generateContent"))
    };
    Ok(all.into_iter().filter(writes).collect())
}

/// A picture sent along with a question: its media type and its bytes in base64.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Picture {
    pub mime: String,
    pub data: String,
}

impl Picture {
    fn url(&self) -> String {
        format!("data:{};base64,{}", self.mime, self.data)
    }
}

/// The question as a provider takes it: its text alone, or the pictures first and then the text.
fn with_pictures(ask: &Ask, text: Value, picture: impl Fn(&Picture) -> Value) -> Value {
    let mut parts: Vec<Value> = ask.pictures.iter().map(picture).collect();
    parts.push(text);
    Value::Array(parts)
}

/// One question to a model.
#[derive(Debug, Clone, Default)]
pub struct Ask {
    /// Rules the model follows ("" for none).
    pub system: String,
    pub prompt: String,
    /// A model instead of the connection's own ("" for the connection's).
    pub model: String,
    /// The longest answer wanted, in tokens.
    pub max_tokens: Option<u32>,
    /// Pictures the model looks at. One that cannot read them says so; they are never left out.
    pub pictures: Vec<Picture>,
}

/// What the model answered and what it took.
#[derive(Debug, Clone, PartialEq)]
pub struct Answer {
    pub text: String,
    pub reference: String,
    pub model: String,
    pub tokens_in: u64,
    pub tokens_out: u64,
}

/// Sends one prompt and returns the answer as the delivery's detail.
pub async fn prompt(ctx: &Ctx, conn: &Conn, prompt: &str) -> Result<Sent, String> {
    let a = ask(
        ctx,
        conn,
        &Ask {
            prompt: prompt.to_owned(),
            ..Ask::default()
        },
    )
    .await?;
    Ok(Sent {
        detail: Some(a.text),
        ..Sent::new(a.reference, "completed")
    })
}

/// The first of `keys` in the provider's usage block that is a number.
fn tokens(usage: &Value, keys: &[&str]) -> u64 {
    keys.iter().find_map(|k| usage[*k].as_u64()).unwrap_or(0)
}

const CUT_OFF: &str = "the answer was too long and was cut off. Ask for less at a time.";

/// Asks the connection's provider and waits for the whole answer.
pub async fn ask(ctx: &Ctx, conn: &Conn, ask: &Ask) -> Result<Answer, String> {
    let model = if ask.model.trim().is_empty() {
        conn.cfg("model")
    } else {
        ask.model.trim().to_owned()
    };
    let (prompt, system) = (ask.prompt.as_str(), ask.system.trim());
    let name = &conn.provider.name;
    let fail = |e: String| format!("{name}: {e}");
    let call = |req: crate::http::Req| call(req.timeout(ASK_TIMEOUT));
    let plain = ask.pictures.is_empty();
    let (reference, answer, tokens_in, tokens_out) = match conn.provider.id.as_str() {
        "anthropic" => {
            let content = if plain {
                json!(prompt)
            } else {
                with_pictures(
                    ask,
                    json!({ "type": "text", "text": prompt }),
                    |p| json!({ "type": "image", "source": { "type": "base64", "media_type": p.mime, "data": p.data } }),
                )
            };
            let mut body = json!({
                "model": model,
                "max_tokens": ask.max_tokens.map_or(ANTHROPIC_MAX_TOKENS, |n| {
                    n.saturating_add(THINKING_ROOM).max(ANTHROPIC_MAX_TOKENS)
                }),
                "messages": [{ "role": "user", "content": content }],
            });
            if !system.is_empty() {
                body["system"] = json!(system);
            }
            let mut req = anthropic(ctx, conn, Method::POST, "/v1/messages");
            if ANTHROPIC_FALLBACK_MODELS.contains(&model.as_str()) {
                body["fallbacks"] = json!("default");
                req = req.header("anthropic-beta", "server-side-fallback-2026-07-01");
            }
            let v = call(req.json(&body)).await.map_err(fail)?;
            if v["stop_reason"] == "refusal" {
                return Err(format!("{name}: the model declined this prompt."));
            }
            if v["stop_reason"] == "max_tokens" {
                return Err(format!("{name}: {CUT_OFF}"));
            }
            let text = v["content"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|b| b["type"] == "text")
                .map(|b| value_str(&b["text"]))
                .collect::<Vec<_>>()
                .join("");
            let usage = &v["usage"];
            (
                value_str(&v["id"]),
                text,
                tokens(usage, &["input_tokens"]),
                tokens(usage, &["output_tokens"]),
            )
        }
        "gemini" => {
            let parts = with_pictures(
                ask,
                json!({ "text": prompt }),
                |p| json!({ "inlineData": { "mimeType": p.mime, "data": p.data } }),
            );
            let mut body = json!({ "contents": [{ "role": "user", "parts": parts }] });
            if !system.is_empty() {
                body["systemInstruction"] = json!({ "parts": [{ "text": system }] });
            }
            let v = call(
                gemini(
                    ctx,
                    conn,
                    Method::POST,
                    &format!("/models/{model}:generateContent"),
                )
                .json(&body),
            )
            .await
            .map_err(fail)?;
            let candidate = &v["candidates"][0];
            if candidate.is_null() {
                return Err(format!(
                    "{name} gave no answer ({}).",
                    value_str(&v["promptFeedback"]["blockReason"])
                ));
            }
            if candidate["finishReason"] == "MAX_TOKENS" {
                return Err(format!("{name}: {CUT_OFF}"));
            }
            let text = candidate["content"]["parts"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|p| p["thought"] != json!(true))
                .map(|p| value_str(&p["text"]))
                .collect::<Vec<_>>()
                .join("");
            let usage = &v["usageMetadata"];
            (
                value_str(&v["responseId"]),
                text,
                tokens(usage, &["promptTokenCount"]),
                tokens(usage, &["candidatesTokenCount"]) + tokens(usage, &["thoughtsTokenCount"]),
            )
        }
        _ => {
            let (_, shape) = openai_like(conn)
                .ok_or_else(|| format!("{} is not an AI provider.", conn.provider.id))?;
            let v = match shape {
                Shape::Responses => {
                    let input = if plain {
                        json!(prompt)
                    } else {
                        let text = json!({ "type": "input_text", "text": prompt });
                        let content = with_pictures(
                            ask,
                            text,
                            |p| json!({ "type": "input_image", "image_url": p.url() }),
                        );
                        json!([{ "role": "user", "content": content }])
                    };
                    let mut body = json!({ "model": model, "input": input });
                    if !system.is_empty() {
                        body["instructions"] = json!(system);
                    }
                    if conn.provider.id == "perplexity" {
                        body["tools"] = json!([{ "type": "web_search" }]);
                    }
                    call(
                        openai(
                            ctx,
                            conn,
                            Method::POST,
                            if conn.provider.id == "perplexity" {
                                "/agent"
                            } else {
                                "/responses"
                            },
                        )?
                        .json(&body),
                    )
                    .await
                }
                Shape::Chat => {
                    let content = if plain {
                        json!(prompt)
                    } else {
                        with_pictures(
                            ask,
                            json!({ "type": "text", "text": prompt }),
                            |p| json!({ "type": "image_url", "image_url": { "url": p.url() } }),
                        )
                    };
                    let mut messages = vec![json!({ "role": "user", "content": content })];
                    if !system.is_empty() {
                        messages.insert(0, json!({ "role": "system", "content": system }));
                    }
                    call(
                        openai(ctx, conn, Method::POST, "/chat/completions")?
                            .json(&json!({ "model": model, "messages": messages })),
                    )
                    .await
                }
            }
            .map_err(fail)?;
            if let Some(e) = embedded_error(&v) {
                return Err(format!("{name}: {e}"));
            }
            if v["status"] == "incomplete" || v["choices"][0]["finish_reason"] == "length" {
                return Err(format!("{name}: {CUT_OFF}"));
            }
            let text = match shape {
                Shape::Responses => responses_text(&v),
                Shape::Chat => chat_text(&v),
            };
            let usage = &v["usage"];
            (
                value_str(&v["id"]),
                text,
                tokens(usage, &["input_tokens", "prompt_tokens"]),
                tokens(usage, &["output_tokens", "completion_tokens"]),
            )
        }
    };
    if answer.trim().is_empty() {
        return Err(format!("{name} returned an empty answer."));
    }
    Ok(Answer {
        text: answer,
        reference,
        model,
        tokens_in,
        tokens_out,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_every_answer_shape() {
        let responses = json!({ "output": [
            { "type": "reasoning", "summary": [] },
            { "type": "message", "content": [{ "type": "output_text", "text": "po" }, { "type": "output_text", "text": "ng" }] }
        ] });
        assert_eq!(responses_text(&responses), "pong");
        assert_eq!(
            chat_text(&json!({ "choices": [{ "message": { "content": "pong" } }] })),
            "pong"
        );
        let mistral = json!({ "choices": [{ "message": { "content": [
            { "type": "thinking", "thinking": [{ "type": "text", "text": "hmm" }] },
            { "type": "text", "text": "pong" }
        ] } }] });
        assert_eq!(chat_text(&mistral), "pong");
        assert_eq!(
            embedded_error(&json!({ "error": { "message": "No credits" } })).as_deref(),
            Some("No credits")
        );
        assert_eq!(
            embedded_error(&json!({ "choices": [{ "error": { "message": "Model down" } }] }))
                .as_deref(),
            Some("Model down")
        );
        assert!(embedded_error(&json!({ "error": null, "choices": [] })).is_none());
    }
}
