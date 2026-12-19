//! What people who are not signed in reach, and the tools of an AI app.

use super::{ORG, World, world};
use crate::intake::NOT_OPEN;
use axum::http::StatusCode;
use portal_engine::testing::{McpClient, org_event};
use serde_json::{Value, json};

impl World {
    async fn open(&self, settings: Value) {
        let body = json!({ "settings": settings });
        let (s, r) = self.put(&self.owner, "/legal/settings", body).await;
        assert_eq!(s, StatusCode::OK, "{r}");
    }

    async fn visit(&self, path: &str) -> (StatusCode, Value) {
        self.h.get(&format!("/api/public/legal/{ORG}{path}")).await
    }

    async fn fill(&self, form: &str, body: Value) -> (StatusCode, Value) {
        let path = format!("/api/public/legal/{ORG}/forms/{form}");
        self.h.post(&path, body).await
    }
}

fn everything_open() -> Value {
    json!({
        "publicGrievances": true, "publicAppeals": true, "publicRequests": true,
        "alertEmails": ["team@acme.com"],
    })
}

fn a_grievance() -> Value {
    json!({
        "name": "Ravi", "email": "ravi@x.com", "phone": "9876543210",
        "subject": "Refund", "description": "No refund yet",
    })
}

#[tokio::test]
async fn the_public_pages_show_what_the_organization_opened() {
    let w = world().await;
    let (s, e) = w.visit("").await;
    assert_eq!((s, &e["error"]), (StatusCode::NOT_FOUND, &json!(NOT_OPEN)));
    assert_eq!(w.visit("/logo").await.0, StatusCode::NOT_FOUND);
    for (title, status, category, order) in [
        ("Terms", "published", "terms", 2),
        ("Privacy", "published", "privacy", 1),
        ("Hidden", "draft", "terms", 0),
        ("Photo consent", "published", "consent", 0),
    ] {
        let body = json!({ "title": title, "status": status, "category": category, "sortOrder": order, "content": "Words of this policy." });
        w.make("policies", body).await;
    }
    let officer = json!({ "name": "Meera", "email": "officer@acme.com", "phone": "9876543210" });
    w.put(&w.owner, "/legal/grievance-officer", officer).await;
    w.open(json!({ "publicRequests": true })).await;
    let (s, v) = w.visit("").await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["policies"], json!([]), "only the request form is open");
    assert!(v["officer"].is_null());
    assert_eq!(v["requestKinds"][0]["value"], "review");
    assert_eq!(w.visit("/policies/terms").await.0, StatusCode::NOT_FOUND);
    assert_eq!(v["org"]["logo"], "/api/public/legal/acme/logo");
    assert_eq!(w.visit("/logo").await.0, StatusCode::OK);

    w.open(json!({ "publicPages": true })).await;
    let (_, v) = w.visit("").await;
    assert_eq!(v["org"]["name"], "Acme");
    let shown = v["policies"].as_array().unwrap();
    let titles: Vec<&Value> = shown.iter().map(|p| &p["title"]).collect();
    assert_eq!(titles, ["Privacy", "Terms"]);
    assert_eq!(shown[0]["category"], "Privacy");
    assert_eq!(v["officer"]["phone"], "9876543210");
    let closed = json!({ "grievance": false, "appeal": false, "request": false, "report": false });
    assert_eq!(v["forms"], closed);
    assert_eq!(v["requestKinds"], json!([]));

    let (s, p) = w.visit("/policies/terms").await;
    assert_eq!(s, StatusCode::OK, "{p}");
    assert_eq!(p["content"], "Words of this policy.");
    let hash = crate::rules::content_hash("Words of this policy.");
    assert_eq!(p["contentHash"], hash);
    for closed in ["hidden", "photo-consent", "none"] {
        let (s, _) = w.visit(&format!("/policies/{closed}")).await;
        assert_eq!(s, StatusCode::NOT_FOUND, "{closed}");
    }
    let pdf = format!("/api/public/legal/{ORG}/policies/terms/pdf");
    let (s, bytes) = w.download(&pdf, None).await;
    assert_eq!(s, StatusCode::OK);
    assert!(bytes.starts_with(b"%PDF-"));

    // A link to an old address goes on working.
    let all = w.all("policies").await;
    let terms = all.iter().find(|p| p.values["title"] == "Terms").unwrap();
    let edit = json!({ "slug": "terms-of-use", "content": "Newer words of this policy." });
    let path = format!("/legal/policies/{}", terms.id);
    let (s, r) = w.put(&w.nisha, &path, edit).await;
    assert_eq!(s, StatusCode::OK, "{r}");
    let (s, p) = w.visit("/policies/terms").await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(p["slug"], "terms-of-use");
    assert_eq!(p["content"], "Newer words of this policy.");

    let (s, _) = w.h.get("/api/public/legal/nobody").await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    w.h.drop().await;
}

#[tokio::test]
async fn public_forms_are_closed_checked_and_deaf_to_robots() {
    let w = world().await;
    let (s, _) = w.fill("grievance", a_grievance()).await;
    assert_eq!(s, StatusCode::NOT_FOUND, "the form is closed");
    w.open(everything_open()).await;
    let (s, e) = w.fill("grievance", json!({ "name": "Ravi" })).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(e["fields"]["email"].is_string(), "{e}");
    let (s, _) = w.fill("grievance", json!({ "name": 5 })).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    let mut robot = a_grievance();
    robot["website"] = json!("http://spam");
    let (s, _) = w.fill("grievance", robot).await;
    assert_eq!(s, StatusCode::CREATED);
    assert!(w.all("grievances").await.is_empty());
    let (s, _) = w.fill("other", json!({})).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    w.h.drop().await;
}

#[tokio::test]
async fn people_write_to_legal_without_an_account() {
    let w = world().await;
    w.open(everything_open()).await;
    let (s, r) = w.fill("grievance", a_grievance()).await;
    assert_eq!(s, StatusCode::CREATED, "{r}");
    assert_eq!(r["reference"], "GRV-000001");
    let g = &w.all("grievances").await[0].values;
    assert_eq!(g["raisedVia"], "website");
    assert_eq!(w.emails("ravi@x.com", "grievance").await.len(), 1);
    let appeal = json!({ "subject": "Late fee", "appellantEmail": "ravi@x.com", "reason": "incorrect", "message": "I paid in time" });
    let (s, r) = w.fill("appeal", appeal.clone()).await;
    assert_eq!(s, StatusCode::CREATED, "{r}");
    assert_eq!(r["reference"], "APL-000001");
    let (s, _) = w.fill("appeal", appeal).await;
    assert_eq!(s, StatusCode::CONFLICT, "one appeal at a time");
    let ask = json!({ "subject": "NDA", "kind": "review", "name": "Ravi", "email": "ravi@x.com", "description": "Please check it" });
    let (s, r) = w.fill("request", ask).await;
    assert_eq!(s, StatusCode::CREATED, "{r}");
    assert_eq!(r["reference"], "REQ-000001");
    let asked = &w.all("legal-requests").await[0].values;
    assert_eq!(asked["raisedVia"], "website");
    assert_eq!(w.emails("team@acme.com", "alert").await.len(), 3);

    // A suspended organization has no public pages.
    let mut gone = org_event(ORG, 2, "Acme");
    gone.data["status"] = json!("suspended");
    w.h.send(gone).await;
    assert_eq!(w.visit("").await.0, StatusCode::NOT_FOUND);
    w.h.drop().await;
}

/// The owner's AI app.
struct Ai(McpClient);

impl Ai {
    async fn try_run(&mut self, name: &str, mut args: Value) -> Result<Value, String> {
        args["org"] = json!(ORG);
        args["reason"] = json!("The owner asked for it");
        self.0.call(name, args).await
    }

    async fn run(&mut self, name: &str, args: Value) -> Value {
        self.try_run(name, args)
            .await
            .unwrap_or_else(|e| panic!("{name}: {e}"))
    }

    /// A tool that asks first, after the yes.
    async fn confirmed(&mut self, name: &str, mut args: Value) -> Value {
        let e = self.try_run(name, args.clone()).await.unwrap_err();
        assert!(e.contains("confirm"), "{name}: {e}");
        args["confirm"] = json!(true);
        self.run(name, args).await
    }
}

async fn ai(w: &World) -> Ai {
    Ai(w.h.mcp_as(ORG, "boss@acme.com", true).await)
}

#[tokio::test]
async fn an_ai_app_writes_and_sends_papers() {
    let w = world().await;
    let mut ai = ai(&w).await;
    let new = json!({ "title": "NDA", "documentType": "Agreement", "content": "One" });
    let d = ai.run("create_document", new).await;
    assert_eq!(d["values"]["documentNo"], "DOC-000001");
    let id = d["id"].clone();
    let edit = json!({ "id": id, "content": "Two" });
    let d = ai.run("edit_document", edit).await;
    assert_eq!(d["values"]["versionCount"].as_f64(), Some(1.0));
    let copy = ai.run("copy_document", json!({ "id": id })).await;
    assert_eq!(copy["values"]["title"], "Copy of NDA");
    let new = json!({ "title": "Lease", "content": "Rent" });
    let c = ai.run("create_contract", new).await;
    let edit = json!({ "id": c["id"], "counterparty": "Landlord" });
    let c = ai.run("edit_contract", edit).await;
    assert_eq!(c["values"]["counterparty"], "Landlord");

    // The standing hides where people signed from.
    let this = json!({ "module": "documents", "id": id });
    let mut ask = this.clone();
    ask["people"] = json!([{ "name": "Asha", "email": "asha@x.com" }]);
    assert_eq!(ai.confirmed("ask_signatures", ask).await["asked"], 1);
    let s = ai.run("signing_status", this.clone()).await;
    let request = json!({ "id": s["requests"][0]["id"] });
    assert!(s["requests"][0]["values"].get("ip").is_none());
    let r = ai.confirmed("remind_signer", request.clone()).await;
    assert_eq!(r["values"]["reminders"].as_f64(), Some(1.0));
    let r = ai.confirmed("cancel_signature_request", request).await;
    assert_eq!(r["values"]["status"], "cancelled");
    let r = ai.confirmed("stop_signing", this.clone()).await;
    assert_eq!(r["values"]["signingStatus"], "unsigned");
    let mut share = this;
    share["to"] = json!(["a@x.com"]);
    share["confirm"] = json!(true);
    let e = ai.try_run("send_signed_copy", share).await;
    assert!(e.is_err(), "nobody signed it");

    let new = json!({ "title": "Letter", "makes": "document", "documentType": "Letter", "content": "Dear {{Name}}" });
    let t = ai.run("save_template", new).await;
    let v = ai.run("template_variables", json!({ "id": t["id"] })).await;
    assert_eq!(v["variables"], json!(["Name"]));
    let fill = json!({ "id": t["id"], "values": { "Name": "Ravi" } });
    let made = ai.run("use_template", fill).await;
    assert_eq!(made["record"]["values"]["content"], "Dear Ravi");

    let r = ai
        .confirmed("archive_contract", json!({ "id": c["id"] }))
        .await;
    assert_eq!(r["values"]["status"], "archived");
    let gone = json!({ "module": "contracts", "id": c["id"] });
    let r = ai.confirmed("delete_legal_record", gone).await;
    assert_eq!(r["deleted"], c["id"]);

    w.h.drop().await;
}

#[tokio::test]
async fn an_ai_app_answers_people() {
    let w = world().await;
    let mut ai = ai(&w).await;
    let new = json!({ "title": "Terms", "status": "published", "content": "Old words" });
    let p = ai.run("create_policy", new).await;
    let yes = json!({ "email": "a@x.com", "policyIds": [p["id"]] });
    let r = ai.confirmed("record_acceptance", yes).await;
    assert_eq!(r["items"].as_array().unwrap().len(), 1);
    let edit = json!({ "id": p["id"], "content": "New words" });
    let r = ai.confirmed("edit_policy", edit).await;
    assert_eq!(r["policy"]["values"]["versionCount"].as_f64(), Some(1.0));
    let tell = json!({ "id": p["id"], "summary": "Simpler" });
    let r = ai.confirmed("tell_policy_change", tell).await;
    assert_eq!(r["notified"], 1, "{r}");

    let g = ai.confirmed("log_grievance", a_grievance()).await;
    let done = json!({ "id": g["id"], "status": "resolved" });
    let g = ai.confirmed("set_grievance_status", done).await;
    assert_eq!(g["values"]["handledBy"], "boss@acme.com");
    let new = json!({ "subject": "Fee", "appellantEmail": "r@x.com", "appealReason": "incorrect", "message": "I paid" });
    let a = ai.confirmed("log_appeal", new).await;
    assert_eq!(a["values"]["reason"], "incorrect");
    let yes = json!({ "id": a["id"], "decision": "accept" });
    let a = ai.confirmed("decide_appeal", yes).await;
    assert_eq!(a["values"]["status"], "accepted");
    let new = json!({ "subject": "NDA", "kind": "review", "description": "Check" });
    let r = ai.confirmed("log_legal_request", new).await;
    let done = json!({ "id": r["id"], "status": "done" });
    let r = ai.confirmed("update_legal_request", done).await;
    assert_eq!(r["values"]["status"], "done");

    let new = json!({ "contentId": "p1", "reportReason": "spam", "reporterEmail": "r@x.com" });
    let r = ai.confirmed("report_content", new).await;
    let id = r["id"].clone();
    let look = json!({ "id": id, "looking": true });
    let r = ai.run("review_content_report", look).await;
    assert_eq!(r["values"]["status"], "in-review");
    let mail = json!({ "id": id, "to": "reporter", "subject": "Which", "message": "Which one?" });
    ai.confirmed("write_about_content_report", mail).await;
    let down = json!({ "id": id, "verdict": "take-down" });
    let r = ai.confirmed("decide_content_report", down).await;
    assert_eq!(r["closed"], 1);
    let r = ai.run("content_report", json!({ "id": id })).await;
    assert_eq!(r["history"][2]["action"], "taken-down");
    let keys = ai.run("legal_api_keys", json!({})).await;
    assert_eq!(keys["keys"], json!([]));
    let mut gone = json!({ "id": "none", "confirm": true });
    assert!(
        ai.try_run("revoke_legal_api_key", gone.take())
            .await
            .is_err()
    );
    let types = ai.run("count_legal_types", json!({})).await;
    assert_eq!(types["types"][0]["module"], "policies");

    let mut now = ai.run("legal_settings", json!({})).await["settings"].clone();
    now["expiryDays"] = json!(12);
    let saved = ai.confirmed("save_legal_settings", now).await;
    assert_eq!(saved["settings"]["expiryDays"], 12);
    w.h.drop().await;
}
