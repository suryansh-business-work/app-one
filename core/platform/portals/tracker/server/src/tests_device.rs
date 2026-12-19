//! The desktop app's API: what is stored, what is refused, and that nothing is recorded without consent.

use crate::store::{DAY, DAYS, HOUR, INTERVALS, MINUTE, SESSIONS, SHOT_PARTS, coll, now};
use crate::tests::*;
use mongodb::bson::doc;
use portal_engine::testing::Harness;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

/// The settings with some changed, saved by the owner.
pub async fn set(h: &Harness, change: impl Fn(&mut Value)) {
    let (_, mut now_is) = ask(h, OWNER, "GET", "/settings", None).await;
    change(&mut now_is["settings"]);
    let body = json!({ "settings": now_is["settings"], "version": now_is["version"] });
    let (status, answer) = ask(h, OWNER, "PUT", "/settings", Some(body)).await;
    assert_eq!(status, 200, "{answer}");
}

/// The day of the only place that was sent.
async fn place_day(h: &Harness) -> String {
    let places = coll(&h.records.db, crate::store::LOCATIONS);
    let one = places.find_one(doc! {}).await.unwrap();
    crate::store::text(&one.unwrap(), "day")
}

#[tokio::test]
async fn nothing_is_recorded_before_the_person_said_yes() {
    let h = desk().await;
    let t = connect(&h, ANA, "m1").await;
    let (_, b) = app(&h, &t, "/heartbeat", Some(beat("stopped"))).await;
    assert_eq!(
        (&b["mayRecord"]["code"], &b["consent"]["accepted"]),
        (&json!("consent"), &json!(false))
    );
    assert_eq!(
        b["settings"]["windowTitles"],
        json!(false),
        "titles are off until somebody wants them"
    );
    let start = now() - HOUR;
    let (_, out) = sync(
        &h,
        &t,
        vec![session(1, start, None)],
        vec![interval(2, 1, start)],
    )
    .await;
    assert_eq!(
        (said(&out["sessions"]), said(&out["intervals"])),
        (vec!["consent"], vec!["consent"])
    );
    assert_eq!(
        coll(&h.records.db, INTERVALS)
            .count_documents(doc! {})
            .await
            .unwrap(),
        0
    );

    let odd = json!({ "version": "c_old", "answer": "accept" });
    assert_eq!(
        app(&h, &t, "/consent", Some(odd)).await.1["code"],
        "consent-changed"
    );
    consent(&h, &t).await;
    let (_, b) = app(&h, &t, "/heartbeat", Some(beat("recording"))).await;
    assert_eq!(b["mayRecord"]["ok"], json!(true));
    let (_, out) = sync(
        &h,
        &t,
        vec![session(1, start, None)],
        vec![interval(2, 1, start)],
    )
    .await;
    assert_eq!(
        (said(&out["sessions"]), said(&out["intervals"])),
        (vec!["stored"], vec!["stored"])
    );
    assert_eq!(out["today"]["activeMs"], json!(540_000));
    assert_eq!(
        out["today"]["present"],
        json!(true),
        "the first session is the day's attendance"
    );

    // A setting that the text names makes a new text: the app asks again and what runs ends.
    set(&h, |s| s["location"]["enabled"] = json!(true)).await;
    let mut running = beat("recording");
    running["sessionId"] = json!(uuid(1));
    let (_, b) = app(&h, &t, "/heartbeat", Some(running)).await;
    assert_eq!(
        (&b["mayRecord"]["code"], &b["session"]["endReason"]),
        (&json!("consent"), &json!("consent"))
    );
    consent(&h, &t).await;
    let no = json!({ "version": "any", "answer": "withdraw" });
    assert_eq!(
        app(&h, &t, "/consent", Some(no)).await.1["accepted"],
        json!(false)
    );
    assert_eq!(
        app(&h, &t, "/heartbeat", Some(beat("stopped"))).await.1["mayRecord"]["code"],
        "consent"
    );
    h.drop().await;
}

#[tokio::test]
async fn an_upload_can_come_twice_and_breaks_no_rule() {
    let h = desk().await;
    let t = connect(&h, ANA, "m1").await;
    consent(&h, &t).await;
    let start = now() - 3 * HOUR;
    let first = || vec![session(1, start, Some(start + HOUR))];
    let (_, out) = sync(&h, &t, first(), vec![interval(2, 1, start)]).await;
    assert_eq!(
        (said(&out["sessions"]), said(&out["intervals"])),
        (vec!["stored"], vec!["stored"])
    );
    let mut bad = interval(6, 1, start + 20 * MINUTE);
    bad["activeMs"] = json!(HOUR);
    let mut fast = interval(7, 1, start + 30 * MINUTE);
    fast["keys"] = json!(900_000);
    let mut odd = interval(8, 1, start);
    odd["id"] = json!("not-an-id");
    let (_, out) = sync(
        &h,
        &t,
        first(),
        vec![
            interval(2, 1, start),
            interval(3, 1, start + 5 * MINUTE),
            interval(4, 9, start + 20 * MINUTE),
            interval(5, 1, start + 2 * HOUR),
            bad,
            fast,
            odd,
            interval(9, 1, now() + HOUR),
            interval(10, 1, now() - 40 * DAY),
        ],
    )
    .await;
    assert_eq!(said(&out["sessions"]), ["duplicate"]);
    assert_eq!(
        said(&out["intervals"]),
        [
            "duplicate",
            "overlap",
            "no-session",
            "outside-session",
            "bad-time",
            "bad-count",
            "invalid",
            "future",
            "too-old"
        ]
    );
    assert_eq!(out["today"]["activeMs"], json!(540_000), "counted once");
    let stored = coll(&h.records.db, INTERVALS)
        .find_one(doc! {})
        .await
        .unwrap()
        .unwrap()
        .to_string();
    assert!(!stored.contains("plan.txt"), "titles are not recorded here");
    h.drop().await;
}

#[tokio::test]
async fn only_counts_are_stored_never_what_was_typed() {
    let h = desk().await;
    let t = connect(&h, ANA, "m1").await;
    consent(&h, &t).await;
    let start = now() - HOUR;
    let mut typed = interval(2, 1, start);
    typed["keys"] = json!("dear diary");
    let (status, out) = sync(&h, &t, vec![session(1, start, None)], vec![typed]).await;
    assert_eq!((status, &out["code"]), (422, &json!("typed-content")));
    let mut more = interval(2, 1, start);
    more["screen"] = json!(1);
    assert_eq!(
        sync(&h, &t, vec![], vec![more]).await.1["code"],
        "invalid",
        "unknown fields are refused"
    );
    let many = (0..51).map(|n| session(n, start, None)).collect();
    assert_eq!(sync(&h, &t, many, vec![]).await.0, 413);
    assert_eq!(
        coll(&h.records.db, SESSIONS)
            .count_documents(doc! {})
            .await
            .unwrap(),
        0,
        "nothing of it is stored"
    );
    h.drop().await;
}

#[tokio::test]
async fn a_wrong_clock_is_put_right_and_one_computer_records_at_a_time() {
    let h = desk().await;
    let t = connect(&h, ANA, "m1").await;
    consent(&h, &t).await;
    // This computer's clock is two hours behind.
    let (late, start) = (2 * HOUR, now() - HOUR);
    let body = json!({ "clientNow": now() - late, "sessions": [session(1, start - late, None)], "intervals": [interval(2, 1, start - late)] });
    let (_, out) = app(&h, &t, "/sync", Some(body)).await;
    assert_eq!(
        (said(&out["intervals"]), &out["today"]["activeMs"]),
        (vec!["stored"], &json!(540_000))
    );
    assert!((out["clockOffsetMs"].as_i64().unwrap() - late).abs() < 10_000);
    let stored = coll(&h.records.db, SESSIONS)
        .find_one(doc! {})
        .await
        .unwrap()
        .unwrap();
    assert!((stored.get_i64("startedAt").unwrap() - start).abs() < 10_000);

    let other = connect(&h, ANA, "m2").await;
    sync(
        &h,
        &other,
        vec![session(5, now() - 10 * MINUTE, None)],
        vec![],
    )
    .await;
    let mut running = beat("recording");
    running["sessionId"] = json!(uuid(1));
    let (_, b) = app(&h, &t, "/heartbeat", Some(running)).await;
    assert_eq!(b["session"]["endReason"], "other-device");
    // One that began before the other, sent late, is over where the other begins.
    sync(&h, &t, vec![session(6, now() - 40 * MINUTE, None)], vec![]).await;
    let late = coll(&h.records.db, SESSIONS)
        .find_one(doc! { "id": uuid(6) })
        .await
        .unwrap()
        .unwrap();
    assert!(late.get_i64("endedAt").unwrap() <= now() - 9 * MINUTE);
    h.drop().await;
}

#[tokio::test]
async fn a_session_the_server_gave_up_on_goes_on_when_its_computer_is_back() {
    let h = desk().await;
    let t = connect(&h, ANA, "m1").await;
    consent(&h, &t).await;
    let start = now() - 3 * HOUR;
    sync(
        &h,
        &t,
        vec![session(1, start, None)],
        vec![interval(2, 1, start)],
    )
    .await;
    let silent = doc! { "$set": { "lastSeenAt": now() - 2 * DAY } };
    coll(&h.records.db, crate::store::DEVICES)
        .update_many(doc! {}, silent)
        .await
        .unwrap();
    crate::sweep::org(&h.records, "acme").await.unwrap();
    let lost = coll(&h.records.db, SESSIONS)
        .find_one(doc! {})
        .await
        .unwrap()
        .unwrap();
    assert_eq!(
        (
            lost.get_str("endReason").unwrap(),
            lost.get_i64("endedAt").unwrap()
        ),
        ("lost", start + 600_000)
    );
    let ended = vec![session(1, start, Some(start + HOUR))];
    let (_, out) = sync(&h, &t, vec![], vec![interval(3, 1, start + 10 * MINUTE)]).await;
    assert_eq!(said(&out["intervals"]), ["stored"]);
    assert_eq!(
        said(&sync(&h, &t, ended, vec![]).await.1["sessions"]),
        ["stored"]
    );
    let found = coll(&h.records.db, SESSIONS)
        .find_one(doc! {})
        .await
        .unwrap()
        .unwrap();
    assert_eq!(found.get_str("endReason"), Ok("stopped"));
    h.drop().await;
}

/// A PNG of some size: its head says 800 by 600, the rest is filler.
pub fn png(size: usize) -> Vec<u8> {
    let mut b = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\x03\x20\0\0\x02\x58\x08\x02\0\0\0".to_vec();
    b.resize(size, 7);
    b
}

pub fn announce(n: u32, taken: i64, bytes: &[u8]) -> Value {
    let hash: String = Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    json!({
        "clientNow": now(), "id": uuid(n), "session": uuid(1), "takenAt": taken, "screen": 1, "width": 800, "height": 600,
        "size": bytes.len(), "sha256": hash, "blurred": false, "webcam": false,
    })
}

/// Sends a screenshot whole; the last answer.
pub async fn shoot(h: &Harness, t: &str, n: u32, taken: i64) -> (u16, Value) {
    let bytes = png(1000);
    let (status, answer) = app(h, t, "/screenshots", Some(announce(n, taken, &bytes))).await;
    assert_eq!(status, 200, "{answer}");
    send_bytes(h, t, &format!("/screenshots/{}/parts/0", uuid(n)), &bytes).await
}

#[tokio::test]
async fn a_screenshot_arrives_in_pieces_and_is_checked() {
    let h = desk().await;
    let t = connect(&h, ANA, "m1").await;
    let start = now() - HOUR;
    let bytes = png(250_000);
    let shot = announce(20, start + MINUTE, &bytes);
    assert_eq!(
        app(&h, &t, "/screenshots", Some(shot.clone())).await.1["code"],
        "consent"
    );
    consent(&h, &t).await;
    sync(
        &h,
        &t,
        vec![session(1, start, None)],
        vec![interval(2, 1, start)],
    )
    .await;
    let (_, out) = app(&h, &t, "/screenshots", Some(shot.clone())).await;
    assert_eq!(
        (&out["missing"], &out["done"]),
        (&json!([0, 1]), &json!(false))
    );
    let part = |n: i64| format!("/screenshots/{}/parts/{n}", uuid(20));
    assert_eq!(
        send_bytes(&h, &t, &part(1), &bytes[204_800..]).await.1["missing"],
        json!([0])
    );
    assert_eq!(
        send_bytes(&h, &t, &part(0), &bytes[..100]).await.1["code"],
        "invalid"
    );
    assert_eq!(
        app(&h, &t, "/screenshots", Some(shot.clone())).await.1["missing"],
        json!([0]),
        "it goes on after an interruption"
    );
    assert_eq!(
        send_bytes(&h, &t, &part(0), &bytes[..204_800]).await.1["done"],
        json!(true)
    );
    assert_eq!(
        app(&h, &t, "/screenshots", Some(shot)).await.1["done"],
        json!(true)
    );
    assert_eq!(
        coll(&h.records.db, SHOT_PARTS)
            .count_documents(doc! {})
            .await
            .unwrap(),
        0
    );

    let mut lie = announce(21, start + MINUTE, &png(1000));
    lie["sha256"] = json!("0".repeat(64));
    assert_eq!(app(&h, &t, "/screenshots", Some(lie)).await.0, 200);
    let sent = send_bytes(
        &h,
        &t,
        &format!("/screenshots/{}/parts/0", uuid(21)),
        &png(1000),
    )
    .await;
    assert_eq!(sent.1["code"], "bad-image");
    assert_eq!(
        send_bytes(
            &h,
            &t,
            &format!("/screenshots/{}/parts/0", uuid(21)),
            &png(1000)
        )
        .await
        .0,
        404
    );

    let refused = async |change: &dyn Fn(&mut Value)| {
        let mut s = announce(22, start + MINUTE, &png(1000));
        change(&mut s);
        app(&h, &t, "/screenshots", Some(s)).await.1["code"]
            .as_str()
            .unwrap_or_default()
            .to_owned()
    };
    assert_eq!(refused(&|s| s["webcam"] = json!(true)).await, "off");
    assert_eq!(
        refused(&|s| s["size"] = json!(11 * 1024 * 1024)).await,
        "too-large"
    );
    assert_eq!(refused(&|s| s["size"] = json!(0)).await, "bad-image");
    assert_eq!(refused(&|s| s["id"] = json!("../x")).await, "invalid");
    assert_eq!(
        refused(&|s| s["session"] = json!(uuid(99))).await,
        "no-session"
    );
    assert_eq!(
        refused(&|s| s["takenAt"] = json!(start - HOUR)).await,
        "outside-session"
    );
    set(&h, |s| s["screenshots"]["blur"] = json!(true)).await;
    assert_eq!(refused(&|_| ()).await, "off");
    set(&h, |s| s["screenshots"]["perInterval"] = json!(0)).await;
    assert_eq!(refused(&|s| s["blurred"] = json!(true)).await, "off");
    h.drop().await;
}

#[tokio::test]
async fn the_person_sees_and_deletes_their_screenshots() {
    let h = desk().await;
    let t = connect(&h, ANA, "m1").await;
    consent(&h, &t).await;
    let start = now() - 2 * HOUR;
    sync(
        &h,
        &t,
        vec![session(1, start, None)],
        vec![interval(2, 1, start)],
    )
    .await;
    assert_eq!(
        shoot(&h, &t, 20, now() - MINUTE).await.1["done"],
        json!(true)
    );
    assert_eq!(
        shoot(&h, &t, 21, start + MINUTE).await.1["done"],
        json!(true)
    );
    let today = app(&h, &t, "/heartbeat", Some(beat("recording"))).await.1["today"]["day"]
        .as_str()
        .unwrap()
        .to_owned();
    let (_, day) = app(&h, &t, &format!("/day?day={today}"), None).await;
    assert_eq!(day["screenshots"].as_array().unwrap().len(), 2);
    assert_eq!(
        (&day["sessions"][0]["keys"], &day["apps"][0]["name"]),
        (&json!(800), &json!("Editor"))
    );
    let delete = async |n: u32| {
        app(
            &h,
            &t,
            &format!("/screenshots/{}/delete", uuid(n)),
            Some(json!({})),
        )
        .await
    };
    assert_eq!(delete(20).await.1["deleted"], json!(true));
    assert_eq!(delete(20).await.0, 200, "gone already is fine");
    assert_eq!(delete(21).await.1["code"], "not-allowed", "an hour is over");
    let (status, days) = app(&h, &t, &format!("/days?from={today}&to={today}"), None).await;
    assert_eq!(
        (status, &days["days"][0]["activeMs"]),
        (200, &json!(540_000))
    );
    assert_eq!(
        app(&h, &t, "/days?from=2026-01-01&to=2026-12-31", None)
            .await
            .0,
        400
    );
    assert_eq!(app(&h, &t, "/day?day=soon", None).await.0, 422);
    h.drop().await;
}

#[tokio::test]
async fn places_presence_zones_and_messages() {
    let h = desk().await;
    let t = connect(&h, ANA, "m1").await;
    let place = |n: u32, at: i64, lat: f64| json!({ "id": uuid(n), "at": at, "latitude": lat, "longitude": -9.1, "accuracy": 20 });
    let body = |items: Vec<Value>| Some(json!({ "clientNow": now(), "items": items }));
    assert_eq!(
        app(&h, &t, "/locations", body(vec![])).await.1["code"],
        "off"
    );
    set(&h, |s| s["location"]["enabled"] = json!(true)).await;
    consent(&h, &t).await;
    let at = now() - MINUTE;
    let (_, out) = app(
        &h,
        &t,
        "/locations",
        body(vec![
            place(1, at, 38.7),
            place(1, at, 38.7),
            place(2, at, 120.0),
            place(3, now() + HOUR, 1.0),
        ]),
    )
    .await;
    assert_eq!(
        said(&out["items"]),
        ["stored", "duplicate", "invalid", "future"]
    );
    let many = (0..101).map(|n| place(n, at, 1.0)).collect();
    assert_eq!(app(&h, &t, "/locations", body(many)).await.0, 413);
    let day = place_day(&h).await;
    let path = format!("/places?person={ANA}&from={day}&to={day}");
    let (_, seen) = ask(&h, LEE, "GET", &path, None).await;
    assert_eq!(
        (&seen["places"][0]["latitude"], &seen["places"][0]["day"]),
        (&json!(38.7), &json!(day))
    );
    let (_, me) = ask(&h, ANA, "GET", "/me", None).await;
    assert_eq!(
        (&me["looks"][0]["by"], &me["looks"][0]["what"]),
        (&json!(LEE), &json!("places"))
    );
    assert_eq!(ask(&h, BOB, "GET", &path, None).await.0, 404);

    let lunch = json!({ "state": "lunch", "note": "Back at two" });
    assert_eq!(
        app(&h, &t, "/presence", Some(lunch)).await.1["presence"]["state"],
        "lunch"
    );
    assert_eq!(
        app(&h, &t, "/presence", Some(json!({ "state": "asleep" })))
            .await
            .0,
        422
    );
    assert_eq!(
        app(
            &h,
            &t,
            "/time-zone",
            Some(json!({ "timeZone": "Moon/Base" }))
        )
        .await
        .0,
        422
    );
    assert_eq!(
        app(
            &h,
            &t,
            "/time-zone",
            Some(json!({ "timeZone": "Asia/Tokyo" }))
        )
        .await
        .1["timeZone"],
        "Asia/Tokyo"
    );
    assert_eq!(
        app(&h, &t, "/time-zone", Some(json!({ "timeZone": "" })))
            .await
            .1["timeZone"],
        json!(noon())
    );

    let words = json!({ "id": uuid(7), "text": " Hello Lee " });
    assert_eq!(
        app(&h, &t, "/messages", Some(words.clone())).await.1["message"]["text"],
        "Hello Lee"
    );
    app(&h, &t, "/messages", Some(words)).await;
    assert_eq!(
        app(
            &h,
            &t,
            "/messages",
            Some(json!({ "id": uuid(8), "text": "" }))
        )
        .await
        .0,
        422
    );
    let threads = ask(&h, LEE, "GET", "/team/messages", None).await.1;
    assert_eq!(
        (
            &threads["threads"][0]["unread"],
            &threads["threads"][0]["last"]["from"]
        ),
        (&json!(1), &json!("person"))
    );
    let path = format!("/team/messages/{ANA}");
    assert_eq!(
        ask(&h, LEE, "GET", &path, None).await.1["messages"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    assert_eq!(
        ask(&h, LEE, "POST", &path, Some(json!({ "text": "Hi Ana" })))
            .await
            .0,
        200
    );
    assert_eq!(
        ask(&h, BOB, "POST", &path, Some(json!({ "text": "Hi" })))
            .await
            .0,
        404
    );
    let (_, thread) = app(&h, &t, "/messages", None).await;
    assert_eq!(
        (&thread["unread"], &thread["messages"][1]["from"]),
        (&json!(1), &json!("manager"))
    );
    let up_to = thread["messages"][1]["at"].clone();
    assert_eq!(
        app(&h, &t, "/messages/read", Some(json!({ "upTo": up_to })))
            .await
            .1["unread"],
        json!(0)
    );
    assert_eq!(
        app(&h, &t, &format!("/messages?after={up_to}"), None)
            .await
            .1["messages"],
        json!([])
    );
    assert_eq!(app(&h, &t, "/messages?after=soon", None).await.0, 422);
    h.drop().await;
}

#[tokio::test]
async fn old_details_are_deleted_and_the_hours_stay() {
    let h = desk().await;
    let t = connect(&h, ANA, "m1").await;
    consent(&h, &t).await;
    let start = now() - 2 * HOUR;
    sync(
        &h,
        &t,
        vec![session(1, start, None)],
        vec![interval(2, 1, start)],
    )
    .await;
    shoot(&h, &t, 20, start + MINUTE).await;
    let long_ago = "2020-01-01";
    for name in [INTERVALS, SESSIONS, DAYS] {
        coll(&h.records.db, name)
            .update_many(doc! {}, doc! { "$set": { "day": long_ago } })
            .await
            .unwrap();
    }
    let old = doc! { "$set": { "takenAt": now() - 100 * DAY } };
    coll(&h.records.db, crate::store::SHOTS)
        .update_many(doc! {}, old)
        .await
        .unwrap();
    crate::sweep::all(&h.records).await.unwrap();
    for name in [
        INTERVALS,
        SESSIONS,
        crate::store::SHOTS,
        "_shot_images.files",
    ] {
        assert_eq!(
            coll(&h.records.db, name)
                .count_documents(doc! {})
                .await
                .unwrap(),
            0,
            "{name}"
        );
    }
    let sums = coll(&h.records.db, DAYS)
        .find_one(doc! {})
        .await
        .unwrap()
        .unwrap();
    assert_eq!(
        (
            sums.get_i64("activeMs").unwrap(),
            sums.get_bool("detailsGone").unwrap()
        ),
        (540_000, true)
    );
    assert!(!sums.contains_key("apps"));
    crate::store::forget_org(&h.records.db, "acme")
        .await
        .unwrap();
    assert_eq!(
        coll(&h.records.db, DAYS)
            .count_documents(doc! {})
            .await
            .unwrap(),
        0
    );
    h.drop().await;
}
