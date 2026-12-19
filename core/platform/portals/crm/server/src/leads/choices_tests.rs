//! The choices leads hold, end to end against MongoDB (`TEST_MONGODB_URI`): how many leads hold each, changing one
//! for another, and the option lists, dynamic fields and lead types that say where their leads go.

use super::tests::{ORG, World, cafe, world};
use axum::http::{Method, StatusCode};
use serde_json::{Value, json};

impl World {
    /// The values the lead has now.
    async fn values(&self, id: &str) -> Value {
        let l = self.h.records.get(ORG, "leads", id).await.unwrap().unwrap();
        Value::Object(l.values)
    }

    async fn entry(&self, list: &str, name: &str) -> Value {
        let path = format!("/option-lists/{list}/values?inactive=1");
        let (_, rows) = self.call(&self.member, Method::GET, &path, None).await;
        let rows = rows["items"].as_array().unwrap().clone();
        rows.into_iter().find(|r| r["name"] == name).unwrap()
    }
}

fn held(view: &Value, field: &str) -> Value {
    let fields = view["fields"].as_array().unwrap();
    fields.iter().find(|f| f["id"] == field).unwrap()["held"].clone()
}

#[tokio::test]
async fn one_value_is_changed_for_another_on_every_lead_that_has_it() {
    let w = world().await;
    let mut a = cafe("Blue Cafe", "+91 98765 43210");
    a["leadSource"] = json!("referral");
    let a = w.created(a).await["id"].as_str().unwrap().to_owned();
    let b = w.created(cafe("Red Cafe", "+91 98765 43211")).await;
    let b = b["id"].as_str().unwrap().to_owned();

    let (s, v) = w.call(&w.member, Method::GET, "/choices", None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["canManage"], false);
    let ids: Vec<&str> = v["fields"]
        .as_array()
        .unwrap()
        .iter()
        .map(|f| f["id"].as_str().unwrap())
        .collect();
    for id in [
        "leadSource",
        "lostReason",
        "platform",
        "category",
        "communityType",
    ] {
        assert!(ids.contains(&id), "{id} is not in {ids:?}");
    }
    assert_eq!(
        held(&v, "leadSource"),
        json!([{ "value": "referral", "label": "Referral", "leads": 1, "offered": true }])
    );
    // "Cafe" was typed before the category list had it.
    assert_eq!(
        held(&v, "category"),
        json!([{ "value": "Cafe", "label": "Cafe", "leads": 2, "offered": false }])
    );

    // Only owners and admins, and only to a value that is offered.
    let replace = |who: String, field: &str, from: &str, to: &str| {
        let body = json!({ "field": field, "from": from, "to": to });
        let w = &w;
        async move {
            w.call(&who, Method::POST, "/choices/replace", Some(body))
                .await
        }
    };
    let (s, _) = replace(w.member.clone(), "category", "Cafe", "Other").await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    for (field, from, to, at) in [
        ("shoeSize", "1", "2", "field"),
        ("category", "", "Other", "from"),
        ("category", "Cafe", "Bistro", "to"),
        ("category", "Other", "Other", "to"),
        ("category", "Bar", "Other", "from"),
    ] {
        let (s, e) = replace(w.owner.clone(), field, from, to).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{field} {from} {to}");
        assert!(e["fields"][at].is_string(), "{e}");
    }
    let (s, job) = replace(w.owner.clone(), "category", "Cafe", "Other").await;
    assert_eq!(s, StatusCode::CREATED, "{job}");
    assert_eq!(job["label"], "Change \"Cafe\" to \"Other\" on leads");
    assert_eq!(job["total"], 2);
    w.h.run_jobs().await;
    for id in [&a, &b] {
        assert_eq!(w.values(id).await["category"], "Other");
    }
    assert_eq!(w.values(&a).await["leadSource"], "referral");

    // An agent does the same, after asking.
    let mut mcp = w.h.mcp().await;
    let args = json!({ "org": ORG, "reason": "We say Event", "field": "leadSource", "from": "referral", "to": "other" });
    assert!(
        mcp.call("crm_replace_lead_choice", args.clone())
            .await
            .is_err()
    );
    let mut args = args;
    args["confirm"] = json!(true);
    let job = mcp.call("crm_replace_lead_choice", args).await.unwrap();
    assert_eq!(job["kind"], "lead-choices");
    w.h.run_jobs().await;
    let v = mcp
        .call("crm_lead_choices", json!({ "org": ORG }))
        .await
        .unwrap();
    assert_eq!(held(&v, "leadSource")[0]["value"], "other");
    w.h.drop().await;
}

#[tokio::test]
async fn an_entry_leads_have_is_deleted_only_with_a_place_for_them() {
    let w = world().await;
    let types = "/option-lists/community-types";
    let mut v = cafe("Page Turners", "+91 98765 43210");
    v["leadType"] = json!("community");
    v["profile"] = json!({ "communityType": "Book Club" });
    let id = w.created(v).await["id"].as_str().unwrap().to_owned();
    let kind = |v: &Value| -> Value {
        let p: Value = serde_json::from_str(v["profile"].as_str().unwrap()).unwrap();
        p["communityType"].clone()
    };

    let book = w.entry("community-types", "Book Club").await;
    assert_eq!(book["leads"], 1);
    assert_eq!(w.entry("community-types", "Running Club").await["leads"], 0);
    let path = format!("{types}/values/{}", book["id"].as_str().unwrap());
    let (s, e) = w.call(&w.member, Method::DELETE, &path, None).await;
    assert_eq!(s, StatusCode::CONFLICT);
    assert_eq!(
        (e["error"].as_str().unwrap(), e["leads"].as_u64()),
        (
            "1 lead uses \"Book Club\". Say which entry they get instead, or switch it off.",
            Some(1)
        )
    );
    for bad in ["Nothing", "Book%20Club"] {
        let (s, e) = w
            .call(
                &w.member,
                Method::DELETE,
                &format!("{path}?moveTo={bad}"),
                None,
            )
            .await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
        assert!(e["fields"]["moveTo"].is_string(), "{e}");
    }

    // A new name follows to the leads; a new place does not touch them.
    let (s, row) = w
        .call(
            &w.member,
            Method::PUT,
            &path,
            Some(json!({ "name": "Readers" })),
        )
        .await;
    assert_eq!((s, &row["job"]["total"]), (StatusCode::OK, &json!(1)));
    w.h.run_jobs().await;
    assert_eq!(kind(&w.values(&id).await), "Readers");
    let (_, row) = w
        .call(
            &w.member,
            Method::PUT,
            &path,
            Some(json!({ "sortOrder": 3 })),
        )
        .await;
    assert!(row.get("job").is_none(), "{row}");

    let (s, out) = w
        .call(
            &w.member,
            Method::DELETE,
            &format!("{path}?moveTo=Hobby%20Group"),
            None,
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{out}");
    assert_eq!(out["job"]["kind"], "lead-choices");
    w.h.run_jobs().await;
    assert_eq!(kind(&w.values(&id).await), "Hobby Group");
    // An entry no lead has goes at once.
    let run = w.entry("community-types", "Running Club").await;
    let path = format!("{types}/values/{}", run["id"].as_str().unwrap());
    let (s, _) = w.call(&w.member, Method::DELETE, &path, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT);

    let hobby = w.entry("community-types", "Hobby Group").await;
    let args = json!({ "org": ORG, "reason": "Not used", "confirm": true, "list": "community-types", "value_id": hobby["id"], "move_to": "Other" });
    let out =
        w.h.mcp()
            .await
            .call("delete_option_list_value", args)
            .await
            .unwrap();
    assert_eq!(out["job"]["total"], 1);
    w.h.run_jobs().await;
    assert_eq!(kind(&w.values(&id).await), "Other");
    w.h.drop().await;
}

#[tokio::test]
async fn a_dynamic_field_keeps_the_options_leads_have_until_they_get_another() {
    let w = world().await;
    let save = |key: String, options: Value| {
        let w = &w;
        async move {
            let body =
                json!({ "label": "Vibe", "kind": "select", "multi": true, "options": options });
            let path = format!("/settings/fields/{key}");
            w.call(&w.owner, Method::PUT, &path, Some(body)).await
        }
    };
    let calm = json!({ "value": "calm", "label": "Calm" });
    let loud = json!({ "value": "loud", "label": "Loud" });
    let (s, f) = save("new".into(), json!([calm, loud])).await;
    assert_eq!(s, StatusCode::OK, "{f}");
    let key = f["field"]["key"].as_str().unwrap().to_owned();
    let mut v = cafe("Blue Cafe", "+91 98765 43210");
    v["customValues"] = json!({ key.clone(): ["calm", "loud"] });
    let id = w.created(v).await["id"].as_str().unwrap().to_owned();

    let (s, e) = save(key.clone(), json!([loud])).await;
    assert_eq!(s, StatusCode::CONFLICT);
    let message = e["error"].as_str().unwrap();
    assert!(message.starts_with("1 lead uses \"Calm\"."), "{message}");

    let body = json!({ "field": format!("custom.{key}"), "from": "calm", "to": "loud" });
    let (s, _) = w
        .call(&w.owner, Method::POST, "/choices/replace", Some(body))
        .await;
    assert_eq!(s, StatusCode::CREATED);
    w.h.run_jobs().await;
    let custom: Value =
        serde_json::from_str(w.values(&id).await["customFields"].as_str().unwrap()).unwrap();
    assert_eq!(custom[&key], json!(["loud"]));
    let (s, f) = save(key, json!([loud])).await;
    assert_eq!(s, StatusCode::OK, "{f}");
    w.h.drop().await;
}

#[tokio::test]
async fn leads_do_not_move_to_a_type_that_is_switched_off() {
    let w = world().await;
    let lead = w.created(cafe("Blue Cafe", "+91 98765 43210")).await;
    let lists = format!("/api/o/{ORG}/lists");
    let (_, all) = w.h.call(Method::GET, &lists, None, Some(&w.owner)).await;
    let all = all["lists"].as_array().or(all["items"].as_array()).unwrap();
    let types = all.iter().find(|l| l["id"] == "lead-types").unwrap();
    let options: Vec<Value> = types["options"]
        .as_array()
        .unwrap()
        .iter()
        .map(|o| json!({ "value": o["value"], "label": o["label"], "hidden": o["value"] == "creator" }))
        .collect();
    let (s, out) =
        w.h.call(
            Method::PUT,
            &format!("{lists}/lead-types"),
            Some(json!({ "options": options, "version": types["version"] })),
            Some(&w.owner),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{out}");
    let (s, e) = w
        .call(
            &w.member,
            Method::POST,
            "/tools/move/run",
            Some(json!({ "from": "business", "to": "creator", "lead_ids": [lead["id"]] })),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{e}");
    assert!(e["error"].as_str().unwrap().contains("switched off"), "{e}");
    w.h.drop().await;
}
