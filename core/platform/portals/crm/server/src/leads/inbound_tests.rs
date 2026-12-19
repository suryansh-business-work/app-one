//! Incoming emails and website forms end to end against MongoDB (`TEST_MONGODB_URI`).

use super::detail_tests::{DEFINITION, ORG};
use crate::Crm;
use axum::http::{Method, StatusCode};
use portal_engine::events::Envelope;
use portal_engine::testing::{Harness, member_event, org_event, sso};
use serde_json::{Value, json};
use std::sync::Arc;

struct World {
    h: Harness,
    owner: String,
    member: String,
}

async fn world() -> World {
    let ext = Crm::new("http://127.0.0.1:9/dns-query");
    let h = Harness::with_ext(DEFINITION, true, false, Some(Arc::new(ext))).await;
    for org in [ORG, "other"] {
        h.send(org_event(org, 1, org)).await;
    }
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

impl World {
    async fn call(&self, method: Method, path: &str, body: Option<Value>) -> (StatusCode, Value) {
        let path = format!("/api/o/{ORG}{path}");
        self.h.call(method, &path, body, Some(&self.owner)).await
    }

    async fn ok(&self, method: Method, path: &str, body: Option<Value>) -> Value {
        let (s, v) = self.call(method, path, body).await;
        assert!(s.is_success(), "{path}: {s} {v}");
        v
    }

    async fn lead(&self, name: &str, more: Value) -> String {
        let mut values = json!({ "name": name, "leadType": "business" });
        for (k, v) in more.as_object().unwrap() {
            values[k] = v.clone();
        }
        let body = Some(json!({ "values": values }));
        let v = self.ok(Method::POST, "/crm/leads", body).await;
        v["lead"]["id"].as_str().unwrap().to_owned()
    }

    async fn leads(&self) -> Vec<Value> {
        let v = self.ok(Method::GET, "/crm/leads", None).await;
        v["items"].as_array().unwrap().clone()
    }

    async fn log(&self, lead: &str) -> Vec<Value> {
        let path = format!("/crm/comms?lead={lead}&direction=inbound");
        let v = self.ok(Method::GET, &path, None).await;
        v["items"].as_array().unwrap().clone()
    }

    async fn mail(&self, id: &str, more: Value) {
        let mut values = json!({
            "channel": "email", "mailbox": "Hello@Acme.com", "from": "Asha@Blue.in", "name": "Asha",
            "to": ["hello@acme.com"], "subject": "Lunch", "text": "Can you do 40 lunches?",
            "messageId": format!("<{id}@blue.in>"), "automated": false, "at": "2026-12-10T10:00:00Z",
        });
        for (k, v) in more.as_object().unwrap() {
            values[k] = v.clone();
        }
        let data = json!({ "id": id, "title": "Lunch", "values": values });
        let kind = super::inbound::MAIL_EVENT;
        self.h
            .send(Envelope::new(kind, "integrations", ORG, "system", 0, data))
            .await;
    }

    async fn form(&self, what: &str, id: &str, values: Value) {
        let kind = format!("marketing.website-leads.{what}");
        let data = json!({ "id": id, "title": "Asha", "values": values });
        self.h
            .send(Envelope::new(&kind, "marketing", ORG, "system", 0, data))
            .await;
    }
}

#[tokio::test]
async fn a_known_persons_email_goes_to_their_leads_log_once() {
    let w = world().await;
    let rows = json!([{ "name": "Ravi", "email": "ravi@blue.in" }, { "name": "Asha", "email": "asha@blue.in" }]);
    let id = w.lead("Blue Cafe", json!({ "contacts": rows })).await;
    // Nearly the same address is somebody else.
    let near = json!([{ "name": "Other", "email": "asha@blue.in.example" }]);
    let other = w.lead("Other Cafe", json!({ "contacts": near })).await;
    let files = json!([{ "name": "menu.pdf", "type": "application/pdf", "size": 9 }]);
    w.mail("m1", json!({ "attachments": files })).await;
    // The same email again, seen by a second mailbox.
    w.mail(
        "m2",
        json!({ "messageId": "<m1@blue.in>", "mailbox": "sales@acme.com" }),
    )
    .await;
    let log = w.log(&id).await;
    assert_eq!(log.len(), 1, "{log:?}");
    assert_eq!(log[0]["status"], "RECEIVED");
    assert_eq!(log[0]["direction"], "INBOUND");
    assert_eq!(log[0]["contactName"], "Asha");
    assert_eq!(log[0]["contactValue"], "asha@blue.in");
    assert_eq!(log[0]["body"], "Can you do 40 lunches?");
    assert_eq!(log[0]["attachments"], json!(["menu.pdf"]));
    assert!(
        log[0]["createdAt"]
            .as_str()
            .unwrap()
            .starts_with("2026-12-10T10")
    );
    assert!(w.log(&other).await.is_empty());
    let view = w
        .ok(Method::GET, &format!("/crm/leads/{id}/view"), None)
        .await;
    assert_eq!(view["counts"]["communications"], 1);

    // Automatic replies, bounces, colleagues, the inbox itself and broken senders leave no trace.
    w.mail("m3", json!({ "automated": true })).await;
    w.mail("m4", json!({ "from": "sam@acme.com" })).await;
    w.mail("m5", json!({ "from": "hello@acme.com" })).await;
    w.mail("m6", json!({ "from": "nobody" })).await;
    // A stranger is no lead until somebody says so.
    w.mail("m7", json!({ "from": "new@else.in" })).await;
    assert_eq!(w.leads().await.len(), 2);
    let all = w.ok(Method::GET, "/crm/comms", None).await;
    assert_eq!(all["total"], 1, "{all}");
    // No message id and a clock ahead of ours.
    w.mail(
        "m8",
        json!({ "messageId": "", "at": "2999-01-01T00:00:00Z" }),
    )
    .await;
    let log = w.log(&id).await;
    assert_eq!(log.len(), 2);
    assert!(!log[0]["createdAt"].as_str().unwrap().starts_with("2999"));
    w.h.send(Envelope::new(
        super::inbound::MAIL_EVENT,
        "integrations",
        ORG,
        "system",
        0,
        json!({ "id": "m9" }),
    ))
    .await;
    w.h.drop().await;
}

#[tokio::test]
async fn a_contacts_email_goes_to_their_companys_lead_and_moves_last_contacted() {
    let w = world().await;
    let contact = |name: &str, email: &str, company: &str| {
        let values = json!({ "name": name, "email": email, "company": company, "lastContacted": "2026-12-01" });
        json!({ "values": values })
    };
    let path = "/m/contacts";
    let asha = w
        .ok(
            Method::POST,
            path,
            Some(contact("Asha Rao", "asha@blue.in", "blue cafe")),
        )
        .await;
    w.ok(
        Method::POST,
        path,
        Some(contact("Zed", "zed@alone.in", "Alone")),
    )
    .await;
    let id = w
        .lead("Lunch deal", json!({ "company": "Blue Cafe" }))
        .await;
    w.mail("m1", json!({ "name": "" })).await;
    let log = w.log(&id).await;
    assert_eq!(log.len(), 1);
    assert_eq!(log[0]["contactName"], "Asha Rao");
    let record = asha["id"]
        .as_str()
        .or(asha["record"]["id"].as_str())
        .unwrap();
    assert_eq!(log[0]["contact"], record);
    let read = |v: Value| {
        let values = if v["values"].is_object() {
            &v["values"]
        } else {
            &v["record"]["values"]
        };
        values["lastContacted"].as_str().unwrap().to_owned()
    };
    let one = format!("{path}/{record}");
    assert_eq!(read(w.ok(Method::GET, &one, None).await), "2026-12-10");
    // An older email does not move it back.
    w.mail("m2", json!({ "at": "2026-11-10T10:00:00Z" })).await;
    assert_eq!(read(w.ok(Method::GET, &one, None).await), "2026-12-10");
    // A contact whose company has no lead: the CRM's log has the email.
    w.mail("m3", json!({ "from": "zed@alone.in" })).await;
    let all = w
        .ok(Method::GET, "/crm/comms?search=zed@alone.in", None)
        .await;
    assert_eq!(all["total"], 1);
    assert_eq!(all["items"][0]["lead"], "");
    assert_eq!(w.leads().await.len(), 1);
    w.h.drop().await;
}

#[tokio::test]
async fn a_stranger_becomes_a_lead_only_for_the_inboxes_chosen() {
    let w = world().await;
    let path = "/crm/settings/incoming-mail";
    w.mail("m1", json!({})).await;
    let v = w.ok(Method::GET, path, None).await;
    assert_eq!(v["leadInboxes"], json!([]));
    assert_eq!(v["inboxes"], json!(["hello@acme.com"]));
    assert_eq!(v["canManage"], true);
    assert!(w.leads().await.is_empty());

    let full = format!("/api/o/{ORG}{path}");
    let body = json!({ "leadInboxes": ["hello@acme.com"], "revision": 0 });
    let (s, _) =
        w.h.call(Method::PUT, &full, Some(body.clone()), Some(&w.member))
            .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (_, seen) = w.h.call(Method::GET, &full, None, Some(&w.member)).await;
    assert_eq!(seen["canManage"], false);
    let (s, e) = w
        .call(
            Method::PUT,
            path,
            Some(json!({ "leadInboxes": ["hello"], "revision": 0 })),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(e["fields"]["leadInboxes"], "hello is no email address");
    let many: Vec<String> = (0..21).map(|i| format!("a{i}@acme.com")).collect();
    let (s, _) = w
        .call(
            Method::PUT,
            path,
            Some(json!({ "leadInboxes": many, "revision": 0 })),
        )
        .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    let twice = json!({ "leadInboxes": [" Hello@Acme.com", "hello@acme.com", ""], "revision": 0 });
    let v = w.ok(Method::PUT, path, Some(twice)).await;
    assert_eq!(v["leadInboxes"], json!(["hello@acme.com"]));
    let (s, _) = w.call(Method::PUT, path, Some(body)).await;
    assert_eq!(s, StatusCode::CONFLICT);

    let args = |inboxes: Value| json!({ "org": ORG, "lead_inboxes": inboxes, "leadInboxes": inboxes, "revision": 1, "reason": "Test", "confirm": true });
    let access = json!({ "keys": [], "connections": [], "settings": [{ "org": ORG, "who": "everyone", "version": 1 }] });
    w.h.send(Envelope::new(
        "mcp.access.snapshot",
        "mcp",
        "",
        "",
        0,
        access,
    ))
    .await;
    let mut member = w.h.mcp_as(ORG, "sam@acme.com", true).await;
    let refused = member.call("crm_save_incoming_mail", args(json!([]))).await;
    assert!(refused.is_err());
    let mut mcp = w.h.mcp().await;
    let saved = mcp
        .call("crm_save_incoming_mail", args(json!(["hello@acme.com"])))
        .await
        .unwrap();
    assert_eq!(saved["revision"], 2);
    let read = mcp
        .call("crm_get_incoming_mail", json!({ "org": ORG }))
        .await
        .unwrap();
    assert_eq!(read["leadInboxes"], json!(["hello@acme.com"]));

    w.mail("m2", json!({ "name": "", "mailbox": "sales@acme.com" }))
        .await;
    assert!(w.leads().await.is_empty(), "another inbox");
    w.mail("m3", json!({ "name": "" })).await;
    w.mail("m4", json!({ "subject": "Again" })).await;
    let leads = w.leads().await;
    assert_eq!(leads.len(), 1, "{leads:?}");
    let values = &leads[0]["values"];
    assert_eq!(values["name"], "asha@blue.in");
    assert_eq!(values["email"], "asha@blue.in");
    assert_eq!(values["leadSource"], "other");
    assert_eq!(w.log(leads[0]["id"].as_str().unwrap()).await.len(), 2);
    w.h.drop().await;
}

#[tokio::test]
async fn a_website_form_becomes_a_lead_without_doubling_one() {
    let w = world().await;
    let sent = json!({ "name": "Asha Rao", "email": "Asha@Blue.in", "phone": "+91 98765 43210", "message": "40 lunches", "campaign": "c1", "campaignName": "Diwali", "page": "/menu" });
    w.form("created", "l1", sent.clone()).await;
    w.form("created", "l1", sent.clone()).await;
    w.form("updated", "l1", sent).await;
    w.form("created", "l2", json!({ "email": "broken" })).await;
    let leads = w.leads().await;
    assert_eq!(leads.len(), 1, "{leads:?}");
    let values = &leads[0]["values"];
    assert_eq!(values["name"], "Asha Rao");
    assert_eq!(values["leadSource"], "website");
    assert_eq!(values["phone"], "+91 98765 43210");
    assert!(values["notes"].as_str().unwrap().contains("40 lunches"));
    let path = format!(
        "/crm/leads/{}/form-responses",
        leads[0]["id"].as_str().unwrap()
    );
    let got = w.ok(Method::GET, &path, None).await;
    assert_eq!(got["responses"].as_array().unwrap().len(), 1);
    assert_eq!(got["responses"][0]["subject"], "Diwali");
    assert_eq!(got["responses"][0]["pageUrl"], "/menu");
    // Somebody with a phone number another lead has, and one that is no phone number: both are kept.
    let same = json!({ "name": "B", "email": "b@blue.in", "phone": "+91 98765 43210", "campaignName": "Diwali" });
    w.form("created", "l3", same).await;
    let odd = json!({ "name": "Chen", "email": "chen@blue.in", "phone": "call me", "campaignName": "Diwali" });
    w.form("created", "l4", odd).await;
    let leads = w.leads().await;
    assert_eq!(leads.len(), 3);
    let with = |email: &str| {
        let l = leads.iter().find(|l| l["values"]["email"] == email);
        l.unwrap()["values"].clone()
    };
    assert_eq!(with("b@blue.in")["name"], "b@blue.in");
    assert_eq!(with("b@blue.in")["phone"], "+91 98765 43210");
    assert!(with("chen@blue.in")["phone"].is_null());
    // Marketing removed the person: what they wrote goes, the lead stays.
    w.form("deleted", "l1", json!({})).await;
    let got = w.ok(Method::GET, &path, None).await;
    assert_eq!(got["responses"], json!([]));
    assert_eq!(w.leads().await.len(), 3);
    w.h.drop().await;
}
