//! The composer, copies and files, one-click unsubscribe, the provider's templates, and what happens to a message
//! that waits (scheduled, tried again, cancelled), end to end against MongoDB.

use crate::desk_tests::{at, id};
use crate::tests::{ORG, World, world};
use crate::{outbox, routes, rules};
use axum::body::Body;
use axum::http::{Method, StatusCode, header};
use mongodb::bson::{Document, doc};
use portal_engine::config::portal_url;
use portal_engine::events::Envelope;
use portal_engine::testing::{member_event, org_event, sso};
use serde_json::{Value, json};

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0\x01\0\0\0\x01\x08\x02\0\0\0";

impl World {
    async fn save(&self, message: &str, change: Value) -> (StatusCode, Value) {
        let (_, r) = self.get(&format!("/m/messages/{message}")).await;
        let mut values = r["values"].clone();
        for (k, v) in change.as_object().unwrap() {
            values[k] = v.clone();
        }
        let body = json!({ "version": r["version"], "values": values });
        self.call(Method::PUT, &format!("/m/messages/{message}"), Some(body))
            .await
    }

    async fn template(&self, kind: &str, id: &str, values: Value) {
        let data =
            json!({ "id": id, "title": "x", "values": values, "changed": [], "source": null });
        let name = format!("integrations.templates.{kind}");
        self.h
            .send(Envelope::new(
                &name,
                "integrations",
                ORG,
                "integrations@events",
                0,
                data,
            ))
            .await;
    }

    /// A public address, opened without signing in.
    async fn open(&self, method: Method, path: &str) -> axum::response::Response {
        self.h.raw(method, path, Body::empty(), None, None).await
    }
}

fn path_of(address: &str) -> String {
    address
        .strip_prefix(&portal_url("communications"))
        .expect("an address of this portal")
        .to_owned()
}

fn mail(to: &str) -> Value {
    json!({ "channel": "email", "to": to, "subject": "Hello", "body": "Hi there,\nsee you <before> 5." })
}

#[tokio::test]
async fn an_email_takes_copies_and_files() {
    let (w, _, _) = world().await;
    let (s, file) =
        w.h.upload(
            &format!("/api/o/{ORG}/files"),
            "plan.png",
            PNG,
            Some(&w.asha),
        )
        .await;
    assert!(s.is_success(), "{file}");
    let mut b = mail("ravi@acme.com");
    b["cc"] = json!("meera@acme.com; MEERA@acme.com");
    b["bcc"] = json!("audit@acme.com");
    b["replyTo"] = json!("desk@acme.com");
    b["files"] = json!([file]);
    let (s, r) = w.post("/compose/send", b.clone()).await;
    assert_eq!(s, StatusCode::CREATED, "{r}");
    assert_eq!(r["counts"], json!({ "queued": 1 }));
    let message = r["ids"][0].as_str().unwrap().to_owned();
    let v = w.message(&message).await;
    assert_eq!(
        (&v["cc"], &v["bcc"], &v["replyTo"]),
        (
            &json!("meera@acme.com"),
            &json!("audit@acme.com"),
            &json!("desk@acme.com")
        )
    );
    assert_eq!(v["body"], "<p>Hi there,<br>see you &lt;before&gt; 5.</p>");
    assert_eq!(v["origin"], "manual");

    // Integrations reads the file from its own address, without signing in.
    let link = path_of(v["attachments"].as_str().unwrap());
    let res = w.open(Method::GET, &link).await;
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(res.headers()[header::CONTENT_TYPE], "image/png");
    let name = res.headers()[header::CONTENT_DISPOSITION].to_str().unwrap();
    assert!(
        name.starts_with("attachment;") && name.contains("plan.png"),
        "{name}"
    );
    let bytes = axum::body::to_bytes(res.into_body(), 10_000).await.unwrap();
    assert_eq!(&bytes[..], PNG);
    let res = w.open(Method::GET, "/api/attachment/guess").await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND);

    // Sent again, the address is a new one; an old one stops working.
    w.answer(
        "messages",
        &message,
        1,
        json!({ "status": "failed", "error": "421" }),
    )
    .await;
    w.post("/messages/retry", json!({ "ids": [message] })).await;
    let again = w.message(&message).await;
    let second = path_of(again["attachments"].as_str().unwrap());
    assert_ne!(second, link);
    w.h.records
        .db
        .collection::<Document>("_attachment_links")
        .update_many(
            doc! {},
            doc! { "$set": { "expiresAt": mongodb::bson::DateTime::from_millis(0) } },
        )
        .await
        .unwrap();
    let res = w.open(Method::GET, &second).await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND);

    // An edit of a queued message links the files that are left.
    let (s, r) = w.save(&message, json!({ "files": [] })).await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert!(w.message(&message).await["attachments"].is_null());
    w.h.drop().await;
}

#[tokio::test]
async fn what_goes_around_a_message_is_checked_for_every_sender() {
    let (w, _, _) = world().await;
    let base = json!({ "recipient": "a@acme.com", "channel": "email", "subject": "Hi", "body": "Hi", "status": "draft" });
    for (key, value) in [
        ("cc", "nobody"),
        ("replyTo", "nobody"),
        ("attachments", "https://example.com/a.pdf"),
        ("unsubscribeUrl", "http://example.com"),
        ("mediaUrl", "https://example.com/a.png"),
        ("templateLanguage", "English please"),
    ] {
        let mut values = base.clone();
        values[key] = json!(value);
        let (s, r) = w.post("/m/messages", json!({ "values": values })).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{key}: {r}");
        assert!(r["fields"][key].is_string(), "{key}: {r}");
    }
    let mut values = base.clone();
    values["files"] = json!([{ "id": "00000000000000000000000000000000", "name": "a.png", "mime": "image/png", "size": 1 }]);
    let (s, _) = w.post("/m/messages", json!({ "values": values })).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    let many: Vec<String> = (0..11)
        .map(|i| format!("{}/api/t/{i}", portal_url("finance")))
        .collect();
    let mut values = base;
    values["attachments"] = json!(many.join("\n"));
    let (_, r) = w.post("/m/messages", json!({ "values": values })).await;
    assert_eq!(r["fields"]["files"], "An email takes at most 10 files");
    w.h.drop().await;
}

#[tokio::test]
async fn a_mail_app_unsubscribes_with_one_click() {
    let (w, _, _) = world().await;
    let m = w.queue("email", "marketing", "Ravi <ravi@acme.com>").await;
    let address = m["values"]["unsubscribeUrl"]
        .as_str()
        .unwrap_or_else(|| panic!("{m}"))
        .to_owned();
    let click = path_of(&address);
    assert!(click.ends_with("?c=marketing"), "{click}");
    // Opened in a browser, it shows the choices.
    let res = w.open(Method::GET, &click).await;
    assert!(res.status().is_redirection());
    assert!(
        res.headers()[header::LOCATION]
            .to_str()
            .unwrap()
            .starts_with("/s/")
    );
    for _ in 0..2 {
        assert_eq!(w.open(Method::POST, &click).await.status(), StatusCode::OK);
    }
    let (_, p) = w.get("/preferences/person?email=ravi@acme.com").await;
    let history = p["history"].as_array().unwrap();
    assert_eq!(history.len(), 1, "pressed twice, recorded once");
    assert_eq!(history[0]["values"]["trigger"], "unsubscribe-link");
    let next = w.queue("email", "marketing", "ravi@acme.com").await;
    assert_eq!(next["values"]["status"], "skipped");
    let bad = click.replace("c=marketing", "c=billing");
    assert_eq!(
        w.open(Method::POST, &bad).await.status(),
        StatusCode::BAD_REQUEST
    );
    let res = w.open(Method::POST, "/api/unsubscribe/guess").await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND);

    // What cannot be switched off has no such address, nor does an email that someone else gets a copy of.
    let bill = w.queue("email", "billing", "meera@acme.com").await;
    assert!(bill["values"]["unsubscribeUrl"].is_null());
    let mut b = mail("meera@acme.com");
    b["category"] = json!("marketing");
    b["cc"] = json!("ravi@acme.com, zoe@acme.com");
    let (_, r) = w.post("/compose/send", b).await;
    let v = w.message(r["ids"][0].as_str().unwrap()).await;
    assert!(v["unsubscribeUrl"].is_null());
    assert_eq!(v["cc"], "zoe@acme.com", "a copy obeys the opt-out too");
    // The address belongs to one person.
    let m = w.queue("email", "service", "meera@acme.com").await;
    let (_, r) = w
        .save(&id(&m), json!({ "recipient": "zoe@acme.com" }))
        .await;
    assert!(r["values"]["unsubscribeUrl"].is_null(), "{r}");
    w.h.drop().await;
}

#[tokio::test]
async fn the_composer_checks_before_it_sends() {
    let (w, general, welcome) = world().await;
    let (_, r) = w.get("/compose").await;
    assert_eq!(r["fragments"][0]["general"], true);
    let names: Vec<&Value> = r["templates"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| &t["name"])
        .collect();
    assert!(
        names.contains(&&json!("promo")) && !names.contains(&&json!("old_news")),
        "{r}"
    );

    // A template fills in the values given and says what has none.
    let b = json!({ "channel": "email", "to": "a@acme.com, A@acme.com\nb@acme.com", "template": welcome, "vars": { "name": "Asha" } });
    let (s, r) = w.post("/compose/check", b.clone()).await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(
        (&r["ready"], &r["people"], &r["reach"], &r["duplicates"]),
        (&json!(true), &json!(2), &json!(2), &json!(1))
    );
    assert_eq!(r["preview"]["subject"], "Welcome, Asha");
    assert_eq!(r["warnings"], json!(["No value for {{company}}"]));
    assert_eq!(r["category"], "transactional");
    assert!(w.messages().await.is_empty(), "a check writes nothing");

    // Opt-outs, limits and rates show before anything goes.
    w.post(
        "/preferences",
        json!({ "email": "b@acme.com", "category": "marketing", "subscribed": false }),
    )
    .await;
    w.boss(
        Method::PUT,
        "/sending-rules/email",
        Some(json!({ "version": 0, "rules": { "dailyCap": 1, "rateMarketing": 0.5 } })),
    )
    .await;
    let mut b = mail("a@acme.com, b@acme.com, c@acme.com");
    b["category"] = json!("marketing");
    b["fragment"] = json!(general);
    let (_, r) = w.post("/compose/check", b.clone()).await;
    assert_eq!(
        (&r["reach"], &r["optedOut"], &r["cost"], &r["room"]),
        (&json!(2), &json!(["b@acme.com"]), &json!(1.0), &json!(1))
    );
    assert!(r["warnings"].to_string().contains("Only 1 more Email"));
    assert!(r["preview"]["html"].as_str().unwrap().contains("<header>"));
    let (s, r) = w.post("/compose/send", b).await;
    assert_eq!(s, StatusCode::CREATED, "{r}");
    assert_eq!(r["counts"], json!({ "queued": 1, "skipped": 1, "held": 1 }));
    w.boss(
        Method::PUT,
        "/sending-rules/email",
        Some(json!({ "version": 1, "rules": { "paused": true, "dailyCap": 0 } })),
    )
    .await;
    let (_, r) = w.post("/compose/check", mail("a@acme.com")).await;
    assert!(r["warnings"].to_string().contains("paused"), "{r}");

    // Every mistake at its field; nothing is sent.
    let count = w.messages().await.len();
    let many: Vec<String> = (0..201).map(|i| format!("p{i}@acme.com")).collect();
    for (key, value, field) in [
        ("to", json!(""), "to"),
        ("to", json!("nobody"), "to"),
        ("to", json!(many.join(",")), "to"),
        ("subject", json!(" "), "subject"),
        ("body", json!(" "), "body"),
        ("category", json!("gossip"), "category"),
        ("sendAt", json!("2020-01-01T00:00:00Z"), "sendAt"),
        ("cc", json!("nobody"), "cc"),
        ("channel", json!("fax"), "channel"),
        ("files", json!([{ "id": "gone" }]), "files"),
    ] {
        let mut b = mail("a@acme.com");
        b[key] = value;
        let (s, r) = w.post("/compose/send", b.clone()).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{key}: {r}");
        assert!(r["fields"][field].is_string(), "{key}: {r}");
        if key != "channel" {
            let (s, r) = w.post("/compose/check", b).await;
            assert_eq!(s, StatusCode::OK);
            assert_eq!(r["ready"], false);
            assert!(r["errors"][field].is_string(), "{key}: {r}");
        }
    }
    let mut b = mail("a@acme.com, b@acme.com");
    b["bcc"] = json!("c@acme.com");
    let (_, r) = w.post("/compose/send", b).await;
    assert_eq!(r["fields"]["bcc"], "Copies go with an email to one person");
    let sms = json!({ "channel": "sms", "to": "+919876543210", "template": welcome });
    let (s, r) = w.post("/compose/check", sms).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{r}");
    let gone = json!({ "channel": "email", "to": "a@acme.com", "template": "gone" });
    let (s, _) = w.post("/compose/check", gone).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    assert_eq!(w.messages().await.len(), count);

    // Another organization's people get nowhere.
    let zoe = sso("zoe@other.com", false);
    for (method, path, body) in [
        (Method::GET, "compose", None),
        (
            Method::POST,
            "compose/check",
            Some(json!({ "channel": "email" })),
        ),
        (
            Method::POST,
            "compose/send",
            Some(json!({ "channel": "email" })),
        ),
        (Method::POST, "messages/cancel", Some(json!({ "ids": [] }))),
        (Method::GET, "whatsapp/catalogue", None),
    ] {
        let (s, _) =
            w.h.call(method, &format!("/api/o/acme/{path}"), body, Some(&zoe))
                .await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{path}");
    }
    w.h.drop().await;
}

#[tokio::test]
async fn the_providers_templates_are_listed_and_sent() {
    let (w, _, _) = world().await;
    let order = json!({ "name": "order_update", "templateId": "77", "language": "en_US", "category": "utility", "status": "approved",
        "header": "image", "headerText": "", "body": "Hello {{1}}, order {{2}} is ready.", "footer": "Thank you",
        "buttons": "[{\"type\":\"URL\",\"text\":\"Track\",\"url\":\"https://example.com/{{1}}\"}]", "variables": 2, "variableNames": "", "connectionName": "Main", "provider": "Meta" });
    w.template("created", "t1", order.clone()).await;
    w.template("updated", "t1", order.clone()).await;
    let mut waiting = order.clone();
    waiting["name"] = json!("spring_sale");
    waiting["status"] = json!("rejected");
    waiting["reason"] = json!("Too promotional");
    waiting["category"] = json!("promo");
    waiting["header"] = json!("none");
    w.template("updated", "t2", waiting).await;
    let (s, r) = w.get("/whatsapp/catalogue").await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(r["counts"], json!({ "approved": 1, "rejected": 1 }));
    let t = &r["items"][0];
    assert_eq!(
        (&t["name"], &t["variables"]),
        (&json!("order_update"), &json!(["1", "2"]))
    );
    assert_eq!(
        t["buttons"],
        json!([{ "text": "Track", "kind": "url", "value": "https://example.com/{{1}}" }])
    );
    let rejected = r["items"][1].clone();
    let (_, r) = w.get("/whatsapp/catalogue?status=rejected&q=SALE").await;
    assert_eq!(r["items"].as_array().unwrap().len(), 1);
    assert_eq!(r["items"][0]["category"], "other");

    let mut b = json!({ "channel": "whatsapp", "to": "+919876543210", "approved": t["id"], "vars": { "1": "Asha", "2": "REF-7\n" } });
    let (s, r) = w.post("/compose/send", b.clone()).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(
        r["fields"]["mediaUrl"].as_str().unwrap().contains("image"),
        "{r}"
    );
    b["mediaUrl"] = json!("https://example.com/box.png");
    let (_, r) = w.post("/compose/check", b.clone()).await;
    assert_eq!(
        r["preview"],
        json!({ "text": "Hello Asha, order REF-7 is ready.", "header": "image", "headerText": "", "footer": "Thank you",
            "buttons": t["buttons"], "mediaUrl": "https://example.com/box.png" })
    );
    let (s, r) = w.post("/compose/send", b.clone()).await;
    assert_eq!(s, StatusCode::CREATED, "{r}");
    let v = w.message(r["ids"][0].as_str().unwrap()).await;
    assert_eq!(
        (&v["template"], &v["templateLanguage"], &v["origin"]),
        (&json!("order_update"), &json!("en_US"), &json!("template"))
    );
    assert_eq!(v["variables"], "{\"1\":\"Asha\",\"2\":\"REF-7\"}");
    b["vars"] = json!({ "1": "Asha" });
    let (_, r) = w.post("/compose/send", b.clone()).await;
    assert_eq!(r["fields"]["vars"], "Fill in the value of 2");
    b["approved"] = rejected["id"].clone();
    let (_, r) = w.post("/compose/send", b.clone()).await;
    assert!(r["fields"]["approved"].is_string(), "{r}");

    // A template of the organization's own, and a typed text.
    w.post("/library", json!({ "names": ["wa_update"] })).await;
    let (_, r) = w.get("/compose").await;
    let own = r["templates"]
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["name"] == "wa_update")
        .unwrap()
        .clone();
    assert_eq!(
        own["variables"][1],
        json!({ "key": "2", "sample": "REF-1001", "description": "" })
    );
    let b = json!({ "channel": "whatsapp", "to": "+919876543210", "template": own["id"], "vars": { "1": "Asha", "2": "7", "3": "done" } });
    let (_, r) = w.post("/compose/check", b).await;
    assert!(
        r["warnings"].to_string().contains("not marked as approved"),
        "{r}"
    );
    let b = json!({ "channel": "whatsapp", "to": "+919876543210", "body": "Hi" });
    let (_, r) = w.post("/compose/check", b).await;
    assert!(r["warnings"].to_string().contains("24 hours"), "{r}");
    let b = json!({ "channel": "sms", "to": "+919876543210", "body": " " });
    let (_, r) = w.post("/compose/check", b).await;
    assert!(r["errors"]["body"].is_string());

    // What the provider dropped is gone here too.
    w.template("deleted", "t1", order).await;
    w.template("deleted", "never-seen", json!({})).await;
    let (_, r) = w.get("/whatsapp/catalogue").await;
    assert_eq!(r["items"].as_array().unwrap().len(), 1);
    let b = json!({ "channel": "whatsapp", "to": "+919876543210", "approved": t["id"] });
    let (s, _) = w.post("/compose/check", b).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    w.h.drop().await;
}

#[tokio::test]
async fn a_message_waits_for_its_time() {
    let (w, _, _) = world().await;
    let mut b = mail("a@acme.com");
    b["sendAt"] = json!(at(-2));
    let (s, r) = w.post("/compose/send", b).await;
    assert_eq!(s, StatusCode::CREATED, "{r}");
    assert_eq!(r["counts"], json!({ "scheduled": 1 }));
    let m = r["ids"][0].as_str().unwrap().to_owned();
    let gone = outbox::release_due(&w.h.records, ORG).await.unwrap();
    let v = w.message(&m).await;
    assert_eq!((gone, &v["status"]), (0, &json!("scheduled")));
    assert!(v["queuedAt"].is_null());
    let (_, r) = w.get(&format!("/messages/{m}/delivery")).await;
    assert_eq!(r["timeline"][1]["state"], "scheduled");
    // It cannot be deleted from the log meanwhile.
    let (_, r) = w
        .boss(
            Method::POST,
            "/logs/messages/delete",
            Some(json!({ "ids": [m] })),
        )
        .await;
    assert_eq!(r["kept"], 1);

    // Its moment comes.
    w.h.records
        .coll("messages")
        .update_many(doc! {}, doc! { "$set": { "values.sendAt": at(1) } })
        .await
        .unwrap();
    w.h.run_schedules().await;
    let v = w.message(&m).await;
    assert_eq!(
        (&v["status"], &v["attempts"]),
        (&json!("queued"), &json!(1))
    );

    // Anyone who schedules needs a moment; one that passed is now.
    let values = json!({ "recipient": "a@acme.com", "channel": "email", "subject": "Hi", "body": "Hi", "status": "scheduled" });
    let (s, r) = w
        .post("/m/messages", json!({ "values": values.clone() }))
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(r["fields"]["sendAt"].is_string(), "{r}");
    let mut late = values;
    late["sendAt"] = json!(at(1));
    let (_, r) = w.post("/m/messages", json!({ "values": late })).await;
    assert_eq!(r["values"]["status"], "queued");
    w.h.drop().await;
}

#[tokio::test]
async fn the_providers_times_and_tries_are_kept() {
    let (w, _, _) = world().await;
    let m = id(&w.queue("email", "billing", "a@acme.com").await);
    let next = at(-1);
    w.answer(
        "messages",
        &m,
        1,
        json!({ "status": "retrying", "error": "The provider did not answer", "provider": "SMTP", "nextTryAt": next }),
    )
    .await;
    let v = w.message(&m).await;
    assert_eq!(
        (&v["status"], &v["nextTryAt"]),
        (&json!("queued"), &json!(next))
    );
    assert_eq!(v["error"], "The provider did not answer");
    let (_, r) = w.get(&format!("/messages/{m}/delivery")).await;
    let last = r["timeline"].as_array().unwrap().last().unwrap().clone();
    assert_eq!(
        (&last["state"], &last["at"]),
        (&json!("retrying"), &json!(next))
    );
    // Waiting for another try is not stuck.
    w.age("messages", 1).await;
    let (_, r) = w.get("/email/dashboard").await;
    assert_eq!(r["alerts"], json!([]));

    let (sent, delivered) = ("2026-12-19T09:00:00Z", "2026-12-19T09:00:05Z");
    w.answer(
        "messages",
        &m,
        2,
        json!({ "status": "delivered", "sentAt": sent, "deliveredAt": delivered }),
    )
    .await;
    let v = w.message(&m).await;
    assert_eq!(
        (&v["sentAt"], &v["deliveredAt"], &v["nextTryAt"]),
        (&json!(sent), &json!(delivered), &Value::Null)
    );
    // A later report without the times does not take them away.
    let read = "2026-12-19T09:10:00Z";
    w.answer(
        "messages",
        &m,
        3,
        json!({ "status": "read", "readAt": read }),
    )
    .await;
    w.answer("messages", &m, 4, json!({ "status": "sent" }))
        .await;
    let v = w.message(&m).await;
    assert_eq!(
        (&v["status"], &v["sentAt"], &v["deliveredAt"], &v["readAt"]),
        (
            &json!("read"),
            &json!(sent),
            &json!(delivered),
            &json!(read)
        )
    );
    w.h.drop().await;
}

#[tokio::test]
async fn a_message_that_has_not_gone_can_be_stopped() {
    let (w, _, _) = world().await;
    let waiting = id(&w.queue("email", "billing", "a@acme.com").await);
    w.answer(
        "messages",
        &waiting,
        1,
        json!({ "status": "retrying", "error": "No answer", "nextTryAt": at(-1) }),
    )
    .await;
    let sent = id(&w.queue("email", "billing", "b@acme.com").await);
    w.answer("messages", &sent, 1, json!({ "status": "sent" }))
        .await;
    let (s, r) = w
        .post(
            "/messages/cancel",
            json!({ "ids": [waiting, sent, "gone"] }),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(
        (&r["cancelled"], &r["refused"]),
        (&json!(1), &json!(2)),
        "{r}"
    );
    let v = w.message(&waiting).await;
    assert_eq!(
        (&v["status"], &v["nextTryAt"], &v["error"]),
        (&json!("cancelled"), &Value::Null, &Value::Null)
    );
    // Nor by hand once it went out.
    let (s, _) = w.save(&sent, json!({ "status": "cancelled" })).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    let (_, r) = w.get("/traffic?channel=email").await;
    assert_eq!(r["totals"]["total"], 1, "a cancelled message is no traffic");
    // It can still go after all.
    let (_, r) = w.post("/messages/retry", json!({ "ids": [waiting] })).await;
    assert_eq!(r["queued"], 1);
    for bad in [json!([]), json!(vec!["x"; 201])] {
        let (s, _) = w.post("/messages/cancel", json!({ "ids": bad })).await;
        assert_eq!(s, StatusCode::BAD_REQUEST);
    }
    w.h.drop().await;
}

#[tokio::test]
async fn the_tools_write_and_stop_messages() {
    let (w, _, _) = world().await;
    w.h.send(org_event("other", 1, "Other")).await;
    w.h.send(member_event(
        "other",
        "zoe@other.com",
        "owner",
        &["communications"],
        1,
    ))
    .await;
    let mut mcp = w.h.mcp().await;
    let mut message = mail("a@acme.com");
    message["sendAt"] = json!(rules::iso(routes::now_ms() + rules::DAY_MS));
    let ask = json!({ "org": ORG, "message": message });
    let r = mcp.call("check_message", ask.clone()).await.unwrap();
    assert_eq!(r["ready"], true, "{r}");
    let r = mcp
        .call("list_provider_templates", json!({ "org": ORG }))
        .await
        .unwrap();
    assert_eq!(r["items"], json!([]));
    let mut send = ask;
    send["reason"] = json!("asked by the team");
    assert!(mcp.call("send_message", send.clone()).await.is_err());
    send["confirm"] = json!(true);
    let r = mcp.call("send_message", send).await.unwrap();
    let ids = r["ids"].clone();
    // Not from another organization.
    let stop = |org: &str| json!({ "org": org, "reason": "asked by the team", "confirm": true, "message_ids": ids });
    let r = mcp.call("cancel_messages", stop("other")).await.unwrap();
    assert_eq!(r["cancelled"], 0);
    let r = mcp.call("cancel_messages", stop(ORG)).await.unwrap();
    assert_eq!(r["cancelled"], 1);
    w.h.drop().await;
}
