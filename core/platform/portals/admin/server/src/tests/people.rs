//! People: who may change whose access, when a change counts as done, profiles, history, custom roles and requests
//! for portals. The MCP tools are held to the same rules.

use super::*;

impl World {
    async fn ask(&self, who: &str, body: Value) -> (StatusCode, Value) {
        self.call(who, Method::POST, "/member-changes", Some(body))
            .await
    }

    async fn person(&self, who: &str, email: &str) -> Value {
        let (s, v) = self
            .call(who, Method::GET, &format!("/members/{email}"), None)
            .await;
        assert_eq!(s, StatusCode::OK, "{v}");
        v
    }

    async fn history(&self, who: &str, email: &str) -> Vec<Value> {
        let path = format!("/members/{email}/history");
        let (s, v) = self.call(who, Method::GET, &path, None).await;
        assert_eq!(s, StatusCode::OK, "{v}");
        v["items"].as_array().unwrap().clone()
    }

    async fn joins(&self, email: &str, role: &str, portals: &[&str], version: i64) {
        self.h
            .send(member_event(ORG, email, role, portals, version))
            .await;
    }

    async fn leaves(&self, email: &str) {
        let gone = Envelope::new(
            "superadmin.member.removed",
            "superadmin",
            ORG,
            "root@dashapp.cloud",
            0,
            json!({ "org": ORG, "email": email }),
        );
        self.h.send(gone).await;
    }
}

fn change(action: &str, email: &str, role: &str, portals: &[&str]) -> Value {
    json!({ "action": action, "email": email, "role": role, "portals": portals, "reason": "New season" })
}

#[tokio::test]
async fn the_rules_of_access_hold_for_everyone() {
    let w = world().await;
    let refused = [
        // A plain member changes nobody, not even themselves.
        (&w.member, change("access", "member@acme.com", "admin", &[])),
        (
            &w.member,
            change("invite", "new@acme.com", "member", &["crm"]),
        ),
        // Nobody changes their own access.
        (&w.admin, change("access", "admin@acme.com", "owner", &[])),
        (&w.owner, change("remove", "Owner@Acme.com", "", &[])),
        // An admin neither touches an owner nor makes one.
        (&w.admin, change("suspend", "owner@acme.com", "", &[])),
        (&w.admin, change("access", "member@acme.com", "owner", &[])),
        (&w.admin, change("invite", "new@acme.com", "owner", &[])),
    ];
    for (who, body) in refused {
        let (s, e) = w.ask(who, body.clone()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{body}: {e}");
    }
    let invalid = [
        change("promote", "member@acme.com", "admin", &[]),
        change("invite", "not an email", "member", &["crm"]),
        change("invite", "member@acme.com", "member", &["crm"]),
        change("invite", "new@acme.com", "member", &[]),
        change("invite", "new@acme.com", "member", &["tv"]),
        change("access", "member@acme.com", "boss", &[]),
        change("access", "member@acme.com", "member", &["admin"]),
        json!({ "action": "remove", "email": "member@acme.com", "reason": " " }),
        json!({ "action": "invite", "email": "new@acme.com", "role": "admin", "roles": ["ghost"], "reason": "Joins" }),
    ];
    for body in invalid {
        let (s, e) = w.ask(&w.owner, body.clone()).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{body}: {e}");
    }
    let (s, _) = w
        .ask(&w.owner, change("remove", "ghost@acme.com", "", &[]))
        .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (s, _) = w
        .ask(&w.owner, change("restore", "member@acme.com", "", &[]))
        .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    let none =
        w.h.records
            .all(ORG, "member-changes", &Map::new())
            .await
            .unwrap();
    assert!(none.is_empty(), "nothing was asked");

    // Another organization is out of reach.
    w.h.send(org_event("globex", 1, "Globex")).await;
    let path = "/api/o/globex/admin/members";
    let (s, _) = w.h.call(Method::GET, path, None, Some(&w.owner)).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    w.h.drop().await;
}

#[tokio::test]
async fn the_last_owner_stays() {
    let w = world().await;
    let root = sso("root@dashapp.cloud", true);
    let (s, e) = w
        .ask(&root, change("access", "owner@acme.com", "admin", &[]))
        .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{e}");
    assert!(e["error"].as_str().unwrap().contains("last owner"));

    w.joins("second@acme.com", "owner", &[], 1).await;
    let (s, v) = w
        .ask(&root, change("remove", "second@acme.com", "", &[]))
        .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    // The waiting removal counts: the other owner is the last one now.
    let (s, e) = w
        .ask(&root, change("suspend", "owner@acme.com", "", &[]))
        .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "{e}");
    w.h.drop().await;
}

#[tokio::test]
async fn a_change_waits_until_dashapp_applied_it() {
    let w = world().await;
    w.seed(
        "roles",
        "owner@acme.com",
        json!({ "name": "Sales", "key": "sales", "permissions": "{\"crm\":\"edit\"}" }),
    )
    .await;
    let invite = json!({ "action": "invite", "email": "Ravi@acme.com", "name": "Ravi Rao", "role": "member",
        "portals": ["crm", "admin"], "roles": ["sales"], "reason": "Joins sales" });
    let (s, asked) = w.ask(&w.admin, invite.clone()).await;
    assert_eq!(s, StatusCode::CREATED, "{asked}");
    let ravi = w.person(&w.owner, "ravi@acme.com").await;
    assert_eq!(ravi["status"], "invited");
    assert_eq!(ravi["portals"], ravi["waiting"]["portals"]);
    assert_ne!(ravi["portals"], json!([]));
    assert_eq!(ravi["waiting"]["requestedBy"], "admin@acme.com");
    let (s, _) = w.ask(&w.owner, invite).await;
    assert_eq!(s, StatusCode::CONFLICT, "one change at a time");

    // Other news about them does not settle it; what was asked does.
    w.joins("ravi@acme.com", "member", &["crm"], 1).await;
    let ravi = w.person(&w.owner, "ravi@acme.com").await;
    assert_eq!(ravi["waiting"]["status"], "waiting");
    w.joins("ravi@acme.com", "member", &["crm", "admin"], 2)
        .await;
    let ravi = w.person(&w.owner, "ravi@acme.com").await;
    assert!(ravi["waiting"].is_null());
    assert_eq!(
        (ravi["status"].as_str(), ravi["name"].as_str()),
        (Some("active"), Some("Ravi Rao"))
    );
    assert_eq!(ravi["roles"], json!(["sales"]));
    assert_eq!(ravi["access"], json!({ "crm": "edit" }));
    assert_eq!(ravi["changes"][0]["status"], "done");

    // Suspending keeps what they had, and restoring gives it back.
    let (s, _) = w
        .ask(&w.owner, change("suspend", "ravi@acme.com", "", &[]))
        .await;
    assert_eq!(s, StatusCode::CREATED);
    w.leaves("ravi@acme.com").await;
    let ravi = w.person(&w.owner, "ravi@acme.com").await;
    assert_eq!(ravi["status"], "suspended");
    assert_eq!(ravi["portals"], json!(["admin", "crm"]));
    let (s, _) = w
        .ask(
            &w.owner,
            change("invite", "ravi@acme.com", "member", &["crm"]),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "restore them instead");
    let (s, v) = w
        .ask(&w.owner, change("restore", "ravi@acme.com", "", &[]))
        .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["values"]["portals"], json!(["admin", "crm"]));
    w.joins("ravi@acme.com", "member", &["crm", "admin"], 3)
        .await;

    let log = w.history(&w.owner, "ravi@acme.com").await;
    let steps: Vec<String> = log
        .iter()
        .map(|l| {
            format!(
                "{} {}",
                l["action"].as_str().unwrap(),
                l["step"].as_str().unwrap()
            )
        })
        .collect();
    assert_eq!(
        steps,
        [
            "restore done",
            "restore asked",
            "suspend done",
            "suspend asked",
            "invite done",
            "access done",
            "invite asked"
        ]
    );
    let invited = &log[6];
    assert_eq!(invited["by"], "admin@acme.com");
    assert_eq!(invited["reason"], "Joins sales");
    assert_eq!(
        invited["changes"][0],
        json!({ "field": "role", "before": null, "after": "member" })
    );

    // The same news again changes nothing.
    w.joins("ravi@acme.com", "member", &["crm", "admin"], 3)
        .await;
    assert_eq!(w.history(&w.owner, "ravi@acme.com").await.len(), 7);

    // Leaving without a request is written down too.
    w.leaves("ravi@acme.com").await;
    let ravi = w.person(&w.owner, "ravi@acme.com").await;
    assert_eq!(ravi["status"], "left");
    let last = &w.history(&w.owner, "ravi@acme.com").await[0];
    assert_eq!(last["reason"], "Changed by the DashApp team.");
    w.h.drop().await;
}

#[tokio::test]
async fn a_change_is_cancelled_or_refused_once() {
    let w = world().await;
    let (_, asked) = w
        .ask(&w.owner, change("access", "admin@acme.com", "owner", &[]))
        .await;
    let path = format!("/member-changes/{}/cancel", asked["id"].as_str().unwrap());
    let body = || Some(json!({ "reason": "Not yet" }));
    for who in [&w.member, &w.admin] {
        let (s, _) = w.call(who, Method::POST, &path, body()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "it is about themselves");
    }
    let (s, v) = w.call(&w.owner, Method::POST, &path, body()).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["values"]["status"], "cancelled");
    let (s, _) = w.call(&w.owner, Method::POST, &path, body()).await;
    assert_eq!(s, StatusCode::CONFLICT);

    let (_, asked) = w
        .ask(&w.owner, change("remove", "member@acme.com", "", &[]))
        .await;
    let no = |response: &str| {
        Envelope::new(
            "superadmin.member-change.updated",
            "superadmin",
            ORG,
            "root@dashapp.cloud",
            0,
            json!({ "org": ORG, "id": asked["id"], "status": "refused", "response": response }),
        )
    };
    w.h.send(no("Pay the invoice first")).await;
    w.h.send(no("Again")).await;
    let p = w.person(&w.owner, "member@acme.com").await;
    assert_eq!(
        (p["status"].as_str(), p["changes"][0]["status"].as_str()),
        (Some("active"), Some("refused"))
    );
    assert_eq!(p["changes"][0]["response"], "Pay the invoice first");
    w.h.drop().await;
}

#[tokio::test]
async fn profiles_are_edited_by_the_right_people() {
    let w = world().await;
    let put = |email: &str| format!("/members/{email}/profile");
    let body = |values: Value| Some(json!({ "values": values }));
    let mine =
        body(json!({ "name": "Meera", "phone": "+91 98765 43210", "dateOfBirth": "1990-05-01" }));
    let (s, v) = w
        .call(&w.member, Method::PUT, &put("member@acme.com"), mine)
        .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let work = || body(json!({ "jobTitle": "Boss" }));
    let (s, _) = w
        .call(&w.member, Method::PUT, &put("member@acme.com"), work())
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "work is for managers");
    for (who, email) in [(&w.member, "admin@acme.com"), (&w.admin, "owner@acme.com")] {
        let (s, _) = w.call(who, Method::PUT, &put(email), work()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{email}");
    }
    let (s, _) = w
        .call(&w.owner, Method::PUT, &put("ghost@acme.com"), work())
        .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let young = format!("{}-01-01", &crate::routes::today()[..4]);
    for bad in [
        json!({ "manager": "member@acme.com" }),
        json!({ "manager": "ghost@acme.com" }),
        json!({ "dateOfBirth": young }),
        json!({ "dateOfBirth": "1800-01-01" }),
        json!({ "bio": "x".repeat(1001) }),
        json!({ "phone": "call me" }),
        json!({ "heldRole": "owner" }),
        json!({ "roles": ["sales"] }),
    ] {
        let (s, e) = w
            .call(
                &w.owner,
                Method::PUT,
                &put("member@acme.com"),
                body(bad.clone()),
            )
            .await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{bad}: {e}");
    }
    let good = json!({ "values": { "jobTitle": "Editor", "dateOfBirth": "1991-05-01", "manager": "owner@acme.com" },
        "version": v["version"], "reason": "Promotion" });
    let path = put("member@acme.com");
    let (s, _) = w
        .call(&w.admin, Method::PUT, &path, Some(good.clone()))
        .await;
    assert_eq!(s, StatusCode::OK);
    let (s, _) = w.call(&w.admin, Method::PUT, &path, Some(good)).await;
    assert_eq!(s, StatusCode::CONFLICT, "an old version");

    // The same phone in another shape is flagged on both; a short one and missing ones too.
    let same = body(json!({ "name": "Adi", "phone": "098765 43210" }));
    w.call(&w.owner, Method::PUT, &put("admin@acme.com"), same)
        .await;
    let (_, all) = w.call(&w.admin, Method::GET, "/members", None).await;
    let of = |email: &str| {
        let items = all["items"].as_array().unwrap();
        items.iter().find(|p| p["email"] == email).unwrap().clone()
    };
    assert_eq!(of("member@acme.com")["issues"], json!(["same-phone"]));
    assert_eq!(of("admin@acme.com")["issues"], json!(["same-phone"]));
    assert_eq!(
        of("owner@acme.com")["issues"],
        json!(["no-name", "no-phone"])
    );

    // A signed-in person's name and last visit are known without a profile.
    w.h.call(Method::GET, "/api/session", None, Some(&w.owner))
        .await;
    let o = w.person(&w.admin, "owner@acme.com").await;
    assert_eq!(o["name"], "Tester");
    assert_eq!(
        o["lastSeen"].as_str().unwrap()[..10],
        crate::routes::today()
    );
    assert_eq!(o["can"]["work"], false);
    assert_eq!(o["can"]["why"], "Only an owner can change an owner.");

    // History keeps old and new values, but never a private one.
    let log = w.history(&w.owner, "member@acme.com").await;
    assert_eq!(log[0]["reason"], "Promotion");
    let moves = log[0]["changes"].as_array().unwrap();
    assert!(moves.contains(&json!({ "field": "dateOfBirth", "private": true })));
    assert!(moves.contains(&json!({ "field": "jobTitle", "before": null, "after": "Editor" })));
    w.h.drop().await;
}

#[tokio::test]
async fn a_plain_member_sees_colleagues_in_short() {
    let w = world().await;
    w.ask(&w.owner, change("suspend", "member@acme.com", "", &[]))
        .await;
    w.ask(&w.owner, change("invite", "new@acme.com", "admin", &[]))
        .await;
    let (_, all) = w.call(&w.member, Method::GET, "/members", None).await;
    let items = all["items"].as_array().unwrap();
    assert_eq!(items.len(), 3, "nobody who is only invited");
    assert!(
        items
            .iter()
            .all(|p| p.get("phone").is_none() && p.get("waiting").is_none())
    );
    let other = w.person(&w.member, "admin@acme.com").await;
    assert_eq!(other["full"], false);
    assert!(other.get("profile").is_none());
    let me = w.person(&w.member, "member@acme.com").await;
    assert_eq!(me["full"], true);
    assert!(me["waiting"].is_null(), "a suspension is not announced");
    assert!(me["changes"].as_array().unwrap().is_empty());
    assert!(
        w.history(&w.member, "member@acme.com")
            .await
            .iter()
            .all(|l| l["step"] != "asked" && l["reason"].is_null())
    );
    for path in ["/members/admin@acme.com/history", "/members/new@acme.com"] {
        let (s, _) = w.call(&w.member, Method::GET, path, None).await;
        assert!(s == StatusCode::FORBIDDEN || s == StatusCode::NOT_FOUND);
    }
    // The generic module API shows a member only their own, too.
    for module in ["member-changes", "member-history", "member-profiles"] {
        let path = format!("/api/o/{ORG}/m/{module}");
        let (s, v) = w.h.call(Method::GET, &path, None, Some(&w.member)).await;
        assert_eq!(s, StatusCode::OK, "{v}");
        let own = v["items"].as_array().unwrap();
        assert!(
            own.iter()
                .all(|r| r["values"]["email"] == "member@acme.com")
        );
    }
    w.h.drop().await;
}

#[tokio::test]
async fn custom_roles_are_given_by_others() {
    let w = world().await;
    w.seed(
        "roles",
        "owner@acme.com",
        json!({ "name": "Sales", "key": "sales", "permissions": "{\"crm\":\"edit\"}" }),
    )
    .await;
    let put = |email: &str| format!("/members/{email}/roles");
    let sales = || Some(json!({ "roles": ["sales", "sales"], "reason": "Sells now" }));
    for (who, email) in [
        (&w.member, "member@acme.com"),
        (&w.admin, "admin@acme.com"),
        (&w.admin, "owner@acme.com"),
    ] {
        let (s, _) = w.call(who, Method::PUT, &put(email), sales()).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{email}");
    }
    let ghost = Some(json!({ "roles": ["ghost"], "reason": "Sells now" }));
    let (s, _) = w
        .call(&w.admin, Method::PUT, &put("member@acme.com"), ghost)
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    for _ in 0..2 {
        let (s, v) = w
            .call(&w.admin, Method::PUT, &put("member@acme.com"), sales())
            .await;
        assert_eq!(s, StatusCode::OK, "{v}");
        assert_eq!(v["values"]["roles"], json!(["sales"]));
    }
    let log = w.history(&w.owner, "member@acme.com").await;
    let given: Vec<&Value> = log.iter().filter(|l| l["action"] == "roles").collect();
    assert_eq!(given.len(), 1, "saving the same again is no change");
    assert_eq!(
        given[0]["changes"],
        json!([{ "field": "roles", "before": null, "after": "sales" }])
    );
    w.h.drop().await;
}

#[tokio::test]
async fn members_ask_for_portals_and_an_approval_grants_them() {
    let w = world().await;
    let ask = |portals: &[&str]| Some(json!({ "portals": portals, "reason": "I follow up leads" }));
    let post = |who: &str, body| {
        let who = who.to_owned();
        let w = &w;
        async move { w.call(&who, Method::POST, "/access-requests", body).await }
    };
    assert_eq!(
        post(&w.admin, ask(&["crm"])).await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        post(&w.member, ask(&["admin"])).await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    let (s, asked) = post(&w.member, ask(&["crm", "admin"])).await;
    assert_eq!(s, StatusCode::CREATED, "{asked}");
    assert_eq!(asked["values"]["portals"], json!(["crm"]));
    assert_eq!(asked["values"]["type"], "access");
    assert_eq!(
        post(&w.member, ask(&["hr"])).await.0,
        StatusCode::CONFLICT,
        "one at a time"
    );

    let path = format!("/approvals/{}/decide", asked["id"].as_str().unwrap());
    let yes = Some(json!({ "decision": "approve", "version": asked["version"] }));
    let (s, v) = w.call(&w.admin, Method::POST, &path, yes).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["values"]["status"], "approved");
    let p = w.person(&w.owner, "member@acme.com").await;
    assert_eq!(p["waiting"]["portals"], json!(["admin", "crm"]));
    assert_eq!(p["waiting"]["requestedBy"], "admin@acme.com");
    assert_eq!(p["waiting"]["reason"], "Approved request: Access to CRM");
    w.joins("member@acme.com", "member", &["admin", "crm"], 2)
        .await;

    // While another change waits, nothing is approved.
    let (_, asked) = post(&w.member, ask(&["hr"])).await;
    w.ask(&w.owner, change("suspend", "member@acme.com", "", &[]))
        .await;
    let path = format!("/approvals/{}/decide", asked["id"].as_str().unwrap());
    let yes = Some(json!({ "decision": "approve", "version": asked["version"] }));
    let (s, _) = w.call(&w.admin, Method::POST, &path, yes).await;
    assert_eq!(s, StatusCode::CONFLICT);
    let one = format!("/api/o/{ORG}/m/approvals/{}", asked["id"].as_str().unwrap());
    let (_, v) = w.h.call(Method::GET, &one, None, Some(&w.member)).await;
    assert_eq!(v["values"]["status"], "pending");
    w.h.drop().await;
}

#[tokio::test]
async fn the_tools_keep_the_same_rules() {
    let w = world().await;
    let mut mcp = w.h.mcp().await;
    let names: Vec<String> = mcp
        .tools()
        .await
        .iter()
        .map(|t| t["name"].as_str().unwrap().to_owned())
        .collect();
    for tool in [
        "list_members",
        "change_member_access",
        "set_role_permissions",
        "check_email",
    ] {
        assert!(names.iter().any(|n| n == tool), "{tool}");
    }
    let with = |mut args: Value| {
        args["org"] = json!(ORG);
        args["reason"] = json!("Asked by the owner");
        args["confirm"] = json!(true);
        args
    };
    let read = |mut args: Value| {
        args["org"] = json!(ORG);
        args
    };
    let plain = |mut args: Value| {
        args["org"] = json!(ORG);
        args["reason"] = json!("Asked by the owner");
        args
    };

    // Changing access needs a yes, and the operator has no more say than an admin.
    let suspend = json!({ "action": "suspend", "email": "member@acme.com" });
    assert!(
        mcp.call("change_member_access", plain(suspend.clone()))
            .await
            .is_err()
    );
    for body in [
        json!({ "action": "remove", "email": "owner@acme.com" }),
        json!({ "action": "access", "email": "member@acme.com", "role": "owner" }),
    ] {
        let e = mcp
            .call("change_member_access", with(body))
            .await
            .unwrap_err();
        assert!(e.contains("Only an owner"), "{e}");
    }
    let asked = mcp
        .call("change_member_access", with(suspend))
        .await
        .unwrap();
    assert_eq!(asked["values"]["requestedBy"], "operator@dashapp.cloud");
    mcp.call("cancel_member_change", plain(json!({ "id": asked["id"] })))
        .await
        .unwrap();

    // Profiles: saved with the reason, shown without private values.
    let details = json!({ "email": "member@acme.com", "values": { "name": "Meera", "address": "12 Hill Road" } });
    let saved = mcp
        .call("save_member_profile", plain(details))
        .await
        .unwrap();
    assert!(saved["values"].get("address").is_none());
    let one = mcp
        .call("get_member", read(json!({ "email": "member@acme.com" })))
        .await
        .unwrap();
    assert_eq!(one["profile"]["values"]["name"], "Meera");
    assert!(one["profile"]["values"].get("address").is_none());
    let found = mcp
        .call(
            "list_members",
            read(json!({ "q": "meera", "status": "active", "withIssues": true })),
        )
        .await
        .unwrap();
    assert_eq!(found["items"].as_array().unwrap().len(), 1);
    let log = mcp
        .call(
            "get_member_history",
            read(json!({ "email": "member@acme.com" })),
        )
        .await
        .unwrap();
    assert_eq!(log["items"][0]["reason"], "Asked by the owner");

    // Roles.
    let role = mcp
        .call(
            "save_role",
            plain(json!({ "values": { "name": "Sales", "key": "sales", "status": "active" } })),
        )
        .await
        .unwrap();
    let id = role["id"].clone();
    mcp.call(
        "save_role",
        plain(json!({ "id": id, "values": { "description": "Sells" } })),
    )
    .await
    .unwrap();
    let open = json!({ "id": id, "permissions": { "crm": "edit" } });
    mcp.call("set_role_permissions", plain(open)).await.unwrap();
    let give = json!({ "email": "member@acme.com", "roles": ["sales"] });
    mcp.call("set_member_roles", plain(give)).await.unwrap();
    let roles = mcp.call("list_roles", read(json!({}))).await.unwrap();
    assert_eq!(
        roles["items"][0]["permissions"],
        json!({ "crm": "edit" }),
        "{roles}"
    );
    mcp.call("delete_role", with(json!({ "id": id })))
        .await
        .unwrap();

    // Approvals, settings, categories and email checks.
    let (approval, _) = w
        .seed(
            "approvals",
            "member@acme.com",
            json!({ "title": "Chair", "type": "purchase", "requestedBy": "member@acme.com" }),
        )
        .await;
    let decided = mcp
        .call(
            "decide_approval",
            with(json!({ "id": approval, "decision": "deny" })),
        )
        .await
        .unwrap();
    assert_eq!(decided["values"]["reviewNotes"], "Asked by the owner");
    mcp.call(
        "save_branding",
        plain(json!({ "values": { "appName": "Acme" } })),
    )
    .await
    .unwrap();
    mcp.call(
        "save_app_settings",
        plain(json!({ "values": { "minSignupAge": 16 } })),
    )
    .await
    .unwrap();
    let set = mcp
        .call("get_organization_settings", read(json!({})))
        .await
        .unwrap();
    assert_eq!(
        (&set["branding"]["appName"], &set["app"]["minSignupAge"]),
        (&json!("Acme"), &json!(16))
    );
    let top = mcp
        .call(
            "save_category",
            plain(json!({ "values": { "name": "Food", "level": "super" } })),
        )
        .await
        .unwrap();
    let renamed = json!({ "id": top["id"], "values": { "name": "Meals" } });
    mcp.call("save_category", plain(renamed)).await.unwrap();
    let gone = mcp
        .call("delete_category", with(json!({ "id": top["id"] })))
        .await
        .unwrap();
    assert_eq!(gone["deleted"], 1);
    let checked = mcp
        .call("check_email", plain(json!({ "email": "asha@acme.com" })))
        .await
        .unwrap();
    assert_eq!(checked["verdict"], "valid");
    w.h.drop().await;
}
