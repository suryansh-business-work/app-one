//! Problem reports and the live look at DNS records end to end.

use crate::people_tests::{plus, why};
use crate::probe::tests::say;
use crate::status_tests::{DELETE, GET, POST, PUT, REFUSED, online};
use crate::tests::{ORG, World};
use axum::body::{Body, to_bytes};
use axum::http::StatusCode;
use portal_engine::schedule::due_now;
use serde_json::{Value, json};

const CLASH: StatusCode = StatusCode::CONFLICT;
const PNG: &[u8] = b"\x89PNG\r\n\x1a\nsmall";
const RESOLVER: &str = "/dns.google/resolve";

impl World {
    async fn reported(&self, summary: &str, severity: &str) -> String {
        let values = json!({ "summary": summary, "severity": severity, "status": "open", "service": "Shop", "details": "It spins" });
        self.seed("status-reports", values).await
    }

    /// A visitor's picture for the page of `token`.
    async fn picture(&self, token: &str, bytes: &[u8]) -> (StatusCode, Value) {
        let path = format!("/api/tech/status/{token}/screenshots");
        let body = Body::from(bytes.to_vec());
        let r = self.h.raw(POST, &path, body, Some("image/png"), None).await;
        let status = r.status();
        let body = to_bytes(r.into_body(), 100_000).await.unwrap();
        (status, serde_json::from_slice(&body).unwrap())
    }
}

#[tokio::test]
async fn a_report_is_looked_into_and_closed_with_words() {
    let (w, _) = online().await;
    let id = w.reported("Cart is empty", "critical").await;
    let like = w.reported("Cart again", "low").await;
    let v = w.ok(&w.dev, GET, "/reports/summary", None).await;
    let wanted = json!({ "open": 2, "investigating": 0, "urgent": 1, "newToday": 2, "services": [{ "name": "Shop", "count": 2 }] });
    assert_eq!(v, wanted);
    let path = format!("/reports/{id}");
    let v = w.ok(&w.dev, GET, &path, None).await;
    assert_eq!(v["similar"][0]["id"], like.as_str());
    let to = |status: &str, more: Value| Some(plus(json!({ "status": status }), &more));
    for (bad, field) in [
        (to("odd", json!({})), "status"),
        (to("resolved", json!({})), "resolution"),
        (to("dismissed", json!({ "resolution": " " })), "resolution"),
    ] {
        let (s, v) = w.call(&w.dev, PUT, &path, bad).await;
        assert_eq!(s, REFUSED);
        assert!(v["fields"][field].is_string(), "{v}");
    }
    let look = to("investigating", json!({ "severity": "high" }));
    w.ok(&w.dev, PUT, &path, look).await;
    let old = to("resolved", json!({ "resolution": "Fixed", "version": 1 }));
    assert_eq!(w.status(&w.dev, PUT, &path, old).await, CLASH);
    let done = to("resolved", json!({ "resolution": "Fixed", "version": 2 }));
    let v = w.ok(&w.dev, PUT, &path, done).await;
    assert_eq!(v["report"]["values"]["severity"], "high");
    assert!(v["report"]["values"]["closedAt"].is_string());
    assert_eq!(v["history"][0]["what"], "Resolved. Fixed");
    let v = w.ok(&w.dev, PUT, &path, to("open", json!({}))).await;
    assert_eq!(v["report"]["values"]["closedAt"], Value::Null);
    // The plain form keeps the same rule.
    let plain = json!({ "summary": "x", "severity": "low", "status": "dismissed" });
    let (s, v) = w.add("status-reports", plain.clone()).await;
    assert_eq!(s, REFUSED);
    assert!(v["fields"]["resolution"].is_string());
    let said = plus(plain, &json!({ "resolution": "A test" }));
    let (s, v) = w.add("status-reports", said).await;
    assert_eq!(s, StatusCode::CREATED);
    assert!(v["values"]["closedAt"].is_string());
}

#[tokio::test]
async fn a_report_becomes_an_incident_and_an_issue_once() {
    let (w, _) = online().await;
    for (severity, level, priority) in [
        ("critical", "sev1", "urgent"),
        ("high", "sev2", "high"),
        ("medium", "sev3", "medium"),
        ("low", "sev4", "low"),
    ] {
        let id = w.reported(severity, severity).await;
        let make = |what: &str| format!("/reports/{id}/{what}");
        let v = w.ok(&w.dev, POST, &make("incident"), None).await;
        let values = &v["report"]["values"];
        assert_eq!(values["status"], "investigating");
        let updates = format!(
            "/incidents/{}/updates",
            values["incident"].as_str().unwrap()
        );
        let i = w.ok(&w.dev, GET, &updates, None).await;
        assert_eq!(i["incident"]["values"]["severity"], level);
        assert_eq!(i["incident"]["values"]["public"], false);
        assert_eq!(i["updates"].as_array().unwrap().len(), 1);
        let v = w.ok(&w.dev, POST, &make("issue"), None).await;
        assert_eq!(v["report"]["refs"]["issue"]["title"], severity);
        for what in ["incident", "issue"] {
            let s = w.status(&w.dev, POST, &make(what), None).await;
            assert_eq!(s, REFUSED);
        }
        let issue = w.rows("issues").await.pop().unwrap();
        assert_eq!(issue.values["priority"], priority);
        assert_eq!(issue.values["description"], "It spins\nService: Shop");
    }
}

#[tokio::test]
async fn visitors_send_pictures_with_a_report() {
    let (w, _) = online().await;
    let page = w.published().await;
    let token = page.trim_start_matches("/api/t/");
    for other in [&"x".repeat(43), "short", "odd.*odd.*odd.*odd.*odd"] {
        assert_eq!(w.picture(other, PNG).await.0, StatusCode::NOT_FOUND);
    }
    let mut large = PNG.to_vec();
    large.resize(250 * 1024, 0);
    for bad in [b"<html>".as_slice(), &large] {
        let (s, v) = w.picture(token, bad).await;
        assert_eq!(s, REFUSED);
        assert!(v["fields"]["screenshots"].is_string());
    }
    let (s, v) = w.picture(token, PNG).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let send = |pictures: Value| {
        let body = json!({ "summary": "Cart is empty", "screenshots": pictures });
        w.h.call(POST, &page, Some(body), None)
    };
    assert_eq!(send(json!(["a", "b", "c", "d"])).await.0, REFUSED);
    assert_eq!(send(json!([v["id"], "nothing"])).await.0, StatusCode::OK);
    let kept = w.rows("status-reports").await.remove(0);
    let pictures = kept.values["screenshots"].as_array().unwrap();
    assert_eq!(pictures.len(), 1);
    assert_eq!(pictures[0]["name"], "screenshot.png");
    // Closed when the page takes no reports, gone when it is withdrawn.
    let words = Some(json!({ "title": "Status", "intro": "", "acceptReports": false }));
    w.ok(&w.owner, PUT, "/settings/status-page", words).await;
    assert_eq!(w.picture(token, PNG).await.0, StatusCode::FORBIDDEN);
    w.ok(&w.owner, DELETE, "/status/link", None).await;
    assert_eq!(w.picture(token, PNG).await.0, StatusCode::NOT_FOUND);
}

/// What the resolver says about a name and a kind (its number).
fn answer(code: i64, values: &[&str]) -> String {
    let all: Vec<Value> = values
        .iter()
        .map(|v| json!({ "type": code, "TTL": 300, "data": v }))
        .collect();
    json!({ "Status": 0, "Answer": all }).to_string()
}

#[tokio::test]
async fn dns_records_are_compared_with_the_internet() {
    let (w, net) = online().await;
    let hears = |name: &str, code: i64, values: &[&str]| {
        let path = format!("{RESOLVER}?name={name}&type={code}");
        say(&net, &path, 200, &answer(code, values));
    };
    // Every other name does not exist.
    say(&net, RESOLVER, 200, "{\"Status\":3}");
    hears("example.com", 1, &["203.0.113.1", "203.0.113.2"]);
    hears("example.com", 15, &["10 mx.example.net."]);
    hears("example.com", 16, &["\"v=spf1 -all\""]);
    hears("www.example.com", 5, &["Shops.example.net."]);
    hears("www.example.com", 1, &["198.51.100.1"]);
    hears("old.example.com", 1, &["198.51.100.9"]);
    hears("cdn.example.com", 1, &["198.51.100.8"]);
    let ill = format!("{RESOLVER}?name=ill.example.com&type=1");
    say(&net, &ill, 200, "{\"Status\":2}");
    let domain = json!({ "domain": "example.com", "status": "active" });
    let domain = w.seed("domains", domain).await;
    for (kind, name, value, more) in [
        ("a", "@", "203.0.113.2", json!({})),
        ("mx", "@", "mx.example.net", json!({ "priority": 10 })),
        ("a", "old", "198.51.100.1", json!({})),
        ("a", "cdn", "10.0.0.1", json!({ "proxied": true })),
        ("a", "gone", "198.51.100.1", json!({})),
        ("a", "ill", "198.51.100.1", json!({})),
    ] {
        let record = json!({ "domain": domain, "type": kind, "name": name, "value": value });
        w.seed("dns-records", plus(record, &more)).await;
    }
    let v = w.ok(&w.dev, GET, "/dns/live", None).await;
    assert_eq!(v["counts"], json!({ "waiting": 6 }));
    assert_eq!(v["checkedAt"], Value::Null);
    let v = w.ok(&w.dev, POST, "/dns/live", None).await;
    let wanted = json!({ "matches": 2, "differs": 1, "proxied": 1, "missing": 1, "unknown": 1 });
    assert_eq!(v["counts"], wanted, "{v}");
    let mut items = v["items"].as_array().unwrap().iter();
    let old = items.find(|i| i["host"] == "old.example.com").unwrap();
    assert_eq!(old["seen"], json!(["198.51.100.9"]));
    // What is there but was never written down.
    let path = format!("/dns/found?domain={domain}");
    let v = w.ok(&w.dev, GET, &path, None).await;
    let mut chosen = v["items"].as_array().unwrap().clone();
    let values: Vec<&Value> = chosen.iter().map(|f| &f["value"]).collect();
    assert_eq!(values, ["203.0.113.1", "v=spf1 -all", "shops.example.net"]);
    chosen.push(json!({ "type": "a", "name": "Bad Name", "value": "1.1.1.1" }));
    let body = |records: Value| Some(json!({ "domain": domain, "records": records }));
    let v = w.ok(&w.dev, POST, "/dns/found", body(json!(chosen))).await;
    assert_eq!(v, json!({ "added": 3, "left": ["A Bad Name"] }));
    let none = w.status(&w.dev, POST, "/dns/found", body(json!([]))).await;
    assert_eq!(none, REFUSED);
    // A resolver that does not answer is said; and only so many runs a minute.
    say(&net, RESOLVER, 500, "");
    let empty = json!({ "domain": "example.org", "status": "active" });
    let empty = w.seed("domains", empty).await;
    let path = format!("/dns/found?domain={empty}");
    assert_eq!(w.status(&w.dev, GET, &path, None).await, REFUSED);
    w.ok(&w.dev, POST, "/dns/live", None).await;
    let s = w.status(&w.dev, POST, "/dns/live", None).await;
    assert_eq!(s, StatusCode::TOO_MANY_REQUESTS);
    // Once a day by itself.
    hears("old.example.com", 1, &["198.51.100.1"]);
    due_now(&w.h.records, "tech.domains").await.unwrap();
    w.h.run_schedules().await;
    let v = w.ok(&w.dev, GET, "/dns/live", None).await;
    assert_eq!(v["counts"]["differs"], Value::Null, "{v}");
}

#[tokio::test]
async fn assistants_work_with_reports_and_dns() {
    let (w, net) = online().await;
    say(&net, RESOLVER, 200, "{\"Status\":3}");
    let path = format!("{RESOLVER}?name=example.com&type=1");
    say(&net, &path, 200, &answer(1, &["203.0.113.1"]));
    let id = w.reported("Cart is empty", "high").await;
    let domain = json!({ "domain": "example.com", "status": "active" });
    let domain = w.seed("domains", domain).await;
    let mut mcp = w.h.mcp_as(ORG, "olga@acme.com", true).await;
    let read = json!({ "org": ORG });
    let v = mcp.call("problem_reports_summary", read.clone()).await;
    assert_eq!(v.unwrap()["open"], 1);
    for tool in ["create_incident_from_report", "create_issue_from_report"] {
        mcp.call(tool, why(json!({ "id": id }))).await.unwrap();
    }
    let done = why(json!({ "id": id, "status": "resolved", "resolution": "Fixed" }));
    mcp.call("move_problem_report", done).await.unwrap();
    let one = json!({ "org": ORG, "id": id });
    let v = mcp.call("problem_report", one).await.unwrap();
    assert_eq!(v["report"]["values"]["status"], "resolved");
    assert_eq!(v["history"].as_array().unwrap().len(), 3);
    let of = json!({ "org": ORG, "domain": domain });
    let v = mcp.call("find_dns_records", of).await.unwrap();
    let write = why(json!({ "domain": domain, "records": v["items"] }));
    let v = mcp.call("write_down_dns_records", write).await.unwrap();
    assert_eq!(v["added"], 1);
    let v = mcp.call("check_dns", why(json!({}))).await.unwrap();
    assert_eq!(v["counts"]["matches"], 1);
    let v = mcp.call("dns_seen", read).await.unwrap();
    assert_eq!(v["items"][0]["state"], "matches");
}
