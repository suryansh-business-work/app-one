//! Building blocks through the CRM-like portal of `blocks.rs`: the throttled sender, public token pages and
//! image groups.

use super::blocks::{ASHA, BOSS, OUTSIDER, RAVI, cookie, harness};
use crate::links::NewLink;
use axum::body::Body;
use axum::http::{Method, StatusCode};
use http_body_util::BodyExt;
use mongodb::bson::{DateTime, Document, doc};
use serde_json::{Value, json};
use std::time::Duration;

fn items(keys: &[&str]) -> Vec<(String, Value)> {
    keys.iter()
        .map(|k| {
            (
                k.to_string(),
                json!({ "to": k, "fail": k.ends_with("-bad") }),
            )
        })
        .collect()
}

/// "HH:mm" local (UTC+5:30) `minutes` from now.
fn local_time(minutes: i64) -> String {
    let now = DateTime::now().timestamp_millis() / 60_000 + 330 + minutes;
    let m = now.rem_euclid(1440);
    format!("{:02}:{:02}", m / 60, m % 60)
}

/// The throttled sender: batches queued once per key, sent under the daily cap, quiet hours and gaps; batches
/// paused, resumed and cancelled by whoever queued them (or an admin); the policy changed by admins.
#[tokio::test]
async fn sender_throttles_batches() {
    let h = harness().await;
    let sender = h.records.sender();
    let delivered = h.records.db.collection::<Document>("delivered");
    let queued = sender
        .enqueue(
            "acme",
            "broadcast",
            "b1",
            items(&["k1", "k2", "k3", "k1"]),
            ASHA,
        )
        .await
        .unwrap();
    assert_eq!(queued, 3, "a key goes once per batch");
    assert_eq!(
        sender
            .enqueue("acme", "broadcast", "b1", items(&["k3"]), ASHA)
            .await
            .unwrap(),
        0
    );
    assert!(
        sender
            .enqueue("acme", "nope", "b1", items(&["k1"]), ASHA)
            .await
            .is_err()
    );

    // The kind's default policy: two a day.
    assert_eq!(crate::sender::tick(&h.records).await.unwrap(), 2);
    assert_eq!(
        crate::sender::tick(&h.records).await.unwrap(),
        0,
        "daily cap"
    );
    assert_eq!(delivered.count_documents(doc! {}).await.unwrap(), 2);
    let status = "/api/o/acme/sending/broadcast";
    let (s, st) = h.call(Method::GET, status, None, Some(&cookie(RAVI))).await;
    assert_eq!(s, StatusCode::OK, "{st}");
    assert_eq!(
        (st["sentToday"].as_u64(), st["pending"].as_u64()),
        (Some(2), Some(1))
    );
    assert_eq!(st["policy"]["dailyCap"], 2);
    assert_eq!(st["quietNow"], json!(false));
    let (_, b1) = h
        .call(
            Method::GET,
            &format!("{status}/batches/b1"),
            None,
            Some(&cookie(RAVI)),
        )
        .await;
    assert_eq!(
        (
            b1["total"].as_u64(),
            b1["sent"].as_u64(),
            b1["pending"].as_u64()
        ),
        (Some(3), Some(2), Some(1))
    );
    assert_eq!(
        h.call(
            Method::GET,
            "/api/o/acme/sending/nope",
            None,
            Some(&cookie(RAVI))
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );

    // Admins raise the cap; members may not; a stale version is refused.
    let mut policy = st["policy"].clone();
    policy["dailyCap"] = json!(100);
    assert_eq!(
        h.call(
            Method::PUT,
            status,
            Some(policy.clone()),
            Some(&cookie(ASHA))
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    let (s, saved) = h
        .call(
            Method::PUT,
            status,
            Some(policy.clone()),
            Some(&cookie(BOSS)),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{saved}");
    assert_eq!(
        (
            saved["policy"]["dailyCap"].as_u64(),
            saved["policy"]["version"].as_i64()
        ),
        (Some(100), Some(1))
    );
    assert_eq!(
        h.call(
            Method::PUT,
            status,
            Some(policy.clone()),
            Some(&cookie(BOSS))
        )
        .await
        .0,
        StatusCode::CONFLICT
    );
    policy["version"] = json!(1);
    policy["quietStart"] = json!("25:00");
    let (s, bad) = h
        .call(
            Method::PUT,
            status,
            Some(policy.clone()),
            Some(&cookie(BOSS)),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(bad["fields"]["quietStart"].is_string());

    // A batch paused by whoever queued it; failures are kept with their reason.
    sender
        .enqueue("acme", "broadcast", "b2", items(&["k4-bad", "k5"]), ASHA)
        .await
        .unwrap();
    let action = |batch: &str, what: &str| format!("{status}/batches/{batch}/{what}");
    assert_eq!(
        h.call(
            Method::POST,
            &action("b2", "pause"),
            None,
            Some(&cookie(RAVI))
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    let (s, paused) = h
        .call(
            Method::POST,
            &action("b2", "pause"),
            None,
            Some(&cookie(ASHA)),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{paused}");
    assert_eq!(paused["paused"], 2);
    assert_eq!(
        crate::sender::tick(&h.records).await.unwrap(),
        1,
        "only b1's last"
    );
    let (_, resumed) = h
        .call(
            Method::POST,
            &action("b2", "resume"),
            None,
            Some(&cookie(BOSS)),
        )
        .await;
    assert_eq!(resumed["pending"], 2);
    assert_eq!(crate::sender::tick(&h.records).await.unwrap(), 2);
    let (_, b2) = h
        .call(
            Method::GET,
            &format!("{status}/batches/b2"),
            None,
            Some(&cookie(ASHA)),
        )
        .await;
    assert_eq!(
        (b2["sent"].as_u64(), b2["failed"].as_u64()),
        (Some(1), Some(1))
    );
    let failed = h
        .records
        .db
        .collection::<Document>(crate::sender::QUEUE)
        .find_one(doc! { "key": "k4-bad" })
        .await
        .unwrap()
        .unwrap();
    assert_eq!(failed.get_str("error").unwrap(), "Not a WhatsApp number.");
    assert_eq!(
        h.call(
            Method::POST,
            &action("b2", "explode"),
            None,
            Some(&cookie(ASHA))
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );

    // Cancelled before it goes.
    sender
        .enqueue("acme", "broadcast", "b3", items(&["k6", "k7"]), ASHA)
        .await
        .unwrap();
    let (_, cancelled) = h
        .call(
            Method::POST,
            &action("b3", "cancel"),
            None,
            Some(&cookie(ASHA)),
        )
        .await;
    assert_eq!(cancelled["cancelled"], 2);
    assert_eq!(crate::sender::tick(&h.records).await.unwrap(), 0);

    // Quiet hours around now hold everything.
    policy["quietStart"] = json!(local_time(-60));
    policy["quietEnd"] = json!(local_time(60));
    let (s, quiet) = h
        .call(
            Method::PUT,
            status,
            Some(policy.clone()),
            Some(&cookie(BOSS)),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{quiet}");
    assert_eq!(quiet["quietNow"], json!(true));
    sender
        .enqueue("acme", "broadcast", "b4", items(&["k8", "k9"]), ASHA)
        .await
        .unwrap();
    assert_eq!(crate::sender::tick(&h.records).await.unwrap(), 0);

    // A gap between two sends: one goes, the next waits.
    policy["version"] = json!(2);
    policy["quietStart"] = json!("00:00");
    policy["quietEnd"] = json!("00:00");
    policy["minGapSeconds"] = json!(60);
    policy["maxGapSeconds"] = json!(90);
    let (s, _) = h
        .call(Method::PUT, status, Some(policy), Some(&cookie(BOSS)))
        .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(crate::sender::tick(&h.records).await.unwrap(), 1);
    assert_eq!(crate::sender::tick(&h.records).await.unwrap(), 0);
    let (_, st) = h.call(Method::GET, status, None, Some(&cookie(ASHA))).await;
    let next = st["nextSendAt"].as_str().unwrap();
    assert!(
        next > DateTime::now().try_to_rfc3339_string().unwrap().as_str(),
        "{next}"
    );
    assert_eq!(delivered.count_documents(doc! {}).await.unwrap(), 5);
    h.drop().await;
}

/// Public token pages: no sign-in, only the token's page, rate limited; links used up, expired or revoked answer
/// 410.
#[tokio::test]
async fn public_token_pages() {
    let h = harness().await;
    let links = h.records.links();
    let mut ip = 0_u32;
    let mut public = |method: Method, path: String, body: Option<Value>| {
        ip += 1;
        let address = format!("10.0.0.{ip}");
        let h = &h;
        async move {
            h.call_with(method, &path, body, None, &[("x-real-ip", &address)])
                .await
        }
    };
    let link = links
        .create(
            "acme",
            NewLink::new("survey", "lead-1", ASHA)
                .data(json!({ "questions": ["How was it?"] }))
                .max_uses(1),
        )
        .await
        .unwrap();
    let url = link.url.clone().unwrap();
    assert!(url.contains("/s/"), "{url}");
    let token = url.rsplit('/').next().unwrap().to_owned();
    assert_eq!((link.status.as_str(), link.uses), ("active", 0));

    let (s, page) = public(Method::GET, format!("/api/t/{token}"), None).await;
    assert_eq!(s, StatusCode::OK, "{page}");
    assert_eq!(page["kind"], "survey");
    assert_eq!(
        page["org"],
        json!({ "name": "Acme", "logo": format!("/api/t/{token}/logo") })
    );
    assert_eq!(
        page["page"],
        json!({ "subject": "lead-1", "data": { "questions": ["How was it?"] } })
    );
    let logo = h
        .raw(
            Method::GET,
            &format!("/api/t/{token}/logo"),
            Body::empty(),
            None,
            None,
        )
        .await;
    assert_eq!(logo.status(), StatusCode::OK);
    assert_eq!(logo.headers()["content-type"], "image/png");

    // A refused answer does not use the link up; a taken one does.
    let (s, _) = public(
        Method::POST,
        format!("/api/t/{token}"),
        Some(json!({ "bad": true })),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    let (s, thanks) = public(
        Method::POST,
        format!("/api/t/{token}"),
        Some(json!({ "rating": 5 })),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{thanks}");
    assert_eq!(thanks, json!({ "thanks": true }));
    let answers = h.records.db.collection::<Document>("answers");
    assert_eq!(
        answers
            .count_documents(doc! { "subject": "lead-1" })
            .await
            .unwrap(),
        1
    );
    let (s, used) = public(
        Method::POST,
        format!("/api/t/{token}"),
        Some(json!({ "rating": 1 })),
    )
    .await;
    assert_eq!(s, StatusCode::GONE);
    assert_eq!(used["status"], "used");
    assert_eq!(used["org"]["name"], "Acme");
    assert_eq!(
        public(Method::GET, format!("/api/t/{token}"), None).await.0,
        StatusCode::GONE
    );
    assert_eq!(answers.count_documents(doc! {}).await.unwrap(), 1);
    assert_eq!(
        public(Method::GET, format!("/api/t/{}", "x".repeat(43)), None)
            .await
            .0,
        StatusCode::NOT_FOUND
    );

    // Listed for the organization (never with the token); revoked by its maker or an admin.
    let (s, list) = h
        .call(
            Method::GET,
            "/api/o/acme/links?kind=survey&subject=lead-1",
            None,
            Some(&cookie(RAVI)),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{list}");
    assert_eq!(list["items"].as_array().unwrap().len(), 1);
    assert_eq!(
        (
            list["items"][0]["status"].as_str(),
            list["items"][0]["uses"].as_u64()
        ),
        (Some("used"), Some(1))
    );
    assert!(list["items"][0].get("url").is_none_or(Value::is_null));
    let open = links
        .create("acme", NewLink::new("survey", "lead-2", ASHA))
        .await
        .unwrap();
    let open_token = open
        .url
        .clone()
        .unwrap()
        .rsplit('/')
        .next()
        .unwrap()
        .to_owned();
    let revoke = format!("/api/o/acme/links/{}/revoke", open.id);
    assert_eq!(
        h.call(Method::POST, &revoke, None, Some(&cookie(RAVI)))
            .await
            .0,
        StatusCode::FORBIDDEN
    );
    let (s, revoked) = h
        .call(Method::POST, &revoke, None, Some(&cookie(BOSS)))
        .await;
    assert_eq!(s, StatusCode::OK, "{revoked}");
    assert_eq!(revoked["status"], "revoked");
    let (s, gone) = public(Method::GET, format!("/api/t/{open_token}"), None).await;
    assert_eq!(
        (s, gone["status"].as_str()),
        (StatusCode::GONE, Some("revoked"))
    );
    assert_eq!(
        h.call(
            Method::GET,
            "/api/o/acme/links",
            None,
            Some(&cookie(OUTSIDER))
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );

    // Expired.
    let short = links
        .create(
            "acme",
            NewLink::new("survey", "lead-3", ASHA).expires_in(Duration::from_millis(1)),
        )
        .await
        .unwrap();
    tokio::time::sleep(Duration::from_millis(20)).await;
    let short_token = short.url.unwrap().rsplit('/').next().unwrap().to_owned();
    let (s, expired) = public(Method::GET, format!("/api/t/{short_token}"), None).await;
    assert_eq!(
        (s, expired["status"].as_str()),
        (StatusCode::GONE, Some("expired"))
    );
    assert!(
        links
            .create("acme", NewLink::new("nope", "x", ASHA))
            .await
            .is_err()
    );

    // Five a minute from one address for this page.
    let busy = links
        .create("acme", NewLink::new("survey", "lead-4", ASHA))
        .await
        .unwrap();
    let busy_token = busy.url.unwrap().rsplit('/').next().unwrap().to_owned();
    let path = format!("/api/t/{busy_token}");
    for _ in 0..5 {
        let (s, _) = h
            .call_with(
                Method::GET,
                &path,
                None,
                None,
                &[("x-real-ip", "192.0.2.9")],
            )
            .await;
        assert_eq!(s, StatusCode::OK);
    }
    let (s, _) = h
        .call_with(
            Method::GET,
            &path,
            None,
            None,
            &[("x-real-ip", "192.0.2.9")],
        )
        .await;
    assert_eq!(s, StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(public(Method::GET, path, None).await.0, StatusCode::OK);
    h.drop().await;
}

const PNG: &[u8] =
    b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0\x01\0\0\0\x01\x08\x06\0\0\0\x1f\x15\xc4\x89";

fn png(tag: u8) -> Vec<u8> {
    let mut b = PNG.to_vec();
    b.push(tag);
    b
}

/// Image groups of a record: uploaded or attached, at most so many per group, renamed, moved, replaced, removed;
/// readable by whoever may see the record, and kept by the file sweep while in use.
#[tokio::test]
async fn image_groups_of_records() {
    let h = harness().await;
    let a = cookie(ASHA);
    let (_, lead) = h
        .call(
            Method::POST,
            "/api/o/acme/m/leads",
            Some(json!({ "values": { "name": "Cafe Blue" } })),
            Some(&a),
        )
        .await;
    let base = format!("/api/o/acme/media/leads/{}", lead["id"].as_str().unwrap());
    let upload = |group: &str| format!("{base}/upload?group={group}");

    let (s, logo) = h
        .upload(&upload("logo"), "logo.png", &png(1), Some(&a))
        .await;
    assert_eq!(s, StatusCode::CREATED, "{logo}");
    assert_eq!(
        (logo["group"].as_str(), logo["name"].as_str()),
        (Some("logo"), Some("logo.png"))
    );
    assert_eq!(logo["file"]["mime"], "image/png");
    assert_eq!(logo["createdBy"], ASHA);
    let logo_file = logo["file"]["id"].as_str().unwrap().to_owned();
    assert_eq!(logo["url"], format!("/api/o/acme/files/{logo_file}"));
    let (s, full) = h
        .upload(&upload("logo"), "other.png", &png(2), Some(&a))
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(
        full["fields"]["file"]
            .as_str()
            .unwrap()
            .contains("at most 1 image"),
        "{full}"
    );
    let (s, _) = h
        .upload(
            &upload("image"),
            "x.svg",
            b"<svg xmlns=\"http://www.w3.org/2000/svg\"/>",
            Some(&a),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "no SVG");
    let mut big = png(3);
    big.resize(1024 * 1024 + 10, 0);
    let (s, large) = h.upload(&upload("image"), "big.png", &big, Some(&a)).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(
        large["fields"]["file"].as_str().unwrap().contains("1 MB"),
        "{large}"
    );
    assert_eq!(
        h.upload(&upload("nope"), "x.png", &png(4), Some(&a))
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        h.upload(&format!("{base}/upload"), "x.png", &png(4), Some(&a))
            .await
            .0,
        StatusCode::BAD_REQUEST
    );

    // Two uploads and one attached file fill the image group.
    let mut images = Vec::new();
    for n in 0..2 {
        let (s, img) = h
            .upload(
                &format!("{}&name=Front%20{n}", upload("image")),
                "front.png",
                &png(10 + n),
                Some(&a),
            )
            .await;
        assert_eq!(s, StatusCode::CREATED, "{img}");
        images.push(img);
    }
    assert_eq!(images[1]["name"], "Front 1");
    let (s, stored) = h
        .upload("/api/o/acme/files", "menu.png", &png(20), Some(&a))
        .await;
    assert_eq!(s, StatusCode::CREATED, "{stored}");
    let (s, pdf) = h
        .upload("/api/o/acme/files", "menu.pdf", b"%PDF-1.4 menu", Some(&a))
        .await;
    assert_eq!(s, StatusCode::CREATED, "{pdf}");
    let attach = format!("{base}/attach");
    let (s, refused) = h
        .call(
            Method::POST,
            &attach,
            Some(json!({ "group": "image", "fileId": pdf["id"] })),
            Some(&a),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{refused}");
    let (s, menu) = h
        .call(
            Method::POST,
            &attach,
            Some(json!({ "group": "image", "fileId": stored["id"], "name": "Menu" })),
            Some(&a),
        )
        .await;
    assert_eq!(s, StatusCode::CREATED, "{menu}");
    assert_eq!(menu["name"], "Menu");
    let (s, _) = h
        .upload(&upload("image"), "fourth.png", &png(30), Some(&a))
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "3 images at most");

    let (s, groups) = h.call(Method::GET, &base, None, Some(&cookie(RAVI))).await;
    assert_eq!(s, StatusCode::OK, "{groups}");
    let counts: Vec<(String, usize)> = groups["groups"]
        .as_array()
        .unwrap()
        .iter()
        .map(|g| {
            (
                g["id"].as_str().unwrap().to_owned(),
                g["items"].as_array().unwrap().len(),
            )
        })
        .collect();
    assert_eq!(
        counts,
        vec![("logo".to_owned(), 1), ("image".to_owned(), 3)]
    );
    assert_eq!(
        groups["groups"][1]["items"][2]["name"], "Menu",
        "in the order added"
    );
    assert_eq!(groups["groups"][1]["max"], 3);

    // Rename; move only into a group with room.
    let item = |v: &Value| format!("{base}/{}", v["id"].as_str().unwrap());
    let (s, renamed) = h
        .call(
            Method::PUT,
            &item(&images[0]),
            Some(json!({ "name": "Storefront" })),
            Some(&a),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{renamed}");
    assert_eq!(renamed["name"], "Storefront");
    assert_eq!(
        h.call(
            Method::PUT,
            &item(&images[0]),
            Some(json!({ "group": "logo" })),
            Some(&a)
        )
        .await
        .0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        h.call(
            Method::PUT,
            &item(&images[0]),
            Some(json!({ "name": "  " })),
            Some(&a)
        )
        .await
        .0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        h.call(Method::DELETE, &item(&logo), None, Some(&a)).await.0,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        h.call(Method::DELETE, &item(&logo), None, Some(&a)).await.0,
        StatusCode::NOT_FOUND
    );
    let (s, moved) = h
        .call(
            Method::PUT,
            &item(&images[0]),
            Some(json!({ "group": "logo" })),
            Some(&a),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{moved}");
    assert_eq!(moved["group"], "logo");

    // Replace the file of an image.
    let old_file = images[1]["file"]["id"].as_str().unwrap().to_owned();
    let (s, replaced) = h
        .upload(
            &format!("{}/replace", item(&images[1])),
            "new.png",
            &png(40),
            Some(&a),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{replaced}");
    assert_ne!(replaced["file"]["id"].as_str().unwrap(), old_file);
    assert_eq!(replaced["name"], "Front 1", "the name stays");

    // Anyone who may see the record may load its images; others may not.
    let new_file = replaced["file"]["id"].as_str().unwrap().to_owned();
    let file = |id: &str| format!("/api/o/acme/files/{id}");
    let res = h
        .raw(
            Method::GET,
            &file(&new_file),
            Body::empty(),
            None,
            Some(&cookie(RAVI)),
        )
        .await;
    assert_eq!(res.status(), StatusCode::OK);
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(bytes.as_ref(), png(40).as_slice());
    assert_eq!(
        h.call(Method::GET, &base, None, Some(&cookie(OUTSIDER)))
            .await
            .0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        h.call(Method::GET, "/api/o/acme/media/notes/x", None, Some(&a))
            .await
            .0,
        StatusCode::NOT_FOUND,
        "notes have no images"
    );
    assert_eq!(
        h.call(Method::GET, "/api/o/acme/media/leads/nope", None, Some(&a))
            .await
            .0,
        StatusCode::NOT_FOUND
    );

    // The sweep keeps files in use as images and removes the ones no longer used.
    let tomorrow = DateTime::from_millis(DateTime::now().timestamp_millis() + 86_400_000);
    let removed = crate::files::sweep(&h.records, tomorrow).await.unwrap();
    assert_eq!(
        removed, 3,
        "the removed logo, the replaced file and the unused PDF"
    );
    let status = |id: String| {
        let h = &h;
        async move {
            h.raw(
                Method::GET,
                &file(&id),
                Body::empty(),
                None,
                Some(&cookie(BOSS)),
            )
            .await
            .status()
        }
    };
    assert_eq!(status(new_file).await, StatusCode::OK);
    assert_eq!(
        status(stored["id"].as_str().unwrap().to_owned()).await,
        StatusCode::OK
    );
    assert_eq!(status(old_file).await, StatusCode::NOT_FOUND);
    assert_eq!(status(logo_file).await, StatusCode::NOT_FOUND);
    h.drop().await;
}
