//! Requests people make and take back, locked categories, the brand's warnings and the log of email checks.

use super::*;

impl World {
    /// Lets every member of the organization use their own AI app here.
    pub(super) async fn opens_mcp(&self) {
        let access = json!({ "keys": [], "connections": [], "settings": [{ "org": ORG, "who": "everyone", "version": 1 }] });
        self.h
            .send(Envelope::new(
                "mcp.access.snapshot",
                "mcp",
                "platform",
                "system",
                0,
                access,
            ))
            .await;
    }

    async fn asks(&self, who: &str, title: &str) -> Value {
        let body =
            json!({ "values": { "title": title, "type": "purchase", "sourcePortal": "finance" } });
        let (s, v) = self.call(who, Method::POST, "/approvals", Some(body)).await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        v
    }

    async fn checked(&self, day: &str, email: &str, verdict: &str, portal: &str, mode: &str) {
        let values = json!({ "email": email, "verdict": verdict, "status": "verified", "portal": portal, "mode": mode,
            "checkedBy": "owner@acme.com" });
        let (id, _) = self
            .seed("email-validations", "owner@acme.com", values)
            .await;
        let (y, m, d) = portal_engine::values::parse_date(day).unwrap();
        let at = portal_engine::values::days_from_civil(y, m, d) * 86_400_000 + 3_600_000;
        let set =
            json!({ "$set": { "createdAt": { "$date": { "$numberLong": at.to_string() } } } });
        let [filter, set] = [json!({ "_id": id }), set].map(|v| serde_json::from_value(v).unwrap());
        self.h
            .records
            .coll("email-validations")
            .update_one(filter, set)
            .await
            .unwrap();
    }
}

#[tokio::test]
async fn people_take_back_only_their_own_waiting_requests() {
    let w = world().await;
    let mine = w.asks(&w.member, "New chair").await;
    let path = format!("/approvals/{}/withdraw", mine["id"].as_str().unwrap());
    let body = |r: &Value| Some(json!({ "version": r["version"] }));
    let (s, _) = w.call(&w.owner, Method::POST, &path, body(&mine)).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "not even an owner");
    let (s, v) = w.call(&w.member, Method::POST, &path, body(&mine)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["values"]["status"], "withdrawn");
    let (s, _) = w.call(&w.member, Method::POST, &path, body(&v)).await;
    assert_eq!(s, StatusCode::CONFLICT, "only once");
    let decide = format!("/approvals/{}/decide", mine["id"].as_str().unwrap());
    let yes = json!({ "decision": "approve", "version": v["version"] });
    let (s, _) = w.call(&w.owner, Method::POST, &decide, Some(yes)).await;
    assert_eq!(s, StatusCode::CONFLICT, "nothing is left to decide");

    // Someone else's request is not even there for a plain member.
    let theirs = w.asks(&w.admin, "New desk").await;
    let path = format!("/approvals/{}/withdraw", theirs["id"].as_str().unwrap());
    let (s, _) = w.call(&w.member, Method::POST, &path, body(&theirs)).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let odd = json!({ "values": { "title": "Odd", "type": "other", "sourcePortal": "nowhere" } });
    let (s, e) = w
        .call(&w.member, Method::POST, "/approvals", Some(odd))
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{e}");
    w.h.drop().await;
}

#[tokio::test]
async fn members_ask_over_mcp_and_see_only_their_own() {
    let w = world().await;
    w.asks(&w.admin, "New desk").await;
    w.opens_mcp().await;
    let mut member = w.h.mcp_as(ORG, "member@acme.com", true).await;
    let ask = json!({ "org": ORG, "reason": "My back hurts", "values": { "title": "New chair", "type": "purchase", "status": "approved" } });
    let asked = member.call("raise_approval", ask).await.unwrap();
    assert_eq!(asked["values"]["status"], "pending");
    assert_eq!(asked["values"]["requestedBy"], "member@acme.com");
    let list = member
        .call("list_approvals", json!({ "org": ORG }))
        .await
        .unwrap();
    assert_eq!(list["items"].as_array().unwrap().len(), 1, "{list}");
    let decide = json!({ "org": ORG, "id": asked["id"], "decision": "approve", "reason": "Yes please", "confirm": true });
    assert!(member.call("decide_approval", decide).await.is_err());
    let back = json!({ "org": ORG, "id": asked["id"], "reason": "Found one" });
    member.call("withdraw_approval", back).await.unwrap();

    let mut owner = w.h.mcp_as(ORG, "owner@acme.com", true).await;
    let pending = json!({ "org": ORG, "status": "pending" });
    let list = owner.call("list_approvals", pending).await.unwrap();
    assert_eq!(list["items"].as_array().unwrap().len(), 1);
    assert_eq!(list["items"][0]["values"]["title"], "New desk");
    w.h.drop().await;
}

#[tokio::test]
async fn a_locked_category_stays() {
    let w = world().await;
    let add = |values: Value| Some(json!({ "values": values }));
    let top = json!({ "name": "Food", "level": "super", "icon": "restaurant", "iconDark": "https://acme.com/food.png", "locked": true });
    let (s, top) = w
        .call(&w.admin, Method::POST, "/categories", add(top))
        .await;
    assert_eq!(s, StatusCode::CREATED, "{top}");
    assert_eq!(top["values"]["locked"], false, "only an owner locks");
    let under = json!({ "name": "Snacks", "level": "category", "parent": top["id"] });
    let (_, under) = w
        .call(&w.admin, Method::POST, "/categories", add(under))
        .await;
    let path = |c: &Value| format!("/categories/{}", c["id"].as_str().unwrap());

    let lock = |c: &Value, on: bool| Some(json!({ "locked": on, "version": c["version"] }));
    let at = format!("{}/lock", path(&under));
    let (s, _) = w.call(&w.admin, Method::PUT, &at, lock(&under, true)).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, under) = w.call(&w.owner, Method::PUT, &at, lock(&under, true)).await;
    assert_eq!(s, StatusCode::OK, "{under}");

    let edit = |values: Value| Some(json!({ "values": values, "version": under["version"] }));
    for change in [
        json!({ "name": "Other" }),
        json!({ "name": "Snacks", "active": false }),
    ] {
        let (s, e) = w
            .call(&w.owner, Method::PUT, &path(&under), edit(change))
            .await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{e}");
    }
    for c in [&under, &top] {
        let (s, e) = w.call(&w.owner, Method::DELETE, &path(c), None).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{e}");
        assert!(e["error"].as_str().unwrap().contains("Snacks"));
    }
    let fine = json!({ "name": "Snacks", "description": "Small bites", "locked": false });
    let (s, v) = w
        .call(&w.admin, Method::PUT, &path(&under), edit(fine))
        .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["values"]["locked"], true, "an edit does not unlock it");
    let (s, _) = w.call(&w.owner, Method::PUT, &at, lock(&v, false)).await;
    assert_eq!(s, StatusCode::OK);
    let (s, d) = w.call(&w.admin, Method::DELETE, &path(&top), None).await;
    assert_eq!((s, &d["deleted"]), (StatusCode::OK, &json!(2)));

    let bad = json!({ "name": "Drinks", "level": "super", "icon": "javascript:alert(1)", "iconDark": "ftp://x" });
    let (s, e) = w
        .call(&w.admin, Method::POST, "/categories", add(bad))
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(e["fields"]["icon"].is_string() && e["fields"]["iconDark"].is_string());

    // The operator's tools have an admin's say.
    let mut mcp = w.h.mcp().await;
    let args = json!({ "org": ORG, "id": top["id"], "locked": true, "reason": "Keep it" });
    let e = mcp.call("lock_category", args).await.unwrap_err();
    assert!(e.contains("Only an owner"), "{e}");
    w.h.drop().await;
}

#[tokio::test]
async fn the_brand_warns_about_colours_that_are_hard_to_read() {
    let w = world().await;
    let body = json!({ "values": { "appName": "Acme", "primaryColor": "#fde047", "primaryColorDark": "#fde047", "fontFamily": "sora" } });
    let (s, v) = w
        .call(&w.owner, Method::PUT, "/settings/branding", Some(body))
        .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let warnings = v["warnings"].as_array().unwrap();
    assert_eq!(warnings.len(), 1, "{v}");
    assert!(warnings[0].as_str().unwrap().contains("the main colour"));
    let (_, read) = w
        .call(&w.member, Method::GET, "/settings/branding", None)
        .await;
    assert_eq!(read["warnings"], v["warnings"]);
    let bad = json!({ "values": { "appName": "Acme", "accentColorDark": "gold" } });
    let (s, e) = w
        .call(&w.owner, Method::PUT, "/settings/branding", Some(bad))
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(e["fields"]["accentColorDark"].is_string());
    w.h.drop().await;
}

#[tokio::test]
async fn the_log_of_checks_is_filtered_on_the_server() {
    let w = world().await;
    w.checked("2026-03-01", "a@acme.com", "valid", "admin", "single")
        .await;
    w.checked("2026-03-02", "b@acme.com", "risky", "crm", "bulk")
        .await;
    w.checked("2026-03-03", "c@gone.com", "invalid", "", "single")
        .await;
    let get = async |query: &str| {
        let path = format!("/email-validations/log?{query}");
        let (s, v) = w.call(&w.member, Method::GET, &path, None).await;
        assert_eq!(s, StatusCode::OK, "{v}");
        let emails: Vec<String> = v["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| r["values"]["email"].as_str().unwrap()[..1].to_owned())
            .collect();
        (emails.concat(), v)
    };
    let (all, v) = get("").await;
    assert_eq!(all, "cba", "newest first");
    assert_eq!(v["portals"], json!(["admin", "crm"]));
    for (query, want) in [
        ("portal=crm", "cb"),
        ("mode=bulk", "b"),
        ("verdict=valid", "a"),
        ("from=2026-03-02", "cb"),
        ("to=2026-03-02", "ba"),
        ("from=2026-03-02&to=2026-03-02", "b"),
        ("q=GONE", "c"),
        ("q=owner@", "cba"),
        ("portal=crm&verdict=valid", ""),
    ] {
        assert_eq!(get(query).await.0, want, "{query}");
    }
    let (_, two) = get("page=2&pageSize=10").await;
    assert_eq!((&two["total"], &two["page"]), (&json!(3), &json!(2)));
    let (s, _) = w
        .call(
            &w.member,
            Method::GET,
            "/email-validations/log?from=x",
            None,
        )
        .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);

    let mut mcp = w.h.mcp().await;
    let bulk = json!({ "org": ORG, "mode": "bulk" });
    let out = mcp.call("list_email_checks", bulk).await.unwrap();
    assert_eq!(out["total"], 1);
    let stats = json!({ "org": ORG, "days": 7 });
    let out = mcp.call("get_email_check_stats", stats).await.unwrap();
    assert_eq!(out["total"], 0);
    assert_eq!(out["previous"]["total"], 0);
    w.h.drop().await;
}
