//! Campaigns end to end against MongoDB: a list with columns, the check, starting now and later, pausing, going on,
//! cancelling, repeating, trying again, and who may do what.

use crate::campaigns;
use crate::desk_tests::{at, id};
use crate::tests::{ORG, World, world};
use axum::http::{Method, StatusCode};
use mongodb::bson::{Document, doc};
use portal_engine::testing::{member_event, org_event, sso};
use serde_json::{Value, json};

const SHEET: &str = "Name,Email,City\nAsha Rao,asha@x.com,Pune\nRavi <b>,ravi@x.com,Goa\nMeera,meera@x.com,\nNobody,none,Delhi\nAsha,ASHA@x.com,Pune\n";

fn letter() -> Value {
    json!({ "name": "Spring", "message": { "channel": "email", "subject": "{{first_name}}, {{city}} opens", "body": "Hi {{name}},\nwe open in {{city}}." }, "people": SHEET })
}

impl World {
    async fn act(&self, campaign: &str, action: &str) -> (StatusCode, Value) {
        self.post(&format!("/campaigns/{campaign}/do/{action}"), json!({}))
            .await
    }

    async fn made(&self, draft: Value) -> Value {
        let (s, r) = self.post("/campaigns", draft).await;
        assert_eq!(s, StatusCode::CREATED, "{r}");
        r
    }

    /// The messages of the log, by who gets them.
    async fn sent_to(&self, to: &str) -> Vec<Value> {
        self.messages()
            .await
            .into_iter()
            .filter(|m| m["values"]["recipient"] == to)
            .collect()
    }

    /// Changes a campaign behind the portal's back.
    async fn force(&self, campaign: &str, set: Document) {
        let coll = self.h.records.coll("campaigns");
        coll.update_one(doc! { "_id": campaign }, doc! { "$set": set })
            .await
            .unwrap();
    }

    async fn round(&self) {
        campaigns::round(&self.h.records, ORG).await.unwrap();
    }
}

#[tokio::test]
async fn a_list_gets_its_own_words_once() {
    let (w, _, _) = world().await;
    let made = w.made(letter()).await;
    let c = id(&made);
    assert_eq!(
        made["list"],
        json!({ "read": 3, "duplicates": 1, "wrongCount": 1, "wrong": ["none"] })
    );
    assert_eq!(made["values"]["people"], 3);
    assert_eq!(made["values"]["category"], "marketing");
    assert_eq!(made["people"]["columns"]["city"], 2);
    assert!(made["values"].get("message").is_none());

    // Ravi does not want marketing; Meera's city is not known.
    let off = json!({ "email": "ravi@x.com", "category": "marketing", "subscribed": false, "origin": "portal", "trigger": "settings" });
    let (s, r) = w.post("/preferences", off).await;
    assert!(s.is_success(), "{r}");
    let (s, r) = w.get(&format!("/campaigns/{c}/check")).await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!((&r["ready"], &r["reach"]), (&json!(true), &json!(1)), "{r}");
    assert_eq!(r["optedOut"], json!({ "count": 1, "some": ["ravi@x.com"] }));
    assert_eq!(r["missing"], json!({ "count": 1, "some": ["meera@x.com"] }));
    assert_eq!(r["uses"], json!(["first_name", "city", "name"]));
    assert_eq!(r["preview"]["subject"], "Asha, Pune opens");
    assert!(w.messages().await.is_empty());

    let (s, r) = w.act(&c, "start").await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(r["values"]["status"], "sent");
    assert_eq!(r["counts"], json!({ "queued": 1, "skipped": 2 }));
    assert_eq!(r["people"]["left"], 0);
    let asha = &w.sent_to("asha@x.com").await[0]["values"];
    assert_eq!(asha["subject"], "Asha, Pune opens");
    assert!(
        asha["body"]
            .as_str()
            .unwrap()
            .starts_with("<p>Hi Asha Rao,<br>we open in Pune.</p>"),
        "{asha}"
    );
    assert_eq!(asha["campaign"], json!(c));
    assert_eq!(asha["origin"], "campaign");
    let meera = &w.sent_to("meera@x.com").await[0]["values"];
    assert_eq!(meera["error"], "No value for city");

    // It is over: it cannot start, change or pause, but it can be copied and deleted.
    let (s, _) = w.act(&c, "start").await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    for action in ["pause", "resume", "cancel", "retry"] {
        assert_eq!(
            w.act(&c, action).await.0,
            StatusCode::UNPROCESSABLE_ENTITY,
            "{action}"
        );
    }
    assert_eq!(w.act(&c, "dance").await.0, StatusCode::NOT_FOUND);
    let (s, r) = w.act(&c, "copy").await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(r["values"]["name"], "Spring (copy)");
    assert_eq!(
        (&r["people"]["total"], &r["people"]["left"]),
        (&json!(3), &json!(0))
    );
    assert_eq!(r["counts"], json!({}));
    let path = format!("/campaigns/{c}?version=1");
    let (s, _) = w.call(Method::DELETE, &path, None).await;
    assert_eq!(s, StatusCode::CONFLICT);
    let (s, _) = w
        .call(Method::DELETE, &format!("/campaigns/{c}"), None)
        .await;
    assert_eq!(s, StatusCode::OK);
    let (s, _) = w.get(&format!("/campaigns/{c}")).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (_, all) = w.get("/campaigns").await;
    assert_eq!(all["items"].as_array().unwrap().len(), 1);
    assert_eq!(w.messages().await.len(), 3);
    w.h.drop().await;
}

#[tokio::test]
async fn what_a_list_says_never_becomes_markup() {
    let (w, _, _) = world().await;
    let mut d = letter();
    d["message"]["category"] = json!("service");
    d["people"] = json!("name;email;city\n<i>Ravi</i>;ravi@x.com;A & B");
    let c = id(&w.made(d).await);
    w.act(&c, "start").await;
    let v = w.sent_to("ravi@x.com").await[0]["values"].clone();
    assert_eq!(v["subject"], "<i>Ravi</i>, A & B opens");
    let body = v["body"].as_str().unwrap();
    assert!(
        body.contains("Hi &lt;i&gt;Ravi&lt;/i&gt;,") && body.contains("A &amp; B"),
        "{body}"
    );
    w.h.drop().await;
}

#[tokio::test]
async fn a_template_takes_the_columns_of_its_names() {
    let (w, _, welcome) = world().await;
    let people = "email,name\na@x.com,Asha";
    let draft = |vars: Value| json!({ "name": "Hello", "message": { "channel": "email", "template": welcome, "vars": vars }, "people": people });
    let c = id(&w.made(draft(json!({}))).await);
    let (_, r) = w.get(&format!("/campaigns/{c}/check")).await;
    assert_eq!(
        r["errors"],
        json!({ "vars": "No value and no column of the list for company" })
    );
    let (s, _) = w.act(&c, "start").await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    let body = json!({ "version": 1, "campaign": draft(json!({ "company": "Acme of {{name}}" })) });
    let path = format!("/campaigns/{c}");
    let (s, _) = w.call(Method::PUT, &path, Some(body.clone())).await;
    assert_eq!(s, StatusCode::CONFLICT, "an old version is refused");
    let (_, now) = w.get(&path).await;
    let mut body = body;
    body["version"] = now["version"].clone();
    let (s, r) = w.call(Method::PUT, &path, Some(body)).await;
    assert_eq!(s, StatusCode::OK, "{r}");

    // A test goes to someone else with the values of the list, and is not part of the campaign.
    let (s, r) = w
        .post(&format!("{path}/test"), json!({ "to": "me@acme.com" }))
        .await;
    assert_eq!(s, StatusCode::CREATED, "{r}");
    assert_eq!(r["status"], "queued");
    let v = w.sent_to("me@acme.com").await[0]["values"].clone();
    assert_eq!(v["subject"], "[Test] Welcome, Asha");
    assert_eq!(
        (&v["origin"], &v["campaign"]),
        (&json!("test"), &Value::Null)
    );
    let (s, r) = w
        .post(&format!("{path}/test"), json!({ "to": "nobody" }))
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{r}");

    let (_, r) = w.act(&c, "start").await;
    assert_eq!(r["counts"], json!({ "queued": 1 }), "{r}");
    assert_eq!(r["values"]["template"], "welcome");
    let v = w.sent_to("a@x.com").await[0]["values"].clone();
    assert!(
        v["body"]
            .as_str()
            .unwrap()
            .contains("You joined Acme of Asha."),
        "{v}"
    );
    w.h.drop().await;
}

#[tokio::test]
async fn it_waits_for_its_moment_and_comes_again() {
    let (w, _, _) = world().await;
    let mut d = letter();
    d["people"] = json!("email,name,city\na@x.com,Asha,Pune\nb@x.com,Ben,Goa");
    d["sendAt"] = json!(at(-24));
    d["repeatDays"] = json!(7);
    let c = id(&w.made(d.clone()).await);
    let (s, r) = w.act(&c, "start").await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(r["values"]["status"], "scheduled");
    w.round().await;
    assert!(w.messages().await.is_empty());

    // A planned one needs a moment; it can be changed, and is not deleted before it is cancelled.
    let path = format!("/campaigns/{c}");
    let mut change = d.clone();
    change["sendAt"] = json!("");
    let body = json!({ "version": r["version"], "campaign": change });
    let (s, r) = w.call(Method::PUT, &path, Some(body)).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{r}");
    let (s, _) = w.call(Method::DELETE, &path, None).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);

    // Paused, it goes on at the same moment.
    assert_eq!(w.act(&c, "pause").await.1["values"]["status"], "paused");
    assert_eq!(w.act(&c, "resume").await.1["values"]["status"], "scheduled");

    let due = at(1);
    w.force(&c, doc! { "values.sendAt": &due }).await;
    w.round().await;
    let (_, r) = w.get(&path).await;
    assert_eq!(r["counts"], json!({ "queued": 2 }));
    assert_eq!(
        (&r["values"]["status"], &r["values"]["run"]),
        (&json!("scheduled"), &json!(1))
    );
    let next = crate::rules::millis(r["values"]["sendAt"].as_str().unwrap()).unwrap();
    assert_eq!(
        next - crate::rules::millis(&due).unwrap(),
        7 * crate::rules::DAY_MS
    );
    w.round().await;
    assert_eq!(w.messages().await.len(), 2);

    // The next run writes to everyone again.
    w.force(&c, doc! { "values.sendAt": at(1) }).await;
    w.round().await;
    assert_eq!(w.messages().await.len(), 4);
    let (s, r) = w.act(&c, "cancel").await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(r["values"]["status"], "cancelled");
    assert!(r["values"]["finishedAt"].is_string());
    assert_eq!(r["counts"], json!({ "cancelled": 4 }));
    w.h.drop().await;
}

#[tokio::test]
async fn a_stop_holds_and_nobody_gets_it_twice() {
    let (w, _, _) = world().await;
    let mut d = letter();
    d["people"] = json!("email,name,city\na@x.com,Asha,Pune\nb@x.com,Ben,Goa");
    let c = id(&w.made(d).await);
    w.act(&c, "start").await;

    // A sender died after it wrote to Asha and before it wrote that down; Ben is still taken by it.
    let people = w.h.records.db.collection::<Document>("_campaign_people");
    people
        .update_many(doc! {}, doc! { "$set": { "run": 0_i64 } })
        .await
        .unwrap();
    people
        .update_one(
            doc! { "to": "b@x.com" },
            doc! { "$set": { "takenAt": mongodb::bson::DateTime::now() } },
        )
        .await
        .unwrap();
    w.force(&c, doc! { "values.status": "sending" }).await;
    w.round().await;
    let (_, r) = w.get(&format!("/campaigns/{c}")).await;
    assert_eq!(
        (&r["values"]["status"], &r["people"]["left"]),
        (&json!("sending"), &json!(1))
    );
    assert_eq!(w.messages().await.len(), 2);

    // Paused, the schedule leaves it alone; it goes on with who is left.
    w.act(&c, "pause").await;
    people
        .update_many(
            doc! {},
            doc! { "$set": { "takenAt": mongodb::bson::DateTime::from_millis(0) } },
        )
        .await
        .unwrap();
    w.round().await;
    let (_, r) = w.act(&c, "resume").await;
    assert_eq!(
        (&r["values"]["status"], &r["values"]["run"]),
        (&json!("sent"), &json!(1))
    );
    assert_eq!(w.messages().await.len(), 2);

    // A failed message goes again from the campaign.
    let first = id(&w.sent_to("a@x.com").await[0]);
    w.answer(
        "messages",
        &first,
        1,
        json!({ "status": "failed", "error": "421" }),
    )
    .await;
    let (s, r) = w.act(&c, "retry").await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(
        r["retried"],
        json!({ "queued": 1, "held": 0, "refused": 0, "left": 0 })
    );
    w.h.drop().await;
}

#[tokio::test]
async fn it_stops_by_itself_when_the_message_cannot_go() {
    let (w, _, _) = world().await;
    let promo = w
        .seed(
            "templates",
            json!({ "name": "sale_sms", "channel": "sms", "category": "marketing", "body": "Sale in {{1}}", "status": "approved", "active": true }),
        )
        .await;
    let d = json!({ "name": "SMS", "message": { "channel": "sms", "template": promo, "vars": { "1": "{{city}}" } }, "people": "Phone,City\n+91 98765 43210,Pune" });
    let c = id(&w.made(d).await);
    let (_, rules) = w.get("/sending-rules").await;
    let version = rules["items"][1]["version"].clone();
    let (s, r) = w
        .boss(
            Method::PUT,
            "/sending-rules/sms",
            Some(json!({ "version": version, "rules": { "dailyCap": 1, "rateMarketing": 0.25, "paused": true } })),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    let (_, r) = w.get(&format!("/campaigns/{c}/check")).await;
    assert_eq!(
        (&r["cost"], &r["room"], &r["days"]),
        (&json!(0.25), &json!(1), &json!(1)),
        "{r}"
    );
    assert!(r["warnings"][0].as_str().unwrap().contains("paused"));
    assert_eq!(r["preview"]["text"], "Sale in Pune");

    // The template is switched off after the start was planned.
    let template = w.h.records.coll("templates");
    template
        .update_one(
            doc! { "_id": &promo },
            doc! { "$set": { "values.active": false } },
        )
        .await
        .unwrap();
    w.force(
        &c,
        doc! { "values.status": "scheduled", "values.sendAt": at(1) },
    )
    .await;
    w.round().await;
    let (_, r) = w.get(&format!("/campaigns/{c}")).await;
    assert_eq!(r["values"]["status"], "paused");
    assert_eq!(r["values"]["error"], "This template is switched off");
    template
        .update_one(
            doc! { "_id": &promo },
            doc! { "$set": { "values.active": true } },
        )
        .await
        .unwrap();
    // On again: the channel is paused, so the message waits; cancelling takes it back.
    let (_, r) = w.act(&c, "resume").await;
    assert_eq!(r["counts"], json!({ "held": 1 }), "{r}");
    w.force(
        &c,
        doc! { "values.status": "cancelled", "values.finishedAt": null },
    )
    .await;
    w.round().await;
    let (_, r) = w.get(&format!("/campaigns/{c}")).await;
    assert_eq!(r["counts"], json!({ "cancelled": 1 }));
    w.h.drop().await;
}

#[tokio::test]
async fn a_wrong_campaign_is_not_saved() {
    let (w, _, _) = world().await;
    let code = w
        .seed(
            "templates",
            json!({ "name": "login_code", "channel": "sms", "category": "authentication", "body": "Code {{1}}", "status": "approved", "active": true }),
        )
        .await;
    let base = letter();
    let with = |key: &str, v: Value| {
        let mut d = base.clone();
        d[key] = v;
        d
    };
    for (draft, field) in [
        (with("name", json!(" ")), "name"),
        (with("repeatDays", json!(91)), "repeatDays"),
        (with("sendAt", json!(at(1))), "sendAt"),
        (with("people", json!("nobody, none")), "people"),
        (
            with(
                "message",
                json!({ "channel": "email", "subject": "x", "body": "x", "bcc": "a@x.com" }),
            ),
            "bcc",
        ),
        (
            with("message", json!({ "channel": "sms", "template": code })),
            "category",
        ),
        (with("message", json!({ "channel": "fax" })), "channel"),
    ] {
        let (s, r) = w.post("/campaigns", draft).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{field}: {r}");
        assert!(r["fields"].get(field).is_some(), "{field}: {r}");
    }
    let many: String = (0..10_001).map(|n| format!("p{n}@x.com\n")).collect();
    let (s, r) = w.post("/campaigns", with("people", json!(many))).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{r}");

    // Nobody on the list yet; then more are added; another channel needs a new list.
    let made = w.made(with("people", json!(""))).await;
    let c = id(&made);
    let (s, r) = w.act(&c, "start").await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{r}");
    assert!(r["fields"].get("people").is_some(), "{r}");
    let path = format!("/campaigns/{c}");
    let save = |version: Value, d: Value| json!({ "version": version, "campaign": d });
    let (_, r) = w
        .call(
            Method::PUT,
            &path,
            Some(save(made["version"].clone(), base.clone())),
        )
        .await;
    let mut more = with(
        "people",
        json!("email,city\nASHA@x.com,Pune\nnew@x.com,Pune"),
    );
    more["addPeople"] = json!(true);
    let (s, r) = w
        .call(Method::PUT, &path, Some(save(r["version"].clone(), more)))
        .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(r["people"]["total"], 4);
    assert_eq!(r["list"]["duplicates"], 1);
    let sms = json!({ "name": "x", "message": { "channel": "sms", "body": "x" } });
    let (s, r) = w
        .call(Method::PUT, &path, Some(save(r["version"].clone(), sms)))
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{r}");
    w.h.drop().await;
}

#[tokio::test]
async fn a_large_one_needs_an_admin_and_others_stay_out() {
    let (w, _, _) = world().await;
    let many: String = (0..201).map(|n| format!("p{n}@x.com\n")).collect();
    let c = id(
        &w.made(json!({ "name": "All", "message": { "channel": "email", "subject": "Hi", "body": "Hi" }, "people": many }))
            .await,
    );
    let (_, r) = w.get(&format!("/campaigns/{c}/check")).await;
    assert_eq!(r["needsAdmin"], true);
    assert_eq!(w.act(&c, "start").await.0, StatusCode::FORBIDDEN);
    let path = format!("/campaigns/{c}/do/start");
    let (s, r) = w.boss(Method::POST, &path, Some(json!({}))).await;
    assert_eq!(s, StatusCode::OK, "{r}");
    while w.get(&format!("/campaigns/{c}")).await.1["values"]["status"] == "sending" {
        w.round().await;
    }
    let (_, r) = w.get("/campaigns").await;
    assert_eq!(r["items"][0]["counts"], json!({ "queued": 201 }));

    // Another organization neither sees nor touches it.
    w.h.send(org_event("beta", 1, "Beta")).await;
    let joined = member_event("beta", "bo@beta.com", "admin", &["communications"], 1);
    w.h.send(joined).await;
    let bo = sso("bo@beta.com", false);
    for (method, path) in [
        (Method::GET, format!("/api/o/beta/campaigns/{c}")),
        (Method::GET, format!("/api/o/beta/campaigns/{c}/check")),
        (Method::POST, format!("/api/o/beta/campaigns/{c}/do/copy")),
        (Method::DELETE, format!("/api/o/beta/campaigns/{c}")),
    ] {
        let body = (method == Method::POST).then(|| json!({}));
        let (s, _) = w.h.call(method, &path, body, Some(&bo)).await;
        assert_eq!(s, StatusCode::NOT_FOUND, "{path}");
    }
    let (s, _) =
        w.h.call(
            Method::GET,
            &format!("/api/o/{ORG}/campaigns"),
            None,
            Some(&bo),
        )
        .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    w.h.drop().await;
}

#[tokio::test]
async fn a_campaign_without_a_message_says_what_is_missing() {
    let (w, _, _) = world().await;
    let c = id(&w.made(letter()).await);
    w.force(&c, doc! { "values.message": "Sample text" }).await;
    let (s, r) = w.get(&format!("/campaigns/{c}/check")).await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(r["ready"], false);
    assert!(r["errors"]["subject"].is_string(), "{r}");
    let (s, _) = w.act(&c, "start").await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    w.h.drop().await;
}

#[tokio::test]
async fn an_ai_app_runs_a_campaign() {
    let (w, _, _) = world().await;
    let mut mcp = w.h.mcp().await;
    let draft = json!({ "name": "AI", "message": { "channel": "sms", "body": "Hi {{name}}", "category": "service" }, "people": "phone,name\n+919876543210,Asha" });
    let save = mcp
        .call(
            "save_campaign",
            json!({ "org": ORG, "reason": "Asked to", "campaign": draft }),
        )
        .await
        .unwrap();
    let c = id(&save);
    let look = mcp
        .call("check_campaign", json!({ "org": ORG, "campaign_id": c }))
        .await
        .unwrap();
    assert_eq!(look["reach"], 1, "{look}");
    let test = json!({ "org": ORG, "reason": "Asked to", "confirm": true, "campaign_id": c, "to": "+919876543211" });
    let sent = mcp.call("send_campaign_test", test).await.unwrap();
    assert_eq!(sent["status"], "queued");
    let act = |action: &str| json!({ "org": ORG, "reason": "Asked to", "confirm": true, "campaign_id": c, "action": action });
    let done = mcp.call("change_campaign", act("start")).await.unwrap();
    assert_eq!(done["counts"], json!({ "queued": 1 }));
    let all = mcp
        .call("list_campaigns", json!({ "org": ORG }))
        .await
        .unwrap();
    assert_eq!(all["items"][0]["values"]["status"], "sent");
    let one = json!({ "org": ORG, "campaign_id": c });
    let one = mcp.call("get_campaign", one).await.unwrap();
    assert_eq!(one["people"]["some"][0]["values"]["name"], "Asha");
    let gone = json!({ "org": ORG, "reason": "Asked to", "confirm": true, "campaign_id": c });
    mcp.call("delete_campaign", gone).await.unwrap();
    w.h.drop().await;
}
