//! Integration tests: the real router against a real MongoDB, over HTTP.
mod common;

use common::{McpSession, TOKEN, TestApp};
use hello_world_server::audit;
use hello_world_server::config::AppEnv;
use mongodb::bson::{Document, doc};
use serde_json::{Value, json};

#[tokio::test]
async fn greets_by_name_and_the_world() {
    let app = TestApp::start(AppEnv::Staging).await;
    let hi = app.greet(json!("  Asha ")).await;
    assert_eq!(hi["__typename"], "Greeting");
    assert_eq!(hi["message"], "Hello, Asha!");
    assert_eq!(app.greet(Value::Null).await["message"], "Hello, World!");
    assert_eq!(app.greet(json!("")).await["message"], "Hello, World!");
    app.cleanup().await;
}

#[tokio::test]
async fn refuses_invalid_names_with_a_field_error() {
    let app = TestApp::start(AppEnv::Staging).await;
    let long = app.greet(json!("a".repeat(51))).await;
    assert_eq!(long["__typename"], "ValidationError");
    assert_eq!(long["fields"][0]["field"], "name");
    assert_eq!(long["fields"][0]["message"], "Use 50 characters or fewer");
    let control = app.greet(json!("Asha\nRao")).await;
    assert_eq!(control["__typename"], "ValidationError");
    app.cleanup().await;
}

#[tokio::test]
async fn reports_health_over_http_and_graphql() {
    let app = TestApp::start(AppEnv::Staging).await;
    let resp = app
        .http
        .get(format!("{}/health", app.base))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), 200);
    assert_eq!(
        resp.json::<Value>().await.unwrap(),
        json!({ "status": "ok", "database": true })
    );
    let v = app
        .graphql("{ getHealth { status database } }", json!({}))
        .await;
    assert_eq!(
        v["data"]["getHealth"],
        json!({ "status": "ok", "database": true })
    );
    app.cleanup().await;
}

#[tokio::test]
async fn reports_a_degraded_database() {
    let app = TestApp::start_broken(AppEnv::Staging).await;
    let resp = app
        .http
        .get(format!("{}/health", app.base))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), 503);
    let v = app
        .graphql("{ getHealth { status database } }", json!({}))
        .await;
    assert_eq!(
        v["data"]["getHealth"],
        json!({ "status": "degraded", "database": false })
    );
    // The greeting does not need the database.
    assert_eq!(app.greet(json!("Asha")).await["message"], "Hello, Asha!");
    let mut mcp = app.mcp().await;
    assert_eq!(
        mcp.call("get_health", json!({})).await.unwrap(),
        json!({ "status": "degraded", "database": false })
    );
}

#[tokio::test]
async fn production_hides_the_schema() {
    let app = TestApp::start(AppEnv::Production).await;
    let v = app
        .graphql("{ __schema { types { name } } }", json!({}))
        .await;
    // async-graphql answers introspection with a null schema when it is turned off.
    assert!(
        v["data"]["__schema"].is_null(),
        "introspection must be off: {v}"
    );
    let staging = TestApp::start(AppEnv::Staging).await;
    let v = staging
        .graphql("{ __schema { types { name } } }", json!({}))
        .await;
    assert!(
        v["data"]["__schema"]["types"].is_array(),
        "staging keeps it: {v}"
    );
    staging.cleanup().await;
    assert_eq!(app.greet(json!("Asha")).await["message"], "Hello, Asha!");
    app.cleanup().await;
}

#[tokio::test]
async fn refuses_oversized_bodies() {
    let app = TestApp::start(AppEnv::Staging).await;
    let resp = app
        .http
        .post(format!("{}/api/graphql", app.base))
        .header("content-type", "application/json")
        .body(format!("{{\"query\":\"{}\"}}", "a".repeat(20_000)))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), 413);
    app.cleanup().await;
}

#[tokio::test]
async fn mcp_greets_and_audits_without_the_name() {
    let app = TestApp::start(AppEnv::Staging).await;
    let mut mcp = app.mcp().await;
    assert!(mcp.instructions.contains("greet"));
    let tools = mcp.request("tools/list", json!({})).await;
    let names: Vec<&str> = tools["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["name"].as_str().unwrap())
        .collect();
    assert_eq!(names.len(), 2);
    assert!(names.contains(&"greet") && names.contains(&"get_health"));
    assert_eq!(
        mcp.call("greet", json!({ "name": "Asha" })).await.unwrap(),
        json!({ "message": "Hello, Asha!" })
    );
    assert_eq!(
        mcp.call("greet", json!({})).await.unwrap(),
        json!({ "message": "Hello, World!" })
    );
    let err = mcp
        .call("greet", json!({ "name": "a".repeat(51) }))
        .await
        .unwrap_err();
    assert!(err.contains("50 characters"), "{err}");
    assert_eq!(
        mcp.call("get_health", json!({})).await.unwrap(),
        json!({ "status": "ok", "database": true })
    );

    let entries: Vec<Document> = {
        use futures::TryStreamExt;
        app.db
            .collection::<Document>(audit::COLLECTION)
            .find(doc! {})
            .await
            .unwrap()
            .try_collect()
            .await
            .unwrap()
    };
    let outcomes: Vec<(&str, &str)> = entries
        .iter()
        .map(|d| (d.get_str("tool").unwrap(), d.get_str("outcome").unwrap()))
        .collect();
    assert_eq!(
        outcomes,
        vec![
            ("greet", "ok"),
            ("greet", "ok"),
            ("greet", "invalid"),
            ("get_health", "ok")
        ]
    );
    assert!(
        entries
            .iter()
            .all(|d| !d.contains_key("name") && !d.contains_key("args"))
    );
    app.cleanup().await;
}

#[tokio::test]
async fn mcp_needs_the_token_and_a_known_host() {
    let app = TestApp::start(AppEnv::Staging).await;
    let url = format!("{}/mcp", app.base);
    for auth in [None, Some("Bearer wrong-token")] {
        let mut req = app.http.post(&url).json(&json!({}));
        if let Some(a) = auth {
            req = req.header("authorization", a);
        }
        let resp = req.send().await.unwrap();
        assert_eq!(resp.status(), 401);
        assert_eq!(resp.headers()["www-authenticate"], "Bearer");
    }
    // The public host is accepted; an unknown host is refused before the session starts.
    McpSession::open(&app.http, &url, TOKEN, Some("hello.example.com")).await;
    let resp = app
        .http
        .post(&url)
        .header("authorization", format!("Bearer {TOKEN}"))
        .header("host", "evil.example")
        .header("accept", "application/json, text/event-stream")
        .json(&json!({ "jsonrpc": "2.0", "id": 0, "method": "initialize", "params": {
            "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "x", "version": "1" } } }))
        .send()
        .await
        .unwrap();
    assert_ne!(resp.status(), 200);
    app.cleanup().await;
}

#[tokio::test]
async fn schema_setup_is_repeatable_and_enforced() {
    let app = TestApp::start(AppEnv::Staging).await;
    // A second run updates the validator instead of creating the collection.
    audit::ensure_schema(&app.db).await.unwrap();
    let bad = app
        .db
        .collection::<Document>(audit::COLLECTION)
        .insert_one(doc! { "tool": "greet", "outcome": "ok", "at": 1, "name": "Asha" })
        .await;
    assert!(
        bad.is_err(),
        "the validator must refuse unknown fields and wrong types"
    );
    app.cleanup().await;
}
