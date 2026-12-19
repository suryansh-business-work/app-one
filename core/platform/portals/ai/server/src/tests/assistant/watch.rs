use super::*;

#[tokio::test]
async fn shows_managers_the_numbers_and_not_the_words() {
    let w = world_with_events().await;
    w.article(json!({})).await;
    let private = w
        .ask(
            &w.asha,
            "",
            "My salary is too low",
            &[reply(json!({ "sources": [] }))],
        )
        .await;
    w.set(json!({ "readTexts": true })).await;
    assert_eq!(
        w.get(&w.asha, "/assistant/start").await.1["readTexts"],
        true
    );
    let open = w
        .ask(
            &w.asha,
            private["chat"].as_str().unwrap(),
            "Mail me at asha.k@acme.com about refunds",
            &[
                wants("my_usage", json!({})),
                reply(json!({ "sources": [1] })),
            ],
        )
        .await;
    assert_eq!(open["status"], "answered");
    w.ask(
        &w.admin,
        "",
        "Cricket?",
        &[reply(json!({ "onTopic": false }))],
    )
    .await;

    let (s, log) = w
        .get(&w.owner, "/assistant/log/questions?person=asha@acme.com")
        .await;
    assert_eq!((s, &log["total"]), (StatusCode::OK, &json!(2)));
    let (new, old) = (&log["items"][0], &log["items"][1]);
    assert_eq!(
        (&old["readable"], &old["question"], &old["answer"]),
        (&json!(false), &Value::Null, &Value::Null)
    );
    assert_eq!(new["question"], "Mail me at a•••@acme.com about refunds");
    for (q, n) in [
        ("status=off-topic", 1),
        ("tool=my_usage", 1),
        ("q=salary", 0),
        ("q=refunds", 1),
        ("days=1", 3),
    ] {
        assert_eq!(
            w.get(&w.owner, &format!("/assistant/log/questions?{q}"))
                .await
                .1["total"],
            n,
            "{q}"
        );
    }
    let (_, chats) = w.get(&w.owner, "/assistant/log/chats?live=true").await;
    assert_eq!((&chats["total"], &chats["live"]), (&json!(2), &json!(2)));
    let one = w
        .get(&w.owner, "/assistant/log/chats?person=asha@acme.com")
        .await
        .1["items"][0]
        .clone();
    assert_eq!(
        (&one["questions"], &one["title"], &one["last"], &one["live"]),
        (&json!(2), &Value::Null, &json!("answered"), &json!(true))
    );
    let (_, chat) = w
        .get(
            &w.owner,
            &format!("/assistant/log/chats/{}", one["id"].as_str().unwrap()),
        )
        .await;
    assert!(
        !chat.to_string().contains("salary") && chat["messages"].as_array().unwrap().len() == 2
    );
    assert!(w.audit().await.contains(&"opened".to_owned()));
    assert_eq!(
        w.get(&w.owner, "/assistant/log/chats/gone").await.0,
        StatusCode::NOT_FOUND
    );

    let (_, r) = w.get(&w.owner, "/assistant/report?days=7").await;
    assert_eq!(
        (
            &r["totals"]["questions"],
            &r["totals"]["people"],
            &r["totals"]["answeredShare"]
        ),
        (&json!(3), &json!(2), &json!(66.7))
    );
    assert_eq!(
        (&r["byTool"][0]["key"], &r["byArticle"][0]["key"]),
        (&json!("My AI usage"), &json!("Refunds"))
    );
    assert_eq!(
        (r["daily"].as_array().unwrap().len(), &r["outcomes"][3]),
        (8, &json!({ "key": "off-topic", "count": 1 }))
    );
    for path in [
        "report",
        "cost",
        "log/questions",
        "log/chats",
        "log/chats/x",
        "audit",
        "audit/verify",
        "feedback",
        "people",
        "tools",
        "models",
    ] {
        assert_eq!(
            w.get(&w.asha, &format!("/assistant/{path}")).await.0,
            StatusCode::FORBIDDEN,
            "{path}"
        );
    }
    w.h.drop().await;
}

#[tokio::test]
async fn adds_up_what_the_assistant_cost() {
    let w = world().await;
    let call = |task: &str, tokens: u64| json!({ "task": task, "model": "gpt-4o-mini", "person": "asha@acme.com", "channel": "portal", "app": "ai", "tokensIn": tokens, "tokensOut": 0 });
    w.post(&w.admin, "/calls", call("assistant.answer", 1_000_000))
        .await;
    w.post(&w.admin, "/calls", call("support.reply", 1_000_000))
        .await;
    let (_, c) = w.get(&w.admin, "/assistant/cost").await;
    assert_eq!(
        (&c["totals"]["costUsd"], &c["everything"]["costUsd"]),
        (&json!(0.15), &json!(0.3))
    );
    assert_eq!(c["byStep"][0]["key"], "assistant.answer");
    w.h.drop().await;
}

#[tokio::test]
async fn seals_the_audit() {
    let w = world().await;
    for name in ["One", "Two", "Three"] {
        w.set(json!({ "name": name })).await;
    }
    let verify = async || w.get(&w.owner, "/assistant/audit/verify").await.1;
    assert_eq!(
        verify().await,
        json!({ "checked": 3, "intact": true, "broken": [], "brokenCount": 0 })
    );
    let rows =
        w.h.records
            .db
            .collection::<mongodb::bson::Document>("_assistant_audit");
    let two = || mongodb::bson::doc! { "_id": format!("{ORG}|2") };
    rows.update_one(
        two(),
        mongodb::bson::doc! { "$set": { "person": "somebody@else.com" } },
    )
    .await
    .unwrap();
    assert_eq!(verify().await["broken"], json!([2]));
    let (_, list) = w.get(&w.owner, "/assistant/audit?show=rules").await;
    assert_eq!(
        (&list["items"][1]["intact"], &list["items"][0]["intact"]),
        (&json!(false), &json!(true))
    );
    rows.delete_one(two()).await.unwrap();
    assert_eq!(verify().await["broken"], json!([3]));
    rows.delete_many(mongodb::bson::doc! { "seq": { "$gte": 3 } })
        .await
        .unwrap();
    let cut = verify().await;
    assert_eq!(
        (&cut["intact"], &cut["checked"], &cut["broken"]),
        (&json!(false), &json!(1), &json!([2]))
    );
    for (q, n) in [
        ("person=dev@acme.com", 1),
        ("show=changes", 0),
        ("kind=settings", 1),
        ("person=x", 0),
    ] {
        assert_eq!(
            w.get(&w.owner, &format!("/assistant/audit?{q}")).await.1["total"],
            n,
            "{q}"
        );
    }
    w.h.drop().await;
}

#[tokio::test]
async fn takes_feedback_to_the_managers() {
    let w = world_with_events().await;
    let m = w
        .ask(&w.asha, "", "Where is the handbook?", &[reply(json!({}))])
        .await;
    let id = m["id"].as_str().unwrap();
    let rate = async |body: Value| {
        w.post(&w.asha, &format!("/assistant/questions/{id}/rate"), body)
            .await
    };
    assert_eq!(
        rate(json!({ "rating": 5 })).await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        rate(json!({ "rating": -1, "comment": "Wrong shelf" }))
            .await
            .1["rating"],
        -1
    );
    let (_, list) = w.get(&w.admin, "/assistant/feedback").await;
    assert_eq!(
        (
            &list["items"][0]["question"],
            &list["items"][0]["comment"],
            &list["counts"]["open"]
        ),
        (
            &json!("Where is the handbook?"),
            &json!("Wrong shelf"),
            &json!(1)
        )
    );
    assert_eq!(
        w.get(&w.admin, "/assistant/feedback?rating=up").await.1["total"],
        0
    );
    assert_eq!(
        w.get(&w.admin, "/assistant/feedback?rating=down").await.1["total"],
        1
    );
    let path = format!("/assistant/feedback/{id}");
    assert_eq!(
        w.post(&w.admin, &path, json!({ "review": "maybe" }))
            .await
            .0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    let (_, done) = w
        .post(
            &w.admin,
            &path,
            json!({ "review": "accepted", "note": "Wrote an article" }),
        )
        .await;
    assert_eq!(
        (&done["review"], &done["reviewNote"]),
        (&json!("accepted"), &json!("Wrote an article"))
    );
    assert_eq!(rate(json!({ "rating": 0 })).await.1["rating"], 0);
    assert_eq!(
        w.post(&w.admin, &path, json!({ "review": "accepted" }))
            .await
            .0,
        StatusCode::CONFLICT
    );
    assert_eq!(
        w.post(&w.asha, &path, json!({ "review": "accepted" }))
            .await
            .0,
        StatusCode::FORBIDDEN
    );
    w.h.drop().await;
}

#[tokio::test]
async fn hands_a_chat_over_to_the_admins() {
    let w = world_with_events().await;
    let m = w
        .ask(
            &w.asha,
            "",
            "Can I get a new laptop? My pin is 4711",
            &[reply(
                json!({ "resolved": false, "answer": "I do not know." }),
            )],
        )
        .await;
    let chat = m["chat"].as_str().unwrap();
    let ask = async |who: &str, need: &str| {
        w.post(
            who,
            "/assistant/handovers",
            json!({ "chat": chat, "need": need, "withChat": true }),
        )
        .await
    };
    assert_eq!(
        ask(&w.asha, "Help").await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        ask(&w.admin, "Give me that chat").await.0,
        StatusCode::NOT_FOUND
    );
    let (s, h) = ask(&w.asha, "I need a new laptop by Friday").await;
    assert_eq!(
        (s, &h["values"]["status"], &h["values"]["person"]),
        (StatusCode::CREATED, &json!("open"), &json!("asha@acme.com"))
    );
    let said = h["values"]["conversation"].as_str().unwrap();
    assert!(
        said.contains("new laptop") && !said.contains("4711"),
        "{said}"
    );
    assert_eq!(
        ask(&w.asha, "I need a new laptop by Friday").await.0,
        StatusCode::CONFLICT
    );
    let (_, waits) = w.get(&w.admin, "/assistant/alerts").await;
    assert!(
        waits.to_string().contains("1 question waits for an admin."),
        "{waits}"
    );

    let path = format!("/assistant/handovers/{}", h["id"].as_str().unwrap());
    assert_eq!(
        w.post(
            &w.asha,
            &format!("{path}/answer"),
            json!({ "answer": "Yes" })
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        w.post(&w.admin, &format!("{path}/answer"), json!({ "answer": "" }))
            .await
            .0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    let (_, a) = w
        .post(
            &w.admin,
            &format!("{path}/answer"),
            json!({ "answer": "It is on your desk." }),
        )
        .await;
    assert_eq!(
        (&a["values"]["status"], &a["values"]["answeredBy"]),
        (&json!("answered"), &json!("dev@acme.com"))
    );
    assert_eq!(
        w.post(&w.admin, &format!("{path}/close"), json!({}))
            .await
            .0,
        StatusCode::CONFLICT
    );
    let (_, mine) = w.get(&w.asha, &format!("/assistant/chats/{chat}")).await;
    assert_eq!(mine["handovers"][0]["answer"], "It is on your desk.");
    let mails =
        w.h.records
            .all(ORG, "limit-alerts", &Map::new())
            .await
            .unwrap();
    let mut to: Vec<&str> = mails
        .iter()
        .map(|m| m.values["recipient"].as_str().unwrap())
        .collect();
    to.sort_unstable();
    assert_eq!(to, ["asha@acme.com", "dev@acme.com", "olu@acme.com"]);

    // It shows up for her until she puts it away.
    let (_, own) = w.get(&w.asha, "/assistant/alerts").await;
    let id = own["items"][0]["id"].as_str().unwrap();
    assert!(
        own["items"][0]["text"]
            .as_str()
            .unwrap()
            .contains("An admin answered")
    );
    assert_eq!(
        w.post(
            &w.asha,
            &format!("/assistant/alerts/{id}/dismiss"),
            json!({})
        )
        .await
        .1["items"],
        json!([])
    );

    // She can take one back herself.
    let (_, h) = ask(&w.asha, "And a second screen please").await;
    let (_, c) = w
        .post(
            &w.asha,
            &format!("/assistant/handovers/{}/close", h["id"].as_str().unwrap()),
            json!({}),
        )
        .await;
    assert_eq!(c["values"]["status"], "closed");
    w.set(json!({ "features": { "handover": false } })).await;
    assert_eq!(
        ask(&w.asha, "And a third screen please").await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    w.h.drop().await;
}

#[tokio::test]
async fn tells_people_what_waits() {
    let w = world().await;
    w.seed(
        "features",
        json!({ "name": "Support reply", "key": "support.reply", "area": "support" }),
    )
    .await;
    w.post(
        &w.admin,
        "/calls",
        call_body("asha@acme.com", 1_000_000, 1_500_000),
    )
    .await;
    w.post(
        &w.admin,
        "/calls",
        json!({ "model": "mystery-1", "tokensIn": 10, "tokensOut": 5 }),
    )
    .await;
    w.seed("checks", json!({ "fileName": "a.png", "surface": "other", "status": "completed", "risk": "high", "action": "none" })).await;
    let (_, r) = w
        .post(
            &w.asha,
            "/limit-requests",
            json!({ "amountUsd": 5, "reason": "The launch needs more" }),
        )
        .await;
    let texts = async |who: &str| {
        w.get(who, "/assistant/alerts").await.1["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|a| a["text"].as_str().unwrap().to_owned())
            .collect::<Vec<_>>()
    };
    assert!(texts(&w.asha).await[0].starts_with("Your AI allowance is used up: $1.05 of $1"));
    let admin = texts(&w.admin).await;
    assert_eq!(
        admin,
        [
            "1 person asks for more AI usage.",
            "1 upload is marked as high risk.",
            "No price is set for mystery-1, so its cost is missing."
        ]
    );
    w.post(
        &w.admin,
        &format!("/limit-requests/{}/decide", r["id"].as_str().unwrap()),
        json!({ "approve": true, "amountUsd": 1, "mode": "this-period" }),
    )
    .await;
    let after = texts(&w.asha).await;
    assert!(
        after.iter().any(|t| t.contains("was approved")),
        "{after:?}"
    );
    assert!(after[0].contains("nearly") || after.len() == 1, "{after:?}");
    w.set(json!({ "features": { "alerts": false } })).await;
    assert!(texts(&w.admin).await.is_empty());
    w.h.drop().await;
}

#[tokio::test]
async fn keeps_its_texts_out_of_the_call_log() {
    let w = world_with_events().await;
    let settings =
        w.h.records
            .all(ORG, "limit-settings", &Map::new())
            .await
            .unwrap()[0]
            .clone();
    let mut v = settings.values.clone();
    v.insert("keepTexts".into(), true.into());
    w.h.records
        .update(
            ORG,
            "limit-settings",
            &settings.id,
            &v,
            settings.version,
            &Actor::person("dev@acme.com"),
        )
        .await
        .unwrap();
    w.ask(&w.asha, "", "A private matter", &[reply(json!({}))])
        .await;
    let texts =
        w.h.records
            .db
            .collection::<mongodb::bson::Document>("_call_texts");
    assert_eq!(
        texts.count_documents(mongodb::bson::doc! {}).await.unwrap(),
        0
    );
    w.h.drop().await;
}

#[tokio::test]
async fn works_for_ai_clients() {
    let w = world_with_events().await;
    w.opens_mcp().await;
    let mut asha = w.h.mcp_as(ORG, "asha@acme.com", true).await;
    let names: Vec<String> = asha
        .tools()
        .await
        .iter()
        .map(|t| t["name"].as_str().unwrap().to_owned())
        .collect();
    assert!(names.iter().any(|n| n == "ask_ai_assistant"));
    let why = "The person asked for it";
    let (asked, _) = tokio::join!(
        asha.call(
            "ask_ai_assistant",
            json!({ "org": ORG, "question": "Where is the handbook?", "reason": why })
        ),
        w.h.ai_reply(ORG, Ok(Box::leak(reply(json!({})).into_boxed_str())), 10)
    );
    let m = asked.unwrap()["message"].clone();
    assert_eq!(m["status"], "answered", "{m}");
    let id = m["id"].clone();
    asha.call(
        "rate_assistant_answer",
        json!({ "org": ORG, "id": id, "rating": { "rating": 1 }, "reason": why }),
    )
    .await
    .unwrap();
    asha.call(
        "remember_for_assistant",
        json!({ "org": ORG, "text": "I work from Pune", "reason": why }),
    )
    .await
    .unwrap();
    for (tool, args) in [
        ("list_my_assistant_chats", json!({})),
        ("get_my_assistant_chat", json!({ "id": m["chat"] })),
        ("list_my_assistant_memory", json!({})),
        ("list_my_ai_alerts", json!({})),
        ("search_ai_articles", json!({ "q": "x" })),
    ] {
        let mut args = args;
        args["org"] = ORG.into();
        asha.call(tool, args)
            .await
            .unwrap_or_else(|e| panic!("{tool}: {e}"));
    }
    let h = asha
        .call(
            "hand_assistant_chat_over",
            json!({ "org": ORG, "chat": m["chat"], "need": "I need the paper one", "reason": why }),
        )
        .await
        .unwrap();
    assert!(
        asha.call("get_assistant_settings", json!({ "org": ORG }))
            .await
            .is_err()
    );
    assert!(
        asha.call(
            "delete_my_assistant_chat",
            json!({ "org": ORG, "id": m["chat"], "reason": why })
        )
        .await
        .is_err(),
        "needs a confirmation"
    );

    let mut dev = w.h.mcp_as(ORG, "dev@acme.com", true).await;
    for (tool, args) in [
        (
            "save_ai_article",
            json!({ "article": { "title": "Handbook", "body": "It is on the third shelf." } }),
        ),
        (
            "save_assistant_note",
            json!({ "note": { "title": "Party", "body": "The party is on Friday." }, "confirm": true }),
        ),
        (
            "save_assistant_settings",
            json!({ "changes": { "name": "Helper" }, "version": 0, "confirm": true }),
        ),
        (
            "save_assistant_models",
            json!({ "answer": "big", "check": "", "confirm": true }),
        ),
        (
            "stop_assistant",
            json!({ "what": "changes", "on": true, "why": "Audit week", "confirm": true }),
        ),
        (
            "set_assistant_access",
            json!({ "email": "asha@acme.com", "rules": { "access": "read-only" }, "confirm": true }),
        ),
        (
            "review_assistant_feedback",
            json!({ "id": id, "review": { "review": "accepted" } }),
        ),
        (
            "answer_assistant_handover",
            json!({ "id": h["id"], "answer": "It is on your desk.", "confirm": true }),
        ),
    ] {
        let mut args = args;
        args["org"] = ORG.into();
        args["reason"] = why.into();
        dev.call(tool, args)
            .await
            .unwrap_or_else(|e| panic!("{tool}: {e}"));
    }
    let articles = dev
        .call("list_ai_articles", json!({ "org": ORG, "status": "draft" }))
        .await
        .unwrap();
    let article = articles["items"][0]["id"].clone();
    for (tool, args) in [
        ("get_ai_article", json!({ "id": article })),
        ("list_assistant_notes", json!({})),
        ("preview_assistant_prompt", json!({ "role": "member" })),
        ("get_assistant_settings", json!({})),
        ("test_assistant_guard", json!({ "text": "Hi" })),
        ("list_assistant_tools", json!({})),
        ("list_assistant_people", json!({})),
        ("get_assistant_report", json!({})),
        ("get_assistant_cost", json!({})),
        ("list_assistant_questions", json!({ "status": "answered" })),
        ("list_assistant_audit", json!({ "show": "rules" })),
        ("verify_assistant_audit", json!({})),
        ("list_assistant_feedback", json!({ "status": "accepted" })),
    ] {
        let mut args = args;
        args["org"] = ORG.into();
        dev.call(tool, args)
            .await
            .unwrap_or_else(|e| panic!("{tool}: {e}"));
    }
    let gone = |tool: &'static str, args: Value| (tool, args);
    for (tool, args) in [
        gone("restore_ai_article", json!({ "id": article, "version": 9 })),
        gone(
            "delete_ai_article",
            json!({ "id": article, "confirm": true }),
        ),
        gone(
            "delete_assistant_note",
            json!({ "id": "none", "confirm": true }),
        ),
        gone(
            "lift_assistant_suspension",
            json!({ "email": "asha@acme.com", "confirm": true }),
        ),
    ] {
        let mut args = args;
        args["org"] = ORG.into();
        args["reason"] = why.into();
        assert!(dev.call(tool, args).await.is_err(), "{tool}");
    }
    w.h.drop().await;
}
