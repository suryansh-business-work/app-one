//! Workflows themselves: drafts, versions, going live, templates, figures and settings.

use super::*;

#[tokio::test]
async fn a_draft_becomes_live_with_every_version_kept() {
    let w = World::new().await;
    let v = w
        .post(
            ASHA,
            "~/flows",
            json!({ "name": "Welcome", "goal": "Say hello" }),
        )
        .await;
    let id = text(&v["workflow"]["id"]);
    assert_eq!(v["workflow"]["values"]["status"], "draft");
    assert_eq!(v["workflow"]["values"]["owner"], ASHA);
    assert_eq!(v["revision"], 1);
    assert_eq!(
        v["may"],
        json!({ "edit": true, "manage": false, "run": false })
    );
    let d = single("notify", json!({ "subject": "Hi", "message": "There" }));
    let path = format!("~/flows/{id}/drawing");
    let body = json!({ "base": 1, "drawing": d, "note": "First step" });
    let v = w.put(ASHA, &path, body.clone()).await;
    assert_eq!((&v["revision"], &v["issues"]), (&json!(2), &json!([])));
    // Someone else saved in the meantime; the same drawing again is no new version.
    let (s, said) = w.refused(CEO, Method::PUT, &path, body).await;
    assert_eq!((s, said.contains(ASHA)), (409, true), "{said}");
    let same = json!({ "base": 2, "drawing": d });
    assert_eq!(w.put(CEO, &path, same).await["revision"], 2);
    // Only an owner or admin makes it live; then everyone may run it.
    let live = format!("~/flows/{id}/live");
    assert_eq!(w.refused(ASHA, Method::POST, &live, json!({})).await.0, 403);
    let v = w.post(ADMIN, &live, json!({})).await;
    assert_eq!(v["workflow"]["values"]["status"], "live");
    assert_eq!(v["live"]["revision"], 2);
    assert_eq!(v["live"]["person"], ADMIN);
    let run = w.run(RAVI, &id, json!({})).await;
    let run = w.after(&run).await;
    assert_eq!(
        (&run["person"], &run["revision"]),
        (&json!(RAVI), &json!(2))
    );
    // A later version does not run until it is made live too.
    let d3 = single("merge", json!({}));
    w.put(ASHA, &path, json!({ "base": 2, "drawing": d3 }))
        .await;
    let run = w.run(RAVI, &id, json!({})).await;
    assert_eq!(w.after(&run).await["revision"], 2);
    let versions = w.get(RAVI, &format!("~/flows/{id}/revisions")).await;
    let numbers: Vec<_> = versions["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| (v["number"].clone(), v["live"].clone()))
        .collect();
    assert_eq!(
        numbers,
        [
            (json!(3), json!(false)),
            (json!(2), json!(true)),
            (json!(1), json!(false))
        ]
    );
    let one = w.get(RAVI, &format!("~/flows/{id}/revisions/2")).await;
    assert!(one.to_string().contains("First step"), "{one}");
    assert_eq!(
        w.call(
            RAVI,
            Method::GET,
            &format!("~/flows/{id}/revisions/9"),
            None
        )
        .await
        .0,
        404
    );
    let v = w
        .post(
            ASHA,
            &format!("~/flows/{id}/restore"),
            json!({ "number": 2 }),
        )
        .await;
    assert_eq!(v["revision"], 4);
    assert_eq!(v["drawing"]["nodes"][1]["kind"], "notify");
    // Its details.
    let v = w
        .put(
            ASHA,
            &format!("~/flows/{id}"),
            json!({ "name": "Welcome 2", "owner": RAVI }),
        )
        .await;
    assert_eq!(v["workflow"]["values"]["owner"], RAVI);
    let (s, v) = w
        .call(
            ASHA,
            Method::PUT,
            &format!("~/flows/{id}"),
            Some(json!({ "name": "", "owner": "sam@cafe.com" })),
        )
        .await;
    assert!(
        s.is_client_error() && v["fields"]["owner"].is_string(),
        "{v}"
    );
    // Deleting: not while live.
    let path = format!("~/flows/{id}");
    assert_eq!(
        w.refused(CEO, Method::DELETE, &path, json!({})).await.0,
        409
    );
    let (s, v) = w.call(CEO, Method::DELETE, &live, None).await;
    assert_eq!(
        (s.as_u16(), &v["workflow"]["values"]["status"]),
        (200, &json!("paused"))
    );
    assert_eq!(
        w.refused(CEO, Method::DELETE, &live, json!({})).await.0,
        409
    );
    let (_, said) = w
        .refused(RAVI, Method::POST, &format!("~/flows/{id}/run"), json!({}))
        .await;
    assert!(said.contains("not live"), "{said}");
    let (s, _) = w.call(ASHA, Method::DELETE, &path, None).await;
    assert!(s.is_success());
    assert_eq!(w.call(CEO, Method::GET, &path, None).await.0, 404);
    w.h.drop().await;
}

#[tokio::test]
async fn an_unsound_drawing_is_kept_but_never_goes_live() {
    let w = World::new().await;
    let d = single("http", json!({ "url": "" }));
    let id = w.draft(CEO, "Half", &d).await;
    let (s, v) = w
        .call(
            CEO,
            Method::POST,
            &format!("~/flows/{id}/live"),
            Some(json!({})),
        )
        .await;
    assert_eq!(s, 422);
    assert_eq!(v["issues"][0]["node"], "a", "{v}");
    let test = json!({ "test": true });
    assert_eq!(
        w.refused(CEO, Method::POST, &format!("~/flows/{id}/run"), test)
            .await
            .0,
        422
    );
    // Nonsense is not kept at all.
    let mut bad = d.clone();
    bad.nodes[1].kind = "magic".into();
    let path = format!("~/flows/{id}/drawing");
    let body = json!({ "base": 1, "drawing": bad });
    assert_eq!(w.refused(CEO, Method::PUT, &path, body).await.0, 400);
    assert!(
        !w.call(CEO, Method::PUT, &path, Some(json!({ "base": 1 })))
            .await
            .0
            .is_success()
    );
    // It cannot run itself, nor one that is not live.
    let own = |other: &str| single("run_workflow", json!({ "workflow": other }));
    for (other, why) in [(id.clone(), "itself"), ("gone".to_owned(), "not live")] {
        let base = w.get(CEO, &format!("~/flows/{id}")).await["revision"].clone();
        w.put(CEO, &path, json!({ "base": base, "drawing": own(&other) }))
            .await;
        let (_, v) = w
            .call(
                CEO,
                Method::POST,
                &format!("~/flows/{id}/live"),
                Some(json!({})),
            )
            .await;
        assert!(v["issues"].to_string().contains(why), "{v}");
    }
    w.h.drop().await;
}

#[tokio::test]
async fn templates_and_copies_start_a_draft() {
    let w = World::new().await;
    let all = w.get(ASHA, "~/flow-templates").await;
    let all = all["items"].as_array().unwrap();
    assert!(all.len() >= 6);
    for t in all {
        let v = w
            .post(ASHA, "~/flows", json!({ "template": t["id"] }))
            .await;
        assert_eq!(v["workflow"]["values"]["name"], t["name"]);
        assert_eq!(v["workflow"]["values"]["madeWith"], "template");
        assert_eq!(v["issues"], json!([]), "{}", t["id"]);
    }
    let from = w.draft(CEO, "First", &single("merge", json!({}))).await;
    let v = w
        .post(ASHA, "~/flows", json!({ "name": "Second", "copyOf": from }))
        .await;
    assert_eq!(v["workflow"]["values"]["madeWith"], "copy");
    assert_eq!(v["drawing"]["nodes"].as_array().unwrap().len(), 2);
    for body in [json!({ "template": "nope" }), json!({ "copyOf": "nope" })] {
        assert_eq!(w.refused(ASHA, Method::POST, "~/flows", body).await.0, 404);
    }
    w.h.drop().await;
}

#[tokio::test]
async fn figures_count_what_happened() {
    let w = World::new().await;
    let d = with_inputs(
        draw(
            &[
                (
                    "c",
                    "condition",
                    json!({ "rules": [{ "left": "{{input.ok}}", "op": "equals", "right": "yes" }] }),
                ),
                ("bad", "finish", json!({ "status": "failed" })),
            ],
            &["start>c", "c.no>bad"],
        ),
        json!([{ "key": "ok", "kind": "text" }]),
    );
    let id = w.live("Count", &d).await;
    let mut last = String::new();
    for ok in ["no", "yes", "yes", "yes"] {
        last = w.run(CEO, &id, json!({ "ok": ok })).await;
        w.work().await;
    }
    w.post(
        CEO,
        &format!("~/flow-runs/{last}/rate"),
        json!({ "stars": 3 }),
    )
    .await;
    let v = w.get(ASHA, &format!("~/flows/{id}/figures?days=7")).await;
    assert_eq!(
        (&v["runs"], &v["succeeded"], &v["failed"]),
        (&json!(4), &json!(3), &json!(1)),
        "{v}"
    );
    assert_eq!((&v["success"], &v["rating"]), (&json!(75), &json!(60)));
    assert_eq!(v["score"], 70);
    assert_eq!(v["steps"]["c"]["count"], 4);
    let v = w.get(CEO, "~/flow-dashboard?days=30&offset=330").await;
    assert_eq!(
        (&v["runs"], &v["live"], &v["open"]),
        (&json!(4), &json!(1), &json!(0)),
        "{v}"
    );
    assert_eq!(v["byWorkflow"][0]["name"], "Count");
    assert_eq!(v["byTrigger"][0]["_id"], "hand");
    assert_eq!(v["failures"].as_array().unwrap().len(), 1);
    let list = w.get(ASHA, "~/flows").await;
    assert_eq!(list["items"][0]["figures"]["runs"], 4, "{list}");
    assert_eq!(list["mayManage"], false);
    w.h.drop().await;
}

#[tokio::test]
async fn settings_are_checked_and_kept_per_organization() {
    let w = World::new().await;
    let now = w.get(ASHA, "~/flow-settings").await;
    assert_eq!(now["mayEdit"], false);
    let mut next = now["settings"].clone();
    next["maxParallelRuns"] = json!(3);
    next["blocked"] = json!([" HR.leave ", "finance"]);
    next["allowedHosts"] = json!(["api.example.com"]);
    next["askFirst"] = json!(["crm"]);
    assert_eq!(
        w.refused(ASHA, Method::PUT, "~/flow-settings", next.clone())
            .await
            .0,
        403
    );
    let saved = w.put(CEO, "~/flow-settings", next.clone()).await;
    assert_eq!(saved["settings"]["blocked"], json!(["finance", "hr.leave"]));
    assert_eq!(
        w.refused(ADMIN, Method::PUT, "~/flow-settings", next.clone())
            .await
            .0,
        409
    );
    let mut bad = saved["settings"].clone();
    for (k, v) in [
        ("maxParallelRuns", json!(0)),
        ("askFirst", json!(["moon"])),
        ("blocked", json!(["moon.rocks"])),
        ("allowedHosts", json!(["localhost"])),
    ] {
        bad[k] = v;
    }
    let (_, v) = w.call(CEO, Method::PUT, "~/flow-settings", Some(bad)).await;
    assert_eq!(v["fields"].as_object().unwrap().len(), 4, "{v}");
    let (s, other) =
        w.h.call(
            Method::GET,
            "/api/o/globex/flow-settings",
            None,
            Some(&portal_engine::testing::sso(BOSS, false)),
        )
        .await;
    assert_eq!(
        (s.as_u16(), &other["settings"]["blocked"]),
        (200, &json!([]))
    );
    // A closed portal stops a drawing; a host that is not allowed fails the request.
    let d = single(
        "change_record",
        json!({ "portal": "finance", "module": "invoices", "action": "update", "record": "1",
            "values": rows(json!({ "x": 1 })) }),
    );
    let id = w.draft(CEO, "Closed", &d).await;
    let v = w.get(CEO, &format!("~/flows/{id}")).await;
    assert_eq!(v["issues"][0]["level"], "error", "{v}");
    let run = w
        .whole(
            &single("http", json!({ "url": "https://example.org/x" })),
            json!({}),
        )
        .await;
    assert_eq!(run["status"], "failed", "{run}");
    says(&run, "example.org");
    w.h.drop().await;
}
