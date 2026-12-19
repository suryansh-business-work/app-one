//! Webhooks end to end against a server of the test: signed deliveries, retries that wait, giving up, Retry, tests,
//! the logs they leave, the health page and the MCP tools.

use crate::api_tests::lead;
use crate::common::{DELIVERIES, HOOKS};
use crate::hooks::signature;
use crate::net::Net;
use crate::tests::{ORG, World, world, world_with};
use crate::{deliveries, hooks};
use axum::Router;
use axum::extract::State;
use axum::http::{HeaderMap, Method, StatusCode};
use axum::routing::post;
use mongodb::bson::{DateTime, Document, doc};
use portal_engine::events::Envelope;
use portal_engine::records::RecordView;
use serde_json::{Map, Value, json};
use std::sync::{Arc, Mutex};

type Got = Arc<Mutex<Vec<(HeaderMap, String)>>>;
type Says = Arc<Mutex<u16>>;

/// An address that answers with `status` (which may change) and keeps what it got.
struct Target {
    base: String,
    got: Got,
    status: Says,
}

async fn take(
    State((got, status)): State<(Got, Says)>,
    headers: HeaderMap,
    body: String,
) -> (StatusCode, &'static str) {
    got.lock().unwrap().push((headers, body));
    let status = StatusCode::from_u16(*status.lock().unwrap()).unwrap();
    (status, "{\"token\":\"abc\",\"ok\":true}")
}

impl Target {
    async fn start() -> Self {
        let (got, status) = (Got::default(), Says::new(Mutex::new(200)));
        let app = Router::new()
            .route("/hooks", post(take))
            .with_state((got.clone(), status.clone()));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await });
        Self { base, got, status }
    }

    async fn world(&self) -> World {
        let w = world_with(Some(self.base.clone())).await;
        w.h.hear_definitions().await;
        w
    }

    fn says(&self, status: u16) {
        *self.status.lock().unwrap() = status;
    }

    fn calls(&self) -> usize {
        self.got.lock().unwrap().len()
    }

    /// Sends what is due; how many went out.
    async fn run(&self, w: &World) -> usize {
        let net = Net {
            base: Some(self.base.clone()),
        };
        deliveries::run(&w.h.records, &net).await.unwrap()
    }
}

fn form() -> Value {
    json!({ "name": "Order sync", "url": "https://api.example.com/hooks", "events": ["crm.leads.*"] })
}

/// A webhook from before they were signed.
fn old() -> Value {
    json!({ "name": "Old", "url": "https://old.example.com", "events": ["crm.leads.*"], "status": "active" })
}

async fn made(w: &World) -> (String, String) {
    let (s, made) = w
        .call(&w.owner, Method::POST, "/webhooks", Some(form()))
        .await;
    assert_eq!(s, StatusCode::CREATED, "{made}");
    (
        made["webhook"]["id"].as_str().unwrap().to_owned(),
        made["secret"].as_str().unwrap().to_owned(),
    )
}

async fn rows(w: &World) -> Vec<RecordView> {
    let none = Map::new();
    w.h.records.all(ORG, DELIVERIES, &none).await.unwrap()
}

/// Everything that waits is due now, as if the time had passed.
async fn time_passes(w: &World) {
    let set = doc! { "$set": { "due": DateTime::from_millis(0) } };
    let waits = doc! { "due": { "$type": "date" } };
    let rows = w.h.records.coll(DELIVERIES);
    rows.update_many(waits, set).await.unwrap();
}

#[tokio::test]
async fn the_form_is_checked_and_the_secret_is_shown_once() {
    let w = world().await;
    w.h.hear_definitions().await;
    let post =
        async |who: &str, body: Value| w.call(who, Method::POST, "/webhooks", Some(body)).await;
    assert_eq!(post(&w.member, form()).await.0, StatusCode::FORBIDDEN);
    let wrong = json!({ "url": "http://example.com", "events": ["crm.nothing.created"], "status": "failing" });
    let (s, body) = post(&w.owner, wrong).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    for k in ["name", "url", "events", "status"] {
        assert!(body["fields"][k].is_string(), "{k}: {body}");
    }
    let mut own = form();
    own["events"] = json!(["developers.api-keys.created"]);
    let (s, _) = post(&w.owner, own).await;
    assert_eq!(
        s,
        StatusCode::UNPROCESSABLE_ENTITY,
        "never this portal's own events"
    );

    let (id, secret) = made(&w).await;
    assert!(secret.starts_with("whsec_"));
    let path = format!("/m/webhooks/{id}");
    let (_, shown) = w.call(&w.owner, Method::GET, &path, None).await;
    assert!(!shown.to_string().contains(&secret));
    let hint = shown["values"]["secretHint"].as_str().unwrap();
    assert!(secret.ends_with(hint.trim_start_matches("•••• ")));
    assert_eq!(shown["values"]["owner"], "olga@acme.com");

    // Not through the plain record routes.
    let (s, _) = w.call(&w.owner, Method::DELETE, &path, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let own = format!("/webhooks/{id}");
    let stale = json!({ "status": "paused", "version": 1 });
    let (s, body) = w.call(&w.owner, Method::PUT, &own, Some(stale)).await;
    assert_eq!(s, StatusCode::CONFLICT, "{body}");
    let change = json!({ "status": "paused", "events": ["crm.leads.*", "crm.leads.created"] });
    let (s, body) = w.call(&w.owner, Method::PUT, &own, Some(change)).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        body["webhook"]["values"]["events"],
        json!(["crm.leads.*"]),
        "one holds the other"
    );
    let again = format!("{own}/secret");
    let (_, fresh) = w.call(&w.owner, Method::POST, &again, None).await;
    assert_ne!(fresh["secret"], secret.as_str());
    let now = hooks::secret(&w.h.records, ORG, &id).await.unwrap();
    assert_eq!(fresh["secret"], now.unwrap().as_str());

    let other = format!("/api/o/beta/webhooks/{id}");
    let (s, _) = w.h.call(Method::DELETE, &other, None, Some(&w.other)).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (s, _) = w.call(&w.owner, Method::DELETE, &own, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let gone = hooks::secret(&w.h.records, ORG, &id).await.unwrap();
    assert!(gone.is_err());
    w.h.drop().await;
}

#[tokio::test]
async fn an_event_arrives_signed_once_and_leaves_a_log() {
    let target = Target::start().await;
    let w = target.world().await;
    let (id, secret) = made(&w).await;
    for _ in 0..2 {
        w.h.send(lead(ORG, "l1", "created")).await;
    }
    w.h.send(lead("beta", "l2", "created")).await;
    let deal = Envelope::new(
        "crm.deals.created",
        "crm",
        ORG,
        "",
        0,
        json!({ "values": {} }),
    );
    w.h.send(deal).await;
    assert_eq!(target.run(&w).await, 1, "once");
    assert_eq!(target.run(&w).await, 0);

    let (headers, body) = target.got.lock().unwrap()[0].clone();
    let sent: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(sent["type"], "crm.leads.created");
    let values = &sent["data"]["values"];
    assert_eq!(
        values["email"], "asha@example.com",
        "the receiver gets the real one"
    );
    assert!(values.get("nothing-we-know").is_none());
    let seconds = headers["x-dashapp-timestamp"].to_str().unwrap();
    let signed = signature(&secret, seconds.parse().unwrap(), &body);
    assert_eq!(headers["x-dashapp-signature"], signed.as_str());
    assert_eq!(headers["x-dashapp-event-id"], "ev-l1-created");

    let row = &rows(&w).await[0].values;
    assert_eq!(
        (&row["status"], &row["attempts"]),
        (&json!("delivered"), &json!(1))
    );
    assert!(
        row["request"]
            .as_str()
            .unwrap()
            .contains("a•••@example.com")
    );
    assert!(row["response"].as_str().unwrap().contains("[hidden]"));
    let path = format!("/m/webhooks/{id}");
    let (_, hook) = w.call(&w.member, Method::GET, &path, None).await;
    assert!(hook["values"]["lastSuccessAt"].is_string());
    let path = "/m/integration-logs?f.kind=webhook";
    let (_, log) = w.call(&w.member, Method::GET, path, None).await;
    assert_eq!(log["total"], 1, "{log}");
    assert_eq!(log["items"][0]["values"]["status"], "success");
    w.h.drop().await;
}

#[tokio::test]
async fn a_delivery_that_fails_is_tried_again_then_given_up_then_retried() {
    let target = Target::start().await;
    let w = target.world().await;
    let (id, _) = made(&w).await;
    target.says(503);
    w.h.send(lead(ORG, "l1", "created")).await;
    target.run(&w).await;
    let row = rows(&w).await[0].clone();
    assert_eq!(row.values["status"], "retrying");
    assert_eq!(row.values["statusCode"], 503);
    assert!(row.values["nextAttemptAt"].is_string());
    assert_eq!(target.run(&w).await, 0, "it waits");
    let retry = format!("/deliveries/{}/retry", row.id);
    let (s, _) = w.call(&w.owner, Method::POST, &retry, None).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "only what was given up");
    for _ in 1..deliveries::TRIES {
        time_passes(&w).await;
        target.run(&w).await;
    }
    let tries = usize::try_from(deliveries::TRIES).unwrap();
    assert_eq!(target.calls(), tries);
    assert_eq!(rows(&w).await[0].values["status"], "dead");
    time_passes(&w).await;
    assert_eq!(target.run(&w).await, 0, "given up");
    let hook = async || hooks::find(&w.h.records, ORG, &id).await.unwrap().values;
    assert_eq!(hook().await["status"], "failing");
    assert_eq!(hook().await["lastError"], "api.example.com answered 503.");
    let (_, health) = w.call(&w.member, Method::GET, "/health", None).await;
    assert_eq!(health["backlog"]["dead"], 1);
    assert_eq!(health["webhooks"][0]["state"], "failing");

    target.says(200);
    let (s, _) = w.call(&w.member, Method::POST, &retry, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let none = "/deliveries/none/retry";
    let (s, _) = w.call(&w.owner, Method::POST, none, None).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (s, body) = w.call(&w.owner, Method::POST, &retry, None).await;
    assert_eq!(s, StatusCode::OK, "{body}");
    target.run(&w).await;
    assert_eq!(rows(&w).await[0].values["status"], "delivered");
    let well = hook().await;
    assert_eq!(
        (&well["status"], &well["failures"]),
        (&json!("active"), &json!(0))
    );
    w.h.drop().await;
}

#[tokio::test]
async fn paused_deleted_and_secretless_webhooks_get_nothing() {
    let target = Target::start().await;
    let w = target.world().await;
    w.seed(HOOKS, old()).await;
    let (id, _) = made(&w).await;
    w.h.send(lead(ORG, "l1", "created")).await;
    assert_eq!(rows(&w).await.len(), 1, "the one without a secret has none");
    let own = format!("/webhooks/{id}");
    let set = async |status: &str| {
        let body = json!({ "status": status });
        w.call(&w.owner, Method::PUT, &own, Some(body)).await
    };
    set("paused").await;
    w.h.send(lead(ORG, "l2", "created")).await;
    target.run(&w).await;
    let all = rows(&w).await;
    assert_eq!(all.len(), 1, "nothing is queued while it is paused");
    assert_eq!(all[0].values["error"], "The webhook is paused.");
    set("active").await;
    w.h.send(lead(ORG, "l3", "created")).await;
    w.call(&w.owner, Method::DELETE, &own, None).await;
    target.run(&w).await;
    let all = rows(&w).await;
    assert!(all.iter().all(|r| r.values["status"] == "dead"));
    assert_eq!(target.calls(), 0);
    w.h.drop().await;
}

#[tokio::test]
async fn a_test_goes_out_at_once_and_is_not_tried_again() {
    let target = Target::start().await;
    let w = target.world().await;
    let (id, _) = made(&w).await;
    let path = format!("/webhooks/{id}/test");
    let (s, _) = w.call(&w.member, Method::POST, &path, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, done) = w.call(&w.owner, Method::POST, &path, None).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        (&done["ok"], &done["statusCode"]),
        (&json!(true), &json!(200))
    );
    target.says(302);
    let (_, done) = w.call(&w.owner, Method::POST, &path, None).await;
    assert_eq!(done["ok"], false);
    let why = done["error"].as_str().unwrap();
    assert!(why.contains("Redirects"), "{done}");
    let all = rows(&w).await;
    let failed = all.iter().find(|r| r.values["statusCode"] == 302).unwrap();
    assert_eq!(failed.values["status"], "dead");
    let old = w.seed(HOOKS, old()).await;
    let path = format!("/webhooks/{old}/test");
    let (s, body) = w.call(&w.owner, Method::POST, &path, None).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    assert!(body["error"].as_str().unwrap().contains("secret"));
    w.h.drop().await;
}

#[tokio::test]
async fn webhooks_are_run_through_the_api_too() {
    let target = Target::start().await;
    let w = target.world().await;
    let ops = json!({ "name": "Ops", "scopes": ["webhooks"] });
    let (_, key) = w.make_key(ops).await;
    let api = async |m: &str, p: &str, b: Option<Value>| w.api(m, p, Some(&key), b).await;
    let (s, _, made) = api("POST", "/webhooks", Some(form())).await;
    assert_eq!(s, StatusCode::CREATED, "{made}");
    let id = made["webhook"]["id"].as_str().unwrap();
    // The secret reached the caller, never the log.
    let secret = made["secret"].as_str().unwrap();
    assert!(!w.requests().await[0].to_string().contains(secret));
    let own = format!("/webhooks/{id}");
    let (s, _, body) = api("POST", &own, Some(json!({ "nope": 1 }))).await;
    assert_eq!(
        (s, &body["code"]),
        (StatusCode::BAD_REQUEST, &json!("bad_request"))
    );
    let (_, _, body) = api("POST", &own, Some(json!({ "name": "Renamed" }))).await;
    assert_eq!(body["name"], "Renamed");
    let (_, _, list) = api("GET", "/webhooks", None).await;
    assert_eq!(list["items"][0]["id"], id);
    let (s, _, sent) = api("POST", &format!("{own}/test"), None).await;
    assert_eq!((s, &sent["ok"]), (StatusCode::OK, &json!(true)));
    let find = format!("/webhook-deliveries?webhook={id}&status=delivered");
    let (_, _, list) = api("GET", &find, None).await;
    assert_eq!(list["total"], 1);
    let (s, ..) = api("POST", "/webhook-deliveries/none/retry", None).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (_, _, gone) = api("DELETE", &own, None).await;
    assert_eq!(gone["deleted"], id);
    let (s, ..) = api("DELETE", &own, None).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    w.h.drop().await;
}

#[tokio::test]
async fn the_integration_log_hears_ai_apps_messages_and_forms() {
    let w = world().await;
    let told = async |kind: &str, id: &str, values: Value| {
        let source = kind.split('.').next().unwrap();
        let data = json!({ "id": id, "title": "x", "values": values });
        let ev = Envelope::new(kind, source, ORG, "olga@acme.com", 0, data);
        w.h.send(ev).await;
    };
    let call = json!({ "tool": "list_leads", "kind": "read", "ok": false, "error": "No olga@acme.com", "ms": 12,
        "client": "Claude" });
    told("crm.mcp-calls.created", "c1", call).await;
    let mail = |status: &str| {
        json!({ "channel": "email", "recipient": "asha@example.com", "status": status, "provider": "smtp",
            "attempts": 2 })
    };
    told("integrations.deliveries.created", "d1", mail("retrying")).await;
    told("integrations.deliveries.updated", "d1", mail("sent")).await;
    let sent = json!({ "name": "Asha", "formType": "contact" });
    told("website.submissions.created", "s1", sent).await;
    told("crm.leads.created", "l1", json!({ "name": "Asha" })).await;
    let path = "/m/integration-logs?pageSize=100";
    let (_, page) = w.call(&w.owner, Method::GET, path, None).await;
    assert_eq!(page["total"], 3, "{page}");
    let of = |kind: &str| {
        let items = page["items"].as_array().unwrap();
        let row = items.iter().find(|r| r["values"]["kind"] == kind);
        row.unwrap()["values"].clone()
    };
    assert_eq!(of("mcp-tool")["error"], "No o•••@acme.com");
    let email = of("email");
    assert_eq!(
        (&email["status"], &email["retryCount"]),
        (&json!("success"), &json!(1))
    );
    assert!(!page.to_string().contains("asha@example.com"));
    assert_eq!(of("website-form")["origin"], "website");
    let (_, health) = w.call(&w.member, Method::GET, "/health", None).await;
    let state = |id: &str| {
        let all = health["channels"].as_array().unwrap();
        all.iter().find(|c| c["id"] == id).unwrap()["state"].clone()
    };
    for (id, is) in [
        ("api", "off"),
        ("mcp", "warning"),
        ("email", "ok"),
        ("messages", "idle"),
        ("website", "ok"),
    ] {
        assert_eq!(state(id), is, "{id}");
    }
    w.h.drop().await;
}

#[tokio::test]
async fn the_setup_checks_say_what_to_put_right() {
    let w = world_with(Some("http://127.0.0.1:9".into())).await;
    let run = async || {
        let path = "/health/checks";
        w.call(&w.owner, Method::POST, path, None).await.1
    };
    let has = |v: &Value, name: &str, result: &str| {
        let all = v["checks"].as_array().unwrap();
        let found = all
            .iter()
            .any(|c| c["name"] == name && c["result"] == result);
        assert!(found, "{name} {result}: {v}");
    };
    let empty = run().await;
    has(&empty, "Event list", "fail");
    has(&empty, "A working key", "warn");
    w.h.hear_definitions().await;
    made(&w).await;
    w.seed(HOOKS, old()).await;
    let resting =
        json!({ "name": "Resting", "url": "https://old.example.com", "status": "paused" });
    w.seed(HOOKS, resting).await;
    for (name, status) in [("Keyless", "active"), ("Asleep", "suspended")] {
        let client = json!({ "name": name, "environment": "sandbox", "status": status });
        w.seed("api-clients", client).await;
    }
    let tomorrow = portal_engine::calendar::add_days(&crate::common::today(), 1);
    for key in [
        json!({ "name": "Ends soon", "expiresOn": tomorrow }),
        json!({ "name": "Strong", "scopes": ["webhooks"] }),
        json!({ "name": "Fine" }),
    ] {
        w.make_key(key).await;
    }
    for (name, set) in [
        ("Gone", doc! { "values.expiresOn": "2001-01-01" }),
        ("Legacy", doc! { "values.scopes": ["admin"] }),
    ] {
        let (id, _) = w.make_key(json!({ "name": name })).await;
        let keys = w.h.records.coll("api-keys");
        let set = doc! { "$set": set };
        keys.update_one(doc! { "_id": id }, set).await.unwrap();
    }
    let all = run().await;
    for (name, result) in [
        ("Event list", "pass"),
        ("Order sync", "warn"),
        ("Old", "fail"),
        ("Resting", "warn"),
        ("Keyless", "fail"),
        ("Asleep", "warn"),
        ("Ends soon", "warn"),
        ("Strong", "warn"),
        ("Fine", "pass"),
        ("Gone", "fail"),
        ("Legacy", "warn"),
    ] {
        has(&all, name, result);
    }
    assert_eq!(all["fail"], 3);
    let (s, _) = w
        .call(&w.member, Method::POST, "/health/checks", None)
        .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    w.h.drop().await;
}

#[tokio::test]
async fn ai_apps_manage_it_and_never_see_a_secret() {
    let target = Target::start().await;
    let w = target.world().await;
    let (hook, hook_secret) = made(&w).await;
    let (key, raw) = w.make_key(json!({ "name": "CI" })).await;
    let mut mcp = w.h.mcp_as(ORG, "olga@acme.com", true).await;
    let why = "Checking the setup";
    let pause =
        json!({ "id": hook, "change": { "status": "paused" }, "reason": why, "confirm": true });
    for (tool, mut args) in [
        ("list_api_keys", json!({})),
        ("list_api_clients", json!({})),
        ("list_webhooks", json!({})),
        ("list_webhook_events", json!({ "portal": "crm" })),
        ("list_webhook_deliveries", json!({ "webhook": hook })),
        ("get_api_reference", json!({})),
        ("get_connection_health", json!({})),
        ("run_setup_checks", json!({})),
        ("api_request_figures", json!({})),
        (
            "test_api_endpoint",
            json!({ "id": "whoami", "reason": why }),
        ),
        ("run_safe_api_tests", json!({ "reason": why })),
        (
            "test_webhook",
            json!({ "id": hook, "reason": why, "confirm": true }),
        ),
        ("change_webhook", pause),
    ] {
        args["org"] = json!(ORG);
        let said = mcp.call(tool, args).await;
        let said = said.unwrap_or_else(|e| panic!("{tool}: {e}")).to_string();
        assert!(
            !said.contains(&raw) && !said.contains(&hook_secret),
            "{tool}"
        );
    }
    let mut end = json!({ "org": ORG, "id": key, "reason": why });
    let first = mcp.call("revoke_api_key", end.clone()).await;
    assert!(first.is_err(), "it asks first");
    end["confirm"] = json!(true);
    let gone = mcp.call("revoke_api_key", end).await.unwrap();
    assert_eq!(gone["status"], "revoked");
    let client = json!({ "name": "P", "environment": "sandbox", "status": "active" });
    let client = w.seed("api-clients", client).await;
    let set =
        json!({ "org": ORG, "id": client, "status": "suspended", "reason": why, "confirm": true });
    let set = mcp.call("set_api_client_status", set).await.unwrap();
    assert_eq!(set["status"], "suspended");
    let row = rows(&w).await[0].id.clone();
    let again = json!({ "org": ORG, "id": row, "reason": why, "confirm": true });
    let again = mcp.call("retry_webhook_delivery", again).await;
    assert!(again.is_err(), "it arrived");
    // A plain member's app does not manage keys, also where everyone may use AI apps.
    let all = json!({ "keys": [], "connections": [], "settings": [{ "org": ORG, "who": "everyone", "version": 1 }] });
    w.h.send(Envelope::new(
        "mcp.access.snapshot",
        "mcp",
        "platform",
        "system",
        0,
        all,
    ))
    .await;
    let mut member = w.h.mcp_as(ORG, "max@acme.com", true).await;
    let list = member.call("list_api_keys", json!({ "org": ORG })).await;
    assert!(list.is_err());
    w.h.drop().await;
}

#[tokio::test]
async fn the_schedule_sends_what_is_due_and_old_rows_go_by_themselves() {
    let target = Target::start().await;
    let w = target.world().await;
    made(&w).await;
    w.h.send(lead(ORG, "l1", "updated")).await;
    let ran = w.h.run_schedules().await;
    assert!(ran.iter().any(|s| s == "developers.deliveries"), "{ran:?}");
    assert_eq!(target.calls(), 1);
    for module in ["api-requests", "integration-logs", DELIVERIES] {
        let rows = w.h.records.db.collection::<Document>(module);
        let mut found = rows.list_indexes().await.unwrap();
        let mut kept = false;
        while found.advance().await.unwrap() {
            let index = found.deserialize_current().unwrap();
            let long = index.options.and_then(|o| o.expire_after);
            kept |= long == Some(crate::common::KEEP_LOGS);
        }
        assert!(kept, "{module}");
    }
    w.h.drop().await;
}
