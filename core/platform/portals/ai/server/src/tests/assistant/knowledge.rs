use super::*;

#[tokio::test]
async fn writes_versions_and_restores_articles() {
    let w = world().await;
    let a = w
        .article(json!({ "tags": [" money ", ""], "topic": "Finance" }))
        .await;
    assert_eq!((&a["tags"], &a["version"]), (&json!(["money"]), &json!(1)));
    let path = format!("/assistant/articles/{}", a["id"].as_str().unwrap());
    let change = json!({ "title": "Refunds", "body": "Refunds take ten working days.", "status": "draft", "version": 1 });
    let (s, b) = w
        .call(&w.admin, Method::PUT, &path, Some(change.clone()))
        .await;
    assert_eq!(
        (s, &b["version"], &b["topic"]),
        (StatusCode::OK, &json!(2), &json!(""))
    );
    assert_eq!(
        w.call(&w.admin, Method::PUT, &path, Some(change)).await.0,
        StatusCode::CONFLICT
    );
    let (_, detail) = w.get(&w.owner, &path).await;
    assert_eq!(
        detail["versions"][0]["body"],
        "Refunds take five working days."
    );
    let (_, back) = w
        .post(
            &w.admin,
            &format!("{path}/restore"),
            json!({ "version": 1 }),
        )
        .await;
    assert_eq!(
        (&back["body"], &back["version"], &back["status"]),
        (
            &json!("Refunds take five working days."),
            &json!(3),
            &json!("draft")
        )
    );
    assert_eq!(
        w.post(
            &w.admin,
            &format!("{path}/restore"),
            json!({ "version": 9 })
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );

    assert_eq!(
        w.call(&w.admin, Method::DELETE, &path, None).await.0,
        StatusCode::CONFLICT
    );
    let away = json!({ "title": "Refunds", "body": "Refunds take five working days.", "status": "archived", "version": 3 });
    w.call(&w.admin, Method::PUT, &path, Some(away)).await;
    let (_, list) = w.get(&w.admin, "/assistant/articles").await;
    assert_eq!(
        (&list["total"], &list["counts"]["archived"]),
        (&json!(0), &json!(1))
    );
    assert_eq!(
        w.get(&w.admin, "/assistant/articles?status=archived&q=FIVE")
            .await
            .1["total"],
        1
    );
    assert_eq!(
        w.call(&w.admin, Method::DELETE, &path, None).await.0,
        StatusCode::OK
    );
    assert_eq!(w.get(&w.admin, &path).await.0, StatusCode::NOT_FOUND);
    w.h.drop().await;
}

#[tokio::test]
async fn refuses_bad_articles_and_other_people() {
    let w = world().await;
    let ravi = other_org(&w).await;
    let bad = json!({ "title": "x", "body": "short", "status": "odd", "audience": ["moon"], "tags": vec!["t"; 21] });
    let (s, e) = w.post(&w.admin, "/assistant/articles", bad).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    for key in ["title", "body", "status", "audience", "tags"] {
        assert!(e["fields"][key].is_string(), "{key}: {e}");
    }
    let a = w.article(json!({})).await;
    let path = format!("/assistant/articles/{}", a["id"].as_str().unwrap());
    assert_eq!(
        w.get(&w.asha, "/assistant/articles").await.0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(w.get(&w.asha, &path).await.0, StatusCode::FORBIDDEN);
    let (s, _) =
        w.h.call(Method::GET, &format!("/api/o/zen{path}"), None, Some(&ravi))
            .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (_, found) =
        w.h.call(
            Method::GET,
            "/api/o/zen/assistant/search?q=refunds",
            None,
            Some(&ravi),
        )
        .await;
    assert_eq!(found["items"], json!([]));
    w.h.drop().await;
}

#[tokio::test]
async fn finds_only_what_the_person_may_read() {
    let w = world().await;
    let open = w.article(json!({ "title": "Refunds for everybody" })).await;
    w.article(json!({ "title": "Refunds over the limit", "audience": ["managers"] }))
        .await;
    w.article(json!({ "title": "Refunds in finance", "audience": ["finance"] }))
        .await;
    w.article(json!({ "title": "Refunds at the AI desk", "audience": ["ai"] }))
        .await;
    w.article(json!({ "title": "Refunds not ready", "status": "draft" }))
        .await;
    let titles = async |who: &str, q: &str| -> Vec<String> {
        let (_, v) = w.get(who, &format!("/assistant/search?q={q}")).await;
        let mut t: Vec<String> = v["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|i| i["title"].as_str().unwrap().to_owned())
            .collect();
        t.sort();
        t
    };
    assert_eq!(
        titles(&w.asha, "refunds").await,
        ["Refunds at the AI desk", "Refunds for everybody"]
    );
    assert_eq!(titles(&w.admin, "refunds").await.len(), 4);
    // Part of a word is found too, and nothing is nothing.
    assert_eq!(titles(&w.asha, "refu").await.len(), 2);
    assert!(titles(&w.asha, "holiday").await.is_empty() && titles(&w.asha, "").await.is_empty());
    let (_, read) = w
        .get(
            &w.asha,
            &format!("/assistant/read/{}", open["id"].as_str().unwrap()),
        )
        .await;
    assert_eq!(read["body"], "Refunds take five working days.");
    assert_eq!(
        w.get(&w.asha, "/assistant/read/nothing").await.0,
        StatusCode::NOT_FOUND
    );
    w.h.drop().await;
}

#[tokio::test]
async fn gives_notes_to_the_right_people_at_the_right_time() {
    let w = world().await;
    let note = |title: &str, more: Value| {
        let mut v = json!({ "title": title, "body": format!("{title}: be extra helpful.") });
        for (k, part) in more.as_object().unwrap() {
            v[k] = part.clone();
        }
        v
    };
    for n in [
        note("Always", json!({ "priority": 1 })),
        note(
            "Managers only",
            json!({ "audience": ["managers"], "priority": 9 }),
        ),
        note("Switched off", json!({ "enabled": false })),
        note("Is over", json!({ "endsAt": "2020-01-01T00:00:00Z" })),
        note("Comes later", json!({ "startsAt": "2099-01-01T00:00:00Z" })),
    ] {
        assert_eq!(
            w.post(&w.admin, "/assistant/notes", n).await.0,
            StatusCode::CREATED
        );
    }
    let bad = json!({ "title": "x", "body": "y", "priority": 101, "audience": ["moon"], "startsAt": "soon" });
    let (s, e) = w.post(&w.admin, "/assistant/notes", bad).await;
    assert_eq!(
        (s, e["fields"].as_object().unwrap().len()),
        (StatusCode::UNPROCESSABLE_ENTITY, 5)
    );
    let turned = note(
        "Backwards",
        json!({ "startsAt": "2027-01-02T00:00:00Z", "endsAt": "2027-01-01T00:00:00Z" }),
    );
    assert!(w.post(&w.admin, "/assistant/notes", turned).await.1["fields"]["endsAt"].is_string());

    let notes = async |role: &str| {
        let (s, p) = w
            .post(
                &w.admin,
                "/assistant/preview",
                json!({ "role": role, "question": "Hi", "portals": ["hr"] }),
            )
            .await;
        assert_eq!(s, StatusCode::OK, "{p}");
        p["parts"]
            .as_array()
            .unwrap()
            .iter()
            .find(|p| p["key"] == "notes")
            .unwrap()["text"]
            .as_str()
            .unwrap()
            .to_owned()
    };
    assert_eq!(notes("member").await, "Always\nAlways: be extra helpful.");
    assert!(notes("manager").await.starts_with("Managers only"));

    let (_, list) = w.get(&w.admin, "/assistant/notes").await;
    assert_eq!(list["items"].as_array().unwrap().len(), 5);
    let id = list["items"][0]["id"].as_str().unwrap();
    let (_, saved) = w
        .call(
            &w.admin,
            Method::PUT,
            &format!("/assistant/notes/{id}"),
            Some(note("Managers first", json!({}))),
        )
        .await;
    assert_eq!(
        (&saved["id"], &saved["title"]),
        (&json!(id), &json!("Managers first"))
    );
    assert_eq!(
        w.call(
            &w.admin,
            Method::DELETE,
            &format!("/assistant/notes/{id}"),
            None
        )
        .await
        .0,
        StatusCode::OK
    );
    assert_eq!(
        w.call(
            &w.admin,
            Method::DELETE,
            &format!("/assistant/notes/{id}"),
            None
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        w.get(&w.asha, "/assistant/notes").await.0,
        StatusCode::FORBIDDEN
    );
    w.h.drop().await;
}

#[tokio::test]
async fn previews_exactly_what_is_sent() {
    let w = world().await;
    w.article(json!({})).await;
    w.set(json!({ "instructions": "Be brief.", "members": { "instructions": "Say who to ask." }, "context": { "guide": false } })).await;
    let (_, p) = w
        .post(
            &w.admin,
            "/assistant/preview",
            json!({ "role": "member", "question": "refunds" }),
        )
        .await;
    let part = |key: &str| {
        p["parts"]
            .as_array()
            .unwrap()
            .iter()
            .find(|p| p["key"] == key)
            .unwrap()
            .clone()
    };
    assert!(
        part("rules")["text"]
            .as_str()
            .unwrap()
            .contains("- search_articles:")
            && !part("rules")["text"]
                .as_str()
                .unwrap()
                .contains("ai_overview")
    );
    assert_eq!(part("instructions")["text"], "Be brief.\n\nSay who to ask.");
    assert!(
        part("articles")["text"]
            .as_str()
            .unwrap()
            .contains("[1] Refunds")
    );
    assert_eq!(
        (&part("guide")["text"], &part("guide")["leftOut"]),
        (&json!(""), &json!("Switched off"))
    );
    assert!(p["chars"].as_u64().unwrap() > 500 && p["tokens"].as_u64().unwrap() > 100);
    assert_eq!(
        w.post(
            &w.admin,
            "/assistant/preview",
            json!({ "role": "member", "portals": ["moon"] })
        )
        .await
        .0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        w.post(&w.asha, "/assistant/preview", json!({ "role": "member" }))
            .await
            .0,
        StatusCode::FORBIDDEN
    );
    w.h.drop().await;
}
