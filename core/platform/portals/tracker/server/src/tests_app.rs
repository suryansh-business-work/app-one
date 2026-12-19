//! What the app shows people about themselves, and what it asks them before it records: their own pictures, places and
//! notices, the attendance they mark and the name they type with their consent.

use crate::store::{DAY, HOUR, MARKS, MINUTE, SHOT_THUMBS, coll, now};
use crate::tests::*;
use crate::tests_device::{announce, png, set};
use crate::tests_team::{events, holiday, worked};
use axum::body::Body;
use axum::http::Method;
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use futures::TryStreamExt;
use mongodb::bson::doc;
use portal_engine::testing::Harness;
use serde_json::{Value, json};

/// The app asks for a picture: the status, its type, the bytes.
async fn fetch(h: &Harness, token: &str, path: &str) -> (u16, String, Vec<u8>) {
    let req = axum::http::Request::builder()
        .uri(format!("/api/device{path}"))
        .header("x-device-api", "1")
        .header("authorization", format!("Bearer {token}"))
        .body(Body::empty())
        .unwrap();
    let res = tower::ServiceExt::oneshot(h.app.clone(), req)
        .await
        .unwrap();
    let kind = res.headers()["content-type"].to_str().unwrap().to_owned();
    let status = res.status().as_u16();
    let body: Vec<axum::body::Bytes> = res
        .into_body()
        .into_data_stream()
        .try_collect()
        .await
        .unwrap();
    (status, kind, body.concat())
}

/// The same filler as a picture of 320 by 200.
fn small_png() -> Vec<u8> {
    let mut b = png(300);
    b[18..20].copy_from_slice(&[1, 64]);
    b[22..24].copy_from_slice(&[0, 200]);
    b
}

#[tokio::test]
async fn people_see_their_own_pictures_in_the_app_when_the_organization_shows_them() {
    let h = desk().await;
    let (t, day, _) = worked(&h).await;
    let (bytes, small) = (png(1000), small_png());
    let mut shot = announce(20, now() - 115 * MINUTE, &bytes);
    for bad in ["%%%".to_owned(), STANDARD.encode(&bytes)] {
        shot["thumb"] = json!(bad);
        let (status, out) = app(&h, &t, "/screenshots", Some(shot.clone())).await;
        assert_eq!((status, &out["code"]), (422, &json!("bad-image")));
    }
    shot["thumb"] = json!(STANDARD.encode(&small));
    assert_eq!(app(&h, &t, "/screenshots", Some(shot)).await.0, 200);
    let one = format!("/screenshots/{}", uuid(20));
    assert_eq!(fetch(&h, &t, &one).await.0, 404, "it is not whole yet");
    send_bytes(&h, &t, &format!("{one}/parts/0"), &bytes).await;
    let (_, seen) = app(&h, &t, &format!("/day?day={day}"), None).await;
    assert_eq!(
        seen["screenshots"][0]["activity"],
        json!(90),
        "nine of ten minutes were active"
    );
    let png_is = |b: &Vec<u8>| (200, "image/png".to_owned(), b.clone());
    assert_eq!(fetch(&h, &t, &one).await, png_is(&bytes));
    let thumb = format!("{one}?size=thumb");
    assert_eq!(fetch(&h, &t, &thumb).await, png_is(&small));
    // Without a small picture the whole one comes.
    crate::tests_device::shoot(&h, &t, 21, now() - 114 * MINUTE).await;
    let other = format!("/screenshots/{}?size=thumb", uuid(21));
    assert_eq!(fetch(&h, &t, &other).await, png_is(&png(1000)));

    let body = json!({ "email": BOB });
    assert_eq!(ask(&h, OWNER, "POST", "/people", Some(body)).await.0, 200);
    let bob = connect(&h, BOB, "m9").await;
    assert_eq!(fetch(&h, &bob, &one).await.0, 404, "nobody else's");
    let (_, me) = ask(&h, ANA, "GET", "/me", None).await;
    assert_eq!(
        me["looks"],
        json!([]),
        "one's own looks are not written down"
    );
    set(&h, |s| s["screenshots"]["inApp"] = json!(false)).await;
    assert_eq!(app(&h, &t, &one, None).await.1["code"], "off");
    let page = format!("/api/o/acme{one}?person={ANA}&size=thumb");
    let cookie = portal_engine::testing::sso(ANA, false);
    let shown = h
        .raw(Method::GET, &page, Body::empty(), None, Some(&cookie))
        .await;
    assert_eq!(shown.status(), 200, "her page always shows them");
    assert_eq!(
        app(&h, &t, &format!("{one}/delete"), Some(json!({})))
            .await
            .0,
        403
    );
    crate::store::delete_shots(&h.records.db, doc! { "org": "acme" })
        .await
        .unwrap();
    let thumbs = coll(&h.records.db, SHOT_THUMBS);
    assert_eq!(thumbs.count_documents(doc! {}).await.unwrap(), 0);
    h.drop().await;
}

#[tokio::test]
async fn attendance_is_marked_before_the_app_records_when_the_organization_asks() {
    let h = desk().await;
    let t = connect(&h, ANA, "m1").await;
    let may =
        async || app(&h, &t, "/heartbeat", Some(beat("stopped"))).await.1["mayRecord"].clone();
    let here = |status: &str| json!({ "status": status, "note": "  At  home ", "place": { "latitude": 52.5, "longitude": 13.4, "accuracy": 20 } });
    let send = async |body: Value| app(&h, &t, "/attendance", Some(body)).await;
    assert_eq!(send(here("remote")).await.1["code"], "off", "nobody asks");
    set(&h, |s| s["askAttendance"] = json!(true)).await;
    assert_eq!(send(here("remote")).await.1["code"], "consent");
    let (_, text) = app(&h, &t, "/consent", None).await;
    assert!(
        text.to_string().contains("You mark your attendance"),
        "the text says so"
    );
    consent(&h, &t).await;
    assert_eq!(may().await["code"], "attendance");
    let (_, asked) = app(&h, &t, "/attendance", None).await;
    assert_eq!(
        (
            &asked["asked"],
            &asked["marked"],
            &asked["mark"],
            &asked["place"]
        ),
        (&json!(true), &json!(false), &Value::Null, &json!(false))
    );
    assert_eq!(asked["statuses"][1]["value"], "remote");
    assert!(send(here("asleep")).await.1["fields"]["status"].is_string());
    let long = json!({ "status": "remote", "note": "x".repeat(501) });
    assert!(send(long).await.1["fields"]["note"].is_string());
    assert_eq!(send(here("remote")).await.1["code"], "off", "no places");

    set(&h, |s| s["location"]["enabled"] = json!(true)).await;
    consent(&h, &t).await;
    let mut moon = here("remote");
    moon["place"]["latitude"] = json!(400);
    assert!(send(moon).await.1["fields"]["place"].is_string());
    let (status, marked) = send(here("remote")).await;
    assert_eq!(
        (status, &marked["marked"], &marked["mark"]["note"]),
        (200, &json!(true), &json!("At home"))
    );
    assert_eq!(may().await["ok"], json!(true));
    let (_, again) = send(json!({ "status": "half-day" })).await;
    assert_eq!(
        (&again["mark"]["label"], &again["mark"]["at"]),
        (&json!("Half day"), &marked["mark"]["at"]),
        "a second mark keeps the time of the first"
    );
    let (_, places) = app(&h, &t, "/locations", None).await;
    assert_eq!(
        (&places["day"], &places["places"][0]["kind"]),
        (&marked["day"], &json!("attendance"))
    );

    // The day's record says how, and what was written about it stays here.
    let start = now() - HOUR;
    sync(&h, &t, vec![session(1, start, None)], vec![]).await;
    assert_eq!(events(&h, "tracker.attendance.created").await.len(), 1);
    let told = format!("{:?}", events(&h, "tracker.attendance.updated").await);
    assert!(told.contains("half-day") && !told.contains("At home"));
    let seen = format!("/day?person={ANA}&day={}", marked["day"].as_str().unwrap());
    let (_, seen) = ask(&h, LEE, "GET", &seen, None).await;
    assert_eq!(seen["attendance"]["status"], "half-day");

    set(&h, |s| s["work"]["recordDaysOff"] = json!(false)).await;
    holiday(&h, marked["day"].as_str().unwrap()).await;
    assert_eq!(send(here("remote")).await.1["code"], "day-off");
    let old = doc! { "$set": { "day": "2020-01-01" } };
    coll(&h.records.db, MARKS)
        .update_many(doc! {}, old)
        .await
        .unwrap();
    crate::sweep::org(&h.records, "acme").await.unwrap();
    let marks = coll(&h.records.db, MARKS);
    assert_eq!(
        marks.count_documents(doc! {}).await.unwrap(),
        0,
        "a mark goes with the details"
    );
    h.drop().await;
}

#[tokio::test]
async fn a_typed_name_stays_with_the_consent() {
    let h = desk().await;
    let t = connect(&h, ANA, "m1").await;
    set(&h, |s| s["consentName"] = json!(true)).await;
    let (_, text) = app(&h, &t, "/consent", None).await;
    assert_eq!(text["nameRequired"], json!(true));
    let yes = |name: &str| json!({ "version": text["version"], "answer": "accept", "name": name });
    let (status, out) = app(&h, &t, "/consent", Some(yes(" "))).await;
    assert_eq!(
        (status, &out["fields"]["name"]),
        (422, &json!("Type your full name."))
    );
    let page = json!({ "version": text["version"], "accept": true });
    assert_eq!(
        ask(&h, ANA, "POST", "/me/consent", Some(page)).await.0,
        422,
        "the page asks for it too"
    );
    let signed = yes("Ana  Silva");
    assert_eq!(app(&h, &t, "/consent", Some(signed)).await.0, 200);
    let (_, me) = ask(&h, ANA, "GET", "/me", None).await;
    assert_eq!(me["consents"][0]["name"], "Ana Silva");
    let (_, people) = ask(&h, LEE, "GET", "/people", None).await;
    assert_eq!(people["people"][0]["consentName"], "Ana Silva");
    h.drop().await;
}

#[tokio::test]
async fn past_notices_and_places_can_be_read_again() {
    let h = desk().await;
    let t = connect(&h, ANA, "m1").await;
    for title in ["First", "Second"] {
        let notice = json!({ "title": title, "text": "Read this", "to": [ANA] });
        let (status, out) = ask(&h, OWNER, "POST", "/team/notices", Some(notice)).await;
        assert!(status < 300, "{out}");
    }
    let earlier = doc! { "$set": { "at": now() - 60 * DAY } };
    coll(&h.records.db, crate::store::BROADCASTS)
        .update_one(doc! { "title": "First" }, earlier)
        .await
        .unwrap();
    let list = async |path: &str| app(&h, &t, path, None).await.1["notices"].clone();
    let all = list("/notices").await;
    assert_eq!(
        (&all[0]["title"], &all[1]["title"], &all[1]["seen"]),
        (&json!("Second"), &json!("First"), &json!(false))
    );
    let second = all[0]["id"].as_str().unwrap();
    let seen = format!("/notices/{second}/seen");
    assert_eq!(app(&h, &t, &seen, Some(json!({}))).await.0, 200);
    let (_, b) = app(&h, &t, "/heartbeat", Some(beat("stopped"))).await;
    assert_eq!(b["notices"], json!([]));
    assert_eq!(list("/notices").await[0]["seen"], json!(true));
    let older = format!("/notices?before={}", all[0]["at"]);
    assert_eq!(list(&older).await.as_array().unwrap().len(), 1);
    assert_eq!(app(&h, &t, "/notices?before=x", None).await.0, 422);
    let (_, mine) = ask(&h, ANA, "GET", "/me/notices", None).await;
    assert_eq!(mine["notices"].as_array().unwrap().len(), 2);
    assert_eq!(app(&h, &t, "/locations?day=x", None).await.0, 422);
    let (_, none) = app(&h, &t, "/locations?day=2026-01-05", None).await;
    assert_eq!(none, json!({ "day": "2026-01-05", "places": [] }));
    h.drop().await;
}
