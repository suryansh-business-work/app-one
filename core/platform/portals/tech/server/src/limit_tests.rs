//! The rate limiter end to end: a server asks with its key, the rule stops a caller, the platform team sees it and
//! lets the caller in again.

use crate::Tech;
use crate::limits;
use crate::tests::{ORG, World, world_of};
use axum::http::{Method, StatusCode};
use serde_json::{Map, Value, json};

const CHECK: &str = "/api/tech/v1/limits/check";

async fn made(w: &World, values: Value) -> String {
    let mut rule = json!({ "name": "Login", "enabled": true, "mode": "enforce", "priority": 10, "surface": "all", "app": "*",
        "channel": "all", "audience": "all", "operations": "", "operationType": "all", "paths": "/login", "methods": [],
        "keyBy": "ip", "algorithm": "fixed-window", "limit": 2, "windowSeconds": 3600, "burst": 0, "blockSeconds": 0,
        "exemptRoles": [], "exemptIps": "", "message": "Try later", "notifyTeam": true });
    for (k, v) in values.as_object().unwrap() {
        rule[k] = v.clone();
    }
    let (s, r) = w
        .call(&w.root, Method::POST, "/rate-limits/rules", Some(rule))
        .await;
    assert_eq!(s, StatusCode::CREATED, "{r}");
    r["rule"]["id"].as_str().unwrap().to_owned()
}

fn from(ip: &str) -> Value {
    json!({ "channel": "rest", "surface": "website", "app": "shop", "path": "/login", "method": "POST", "ip": ip })
}

#[tokio::test]
async fn a_server_asks_and_a_caller_waits() {
    let tech = Tech::default();
    let live = tech.limits.clone();
    let w = world_of(tech).await;
    // Only the platform team makes keys that open the limiter.
    let new = || Some(json!({ "name": "Gateway", "use": "limits" }));
    let (s, _) = w.call(&w.owner, Method::POST, "/keys", new()).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, k) = w.call(&w.root, Method::POST, "/keys", new()).await;
    assert_eq!(s, StatusCode::CREATED, "{k}");
    let key = k["key"].as_str().unwrap().to_owned();
    let (_, flags) = w.key("flags").await;
    assert_eq!(
        w.with_key(CHECK, &flags, from("1.1.1.1")).await.0,
        StatusCode::UNAUTHORIZED
    );

    let settings = json!({ "enabled": true, "defaultMessage": "Slow down", "headers": true, "logBlocks": true, "logDays": 1, "alertAfter": 2 });
    let (s, r) = w
        .call(
            &w.root,
            Method::PUT,
            "/settings/rate-limits",
            Some(settings),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    let rule = made(&w, json!({})).await;
    let ask = |ip: &'static str| w.with_key(CHECK, &key, from(ip));
    let (s, v) = ask("1.1.1.1").await;
    assert_eq!((s, &v["allowed"]), (StatusCode::OK, &json!(true)), "{v}");
    assert_eq!(v["headers"]["RateLimit-Remaining"], "1");
    ask("1.1.1.1").await;
    let (_, v) = ask("1.1.1.1").await;
    assert_eq!(
        (&v["outcome"], &v["message"]),
        (&json!("limited"), &json!("Try later"))
    );
    for _ in 0..2 {
        assert_eq!(ask("1.1.1.1").await.1["outcome"], "blocked");
    }
    assert_eq!(ask("2.2.2.2").await.1["allowed"], true);

    let told = w.told("tech.rate-limit-alerts.created").await;
    assert_eq!(told, 1, "once an hour");

    // What the pages show.
    let (_, st) = w
        .call(&w.root, Method::GET, "/rate-limits/stats", None)
        .await;
    assert_eq!(
        (&st["total"]["requests"], &st["total"]["refused"]),
        (&json!(6), &json!(3)),
        "{st}"
    );
    assert_eq!(st["callers"][0]["name"], "1.1.1.1");
    assert_eq!(st["rules"][0]["name"], json!(rule));
    assert_eq!(st["hours"].as_array().unwrap().len(), 24);
    let (_, sys) = w
        .call(&w.root, Method::GET, "/rate-limits/systems", None)
        .await;
    let shop = sys["systems"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["app"] == "shop");
    assert_eq!(shop.unwrap()["refused"], 3, "{sys}");

    // One block is written down; lifting it lets the caller in at once.
    let mut blocked = Map::new();
    blocked.insert("status".into(), json!("blocked"));
    let blocks =
        w.h.records
            .all(ORG, limits::BLOCKED, &blocked)
            .await
            .unwrap();
    assert_eq!(blocks.len(), 1);
    assert_eq!(blocks[0].values["client"], "1.1.1.1");
    w.seed(limits::BLOCKED, json!({ "client": "3.3.3.3", "keyBy": "ip", "surface": "website", "status": "blocked", "blockedAt": "2026-12-01T10:00:00Z" })).await;
    let (_, l) = w
        .call(&w.root, Method::POST, "/blocked/lift-all", None)
        .await;
    assert_eq!(l, json!({ "lifted": 2, "left": 0 }));
    assert_eq!(ask("3.3.3.3").await.1["allowed"], true);

    // Off and on again, then gone.
    let switch = |enabled: bool, version: i64| {
        let body = Some(json!({ "enabled": enabled, "version": version }));
        w.call(
            &w.root,
            Method::POST,
            format!("/rate-limits/rules/{rule}/switch").leak(),
            body,
        )
    };
    let (s, r) = switch(false, 1).await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(ask("1.1.1.1").await.1["outcome"], "passed");
    assert_eq!(switch(true, 1).await.0, StatusCode::CONFLICT);
    let gone = format!("/rate-limits/rules/{rule}");
    let (s, _) = w.call(&w.root, Method::DELETE, &gone, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (s, _) = w.call(&w.root, Method::DELETE, &gone, None).await;
    assert_eq!(s, StatusCode::NOT_FOUND);

    // A block whose time is up is closed by the sweep.
    w.seed(limits::BLOCKED, json!({ "client": "4.4.4.4", "keyBy": "ip", "surface": "website", "status": "blocked", "blockedAt": "2026-12-01T10:00:00Z", "expiresAt": "2026-12-01T11:00:00Z" })).await;
    limits::sweep(&w.h.records, &live).await.unwrap();
    let left =
        w.h.records
            .all(ORG, limits::BLOCKED, &blocked)
            .await
            .unwrap();
    assert!(left.is_empty());
    w.h.drop().await;
}
