//! Saved reports, the state of mails, and targets on figures.

use super::*;
use crate::period::DAY_MS;

impl World {
    async fn target(&self, who: &str, key: &str, value: Value) -> (StatusCode, Value) {
        let path = format!("/analytics/targets/{key}");
        self.call(who, Method::PUT, &path, Some(json!({ "value": value })))
            .await
    }

    async fn report(&self, values: Value) -> String {
        let mut all = json!({ "name": "Money", "description": "For the board", "schedule": "on-demand", "days": "30",
            "pages": ["revenue", "costs"], "recipients": ["olga@acme.com", "Ana@acme.com", "ana@acme.com", "not an email"] });
        for (k, v) in values.as_object().unwrap() {
            all[k] = v.clone();
        }
        self.seed("reports", all).await
    }

    async fn paid_today(&self) {
        let today = crate::period::day_key(store::now(), 0);
        let paid =
            json!({ "reference": "P-1", "amount": 1000, "status": "captured", "paidOn": today });
        self.seed("revenue", paid).await;
    }
}

#[tokio::test]
async fn a_saved_report_is_made_when_opened_and_sent_by_hand() {
    let w = world().await;
    w.paid_today().await;
    let id = w.report(json!({})).await;
    let open = async |who: &str, id: &str| {
        let path = format!("/analytics/reports/{id}");
        w.call(who, Method::GET, &path, None).await
    };
    let (s, v) = open(&w.member, &id).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        (&v["name"], &v["window"]["days"]),
        (&json!("Money"), &json!(30))
    );
    let pages: Vec<&str> = v["pages"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["label"].as_str().unwrap())
        .collect();
    assert_eq!(pages, ["Revenue", "Costs"]);
    assert_eq!(v["pages"][0]["board"]["tiles"][0]["value"], 1000.0);
    assert_eq!(open(&w.owner, "nope").await.0, StatusCode::NOT_FOUND);

    let send = async |who: &str, id: &str| {
        let path = format!("/analytics/reports/{id}/send");
        w.call(who, Method::POST, &path, None).await
    };
    assert_eq!(send(&w.member, &id).await.0, StatusCode::FORBIDDEN);
    let (s, out) = send(&w.owner, &id).await;
    assert_eq!((s, &out["sent"]), (StatusCode::CREATED, &json!(2)), "{out}");
    let mails = w.deliveries().await;
    let mut to: Vec<&str> = mails
        .iter()
        .map(|m| m["values"]["recipient"].as_str().unwrap())
        .collect();
    to.sort_unstable();
    assert_eq!(to, ["ana@acme.com", "olga@acme.com"]);
    let first = &mails[0]["values"];
    assert_eq!(first["subject"], "Report: Money");
    let body = first["body"].as_str().unwrap();
    assert!(body.contains(">For the board</p>") && body.contains(">Revenue</h2>"));
    assert!(body.contains("href=") && body.contains("/o/acme/reports"));

    // Nobody to send to, or nothing in it.
    let nobody = w.report(json!({ "recipients": [] })).await;
    let empty = w.report(json!({ "pages": [] })).await;
    for id in [nobody, empty] {
        assert_eq!(send(&w.owner, &id).await.0, StatusCode::BAD_REQUEST);
    }
    w.h.drop().await;
}

#[tokio::test]
async fn saved_reports_go_out_on_schedule_and_their_state_is_shown() {
    let w = world().await;
    let sub = json!({ "name": "Olga", "email": "olga@acme.com", "pages": ["revenue"], "frequency": "weekly", "days": "7", "active": true });
    let sub = w.seed("mail-subscribers", sub).await;
    let off = json!({ "name": "Ana", "email": "ana@acme.com", "pages": ["revenue"], "frequency": "daily", "days": "7", "active": false });
    let off = w.seed("mail-subscribers", off).await;
    let daily = w.report(json!({ "schedule": "daily" })).await;
    let monthly = w.report(json!({ "schedule": "monthly" })).await;
    let by_hand = w.report(json!({})).await;
    let empty = w.report(json!({ "schedule": "daily", "pages": [] })).await;
    let state = async || w.get("/analytics/mail-state").await.1;
    assert_eq!(
        state().await[&daily]["nextAt"],
        Value::Null,
        "mails are off"
    );
    let on = json!({ "enabled": true, "time": "00:00", "weekday": 1, "offset": 0 });
    let path = "/analytics/mail-settings";
    let (s, _) = w.call(&w.owner, Method::PUT, path, Some(on)).await;
    assert_eq!(s, StatusCode::OK);
    let v = state().await;
    let now = iso(store::now());
    for id in [&sub, &daily, &monthly] {
        assert!(v[id]["nextAt"].as_str().unwrap() > now.as_str(), "{id}");
        assert_eq!(v[id]["lastSentAt"], Value::Null);
    }
    for id in [&off, &by_hand, &empty] {
        assert_eq!(v[id]["nextAt"], Value::Null, "{id}");
    }

    // Just made, nothing is owed; a day later the daily one is, once, to both of its people.
    let link = |org: &str| format!("https://analytics.example.test/o/{org}");
    assert_eq!(mails::run_due(&w.h.records, store::now(), link).await, 0);
    let tomorrow = store::now() + DAY_MS;
    let sent = mails::run_due(&w.h.records, tomorrow, link).await;
    assert!(sent >= 2, "{sent}");
    let mine = doc! { "source": format!("report:{daily}") };
    let deliveries = w.h.records.coll("deliveries");
    let count = async || deliveries.count_documents(mine.clone()).await.unwrap();
    assert_eq!(count().await, 2);
    assert_eq!(mails::run_due(&w.h.records, tomorrow, link).await, 0);
    assert_eq!(count().await, 2);
    let v = state().await;
    assert_eq!(v[&daily]["status"], "queued");
    assert!(v[&daily]["lastSentAt"].is_string());

    // What became of the mail is told by the portal that sent it.
    let failed = doc! { "$set": { "values.status": "failed", "values.error": "Mailbox full" } };
    deliveries.update_many(mine.clone(), failed).await.unwrap();
    let v = state().await;
    assert_eq!(
        (&v[&daily]["status"], &v[&daily]["error"]),
        (&json!("failed"), &json!("Mailbox full"))
    );
    w.h.drop().await;
}

#[tokio::test]
async fn figures_carry_their_target() {
    let w = world_with(true).await;
    w.paid_today().await;
    let (s, _) = w.target(&w.member, "revenue-collected", json!(900)).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    for (key, value, want) in [
        ("pets-fed", json!(1), StatusCode::NOT_FOUND),
        ("revenue-$where", json!(1), StatusCode::NOT_FOUND),
        ("revenue", json!(1), StatusCode::NOT_FOUND),
        ("testing-coverage", json!(90), StatusCode::FORBIDDEN),
        (
            "revenue-collected",
            json!(-1),
            StatusCode::UNPROCESSABLE_ENTITY,
        ),
    ] {
        assert_eq!(w.target(&w.owner, key, value).await.0, want, "{key}");
    }
    let (s, out) = w.target(&w.owner, "revenue-collected", json!(3000)).await;
    assert_eq!((s, &out["target"]), (StatusCode::OK, &json!(3000.0)));
    w.target(&w.owner, "product-sessions", json!(30)).await;
    let collected = async |days: i64| {
        let path = format!("/analytics/board/revenue?days={days}");
        w.get(&path).await.1["board"]["tiles"][0].clone()
    };
    // Set for a month, so a week is held to a part of it.
    assert_eq!(
        collected(7).await["target"],
        json!({ "goal": 3000.0, "line": 700.0, "met": true })
    );
    assert_eq!(collected(30).await["target"]["met"], false);
    let (_, product) = w.get("/analytics/product?days=30").await;
    let tiles = product["tiles"].as_array().unwrap();
    let sessions = tiles.iter().find(|t| t["key"] == "product-sessions");
    assert_eq!(sessions.unwrap()["target"]["line"], 30.0);
    w.target(&w.owner, "revenue-collected", Value::Null).await;
    assert!(collected(30).await.get("target").is_none());
    assert_eq!(w.told("analytics.targets.updated").await.len(), 3);
    w.h.drop().await;
}
