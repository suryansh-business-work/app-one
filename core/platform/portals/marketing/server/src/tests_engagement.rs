//! Push devices and the customer notification centre, from the team's side and from a customer app's.

use crate::engagement::{DEVICES, INBOX, person_signature, run};
use crate::tests::{BROWSER, ORG, World, world};
use crate::util::{DAY_MS, instant, now_ms};
use axum::body::Body;
use axum::http::{Method, Request, StatusCode};
use http_body_util::BodyExt;
use serde_json::{Map, Value, json};
use tower::ServiceExt;

const TOKEN: &str = "fcm-token-0123456789-abcdef";

impl World {
    /// A call from a customer's browser on another site: no session, no portal header.
    pub async fn app(&self, path: &str, body: Value) -> (StatusCode, Value) {
        let req = Request::builder()
            .method(Method::POST)
            .uri(format!("/api/p/{path}"))
            .header("content-type", "application/json")
            .header("origin", "https://shop.example.com")
            .header("user-agent", BROWSER)
            .body(Body::from(body.to_string()))
            .unwrap();
        let res = self.h.app.clone().oneshot(req).await.unwrap();
        let status = res.status();
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        (
            status,
            serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        )
    }

    async fn inbox(&self, email: &str, signature: &str) -> (StatusCode, Value) {
        let (s, _, b) = self
            .public(
                &format!("/api/p/{ORG}/inbox?email={email}&signature={signature}"),
                &[],
            )
            .await;
        (s, serde_json::from_str(&b).unwrap_or(Value::Null))
    }

    pub async fn rows(&self, module: &str) -> Vec<Map<String, Value>> {
        self.h
            .records
            .all(ORG, module, &Map::new())
            .await
            .unwrap()
            .into_iter()
            .map(|r| r.values)
            .collect()
    }

    pub async fn key(&self) -> String {
        let (s, v) = self
            .call(&self.owner, Method::GET, "/engagement/app-key", None)
            .await;
        assert_eq!(s, StatusCode::OK);
        v["key"].as_str().unwrap().to_owned()
    }
}

#[tokio::test]
async fn devices_register_belong_to_a_signed_customer_and_leave() {
    let w = world().await;
    let asha = w
        .seed(
            "contacts",
            json!({ "name": "Asha", "email": "Asha@example.com" }),
        )
        .await;
    let devices = format!("{ORG}/devices");
    for (body, status) in [
        (
            json!({ "platform": "tv", "token": TOKEN }),
            StatusCode::BAD_REQUEST,
        ),
        (
            json!({ "platform": "web", "token": "x" }),
            StatusCode::BAD_REQUEST,
        ),
        (
            json!({ "platform": "web", "token": TOKEN, "email": "asha@example.com", "signature": "made up" }),
            StatusCode::FORBIDDEN,
        ),
    ] {
        let (s, v) = w.app(&devices, body).await;
        assert_eq!(s, status, "{v}");
    }
    let (s, _) = w
        .app(
            "nowhere/devices",
            json!({ "platform": "web", "token": TOKEN }),
        )
        .await;
    assert_eq!(s, StatusCode::NOT_FOUND);

    // Nobody's at first, then Asha's: the same device, not a second one.
    let (s, first) = w
        .app(&devices, json!({ "platform": "web", "token": TOKEN }))
        .await;
    assert_eq!(s, StatusCode::OK, "{first}");
    assert_eq!(w.rows(DEVICES).await[0]["person"], Value::Null);
    let key = w.key().await;
    let sig = person_signature(&key, "asha@example.com");
    let (_, again) = w
        .app(&devices, json!({ "platform": "web", "token": TOKEN, "app": "Shop", "email": "asha@example.com", "signature": sig }))
        .await;
    assert_eq!(first["id"], again["id"]);
    let rows = w.rows(DEVICES).await;
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0]["person"], "asha@example.com");
    assert_eq!(rows[0]["contact"], asha);
    assert_eq!(rows[0]["app"], "Shop");
    for (platform, token) in [("ios", "a"), ("android", "b")] {
        let (s, _) = w
            .app(
                &devices,
                json!({ "platform": platform, "token": token.repeat(40) }),
            )
            .await;
        assert_eq!(s, StatusCode::OK);
    }
    let (s, sum) = w
        .call(&w.member, Method::GET, "/engagement/summary", None)
        .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!((&sum["devices"], &sum["people"]), (&json!(3), &json!(1)));

    // Signing out removes it; the team can remove one too.
    for token in [TOKEN, "never-registered-token"] {
        let (s, _) = w
            .app(&format!("{ORG}/devices/remove"), json!({ "token": token }))
            .await;
        assert_eq!(s, StatusCode::OK);
    }
    assert_eq!(w.rows(DEVICES).await.len(), 2);
    let left =
        w.h.records
            .all(ORG, DEVICES, &Map::new())
            .await
            .unwrap()
            .remove(0)
            .id;
    let path = format!("/engagement/devices/{left}/remove");
    for status in [StatusCode::OK, StatusCode::NOT_FOUND] {
        let (s, _) = w.call(&w.member, Method::POST, &path, None).await;
        assert_eq!(s, status);
    }
    w.h.drop().await;
}

#[tokio::test]
async fn customers_read_and_answer_their_notifications() {
    let w = world().await;
    w.seed(
        "contacts",
        json!({ "name": "Asha", "email": "asha@example.com" }),
    )
    .await;
    w.seed(
        "contacts",
        json!({ "name": "Quiet", "email": "quiet@example.com", "optedOut": ["notification"] }),
    )
    .await;
    let note = json!({
        "to": ["Asha@example.com", "quiet@example.com", "new@example.com"], "title": "New time for your visit", "body": "Is 5 pm fine?", "link": "/visits/1",
        "actions": [{ "id": "accept", "label": "Yes" }, { "id": "reject", "label": "No" }],
    });
    let (s, r) = w
        .call(&w.member, Method::POST, "/engagement/notify", Some(note))
        .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(r["sent"], json!(["asha@example.com", "new@example.com"]));
    assert_eq!(r["leftOut"], json!(["quiet@example.com"]));
    let many: Vec<String> = (0..101).map(|n| format!("a{n}@example.com")).collect();
    for (to, title) in [
        (json!([]), "Hello"),
        (json!(["nope"]), "Hello"),
        (json!(many), "Hello"),
        (json!(["a@example.com"]), "x"),
    ] {
        let (s, _) = w
            .call(
                &w.member,
                Method::POST,
                "/engagement/notify",
                Some(json!({ "to": to, "title": title })),
            )
            .await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    }

    let (s, _) = w
        .call(&w.member, Method::GET, "/engagement/app-key", None)
        .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let key = w.key().await;
    let sig = person_signature(&key, "asha@example.com");
    let (s, _) = w.inbox("new@example.com", &sig).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, box_) = w.inbox("asha@example.com", &sig).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!((&box_["unread"], &box_["total"]), (&json!(1), &json!(1)));
    let item = &box_["items"][0];
    assert_eq!(item["actions"][1]["label"], "No");
    let id = item["id"].as_str().unwrap().to_owned();

    let who = |more: Value| {
        let mut b = json!({ "email": "asha@example.com", "signature": sig });
        for (k, v) in more.as_object().unwrap() {
            b[k] = v.clone();
        }
        b
    };
    let read = format!("{ORG}/inbox/read");
    let (_, none) = w.app(&read, who(json!({ "ids": ["other"] }))).await;
    assert_eq!(none["read"], 0);
    let (_, one) = w.app(&read, who(json!({}))).await;
    assert_eq!(one["read"], 1);
    let act = format!("{ORG}/inbox/{id}/act");
    let other = json!({ "email": "new@example.com", "signature": person_signature(&key, "new@example.com"), "action": "accept" });
    for (body, status) in [
        (other, StatusCode::NOT_FOUND),
        (
            who(json!({ "action": "dance" })),
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
        (who(json!({ "action": "accept" })), StatusCode::OK),
        (who(json!({ "action": "reject" })), StatusCode::CONFLICT),
    ] {
        let (s, v) = w.app(&act, body).await;
        assert_eq!(s, status, "{v}");
    }
    let mine = w
        .rows(INBOX)
        .await
        .into_iter()
        .find(|r| r["person"] == "asha@example.com")
        .unwrap();
    assert_eq!(
        (&mine["status"], &mine["action"]),
        (&json!("acted"), &json!("accept"))
    );
    let (_, sum) = w
        .call(&w.member, Method::GET, "/engagement/summary", None)
        .await;
    assert_eq!(
        (&sum["sent"], &sum["read"], &sum["acted"]),
        (&json!(2), &json!(1), &json!(1))
    );

    // A new key ends the old signatures.
    let (s, _) = w
        .call(&w.owner, Method::POST, "/engagement/app-key", None)
        .await;
    assert_eq!(s, StatusCode::OK);
    let (s, _) = w.inbox("asha@example.com", &sig).await;
    assert_eq!(s, StatusCode::FORBIDDEN);

    let mut mcp = w.h.mcp().await;
    let sent = mcp
        .call(
            "send_customer_notification",
            json!({ "org": ORG, "to": ["asha@example.com"], "notification": { "title": "Hello again" }, "reason": "Asked by the owner", "confirm": true }),
        )
        .await
        .unwrap();
    assert_eq!(sent["sent"], json!(["asha@example.com"]));
    let sum = mcp
        .call("get_engagement_summary", json!({ "org": ORG }))
        .await
        .unwrap();
    assert_eq!(sum["sent"], 3);
    w.h.drop().await;
}

#[tokio::test]
async fn a_push_reaches_its_audience_once() {
    let w = world().await;
    for c in [
        json!({ "name": "Asha", "email": "asha@example.com" }),
        json!({ "name": "Asha again", "email": "ASHA@example.com" }),
        json!({ "name": "Ben", "email": "ben@example.com" }),
        json!({ "name": "No email" }),
        json!({ "name": "Quiet", "email": "quiet@example.com", "optedOut": ["notification"] }),
    ] {
        w.seed("contacts", c).await;
    }
    let vips = w
        .seed(
            "audiences",
            json!({ "name": "Ben", "kind": "segment", "mode": "live", "search": "ben" }),
        )
        .await;
    let now = now_ms();
    let push = |title: &str, at: i64, more: Value| {
        let mut v = json!({ "title": title, "kind": "push", "body": "Today only", "linkUrl": "/offers", "status": "scheduled", "startAt": instant(at) });
        for (k, x) in more.as_object().unwrap() {
            v[k] = x.clone();
        }
        v
    };
    let all = w
        .seed("notifications", push("For all", now - 1000, json!({})))
        .await;
    let later = w
        .seed("notifications", push("Later", now + DAY_MS, json!({})))
        .await;
    let old = w
        .seed("notifications", push("Old", now - 3 * DAY_MS, json!({})))
        .await;
    let off = w
        .seed(
            "notifications",
            push("Off", now - 1000, json!({ "enabled": false })),
        )
        .await;
    for _ in 0..2 {
        run(&w.h.records, ORG, now).await.unwrap();
    }
    let sent = w.rows(INBOX).await;
    assert_eq!(sent.len(), 2);
    assert_eq!(
        (
            &sent[0]["title"],
            &sent[0]["link"],
            &sent[0]["notification"]
        ),
        (&json!("For all"), &json!("/offers"), &json!(all))
    );
    let v = w.values("notifications", &all).await;
    assert_eq!(
        (&v["status"], v["delivered"].as_f64()),
        (&json!("sent"), Some(2.0))
    );
    for id in [&later, &old, &off] {
        assert_eq!(w.values("notifications", id).await["status"], "scheduled");
    }

    // One audience; then one platform, which only people with such a device have.
    w.seed(
        "notifications",
        push("For Ben", now, json!({ "audience": vips })),
    )
    .await;
    let sig = person_signature(&w.key().await, "asha@example.com");
    w.app(
        &format!("{ORG}/devices"),
        json!({ "platform": "ios", "token": TOKEN, "email": "asha@example.com", "signature": sig }),
    )
    .await;
    w.seed(
        "notifications",
        push("For iPhones", now, json!({ "platform": "ios" })),
    )
    .await;
    run(&w.h.records, ORG, now).await.unwrap();
    let to = |title: &str, rows: &[Map<String, Value>]| -> Vec<String> {
        rows.iter()
            .filter(|r| r["title"] == title)
            .map(|r| r["person"].as_str().unwrap().to_owned())
            .collect()
    };
    let rows = w.rows(INBOX).await;
    assert_eq!(to("For Ben", &rows), vec!["ben@example.com"]);
    assert_eq!(to("For iPhones", &rows), vec!["asha@example.com"]);
    w.h.drop().await;
}
