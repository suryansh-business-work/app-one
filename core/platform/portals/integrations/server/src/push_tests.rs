//! Notifications to the devices Marketing tells of: Firebase, browsers, devices that are gone, and another try.

use crate::inbound_tests::{harness_with, sent};
use crate::mock_tests::{answer, mock_live, ok};
use crate::{Integrations, sends, store};
use axum::http::StatusCode;
use mongodb::bson::{DateTime, Document, doc};
use portal_engine::events::Envelope;
use portal_engine::testing::Harness;
use serde_json::{Value, json};

const FCM: &str = "/v1/projects/acme/messages:send";
/// RFC 8291, appendix A.
const VAPID: (&str, &str) = (
    "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
    "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
);

async fn add(h: &Harness, provider: &str, values: Value) -> String {
    let body = json!({ "provider": provider, "name": provider, "values": values });
    let (s, c) = h.post("/api/o/demo/connections", body).await;
    assert_eq!(s, StatusCode::CREATED, "{c}");
    c["id"].as_str().unwrap().to_owned()
}

async fn test(h: &Harness, id: &str) -> Value {
    h.post(&format!("/api/o/demo/connections/{id}/test"), json!({}))
        .await
        .1
}

/// A Firebase connection that signed in already.
async fn firebase(h: &Harness, ext: &Integrations) -> String {
    let account = json!({ "type": "service_account", "project_id": "acme", "client_email": "a@acme.example",
        "private_key": "x", "private_key_id": "k1" });
    let id = add(
        h,
        "fcm",
        json!({ "service_account_json": account.to_string() }),
    )
    .await;
    let d = store::coll(&h.records.db)
        .find_one(doc! { "_id": &id })
        .await
        .unwrap()
        .unwrap();
    let mut c = store::open(&ext.vault, &d).unwrap();
    for (k, v) in [
        ("fcm_token", json!("ya29")),
        ("fcm_until", json!(9_999_999_999_u64)),
        ("fcm_key", json!("k1")),
    ] {
        c.secrets.insert(k.into(), v);
    }
    store::save_secrets(&h.records.db, &ext.vault, &c)
        .await
        .unwrap();
    let t = test(h, &id).await;
    assert_eq!(t["ok"], true, "{t}");
    id
}

fn device(action: &str, id: &str, person: &str, token: &str) -> Envelope {
    Envelope::new(
        &format!("marketing.push-devices.{action}"),
        "marketing",
        "demo",
        "marketing@events",
        0,
        json!({ "id": id, "title": "Device", "changed": [], "source": null,
            "values": { "person": person, "token": token, "platform": "android" } }),
    )
}

fn note(id: &str, person: &str) -> Envelope {
    Envelope::new(
        "marketing.customer-notifications.created",
        "marketing",
        "demo",
        "marketing@events",
        0,
        json!({ "id": id, "title": "Sale", "changed": [], "source": null, "values": {
            "person": person, "title": "Sale", "body": "Half price", "link": "https://acme.example/sale" } }),
    )
}

async fn delivery(h: &Harness, id: &str, until: &str) -> Value {
    let source = format!("marketing.customer-notifications:{id}");
    for _ in 0..1200 {
        let d = h
            .records
            .find_by_source("demo", "deliveries", &source)
            .await
            .unwrap();
        if let Some(d) = d
            && d.values["status"] == json!(until)
        {
            return json!(d.values);
        }
        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
    }
    panic!("{id} never became {until}");
}

fn claims(h: &Harness) -> mongodb::Collection<Document> {
    h.records.db.collection("_sends")
}

async fn asked(h: &Harness, id: &str) -> u64 {
    claims(h)
        .count_documents(doc! { "source": format!("marketing.customer-notifications:{id}") })
        .await
        .unwrap()
}

#[tokio::test]
async fn a_notification_reaches_the_customers_devices() {
    let took = ok(json!({ "name": "projects/acme/messages/1" }));
    let (ctx, seen, replies) = mock_live(vec![(FCM, took)]).await;
    let (h, ext) = harness_with(ctx).await;
    let id = firebase(&h, &ext).await;
    let check = seen.lock().unwrap().last().unwrap().json();
    assert_eq!(check["validate_only"], true, "a test is sent to nobody");
    h.send(device("created", "d1", "Asha@example.com", "token-1"))
        .await;
    h.send(device("updated", "d2", "asha@example.com", "token-2"))
        .await;
    h.send(device("created", "d3", "other@example.com", "token-3"))
        .await;
    let devices = h.records.db.collection::<Document>("_push_devices");
    let kept = devices
        .find_one(doc! { "device": "d1" })
        .await
        .unwrap()
        .unwrap();
    assert!(
        !format!("{kept:?}").contains("token-1"),
        "tokens are sealed"
    );
    h.send(note("n1", "asha@example.com")).await;
    let d = delivery(&h, "n1", "sent").await;
    assert_eq!(
        (
            &d["channel"],
            &d["requestedBy"],
            &d["connectionId"],
            &d["summary"]
        ),
        (
            &json!("push"),
            &json!("Marketing"),
            &json!(id),
            &json!("Sale")
        )
    );
    {
        let seen = seen.lock().unwrap();
        let sent: Vec<Value> = seen
            .iter()
            .skip(1)
            .map(|s| s.json()["message"].clone())
            .collect();
        let mut tokens: Vec<&str> = sent.iter().map(|m| m["token"].as_str().unwrap()).collect();
        tokens.sort_unstable();
        assert_eq!(tokens, ["token-1", "token-2"]);
        let m = &sent[0];
        assert_eq!(
            m["notification"],
            json!({ "title": "Sale", "body": "Half price" })
        );
        assert_eq!(
            m["data"],
            json!({ "id": "n1", "link": "https://acme.example/sale", "actions": "" })
        );
        assert_eq!(
            m["webpush"]["fcm_options"]["link"],
            "https://acme.example/sale"
        );
        assert_eq!(seen.last().unwrap().auth, "Bearer ya29");
    }

    // Nobody's devices: nothing at all.
    h.send(note("n2", "nobody@example.com")).await;
    assert_eq!(asked(&h, "n2").await, 0);

    // Signed out on d2, and d1's app was removed.
    h.send(device("updated", "d2", "", "token-2")).await;
    let gone = json!({ "error": { "status": "NOT_FOUND", "message": "Requested entity was not found.",
        "details": [{ "errorCode": "UNREGISTERED" }] } });
    answer(&replies, FCM, (404, gone, vec![]));
    h.send(note("n3", "asha@example.com")).await;
    let d = delivery(&h, "n3", "failed").await;
    assert!(d["error"].as_str().unwrap().contains("not found"), "{d}");
    let told = sent(&h, "integrations.push-tokens.expired").await;
    assert_eq!(told.len(), 1);
    assert_eq!(told[0]["data"]["source"], "marketing.push-devices:d1");
    assert_eq!(told[0]["data"]["values"]["device"], "d1");
    h.send(note("n4", "asha@example.com")).await;
    assert_eq!(asked(&h, "n4").await, 0);
    h.send(device("deleted", "d3", "", "")).await;
    assert_eq!(devices.count_documents(doc! {}).await.unwrap(), 0);
    h.drop().await;
}

#[tokio::test]
async fn devices_left_over_get_it_later() {
    let (ctx, seen, replies) = mock_live(vec![(FCM, ok(json!({ "name": "m1" })))]).await;
    let (h, ext) = harness_with(ctx).await;
    firebase(&h, &ext).await;
    h.send(device("created", "d1", "asha@example.com", "token-1"))
        .await;
    let busy = json!({ "error": { "status": "RESOURCE_EXHAUSTED", "message": "Quota" } });
    answer(&replies, FCM, (429, busy, vec![("retry-after", "30")]));
    h.send(note("n1", "asha@example.com")).await;
    let d = delivery(&h, "n1", "retrying").await;
    assert_eq!(d["attempts"], 1, "{d}");
    answer(&replies, FCM, ok(json!({ "name": "m1" })));
    let now = DateTime::from_millis(0);
    claims(&h)
        .update_many(doc! {}, doc! { "$set": { "nextAt": now } })
        .await
        .unwrap();
    sends::sweep(&ext, &h.records).await.unwrap();
    let d = delivery(&h, "n1", "sent").await;
    assert_eq!((&d["attempts"], &d["reference"]), (&json!(2), &json!("m1")));
    assert_eq!(seen.lock().unwrap().len(), 3);
    h.drop().await;
}

#[tokio::test]
async fn a_browser_is_told_to_look() {
    const AT: &str = "/fcm/send/abc";
    let took = (
        201,
        Value::Null,
        vec![("location", "https://fcm.googleapis.com/m/9")],
    );
    let (ctx, seen, replies) = mock_live(vec![(AT, took)]).await;
    let (h, _) = harness_with(ctx).await;
    let keys =
        json!({ "public_key": VAPID.0, "private_key": VAPID.1, "contact": "mailto:a@example.com" });
    let id = add(&h, "web-push", keys).await;
    let t = test(&h, &id).await;
    assert_eq!(t["ok"], true, "{t}");
    let browser = |host: &str| {
        json!({ "endpoint": format!("https://{host}{AT}"), "keys": { "p256dh": "x", "auth": "y" } })
            .to_string()
    };
    let real = browser("fcm.googleapis.com");
    h.send(device("created", "b1", "asha@example.com", &real))
        .await;
    h.send(note("n1", "asha@example.com")).await;
    let d = delivery(&h, "n1", "sent").await;
    assert_eq!(
        (&d["reference"], &d["provider"]),
        (&json!("9"), &json!("Web push"))
    );
    {
        let seen = seen.lock().unwrap();
        let s = &seen[0];
        assert!(s.auth.starts_with("vapid t=ey"), "{}", s.auth);
        assert!(s.auth.ends_with(&format!("k={}", VAPID.0)), "{}", s.auth);
        assert_eq!((s.header("ttl"), s.body.as_str()), ("86400", ""));
    }
    // A test send to a subscription the person pastes; only known push services are asked.
    let path = format!("/api/o/demo/connections/{id}/send");
    let send = async |to: &str| {
        h.post(&path, json!({ "to": to, "title": "Hi", "body": "Test" }))
            .await
            .1
    };
    assert_eq!(send(&real).await["ok"], true);
    let v = send(&browser("169.254.169.254")).await;
    assert_eq!(v["ok"], false, "{v}");
    assert_eq!(seen.lock().unwrap().len(), 2);
    answer(&replies, AT, (400, json!("bad key"), vec![]));
    let v = send(&real).await;
    assert!(v.to_string().contains("answered 400"), "{v}");
    answer(&replies, AT, (410, Value::Null, vec![]));
    h.send(note("n2", "asha@example.com")).await;
    delivery(&h, "n2", "failed").await;
    assert_eq!(sent(&h, "integrations.push-tokens.expired").await.len(), 1);
    h.drop().await;
}
