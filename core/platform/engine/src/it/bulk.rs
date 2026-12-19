//! Deleting many records and undoing it, and the change log, through the API and as tools.

use super::{Harness, member_event, org_event, sso};
use axum::http::{Method, StatusCode};
use mongodb::bson::{DateTime, Document, doc};
use serde_json::{Value, json};

struct World {
    h: Harness,
    owner: String,
    member: String,
}

/// Claims belong to a person each; `note` is private.
async fn world() -> World {
    let def = crate::testdata::OWNED.replacen(
        r#"{ "key": "amount""#,
        r#"{ "key": "note", "label": "Note", "type": "text", "private": true }, { "key": "amount""#,
        1,
    );
    let h = Harness::new(&def, true, true).await;
    for org in ["acme", "other"] {
        h.send(org_event(org, 1, org)).await;
    }
    for (email, role) in [("asha@acme.com", "owner"), ("ravi@acme.com", "member")] {
        h.send(member_event("acme", email, role, &["employee"], 1))
            .await;
    }
    World {
        h,
        owner: sso("asha@acme.com", false),
        member: sso("ravi@acme.com", false),
    }
}

impl World {
    async fn call(
        &self,
        who: &str,
        m: Method,
        path: &str,
        body: Option<Value>,
    ) -> (StatusCode, Value) {
        let path = format!("/api/o/acme{path}");
        self.h.call(m, &path, body, Some(who)).await
    }

    async fn claim(&self, who: &str, title: &str, of: &str) -> Value {
        let body =
            json!({ "values": { "title": title, "employee": of, "amount": 5, "note": "Private" } });
        let (s, v) = self.call(who, Method::POST, "/m/claims", Some(body)).await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        v
    }

    async fn total(&self, query: &str) -> Value {
        let path = format!("/m/claims?{query}");
        self.call(&self.owner, Method::GET, &path, None).await.1["total"].clone()
    }

    async fn delete(&self, who: &str, which: Value) -> (StatusCode, Value) {
        let path = "/bulk-delete/claims";
        self.call(who, Method::POST, path, Some(which)).await
    }

    async fn job(&self, who: &str, id: &Value) -> Value {
        let path = format!("/jobs/{}", id.as_str().unwrap());
        self.call(who, Method::GET, &path, None).await.1
    }

    async fn undo(&self, who: &str, id: &Value) -> (StatusCode, Value) {
        let path = format!("/jobs/{}/undo", id.as_str().unwrap());
        self.call(who, Method::POST, &path, Some(json!({}))).await
    }
}

#[tokio::test]
async fn what_a_search_found_goes_as_a_job_and_comes_back() {
    let w = world().await;
    for i in 0..30 {
        w.claim(&w.owner, &format!("Taxi {i:02}"), "asha@acme.com")
            .await;
    }
    w.claim(&w.owner, "Hotel", "asha@acme.com").await;
    let view = json!({ "q": "taxi", "sort": "title", "dir": "asc" });
    for (bad, code) in [
        (json!({ "view": view, "count": 31 }), StatusCode::CONFLICT),
        (
            json!({ "view": view, "from": 5, "to": 2 }),
            StatusCode::BAD_REQUEST,
        ),
        (json!({ "ids": [] }), StatusCode::BAD_REQUEST),
        (json!({ "ids": ["x"] }), StatusCode::BAD_REQUEST),
    ] {
        assert_eq!(w.delete(&w.owner, bad).await.0, code);
    }
    // Rows 2 to 28 as the list shows them.
    let (s, job) = w
        .delete(
            &w.owner,
            json!({ "view": view, "from": 2, "to": 28, "count": 27 }),
        )
        .await;
    assert_eq!(
        (s, &job["total"], &job["label"]),
        (StatusCode::CREATED, &json!(27), &json!("Delete 27 claims"))
    );
    assert_eq!(
        w.undo(&w.owner, &job["id"]).await.0,
        StatusCode::CONFLICT,
        "still running"
    );
    assert_eq!(w.h.run_jobs().await, 2, "in slices");
    let done = w.job(&w.owner, &job["id"]).await;
    assert_eq!(
        (&done["status"], &done["succeeded"]),
        (&json!("completed"), &json!(27))
    );
    assert_eq!(
        (w.total("").await, w.total("q=taxi%2000").await),
        (json!(4), json!(1))
    );

    // One was brought back by hand and deleted again: the undo leaves that one alone.
    let (_, gone) = w
        .call(
            &w.owner,
            Method::GET,
            "/m/claims?deleted=1&q=taxi%2005",
            None,
        )
        .await;
    let path = format!("/m/claims/{}", gone["items"][0]["id"].as_str().unwrap());
    let back = w
        .call(
            &w.owner,
            Method::POST,
            &format!("{path}/restore"),
            Some(json!({})),
        )
        .await;
    assert_eq!(back.0, StatusCode::OK);
    w.call(&w.owner, Method::DELETE, &path, None).await;
    assert_eq!(
        w.undo(&w.member, &job["id"]).await.0,
        StatusCode::NOT_FOUND,
        "not theirs"
    );
    let (s, undo) = w.undo(&w.owner, &job["id"]).await;
    assert_eq!(
        (s, &undo["kind"]),
        (StatusCode::CREATED, &json!("bulk-restore")),
        "{undo}"
    );
    w.h.run_jobs().await;
    let done = w.job(&w.owner, &undo["id"]).await;
    assert_eq!(
        (&done["succeeded"], &done["stats"]["skipped"]),
        (&json!(26), &json!(1))
    );
    assert_eq!(w.total("").await, 30);
    assert_eq!(w.job(&w.owner, &job["id"]).await["result"]["undone"], true);
    assert_eq!(
        w.undo(&w.owner, &job["id"]).await.0,
        StatusCode::CONFLICT,
        "only once"
    );
    w.h.drop().await;
}

#[tokio::test]
async fn members_delete_only_their_own_and_undo_has_an_end() {
    let w = world().await;
    let hers = w.claim(&w.owner, "Hers", "asha@acme.com").await;
    let his = w.claim(&w.member, "His", "ravi@acme.com").await;
    let both = json!({ "ids": [hers["id"], his["id"]] });
    let (_, job) = w.delete(&w.member, both).await;
    assert_eq!(job["total"], 1);
    let path = "/api/o/other/bulk-delete/claims";
    let (s, _) =
        w.h.call(
            Method::POST,
            path,
            Some(json!({ "ids": [his["id"]] })),
            Some(&w.owner),
        )
        .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    w.h.run_jobs().await;
    assert_eq!(w.total("").await, 1);
    let jobs = w.h.records.db.collection::<Document>(crate::jobs::JOBS);
    let hour_ago = DateTime::from_millis(DateTime::now().timestamp_millis() - 3_600_000);
    jobs.update_many(doc! {}, doc! { "$set": { "finishedAt": hour_ago } })
        .await
        .unwrap();
    let (s, v) = w.undo(&w.member, &job["id"]).await;
    assert_eq!(s, StatusCode::CONFLICT);
    assert!(v["error"].as_str().unwrap().contains("Show deleted"), "{v}");
    w.h.drop().await;
}

#[tokio::test]
async fn the_change_log_says_who_changed_what() {
    let w = world().await;
    let hers = w.claim(&w.owner, "Hers", "asha@acme.com").await;
    let his = w.claim(&w.member, "His", "ravi@acme.com").await;
    let path = format!("/m/claims/{}", his["id"].as_str().unwrap());
    let values = json!({ "title": "x".repeat(400), "employee": "ravi@acme.com", "amount": 7, "note": "Secret" });
    let body = json!({ "version": 1, "values": values });
    let (s, _) = w.call(&w.owner, Method::PUT, &path, Some(body)).await;
    assert_eq!(s, StatusCode::OK);
    w.call(&w.owner, Method::DELETE, &path, None).await;

    let read = async |who: &str, query: &str| {
        w.call(who, Method::GET, &format!("/changes/claims?{query}"), None)
            .await
    };
    let (_, all) = read(&w.owner, "").await;
    let actions: Vec<&str> = all["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["action"].as_str().unwrap())
        .collect();
    assert_eq!(actions, ["deleted", "updated", "created", "created"]);
    let change = &all["items"][1];
    assert_eq!(
        (&change["by"], &change["record"]),
        (&json!("asha@acme.com"), &his["id"])
    );
    assert_eq!(change["fields"][0]["old"], "His");
    assert_eq!(
        change["fields"][0]["new"].as_str().unwrap().chars().count(),
        301
    );
    assert_eq!(
        change["fields"][1],
        json!({ "field": "note", "hidden": true })
    );
    assert_eq!(
        change["fields"][2],
        json!({ "field": "amount", "old": 5.0, "new": 7.0 })
    );
    assert!(!all.to_string().contains("Secret"));

    // As narrow as the list on screen, and as the person.
    for (query, n) in [
        ("q=hers", 1),
        ("field=amount", 1),
        ("action=created&by=RAVI", 1),
        ("deleted=1", 3),
        ("page=2", 0),
    ] {
        let (_, found) = read(&w.owner, query).await;
        assert_eq!(found["items"].as_array().unwrap().len(), n, "{query}");
    }
    assert_eq!(
        read(&w.member, "").await.1["total"],
        0,
        "his only claim is deleted"
    );
    let one = |r: &Value| format!("record={}", r["id"].as_str().unwrap());
    assert_eq!(read(&w.member, &one(&his)).await.1["total"], 3);
    assert_eq!(read(&w.member, &one(&hers)).await.0, StatusCode::NOT_FOUND);
    assert_eq!(
        read(&w.owner, "action=burnt").await.0,
        StatusCode::BAD_REQUEST
    );

    let mut mcp = w.h.mcp().await;
    let found = mcp
        .call(
            "record_changes",
            json!({ "org": "acme", "module": "claims", "action": "updated" }),
        )
        .await;
    assert_eq!(found.unwrap()["total"], 1);
    let ask = json!({ "org": "acme", "module": "claims", "ids": [hers["id"]], "reason": "Duplicate claim" });
    assert!(
        mcp.call("delete_records", ask.clone()).await.is_err(),
        "ask first"
    );
    let mut yes = ask;
    yes["confirm"] = json!(true);
    let job = mcp.call("delete_records", yes).await.unwrap();
    w.h.run_jobs().await;
    let state = mcp
        .call("get_job_status", json!({ "org": "acme", "id": job["job"] }))
        .await;
    assert_eq!(state.unwrap()["status"], "completed");
    w.h.drop().await;
}
