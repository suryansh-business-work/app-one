use super::*;
use futures::future::join_all;

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn one_time_is_never_given_to_two_people() {
    let w = World::new().await;
    let ana = w.person("Ana").await;
    let massage = w.service("Massage", json!({}), &[&ana]).await;
    let facial = w.service("Facial", json!({}), &[&ana]).await;
    let start = w.at(&monday(), "10:00").await;
    let mut proofs = Vec::new();
    for i in 0..12 {
        proofs.push(w.proof(&format!("v{i}@x.test")).await);
    }
    // Twelve people at once, for two services of the same person at the same time.
    let all = join_all(proofs.iter().enumerate().map(|(i, proof)| {
        let service = if i % 2 == 0 { &massage } else { &facial };
        let wish = json!({ "service": service, "start": start, "name": "V", "guests": 1, "accepted": true, "proof": proof });
        w.visit(Method::POST, "/book", wish, "")
    }))
    .await;
    let won = all.iter().filter(|a| a.0 == 200).count();
    assert_eq!(won, 1, "{all:?}");
    for lost in all.iter().filter(|a| a.0 != 200) {
        assert_eq!(lost.0, 409, "{}", lost.1);
    }
    let held =
        w.h.records
            .db
            .collection::<Document>("_busy")
            .count_documents(doc! { "thing": &ana })
            .await
            .unwrap();
    assert_eq!(held, 1);
    assert!(
        !w.free(&massage, &monday())
            .await
            .contains(&"10:00".to_owned())
    );
    w.h.drop().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_class_takes_as_many_as_it_has_places() {
    let w = World::new().await;
    let ben = w.person("Ben").await;
    let hall = w
        .add(
            "resources",
            json!({ "name": "Hall", "kind": "room", "seats": 5 }),
        )
        .await;
    let yoga = w
        .service("Yoga", json!({ "seats": 8, "maxGuests": 2 }), &[])
        .await;
    ok(w.boss(
        Method::PUT,
        &format!("bookings/services/{yoga}/crew"),
        json!({ "people": [ben], "rooms": [hall] }),
    )
    .await);
    let start = w.at(&monday(), "11:00").await;
    let mut proofs = Vec::new();
    for i in 0..9 {
        proofs.push(w.proof(&format!("y{i}@x.test")).await);
    }
    let all = join_all(proofs.iter().map(|proof| {
        let wish = json!({ "service": yoga, "start": start, "name": "Y", "guests": 1, "accepted": true, "proof": proof });
        w.visit(Method::POST, "/book", wish, "")
    }))
    .await;
    assert_eq!(
        all.iter().filter(|a| a.0 == 200).count(),
        5,
        "the hall is for five: {all:?}"
    );
    // Somebody who cancels makes room again.
    let first = all.iter().find(|a| a.0 == 200).unwrap().1["key"]
        .as_str()
        .unwrap()
        .to_owned();
    ok(w.visit(Method::POST, "/my/cancel", json!({}), &first).await);
    let slots = w
        .see(&format!("/slots?service={yoga}&from={}&days=1", monday()))
        .await;
    let eleven = slots["slots"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["time"] == "11:00")
        .unwrap()
        .clone();
    assert_eq!(eleven["left"], 1);
    let two = w
        .book(
            "pair@x.test",
            json!({ "service": yoga, "start": start, "guests": 2 }),
        )
        .await;
    assert_eq!(two.0, 409);
    let three = w
        .book(
            "trio@x.test",
            json!({ "service": yoga, "start": start, "guests": 3 }),
        )
        .await;
    assert_eq!(field(&three, "guests"), "Book for at most 2.");
    w.h.drop().await;
}

#[tokio::test]
async fn times_follow_hours_days_off_and_free_time_between() {
    let w = World::new().await;
    let day = monday();
    let ana = w.person("Ana").await;
    let cut = w
        .service(
            "Haircut",
            json!({ "duration": 60, "step": 30, "after": 15 }),
            &[&ana],
        )
        .await;
    let free = w.free(&cut, &day).await;
    assert_eq!(
        (
            free.first().unwrap().as_str(),
            free.last().unwrap().as_str(),
            free.len()
        ),
        ("09:00", "16:00", 15)
    );
    let start = w.at(&day, "11:00").await;
    ok(
        w.book("a@x.test", json!({ "service": cut, "start": start }))
            .await,
    );
    let free = w.free(&cut, &day).await;
    // Until 12:15 she is busy, and whoever comes before needs to be gone with their quarter of an hour by 11.
    assert!(
        !free.contains(&"10:00".into()) && !free.contains(&"12:00".into()),
        "{free:?}"
    );
    assert!(
        free.contains(&"09:30".into()) && free.contains(&"12:30".into()),
        "{free:?}"
    );
    // A special day, then a holiday of the place, then one only for her.
    let special = json!({ "hours": { "week": vec![json!([]); 7], "days": [{ "date": day, "spans": [{ "from": "20:00", "until": "24:00" }] }] } });
    ok(
        w.boss(Method::PUT, &format!("bookings/hours/{ana}"), special)
            .await,
    );
    assert_eq!(w.free(&cut, &day).await.last().unwrap(), "23:00");
    let off = w
        .add(
            "holidays",
            json!({ "name": "Away", "from": day, "resource": ana }),
        )
        .await;
    assert!(w.free(&cut, &day).await.is_empty());
    ok(
        w.boss(Method::DELETE, &format!("m/holidays/{off}"), json!({}))
            .await,
    );
    assert!(!w.free(&cut, &day).await.is_empty());
    w.add(
        "holidays",
        json!({ "name": "Closed", "from": add_days(&day, -1), "until": add_days(&day, 1) }),
    )
    .await;
    assert!(w.free(&cut, &day).await.is_empty());
    let closed = w
        .book(
            "b@x.test",
            json!({ "service": cut, "start": w.at(&day, "20:00").await }),
        )
        .await;
    assert!(field(&closed, "start").contains("cannot be booked"));
    w.h.drop().await;
}

#[tokio::test]
async fn the_clock_on_the_wall_counts_when_clocks_change() {
    let w = World::new().await;
    let zone = crate::zone::zone(&w.h.records.db, "America/New_York")
        .await
        .unwrap();
    // Clocks go forward on 14 March 2027 and back on 7 November 2027; both within what is asked for.
    let long = |day: &str| (zone.at(&add_days(day, 1), 0) - zone.at(day, 0)) / crate::cx::HOUR;
    assert_eq!(
        (long("2027-03-13"), long("2027-03-14"), long("2027-11-07")),
        (24, 23, 25)
    );
    assert_eq!(
        iso(zone.parse("2027-03-13T09:00").unwrap()),
        "2027-03-13T14:00:00Z"
    );
    assert_eq!(
        iso(zone.parse("2027-03-15T09:00").unwrap()),
        "2027-03-15T13:00:00Z"
    );
    let same = crate::zone::zone(&w.h.records.db, "Asia/Kathmandu")
        .await
        .unwrap();
    assert_eq!(
        iso(same.parse("2027-01-01T05:45").unwrap()),
        "2027-01-01T00:00:00Z",
        "not a whole hour"
    );
    let wrong = crate::zone::zone(&w.h.records.db, "Mars/Base")
        .await
        .unwrap_err();
    assert_eq!(wrong.status, 422);
    assert!(crate::zone::zone(&w.h.records.db, "+05:30").await.is_err());
    // A place in another zone: nine there, not nine in Lisbon.
    let there = w
        .add(
            "places",
            json!({ "name": "Kathmandu", "timeZone": "Asia/Kathmandu" }),
        )
        .await;
    let call = w.service("Walk", json!({ "place": there }), &[]).await;
    let slots = w
        .see(&format!("/slots?service={call}&from={}&days=1", monday()))
        .await;
    let first = &slots["slots"][0];
    assert_eq!(
        (
            first["time"].as_str(),
            &first["start"].as_str().unwrap()[11..16]
        ),
        (Some("09:00"), "03:15")
    );
    let odd = w
        .boss(
            Method::POST,
            "m/places",
            json!({ "values": { "name": "Nowhere", "timeZone": "Mars/Base" } }),
        )
        .await;
    assert!(field(&odd, "timeZone").contains("Europe/Lisbon"));
    w.h.drop().await;
}

#[tokio::test]
async fn visitors_choose_whom_they_want() {
    let w = World::new().await;
    let (ana, ben) = (w.person("Ana").await, w.person("Ben").await);
    let cut = w.service("Haircut", json!({}), &[&ana, &ben]).await;
    let start = w.at(&monday(), "10:00").await;
    let mine = ok(w
        .book(
            "a@x.test",
            json!({ "service": cut, "start": start, "with": ben }),
        )
        .await);
    assert_eq!(mine["with"], "Ben");
    let again = w
        .book(
            "b@x.test",
            json!({ "service": cut, "start": start, "with": ben }),
        )
        .await;
    assert_eq!(again.0, 409);
    let any = ok(w
        .book("c@x.test", json!({ "service": cut, "start": start }))
        .await);
    assert_eq!(any["with"], "Ana", "whoever is free");
    let facts = w.see("").await;
    let people = facts["services"][0]["people"].as_array().unwrap();
    assert_eq!(people.len(), 2);
    assert!(
        !facts.to_string().contains("ana@aurora.test"),
        "work addresses stay inside"
    );
    w.h.drop().await;
}

#[tokio::test]
async fn visitors_move_and_cancel_their_own_booking() {
    let w = World::new().await;
    let ana = w.person("Ana").await;
    let rules = w.add("policies", json!({ "name": "Strict", "fullHours": 48, "partHours": 24, "partPercent": 50, "changeHours": 12, "moves": 1 })).await;
    let cut = w
        .service("Haircut", json!({ "policy": rules }), &[&ana])
        .await;
    let (ten, two) = (
        w.at(&monday(), "10:00").await,
        w.at(&monday(), "14:00").await,
    );
    let mine = ok(w
        .book("a@x.test", json!({ "service": cut, "start": ten }))
        .await);
    let k = mine["key"].as_str().unwrap().to_owned();
    assert_eq!(
        (&mine["status"], &mine["canMove"]),
        (&json!("confirmed"), &json!(true))
    );
    assert_eq!(mine["policy"]["lines"].as_array().unwrap().len(), 3);
    // The message holds the same kind of link, and this portal keeps no copy of it.
    let mail = w.mails("booked", "a@x.test").await.pop().unwrap();
    assert!(mail.on("secret"));
    let kept =
        w.h.records
            .all(ORG, "notices", &Values::new())
            .await
            .unwrap();
    assert!(
        kept.iter()
            .all(|n| !n.values.s("body").contains(&key(&mail)))
    );
    let same = ok(w.visit(Method::GET, "/my", Value::Null, &key(&mail)).await);
    assert_eq!(same["number"], mine["number"]);

    let moved = ok(w
        .visit(Method::POST, "/my/move", json!({ "start": two }), &k)
        .await);
    assert_eq!(
        (&moved["startsAt"], &moved["canMove"]),
        (&json!(two), &json!(false))
    );
    let twice = w
        .visit(Method::POST, "/my/move", json!({ "start": ten }), &k)
        .await;
    assert!(
        twice.1["error"]
            .as_str()
            .unwrap()
            .contains("cannot be moved again")
    );
    assert!(
        w.free(&cut, &monday()).await.contains(&"10:00".into()),
        "the old time is free"
    );
    assert_eq!(w.mails("moved", "a@x.test").await.len(), 1);
    assert_eq!(
        w.mails("team", "ana@aurora.test").await.len(),
        2,
        "booked and moved"
    );

    let gone = ok(w
        .visit(
            Method::POST,
            "/my/cancel",
            json!({ "reason": "ill", "note": "Sorry" }),
            &k,
        )
        .await);
    assert_eq!(
        (&gone["status"], &gone["canCancel"]),
        (&json!("cancelled"), &json!(false))
    );
    assert_eq!(
        w.visit(Method::POST, "/my/cancel", json!({}), &k).await.0,
        409
    );
    assert_eq!(
        w.visit(Method::POST, "/my/move", json!({ "start": ten }), &k)
            .await
            .0,
        409
    );
    assert!(w.free(&cut, &monday()).await.contains(&"14:00".into()));
    let odd = w
        .book("b@x.test", json!({ "service": cut, "start": ten }))
        .await
        .1;
    let odd = w
        .visit(
            Method::POST,
            "/my/cancel",
            json!({ "reason": "because" }),
            odd["key"].as_str().unwrap(),
        )
        .await;
    assert!(field(&odd, "reason").contains("options"));
    w.h.drop().await;
}

#[tokio::test]
async fn too_late_is_too_late_online() {
    let w = World::new().await;
    let cut = w
        .service("Haircut", json!({ "payment": "none" }), &[])
        .await;
    let mine = ok(w
        .book(
            "a@x.test",
            json!({ "service": cut, "start": w.at(&monday(), "10:00").await }),
        )
        .await);
    let k = mine["key"].as_str().unwrap();
    let id =
        w.h.records
            .all(ORG, "bookings", &Values::new())
            .await
            .unwrap()[0]
            .id
            .clone();
    w.set("bookings", &id, doc! { "values.startsAt": iso(now() + crate::cx::HOUR), "values.endsAt": iso(now() + 2 * crate::cx::HOUR) }).await;
    for step in ["/my/cancel", "/my/move"] {
        let late = w
            .visit(
                Method::POST,
                step,
                json!({ "start": w.at(&monday(), "11:00").await }),
                k,
            )
            .await;
        assert!(
            late.1["error"]
                .as_str()
                .unwrap()
                .starts_with("It is too late"),
            "{}",
            late.1
        );
    }
    // The team still can.
    let done = w
        .post(
            &format!("bookings/bookings/{id}/cancel"),
            json!({ "reason": "weather" }),
        )
        .await;
    assert_eq!(done["record"]["values"]["cancelledBy"], "team");
    let told = w.mails("cancelled", "a@x.test").await.pop().unwrap();
    assert!(told.s("body").contains("Reason: Weather."));
    w.h.drop().await;
}

#[tokio::test]
async fn a_second_click_books_nothing_twice_and_overlaps_are_asked_about() {
    let w = World::new().await;
    let (ana, ben) = (w.person("Ana").await, w.person("Ben").await);
    let cut = w.service("Haircut", json!({}), &[&ana]).await;
    let nails = w.service("Nails", json!({}), &[&ben]).await;
    let start = w.at(&monday(), "10:00").await;
    let proof = w.proof("a@x.test").await;
    let wish = |service: &str, more: Value| {
        let mut v = json!({ "service": service, "start": start, "name": "A", "guests": 1, "accepted": true, "proof": proof });
        v.as_object_mut().unwrap().extend(values(more));
        v
    };
    let one = ok(w
        .visit(
            Method::POST,
            "/book",
            wish(&cut, json!({ "attempt": "t1" })),
            "",
        )
        .await);
    let two = ok(w
        .visit(
            Method::POST,
            "/book",
            wish(&cut, json!({ "attempt": "t1" })),
            "",
        )
        .await);
    assert_eq!(one["number"], two["number"]);
    let clash = w
        .visit(
            Method::POST,
            "/book",
            wish(&nails, json!({ "attempt": "t2" })),
            "",
        )
        .await;
    assert_eq!(
        (clash.0.as_u16(), &clash.1["overlap"]["what"]),
        (409, &json!("Haircut"))
    );
    ok(w.visit(
        Method::POST,
        "/book",
        wish(&nails, json!({ "attempt": "t2", "overlapOk": true })),
        "",
    )
    .await);
    // Somebody else who books then hears nothing of it.
    let other = w
        .book("b@x.test", json!({ "service": nails, "start": start }))
        .await;
    assert!(other.1.get("overlap").is_none());
    w.h.drop().await;
}

#[tokio::test]
async fn reminders_go_out_once_and_visits_end() {
    let w = World::new().await;
    let cut = w
        .service(
            "Haircut",
            json!({ "prepare": "Come with dry hair", "link": "https://meet.test/x" }),
            &[],
        )
        .await;
    let mine = ok(w
        .book(
            "a@x.test",
            json!({ "service": cut, "start": w.at(&monday(), "10:00").await }),
        )
        .await);
    assert_eq!(
        (&mine["link"], &mine["prepare"]),
        (&json!("https://meet.test/x"), &json!("Come with dry hair"))
    );
    let id =
        w.h.records
            .all(ORG, "bookings", &Values::new())
            .await
            .unwrap()[0]
            .id
            .clone();
    w.tick().await;
    assert!(
        w.mails("reminder", "a@x.test").await.is_empty(),
        "too early"
    );
    let old = mongodb::bson::DateTime::from_millis(now() - 9 * DAY);
    let hour = crate::cx::HOUR;
    w.set("bookings", &id, doc! { "values.startsAt": iso(now() + 20 * hour), "values.endsAt": iso(now() + 21 * hour), "createdAt": old }).await;
    w.tick().await;
    w.tick().await;
    let told = w.mails("reminder", "a@x.test").await;
    assert_eq!(told.len(), 1);
    assert!(
        told[0].s("body").contains("Come with dry hair") && told[0].s("body").contains("meet.test")
    );
    w.set(
        "bookings",
        &id,
        doc! { "values.startsAt": iso(now() + hour), "values.endsAt": iso(now() + 2 * hour) },
    )
    .await;
    w.tick().await;
    assert_eq!(
        w.mails("reminder", "a@x.test").await.len(),
        2,
        "the second one, two hours before"
    );
    w.set(
        "bookings",
        &id,
        doc! { "values.startsAt": iso(now() - 5 * hour), "values.endsAt": iso(now() - 3 * hour) },
    )
    .await;
    w.tick().await;
    assert_eq!(w.values("bookings", &id).await.s("status"), "completed");
    let no = w
        .post(
            &format!("bookings/bookings/{id}/finish"),
            json!({ "came": false }),
        )
        .await;
    assert_eq!(
        no["record"]["values"]["status"], "no-show",
        "the team knows better"
    );
    w.h.drop().await;
}

#[tokio::test]
async fn somebody_who_just_booked_gets_no_reminder_for_it() {
    let w = World::new().await;
    let cut = w.service("Haircut", json!({}), &[]).await;
    ok(w.book(
        "a@x.test",
        json!({ "service": cut, "start": w.at(&monday(), "10:00").await }),
    )
    .await);
    let id =
        w.h.records
            .all(ORG, "bookings", &Values::new())
            .await
            .unwrap()[0]
            .id
            .clone();
    w.set(
        "bookings",
        &id,
        doc! { "values.startsAt": iso(now() + 5 * crate::cx::HOUR) },
    )
    .await;
    w.tick().await;
    assert!(w.mails("reminder", "a@x.test").await.is_empty());
    w.h.drop().await;
}
