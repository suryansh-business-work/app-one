//! The CRM data catalogues end to end against MongoDB (`TEST_MONGODB_URI`): call prompts (lengths through the
//! module API and MCP, the list, the context), the services offered catalogue and the managed option lists, over
//! HTTP and MCP.

use super::slugify;
use crate::Crm;
use axum::http::{Method, StatusCode};
use portal_engine::testing::{Harness, member_event, org_event, sso};
use serde_json::{Value, json};
use std::sync::Arc;

const DEFINITION: &str = include_str!("../../../portal.json");
const ORG: &str = "acme";

struct World {
    h: Harness,
    member: String,
}

impl World {
    async fn call(&self, method: Method, path: &str, body: Option<Value>) -> (StatusCode, Value) {
        self.h
            .call(
                method,
                &format!("/api/o/{ORG}{path}"),
                body,
                Some(&self.member),
            )
            .await
    }
}

async fn world() -> World {
    let h = Harness::with_ext(
        DEFINITION,
        true,
        false,
        Some(Arc::new(Crm::new("http://127.0.0.1:9/dns"))),
    )
    .await;
    h.send(org_event(ORG, 1, "Acme")).await;
    h.send(member_event(ORG, "sam@acme.com", "member", &["crm"], 1))
        .await;
    World {
        h,
        member: sso("sam@acme.com", false),
    }
}

fn names(v: &Value, key: &str) -> Vec<String> {
    v.as_array()
        .unwrap()
        .iter()
        .map(|r| r[key].as_str().unwrap().to_owned())
        .collect()
}

#[test]
fn slugs_keep_letters_and_digits() {
    assert_eq!(slugify("Sound & Lighting!"), "sound-lighting");
    assert_eq!(slugify("  --DJ  Night-- "), "dj-night");
    assert_eq!(slugify("!!!"), "");
    assert_eq!(slugify("योग Class"), "योग-class");
}

#[test]
fn the_catalogue_offers_every_lead_type() {
    let def: Value = serde_json::from_str(DEFINITION).unwrap();
    let module = |id: &str| {
        def["modules"]
            .as_array()
            .unwrap()
            .iter()
            .find(|m| m["id"] == id)
            .unwrap()
            .clone()
    };
    let field = |m: &Value, k: &str| {
        m["fields"]
            .as_array()
            .unwrap()
            .iter()
            .find(|f| f["key"] == k)
            .unwrap()
            .clone()
    };
    assert_eq!(
        field(&module("services-offered"), "appliesTo")["options"],
        field(&module("leads"), "leadType")["options"],
        "Applies to lists the lead types"
    );
}

#[test]
fn call_prompt_patterns_hold_the_lengths() {
    let def: Value = serde_json::from_str(DEFINITION).unwrap();
    let fields = def["modules"]
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["id"] == "call-scripts")
        .unwrap()["fields"]
        .clone();
    let pattern = |k: &str| {
        fields
            .as_array()
            .unwrap()
            .iter()
            .find(|f| f["key"] == k)
            .unwrap()["pattern"]
            .clone()
    };
    // CALL_PROMPT_LIMITS: name 2-80, description up to 200, static content 10-5,000.
    assert_eq!(pattern("name"), "^.{2,80}$");
    assert_eq!(pattern("description"), "^.{0,200}$");
    assert_eq!(pattern("script"), "^[\\s\\S]{10,5000}$");
}

#[tokio::test]
async fn call_prompts_keep_their_lengths_and_list_active_first() {
    let w = world().await;
    let make = |name: &str, script: &str, active: bool| json!({ "values": { "name": name, "description": "", "language": "auto", "script": script, "active": active } });
    // The lengths hold on the module API.
    let (s, e) = w
        .call(
            Method::POST,
            "/m/call-scripts",
            Some(make("A", "Long enough script", true)),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(e["fields"]["name"], "Name must be 2 to 80 characters");
    let (s, e) = w
        .call(
            Method::POST,
            "/m/call-scripts",
            Some(make("Pitch", "short", true)),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        e["fields"]["script"],
        "Static content must be 10 to 5000 characters"
    );
    let (s, _) = w
        .call(
            Method::POST,
            "/m/call-scripts",
            Some(make("Pitch", &"x".repeat(5001), true)),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    let mut long = make("Pitch", "Long enough script", true);
    long["values"]["description"] = json!("d".repeat(201));
    let (s, e) = w.call(Method::POST, "/m/call-scripts", Some(long)).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        e["fields"]["description"],
        "Keep the description under 200 characters"
    );

    let (s, zed) = w
        .call(
            Method::POST,
            "/m/call-scripts",
            Some(make("Zed pitch", "Talk about the venue tour", true)),
        )
        .await;
    assert_eq!(s, StatusCode::CREATED, "{zed}");
    let (_, off) = w
        .call(
            Method::POST,
            "/m/call-scripts",
            Some(make("Alpha", "Old opening lines here", false)),
        )
        .await;
    let (_, _) = w
        .call(
            Method::POST,
            "/m/call-scripts",
            Some(make("Beta pitch", &"y".repeat(5000), true)),
        )
        .await;

    // Active first, then by name; search reads the content too.
    let (s, page) = w
        .call(Method::POST, "/crm/call-prompts/table", Some(json!({})))
        .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        names(&page["rows"], "name"),
        ["Beta pitch", "Zed pitch", "Alpha"]
    );
    assert_eq!(page["total"], 3);
    let (_, page) = w
        .call(
            Method::POST,
            "/crm/call-prompts/table",
            Some(json!({ "search": "VENUE TOUR" })),
        )
        .await;
    assert_eq!(names(&page["rows"], "name"), ["Zed pitch"]);
    let (_, page) = w
        .call(
            Method::POST,
            "/crm/call-prompts/table",
            Some(json!({ "filters": [{ "field": "active", "op": "is_false" }] })),
        )
        .await;
    assert_eq!(names(&page["rows"], "name"), ["Alpha"]);

    // The context answers only for an active prompt.
    let id = zed["id"].as_str().unwrap();
    let (s, c) = w
        .call(
            Method::GET,
            &format!("/crm/call-prompts/{id}/context"),
            None,
        )
        .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(c["context"], "Talk about the venue tour");
    assert_eq!(c["language"], "auto");
    let off = off["id"].as_str().unwrap();
    let (s, e) = w
        .call(
            Method::GET,
            &format!("/crm/call-prompts/{off}/context"),
            None,
        )
        .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    assert_eq!(e["error"], "Call prompt not found");

    // MCP: the portal's tools, and the generic writes keep the lengths.
    let mut mcp = w.h.mcp().await;
    let list = mcp
        .call("list_call_prompts", json!({ "org": ORG, "active": true }))
        .await
        .unwrap();
    assert_eq!(names(&list["items"], "name"), ["Beta pitch", "Zed pitch"]);
    let ctx = mcp
        .call(
            "get_call_prompt_context",
            json!({ "org": ORG, "prompt_id": id }),
        )
        .await
        .unwrap();
    assert_eq!(ctx["name"], "Zed pitch");
    let err = mcp
        .call(
            "create_record",
            json!({ "org": ORG, "module": "call-scripts", "reason": "testing lengths", "values": { "name": "Q", "script": "Long enough script" } }),
        )
        .await;
    assert!(format!("{err:?}").contains("2 to 80"), "{err:?}");
    w.h.drop().await;
}

#[tokio::test]
async fn services_are_added_in_bulk_deduplicated_and_edited() {
    let w = world().await;
    // Validation, in plain words.
    let (s, e) = w
        .call(
            Method::POST,
            "/crm/services-offered",
            Some(json!({ "group": " ", "titles": ["A"] })),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(e["error"], "Group is required");
    let (_, e) = w
        .call(
            Method::POST,
            "/crm/services-offered",
            Some(json!({ "group": "Events", "titles": [" ", ""] })),
        )
        .await;
    assert_eq!(e["error"], "Add at least one service title");
    let (_, e) = w
        .call(
            Method::POST,
            "/crm/services-offered",
            Some(json!({ "group": "Events", "titles": ["A"], "appliesTo": [] })),
        )
        .await;
    assert_eq!(e["error"], "Pick at least one lead type");
    let (_, e) = w
        .call(
            Method::POST,
            "/crm/services-offered",
            Some(json!({ "group": "Events", "titles": ["A"], "appliesTo": ["venue"] })),
        )
        .await;
    assert_eq!(e["error"], "Unknown lead type \"venue\"");

    // Many titles at once; the batch is de-duplicated by slug.
    let (s, out) = w
        .call(
            Method::POST,
            "/crm/services-offered",
            Some(json!({ "group": "Events", "subGroup": "Corporate", "titles": ["Catering", "catering!", "Sound & Lighting"], "appliesTo": ["creator", "business"] })),
        )
        .await;
    assert_eq!(s, StatusCode::CREATED, "{out}");
    assert_eq!(
        names(&out["created"], "title"),
        ["Catering", "Sound & Lighting"]
    );
    assert_eq!(out["skipped"], 1);
    let first = &out["created"][0];
    assert_eq!(first["slug"], "catering");
    assert_eq!(
        first["appliesTo"],
        json!(["business", "creator"]),
        "in the leads' own order"
    );
    assert_eq!(first["for_business"], true);
    assert_eq!(first["for_partner"], false);
    assert_eq!(out["created"][1]["sortOrder"], 1);

    // Adding again does nothing; another slot may hold the same title; omitted types mean every type.
    let (_, again) = w
        .call(
            Method::POST,
            "/crm/services-offered",
            Some(json!({ "group": "events", "subGroup": "corporate", "titles": ["CATERING"] })),
        )
        .await;
    assert_eq!(again["created"], json!([]));
    assert_eq!(again["skipped"], 1);
    let (_, other) = w
        .call(
            Method::POST,
            "/crm/services-offered",
            Some(json!({ "group": "Events", "titles": ["Catering", "Decor"] })),
        )
        .await;
    assert_eq!(names(&other["created"], "title"), ["Catering", "Decor"]);
    assert_eq!(
        other["created"][0]["appliesTo"].as_array().unwrap().len(),
        7
    );

    // The table: default sort order then title, search by title or slug, the per-type flags filter.
    let (_, page) = w
        .call(Method::POST, "/crm/services-offered/table", Some(json!({})))
        .await;
    assert_eq!(page["total"], 4);
    assert_eq!(
        names(&page["rows"], "title"),
        ["Catering", "Catering", "Decor", "Sound & Lighting"]
    );
    let (_, page) = w
        .call(
            Method::POST,
            "/crm/services-offered/table",
            Some(json!({ "search": "sound-light" })),
        )
        .await;
    assert_eq!(names(&page["rows"], "title"), ["Sound & Lighting"]);
    let (_, page) = w
        .call(
            Method::POST,
            "/crm/services-offered/table",
            Some(json!({ "filters": [{ "field": "for_partner", "op": "is_true" }], "sort": { "field": "title", "dir": "desc" } })),
        )
        .await;
    assert_eq!(names(&page["rows"], "title"), ["Decor", "Catering"]);
    let (_, g) = w
        .call(Method::GET, "/crm/services-offered/groups", None)
        .await;
    assert_eq!(
        g["groups"],
        json!([{ "group": "Events", "subGroups": ["Corporate"] }])
    );
    assert_eq!(
        g["leadTypes"][0],
        json!({ "value": "business", "label": "Business" })
    );

    // Edit: a re-title to a title the slot has is a conflict; types keep one on; the group stays.
    let id = first["id"].as_str().unwrap();
    let (s, e) = w
        .call(
            Method::PUT,
            &format!("/crm/services-offered/{id}"),
            Some(json!({ "title": "Sound + Lighting" })),
        )
        .await;
    assert_eq!(s, StatusCode::CONFLICT);
    assert_eq!(
        e["error"],
        "A service with that title already exists in this category"
    );
    let (_, e) = w
        .call(
            Method::PUT,
            &format!("/crm/services-offered/{id}"),
            Some(json!({ "appliesTo": [] })),
        )
        .await;
    assert_eq!(e["error"], "Pick at least one lead type");
    let (_, e) = w
        .call(
            Method::PUT,
            &format!("/crm/services-offered/{id}"),
            Some(json!({ "title": "  " })),
        )
        .await;
    assert_eq!(e["error"], "Title is required");
    let (s, up) = w
        .call(
            Method::PUT,
            &format!("/crm/services-offered/{id}"),
            Some(json!({ "title": "Buffet Catering", "active": false, "appliesTo": ["partner"] })),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{up}");
    assert_eq!(up["slug"], "buffet-catering");
    assert_eq!(up["group"], "Events");
    assert_eq!(up["active"], false);

    // The lead form's picker: active titles of the type, in order.
    let (_, t) = w
        .call(Method::GET, "/crm/services-offered/titles/creator", None)
        .await;
    assert_eq!(
        t["titles"],
        json!(["Catering", "Decor", "Sound & Lighting"])
    );
    let (s, _) = w
        .call(Method::GET, "/crm/services-offered/titles/venue", None)
        .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (_, l) = w
        .call(
            Method::GET,
            "/crm/services-offered?leadType=partner&active=false",
            None,
        )
        .await;
    assert_eq!(names(&l["items"], "title"), ["Buffet Catering"]);

    // Delete; a missing one is 404; the generic API cannot write the module.
    let (s, _) = w
        .call(Method::DELETE, &format!("/crm/services-offered/{id}"), None)
        .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (s, e) = w
        .call(Method::DELETE, &format!("/crm/services-offered/{id}"), None)
        .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    assert_eq!(e["error"], "Service not found");
    let (s, _) = w
        .call(
            Method::POST,
            "/m/services-offered",
            Some(json!({ "values": { "title": "X", "group": "Y" } })),
        )
        .await;
    assert_eq!(s, StatusCode::FORBIDDEN);

    // MCP.
    let mut mcp = w.h.mcp().await;
    let made = mcp
        .call(
            "create_services_offered",
            json!({ "org": ORG, "reason": "add services", "group": "Workshops", "titles": ["Pottery", "Painting"], "appliesTo": ["community"] }),
        )
        .await
        .unwrap();
    assert_eq!(names(&made["created"], "title"), ["Pottery", "Painting"]);
    let list = mcp
        .call(
            "list_services_offered",
            json!({ "org": ORG, "group": "workshops", "leadType": "community" }),
        )
        .await
        .unwrap();
    assert_eq!(names(&list["items"], "title"), ["Pottery", "Painting"]);
    let pid = made["created"][0]["id"].as_str().unwrap();
    let up = mcp
        .call(
            "update_service_offered",
            json!({ "org": ORG, "reason": "rename", "service_id": pid, "changes": { "title": "Pottery class", "sortOrder": 5 } }),
        )
        .await
        .unwrap();
    assert_eq!(up["title"], "Pottery class");
    let titles = mcp
        .call(
            "list_service_titles_for_lead_type",
            json!({ "org": ORG, "lead_type": "community" }),
        )
        .await
        .unwrap();
    assert_eq!(
        titles["titles"],
        json!(["Catering", "Decor", "Painting", "Pottery class"])
    );
    let refused = mcp
        .call(
            "delete_service_offered",
            json!({ "org": ORG, "reason": "remove it", "service_id": pid, "confirm": false }),
        )
        .await;
    assert!(refused.is_err());
    mcp.call(
        "delete_service_offered",
        json!({ "org": ORG, "reason": "remove it", "service_id": pid, "confirm": true }),
    )
    .await
    .unwrap();
    w.h.drop().await;
}

#[tokio::test]
async fn option_lists_keep_order_names_and_other_last() {
    let w = world().await;
    let (s, list) = w
        .call(
            Method::POST,
            "/crm/option-lists",
            Some(json!({ "name": "Amenities", "itemName": "amenity", "starter": ["Parking", "AC", "Other", "parking", "Stage"] })),
        )
        .await;
    assert_eq!(s, StatusCode::CREATED, "{list}");
    assert_eq!(list["key"], "amenities");
    let (s, e) = w
        .call(
            Method::POST,
            "/crm/option-lists",
            Some(json!({ "name": "Amenities" })),
        )
        .await;
    assert_eq!(s, StatusCode::CONFLICT);
    assert_eq!(e["error"], "A list with that key already exists");
    let (_, e) = w
        .call(
            Method::POST,
            "/crm/option-lists",
            Some(json!({ "name": "X", "key": "Bad Key!" })),
        )
        .await;
    assert_eq!(
        e["error"],
        "Use lowercase letters, digits and dashes for the key."
    );

    let base = "/crm/option-lists/amenities";
    let (_, v) = w
        .call(Method::GET, &format!("{base}/values?inactive=1"), None)
        .await;
    assert_eq!(
        names(&v["items"], "name"),
        ["Parking", "AC", "Stage"],
        "seeded in order, Other and repeats dropped"
    );
    // Seeding again does nothing once the list has entries.
    let (_, seeded) = w
        .call(
            Method::POST,
            &format!("{base}/seed"),
            Some(json!({ "names": ["Wifi"] })),
        )
        .await;
    assert_eq!(seeded["added"], 0);

    // Add: blank and duplicate names are refused; a new entry goes after the last.
    let (_, e) = w
        .call(
            Method::POST,
            &format!("{base}/values"),
            Some(json!({ "name": "  " })),
        )
        .await;
    assert_eq!(e["error"], "Name is required");
    let (s, e) = w
        .call(
            Method::POST,
            &format!("{base}/values"),
            Some(json!({ "name": "stage" })),
        )
        .await;
    assert_eq!(s, StatusCode::CONFLICT);
    assert_eq!(
        e["error"],
        "An option with that name already exists in this list"
    );
    let (_, e) = w
        .call(
            Method::POST,
            &format!("{base}/values"),
            Some(json!({ "name": "Bar", "sortOrder": -1 })),
        )
        .await;
    assert_eq!(e["error"], "Use a whole number from 0 up.");
    let (s, wifi) = w
        .call(
            Method::POST,
            &format!("{base}/values"),
            Some(json!({ "name": "Wifi" })),
        )
        .await;
    assert_eq!(s, StatusCode::CREATED);
    assert_eq!(wifi["sortOrder"], 3);
    let (_, bar) = w
        .call(
            Method::POST,
            &format!("{base}/values"),
            Some(json!({ "name": "Bar", "sortOrder": 0 })),
        )
        .await;

    // Names for lead forms: active ones by place then name, "Other" last.
    let wid = wifi["id"].as_str().unwrap();
    let (_, up) = w
        .call(
            Method::PUT,
            &format!("{base}/values/{wid}"),
            Some(json!({ "active": false })),
        )
        .await;
    assert_eq!(up["active"], false);
    let (_, n) = w.call(Method::GET, &format!("{base}/names"), None).await;
    assert_eq!(
        n["names"],
        json!(["Bar", "Parking", "AC", "Stage", "Other"])
    );
    let (_, n) = w
        .call(Method::GET, "/crm/option-lists/nothing/names", None)
        .await;
    assert_eq!(n["names"], json!(["Other"]));

    // Rename: to a name the list has is a conflict; keeping its own name is fine.
    let bid = bar["id"].as_str().unwrap();
    let (s, _) = w
        .call(
            Method::PUT,
            &format!("{base}/values/{bid}"),
            Some(json!({ "name": "AC" })),
        )
        .await;
    assert_eq!(s, StatusCode::CONFLICT);
    let (s, _) = w
        .call(
            Method::PUT,
            &format!("{base}/values/{bid}"),
            Some(json!({ "name": "Bar", "sortOrder": 9 })),
        )
        .await;
    assert_eq!(s, StatusCode::OK);

    // The table is scoped to its list.
    let (_, other) = w
        .call(
            Method::POST,
            "/crm/option-lists",
            Some(json!({ "name": "Event types", "starter": ["Workshop"] })),
        )
        .await;
    assert_eq!(other["key"], "event-types");
    let (_, page) = w
        .call(
            Method::POST,
            &format!("{base}/values/table"),
            Some(json!({ "filters": [{ "field": "list", "op": "eq", "value": "event-types" }] })),
        )
        .await;
    assert_eq!(page["total"], 5);
    let (_, page) = w
        .call(
            Method::POST,
            &format!("{base}/values/table"),
            Some(json!({ "filters": [{ "field": "active", "op": "is_false" }] })),
        )
        .await;
    assert_eq!(names(&page["rows"], "name"), ["Wifi"]);
    let (s, _) = w
        .call(
            Method::PUT,
            &format!("/crm/option-lists/event-types/values/{bid}"),
            Some(json!({ "name": "X" })),
        )
        .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "an entry of another list");

    let (_, lists) = w.call(Method::GET, "/crm/option-lists", None).await;
    assert_eq!(
        names(&lists["items"], "name"),
        [
            "Amenities",
            "Collaboration types",
            "Community types",
            "Event types",
            "Lead categories",
            "Meetup frequencies"
        ]
    );
    assert_eq!(lists["items"][0]["count"], 5);
    assert_eq!(lists["items"][0]["activeCount"], 4);

    // Delete an entry, then a list with its entries.
    let (s, _) = w
        .call(Method::DELETE, &format!("{base}/values/{bid}"), None)
        .await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let (s, e) = w
        .call(Method::DELETE, &format!("{base}/values/{bid}"), None)
        .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    assert_eq!(e["error"], "Option not found");

    // MCP.
    let mut mcp = w.h.mcp().await;
    let ls = mcp
        .call("list_option_lists", json!({ "org": ORG }))
        .await
        .unwrap();
    assert_eq!(ls["items"].as_array().unwrap().len(), 6);
    let saved = mcp
        .call(
            "save_option_list_value",
            json!({ "org": ORG, "reason": "add one", "list": "event-types", "value": { "name": "Birthday party" } }),
        )
        .await
        .unwrap();
    assert_eq!(saved["sortOrder"], 1);
    let sid = saved["id"].as_str().unwrap();
    let renamed = mcp
        .call(
            "save_option_list_value",
            json!({ "org": ORG, "reason": "rename", "list": "event-types", "value_id": sid, "value": { "name": "Birthday" } }),
        )
        .await
        .unwrap();
    assert_eq!(renamed["name"], "Birthday");
    let vals = mcp
        .call(
            "list_option_list_values",
            json!({ "org": ORG, "list": "event-types" }),
        )
        .await
        .unwrap();
    assert_eq!(vals["names"], json!(["Workshop", "Birthday", "Other"]));
    assert!(
        mcp.call(
            "delete_option_list_value",
            json!({ "org": ORG, "reason": "drop", "list": "event-types", "value_id": sid })
        )
        .await
        .is_err(),
        "needs confirm"
    );
    mcp.call("delete_option_list_value", json!({ "org": ORG, "reason": "drop", "list": "event-types", "value_id": sid, "confirm": true }))
        .await
        .unwrap();
    let gone = mcp
        .call(
            "delete_option_list",
            json!({ "org": ORG, "reason": "drop list", "list": "amenities", "confirm": true }),
        )
        .await
        .unwrap();
    assert_eq!(gone["entries"], 4);
    let (s, _) = w.call(Method::GET, &format!("{base}/values"), None).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let made = mcp
        .call(
            "create_option_list",
            json!({ "org": ORG, "reason": "new list", "name": "Cuisines", "starter": ["Thai"] }),
        )
        .await
        .unwrap();
    assert_eq!(made["key"], "cuisines");
    let upd = mcp
        .call("update_option_list", json!({ "org": ORG, "reason": "rename", "list": "cuisines", "changes": { "itemName": "cuisine" } }))
        .await
        .unwrap();
    assert_eq!(upd["itemName"], "cuisine");
    let seeded = mcp
        .call(
            "seed_option_list",
            json!({ "org": ORG, "reason": "seed", "list": "cuisines", "names": ["Goan"] }),
        )
        .await
        .unwrap();
    assert_eq!(seeded["added"], 0);
    w.h.drop().await;
}
