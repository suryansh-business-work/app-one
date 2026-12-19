//! The tools end to end against MongoDB (`TEST_MONGODB_URI`): the email verifier through a local Reacher mock (one
//! address, a file as a job, the history and the statuses), the DNS fallback, and moving leads (the picker, the
//! outcomes, the note and the MCP tools).

use crate::Crm;
use crate::quality::providers::Providers;
use axum::Router;
use axum::http::{Method, StatusCode};
use axum::routing::{get, post};
use base64::Engine as _;
use portal_engine::records::Actor;
use portal_engine::testing::{Harness, member_event, org_event, sso};
use serde_json::{Map, Value, json};
use std::sync::Arc;

const DEFINITION: &str = include_str!("../../../portal.json");
const ORG: &str = "acme";

struct World {
    h: Harness,
    owner: String,
    member: String,
}

impl World {
    async fn call(
        &self,
        who: &str,
        method: Method,
        path: &str,
        body: Option<Value>,
    ) -> (StatusCode, Value) {
        self.h
            .call(method, &format!("/api/o/{ORG}/crm{path}"), body, Some(who))
            .await
    }

    async fn lead(&self, values: Value) -> String {
        let mut v = json!({ "leadType": "business", "pipelineStage": "new", "stage": "new", "priority": "medium" });
        v.as_object_mut()
            .unwrap()
            .extend(values.as_object().unwrap().clone());
        let values: Map<String, Value> = v.as_object().unwrap().clone();
        self.h
            .records
            .create(
                ORG,
                "leads",
                &values,
                None,
                &Actor::person("owner@acme.com"),
            )
            .await
            .unwrap()
            .id
    }
}

/// DNS and a Reacher-like verifier: `down@…` makes it fail; `@acme.com` is deliverable; the rest risky.
async fn mocks() -> String {
    async fn dns() -> axum::Json<Value> {
        axum::Json(json!({ "Status": 0, "Answer": [{ "type": 15, "data": "10 mx.example." }] }))
    }
    async fn reacher(
        headers: axum::http::HeaderMap,
        axum::Json(b): axum::Json<Value>,
    ) -> Result<axum::Json<Value>, StatusCode> {
        if headers
            .get("x-reacher-secret")
            .and_then(|v| v.to_str().ok())
            != Some("s3cret")
        {
            return Err(StatusCode::UNAUTHORIZED);
        }
        let to = b["to_email"].as_str().unwrap_or_default();
        if to.starts_with("down@") {
            return Err(StatusCode::BAD_GATEWAY);
        }
        let safe = to.ends_with("@acme.com");
        Ok(axum::Json(json!({
            "is_reachable": if safe { "safe" } else { "risky" }, "syntax": { "is_valid_syntax": true },
            "mx": { "accepts_mail": true },
            "smtp": { "can_connect_smtp": true, "is_deliverable": safe, "is_catch_all": !safe, "has_full_inbox": false, "is_disabled": false },
            "misc": { "is_disposable": false, "is_role_account": to.starts_with("info@") },
        })))
    }
    let app = Router::new()
        .route("/dns", get(dns))
        .route("/v0/check_email", post(reacher));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    format!("http://{addr}")
}

async fn world(reacher: bool) -> World {
    let base = mocks().await;
    let mut ext = Crm::new(format!("{base}/dns"));
    if reacher {
        ext = ext.with_providers(Providers {
            reacher_url: Some(base.clone()),
            reacher_secret: Some("s3cret".into()),
            ..Providers::default()
        });
    } else {
        ext = ext.with_providers(Providers::default());
    }
    let h = Harness::with_ext(DEFINITION, true, false, Some(Arc::new(ext))).await;
    h.send(org_event(ORG, 1, "Acme")).await;
    h.send(member_event(ORG, "owner@acme.com", "owner", &["crm"], 1))
        .await;
    h.send(member_event(ORG, "sam@acme.com", "member", &["crm"], 2))
        .await;
    World {
        h,
        owner: sso("owner@acme.com", false),
        member: sso("sam@acme.com", false),
    }
}

#[tokio::test]
async fn verifies_one_a_file_and_keeps_the_history() {
    let w = world(true).await;
    let lead = w
        .lead(json!({ "name": "Info Acme", "email": "info@acme.com" }))
        .await;

    let (s, r) = w
        .call(
            &w.member,
            Method::POST,
            "/tools/email/verify",
            Some(json!({ "email": " " })),
        )
        .await;
    assert_eq!(
        (s, r["error"].as_str().unwrap()),
        (StatusCode::UNPROCESSABLE_ENTITY, "Enter an email address")
    );
    let (s, r) = w
        .call(
            &w.member,
            Method::POST,
            "/tools/email/verify",
            Some(json!({ "email": "Info@Acme.com" })),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(r["check"]["status"], "verified");
    assert_eq!(r["check"]["origin"], "single");
    assert_eq!(r["check"]["checkedBy"], "sam@acme.com");
    assert_eq!(r["check"]["lead"], lead);
    assert_eq!(r["result"]["deliverable"], true);
    assert_eq!(r["result"]["roleAccount"], true);
    assert_eq!(r["result"]["method"], "reacher");
    // Malformed: invalid without a call; the verifier down: 502.
    let (_, r) = w
        .call(
            &w.member,
            Method::POST,
            "/tools/email/verify",
            Some(json!({ "email": "a@b" })),
        )
        .await;
    assert_eq!(r["check"]["status"], "invalid");
    assert_eq!(r["result"]["method"], "syntax");
    let (s, _) = w
        .call(
            &w.member,
            Method::POST,
            "/tools/email/verify",
            Some(json!({ "email": "down@x.com" })),
        )
        .await;
    assert_eq!(s, StatusCode::BAD_GATEWAY);
    // A second check of the same address names the first.
    let (_, again) = w
        .call(
            &w.member,
            Method::POST,
            "/tools/email/verify",
            Some(json!({ "email": "info@acme.com" })),
        )
        .await;
    let first =
        w.h.records
            .get(ORG, "email-checks", again["check"]["id"].as_str().unwrap())
            .await
            .unwrap()
            .unwrap();
    assert!(first.values.get("revalidatedFrom").is_some());

    // A file: the email column found, a job in waves of 5.
    let csv = "Name,E-mail\nA,one@acme.com\nB,two@x.com\nC,ONE@acme.com\nD,bad\nE,three@acme.com\nF,four@x.com\nG,five@acme.com\n";
    let data = base64::engine::general_purpose::STANDARD.encode(csv);
    let (s, r) = w
        .call(
            &w.member,
            Method::POST,
            "/tools/email/bulk",
            Some(json!({ "fileName": "list.csv", "data": data, "url": "/email-verifier" })),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(r["count"], 6);
    let job = r["job"]["id"].as_str().unwrap().to_owned();
    let (_, run) = w
        .call(&w.member, Method::GET, "/tools/email/running", None)
        .await;
    assert_eq!(run["total"], 1);
    for _ in 0..5 {
        w.h.run_jobs().await;
    }
    let j = w.h.records.jobs().get(ORG, &job).await.unwrap().unwrap();
    assert_eq!((j.status.as_str(), j.succeeded), ("completed", 6));
    let bad = base64::engine::general_purpose::STANDARD.encode("Name\nA\n");
    let (s, r) = w
        .call(
            &w.member,
            Method::POST,
            "/tools/email/bulk",
            Some(json!({ "fileName": "x.csv", "data": bad })),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        r["error"],
        "No email column found — add a header named \"email\""
    );

    // The history: search, filters, newest first.
    let (_, h) = w
        .call(
            &w.member,
            Method::GET,
            "/tools/email/checks?pageSize=50",
            None,
        )
        .await;
    assert_eq!(h["total"], 9);
    let f = urlencode(&json!([{ "field": "origin", "op": "eq", "value": "bulk" }, { "field": "status", "op": "eq", "value": "verified" }]).to_string());
    let (_, h) = w
        .call(
            &w.member,
            Method::GET,
            &format!("/tools/email/checks?filters={f}"),
            None,
        )
        .await;
    assert_eq!(h["total"], 3, "{h}");
    assert!(
        h["rows"]
            .as_array()
            .unwrap()
            .iter()
            .all(|r| r["job"] == job)
    );
    let (_, h) = w
        .call(&w.member, Method::GET, "/tools/email/checks?q=two@", None)
        .await;
    assert_eq!(h["rows"][0]["status"], "risky");

    // The badges' statuses.
    let (_, st) = w
        .call(
            &w.member,
            Method::POST,
            "/tools/email/statuses",
            Some(json!({ "emails": ["one@acme.com", "nobody@x.com"] })),
        )
        .await;
    assert_eq!(st["statuses"]["one@acme.com"]["status"], "verified");
    assert_eq!(st["statuses"]["nobody@x.com"]["status"], "not-checked");
}

#[tokio::test]
async fn a_bulk_job_stops_when_the_verifier_is_down() {
    let w = world(true).await;
    let csv = "email\ndown@a.com\ndown@b.com\ndown@c.com\n";
    let data = base64::engine::general_purpose::STANDARD.encode(csv);
    let (_, r) = w
        .call(
            &w.member,
            Method::POST,
            "/tools/email/bulk",
            Some(json!({ "fileName": "x.csv", "data": data })),
        )
        .await;
    let job = r["job"]["id"].as_str().unwrap().to_owned();
    w.h.run_jobs().await;
    let j = w.h.records.jobs().get(ORG, &job).await.unwrap().unwrap();
    assert_eq!(j.status, "failed");
    assert!(
        j.error_message.contains("not answering"),
        "{}",
        j.error_message
    );
}

#[tokio::test]
async fn falls_back_to_dns_without_reacher() {
    let w = world(false).await;
    let (_, r) = w
        .call(
            &w.owner,
            Method::POST,
            "/tools/email/verify",
            Some(json!({ "email": "maria@shop.in" })),
        )
        .await;
    assert_eq!(r["result"]["method"], "dns");
    assert_eq!(r["check"]["status"], "verified");
}

fn urlencode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

#[tokio::test]
async fn moves_leads_with_the_picker_and_mcp() {
    let w = world(false).await;
    // A custom field only business leads have, and one creators must fill.
    let (s, r) = w
        .call(
            &w.owner,
            Method::PUT,
            "/settings/fields",
            Some(json!({ "fields": [
            { "label": "Team size", "kind": "text", "leadTypes": ["business"] },
            { "label": "Niche", "kind": "text", "leadTypes": ["partner"], "required": true },
        ], "revision": 0 })),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    let size_key = r["fields"][0]["key"].as_str().unwrap().to_owned();
    let a = w
        .lead(json!({ "name": "Alpha", "city": "Pune", "area": "Baner", "phone": "+91 90000 11111", "score": 61.6,
            "customFields": json!({ size_key.clone(): "12" }).to_string() }))
        .await;
    let b = w.lead(json!({ "name": "Beta", "city": "Mumbai" })).await;
    let c = w
        .lead(json!({ "name": "Gamma", "leadType": "creator" }))
        .await;

    let (s, p) = w
        .call(
            &w.member,
            Method::GET,
            "/tools/move/leads?from=business&sort=name&dir=asc",
            None,
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{p}");
    assert_eq!(p["total"], 2);
    assert_eq!(p["rows"][0]["name"], "Alpha");
    assert_eq!(p["rows"][0]["place"], "Baner, Pune");
    assert_eq!(p["rows"][0]["score"], 62.0);
    assert!(p["rows"][0].get("_phone").is_none(), "no contact details");
    let (_, p) = w
        .call(
            &w.member,
            Method::GET,
            "/tools/move/leads?from=business&q=90000",
            None,
        )
        .await;
    assert_eq!(p["total"], 1, "search reads the phone");
    let (s, _) = w
        .call(&w.member, Method::GET, "/tools/move/leads?from=venue", None)
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);

    let (s, r) = w
        .call(
            &w.member,
            Method::POST,
            "/tools/move/run",
            Some(json!({ "from": "business", "to": "business", "lead_ids": [a] })),
        )
        .await;
    assert_eq!(
        (s, r["error"].as_str().unwrap()),
        (
            StatusCode::UNPROCESSABLE_ENTITY,
            "Pick a different lead type from the one they are now."
        )
    );
    let (s, r) = w
        .call(&w.member, Method::POST, "/tools/move/run", Some(json!({ "from": "business", "to": "creator", "lead_ids": [a, c, "missing"], "reason": "They make videos" })))
        .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(
        (
            r["moved"].as_u64(),
            r["skipped"].as_u64(),
            r["failed"].as_u64()
        ),
        (Some(1), Some(1), Some(1))
    );
    assert_eq!(r["rows"][0]["carried"], json!(["Team size"]));
    assert_eq!(r["rows"][0]["openUrl"], format!("/leads/{a}"));
    assert_eq!(r["rows"][1]["reason"], "Already one of the creators.");
    assert_eq!(r["rows"][2]["reason"], "Not found among the businesss.");
    let moved = w.h.records.get(ORG, "leads", &a).await.unwrap().unwrap();
    assert_eq!(moved.values["leadType"], "creator");
    let notes = moved.values["notes"].as_str().unwrap();
    assert!(
        notes.contains("Moved from Business to Creator on "),
        "{notes}"
    );
    assert!(notes.contains("Reason: They make videos"));
    assert!(notes.contains("Business fields kept here:\n- Team size: 12"));

    // The target type's required fields.
    let (_, r) = w
        .call(
            &w.member,
            Method::POST,
            "/tools/move/run",
            Some(json!({ "from": "business", "to": "partner", "lead_ids": [b] })),
        )
        .await;
    assert_eq!(r["rows"][0]["outcome"], "failed");
    assert_eq!(r["rows"][0]["reason"], "A partner lead needs Niche first.");

    // MCP.
    let mut mcp = w.h.mcp().await;
    let l = mcp
        .call(
            "list_crm_leads_to_move",
            json!({ "org": ORG, "from": "creator", "sort": "NAME" }),
        )
        .await
        .unwrap();
    assert_eq!(l["rows"][0]["name"], "Alpha");
    let refused = mcp
        .call("move_crm_leads", json!({ "org": ORG, "reason": "Fits", "from": "creator", "to": "business", "lead_ids": [c] }))
        .await
        .unwrap_err();
    assert!(refused.to_lowercase().contains("confirm"), "{refused}");
    let m = mcp
        .call("move_crm_leads", json!({ "org": ORG, "reason": "Fits", "confirm": true, "from": "creator", "to": "business", "lead_ids": [c] }))
        .await
        .unwrap();
    assert_eq!(m["rows"][0]["outcome"], "moved");
    assert_eq!(m["rows"][0]["open_url"], format!("/leads/{c}"));
    assert!(m["rows"][0]["carried_fields"].is_array());

    // Named equivalents: owners set them.
    let (s, _) = w
        .call(
            &w.member,
            Method::PUT,
            "/tools/move/settings",
            Some(json!({ "equivalents": [] })),
        )
        .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, r) = w
        .call(
            &w.owner,
            Method::PUT,
            "/tools/move/settings",
            Some(json!({ "equivalents": [{ "from": size_key, "to": "nope" }] })),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{r}");

    // Email tools over MCP.
    let names: Vec<String> = mcp
        .tools()
        .await
        .iter()
        .map(|t| t["name"].as_str().unwrap().to_owned())
        .collect();
    for n in [
        "get_email_statuses",
        "list_email_checks",
        "verify_email",
        "verify_emails_bulk",
        "list_crm_leads_to_move",
        "move_crm_leads",
    ] {
        assert!(names.iter().any(|x| x == n), "missing {n}");
    }
    let v = mcp
        .call(
            "verify_email",
            json!({ "org": ORG, "reason": "Check", "email": "x@shop.in" }),
        )
        .await
        .unwrap();
    assert_eq!(v["check"]["status"], "verified");
    let s = mcp
        .call(
            "get_email_statuses",
            json!({ "org": ORG, "emails": ["x@shop.in"] }),
        )
        .await
        .unwrap();
    assert_eq!(s["statuses"]["x@shop.in"]["status"], "verified");
    let h = mcp
        .call(
            "list_email_checks",
            json!({ "org": ORG, "status": "valid" }),
        )
        .await
        .unwrap();
    assert_eq!(h["total"], 1);
    let data = base64::engine::general_purpose::STANDARD.encode("email\nq@shop.in\n");
    let b = mcp
        .call(
            "verify_emails_bulk",
            json!({ "org": ORG, "reason": "List", "file_name": "a.csv", "data_base64": data }),
        )
        .await
        .unwrap();
    assert_eq!(b["count"], 1);
}

/// The organization's own email checking provider (Integrations) is asked before the server's verifier.
#[tokio::test]
async fn the_organizations_provider_checks_the_mailbox() {
    let ext = Crm::new("http://127.0.0.1:1/dns").with_providers(Providers::default());
    let h = Harness::with_ext(DEFINITION, true, true, Some(Arc::new(ext))).await;
    h.send(org_event(ORG, 1, "Acme")).await;
    h.send(member_event(ORG, "sam@acme.com", "member", &["crm"], 1))
        .await;
    let w = World {
        h,
        owner: String::new(),
        member: sso("sam@acme.com", false),
    };
    w.h.connect_lookups(ORG, &["email"]);
    let verify = || {
        w.call(
            &w.member,
            Method::POST,
            "/tools/email/verify",
            Some(json!({ "email": "Asha@Shop.in" })),
        )
    };
    let ((s, r), sent) = tokio::join!(
        verify(),
        w.h.lookup_reply(
            ORG,
            Ok(
                json!({ "status": "risky", "validFormat": true, "hasMailServer": true, "deliverable": null,
                "catchAll": true, "disposable": false, "suggestion": "asha@shop.com" })
            )
        )
    );
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(
        (&sent["kind"], &sent["query"], &sent["person"]),
        (
            &json!("email"),
            &json!("asha@shop.in"),
            &json!("sam@acme.com")
        )
    );
    assert_eq!(r["check"]["status"], "risky");
    let c = &r["result"];
    assert_eq!(
        (
            &c["method"],
            &c["catchAll"],
            &c["deliverable"],
            &c["suggestion"]
        ),
        (
            &json!("provider"),
            &json!(true),
            &Value::Null,
            &json!("asha@shop.com")
        )
    );
    // Its refusal is said, not turned into a verdict about the address.
    let ((s, r), _) = tokio::join!(
        verify(),
        w.h.lookup_reply(ORG, Err((401, "ZeroBounce answered: Invalid API key")))
    );
    assert_eq!(s, StatusCode::BAD_GATEWAY);
    assert_eq!(r["error"], "ZeroBounce answered: Invalid API key");
    w.h.drop().await;
}
