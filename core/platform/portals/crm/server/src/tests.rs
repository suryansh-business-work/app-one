//! The CRM API end to end against MongoDB (`TEST_MONGODB_URI`), with a local DNS-over-HTTPS mock for the email
//! verifier. Owners change settings; members work leads.

use crate::Crm;
use axum::Router;
use axum::extract::Query;
use axum::http::{Method, StatusCode};
use axum::routing::get;
use portal_engine::records::Actor;
use portal_engine::testing::{Harness, member_event, org_event, sso};
use serde_json::{Map, Value, json};
use std::collections::HashMap;
use std::sync::Arc;

const DEFINITION: &str = include_str!("../../portal.json");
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

    async fn seed(&self, module: &str, values: Value) -> String {
        let values: Map<String, Value> = values.as_object().unwrap().clone();
        self.h
            .records
            .create(ORG, module, &values, None, &Actor::person("owner@acme.com"))
            .await
            .unwrap_or_else(|e| panic!("seed {module}: {} {:?}", e.message, e.extra))
            .id
    }
}

/// A DNS-over-HTTPS mock: `acme.com` and `gmail.com` take mail, `nowhere.test` does not exist.
async fn dns() -> String {
    async fn answer(Query(q): Query<HashMap<String, String>>) -> axum::Json<Value> {
        let name = q.get("name").cloned().unwrap_or_default();
        axum::Json(match name.trim_end_matches('.') {
            "acme.com" | "gmail.com" => {
                json!({ "Status": 0, "Answer": [{ "name": name, "type": 15, "data": "10 mx.example." }] })
            }
            "nowhere.test" => json!({ "Status": 3 }),
            _ => json!({ "Status": 0 }),
        })
    }
    let app = Router::new().route("/dns-query", get(answer));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    format!("http://{addr}/dns-query")
}

async fn world() -> World {
    let ext = Crm::new(dns().await);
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

fn lead(name: &str, extra: Value) -> Value {
    let mut v = json!({ "name": name, "leadType": "business", "pipelineStage": "new", "stage": "new", "priority": "medium" });
    v.as_object_mut()
        .unwrap()
        .extend(extra.as_object().unwrap().clone());
    v
}

#[tokio::test]
async fn stages_need_a_manager_and_removed_stages_move_their_leads() {
    let w = world().await;
    let (s, body) = w
        .call(&w.member, Method::GET, "/settings/stages", None)
        .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(body["stages"].as_array().unwrap().len(), 7);
    assert_eq!(body["canManage"], false);

    let id = w
        .seed(
            "leads",
            lead("Blue Cafe", json!({ "pipelineStage": "follow-up" })),
        )
        .await;
    let mut stages: Vec<Value> = body["stages"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|s| s["key"] != "follow-up")
        .cloned()
        .collect();
    let (s, _) = w
        .call(
            &w.member,
            Method::PUT,
            "/settings/stages",
            Some(json!({ "stages": stages, "revision": 0 })),
        )
        .await;
    assert_eq!(s, StatusCode::FORBIDDEN);

    let (s, err) = w
        .call(
            &w.owner,
            Method::PUT,
            "/settings/stages",
            Some(json!({ "stages": stages, "revision": 0 })),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(
        err["error"]
            .as_str()
            .unwrap()
            .starts_with("Pick where the 1 leads"),
        "{err}"
    );

    let (s, saved) = w
        .call(&w.owner, Method::PUT, "/settings/stages", Some(json!({ "stages": stages, "revision": 0, "reassign": { "follow-up": "negotiation" } })))
        .await;
    assert_eq!(s, StatusCode::OK, "{saved}");
    assert_eq!(saved["moved"], 1);
    let moved = w.h.records.get(ORG, "leads", &id).await.unwrap().unwrap();
    assert_eq!(moved.values["pipelineStage"], "negotiation");
    assert_eq!(moved.values["stage"], "qualified");

    // A stale revision is refused.
    stages.pop();
    let (s, _) = w
        .call(
            &w.owner,
            Method::PUT,
            "/settings/stages",
            Some(json!({ "stages": stages, "revision": 0 })),
        )
        .await;
    assert_eq!(s, StatusCode::CONFLICT);
}

#[tokio::test]
async fn moving_a_lead_records_history_and_feeds_the_funnel() {
    let w = world().await;
    let id = w.seed("leads", lead("Blue Cafe", json!({}))).await;
    let (s, _) = w
        .call(
            &w.member,
            Method::POST,
            &format!("/leads/{id}/stage"),
            Some(json!({ "stage": "nowhere" })),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    let (s, moved) = w
        .call(
            &w.member,
            Method::POST,
            &format!("/leads/{id}/stage"),
            Some(json!({ "stage": "converted" })),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{moved}");
    assert_eq!(moved["lead"]["values"]["stage"], "converted");

    let (_, detail) = w
        .call(&w.member, Method::GET, &format!("/leads/{id}"), None)
        .await;
    assert_eq!(detail["history"].as_array().unwrap().len(), 1);
    let (s, f) = w.call(&w.member, Method::GET, "/funnel", None).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(f["funnel"]["totals"]["leads"], 1);

    let (s, board) = w.call(&w.member, Method::GET, "/pipeline", None).await;
    assert_eq!(s, StatusCode::OK);
    let won = board["columns"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["key"] == "converted")
        .unwrap();
    assert_eq!(won["total"], 1);
}

#[tokio::test]
async fn evidence_scores_the_lead_and_a_published_model_rescores() {
    let w = world().await;
    let id = w
        .seed(
            "leads",
            lead("Blue Cafe", json!({ "phone": "+91 98765 43210" })),
        )
        .await;
    for key in ["contact.phone", "contact.email", "contact.decision_maker"] {
        let (s, r) = w
            .call(
                &w.member,
                Method::PUT,
                &format!("/leads/{id}/evidence"),
                Some(json!({ "key": key, "status": "verified", "note": "Called them." })),
            )
            .await;
        if s != StatusCode::OK {
            panic!("evidence {key}: {s} {r}");
        }
    }
    let saved = w.h.records.get(ORG, "leads", &id).await.unwrap().unwrap();
    assert!(saved.values["score"].as_f64().unwrap() >= 30.0);

    let (s, _) = w
        .call(
            &w.member,
            Method::PUT,
            &format!("/leads/{id}/evidence"),
            Some(json!({ "key": "nope", "status": "verified" })),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);

    let (_, models) = w
        .call(&w.owner, Method::GET, "/quality/business", None)
        .await;
    let config = models["published"]["config"].clone();
    let (s, _) = w
        .call(
            &w.member,
            Method::PUT,
            "/quality/business/draft",
            Some(json!({ "config": config })),
        )
        .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, d) = w
        .call(
            &w.owner,
            Method::PUT,
            "/quality/business/draft",
            Some(json!({ "config": config, "changeNote": "Same again" })),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{d}");
    let (s, p) = w
        .call(
            &w.owner,
            Method::POST,
            "/quality/business/publish",
            Some(json!({})),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{p}");
    assert_eq!(p["rescored"], 1);
    assert_eq!(p["published"]["version"], 2);
    let (s, a) = w
        .call(&w.member, Method::GET, "/quality/analytics", None)
        .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(a["totals"]["total"], 1);
}

#[tokio::test]
async fn the_verifier_asks_dns_and_saves_each_check() {
    let w = world().await;
    let (s, r) = w
        .call(
            &w.member,
            Method::POST,
            "/tools/verify",
            Some(json!({ "emails": ["sales@acme.com", "x@nowhere.test", "a@gmial.com", "bad"] })),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    let results = r["results"].as_array().unwrap();
    let status = |e: &str| {
        results
            .iter()
            .find(|x| x["values"]["email"] == e)
            .map(|x| x["values"]["status"].clone())
            .unwrap()
    };
    assert_eq!(status("sales@acme.com"), "risky");
    assert_eq!(status("x@nowhere.test"), "invalid");
    assert_eq!(status("bad"), "invalid");
    let typo = results
        .iter()
        .find(|x| x["values"]["email"] == "a@gmial.com")
        .unwrap();
    assert_eq!(typo["values"]["suggestion"], "a@gmail.com");
    let (s, _) = w
        .call(
            &w.member,
            Method::POST,
            "/tools/verify",
            Some(json!({ "emails": [] })),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn import_skips_duplicates_and_move_changes_the_type() {
    let w = world().await;
    w.seed("leads", lead("Blue Cafe", json!({ "phone": "9876543210" })))
        .await;
    let rows = json!([
        { "name": "Green Studio", "phone": "+91 99887 76655", "leadType": "Partner", "tags": "yoga, art" },
        { "name": "Blue Copy", "phone": "098765 43210" },
        { "company": "No name" },
    ]);
    let (s, r) = w
        .call(
            &w.member,
            Method::POST,
            "/tools/import",
            Some(json!({ "rows": rows })),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(r["inserted"], 1);
    assert_eq!(r["errors"][0]["row"], 3);
    assert!(
        r["errors"][0]["message"]
            .as_str()
            .unwrap()
            .ends_with("Row skipped.")
    );
    assert_eq!(r["errors"][1]["row"], 4);

    let green =
        w.h.records
            .all(
                ORG,
                "leads",
                &json!({ "name": "Green Studio" })
                    .as_object()
                    .unwrap()
                    .clone(),
            )
            .await
            .unwrap();
    assert_eq!(green[0].values["leadType"], "partner");
    let id = green[0].id.clone();
    let (s, m) = w
        .call(
            &w.member,
            Method::POST,
            "/tools/move",
            Some(json!({ "ids": [id, "missing"], "to": "reseller", "reason": "Sells on" })),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{m}");
    assert_eq!(m["moved"], 1);
    assert_eq!(m["failed"], 1);
    let moved = w.h.records.get(ORG, "leads", &id).await.unwrap().unwrap();
    assert_eq!(moved.values["leadType"], "reseller");
    assert!(
        moved.values["notes"]
            .as_str()
            .unwrap()
            .contains("Moved from Partner to Reseller")
    );
    let (s, _) = w
        .call(
            &w.member,
            Method::POST,
            "/tools/move",
            Some(json!({ "ids": [], "to": "reseller" })),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn research_candidates_are_rejected_or_refused_as_duplicates() {
    let w = world().await;
    w.seed(
        "leads",
        lead("Blue Cafe", json!({ "email": "hello@bluecafe.in" })),
    )
    .await;
    let dup = w.seed("lead-research", json!({ "name": "Blue Cafe Again", "leadType": "business", "email": "Hello@BlueCafe.in", "status": "new" })).await;
    let (s, e) = w
        .call(
            &w.member,
            Method::POST,
            &format!("/research/{dup}/promote"),
            Some(json!({})),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(
        e["error"]
            .as_str()
            .unwrap()
            .starts_with("Already in the CRM: Blue Cafe"),
        "{e}"
    );
    let c =
        w.h.records
            .get(ORG, "lead-research", &dup)
            .await
            .unwrap()
            .unwrap();
    assert_eq!(c.values["status"], "duplicate");

    let other = w
        .seed(
            "lead-research",
            json!({ "name": "Red Hall", "leadType": "business", "status": "new" }),
        )
        .await;
    let (s, r) = w
        .call(
            &w.member,
            Method::POST,
            &format!("/research/{other}/reject"),
            Some(json!({ "note": "Closed down" })),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(r["candidate"]["values"]["status"], "rejected");
}

#[tokio::test]
async fn templates_render_and_broadcasts_queue_one_message_per_reachable_lead() {
    let w = world().await;
    w.seed(
        "leads",
        lead(
            "Asha Rao",
            json!({ "email": "asha@acme.com", "city": "Pune" }),
        ),
    )
    .await;
    w.seed("leads", lead("No Mail", json!({}))).await;
    w.seed(
        "leads",
        lead(
            "Quiet",
            json!({ "email": "quiet@acme.com", "doNotContact": true }),
        ),
    )
    .await;

    let (s, r) = w
        .call(&w.member, Method::POST, "/templates/render", Some(json!({ "subject": "Hi {{ first_name }}", "body": "From {{city}} {{ unknown_thing }}", "values": { "first_name": "Asha", "city": "Pune" } })))
        .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(r["subject"], "Hi Asha");
    // An unknown placeholder renders empty, leaving the space before it.
    assert_eq!(r["body"].as_str().map(str::trim_end), Some("From Pune"));
    assert_eq!(r["unknown"], json!(["unknown_thing"]));

    let b = w.seed("broadcasts", json!({ "name": "Hello", "channel": "email", "subject": "Hi {{first_name}}", "message": "Hello from us", "audienceType": "any", "status": "draft" })).await;
    let (s, p) = w
        .call(
            &w.member,
            Method::POST,
            &format!("/broadcasts/{b}/preview"),
            Some(json!({})),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{p}");
    assert_eq!(p["eligible"], 1);
    assert_eq!(p["skipped"]["do-not-contact"], 1);
    assert_eq!(p["skipped"]["no-address"], 1);
    let (s, q) = w
        .call(
            &w.member,
            Method::POST,
            &format!("/broadcasts/{b}/queue"),
            Some(json!({})),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{q}");
    assert_eq!(q["queued"], 1);
    let msgs =
        w.h.records
            .all(ORG, "broadcast-messages", &Map::new())
            .await
            .unwrap();
    assert_eq!(msgs.len(), 1);
    assert_eq!(msgs[0].values["subject"], "Hi Asha");
    let (s, _) = w
        .call(
            &w.member,
            Method::POST,
            &format!("/broadcasts/{b}/queue"),
            Some(json!({})),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    let (s, c) = w
        .call(
            &w.member,
            Method::POST,
            &format!("/broadcasts/{b}/cancel"),
            Some(json!({})),
        )
        .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(c["stopped"], 1);
}

#[tokio::test]
async fn custom_fields_are_checked_on_the_lead() {
    let w = world().await;
    let fields = json!([{ "label": "Seats", "kind": "number", "required": true, "active": true }, { "label": "Vibe", "kind": "select", "options": [{ "value": "calm", "label": "Calm" }], "active": true }]);
    let (s, f) = w
        .call(
            &w.owner,
            Method::PUT,
            "/settings/fields",
            Some(json!({ "fields": fields, "revision": 0 })),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{f}");
    assert_eq!(f["fields"][0]["key"], "seats");
    let id = w.seed("leads", lead("Blue Cafe", json!({}))).await;
    let (s, _) = w
        .call(
            &w.member,
            Method::PUT,
            &format!("/leads/{id}/custom"),
            Some(json!({ "values": { "vibe": "loud" } })),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    let (s, r) = w
        .call(
            &w.member,
            Method::PUT,
            &format!("/leads/{id}/custom"),
            Some(json!({ "values": { "seats": 40, "vibe": "calm" } })),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    let custom: Value =
        serde_json::from_str(r["lead"]["values"]["customFields"].as_str().unwrap()).unwrap();
    assert_eq!(custom["seats"], 40.0);
}
