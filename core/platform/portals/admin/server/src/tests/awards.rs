//! Badges: given by hand or by their rule, taken back with a reason, and seen by whom they concern.

use super::*;

impl World {
    async fn badge(&self, title: &str, more: Value) -> String {
        let mut values = json!({ "title": title, "condition": "manual", "active": true });
        for (k, v) in more.as_object().unwrap() {
            values[k] = v.clone();
        }
        self.seed("badges", "owner@acme.com", values).await.0
    }

    async fn gives(&self, who: &str, badge: &str, email: &str) -> (StatusCode, Value) {
        let body = json!({ "badge": badge, "email": email, "reason": "Great quarter" });
        self.call(who, Method::POST, "/badge-awards", Some(body))
            .await
    }

    async fn progress(&self, who: &str, email: &str) -> (StatusCode, Value) {
        let path = format!("/badge-awards/progress?email={email}");
        self.call(who, Method::GET, &path, None).await
    }

    async fn checks(&self) -> Value {
        let path = "/badge-awards/check";
        let (s, v) = self.call(&self.admin, Method::POST, path, None).await;
        assert_eq!(s, StatusCode::OK, "{v}");
        v["given"].clone()
    }
}

#[tokio::test]
async fn a_badge_is_given_by_hand_and_taken_back() {
    let w = world().await;
    let star = w.badge("Star", json!({})).await;
    let off = w.badge("Old", json!({ "active": false })).await;
    let member = "member@acme.com";
    assert_eq!(
        w.gives(&w.member, &star, "admin@acme.com").await.0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        w.gives(&w.admin, &star, "admin@acme.com").await.0,
        StatusCode::FORBIDDEN,
        "not to themselves"
    );
    for (badge, email, field) in [
        (off.as_str(), member, "badge"),
        ("nothing", member, "badge"),
        (star.as_str(), "stranger@acme.com", "email"),
    ] {
        let (s, e) = w.gives(&w.admin, badge, email).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{e}");
        assert!(e["fields"][field].is_string(), "{e}");
    }
    let short = json!({ "badge": star, "email": member, "reason": "" });
    let (s, e) = w
        .call(&w.admin, Method::POST, "/badge-awards", Some(short))
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(e["fields"]["reason"].is_string());

    let (s, given) = w.gives(&w.admin, &star, "Member@acme.com").await;
    assert_eq!(s, StatusCode::CREATED, "{given}");
    assert_eq!(given["values"]["givenBy"], "admin@acme.com");
    let (s, _) = w.gives(&w.owner, &star, member).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "they hold it already");

    let list = format!("/api/o/{ORG}/m/badge-awards");
    let total = async |who: &str| {
        let (_, v) = w.h.call(Method::GET, &list, None, Some(who)).await;
        v["total"].clone()
    };
    assert_eq!(
        (total(&w.member).await, total(&w.owner).await),
        (json!(1), json!(1))
    );
    let (s, _) =
        w.h.call(
            Method::POST,
            &list,
            Some(json!({ "values": given["values"] })),
            Some(&w.owner),
        )
        .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "only through the rules above");

    let back = format!("/badge-awards/{}/revoke", given["id"].as_str().unwrap());
    let why = Some(json!({ "reason": "Given by mistake" }));
    let (s, _) = w.call(&w.member, Method::POST, &back, why.clone()).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, _) = w.call(&w.owner, Method::POST, &back, Some(json!({}))).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "say why");
    let (s, v) = w.call(&w.owner, Method::POST, &back, why.clone()).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["values"]["status"], "revoked");
    assert_eq!(v["values"]["revokedBy"], "owner@acme.com");
    let (s, _) = w.call(&w.owner, Method::POST, &back, why).await;
    assert_eq!(s, StatusCode::CONFLICT);
    let (s, _) = w.gives(&w.admin, &star, member).await;
    assert_eq!(s, StatusCode::CREATED, "a person may give it again");
    w.h.drop().await;
}

#[tokio::test]
async fn badges_with_a_rule_are_given_once_it_is_met() {
    let w = world().await;
    let (role, _) = w
        .seed(
            "roles",
            "owner@acme.com",
            json!({ "name": "Lead", "key": "lead", "status": "active" }),
        )
        .await;
    let lead = w
        .badge("Lead", json!({ "condition": "role-granted", "role": role }))
        .await;
    w.badge("Complete", json!({ "condition": "profile-complete" }))
        .await;
    assert_eq!(w.checks().await, 0);
    let (s, _) = w
        .call(&w.member, Method::POST, "/badge-awards/check", None)
        .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let body = json!({ "roles": ["lead"], "reason": "New lead" });
    let (s, v) = w
        .call(
            &w.owner,
            Method::PUT,
            "/members/member@acme.com/roles",
            Some(body),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{v}");

    let (_, before) = w.progress(&w.member, "").await;
    let of = |v: &Value, title: &str| {
        let items = v["items"].as_array().unwrap();
        items
            .iter()
            .find(|i| i["badge"]["title"] == title)
            .unwrap()
            .clone()
    };
    assert_eq!(before["email"], "member@acme.com");
    assert_eq!(of(&before, "Lead")["held"], false);
    assert_eq!(of(&before, "Lead")["has"], 1);
    assert_eq!(of(&before, "Complete")["needs"], 6);

    w.h.run_schedules().await;
    let (_, after) = w.progress(&w.member, "").await;
    let held = of(&after, "Lead");
    assert_eq!(
        (&held["held"], &held["award"]["given"]),
        (&json!(true), &json!("rule"))
    );
    assert_eq!(w.checks().await, 0, "once is enough");

    // Taken back by a person, the rule leaves it alone.
    let mut mcp = w.h.mcp().await;
    let args = json!({ "org": ORG, "id": held["award"]["id"], "reason": "Stepped down" });
    let e = mcp.call("revoke_badge", args.clone()).await.unwrap_err();
    assert!(e.contains("confirm"), "{e}");
    let mut sure = args;
    sure["confirm"] = json!(true);
    mcp.call("revoke_badge", sure).await.unwrap();
    assert_eq!(w.checks().await, 0);
    let (_, now) = w.progress(&w.owner, "member@acme.com").await;
    assert_eq!(of(&now, "Lead")["revoked"], true);
    let args =
        json!({ "org": ORG, "badge": lead, "email": "member@acme.com", "reason": "Back again" });
    mcp.call("give_badge", args).await.unwrap();

    let (s, _) = w.progress(&w.member, "owner@acme.com").await;
    assert_eq!(s, StatusCode::FORBIDDEN, "their own only");
    w.opens_mcp().await;
    let mut member = w.h.mcp_as(ORG, "member@acme.com", true).await;
    let own = member
        .call("get_badge_progress", json!({ "org": ORG }))
        .await
        .unwrap();
    assert_eq!(of(&own, "Lead")["held"], true);
    let other = json!({ "org": ORG, "email": "owner@acme.com" });
    assert!(member.call("get_badge_progress", other).await.is_err());
    w.h.drop().await;
}
