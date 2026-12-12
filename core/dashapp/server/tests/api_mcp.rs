//! Integration tests: MCP tools over Streamable HTTP against a real MongoDB.
mod common;

use common::{TOKEN, TestApp, valid_input};
use dashapp_server::config::AppEnv;
use mongodb::bson::{Document, doc};
use serde_json::json;

async fn seed(app: &TestApp, n: usize) -> Vec<String> {
    let mut ids = Vec::new();
    for i in 0..n {
        let r = app
            .submit(
                valid_input(&format!("lead{i}@example.com")),
                &format!("203.0.113.{i}"),
            )
            .await;
        ids.push(r["id"].as_str().unwrap().to_owned());
    }
    ids
}

#[tokio::test]
async fn requests_without_the_right_bearer_token_are_refused() {
    let app = TestApp::start(AppEnv::Staging).await;
    let url = format!("{}/mcp", app.base);
    let body = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" });
    for auth in [None, Some("Bearer wrong"), Some(TOKEN)] {
        let mut req = app.http.post(&url).json(&body);
        if let Some(a) = auth {
            req = req.header("authorization", a);
        }
        let resp = req.send().await.unwrap();
        assert_eq!(resp.status(), 401, "auth {auth:?}");
        assert_eq!(resp.headers()["www-authenticate"], "Bearer");
    }
    app.cleanup().await;
}

#[tokio::test]
async fn lists_exactly_the_documented_tools() {
    let app = TestApp::start(AppEnv::Staging).await;
    let mut mcp = app.mcp().await;
    let v = mcp.request("tools/list", json!({})).await;
    let mut names: Vec<&str> = v["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["name"].as_str().unwrap())
        .collect();
    names.sort_unstable();
    assert_eq!(
        names,
        [
            "get_health",
            "get_lead",
            "lead_stats",
            "list_leads",
            "update_lead_status"
        ]
    );
    let init = mcp.request("tools/list", json!({})).await;
    assert!(init["result"]["tools"][0]["inputSchema"].is_object());
    app.cleanup().await;
}

#[tokio::test]
async fn health_and_stats() {
    let app = TestApp::start(AppEnv::Staging).await;
    seed(&app, 3).await;
    let mut mcp = app.mcp().await;
    assert_eq!(
        mcp.call("get_health", json!({})).await.unwrap(),
        json!({ "status": "ok", "database": true })
    );
    let stats = mcp.call("lead_stats", json!({})).await.unwrap();
    assert_eq!(stats["total"], 3);
    assert_eq!(stats["last_7_days"], 3);
    assert_eq!(stats["by_status"][0], json!(["new", 3]));
    app.cleanup().await;
}

#[tokio::test]
async fn list_pages_and_filters() {
    let app = TestApp::start(AppEnv::Staging).await;
    let ids = seed(&app, 5).await;
    let mut mcp = app.mcp().await;
    let p1 = mcp.call("list_leads", json!({ "limit": 2 })).await.unwrap();
    let got: Vec<&str> = p1["leads"]
        .as_array()
        .unwrap()
        .iter()
        .map(|l| l["id"].as_str().unwrap())
        .collect();
    assert_eq!(got, [ids[4].as_str(), ids[3].as_str()], "newest first");
    let after = p1["next_after"].as_str().unwrap();
    let p2 = mcp
        .call("list_leads", json!({ "limit": 2, "after": after }))
        .await
        .unwrap();
    assert_eq!(p2["leads"][0]["id"], ids[2]);
    let p3 = mcp
        .call("list_leads", json!({ "limit": 10, "after": ids[1] }))
        .await
        .unwrap();
    assert_eq!(p3["leads"].as_array().unwrap().len(), 1);
    assert!(p3["next_after"].is_null(), "last page has no cursor");
    let none = mcp
        .call("list_leads", json!({ "status": "closed" }))
        .await
        .unwrap();
    assert_eq!(none["leads"], json!([]));
    let new = mcp
        .call("list_leads", json!({ "status": "new" }))
        .await
        .unwrap();
    assert_eq!(new["leads"].as_array().unwrap().len(), 5);
    app.cleanup().await;
}

#[tokio::test]
async fn invalid_arguments_are_refused_before_the_database() {
    let app = TestApp::start(AppEnv::Staging).await;
    let mut mcp = app.mcp().await;
    assert!(
        mcp.call("list_leads", json!({ "status": "$where" }))
            .await
            .unwrap_err()
            .contains("status must be one of")
    );
    assert!(
        mcp.call("list_leads", json!({ "after": "zzz" }))
            .await
            .unwrap_err()
            .contains("24 hex")
    );
    assert!(
        mcp.call("get_lead", json!({ "id": { "$ne": null } }))
            .await
            .is_err()
    );
    assert!(
        mcp.call("get_lead", json!({ "id": "x", "extra": 1 }))
            .await
            .is_err(),
        "unknown fields refused"
    );
    let id = "0123456789abcdef01234567";
    assert!(
        mcp.call(
            "update_lead_status",
            json!({ "id": id, "status": "won", "expected_version": 1, "reason": "test" })
        )
        .await
        .unwrap_err()
        .contains("status must be one of")
    );
    assert!(
        mcp.call(
            "update_lead_status",
            json!({ "id": id, "status": "closed", "expected_version": 1, "reason": " a " })
        )
        .await
        .unwrap_err()
        .contains("reason")
    );
    let long = "r".repeat(501);
    assert!(
        mcp.call(
            "update_lead_status",
            json!({ "id": id, "status": "closed", "expected_version": 1, "reason": long })
        )
        .await
        .unwrap_err()
        .contains("reason")
    );
    app.cleanup().await;
}

#[tokio::test]
async fn get_and_update_with_optimistic_concurrency() {
    let app = TestApp::start(AppEnv::Staging).await;
    let ids = seed(&app, 1).await;
    let id = ids[0].as_str();
    let mut mcp = app.mcp().await;
    let lead = mcp.call("get_lead", json!({ "id": id })).await.unwrap();
    assert_eq!(
        (lead["status"].as_str(), lead["version"].as_i64()),
        (Some("new"), Some(1))
    );
    assert!(lead["created_at"].as_str().unwrap().ends_with('Z'));

    let updated = mcp.call("update_lead_status", json!({ "id": id, "status": "contacted", "expected_version": 1, "reason": "Replied by email" })).await.unwrap();
    assert_eq!(
        (updated["status"].as_str(), updated["version"].as_i64()),
        (Some("contacted"), Some(2))
    );

    let stale = mcp
        .call(
            "update_lead_status",
            json!({ "id": id, "status": "closed", "expected_version": 1, "reason": "Stale write" }),
        )
        .await
        .unwrap_err();
    assert!(stale.contains("current version 2"), "{stale}");

    let missing = "0123456789abcdef01234567";
    assert!(
        mcp.call("get_lead", json!({ "id": missing }))
            .await
            .unwrap_err()
            .contains("No lead")
    );
    assert!(
        mcp.call(
            "update_lead_status",
            json!({ "id": missing, "status": "closed", "expected_version": 1, "reason": "Missing" })
        )
        .await
        .unwrap_err()
        .contains("No lead")
    );

    // Every call is audited with its outcome.
    let audit: Vec<Document> = {
        use futures::TryStreamExt;
        app.db
            .collection::<Document>("mcp_audit")
            .find(doc! { "tool": "update_lead_status" })
            .await
            .unwrap()
            .try_collect()
            .await
            .unwrap()
    };
    let outcomes: Vec<&str> = audit
        .iter()
        .map(|d| d.get_str("outcome").unwrap())
        .collect();
    assert_eq!(outcomes, ["updated", "conflict", "not_found"]);
    assert_eq!(
        audit[0]
            .get_document("args")
            .unwrap()
            .get_str("reason")
            .unwrap(),
        "Replied by email"
    );
    app.cleanup().await;
}

#[tokio::test]
async fn database_failures_return_a_generic_error() {
    let app = TestApp::start_broken(AppEnv::Staging).await;
    let mut mcp = app.mcp().await;
    assert_eq!(
        mcp.call("get_health", json!({})).await.unwrap(),
        json!({ "status": "degraded", "database": false })
    );
    let id = "0123456789abcdef01234567";
    for (tool, args) in [
        ("list_leads", json!({})),
        ("get_lead", json!({ "id": id })),
        (
            "update_lead_status",
            json!({ "id": id, "status": "closed", "expected_version": 1, "reason": "Down" }),
        ),
        ("lead_stats", json!({})),
    ] {
        assert_eq!(
            mcp.call(tool, args).await.unwrap_err(),
            "Database error. Try again.",
            "{tool}"
        );
    }
}
