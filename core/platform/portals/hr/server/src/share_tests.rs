//! Public links to the org chart, end to end (see `tests.rs` for the world).

use crate::tests::{ORG, World, world};
use axum::http::{Method, StatusCode};
use serde_json::{Value, json};

const GONE: StatusCode = StatusCode::GONE;

/// What a visitor without an account gets behind a link's address.
async fn visit(w: &World, url: &str) -> (StatusCode, Value) {
    let token = url.rsplit('/').next().unwrap();
    let path = format!("/api/t/{token}");
    w.h.call(Method::GET, &path, None, None).await
}

#[tokio::test]
async fn a_public_link_shows_the_team_and_only_what_it_was_made_to_show() {
    let w = world().await;
    let asha = w.hire("Asha Rao", "asha@acme.com", true).await;
    let team = w.team("Sales").await;
    let kras = json!([{ "title": "Revenue", "weight": 100, "kpis": [{ "name": "Deals won", "every": "month", "weight": 100 }] }]);
    let head = w
        .seated(
            &team,
            "Head",
            json!({ "status": "filled", "person": asha, "employmentType": "full-time", "monthlyCost": 90_000,
                "responsibilities": "Runs the team", "notes": "Wants to move", "kras": kras.to_string() }),
        )
        .await;
    w.seated(
        &team,
        "Rep",
        json!({ "parent": head, "incomingName": "Nia Roy" }),
    )
    .await;
    let path = format!("/org/teams/{team}/shares");

    let (s, _) = w
        .call(&w.member, Method::POST, &path, Some(json!({})))
        .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, _) = w.call(&w.member, Method::GET, &path, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, _) = w.post("/org/teams/nothing/shares", json!({})).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    for (bad, field) in [
        (json!({ "expiresInDays": 0 }), "expiresInDays"),
        (json!({ "label": "x".repeat(81) }), "label"),
    ] {
        let (s, v) = w.post(&path, bad).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
        assert!(v["fields"][field].is_string(), "{v}");
    }

    let (s, plain) = w
        .post(
            &path,
            json!({ "label": " New joiners ", "expiresInDays": 30 }),
        )
        .await;
    assert_eq!(s, StatusCode::CREATED, "{plain}");
    let url = plain["url"].as_str().unwrap().to_owned();
    assert!(plain["expiresAt"].is_string());
    let (s, seen) = visit(&w, &url).await;
    assert_eq!(s, StatusCode::OK, "{seen}");
    assert_eq!(seen["org"]["name"], "Acme");
    let page = &seen["page"];
    assert_eq!(page["team"]["name"], "Sales");
    assert_eq!(page["pay"], false);
    let seats = page["seats"].as_array().unwrap();
    let first = seats.iter().find(|x| x["title"] == "Head").unwrap();
    assert_eq!(first["person"], "Asha Rao");
    assert_eq!(first["employment"], "Full-time");
    let rep = seats.iter().find(|x| x["title"] == "Rep").unwrap();
    assert_eq!(rep["parent"], head.as_str());
    assert_eq!(rep["incomingName"], "Nia Roy");
    let text = seen.to_string();
    for secret in [
        "90000",
        "onthlyCost",
        "kras",
        "Wants to move",
        "asha@acme.com",
        &asha,
    ] {
        assert!(!text.contains(secret), "{secret} in {text}");
    }

    let (_, full) = w
        .post(&path, json!({ "pay": true, "scorecard": true }))
        .await;
    let (_, seen) = visit(&w, full["url"].as_str().unwrap()).await;
    let text = seen.to_string();
    assert!(
        text.contains("Deals won") && text.contains("90000"),
        "{text}"
    );

    let listed = w.get(&path).await["shares"].clone();
    assert_eq!(listed.as_array().unwrap().len(), 2);
    let first = listed
        .as_array()
        .unwrap()
        .iter()
        .find(|l| l["id"] == plain["id"])
        .unwrap();
    assert_eq!(
        (&first["label"], &first["pay"], &first["url"]),
        (&json!("New joiners"), &json!(false), &Value::Null)
    );

    let stop = format!("/org/shares/{}", plain["id"].as_str().unwrap());
    let (s, _) = w.call(&w.member, Method::DELETE, &stop, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, v) = w.call(&w.hr, Method::DELETE, &stop, None).await;
    assert_eq!((s, &v["status"]), (StatusCode::OK, &json!("revoked")));
    assert_eq!(visit(&w, &url).await.0, GONE);
    let (s, _) = w
        .call(&w.hr, Method::DELETE, "/org/shares/nothing", None)
        .await;
    assert_eq!(s, StatusCode::NOT_FOUND);

    // The team goes, and the link that still worked with it.
    let (s, _) = w
        .call(&w.hr, Method::DELETE, &format!("/org/teams/{team}"), None)
        .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(visit(&w, full["url"].as_str().unwrap()).await.0, GONE);
    w.h.drop().await;
}

#[tokio::test]
async fn a_team_has_at_most_twenty_working_links_and_tools_make_them_without_pay() {
    let w = world().await;
    let team = w.team("Sales").await;
    let mut c = w.h.mcp().await;
    let args = json!({ "org": ORG, "team_id": team, "label": "Board", "scorecard": true, "expires_in_days": 7, "reason": "Board meeting" });
    let no = c
        .call("share_team_structure", args.clone())
        .await
        .unwrap_err();
    assert!(no.contains("confirm"), "{no}");
    let mut args = args;
    args["confirm"] = json!(true);
    let made = c.call("share_team_structure", args).await.unwrap();
    assert_eq!(
        (&made["pay"], &made["scorecard"]),
        (&json!(false), &json!(true))
    );
    assert_eq!(
        visit(&w, made["url"].as_str().unwrap()).await.0,
        StatusCode::OK
    );
    let path = format!("/org/teams/{team}/shares");
    for _ in 0..19 {
        assert_eq!(w.post(&path, json!({})).await.0, StatusCode::CREATED);
    }
    assert_eq!(w.post(&path, json!({})).await.0, StatusCode::CONFLICT);
    let listed = c
        .call("list_team_shares", json!({ "org": ORG, "team_id": team }))
        .await
        .unwrap();
    assert_eq!(listed["shares"].as_array().unwrap().len(), 20);
    let stop =
        json!({ "org": ORG, "share_id": made["id"], "reason": "Meeting over", "confirm": true });
    assert_eq!(
        c.call("stop_team_share", stop).await.unwrap()["status"],
        "revoked"
    );
    assert_eq!(w.post(&path, json!({})).await.0, StatusCode::CREATED);
    w.h.drop().await;
}
