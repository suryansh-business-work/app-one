//! What happens to logs, end to end against MongoDB: sending and reading with a key, searching and deleting, what is
//! kept and cleaned up, alert rules that tell somebody, figures of any period, and the MCP tools. Who may do what and
//! that another organization sees nothing is checked for each.

use crate::find::now_ms;
use crate::tests::{ORG, World, world};
use crate::{alerts, settings};
use axum::http::{Method, StatusCode};
use futures::TryStreamExt;
use mongodb::bson::{DateTime, Document, doc};
use portal_engine::events::{Envelope, OUTBOX};
use portal_engine::testing::{member_event, org_event, sso};
use serde_json::{Value, json};

const MINUTE: i64 = 60_000;
const DAY: i64 = 86_400_000;
const FIND: &str = "/logs/telemetry/search";
const DELETE: &str = "/logs/telemetry/delete";

impl World {
    pub async fn ok(&self, method: Method, path: &str, body: Option<Value>) -> Value {
        let (s, v) = self.call(&self.owner, method, path, body).await;
        assert!(s.is_success(), "{path}: {s} {v}");
        v
    }

    /// The organization lets its members use AI apps too.
    pub async fn ai_for_everyone(&self) {
        let who = json!({ "keys": [], "connections": [], "settings": [{ "org": ORG, "who": "everyone", "version": 1 }] });
        let ev = Envelope::new("mcp.access.snapshot", "mcp", "platform", "", 0, who);
        self.h.send(ev).await;
    }

    /// The status a call is answered with.
    pub async fn code(&self, who: &str, method: Method, path: &str, body: Value) -> StatusCode {
        let body = (method != Method::GET).then_some(body);
        self.call(who, method, path, body).await.0
    }

    pub async fn find(&self, module: &str, body: Value) -> Value {
        let path = format!("/logs/{module}/search");
        self.ok(Method::POST, &path, Some(body)).await
    }

    /// A new key's text.
    pub async fn key(&self, may: &str) -> String {
        let body = json!({ "name": "Web shop", "may": may });
        let made = self.ok(Method::POST, "/log-keys", Some(body)).await;
        made["key"].as_str().unwrap().to_owned()
    }

    pub async fn ingest(&self, key: &str, body: Value) -> (StatusCode, Value) {
        let headers = [("x-api-key", key), ("x-real-ip", "203.0.113.9")];
        let path = "/api/logs/v1/ingest";
        self.h
            .call_with(Method::POST, path, Some(body), None, &headers)
            .await
    }

    pub async fn feed(&self, key: &str, query: &str) -> (StatusCode, Value) {
        let bearer = format!("Bearer {key}");
        let path = format!("/api/logs/v1/logs?{query}");
        let headers = [("authorization", bearer.as_str())];
        self.h
            .call_with(Method::GET, &path, None, None, &headers)
            .await
    }

    /// The values of the events this portal published of one kind.
    pub async fn told(&self, kind: &str) -> Vec<Value> {
        let outbox = self.h.records.db.collection::<Document>(OUTBOX);
        let rows: Vec<Document> = outbox
            .find(doc! {})
            .await
            .unwrap()
            .try_collect()
            .await
            .unwrap();
        rows.iter()
            .map(|d| {
                let body = d.get_str("body").unwrap();
                serde_json::from_str::<Value>(body).unwrap()
            })
            .filter(|e| e["type"] == kind)
            .map(|e| e["data"]["values"].clone())
            .collect()
    }

    /// Makes rows of a module as old as `ms`.
    async fn age(&self, module: &str, rows: Document, ms: i64) {
        let at = DateTime::from_millis(now_ms() - ms);
        let set = doc! { "$set": { "createdAt": at, "updatedAt": at } };
        let coll = self.h.records.coll(module);
        coll.update_many(rows, set).await.unwrap();
    }

    pub async fn alerts(&self) -> Vec<Value> {
        let page = self.ok(Method::GET, "/m/alert-messages", None).await;
        let items = page["items"].as_array().unwrap();
        items.iter().map(|i| i["values"].clone()).collect()
    }

    async fn log(&self, level: &str, app: &str) {
        let values =
            json!({ "summary": "x", "level": level, "environment": "production", "app": app });
        self.seed("telemetry", values).await;
    }

    pub async fn rule(&self, more: Value) {
        let mut v =
            json!({ "name": "Errors", "severity": "info", "channel": "email", "enabled": true });
        for (k, x) in more.as_object().unwrap() {
            v[k] = x.clone();
        }
        self.seed("alert-rules", v).await;
    }

    pub async fn check(&self, at: i64) -> usize {
        alerts::check(&self.h.records, ORG, at).await.unwrap()
    }
}

fn filter(field: &str, op: &str, value: &str) -> Value {
    json!({ "filters": [{ "field": field, "op": op, "value": value }] })
}

fn named<'a>(list: &'a Value, name: &str) -> &'a Value {
    let mut items = list["items"].as_array().unwrap().iter();
    items.find(|i| i["name"] == name).unwrap()
}

/// An owner of another organization, who may open this portal there.
pub async fn stranger(w: &World) -> String {
    w.h.send(org_event("beta", 1, "Beta")).await;
    w.h.send(member_event("beta", "bea@beta.com", "owner", &["logs"], 1))
        .await;
    sso("bea@beta.com", false)
}

#[tokio::test]
async fn apps_send_logs_with_a_key() {
    let w = world().await;
    let key = w.key("write").await;
    let logs = json!({ "logs": [
        { "errorName": "TypeError", "message": "Order 17 failed", "stack": "at pay", "logId": "a", "data": { "password": "x", "cart": 2 } },
        { "errorName": "TypeError", "message": "Order 18 failed", "logId": "b" },
        { "level": "info", "page": "/home", "message": "Opened", "logId": "b" },
        { "level": "shout", "message": "?" },
    ] });
    let (s, v) = w.ingest(&key, logs).await;
    assert_eq!(s, StatusCode::ACCEPTED, "{v}");
    assert_eq!(v, json!({ "saved": 2, "skipped": 1, "refused": 1 }));
    let again = json!({ "message": "Order 17 failed", "logId": "a" });
    let (_, again) = w.ingest(&key, again).await;
    assert_eq!(again["skipped"], 1, "the same log id is one log");

    let found = w
        .find("telemetry", filter("errorName", "eq", "TypeError"))
        .await;
    assert_eq!(found["total"], 2);
    let first = w.find("telemetry", filter("logId", "eq", "a")).await;
    let first = &first["items"][0]["values"];
    assert_eq!(first["app"], "Web shop");
    assert_eq!(first["ip"], "203.0.113.9");
    let data: Value = serde_json::from_str(first["data"].as_str().unwrap()).unwrap();
    assert_eq!(data, json!({ "cart": 2, "password": "[hidden]" }));

    // One report of the two equal errors, for the Tech portal.
    let reports = w.told("logs.error-reports.created").await;
    assert_eq!(reports.len(), 1, "{reports:?}");
    assert_eq!(reports[0]["count"], 2);
    assert_eq!(reports[0]["errorName"], "TypeError");
    assert_eq!(reports[0]["fingerprint"].as_str().unwrap().len(), 32);

    for body in [json!({ "logs": "no" }), json!([1])] {
        assert_eq!(w.ingest(&key, body).await.0, StatusCode::BAD_REQUEST);
    }
    w.h.drop().await;
}

#[tokio::test]
async fn a_key_opens_one_thing_until_it_is_revoked() {
    let w = world().await;
    let (write, read) = (w.key("write").await, w.key("read").await);
    let log = json!({ "message": "Hello" });
    let closed = StatusCode::UNAUTHORIZED;
    assert_eq!(w.ingest(&read, log.clone()).await.0, closed);
    assert_eq!(w.feed(&write, "").await.0, closed);
    assert_eq!(w.ingest("dlk_wrong", log.clone()).await.0, closed);
    assert_eq!(w.h.get("/api/logs/v1/logs").await.0, closed);

    let list = w.ok(Method::GET, "/log-keys", None).await;
    assert_eq!(list["items"].as_array().unwrap().len(), 2);
    assert!(!list.to_string().contains(&write), "the key is shown once");
    let mut items = list["items"].as_array().unwrap().iter();
    let id = items.find(|k| k["may"] == "write").unwrap()["id"].clone();
    let one = format!("/log-keys/{}", id.as_str().unwrap());

    // Another organization cannot see or stop it, and this one's members neither.
    let bea = stranger(&w).await;
    let new = json!({ "name": "x", "may": "read" });
    for who in [&w.member, &bea] {
        for (method, path) in [
            (Method::GET, "/log-keys"),
            (Method::POST, "/log-keys"),
            (Method::DELETE, &one),
        ] {
            let code = w.code(who, method, path, new.clone()).await;
            assert_eq!(code, StatusCode::FORBIDDEN);
        }
    }
    let theirs = format!("/api/o/beta{one}");
    let (s, _) = w.h.call(Method::DELETE, &theirs, None, Some(&bea)).await;
    assert_eq!(s, StatusCode::NOT_FOUND);

    for bad in [
        json!({ "name": " ", "may": "read" }),
        json!({ "name": "x", "may": "all" }),
    ] {
        let code = w.code(&w.owner, Method::POST, "/log-keys", bad).await;
        assert_eq!(code, StatusCode::UNPROCESSABLE_ENTITY);
    }
    w.ok(Method::DELETE, &one, None).await;
    assert_eq!(w.ingest(&write, log.clone()).await.0, closed);
    let code = w.code(&w.owner, Method::DELETE, &one, json!({})).await;
    assert_eq!(code, StatusCode::NOT_FOUND);

    // A paused organization's keys stop too.
    let key = w.key("write").await;
    let orgs = portal_engine::tenancy::ORGS;
    let orgs = w.h.records.db.collection::<Document>(orgs);
    let pause = doc! { "$set": { "status": "suspended" } };
    orgs.update_one(doc! { "_id": ORG }, pause).await.unwrap();
    assert_eq!(w.ingest(&key, log).await.0, closed);
    w.h.drop().await;
}

#[tokio::test]
async fn a_tool_reads_on_from_where_it_stopped() {
    let w = world().await;
    let (write, read) = (w.key("write").await, w.key("read").await);
    let level = |i| if i == 4 { "warn" } else { "info" };
    let logs: Vec<Value> = (0..5)
        .map(|i| json!({ "message": format!("Log {i}"), "level": level(i) }))
        .collect();
    w.ingest(&write, json!({ "logs": logs })).await;
    let many = |v: &Value| v["logs"].as_array().unwrap().len();
    let (s, first) = w.feed(&read, "limit=3").await;
    assert_eq!(s, StatusCode::OK, "{first}");
    assert_eq!(many(&first), 3);
    let after = |v: &Value| format!("after={}", v["next"].as_str().unwrap());
    let (_, rest) = w.feed(&read, &after(&first)).await;
    assert_eq!(many(&rest), 2);
    let (_, none) = w.feed(&read, &after(&rest)).await;
    assert_eq!((many(&none), &none["next"]), (0, &rest["next"]));
    w.ingest(&write, json!({ "message": "Later" })).await;
    let (_, later) = w.feed(&read, &after(&none)).await;
    assert_eq!(later["logs"][0]["message"], "Later");
    let (_, warned) = w.feed(&read, "level=warn&since=2020-01-01").await;
    assert_eq!(many(&warned), 1);
    for bad in ["after=nonsense", "level=loud"] {
        assert_eq!(w.feed(&read, bad).await.0, StatusCode::BAD_REQUEST);
    }
    w.h.drop().await;
}

#[tokio::test]
async fn logs_are_found_by_any_field() {
    let w = world().await;
    w.seed("telemetry", json!({ "summary": "Pay (failed)", "level": "error", "environment": "production", "app": "shop", "occurredAt": "2026-03-10T10:00:00Z" })).await;
    w.seed("telemetry", json!({ "summary": "Slow", "level": "warn", "environment": "staging", "app": "admin", "occurredAt": "2026-03-11T23:59:59.5Z" })).await;
    w.seed(
        "telemetry",
        json!({ "summary": "No time", "level": "info", "environment": "staging" }),
    )
    .await;
    let all = w.find("telemetry", json!({})).await;
    assert_eq!(all["total"], 3);
    let words = w.find("telemetry", json!({ "q": "(failed" })).await;
    assert_eq!(words["total"], 1);
    for (field, op, value, n) in [
        ("app", "contains", "SHO", 1),
        ("app", "ne", "shop", 2),
        ("level", "eq", "warn", 1),
        ("level", "ne", "warn", 2),
        ("occurredAt", "eq", "2026-03-11", 1),
        ("occurredAt", "lte", "2026-03-10", 1),
        ("occurredAt", "gte", "2026-03-11T12:00:00Z", 2),
    ] {
        let found = w.find("telemetry", filter(field, op, value)).await;
        assert_eq!(found["total"], n, "{field} {op} {value}");
    }
    let many = json!({
        "filters": [
            { "field": "level", "op": "in", "values": ["warn", "info"] },
            { "field": "occurredAt", "op": "between", "values": ["2026-03-01", "2026-03-31"] },
        ],
        "sort": { "field": "occurredAt", "dir": "asc" }, "pageSize": 10,
    });
    let found = w.find("telemetry", many).await;
    assert_eq!(found["items"][0]["values"]["summary"], "Slow");

    // Everyone of the portal may look; what cannot be asked is refused.
    let post = Method::POST;
    let code = w.code(&w.member, post.clone(), FIND, json!({})).await;
    assert_eq!(code, StatusCode::OK);
    let bea = stranger(&w).await;
    let code = w.code(&bea, post.clone(), FIND, json!({})).await;
    assert_eq!(code, StatusCode::FORBIDDEN);
    let rules = "/logs/alert-rules/search";
    let code = w.code(&w.owner, post.clone(), rules, json!({})).await;
    assert_eq!(code, StatusCode::NOT_FOUND);
    for bad in [
        filter("nope", "eq", "x"),
        filter("level", "eq", "loud"),
        filter("level", "contains", "error"),
        filter("app", "gte", "a"),
        filter("occurredAt", "eq", "soon"),
        filter("occurredAt", "between", "2026-03-01"),
        filter("occurredAt", "contains", "2026"),
        json!({ "pageSize": 500 }),
        json!({ "sort": { "field": "nope" } }),
        json!({ "filters": vec![json!({ "field": "app", "op": "eq", "value": "a" }); 21] }),
    ] {
        let code = w.code(&w.owner, post.clone(), FIND, bad.clone()).await;
        assert_eq!(code, StatusCode::BAD_REQUEST, "{bad}");
    }
    w.h.drop().await;
}

#[tokio::test]
async fn payments_are_added_up() {
    let w = world().await;
    for (status, amount) in [("captured", 100.1), ("captured", 50.2), ("failed", 20.0)] {
        let paid = json!({ "summary": "Order", "status": status, "amount": amount, "fee": 1 });
        w.seed("payment-logs", paid).await;
    }
    let all = w.find("payment-logs", json!({})).await;
    let captured =
        json!({ "status": "captured", "count": 2.0, "amount": 150.3, "fee": 2.0, "refunded": 0.0 });
    assert_eq!(all["totals"][0], captured);
    let big = w.find("payment-logs", filter("amount", "gte", "50")).await;
    assert_eq!(big["total"], 2);
    assert_eq!(big["totals"].as_array().unwrap().len(), 1);
    let some =
        json!({ "filters": [{ "field": "amount", "op": "between", "values": ["10", "60"] }] });
    assert_eq!(w.find("payment-logs", some).await["total"], 2);
    let path = "/logs/payment-logs/search";
    for bad in [
        filter("amount", "gte", "lots"),
        filter("amount", "contains", "5"),
    ] {
        let code = w.code(&w.owner, Method::POST, path, bad).await;
        assert_eq!(code, StatusCode::BAD_REQUEST);
    }
    let path = "/logs/payment-logs/delete";
    let gone = json!({ "ids": ["x"] });
    let code = w.code(&w.owner, Method::POST, path, gone).await;
    assert_eq!(code, StatusCode::FORBIDDEN);
    w.h.drop().await;
}

#[tokio::test]
async fn a_delete_removes_what_was_counted_and_nothing_later() {
    let w = world().await;
    for level in ["error", "warn", "warn"] {
        w.log(level, "shop").await;
    }
    w.age("telemetry", doc! {}, MINUTE).await;
    let mut body = filter("level", "eq", "warn");
    let counted = w.find("telemetry", body.clone()).await;
    assert_eq!(counted["total"], 2);
    tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    w.log("warn", "shop").await;

    let post = Method::POST;
    let code = w.code(&w.owner, post.clone(), DELETE, body.clone()).await;
    assert_eq!(code, StatusCode::BAD_REQUEST, "search first");
    body["before"] = counted["at"].clone();
    let code = w.code(&w.member, post.clone(), DELETE, body.clone()).await;
    assert_eq!(code, StatusCode::FORBIDDEN);
    let bea = stranger(&w).await;
    let theirs = format!("/api/o/beta{DELETE}");
    let call =
        w.h.call(post.clone(), &theirs, Some(body.clone()), Some(&bea));
    assert_eq!(call.await, (StatusCode::OK, json!({ "deleted": 0 })));
    let gone = w.ok(post.clone(), DELETE, Some(body)).await;
    assert_eq!(gone["deleted"], 2);
    let left = w.find("telemetry", json!({})).await;
    assert_eq!(left["total"], 2, "the error and the new warning stay");

    // Ticked rows, by id; another organization's ids do nothing.
    let ids = json!({ "ids": [left["items"][0]["id"]] });
    let call =
        w.h.call(post.clone(), &theirs, Some(ids.clone()), Some(&bea));
    assert_eq!(call.await.1["deleted"], 0);
    let one = w.ok(post.clone(), DELETE, Some(ids)).await;
    assert_eq!(one["deleted"], 1);
    let ids: Vec<String> = (0..1001).map(|i| i.to_string()).collect();
    let code = w.code(&w.owner, post, DELETE, json!({ "ids": ids })).await;
    assert_eq!(code, StatusCode::BAD_REQUEST);
    let told = w.told("logs.cleanups.created").await;
    assert_eq!(told.len(), 2, "nothing is said when nothing went");
    assert_eq!(told[0]["module"], "telemetry");
    assert_eq!(told[0]["count"], 2);
    w.h.drop().await;
}

#[tokio::test]
async fn what_is_kept_is_the_organizations_choice() {
    let w = world().await;
    let path = "/log-settings";
    let mut s = w.ok(Method::GET, path, None).await;
    assert_eq!(s["levels"]["error"], json!({ "on": true, "days": 365 }));
    assert_eq!(s["messageDays"], 0);
    s["levels"]["debug"] = json!({ "on": false, "days": 0 });
    s["levels"]["info"]["days"] = json!(30);
    s["messageDays"] = json!(10);
    s["targets"]["deliveryRate"] = json!(0.95);
    let code = w.code(&w.member, Method::PUT, path, s.clone()).await;
    assert_eq!(code, StatusCode::FORBIDDEN);
    w.ok(Method::PUT, path, Some(s.clone())).await;
    let (_, seen) = w.call(&w.member, Method::GET, path, None).await;
    assert_eq!(seen, s, "members see it");
    for (at, bad) in [
        ("/messageDays", json!(-1)),
        ("/levels/info/days", json!(4000)),
        ("/levels", json!({})),
        ("/targets/deliveryRate", json!(95)),
        ("/targets/errorsPerDay", json!(-3)),
    ] {
        let mut wrong = s.clone();
        *wrong.pointer_mut(at).unwrap() = bad;
        let code = w.code(&w.owner, Method::PUT, path, wrong).await;
        assert_eq!(code, StatusCode::UNPROCESSABLE_ENTITY, "{at}");
    }

    // A level that is off is dropped as it arrives.
    let key = w.key("write").await;
    let logs = json!({ "logs": [{ "level": "debug", "message": "x" }, { "level": "info", "message": "y" }] });
    let (_, answer) = w.ingest(&key, logs).await;
    assert_eq!(answer, json!({ "saved": 1, "skipped": 1, "refused": 0 }));

    // The clean-up takes what is too old for its level, and only that.
    w.log("info", "old").await;
    w.log("error", "old").await;
    let mail =
        json!({ "summary": "Old", "channel": "email", "status": "sent", "recipient": "a@b.co" });
    w.seed("message-logs", mail).await;
    w.age("telemetry", doc! { "values.app": "old" }, 40 * DAY)
        .await;
    w.age("message-logs", doc! {}, 40 * DAY).await;
    settings::clean_up(w.h.records.clone()).await.unwrap();
    let left = w.find("telemetry", filter("app", "eq", "old")).await;
    assert_eq!(left["total"], 1);
    assert_eq!(left["items"][0]["values"]["level"], "error");
    assert_eq!(w.find("telemetry", json!({})).await["total"], 2);
    assert_eq!(w.find("message-logs", json!({})).await["total"], 0);
    assert_eq!(w.told("logs.cleanups.created").await.len(), 2);
    w.h.drop().await;
}

#[tokio::test]
async fn an_alert_rule_is_saved_only_when_it_can_work() {
    let w = world().await;
    let with = |more: Value| {
        let mut v = json!({ "name": "Errors", "severity": "critical", "channel": "email", "when": "count", "threshold": 3,
            "minutes": "5", "quiet": "60", "enabled": true });
        for (k, x) in more.as_object().unwrap() {
            v[k] = x.clone();
        }
        json!({ "values": v })
    };
    let path = "/m/alert-rules";
    for bad in [
        json!({ "watch": "events" }),
        json!({ "watch": "logs", "threshold": 0 }),
        json!({ "watch": "logs", "recipient": "ops@acme.com, nobody" }),
    ] {
        let body = with(bad.clone());
        let code = w.code(&w.owner, Method::POST, path, body).await;
        assert_eq!(code, StatusCode::UNPROCESSABLE_ENTITY, "{bad}");
    }
    for good in [
        json!({ "name": "A", "watch": "logs", "recipient": "ops@acme.com, dev@acme.com" }),
        json!({ "name": "B", "watch": "events", "pattern": "finance.#" }),
        json!({ "name": "C", "watch": "messages", "channel": "slack", "recipient": "#ops" }),
    ] {
        w.ok(Method::POST, path, Some(with(good))).await;
    }
    w.h.drop().await;
}

#[tokio::test]
async fn too_many_errors_tell_somebody_once() {
    let w = world().await;
    w.rule(json!({ "name": "Shop errors", "watch": "logs", "app": "shop", "threshold": 3, "severity": "critical",
        "recipient": "ops@acme.com,dev@acme.com" }))
        .await;
    w.rule(json!({ "name": "Off", "watch": "logs", "enabled": false }))
        .await;
    w.rule(json!({ "name": "Mail", "watch": "messages", "severity": "warning" }))
        .await;
    for app in ["shop", "shop", "admin"] {
        w.log("error", app).await;
    }
    let now = now_ms() + 1000;
    assert_eq!(w.check(now).await, 0, "two are not three");
    w.log("error", "shop").await;
    assert_eq!(w.check(now + 1000).await, 1);
    assert_eq!(w.check(now + 2000).await, 0, "then it stays quiet");
    let raised = w.alerts().await;
    assert_eq!(raised[0]["subject"], "Shop errors: 3 errors of shop");
    assert_eq!(raised[0]["status"], "queued");
    let mut to: Vec<_> = raised
        .iter()
        .map(|a| (a["to"].as_str().unwrap(), a["copy"] == true))
        .collect();
    to.sort_unstable();
    assert_eq!(
        to,
        [("dev@acme.com", true), ("ops@acme.com", false)],
        "one message each"
    );
    let times = alerts::raised_since(&w.h.records, ORG, 0).await.unwrap();
    assert_eq!(
        times.into_values().collect::<Vec<_>>(),
        [1],
        "told twice, raised once"
    );
    assert_eq!(raised[0]["count"], 3);

    // A failed message counts for the rule about messages; with nobody to tell, the alert says so.
    let failed = json!({ "summary": "Code", "channel": "otp", "status": "failed", "recipient": "+91 98765 43210" });
    w.seed("message-logs", failed).await;
    assert_eq!(w.check(now_ms() + 1).await, 1);
    let all = w.alerts().await;
    let mail = all.iter().find(|a| a["severity"] == "warning").unwrap();
    assert_eq!(mail["status"], "failed");
    assert_eq!(mail["error"], "The rule does not say who to tell.");

    let (s, list) = w.call(&w.member, Method::GET, "/alerts/now", None).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(named(&list, "Shop errors")["state"], "quiet");
    assert_eq!(named(&list, "Off")["state"], "off");
    w.h.drop().await;
}

#[tokio::test]
async fn a_rise_is_told_and_an_alert_never_answers_itself() {
    let w = world().await;
    w.rule(json!({ "name": "Rise", "watch": "logs", "when": "rise", "threshold": 100, "recipient": "ops@acme.com" }))
        .await;
    w.rule(json!({ "name": "Own", "pattern": "logs.#", "channel": "slack", "recipient": "#ops" }))
        .await;
    // Usual: 48 in the two hours before, two a period.
    for n in 0..54 {
        w.log("error", if n < 48 { "before" } else { "now" }).await;
    }
    let before = doc! { "values.app": "before" };
    w.age("telemetry", before, 60 * MINUTE).await;
    let late = doc! { "values.app": "now" };
    w.age("telemetry", late, 10 * MINUTE).await;
    let then = now_ms() - 8 * MINUTE;
    let few = doc! { "orgId": ORG, "values.app": "now" };
    let coll = w.h.records.coll("telemetry");
    let hide = doc! { "$set": { "values.level": "info" } };
    for _ in 0..2 {
        coll.update_one(
            doc! { "values.level": "error", "values.app": "now" },
            hide.clone(),
        )
        .await
        .unwrap();
    }
    assert_eq!(w.check(then).await, 0, "four are few");
    let show = doc! { "$set": { "values.level": "error" } };
    coll.update_many(few, show).await.unwrap();
    assert_eq!(w.check(then).await, 1);
    let alert = &w.alerts().await[0];
    assert_eq!((&alert["count"], &alert["usual"]), (&json!(6), &json!(2)));
    let body = alert["body"].as_str().unwrap();
    assert!(body.contains("Usually there are 2."), "{body}");

    // An alert's own event reaches the audit like every event; a rule that fits it does not count it.
    let event = |kind: &str, source: &str| {
        let data = json!({ "id": "a", "title": "a", "values": {} });
        Envelope::new(kind, source, ORG, "x@acme.com", 0, data)
    };
    w.h.records
        .coll("alert-rules")
        .update_one(
            doc! { "values.name": "Rise" },
            doc! { "$set": { "values.enabled": false } },
        )
        .await
        .unwrap();
    w.h.send(event("logs.alert-messages.created", "logs")).await;
    let later = now_ms() + 5000;
    assert_eq!(w.check(later).await, 0);
    w.h.send(event("logs.cleanups.created", "logs")).await;
    alerts::check_all(w.h.records.clone()).await.unwrap();
    let subjects: Vec<Value> = w
        .alerts()
        .await
        .iter()
        .map(|a| a["subject"].clone())
        .collect();
    assert!(
        subjects.contains(&json!("Own: 1 events like logs.#")),
        "{subjects:?}"
    );
    w.h.drop().await;
}

#[tokio::test]
async fn a_rule_can_be_tried_out() {
    let w = world().await;
    w.rule(json!({ "watch": "logs", "recipient": "ops@acme.com" }))
        .await;
    w.rule(json!({ "name": "Nobody", "watch": "logs" })).await;
    let rules = w.ok(Method::GET, "/alerts/now", None).await;
    let path = |name: &str| {
        let id = named(&rules, name)["id"].as_str().unwrap();
        format!("/alerts/{id}/test")
    };
    let post = Method::POST;
    let code = w
        .code(&w.member, post.clone(), &path("Errors"), json!({}))
        .await;
    assert_eq!(code, StatusCode::FORBIDDEN);
    let sent = w.ok(post.clone(), &path("Errors"), Some(json!({}))).await;
    assert_eq!(sent["to"], "ops@acme.com");
    assert_eq!(w.alerts().await[0]["subject"], "Test: Errors");
    for (path, want) in [
        (path("Nobody"), StatusCode::UNPROCESSABLE_ENTITY),
        ("/alerts/gone/test".into(), StatusCode::NOT_FOUND),
    ] {
        let code = w.code(&w.owner, post.clone(), &path, json!({})).await;
        assert_eq!(code, want);
    }
    w.h.drop().await;
}

#[tokio::test]
async fn figures_of_any_period_with_the_one_before() {
    let w = world().await;
    for (day, n) in [("2026-03-05", 3), ("2026-02-20", 2), ("2026-01-01", 1)] {
        for _ in 0..n {
            w.seed("telemetry", json!({ "summary": "x", "level": "error", "environment": "production", "errorName": "E",
                "occurredAt": format!("{day}T10:00:00Z") }))
                .await;
        }
    }
    let march = "/monitoring?from=2026-03-01&to=2026-03-31";
    let m = w.ok(Method::GET, march, None).await;
    assert_eq!(m["days"], 31);
    assert_eq!(m["from"], "2026-03-01");
    let errors = json!({ "current": 3, "previous": 2, "ratio": 0.5 });
    assert_eq!(m["telemetry"]["errors"], errors);
    assert_eq!(m["telemetry"]["topErrors"][0]["count"], 3);
    assert_eq!(m["before"]["logs"], 2);
    for bad in [
        "from=2026-03-01",
        "from=2026-03-02&to=2026-03-01",
        "from=2020-01-01&to=2026-01-01",
    ] {
        let path = format!("/monitoring?{bad}");
        let code = w.code(&w.owner, Method::GET, &path, Value::Null).await;
        assert_eq!(code, StatusCode::BAD_REQUEST, "{bad}");
    }
    w.h.drop().await;
}

#[tokio::test]
async fn ai_apps_do_what_their_person_may() {
    let w = world().await;
    w.ai_for_everyone().await;
    w.log("error", "shop").await;
    w.log("info", "shop").await;
    let org = || json!({ "org": ORG });
    let with = |more: Value| {
        let mut args = org();
        for (k, v) in more.as_object().unwrap() {
            args[k] = v.clone();
        }
        args
    };
    let errors = json!([{ "field": "level", "op": "eq", "value": "error" }]);
    let mut max = w.h.mcp_as(ORG, "max@acme.com", true).await;
    let ask = with(json!({ "kind": "telemetry", "filters": errors }));
    let found = max.call("search_logs", ask).await.unwrap();
    assert_eq!(found["total"], 1);
    let ask = with(json!({ "days": 3 }));
    let figures = max.call("log_figures", ask).await.unwrap();
    assert_eq!(figures["telemetry"]["total"], 2);
    let rules = max.call("alerts_now", org()).await.unwrap();
    assert!(rules["items"].is_array());
    let settings = max.call("log_settings", org()).await.unwrap();
    let wipe = with(
        json!({ "kind": "telemetry", "filters": errors, "before": found["at"],
        "reason": "Cleaning up", "confirm": true }),
    );
    let why = "Trying it";
    for (tool, args) in [
        ("delete_logs", wipe.clone()),
        ("log_keys", org()),
        (
            "make_log_key",
            with(json!({ "name": "x", "may": "read", "reason": why })),
        ),
        ("send_test_alert", with(json!({ "id": "x", "reason": why }))),
    ] {
        let said = max.call(tool, args).await;
        assert!(said.is_err(), "{tool} is for owners and admins");
    }

    let mut olga = w.h.mcp_as(ORG, "olga@acme.com", true).await;
    let mut unsure = wipe.clone();
    unsure["confirm"] = json!(false);
    assert!(olga.call("delete_logs", unsure).await.is_err());
    let mut all = wipe.clone();
    all["filters"] = json!([]);
    let said = olga.call("delete_logs", all).await.unwrap_err();
    assert!(said.contains("which logs"), "{said}");
    let gone = olga.call("delete_logs", wipe).await.unwrap();
    assert_eq!(gone, json!({ "deleted": 1 }));
    let told = w.told("logs.cleanups.created").await;
    assert_eq!(told[0]["reason"], "Cleaning up");

    let new = with(json!({ "name": "Build", "may": "write", "reason": why }));
    let made = olga.call("make_log_key", new).await.unwrap();
    let key = made["key"].as_str().unwrap();
    let (s, _) = w.ingest(key, json!({ "message": "hi" })).await;
    assert_eq!(s, StatusCode::ACCEPTED);
    let keys = olga.call("log_keys", org()).await.unwrap();
    assert_eq!(named(&keys, "Build")["logs"], 1.0);
    let stop = with(json!({ "id": made["id"], "reason": why, "confirm": true }));
    olga.call("revoke_log_key", stop).await.unwrap();

    let mut save = with(settings);
    save["messageDays"] = json!(30);
    save["reason"] = json!(why);
    save["confirm"] = json!(true);
    let saved = olga.call("save_log_settings", save).await.unwrap();
    assert_eq!(saved["messageDays"], 30);
    w.rule(json!({ "pattern": "#", "recipient": "a@b.co" }))
        .await;
    let rules = olga.call("alerts_now", org()).await.unwrap();
    let test = with(json!({ "id": rules["items"][0]["id"], "reason": why }));
    let sent = olga.call("send_test_alert", test).await.unwrap();
    assert_eq!(sent["to"], "a@b.co");
    w.h.drop().await;
}
