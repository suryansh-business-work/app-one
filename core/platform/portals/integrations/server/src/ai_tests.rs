//! Portals' questions to models: every provider's request and answer, and a question's whole way from the asking
//! portal's event to the answer event, against MongoDB and a local mock provider.

use crate::Integrations;
use crate::ai::{Ask, Picture, ask};
use crate::dispatch;
use crate::mock_tests::{Reply, Seen, conn, mock, ok};
use crate::vault::Vault;
use axum::http::{Method, StatusCode};
use mongodb::bson::{DateTime, Document, doc};
use portal_engine::events::{Envelope, OUTBOX};
use portal_engine::testing::{Harness, org_event, sso};
use serde_json::{Map, Value, json};
use std::sync::{Arc, Mutex};

fn question(system: &str, max_tokens: Option<u32>) -> Ask {
    Ask {
        system: system.into(),
        prompt: "Score Cafe Blue.".into(),
        model: String::new(),
        max_tokens,
        pictures: Vec::new(),
    }
}

fn sent(seen: &Arc<Mutex<Vec<Seen>>>) -> Value {
    serde_json::from_str(&seen.lock().unwrap().last().unwrap().body).unwrap()
}

#[tokio::test]
async fn every_provider_gets_the_rules_and_counts_its_tokens() {
    // Anthropic: a system field, and room to think on top of the length asked for.
    let (ctx, seen) = mock(vec![(
        "/v1/messages",
        ok(json!({ "id": "msg_1", "stop_reason": "end_turn", "content": [{ "type": "thinking", "thinking": "" }, { "type": "text", "text": "7" }],
            "usage": { "input_tokens": 20, "output_tokens": 5 } })),
    )])
    .await;
    let c = conn(
        "anthropic",
        json!({ "model": "claude-opus-5-5" }),
        json!({ "api_key": "k" }),
    );
    let a = ask(&ctx, &c, &question("Be strict.", Some(6000)))
        .await
        .unwrap();
    assert_eq!(
        (a.text.as_str(), a.reference.as_str(), a.model.as_str()),
        ("7", "msg_1", "claude-opus-5-5")
    );
    assert_eq!((a.tokens_in, a.tokens_out), (20, 5));
    let body = sent(&seen);
    assert_eq!(body["system"], "Be strict.");
    assert_eq!(body["max_tokens"], 6000 + 4096);
    // A short answer still leaves the model room, and no rules means no field.
    ask(&ctx, &c, &question("  ", Some(50))).await.unwrap();
    let body = sent(&seen);
    assert!(body.get("system").is_none());
    assert_eq!(body["max_tokens"], 8192);

    // Gemini: thinking is paid for, so it counts as output.
    let (ctx, seen) = mock(vec![(
        "/v1beta/models/gemini-test:generateContent",
        ok(json!({ "responseId": "g1", "candidates": [{ "content": { "parts": [{ "text": "hmm", "thought": true }, { "text": "8" }] } }],
            "usageMetadata": { "promptTokenCount": 11, "candidatesTokenCount": 2, "thoughtsTokenCount": 30 } })),
    )])
    .await;
    let c = conn(
        "gemini",
        json!({ "model": "gemini-test" }),
        json!({ "api_key": "k" }),
    );
    let a = ask(&ctx, &c, &question("Be strict.", None)).await.unwrap();
    assert_eq!((a.text.as_str(), a.tokens_in, a.tokens_out), ("8", 11, 32));
    assert_eq!(
        sent(&seen)["systemInstruction"]["parts"][0]["text"],
        "Be strict."
    );

    // The Responses API, with the model the question names instead of the connection's.
    let (ctx, seen) = mock(vec![(
        "/v1/responses",
        ok(json!({ "id": "r1", "status": "completed", "output": [{ "type": "message", "content": [{ "type": "output_text", "text": "9" }] }],
            "usage": { "input_tokens": 12, "output_tokens": 3 } })),
    )])
    .await;
    let c = conn(
        "openai",
        json!({ "model": "small" }),
        json!({ "api_key": "k" }),
    );
    let a = ask(
        &ctx,
        &c,
        &Ask {
            model: "large".into(),
            ..question("Be strict.", None)
        },
    )
    .await
    .unwrap();
    assert_eq!(
        (a.model.as_str(), a.tokens_in, a.tokens_out),
        ("large", 12, 3)
    );
    let body = sent(&seen);
    assert_eq!(
        (&body["instructions"], &body["model"]),
        (&json!("Be strict."), &json!("large"))
    );

    // Chat Completions: the rules are the first message.
    let (ctx, seen) = mock(vec![(
        "/openai/v1/chat/completions",
        ok(json!({ "id": "c1", "choices": [{ "finish_reason": "stop", "message": { "content": "6" } }],
            "usage": { "prompt_tokens": 14, "completion_tokens": 1 } })),
    )])
    .await;
    let c = conn(
        "groq",
        json!({ "model": "llama" }),
        json!({ "api_key": "k" }),
    );
    let a = ask(&ctx, &c, &question("Be strict.", None)).await.unwrap();
    assert_eq!((a.tokens_in, a.tokens_out), (14, 1));
    let body = sent(&seen);
    assert_eq!(
        (
            &body["messages"][0]["role"],
            &body["messages"][0]["content"],
            &body["messages"][1]["role"]
        ),
        (&json!("system"), &json!("Be strict."), &json!("user"))
    );
}

#[tokio::test]
async fn every_provider_sees_the_pictures() {
    let answer = json!({ "id": "x", "stop_reason": "end_turn", "content": [{ "type": "text", "text": "A cup" }],
        "candidates": [{ "content": { "parts": [{ "text": "A cup" }] } }],
        "output": [{ "type": "message", "content": [{ "type": "output_text", "text": "A cup" }] }],
        "choices": [{ "finish_reason": "stop", "message": { "content": "A cup" } }] });
    let link = "data:image/png;base64,aGk=";
    for (provider, path, at, sees) in [
        (
            "anthropic",
            "/v1/messages",
            "/messages/0/content",
            json!([{ "type": "image", "source": { "type": "base64", "media_type": "image/png", "data": "aGk=" } },
                { "type": "text", "text": "Score Cafe Blue." }]),
        ),
        (
            "gemini",
            "/v1beta/models/m:generateContent",
            "/contents/0/parts",
            json!([{ "inlineData": { "mimeType": "image/png", "data": "aGk=" } }, { "text": "Score Cafe Blue." }]),
        ),
        (
            "openai",
            "/v1/responses",
            "/input/0/content",
            json!([{ "type": "input_image", "image_url": link }, { "type": "input_text", "text": "Score Cafe Blue." }]),
        ),
        (
            "groq",
            "/openai/v1/chat/completions",
            "/messages/0/content",
            json!([{ "type": "image_url", "image_url": { "url": link } }, { "type": "text", "text": "Score Cafe Blue." }]),
        ),
    ] {
        let (ctx, seen) = mock(vec![(path, ok(answer.clone()))]).await;
        let c = conn(provider, json!({ "model": "m" }), json!({ "api_key": "k" }));
        let mut q = question("", None);
        q.pictures = vec![Picture {
            mime: "image/png".into(),
            data: "aGk=".into(),
        }];
        assert_eq!(ask(&ctx, &c, &q).await.unwrap().text, "A cup", "{provider}");
        assert_eq!(sent(&seen).pointer(at), Some(&sees), "{provider}");
    }
}

#[test]
fn a_question_with_pictures_holds_its_text_next_to_them() {
    let read = |v: Value| dispatch::question(v.as_object().unwrap());
    let picture = json!({ "mime": "image/png", "data": "aGk=" });
    let q = read(
        json!({ "prompt": "", "ask": { "prompt": "Hi", "model": null, "images": [picture] } }),
    )
    .unwrap();
    assert_eq!(
        (q.prompt.as_str(), q.model.as_str(), q.pictures.len()),
        ("Hi", "", 1)
    );
    for (v, why) in [
        (json!({ "prompt": "" }), "The question is empty."),
        (
            json!({ "prompt": "Hi", "ask": { "prompt": "", "images": [] } }),
            "The question is empty.",
        ),
        (
            json!({ "ask": { "prompt": "Hi", "images": ["x"] } }),
            "The pictures could not be read.",
        ),
    ] {
        assert_eq!(read(v).unwrap_err(), why);
    }
}

#[tokio::test]
async fn half_an_answer_is_a_failure() {
    for (provider, path, reply) in [
        (
            "anthropic",
            "/v1/messages",
            json!({ "stop_reason": "max_tokens", "content": [{ "type": "text", "text": "{\"sco" }] }),
        ),
        (
            "gemini",
            "/v1beta/models/m:generateContent",
            json!({ "candidates": [{ "finishReason": "MAX_TOKENS", "content": { "parts": [{ "text": "{" }] } }] }),
        ),
        (
            "openai",
            "/v1/responses",
            json!({ "status": "incomplete", "output": [{ "type": "message", "content": [{ "type": "output_text", "text": "{" }] }] }),
        ),
        (
            "groq",
            "/openai/v1/chat/completions",
            json!({ "choices": [{ "finish_reason": "length", "message": { "content": "{" } }] }),
        ),
    ] {
        let (ctx, _) = mock(vec![(path, ok(reply))]).await;
        let c = conn(provider, json!({ "model": "m" }), json!({ "api_key": "k" }));
        let err = ask(&ctx, &c, &question("", None)).await.unwrap_err();
        assert!(err.contains("cut off"), "{provider}: {err}");
    }
}

const ORG: &str = "acme";

pub struct World {
    pub h: Harness,
    seen: Arc<Mutex<Vec<Seen>>>,
}

/// Integrations with organization acme.
pub async fn acme(ctx: crate::http::Ctx) -> Harness {
    let ext = Integrations {
        vault: Vault::from_base64(portal_engine::seal::DEV_KEY).unwrap(),
        ctx,
        asking: Arc::new(tokio::sync::Semaphore::new(1)),
        pushing: Arc::new(tokio::sync::Semaphore::new(1)),
        transit: portal_engine::seal::Sealer::from_base64(portal_engine::seal::DEV_KEY, "").ok(),
        origin: "https://integrations.example".into(),
    };
    let h = Harness::with_ext(crate::DEFINITION, true, true, Some(Arc::new(ext))).await;
    h.send(org_event(ORG, 1, "Acme")).await;
    h
}

/// Integrations with organization acme, whose questions go to the mock.
pub async fn world(reply: Reply) -> World {
    let (ctx, seen) = mock(vec![("/v1/messages", reply)]).await;
    let h = acme(ctx).await;
    World { h, seen }
}

impl World {
    pub async fn connect(&self, portals: &[&str]) {
        let (s, r) = self
            .h
            .call(
                Method::POST,
                &format!("/api/o/{ORG}/connections"),
                Some(
                    json!({ "provider": "anthropic", "name": "Main AI", "portals": portals,
                    "values": { "api_key": "sk-ant-test", "model": "claude-opus-5-5" } }),
                ),
                Some(&sso("root@dashapp.cloud", true)),
            )
            .await;
        assert_eq!(s, StatusCode::CREATED, "{r}");
    }

    /// The CRM asks, as `records.ai()` there does; waits for the log entry.
    pub async fn ask(&self, id: &str, more: Value) -> Map<String, Value> {
        self.h.send(request(id, more)).await;
        for _ in 0..800 {
            if let Some(d) = self.delivery(id).await {
                return d;
            }
            tokio::time::sleep(std::time::Duration::from_millis(25)).await;
        }
        panic!("question {id} was never answered");
    }

    pub async fn delivery(&self, id: &str) -> Option<Map<String, Value>> {
        self.h
            .records
            .find_by_source(ORG, dispatch::MODULE, &format!("crm.ai-requests:{id}"))
            .await
            .unwrap()
            .map(|d| d.values)
    }

    /// The values of every answer sent back to question `id`.
    pub async fn answers(&self, id: &str) -> Vec<Value> {
        use futures::TryStreamExt;
        let docs: Vec<Document> = self
            .h
            .records
            .db
            .collection::<Document>(OUTBOX)
            .find(doc! { "routingKey": dispatch::AI_ANSWER })
            .await
            .unwrap()
            .try_collect()
            .await
            .unwrap();
        docs.iter()
            .map(|d| serde_json::from_str::<Value>(d.get_str("body").unwrap()).unwrap())
            .filter(|e| e["data"]["source"] == json!(format!("crm.ai-requests:{id}")))
            .map(|e| e["data"]["values"].clone())
            .collect()
    }

    pub fn asked(&self) -> usize {
        self.seen.lock().unwrap().len()
    }
}

pub fn request(id: &str, more: Value) -> Envelope {
    let mut values = json!({ "status": "queued", "channel": "ai", "feature": "score.user", "prompt": "Score Cafe Blue.",
        "system": "Be strict.", "person": "asha@acme.com", "maxTokens": 500 });
    for (k, v) in more.as_object().unwrap() {
        values[k] = v.clone();
    }
    Envelope::new(
        "crm.ai-requests.created",
        "crm",
        ORG,
        "asha@acme.com",
        0,
        json!({ "id": id, "title": "score.user", "values": values, "changed": [] }),
    )
}

pub fn seven() -> Reply {
    ok(
        json!({ "id": "msg_1", "stop_reason": "end_turn", "content": [{ "type": "text", "text": "Seven, on a busy street" }],
        "usage": { "input_tokens": 20, "output_tokens": 5 } }),
    )
}

#[tokio::test]
async fn a_portals_question_is_answered_once_and_the_answer_is_not_kept() {
    let w = world(seven()).await;
    w.connect(&[]).await;
    let d = w.ask("q1", json!({})).await;
    for (k, v) in [
        ("status", json!("completed")),
        ("channel", json!("ai")),
        ("feature", json!("score.user")),
        ("person", json!("asha@acme.com")),
        ("requestedBy", json!("CRM")),
        ("connection", json!("Main AI")),
        ("model", json!("claude-opus-5-5")),
        ("tokensIn", json!(20)),
        ("tokensOut", json!(5)),
    ] {
        assert_eq!(
            d[k].as_f64().map_or(d[k].clone(), |n| json!(n as i64)),
            v,
            "{k}"
        );
    }
    assert!(
        !serde_json::to_string(&d).unwrap().contains("busy street"),
        "the log keeps no answer"
    );
    let back = w.answers("q1").await;
    assert_eq!(back.len(), 1);
    assert_eq!(back[0]["answer"], "Seven, on a busy street");
    assert_eq!(back[0]["tokensIn"], 20);

    // The queue may deliver an event twice: the model is asked once.
    w.h.send(request("q1", json!({}))).await;
    w.ask("q2", json!({})).await;
    assert_eq!((w.asked(), w.answers("q1").await.len()), (2, 1));
    w.h.drop().await;
}

#[tokio::test]
async fn a_question_that_cannot_be_asked_says_why() {
    let w = world((
        401,
        json!({ "error": { "message": "invalid x-api-key" } }),
        vec![],
    ))
    .await;
    let error = |d: &Map<String, Value>| d["error"].as_str().unwrap_or_default().to_owned();

    let d = w.ask("none", json!({})).await;
    assert_eq!(d["status"], "failed");
    assert!(error(&d).contains("No default"), "{}", error(&d));
    let back = w.answers("none").await;
    assert_eq!(back[0]["status"], "failed");
    assert_eq!(back[0]["error"], json!(error(&d)));

    w.connect(&["marketing"]).await;
    let d = w.ask("not-shared", json!({})).await;
    assert!(error(&d).contains("not shared with CRM"), "{}", error(&d));
    w.h.records
        .db
        .collection::<Document>(crate::store::COLL)
        .update_one(doc! { "org": ORG }, doc! { "$set": { "portals": [] } })
        .await
        .unwrap();
    let d = w.ask("empty", json!({ "prompt": "  " })).await;
    assert!(error(&d).contains("empty"), "{}", error(&d));
    assert_eq!(w.asked(), 0, "nothing reached the provider");

    let d = w.ask("refused", json!({})).await;
    assert!(error(&d).contains("invalid x-api-key"), "{}", error(&d));

    // Nobody waits for an old question any more: it costs nothing.
    let mut old = request("old", json!({}));
    old.occurred_at = DateTime::from_millis(DateTime::now().timestamp_millis() - 600_000)
        .try_to_rfc3339_string()
        .unwrap();
    w.h.send(old).await;
    for _ in 0..800 {
        if w.delivery("old").await.is_some() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
    }
    let d = w.delivery("old").await.unwrap();
    assert!(error(&d).contains("waited too long"), "{}", error(&d));
    assert_eq!(w.asked(), 1);
    w.h.drop().await;
}
