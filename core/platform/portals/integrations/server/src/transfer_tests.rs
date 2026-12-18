//! Downloading connections to a file and uploading it again: what the file shows, what comes back with its passphrase,
//! and what a wrong file says.

use crate::inbound_tests::harness;
use crate::mock_tests::{Seen, mock, ok};
use crate::routes_tests::{LIST, add, defaults, of, resend};
use crate::store;
use axum::http::StatusCode;
use mongodb::bson::doc;
use portal_engine::testing::Harness;
use serde_json::{Value, json};
use std::sync::Mutex;

const PASS: &str = "correct horse battery";

/// Two connections, downloaded with a passphrase (or without keys).
async fn file(h: &Harness, passphrase: &str) -> Value {
    resend(h, "Mail").await;
    let values = json!({ "api_key": "sg-secret", "from_email": "b@x.example" });
    add(h, "sendgrid", "Bulk", values).await;
    let body = json!({ "passphrase": passphrase });
    let (s, f) = h.post(&format!("{LIST}/export"), body).await;
    assert_eq!(s, StatusCode::OK, "{f}");
    f
}

async fn upload(h: &Harness, body: Value) -> (StatusCode, Value) {
    h.post(&format!("{LIST}/import"), body).await
}

async fn empty(h: &Harness) {
    let all = store::coll(&h.records.db);
    all.delete_many(doc! {}).await.unwrap();
}

/// The key a connection sends with, as the provider sees it.
async fn key_of(h: &Harness, id: &str, seen: &Mutex<Vec<Seen>>) -> String {
    h.post(&format!("{LIST}/{id}/test"), json!({})).await;
    let seen = seen.lock().unwrap();
    seen.last().unwrap().header("authorization").to_owned()
}

#[tokio::test]
async fn keys_travel_sealed_and_come_back_with_the_passphrase() {
    let (ctx, seen) = mock(vec![("/domains", ok(json!({ "data": [] })))]).await;
    let h = harness(ctx).await;
    let f = file(&h, PASS).await;
    let shown = f.to_string();
    let hidden = !shown.contains("re_secret") && !shown.contains("sg-secret");
    assert!(hidden, "{shown}");
    assert_eq!(
        json!([f["secrets"], f["organization"]]),
        json!(["sealed", "demo"])
    );
    empty(&h).await;

    // First only what would happen.
    let (s, p) = upload(&h, json!({ "file": f, "preview": true })).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(p["secrets"], "passphrase-needed");
    assert_eq!(
        p["planned"][0],
        json!({ "name": "Mail", "provider": "resend", "providerName": "Resend", "action": "add" })
    );
    assert_eq!(defaults(&h).await, vec![], "a preview saves nothing");

    let (_, r) = upload(&h, json!({ "file": f, "passphrase": PASS })).await;
    assert_eq!(
        json!([r["created"], r["updated"], r["skipped"], r["secrets"]]),
        json!([2, 0, [], "restored"])
    );
    assert_eq!(defaults(&h).await, of(&[("Mail", true), ("Bulk", false)]));
    let mail = r["connections"][0]["id"].as_str().unwrap().to_owned();
    assert_eq!(key_of(&h, &mail, &seen).await, "Bearer re_secret");

    // Once more: the same connections, not new ones.
    let (_, p) = upload(&h, json!({ "file": f, "preview": true })).await;
    let planned = p["planned"].as_array().unwrap();
    assert!(planned.iter().all(|x| x["action"] == "replace"), "{p}");
    let (_, r) = upload(&h, json!({ "file": f, "passphrase": PASS })).await;
    assert_eq!(json!([r["created"], r["updated"]]), json!([0, 2]));
    assert_eq!(r["connections"][0]["id"], json!(mail));

    // With the wrong passphrase they stay as they are.
    let (s, r) = upload(&h, json!({ "file": f, "passphrase": "something else" })).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(r["skipped"].as_array().unwrap().len(), 2);
    let why = r["skipped"][0]["reason"].as_str().unwrap();
    assert!(why.contains("passphrase does not open"), "{why}");
    assert_eq!(key_of(&h, &mail, &seen).await, "Bearer re_secret");
    h.drop().await;
}

#[tokio::test]
async fn without_keys_a_new_connection_waits_for_them_and_a_known_one_keeps_its_own() {
    let (ctx, seen) = mock(vec![("/domains", ok(json!({ "data": [] })))]).await;
    let h = harness(ctx).await;
    let f = file(&h, "").await;
    assert_eq!(f["secrets"], "left-out");
    let (_, r) = upload(&h, json!({ "file": f })).await;
    assert_eq!(json!([r["updated"], r["secrets"]]), json!([2, "left-out"]));
    let mail = r["connections"][0]["id"].as_str().unwrap().to_owned();
    let key = key_of(&h, &mail, &seen).await;
    assert_eq!(key, "Bearer re_secret", "the key it had");
    empty(&h).await;
    let (_, r) = upload(&h, json!({ "file": f })).await;
    let c = &r["connections"][0];
    assert_eq!(json!([r["created"], c["status"]]), json!([2, "error"]));
    let why = c["statusMessage"].as_str().unwrap();
    assert!(why.contains("without its secrets"), "{why}");
    h.drop().await;
}

#[tokio::test]
async fn a_file_that_is_wrong_says_what_is_wrong() {
    let (ctx, _) = mock(vec![]).await;
    let h = harness(ctx).await;
    let export = async |body: Value| h.post(&format!("{LIST}/export"), body).await;
    let (s, e) = export(json!({})).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    assert_eq!(e["error"], "No connections to download.");
    let f = file(&h, PASS).await;
    let (s, e) = export(json!({ "passphrase": "short" })).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    assert!(e["error"].as_str().unwrap().contains("at least 10"));
    let (_, all) = h.get(LIST).await;
    let (_, one) = export(json!({ "ids": [all["connections"][1]["id"]] })).await;
    let list = one["connections"].as_array().unwrap();
    assert!(list.len() == 1 && list[0]["name"] == "Bulk", "{one}");

    let with = |key: &str, value: Value| {
        let mut f = f.clone();
        f[key] = value;
        f
    };
    let many = json!(vec![f["connections"][0].clone(); 501]);
    let rounds = json!({ "iterations": 4_000_000_000_u64, "salt": "s" });
    let no_salt = json!({ "iterations": 600_000 });
    for (file, says) in [
        (json!({ "leads": [] }), "not a connections file"),
        (with("version", json!(2)), "newer version"),
        (with("connections", json!("none")), "lists no connections"),
        (with("connections", many), "at most 500"),
        (with("kdf", rounds), "key settings are damaged"),
        (with("kdf", no_salt), "key settings are damaged"),
    ] {
        let (s, e) = upload(&h, json!({ "file": file, "passphrase": PASS })).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{says}");
        assert!(e["error"].as_str().unwrap().contains(says), "{says}: {e}");
    }

    // The rest of a file is not lost for one bad entry; twice the same is one connection.
    let settings = json!({ "from_email": "n@x.example" });
    let mail = json!({ "provider": "resend", "name": "New", "config": settings });
    let mixed = with(
        "connections",
        json!([
            { "provider": "fax", "name": "Fax" },
            { "provider": "resend", "name": "Broken", "config": settings, "secrets": "%%" },
            mail, mail, { "provider": "resend" },
        ]),
    );
    let (_, p) = upload(&h, json!({ "file": mixed, "preview": true })).await;
    let planned = p["planned"].as_array().unwrap();
    let actions: Vec<&Value> = planned.iter().map(|x| &x["action"]).collect();
    assert_eq!(actions, ["add", "add", "replace"], "{p}");
    let (_, r) = upload(&h, json!({ "file": mixed, "passphrase": PASS })).await;
    assert_eq!(json!([r["created"], r["updated"]]), json!([1, 1]), "{r}");
    let skipped = r["skipped"].as_array().unwrap();
    let why: Vec<String> = skipped
        .iter()
        .map(|s| {
            let (name, reason) = (s["name"].as_str(), s["reason"].as_str());
            format!("{}: {}", name.unwrap(), reason.unwrap())
        })
        .collect();
    assert_eq!(why[0], "Fax: Unknown provider \"fax\".");
    assert_eq!(why[1], "Broken: The secrets are damaged.");
    assert!(why[2].starts_with("(no name): Give the connection a name"));
    h.drop().await;
}
