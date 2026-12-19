//! Suggested notes that a second person decides, and the audit of what people did.

use super::*;
use crate::audit::AUDIT;
use crate::suggestions::STORE;
use mongodb::bson::DateTime;

fn note(title: &str, body: &str) -> Value {
    json!({ "title": title, "body": body, "visibility": "everyone" })
}

fn suggest(title: &str, body: &str) -> Value {
    json!({ "note": note(title, body), "why": "Guests ask it" })
}

impl World {
    async fn decide(&self, who: &str, id: &Value, body: Value) -> (u16, Value) {
        let path = format!("suggestions/{}/decide", id.as_str().unwrap());
        self.refused(who, Method::POST, &path, body).await
    }

    /// Who did what, the last first.
    async fn did(&self) -> Vec<(String, String)> {
        let l = self.get(&self.amy, "audit").await;
        let word = |i: &Value, key: &str| i[key].as_str().unwrap().to_owned();
        l["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|i| (word(i, "action"), word(i, "detail")))
            .collect()
    }
}

#[tokio::test]
async fn a_second_person_decides_a_suggestion() {
    let w = world().await;
    let made = w
        .send(
            &w.sam,
            Method::POST,
            "suggestions",
            suggest("Pool", "Open 8 to 20."),
        )
        .await;
    assert_eq!(
        (&made["status"], &made["mayWithdraw"], &made["mayDecide"]),
        (&json!("waiting"), &json!(true), &json!(false))
    );
    assert!(w.finds(&w.cal, "pool").await.is_empty());
    // Who sees it, who decides it.
    assert_eq!(
        w.get(&w.cal, "suggestions").await,
        json!({ "items": [], "waiting": 0, "manager": false })
    );
    let all = w.get(&w.amy, "suggestions").await;
    assert_eq!(
        (&all["waiting"], &all["items"][0]["mayDecide"]),
        (&json!(1), &json!(true))
    );
    let yes = json!({ "approve": true, "reason": "Good" });
    assert_eq!(w.decide(&w.sam, &made["id"], yes.clone()).await.0, 403);
    let long = json!({ "approve": false, "reason": "x".repeat(501) });
    assert_eq!(w.decide(&w.amy, &made["id"], long).await.0, 400);
    assert_eq!(w.decide(&w.amy, &json!("nope"), yes.clone()).await.0, 409);
    let (status, done) = w.decide(&w.amy, &made["id"], yes.clone()).await;
    assert_eq!((status, &done["status"]), (200, &json!("approved")));
    assert_eq!(
        (&done["decidedBy"], &done["reason"]),
        (&json!(AMY), &json!("Good"))
    );
    assert_eq!(w.decide(&w.amy, &made["id"], yes.clone()).await.0, 409);
    assert_eq!(w.finds(&w.cal, "pool").await, ["Pool"]);
    let path = format!("notes/{}", done["note"].as_str().unwrap());
    let n = w.get(&w.cal, &path).await;
    assert_eq!((&n["by"], &n["updatedBy"]), (&json!(SAM), &json!(AMY)));

    // Other words for a note: they name the version read, and wait again when the note changed meanwhile.
    let mut change = suggest("Pool", "Open 9 to 21.");
    change["id"] = done["note"].clone();
    let (status, _) = w
        .refused(&w.cal, Method::POST, "suggestions", change.clone())
        .await;
    assert_eq!(status, 409);
    change["note"]["version"] = json!(1);
    let made = w
        .send(&w.cal, Method::POST, "suggestions", change.clone())
        .await;
    assert_eq!(made["was"], "Open 8 to 20.");
    let mut other = note("Pool", "Closed on Mondays.");
    other["version"] = json!(1);
    w.send(&w.sam, Method::PUT, &path, other).await;
    let (status, e) = w.decide(&w.amy, &made["id"], yes.clone()).await;
    assert_eq!(status, 409);
    assert!(
        e.to_string().contains("changed after this suggestion"),
        "{e}"
    );
    let l = w.get(&w.amy, "suggestions?status=waiting").await;
    assert_eq!(l["items"][0]["decidedBy"], "");
    let no = json!({ "approve": false });
    let (_, done) = w.decide(&w.amy, &made["id"], no).await;
    assert_eq!(done["status"], "declined");
    change["note"]["version"] = json!(2);
    let made = w
        .send(&w.cal, Method::POST, "suggestions", change.clone())
        .await;
    assert_eq!(w.decide(&w.amy, &made["id"], yes.clone()).await.0, 200);
    assert_eq!(w.get(&w.cal, &path).await["body"], "Open 9 to 21.");

    // Nobody decides their own; whoever made it takes it back while it waits.
    let made = w
        .send(&w.amy, Method::POST, "suggestions", suggest("Spa", "No."))
        .await;
    assert_eq!(w.decide(&w.amy, &made["id"], yes.clone()).await.0, 403);
    let back = format!("suggestions/{}/withdraw", made["id"].as_str().unwrap());
    assert_eq!(
        w.refused(&w.sam, Method::POST, &back, json!({})).await.0,
        409
    );
    let gone = w.send(&w.amy, Method::POST, &back, json!({})).await;
    assert_eq!(gone["status"], "withdrawn");

    // A note in the trash cannot be written: the decision is not kept.
    change["note"]["version"] = json!(3);
    let made = w.send(&w.cal, Method::POST, "suggestions", change).await;
    w.send(&w.sam, Method::DELETE, &path, json!({})).await;
    assert_eq!(w.decide(&w.amy, &made["id"], yes).await.0, 400);
    assert_eq!(w.get(&w.cal, "suggestions").await["waiting"], 1);
    w.h.drop().await;
}

#[tokio::test]
async fn refuses_and_ends_suggestions() {
    let w = world().await;
    let mut private = suggest("Mine", "x");
    private["note"]["visibility"] = json!("me");
    let mut long = suggest("Long", "x");
    long["why"] = json!("y".repeat(501));
    let mut admins = suggest("Admins", "x");
    admins["note"]["visibility"] = json!("admins");
    let mut missing = suggest("Missing", "x");
    missing["id"] = json!("nope");
    for (bad, status) in [
        (private, 400),
        (long, 400),
        (admins, 422),
        (missing, 404),
        (suggest("", "x"), 422),
    ] {
        let r = w.refused(&w.sam, Method::POST, "suggestions", bad).await;
        assert_eq!(r.0, status, "{}", r.1);
    }
    let mine = json!({ "title": "Own", "body": "x", "visibility": "me" });
    let mine = w.send(&w.sam, Method::POST, "notes", mine).await;
    let mut own = suggest("Own", "y");
    own["id"] = mine["id"].clone();
    let r = w.refused(&w.sam, Method::POST, "suggestions", own).await;
    assert_eq!(r.0, 400);

    for n in 0..30 {
        let s = suggest(&format!("Note {n}"), "x");
        w.send(&w.sam, Method::POST, "suggestions", s).await;
    }
    let one = suggest("One more", "x");
    let r = w.refused(&w.sam, Method::POST, "suggestions", one.clone());
    assert_eq!(r.await.0, 409);
    // What nobody decided in 14 days has ended.
    let day = DateTime::now().timestamp_millis() - 1;
    w.h.records
        .db
        .collection::<Document>(STORE)
        .update_many(doc! {}, doc! { "$set": { "expiresAt": day } })
        .await
        .unwrap();
    let l = w.get(&w.sam, "suggestions?status=expired").await;
    assert_eq!(
        (l["items"].as_array().unwrap().len(), &l["waiting"]),
        (30, &json!(0))
    );
    let late = &l["items"][0]["id"];
    let yes = json!({ "approve": true });
    assert_eq!(w.decide(&w.amy, late, yes).await.0, 409);
    let made = w.send(&w.sam, Method::POST, "suggestions", one).await;
    // Those that wait come first.
    assert_eq!(
        w.get(&w.sam, "suggestions").await["items"][0]["id"],
        made["id"]
    );
    w.h.drop().await;
}

#[tokio::test]
async fn an_organization_can_keep_notes_for_everyone_to_its_admins() {
    let w = world().await;
    let open = w
        .send(&w.sam, Method::POST, "notes", note("Bar", "Till 23."))
        .await;
    assert_eq!(w.get(&w.sam, "notes").await["mayPublish"], true);
    let mut s = w.get(&w.amy, "settings").await;
    assert_eq!(s["membersPublish"], true);
    s["membersPublish"] = json!(false);
    w.send(&w.amy, Method::PUT, "settings", s.clone()).await;
    assert_eq!(w.get(&w.sam, "notes").await["mayPublish"], false);
    assert_eq!(w.get(&w.amy, "notes").await["mayPublish"], true);
    let (status, e) = w
        .refused(&w.sam, Method::POST, "notes", note("Gym", "x"))
        .await;
    assert_eq!(status, 403);
    assert!(e.to_string().contains("suggest it"), "{e}");
    let path = format!("notes/{}", open["id"].as_str().unwrap());
    let mut change = note("Bar", "Till 24.");
    change["version"] = json!(1);
    assert_eq!(
        w.refused(&w.sam, Method::PUT, &path, change.clone())
            .await
            .0,
        403
    );
    change["visibility"] = json!("me");
    w.send(&w.sam, Method::PUT, &path, change).await;
    w.send(&w.amy, Method::POST, "notes", note("Gym", "x"))
        .await;
    // Settings stored before the choice existed keep theirs.
    let mut old = s.clone();
    old.as_object_mut().unwrap().remove("membersPublish");
    let old: Settings = serde_json::from_value(old).unwrap();
    assert!(old.members_publish);
    w.h.drop().await;
}

#[tokio::test]
async fn the_audit_shows_who_did_what_and_whether_a_line_was_touched() {
    let w = world().await;
    w.seed().await;
    w.ask(
        &w.sam,
        json!({ "question": "garden wall" }),
        json!([{ "text": "A wall.", "sources": [1] }]),
    )
    .await;
    let private = json!({ "title": "My secret plan", "body": "x", "visibility": "me" });
    w.send(&w.sam, Method::POST, "notes", private).await;
    let bar = w
        .send(&w.sam, Method::POST, "notes", note("Bar", "x"))
        .await;
    let path = format!("notes/{}", bar["id"].as_str().unwrap());
    w.send(&w.sam, Method::DELETE, &path, json!({})).await;
    w.send(&w.sam, Method::POST, &format!("{path}/restore"), json!({}))
        .await;
    let mut s = w.get(&w.amy, "settings").await;
    s["assistantName"] = json!("Ada");
    s["dailyQuestions"] = json!(9);
    w.send(&w.amy, Method::PUT, "settings", s).await;
    for on in [false, true] {
        w.send(&w.amy, Method::PUT, "sources/crm", json!({ "on": on }))
            .await;
    }
    w.send(&w.amy, Method::POST, "sources/rebuild", json!({}))
        .await;
    let line = |a: &str, d: &str| (a.to_owned(), d.to_owned());
    assert_eq!(
        w.did().await,
        [
            line("rebuilt", "8 records"),
            line("source-on", "CRM"),
            line("source-off", "CRM"),
            line("settings", "assistantName, dailyQuestions"),
            line("note-restored", "Bar"),
            line("note-deleted", "Bar"),
            line("note-created", "Bar"),
            line("note-created", "A private note"),
            line("asked", "Answered from CRM"),
        ]
    );
    let l = w.get(&w.amy, "audit?action=asked").await;
    assert_eq!(
        (&l["total"], &l["items"][0]["by"]),
        (&json!(1), &json!(SAM))
    );
    assert_eq!(w.get(&w.amy, "audit?q=SAM%40").await["total"], 5);
    assert_eq!(w.get(&w.amy, "audit?page=1").await["items"], json!([]));
    for path in ["audit", "audit/check"] {
        assert_eq!(w.call(&w.sam, Method::GET, path, None).await.0, 403);
        let zoe = sso("zoe@other.com", false);
        assert_eq!(w.call(&zoe, Method::GET, path, None).await.0, 403);
    }
    assert_eq!(
        w.get(&w.amy, "audit/check").await,
        json!({ "ok": true, "lines": 9, "brokenAt": null })
    );

    // A line somebody changed, took out or cut off the end shows.
    let coll = w.h.records.db.collection::<Document>(AUDIT);
    let fourth = doc! { "org": ORG, "seq": 4_i64 };
    let was = coll.find_one(fourth.clone()).await.unwrap().unwrap();
    coll.update_one(fourth.clone(), doc! { "$set": { "by": CAL } })
        .await
        .unwrap();
    let broken = json!({ "ok": false, "lines": 3, "brokenAt": 4 });
    assert_eq!(w.get(&w.amy, "audit/check").await, broken);
    coll.delete_one(fourth).await.unwrap();
    assert_eq!(w.get(&w.amy, "audit/check").await, broken);
    coll.insert_one(was).await.unwrap();
    assert_eq!(w.get(&w.amy, "audit/check").await["ok"], true);
    coll.delete_one(doc! { "org": ORG, "seq": 9_i64 })
        .await
        .unwrap();
    assert_eq!(
        w.get(&w.amy, "audit/check").await,
        json!({ "ok": false, "lines": 8, "brokenAt": 9 })
    );
    w.h.drop().await;
}

#[tokio::test]
async fn lines_written_at_once_stay_a_chain() {
    let w = world().await;
    let body = |n: u32| note(&format!("Note {n}"), "x");
    tokio::join!(
        w.send(&w.sam, Method::POST, "notes", body(1)),
        w.send(&w.cal, Method::POST, "notes", body(2)),
        w.send(&w.amy, Method::POST, "notes", body(3)),
        w.send(&w.sam, Method::POST, "notes", body(4)),
    );
    assert_eq!(
        w.get(&w.amy, "audit/check").await,
        json!({ "ok": true, "lines": 4, "brokenAt": null })
    );
    w.h.drop().await;
}

#[tokio::test]
async fn mcp_suggests_decides_and_reads_the_audit() {
    let w = world().await;
    let mut mcp = w.h.mcp().await;
    let args = |who: &str, rest: Value| {
        let mut v = rest;
        v["person"] = json!(who);
        v["reason"] = json!("a test");
        v
    };
    let read = |who: &str, rest: Value| {
        let mut v = rest;
        v["person"] = json!(who);
        v
    };
    let mut made = Vec::new();
    for title in ["Pool", "Spa"] {
        let s = args(SAM, json!({ "suggestion": suggest(title, "x") }));
        made.push(ok(&mut mcp, "suggest_library_note", s).await["id"].clone());
    }
    let l = ok(&mut mcp, "list_note_suggestions", read(AMY, json!({}))).await;
    assert_eq!(l["waiting"], 2);
    let mut yes = args(
        AMY,
        json!({ "id": made[0], "decision": { "approve": true } }),
    );
    yes["org"] = json!(ORG);
    assert!(
        mcp.call("decide_note_suggestion", yes.clone())
            .await
            .is_err()
    ); // not confirmed
    yes["confirm"] = json!(true);
    let done = ok(&mut mcp, "decide_note_suggestion", yes).await;
    assert_eq!(done["status"], "approved");
    let back = args(SAM, json!({ "id": made[1] }));
    let gone = ok(&mut mcp, "withdraw_note_suggestion", back).await;
    assert_eq!(gone["status"], "withdrawn");
    let f = read(AMY, json!({ "action": "suggestion-approved" }));
    let l = ok(&mut mcp, "list_intel_audit", f).await;
    assert_eq!(l["items"][0]["detail"], "Pool (sam@acme.com)");
    let c = ok(&mut mcp, "check_intel_audit", read(AMY, json!({}))).await;
    assert_eq!(c["ok"], true);
    for tool in ["list_intel_audit", "check_intel_audit"] {
        let mut a = read(SAM, json!({}));
        a["org"] = json!(ORG);
        assert!(mcp.call(tool, a).await.is_err());
    }
    w.h.drop().await;
}
