//! The rate limiter end to end: a server asks with its key, the rule stops a caller, the platform team sees it and
//! lets the caller in again.

use crate::Tech;
use crate::clock::now_ms;
use crate::limits;
use crate::tests::{ORG, World, world_of};
use axum::http::{Method, StatusCode};
use futures::TryStreamExt;
use mongodb::bson::{Document, doc};
use portal_engine::events::{Envelope, OUTBOX};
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

/// An event of a portal's own limiter.
async fn portal_says(w: &World, what: &str, data: Value) {
    let ev = Envelope::new(
        &format!("crm.{what}"),
        "crm",
        ORG,
        "limits@platform",
        0,
        data,
    );
    w.h.send(ev).await;
}

async fn rules_told(w: &World) -> Vec<Value> {
    let outbox = w.h.records.db.collection::<Document>(OUTBOX);
    let found = outbox.find(doc! { "routingKey": portal_engine::limits::RULES });
    let rows: Vec<Document> = found
        .sort(doc! { "createdAt": 1 })
        .await
        .unwrap()
        .try_collect()
        .await
        .unwrap();
    let body = |d: &Document| serde_json::from_str::<Value>(d.get_str("body").unwrap()).unwrap();
    rows.iter()
        .map(|d| body(d)["data"]["book"].clone())
        .collect()
}

#[tokio::test]
async fn dashapps_own_portals_go_by_the_rules_too() {
    let tech = Tech::default();
    let live = tech.limits.clone();
    let w = crate::tests::world_with(tech, true).await;
    let rule = made(&w, json!({})).await;
    assert!(
        rules_told(&w).await.is_empty(),
        "not until somebody says so"
    );
    // What a portal says counts only then.
    let blocked = |rule: &str| {
        json!({ "id": "b", "values": { "ruleId": rule, "rule": "Login", "mode": "enforce", "keyBy": "ip", "client": "1.1.1.1",
        "surface": "api", "app": "crm", "path": "/api/o/acme/summary", "hits": 3, "at": now_ms(), "until": now_ms() + 600_000 } })
    };
    portal_says(&w, "blocked-requests.created", blocked(&rule)).await;
    let set = |portals: bool| {
        let settings = json!({ "enabled": true, "defaultMessage": "Slow down", "headers": true, "logBlocks": true, "logDays": 1, "alertAfter": 5, "portals": portals });
        w.call(
            &w.root,
            Method::PUT,
            "/settings/rate-limits",
            Some(settings),
        )
    };
    assert_eq!(set(true).await.0, StatusCode::OK);
    let told = rules_told(&w).await;
    assert_eq!(told.len(), 1);
    assert_eq!(
        (&told[0]["rules"][0]["id"], &told[0]["blocks"]),
        (&json!(rule), &json!([]))
    );

    portal_says(&w, "blocked-requests.created", blocked(&rule)).await;
    let watched = json!({ "values": { "mode": "monitor", "client": "2.2.2.2" } });
    portal_says(&w, "blocked-requests.created", watched).await;
    let mut only = Map::new();
    only.insert("status".into(), json!("blocked"));
    let blocks = w.h.records.all(ORG, limits::BLOCKED, &only).await.unwrap();
    assert_eq!(blocks.len(), 1);
    assert_eq!(
        blocks[0].values["reason"],
        "Went over the limit at /api/o/acme/summary"
    );

    // The other portals hear of the block within a minute, and at once when it is lifted.
    limits::sweep(&w.h.records, &live).await.unwrap();
    limits::sweep(&w.h.records, &live).await.unwrap();
    let path = format!("/blocked/{}/lift", blocks[0].id);
    let (s, _) = w.call(&w.root, Method::POST, &path, None).await;
    assert_eq!(s, StatusCode::OK);
    let told = rules_told(&w).await;
    assert_eq!(told.len(), 3);
    assert_eq!(told[1]["blocks"][0]["client"], "1.1.1.1");
    assert_eq!(
        (&told[2]["blocks"], &told[2]["lifted"][0]["client"]),
        (&json!([]), &json!("1.1.1.1"))
    );

    // Counts add up, and the team hears once when a rule refused many.
    let hour = now_ms().div_euclid(3_600_000) * 3_600_000;
    let count = |refused: i64| {
        json!({ "counts": [
        { "hour": hour, "kind": "rule", "name": rule, "requests": 10, "refused": refused, "watched": 0 },
        { "hour": hour, "kind": "system", "name": "portal/crm", "requests": 10, "refused": refused, "watched": 0 } ] })
    };
    for refused in [3, 3, 3] {
        portal_says(&w, "traffic.snapshot", count(refused)).await;
    }
    assert_eq!(w.told("tech.rate-limit-alerts.created").await, 1);
    let (_, st) = w
        .call(&w.root, Method::GET, "/rate-limits/stats", None)
        .await;
    assert_eq!(
        (&st["total"]["requests"], &st["total"]["refused"]),
        (&json!(30), &json!(9))
    );

    // A portal that starts asks for them; switched off, every portal hears that they are gone, once.
    let asks = || {
        Envelope::new(
            portal_engine::setup::SNAPSHOT_REQUEST,
            "crm",
            "",
            "",
            0,
            json!({}),
        )
    };
    w.h.send(asks()).await;
    assert_eq!(rules_told(&w).await.len(), 4);
    set(false).await;
    set(false).await;
    let told = rules_told(&w).await;
    assert_eq!((told.len(), &told[4]), (5, &Value::Null));
    w.h.drop().await;
}
