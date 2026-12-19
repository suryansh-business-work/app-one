//! The text of a message that carries a code or a private link: nobody reads it here, Integrations gets it once, and
//! it is erased.

use crate::desk_tests::id;
use crate::secrets::{self, HIDDEN, NO_RESEND, TEXTS};
use crate::tests::{ORG, World, world};
use axum::body::{Body, to_bytes};
use axum::http::{Method, StatusCode};
use mongodb::bson::{Bson, DateTime, Document, doc};
use portal_engine::events::Envelope;
use serde_json::{Value, json};

const CODE: &str = "482913";
const BODY: &str = "<p>Your code is 482913.</p>";

impl World {
    async fn docs(&self, coll: &str) -> Vec<Document> {
        let mut found = self
            .h
            .records
            .db
            .collection::<Document>(coll)
            .find(doc! {})
            .sort(doc! { "createdAt": 1 })
            .await
            .unwrap();
        let mut out = Vec::new();
        while found.advance().await.unwrap() {
            out.push(found.deserialize_current().unwrap());
        }
        out
    }

    /// The events of one kind that wait to be published.
    async fn out(&self, kind: &str) -> Vec<Envelope> {
        let all = self.docs("_outbox").await;
        all.iter()
            .filter(|d| d.get_str("routingKey") == Ok(kind))
            .map(|d| serde_json::from_str(d.get_str("body").unwrap()).unwrap())
            .collect()
    }

    /// RabbitMQ brings the portal its own events about messages, and takes them from the outbox.
    async fn echo(&self) {
        let mut own = Vec::new();
        for what in ["created", "updated", "deleted"] {
            own.extend(self.out(&format!("communications.messages.{what}")).await);
        }
        own.retain(|ev| !ev.id.starts_with("secret-"));
        for ev in own {
            self.h
                .records
                .db
                .collection::<Document>("_outbox")
                .delete_one(doc! { "_id": &ev.id })
                .await
                .unwrap();
            self.h.send(ev).await;
        }
    }

    /// What Integrations is given of secret messages.
    async fn handed(&self) -> Vec<Envelope> {
        let mut all = self.out("communications.messages.updated").await;
        all.retain(|ev| ev.id.starts_with("secret-"));
        all
    }

    /// Everything MongoDB holds outside the two places that may hold the text.
    async fn stored(&self) -> String {
        let mut all = String::new();
        for name in self.h.records.db.list_collection_names().await.unwrap() {
            if name != TEXTS {
                let docs = self.docs(&name).await;
                let seen = docs
                    .iter()
                    .filter(|d| !d.get_str("_id").is_ok_and(|i| i.starts_with("secret-")));
                for d in seen {
                    all.push_str(&d.to_string());
                }
            }
        }
        all
    }

    async fn hear_from(&self, kind: &str, record: &str, values: Value) {
        let source = kind.split('.').next().unwrap();
        let data =
            json!({ "id": record, "title": "x", "values": values, "changed": [], "source": null });
        self.h
            .send(Envelope::new(kind, source, ORG, "shop@events", 0, data))
            .await;
    }

    async fn send_code(&self, status: &str) -> Value {
        let values = json!({ "recipient": "asha@example.com", "channel": "email", "category": "transactional",
            "subject": "482913 is your code", "body": BODY, "variables": "{\"code\":\"482913\"}", "status": status,
            "sendAt": "2099-01-01T00:00:00Z", "secret": true });
        let (s, r) = self.post("/m/messages", json!({ "values": values })).await;
        assert_eq!(s, StatusCode::CREATED, "{r}");
        r
    }
}

fn shop(kind: &str, body: &str) -> Value {
    json!({ "subject": format!("About {kind}"), "email": "asha@example.com", "kind": kind, "body": body, "status": "queued" })
}

#[tokio::test]
async fn nobody_reads_a_code_and_integrations_gets_it_once() {
    let (w, _, _) = world().await;
    w.hear_from("ecomm.notices.created", "n1", shop("code", BODY))
        .await;
    let m = w.messages().await.remove(0);
    let (mid, v) = (id(&m), &m["values"]);
    assert_eq!(
        json!([
            v["status"],
            v["category"],
            v["subject"],
            v["secret"],
            v["body"],
            v["variables"]
        ]),
        json!([
            "sending",
            "authentication",
            "Sign-in code",
            true,
            null,
            null
        ])
    );
    // No page, search, export, log, trash, board, event or MCP tool knows the code.
    let mut seen = String::new();
    for path in [
        "/m/messages".to_owned(),
        format!("/m/messages/{mid}"),
        "/m/messages/board".to_owned(),
        "/logs/messages?f.channel=email".to_owned(),
        format!("/messages/{mid}/delivery"),
        "/summary".to_owned(),
        "/traffic".to_owned(),
    ] {
        let (s, r) = w.get(&path).await;
        assert_eq!(s, StatusCode::OK, "{path}: {r}");
        seen.push_str(&r.to_string());
    }
    let path = format!("/api/o/{ORG}/m/messages/export?format=csv");
    let sheet =
        w.h.raw(Method::GET, &path, Body::empty(), None, Some(&w.asha))
            .await;
    assert_eq!(sheet.status(), StatusCode::OK);
    let csv = to_bytes(sheet.into_body(), 1 << 20).await.unwrap();
    let csv = String::from_utf8_lossy(&csv).into_owned();
    assert!(csv.contains("asha@example.com"), "{csv}");
    seen.push_str(&csv);
    let mut mcp = w.h.mcp().await;
    for (tool, args) in [
        ("list_records", json!({ "org": ORG, "module": "messages" })),
        (
            "get_record",
            json!({ "org": ORG, "module": "messages", "id": mid }),
        ),
        (
            "get_message_delivery",
            json!({ "org": ORG, "message_id": mid }),
        ),
        (
            "search_message_log",
            json!({ "org": ORG, "log": "messages" }),
        ),
    ] {
        let r = mcp.call(tool, args).await.unwrap();
        seen.push_str(&r.to_string());
    }
    assert!(!seen.contains(CODE), "{seen}");
    let (_, r) = w.get(&format!("/m/messages?q={CODE}")).await;
    assert_eq!(r["total"], 0, "{r}");
    assert!(!w.stored().await.contains(CODE));
    let (_, r) = w.get(&format!("/messages/{mid}/delivery")).await;
    assert_eq!(r["hidden"], HIDDEN);

    // The portal's own event hands it to Integrations, and it is gone here.
    assert_eq!(w.docs(TEXTS).await.len(), 1);
    w.echo().await;
    assert!(w.docs(TEXTS).await.is_empty());
    let handed = w.handed().await;
    assert_eq!(handed.len(), 1);
    let d = &handed[0].data;
    assert_eq!(
        json!([
            d["id"],
            d["changed"],
            d["values"]["status"],
            d["values"]["body"],
            d["values"]["subject"],
            d["values"]["secret"],
            d["values"]["secretRef"],
            d["source"]
        ]),
        json!([
            mid,
            ["status"],
            "queued",
            BODY,
            "About code",
            true,
            null,
            "ecomm.notices:n1"
        ])
    );
    assert_eq!(handed[0].hops, 1);
    // The event that comes twice sends nothing twice.
    let data =
        json!({ "id": mid, "title": "", "values": m["values"], "changed": [], "source": null });
    w.h.send(Envelope::new(
        "communications.messages.created",
        "communications",
        ORG,
        "",
        0,
        data,
    ))
    .await;
    assert_eq!(w.handed().await.len(), 1);

    // Another try keeps it on its way; then it is delivered, and costs and times are known as for any other.
    w.answer(
        "messages",
        &mid,
        1,
        json!({ "status": "retrying", "error": "busy", "nextTryAt": "2099-01-01T00:00:00Z" }),
    )
    .await;
    let v = w.message(&mid).await;
    assert_eq!(v["status"], "sending");
    assert_eq!(v["nextTryAt"], "2099-01-01T00:00:00Z");
    let (_, r) = w.get(&format!("/messages/{mid}/delivery")).await;
    assert_eq!(r["timeline"][2]["state"], "retrying", "{r}");
    w.answer("messages", &mid, 2, json!({ "status": "delivered" }))
        .await;
    let v = w.message(&mid).await;
    assert_eq!(
        (&v["status"], &v["body"]),
        (&json!("delivered"), &json!(null))
    );
    w.echo().await;
    assert_eq!(w.handed().await.len(), 1);
    w.h.drop().await;
}

#[tokio::test]
async fn gift_cards_signing_links_and_marked_messages_are_hidden_too() {
    let (w, _, _) = world().await;
    let link = format!("https://legal.dashapp.cloud/s/{}", "a".repeat(43));
    w.hear_from(
        "ecomm.notices.created",
        "n1",
        shop("gift-card", "Your code: AB12-CD34-EF56"),
    )
    .await;
    w.hear_from("legal.notices.created", "n2", json!({ "policyTitle": "Sign the lease", "email": "b@example.com", "kind": "signature", "summary": format!("Open {link}"), "status": "queued" }))
        .await;
    // A link is found whoever sends it; a sender's own mark needs no rule here.
    w.hear_from("support.outbox.created", "n3", json!({ "to": "c@example.com", "channel": "email", "subject": "Re: ticket 104233", "body": format!("All your tickets: {link}"), "status": "queued" }))
        .await;
    w.hear_from("website.notices.created", "n4", json!({ "subject": "Come in", "email": "d@example.com", "category": "transactional", "message": "The word is swordfish.", "status": "queued", "secret": true }))
        .await;
    w.hear_from(
        "ecomm.notices.created",
        "n5",
        shop("order-placed", "Order SO-1001 is placed."),
    )
    .await;
    // A mark on something that made no message, or that is not sent, changes nothing.
    w.hear_from("website.notices.created", "n6", json!({ "subject": "x", "email": "e@example.com", "message": "x", "status": "draft", "secret": true }))
        .await;
    let all = w.messages().await;
    let one = |to: &str| {
        let m = all.iter().find(|m| m["values"]["recipient"] == to).unwrap();
        m["values"].clone()
    };
    let shown = |to: &str| {
        let v = one(to);
        json!([v["secret"], v["status"], v["subject"], v["body"]])
    };
    assert_eq!(all.len(), 5);
    assert_eq!(
        shown("b@example.com"),
        json!([true, "sending", "Sign the lease", null])
    );
    assert_eq!(
        shown("c@example.com"),
        json!([true, "sending", "Re: ticket …", null])
    );
    assert_eq!(
        shown("d@example.com"),
        json!([true, "sending", "Private code or link", null])
    );
    let shop: Vec<Value> = all
        .iter()
        .filter(|m| m["values"]["recipient"] == "asha@example.com")
        .map(|m| {
            json!([
                m["values"]["secret"],
                m["values"]["subject"],
                m["values"]["status"]
            ])
        })
        .collect();
    assert!(
        shop.contains(&json!([true, "Private code or link", "sending"])),
        "{shop:?}"
    );
    assert!(
        shop.contains(&json!([false, "About order-placed", "queued"])),
        "{shop:?}"
    );
    w.h.drop().await;
}

#[tokio::test]
async fn a_hidden_text_waits_and_is_never_sent_twice() {
    let (w, _, _) = world().await;
    let m = w.send_code("scheduled").await;
    let mid = id(&m);
    assert_eq!(m["values"]["subject"], "Private code or link");
    assert!(!m.to_string().contains(CODE));
    // Saving the form as it is shown keeps the text; the mark cannot be taken off, nor the key be chosen.
    let mut values = m["values"].clone();
    values["recipient"] = json!("ravi@example.com");
    values["secret"] = json!(false);
    values["secretRef"] = json!("other");
    let put = |version: i64, values: Value| json!({ "version": version, "values": values });
    let path = format!("/m/messages/{mid}");
    let (s, r) = w.call(Method::PUT, &path, Some(put(1, values))).await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(
        (&r["values"]["secret"], &r["values"]["secretRef"]),
        (&json!(true), &m["values"]["secretRef"])
    );
    w.echo().await;
    assert_eq!(w.docs(TEXTS).await.len(), 1, "it still waits");
    // Its moment comes.
    w.h.records
        .coll("messages")
        .update_one(
            doc! { "_id": &mid },
            doc! { "$set": { "values.sendAt": "2026-01-01T00:00:00.000Z" } },
        )
        .await
        .unwrap();
    w.h.run_schedules().await;
    w.echo().await;
    let handed = w.handed().await;
    assert_eq!(handed[0].data["values"]["recipient"], "ravi@example.com");
    assert_eq!(handed[0].data["values"]["subject"], "482913 is your code");
    assert_eq!(
        handed[0].data["values"]["variables"],
        "{\"code\":\"482913\"}"
    );

    // Neither while it is sent nor after it failed does it go back.
    let again = |r: &Value| {
        let mut v = r["values"].clone();
        v["status"] = json!("queued");
        v["body"] = json!("Another text");
        v
    };
    for status in ["sending", "failed"] {
        if status == "failed" {
            w.answer(
                "messages",
                &mid,
                1,
                json!({ "status": "failed", "error": "refused" }),
            )
            .await;
        }
        let (_, r) = w.get(&path).await;
        assert_eq!(r["values"]["status"], status);
        let version = r["version"].as_i64().unwrap();
        let (s, e) = w
            .call(Method::PUT, &path, Some(put(version, again(&r))))
            .await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(e["error"], NO_RESEND);
    }
    let (_, r) = w
        .post("/messages/retry", json!({ "ids": [mid.clone()] }))
        .await;
    assert_eq!(r["items"][0]["reason"], NO_RESEND, "{r}");
    let (_, r) = w.get(&format!("/messages/{mid}/delivery")).await;
    assert_eq!(r["retryBlock"], NO_RESEND);
    // A text typed into one that ended is not kept either.
    let (_, r) = w.get(&path).await;
    let mut values = r["values"].clone();
    values["body"] = json!("Code 482913");
    values["subject"] = json!("482913");
    let version = r["version"].as_i64().unwrap();
    let (s, r) = w.call(Method::PUT, &path, Some(put(version, values))).await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(
        (&r["values"]["body"], &r["values"]["subject"]),
        (&Value::Null, &json!("Private code or link"))
    );
    assert!(w.docs(TEXTS).await.is_empty());
    w.h.drop().await;
}

#[tokio::test]
async fn what_is_not_needed_any_more_is_erased() {
    let (w, _, _) = world().await;
    // Cancelled, and deleted while it waits: the portal hears it and erases the text.
    let cancelled = id(&w.send_code("scheduled").await);
    let deleted = id(&w.send_code("scheduled").await);
    let (_, r) = w
        .post("/messages/cancel", json!({ "ids": [cancelled] }))
        .await;
    assert_eq!(r["cancelled"], 1, "{r}");
    let (s, _) = w
        .call(
            Method::DELETE,
            &format!("/m/messages/{deleted}?version=1"),
            None,
        )
        .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    assert_eq!(w.docs(TEXTS).await.len(), 2);
    w.echo().await;
    assert!(w.docs(TEXTS).await.is_empty());

    // Without those events the schedule does it: for one that ended, one that was never saved and one that is sent.
    let lost = id(&w.send_code("scheduled").await);
    w.send_code("queued").await;
    w.post("/messages/cancel", json!({ "ids": [lost] })).await;
    let old = DateTime::from_millis(DateTime::now().timestamp_millis() - 3_600_000);
    let texts = w.h.records.db.collection::<Document>(TEXTS);
    for (key, at) in [("orphan", old), ("fresh", DateTime::now())] {
        texts
            .insert_one(doc! { "_id": key, "orgId": ORG, "body": CODE, "at": at })
            .await
            .unwrap();
    }
    secrets::sweep(&w.h.records).await.unwrap();
    let left: Vec<String> = w
        .docs(TEXTS)
        .await
        .iter()
        .map(|d| d.get_str("_id").unwrap().to_owned())
        .collect();
    assert_eq!(left.len(), 2, "the fresh one, and one just sent: {left:?}");
    assert!(w.handed().await.is_empty());
    w.age("messages", 1).await;
    secrets::sweep(&w.h.records).await.unwrap();
    assert_eq!(w.docs(TEXTS).await.len(), 1);
    assert_eq!(w.handed().await.len(), 1);

    // A message whose text is gone does not go out empty.
    let gone = id(&w.send_code("scheduled").await);
    texts.delete_many(doc! {}).await.unwrap();
    let (_, r) = w.get(&format!("/m/messages/{gone}")).await;
    let mut values = r["values"].clone();
    values["status"] = json!("queued");
    let (s, r) = w
        .call(
            Method::PUT,
            &format!("/m/messages/{gone}"),
            Some(json!({ "version": 1, "values": values })),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(r["values"]["status"], "failed");
    assert!(r["values"]["error"].as_str().unwrap().contains("no longer"));
    w.h.drop().await;
}

#[tokio::test]
async fn messages_from_before_lose_their_codes() {
    let (w, _, _) = world().await;
    let coll = w.h.records.coll("messages");
    let put = async |key: &str, source: Option<&str>, values: Value, deleted: bool| {
        let now = DateTime::now();
        let row = doc! {
            "_id": key, "orgId": ORG, "values": mongodb::bson::to_bson(&values).unwrap(), "createdAt": now, "updatedAt": now,
            "createdBy": "x", "updatedBy": "x", "version": 1_i64, "source": source.map(str::to_owned),
            "deletedAt": if deleted { Bson::DateTime(now) } else { Bson::Null },
        };
        coll.insert_one(row).await.unwrap();
    };
    let mail = |status: &str, category: &str, subject: &str, body: &str| json!({ "recipient": "a@example.com", "channel": "email", "status": status, "category": category, "subject": subject, "body": body });
    let card = mail(
        "sent",
        "transactional",
        "A gift card from Asha",
        "AB12 CD34",
    );
    put("card", Some("ecomm.notices:g1"), card, false).await;
    put(
        "trash",
        None,
        mail("failed", "authentication", "Code", CODE),
        true,
    )
    .await;
    put(
        "held",
        None,
        mail("held", "transactional", "Sign in", BODY),
        false,
    )
    .await;
    put(
        "queued",
        None,
        mail("queued", "transactional", "Sign in", BODY),
        false,
    )
    .await;
    put(
        "bill",
        None,
        mail("sent", "billing", "Invoice 482913", "Pay 482913"),
        false,
    )
    .await;
    // The first start did it already, with nothing there; an hour later it looks again, three days later no more.
    secrets::hide_old_when_due(&w.h.records).await.unwrap();
    assert!(w.message("card").await["body"].is_string());
    let marks = w.h.records.db.collection::<Document>("_secret_sweeps");
    let back = async |key: &str, ms: i64| {
        marks
            .update_one(doc! {}, doc! { "$inc": { key: -ms } })
            .await
            .unwrap();
    };
    back("last", 2 * 3_600_000).await;
    secrets::hide_old_when_due(&w.h.records).await.unwrap();
    for (key, status) in [("card", "sent"), ("held", "held"), ("queued", "sending")] {
        let v = w.message(key).await;
        assert_eq!(
            json!([v["secret"], v["status"], v["subject"], v["body"]]),
            json!([true, status, "Private code or link", null]),
            "{key}"
        );
    }
    let (_, r) = w.get("/m/messages?deleted=1").await;
    assert_eq!(r["items"][0]["values"]["subject"], "Sign-in code", "{r}");
    assert_eq!(w.message("bill").await["body"], "Pay 482913");
    let kept = w.docs(TEXTS).await;
    assert_eq!(kept.len(), 1, "only the one on hold is still sent");
    assert_eq!(kept[0].get_str("body"), Ok(BODY));
    back("first", 4 * 86_400_000).await;
    back("last", 2 * 3_600_000).await;
    let late = mail("sent", "transactional", "Sign in", BODY);
    put("late", None, late, false).await;
    secrets::hide_old_when_due(&w.h.records).await.unwrap();
    assert_eq!(w.message("late").await["body"], BODY);
    w.h.drop().await;
}
