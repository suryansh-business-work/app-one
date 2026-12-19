//! The response cache with a store in memory: the same answers as without it, whoever writes and whatever breaks.

use super::{Harness, member_event, org_event, sso};
use crate::cache::{MAX_ENTRY, Memory};
use crate::events::Envelope;
use crate::records::Actor;
use crate::testdata::{LINKED, OWNED, SAMPLE};
use axum::http::{Method, StatusCode};
use mongodb::bson::{DateTime, doc};
use serde_json::{Value, json};
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

const LIST: &str = "/api/o/demo/m/deals?pageSize=100";
const BOARD: &str = "/api/o/demo/m/deals/board";
const SUMMARY: &str = "/api/o/demo/summary?today=2026-12-12";

async fn cached(def: &str, sso: bool) -> (Harness, Arc<Memory>) {
    let store = Arc::new(Memory::default());
    let h = Harness::cached(def, sso, true, None, store.clone()).await;
    (h, store)
}

async fn hits(h: &Harness) -> u64 {
    h.get("/health").await.1["cache"]["hits"].as_u64().unwrap()
}

async fn ok(h: &Harness, path: &str) -> Value {
    let (s, v) = h.get(path).await;
    assert_eq!(s, StatusCode::OK, "{path}: {v}");
    v
}

async fn make(h: &Harness, module: &str, values: Value) -> Value {
    let path = format!("/api/o/demo/m/{module}");
    let (s, v) = h.post(&path, json!({ "values": values })).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v
}

/// The names in the list, the cards on the board, and the won value of the overview.
async fn seen(h: &Harness) -> (Vec<String>, i64, f64) {
    let list = ok(h, LIST).await;
    let mut names: Vec<String> = list["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["values"]["name"].as_str().unwrap().to_owned())
        .collect();
    names.sort();
    assert_eq!(list["total"], names.len());
    let columns = ok(h, BOARD).await["columns"].clone();
    let cards = columns.as_array().unwrap().iter();
    let cards = cards.map(|c| c["total"].as_i64().unwrap()).sum();
    let won = ok(h, SUMMARY).await["kpis"][0]["value"].as_f64().unwrap();
    (names, cards, won)
}

#[tokio::test]
async fn answers_are_kept_and_fresh_after_every_write() {
    let (h, store) = cached(SAMPLE, false).await;
    assert_eq!(seen(&h).await, (vec![], 0, 0.0));
    assert_eq!(hits(&h).await, 0);
    assert_eq!(seen(&h).await, (vec![], 0, 0.0));
    assert_eq!(hits(&h).await, 3);
    assert!(store.kept.lock().unwrap().values().all(|e| {
        let secs = e.ttl.as_secs();
        secs == 60 || (secs == 86_400 && e.key.contains(":g:"))
    }));
    // Another question is another answer.
    assert_eq!(ok(&h, "/api/o/demo/m/deals?q=zz").await["total"], 0);
    assert_eq!(hits(&h).await, 3);

    // The generic API: create, change, delete, restore. Every answer is asked for twice, kept the second time.
    let a = make(
        &h,
        "deals",
        json!({ "name": "A", "stage": "won", "value": 0.1 }),
    )
    .await;
    let path = format!("/api/o/demo/m/deals/{}", a["id"].as_str().unwrap());
    let twice = async |names: &[&str], won: f64| {
        let want: Vec<String> = names.iter().map(|n| (*n).to_owned()).collect();
        let cards = i64::try_from(want.len()).unwrap();
        for _ in 0..2 {
            assert_eq!(seen(&h).await, (want.clone(), cards, won));
        }
    };
    twice(&["A"], 0.1).await;
    let body = json!({ "values": { "name": "B", "stage": "won", "value": 0.3 }, "version": 1 });
    assert_eq!(h.put(&path, body).await.0, StatusCode::OK);
    twice(&["B"], 0.3).await;
    assert_eq!(
        h.call(Method::DELETE, &path, None, None).await.0,
        StatusCode::NO_CONTENT
    );
    twice(&[], 0.0).await;
    assert_eq!(ok(&h, "/api/o/demo/m/deals?deleted=1").await["total"], 1);
    let restore = format!("{path}/restore");
    assert_eq!(h.post(&restore, json!({})).await.0, StatusCode::OK);
    twice(&["B"], 0.3).await;
    assert_eq!(ok(&h, "/api/o/demo/m/deals?deleted=1").await["total"], 0);

    // An extension that writes past `records.rs`: many at once, one at a time, and in its own transaction.
    let r = &h.records;
    let deals = r.coll("deals");
    let row = |id: &str, name: &str| {
        doc! { "_id": id, "orgId": "demo", "values": { "name": name, "stage": "won", "value": 1 }, "version": 1_i64,
        "createdAt": DateTime::now(), "updatedAt": DateTime::now(), "deletedAt": null }
    };
    deals
        .insert_many([row("c", "C"), row("d", "D")])
        .await
        .unwrap();
    twice(&["B", "C", "D"], 2.3).await;
    deals
        .update_many(
            doc! { "values.value": 1 },
            doc! { "$set": { "values.value": 2 } },
        )
        .await
        .unwrap();
    twice(&["B", "C", "D"], 4.3).await;
    let gone = deals.find_one_and_delete(doc! { "_id": "c", "orgId": "demo" });
    assert!(gone.await.unwrap().is_some());
    twice(&["B", "D"], 2.3).await;

    let mut tx = r.client.start_session().await.unwrap();
    tx.start_transaction().await.unwrap();
    deals
        .insert_one(row("e", "E"))
        .session(&mut tx)
        .await
        .unwrap();
    twice(&["B", "D"], 2.3).await; // not committed yet
    tx.commit_transaction().await.unwrap();
    twice(&["B", "D", "E"], 3.3).await;
    let before = hits(&h).await;
    tx.start_transaction().await.unwrap();
    let all = deals.delete_many(doc! { "orgId": "demo" });
    all.session(&mut tx).await.unwrap();
    tx.abort_transaction().await.unwrap();
    twice(&["B", "D", "E"], 3.3).await;
    assert_eq!(hits(&h).await - before, 6); // nothing happened, so nothing is read again

    // Generations Redis lost do not bring old answers back.
    let is_answer = |k: &String, _: &mut crate::cache::Entry| k.contains(":a:");
    store.kept.lock().unwrap().retain(is_answer);
    let before = hits(&h).await;
    seen(&h).await;
    assert_eq!(hits(&h).await, before);
    h.drop().await;
}

#[tokio::test]
async fn reactions_and_lists_of_an_organization_count_too() {
    // The sample with a reaction and a list organizations change.
    let mut def: Value = serde_json::from_str(SAMPLE).unwrap();
    def["reactions"] = json!([{ "on": "hr.offers.created", "action": "create", "module": "deals", "set": { "name": "$title" } }]);
    def["optionLists"] = json!([{ "id": "stages", "name": "Stages", "description": "Steps.",
        "options": [{ "value": "new", "label": "New" }, { "value": "won", "label": "Won" }] }]);
    let stage = &mut def["modules"][0]["fields"][1];
    stage["optionList"] = json!("stages");
    stage.as_object_mut().unwrap().remove("options");
    let lists = json!({ "id": "lists", "label": "Lists", "kind": "lists" });
    def["sections"].as_array_mut().unwrap().push(lists);
    let (h, _) = cached(&def.to_string(), false).await;
    seen(&h).await;
    h.send(Envelope::new(
        "hr.offers.created",
        "hr",
        "demo",
        "",
        0,
        json!({ "id": "o1", "title": "From HR", "values": {} }),
    ))
    .await;
    assert_eq!(seen(&h).await.0, ["From HR"]);
    let label = async || ok(&h, BOARD).await["columns"][0]["label"].clone();
    assert_eq!(label().await, "New");
    let (s, v) = h
        .put(
            "/api/o/demo/lists/stages",
            json!({ "options": [{ "value": "new", "label": "Fresh" }, { "value": "won", "label": "Won" }], "version": 0 }),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(label().await, "Fresh");
    assert_eq!(ok(&h, SUMMARY).await["charts"][0]["labels"][0], "Fresh");
    h.drop().await;
}

#[tokio::test]
async fn linked_titles_stay_right() {
    let (h, _) = cached(LINKED, false).await;
    let team = make(&h, "teams", json!({ "name": "Ops" })).await;
    let person = json!({ "name": "Asha", "email": "a@x.co", "team": team["id"] });
    make(&h, "employees", person).await;
    let title = async || {
        ok(&h, SUMMARY).await; // kept as well
        let list = ok(&h, "/api/o/demo/m/employees").await;
        let chart = ok(&h, SUMMARY).await["charts"][0]["labels"][0].clone();
        assert_eq!(list["items"][0]["refs"]["team"]["title"], chart);
        chart
    };
    assert_eq!(title().await, "Ops");
    let path = format!("/api/o/demo/m/teams/{}", team["id"].as_str().unwrap());
    let body = json!({ "values": { "name": "Operations" }, "version": 1 });
    assert_eq!(h.put(&path, body).await.0, StatusCode::OK);
    assert_eq!(title().await, "Operations");
    h.drop().await;
}

#[tokio::test]
async fn nobody_gets_the_answer_of_somebody_else() {
    let (h, store) = cached(OWNED, true).await;
    for org in ["acme", "globex"] {
        h.send(org_event(org, 1, org)).await;
        for (who, role) in [("boss", "owner"), ("asha", "member"), ("ravi", "member")] {
            let email = format!("{who}@x.co");
            h.send(member_event(org, &email, role, &["employee"], 1))
                .await;
        }
    }
    let as_who = async |who: &str, method: Method, path: &str, body: Option<Value>| {
        let cookie = sso(&format!("{who}@x.co"), false);
        h.call(method, path, body, Some(&cookie)).await
    };
    for (who, org, amount) in [
        ("asha", "acme", 1),
        ("ravi", "acme", 20),
        ("asha", "globex", 300),
    ] {
        let values =
            json!({ "title": format!("{who} {org}"), "employee": "x@x.co", "amount": amount });
        let path = format!("/api/o/{org}/m/claims");
        let body = Some(json!({ "values": values }));
        assert_eq!(
            as_who(who, Method::POST, &path, body).await.0,
            StatusCode::CREATED
        );
    }
    let sees = async |who: &str, org: &str| {
        let list = as_who(who, Method::GET, &format!("/api/o/{org}/m/claims"), None).await;
        let sum = as_who(who, Method::GET, &format!("/api/o/{org}/summary"), None).await;
        (
            list.1["total"].as_i64().unwrap(),
            sum.1["kpis"][0]["value"].as_f64().unwrap(),
        )
    };
    for _ in 0..2 {
        assert_eq!(sees("boss", "acme").await, (2, 21.0));
        assert_eq!(sees("asha", "acme").await, (1, 1.0));
        assert_eq!(sees("ravi", "acme").await, (1, 20.0));
        assert_eq!(sees("boss", "globex").await, (1, 300.0));
        assert_eq!(sees("asha", "globex").await, (1, 300.0));
        assert_eq!(sees("ravi", "globex").await, (0, 0.0));
    }
    assert_eq!(hits(&h).await, 12);
    // Permissions are never kept: someone who lost the portal gets nothing, kept answer or not.
    h.send(member_event("acme", "asha@x.co", "member", &["hr"], 2))
        .await;
    let before = store.asked.load(Ordering::Relaxed);
    for path in ["/api/o/acme/m/claims", "/api/o/acme/summary"] {
        let (s, _) = as_who("asha", Method::GET, path, None).await;
        assert_eq!(s, StatusCode::FORBIDDEN);
    }
    assert_eq!(store.asked.load(Ordering::Relaxed), before);
    // A write in one organization leaves the other's answers.
    let before = hits(&h).await;
    let body = json!({ "values": { "title": "more", "amount": 4 } });
    as_who("ravi", Method::POST, "/api/o/acme/m/claims", Some(body)).await;
    assert_eq!(sees("boss", "globex").await, (1, 300.0));
    assert_eq!(hits(&h).await - before, 2);
    assert_eq!(sees("ravi", "acme").await, (2, 24.0));
    assert_eq!(sees("boss", "acme").await, (3, 25.0));
    h.drop().await;
}

#[tokio::test]
async fn private_records_errors_and_large_answers_are_not_kept() {
    let mut def: Value = serde_json::from_str(SAMPLE).unwrap();
    def["modules"][0]["fields"][2]["private"] = json!(true);
    let (h, store) = cached(&def.to_string(), false).await;
    let values = json!({ "name": "Pay", "stage": "won", "value": 777_555 });
    make(&h, "deals", values).await;
    assert_eq!(seen(&h).await.2, 777_555.0);
    assert!(store.answers().is_empty());
    h.drop().await;

    let (h, store) = cached(SAMPLE, false).await;
    for path in [
        "/api/o/demo/m/deals?sort=nope",
        "/api/o/demo/m/deals/board?f.name=nope",
        "/api/o/demo/summary?today=nope",
    ] {
        for _ in 0..2 {
            assert_eq!(h.get(path).await.0, StatusCode::BAD_REQUEST, "{path}");
        }
    }
    assert!(store.answers().is_empty());
    // One record longer than an entry may be: read every time, and right every time.
    let long = "x".repeat(MAX_ENTRY + 1);
    let row = doc! { "_id": "big", "orgId": "demo", "values": { "name": &long }, "version": 1_i64,
    "createdAt": DateTime::now(), "updatedAt": DateTime::now(), "deletedAt": null };
    h.records.coll("deals").insert_one(row).await.unwrap();
    for _ in 0..2 {
        let list = ok(&h, LIST).await;
        assert_eq!(list["items"][0]["values"]["name"], long.as_str());
    }
    assert!(store.answers().is_empty());
    h.drop().await;
}

#[tokio::test]
async fn works_while_redis_is_down_or_slow() {
    let (h, store) = cached(SAMPLE, false).await;
    let names = async || seen(&h).await.0;
    make(&h, "deals", json!({ "name": "A" })).await;
    assert_eq!(names().await, ["A"]);
    for trouble in [&store.broken, &store.hangs] {
        trouble.store(true, Ordering::Relaxed);
        let started = Instant::now();
        let asked = store.asked.load(Ordering::Relaxed);
        for _ in 0..5 {
            assert_eq!(names().await.len(), 1);
        }
        let n = names().await;
        let old = h.records.list("demo", "deals", &page()).await.unwrap().0;
        let next = format!("{}+", n[0]);
        let values = json!({ "name": next }).as_object().unwrap().clone();
        let who = Actor::person("a@x.co");
        let (id, version) = (&old[0].id, old[0].version);
        h.records
            .update("demo", "deals", id, &values, version, &who)
            .await
            .unwrap();
        assert_eq!(names().await, std::slice::from_ref(&next));
        // One failure is enough: nobody waits for it again.
        assert_eq!(store.asked.load(Ordering::Relaxed), asked + 1);
        assert!(started.elapsed() < Duration::from_secs(5));
        assert_eq!(h.get("/health").await.1["cache"]["status"], "down");
        assert_eq!(h.get("/health").await.0, StatusCode::OK);
        if trouble.swap(false, Ordering::Relaxed) {
            // Back again: what changed meanwhile is told first, so the answers from before are not found.
            assert!(h.records.cache.heal().await);
            assert_eq!(names().await, [next]);
            assert_eq!(h.get("/health").await.1["cache"]["status"], "ok");
        }
    }
    h.drop().await;
}

fn page() -> crate::records::ListQuery {
    crate::records::ListQuery {
        page: 1,
        page_size: 10,
        ..Default::default()
    }
}

/// Many people write and read at once: whoever saved something finds it in the next list.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn never_older_than_what_was_saved() {
    let (h, _) = cached(SAMPLE, false).await;
    let done = Arc::new(std::sync::atomic::AtomicU64::new(0));
    let work = (0..8).map(|w| {
        let (records, done) = (h.records.clone(), done.clone());
        tokio::spawn(async move {
            for n in 0..12 {
                let values = json!({ "name": format!("{w}-{n}") });
                let values = values.as_object().unwrap();
                let who = Actor::person("a@x.co");
                records
                    .create("demo", "deals", values, None, &who)
                    .await
                    .unwrap();
                let saved = done.fetch_add(1, Ordering::SeqCst) + 1;
                let (_, total) = records.list("demo", "deals", &page()).await.unwrap();
                assert!(total >= saved, "{total} of {saved}");
            }
        })
    });
    for w in futures::future::join_all(work).await {
        w.unwrap();
    }
    h.drop().await;
}
