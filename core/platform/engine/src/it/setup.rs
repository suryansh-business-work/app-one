//! What an organization makes its own: the options of the portal's open lists, shared with other portals through
//! events, and its currency.

use super::{Harness, member_event, org_event, sso};
use crate::events::{Envelope, OUTBOX, bindings};
use axum::http::{Method, StatusCode};
use mongodb::bson::{Document, doc};
use serde_json::{Value, json};

const DEF: &str = r#"{
  "id": "crm", "name": "CRM", "description": "Sales.",
  "optionLists": [{ "id": "lead-sources", "name": "Lead sources", "description": "Where leads come from.",
    "options": [{ "value": "website", "label": "Website" }, { "value": "event", "label": "Event" }, { "value": "other", "label": "Other" }] }],
  "modules": [{
    "id": "leads", "name": "Leads", "singular": "Lead", "description": "People.", "titleField": "name", "boardField": "origin",
    "defaultSort": { "field": "createdAt", "dir": "desc" },
    "fields": [
      { "key": "name", "label": "Name", "type": "text", "required": true, "list": true },
      { "key": "origin", "label": "Source", "type": "select", "optionList": "lead-sources", "defaultValue": "website", "filter": true },
      { "key": "also", "label": "Also from", "type": "multiselect", "optionList": "lead-sources", "options": [{ "value": "any", "label": "Any" }] },
      { "key": "budget", "label": "Budget", "type": "currency", "currency": "INR" },
      { "key": "cost", "label": "Tool cost", "type": "currency", "currency": "USD" }
    ]
  }],
  "kpis": [{ "id": "budget", "label": "Budget", "module": "leads", "kind": "sum", "field": "budget", "format": "currency", "hint": "All" }],
  "widgets": [{ "id": "by-source", "title": "By source", "module": "leads", "kind": "group", "field": "origin", "chart": "bar", "description": "d" }],
  "sections": [{ "id": "overview", "label": "Overview", "kind": "overview" },
               { "id": "leads", "label": "Leads", "kind": "module", "module": "leads" },
               { "id": "lists", "label": "Lists", "kind": "lists" }],
  "reactions": [{ "on": "website.submissions.created", "action": "create", "module": "leads",
                  "set": { "name": "$title", "origin": "$values.origin", "also": "$values.also" } }]
}"#;

const LISTS: &str = "/api/o/acme/lists";
const SOURCES: &str = "/api/o/acme/lists/lead-sources";

async fn harness() -> Harness {
    let h = Harness::new(DEF, true, true).await;
    h.send(org_event("acme", 1, "Acme")).await;
    h.send(org_event("beta", 1, "Beta")).await;
    for (email, role) in [("asha@acme.com", "owner"), ("ravi@acme.com", "member")] {
        h.send(member_event("acme", email, role, &["crm"], 1)).await;
    }
    h.send(member_event("beta", "bela@beta.com", "owner", &["crm"], 1))
        .await;
    h
}

fn own(version: i64, extra: Value) -> Value {
    let mut options = json!([
        { "value": "event", "label": "Trade fair" }, { "value": "website", "label": "Website" },
        { "value": "other", "label": "Other", "hidden": true }
    ]);
    options
        .as_array_mut()
        .unwrap()
        .extend(extra.as_array().unwrap().iter().cloned());
    json!({ "options": options, "version": version })
}

#[tokio::test]
async fn an_organization_makes_a_list_its_own() {
    let h = harness().await;
    let (asha, ravi, bela) = (
        sso("asha@acme.com", false),
        sso("ravi@acme.com", false),
        sso("bela@beta.com", false),
    );
    let lead = |values: Value| json!({ "values": values });
    let add = async |org: &str, who: &str, values: Value| {
        h.call(
            Method::POST,
            &format!("/api/o/{org}/m/leads"),
            Some(lead(values)),
            Some(who),
        )
        .await
    };

    // As defined: nothing in the session, every option built in.
    let (_, session) = h.call(Method::GET, "/api/session", None, Some(&asha)).await;
    assert_eq!(session["orgs"][0]["setup"], Value::Null);
    let (s, all) = h.call(Method::GET, LISTS, None, Some(&asha)).await;
    assert_eq!(s, StatusCode::OK, "{all}");
    assert_eq!(all["items"][0]["version"], 0);
    assert_eq!(all["items"][0]["options"][0]["builtIn"], true);
    assert_eq!(all["items"][0]["fields"][1]["field"], "Also from");
    assert_eq!(
        h.call(Method::GET, LISTS, None, Some(&ravi)).await.0,
        StatusCode::FORBIDDEN
    );
    let body = own(0, json!([{ "label": "Walk in" }]));
    assert_eq!(
        h.call(Method::PUT, SOURCES, Some(body.clone()), Some(&ravi))
            .await
            .0,
        StatusCode::FORBIDDEN
    );
    let nope = "/api/o/acme/lists/nope";
    assert_eq!(
        h.call(Method::PUT, nope, Some(body.clone()), Some(&asha))
            .await
            .0,
        StatusCode::NOT_FOUND
    );
    let (s, _) = add(
        "acme",
        &ravi,
        json!({ "name": "Early", "origin": "walk-in" }),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);

    let (s, saved) = h.call(Method::PUT, SOURCES, Some(body), Some(&asha)).await;
    assert_eq!(s, StatusCode::OK, "{saved}");
    assert_eq!(
        (&saved["version"], &saved["updatedBy"]),
        (&json!(1), &json!("asha@acme.com"))
    );
    assert_eq!(saved["options"][3]["value"], "walk-in");
    assert_eq!(saved["options"][3]["builtIn"], false);

    // It counts at once, for this organization only; a hidden option still fits a record that has it.
    let (s, a) = add(
        "acme",
        &ravi,
        json!({ "name": "A", "origin": "walk-in", "also": ["any", "walk-in"], "budget": 5, "cost": 1 }),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{a}");
    let (s, _) = add("acme", &ravi, json!({ "name": "B", "origin": "other" })).await;
    assert_eq!(s, StatusCode::CREATED);
    let (s, _) = add("beta", &bela, json!({ "name": "C", "origin": "walk-in" })).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    let get = async |path: &str| {
        h.call(
            Method::GET,
            &format!("/api/o/acme{path}"),
            None,
            Some(&asha),
        )
        .await
    };
    let (_, found) = get("/m/leads?f.origin=walk-in").await;
    assert_eq!(found["total"], 1);
    let (_, board) = get("/m/leads/board").await;
    let columns: Vec<&str> = board["columns"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["label"].as_str().unwrap())
        .collect();
    assert_eq!(columns, ["Trade fair", "Website", "Other", "Walk in"]);
    let (_, sum) = get("/summary").await;
    assert_eq!(
        sum["charts"][0]["labels"],
        json!(["Trade fair", "Website", "Other", "Walk in"])
    );
    assert_eq!(
        sum["charts"][0]["series"][0]["data"],
        json!([0.0, 0.0, 1.0, 1.0])
    );
    let csv = h
        .raw(
            Method::GET,
            "/api/o/acme/m/leads/export?format=csv",
            axum::body::Body::empty(),
            None,
            Some(&asha),
        )
        .await;
    let bytes = http_body_util::BodyExt::collect(csv.into_body())
        .await
        .unwrap()
        .to_bytes();
    assert!(String::from_utf8_lossy(&bytes).contains("Walk in"));
    let (_, session) = h.call(Method::GET, "/api/session", None, Some(&asha)).await;
    let setup = &session["orgs"][0]["setup"];
    assert_eq!(setup["lists"]["lead-sources"][0]["label"], "Trade fair");
    assert_eq!(setup["lists"]["lead-sources"][2]["hidden"], true);
    assert_eq!(
        setup["lists"]["lead-sources"].as_array().unwrap().len(),
        4,
        "a field's own extra options are not part of the list"
    );
    assert_eq!(
        h.records.offered("acme", "leads", "origin").len() + 1,
        h.records.choices("acme", "leads", "origin").len()
    );

    // Someone else saved first; an option in use stays; an unused one can go.
    let (s, stale) = h
        .call(Method::PUT, SOURCES, Some(own(0, json!([]))), Some(&asha))
        .await;
    assert_eq!(
        (s, &stale["current"]["version"]),
        (StatusCode::CONFLICT, &json!(1))
    );
    let (s, used) = h
        .call(Method::PUT, SOURCES, Some(own(1, json!([]))), Some(&asha))
        .await;
    assert_eq!(s, StatusCode::CONFLICT);
    assert!(
        used["error"]
            .as_str()
            .unwrap()
            .starts_with("2 records use \"Walk in\""),
        "{used}"
    );
    let path = format!("/api/o/acme/m/leads/{}", a["id"].as_str().unwrap());
    let moved = json!({ "values": { "name": "A", "origin": "event" }, "version": 1 });
    assert_eq!(
        h.call(Method::PUT, &path, Some(moved), Some(&asha)).await.0,
        StatusCode::OK
    );
    let (s, gone) = h
        .call(Method::PUT, SOURCES, Some(own(1, json!([]))), Some(&asha))
        .await;
    assert_eq!((s, &gone["version"]), (StatusCode::OK, &json!(2)), "{gone}");

    // Other portals hear of it.
    let last = h
        .records
        .db
        .collection::<Document>(OUTBOX)
        .find_one(doc! { "routingKey": "crm.option-lists.updated" })
        .await
        .unwrap()
        .unwrap();
    let ev: Value = serde_json::from_str(last.get_str("body").unwrap()).unwrap();
    assert_eq!(ev["data"]["title"], "Lead sources");
    assert_eq!(ev["data"]["options"][3]["value"], "walk-in");
    assert!(bindings(&h.records).contains(&"*.option-lists.updated".to_owned()));
    h.drop().await;
}

fn shared(at: &str, options: Value) -> Envelope {
    Envelope::new(
        "marketing.option-lists.updated",
        "marketing",
        "acme",
        "asha@acme.com",
        0,
        json!({ "title": "Lead sources", "list": "lead-sources", "options": options, "savedAt": at }),
    )
}

#[tokio::test]
async fn portals_share_a_list_and_the_currency_through_events() {
    let h = harness().await;
    let asha = sso("asha@acme.com", false);
    let labels = || -> Vec<String> {
        h.records
            .choices("acme", "leads", "origin")
            .into_iter()
            .map(|c| c.1)
            .collect()
    };
    // Marketing does not know "event": it stays. Its own option comes along.
    h.send(shared(
        "2026-12-18T10:00:00Z",
        json!([{ "value": "radio", "label": "Radio" }, { "value": "website", "label": "Site" }, { "value": "other", "label": "Other" }]),
    ))
    .await;
    assert_eq!(labels(), ["Radio", "Site", "Other", "Event"]);
    h.call(
        Method::POST,
        "/api/o/acme/m/leads",
        Some(json!({ "values": { "name": "A", "origin": "radio" } })),
        Some(&asha),
    )
    .await;
    // An older change and one that does not fit are left alone; a removed option in use stays, hidden.
    h.send(shared("2026-12-18T09:00:00Z", json!([]))).await;
    h.send(shared(
        "2026-12-18T11:00:00Z",
        json!([{ "value": "B b", "label": "B" }]),
    ))
    .await;
    assert_eq!(labels().len(), 4);
    h.send(shared(
        "2026-12-18T12:00:00Z",
        json!([{ "value": "website", "label": "Website" }, { "value": "event", "label": "Event" }, { "value": "other", "label": "Other" }]),
    ))
    .await;
    assert_eq!(labels(), ["Website", "Event", "Other", "Radio"]);
    assert_eq!(h.records.offered("acme", "leads", "origin").len(), 3);
    let unknown = Envelope::new(
        "hr.option-lists.updated",
        "hr",
        "acme",
        "",
        0,
        json!({ "list": "grades", "options": [], "savedAt": "2026-12-18T10:00:00Z" }),
    );
    h.send(unknown).await;

    // A reaction that copies a value this organization does not have keeps the record.
    let submission = |id: &str, values: Value| {
        Envelope::new(
            "website.submissions.created",
            "website",
            "acme",
            "",
            0,
            json!({ "id": id, "title": format!("From {id}"), "values": values, "changed": [] }),
        )
    };
    h.send(submission(
        "s1",
        json!({ "origin": "billboard", "also": ["radio", "billboard"] }),
    ))
    .await;
    let (_, made) = h
        .call(
            Method::GET,
            "/api/o/acme/m/leads?sort=createdAt&dir=desc",
            None,
            Some(&asha),
        )
        .await;
    assert_eq!(made["items"][0]["values"]["origin"], "other", "{made}");
    assert_eq!(made["items"][0]["values"]["also"], json!(["radio"]));

    // The currency of the Admin portal's app settings: rupee fields follow it, the others keep theirs.
    let money = |code: &str, at: &str| {
        let mut ev = Envelope::new(
            "admin.app-settings.updated",
            "admin",
            "acme",
            "asha@acme.com",
            0,
            json!({ "id": "1", "title": "App settings", "values": { "currency": code }, "changed": ["currency"] }),
        );
        ev.occurred_at = at.to_owned();
        ev
    };
    assert_eq!(h.records.currency("acme"), "INR");
    h.send(money("AED", "2026-12-18T10:00:00Z")).await;
    h.send(money("EUR", "2026-12-18T09:00:00Z")).await;
    h.send(money("rupees", "2026-12-18T11:00:00Z")).await;
    assert_eq!(h.records.currency("acme"), "AED");
    assert_eq!(h.records.currency("beta"), "INR");
    let def = h.records.def_for("acme");
    let fields = &def.module("leads").unwrap().fields;
    assert_eq!(fields[3].currency.as_deref(), Some("AED"));
    assert_eq!(fields[4].currency.as_deref(), Some("USD"));
    let (_, sum) = h
        .call(Method::GET, "/api/o/acme/summary", None, Some(&asha))
        .await;
    assert_eq!(sum["kpis"][0]["currency"], "AED");
    let (_, session) = h.call(Method::GET, "/api/session", None, Some(&asha)).await;
    assert_eq!(session["orgs"][0]["setup"]["currency"], "AED");
    h.drop().await;
}

#[tokio::test]
async fn operators_change_lists_over_mcp() {
    let h = harness().await;
    let mut mcp = h.mcp().await;
    let lists = mcp
        .call("get_org_lists", json!({ "org": "acme" }))
        .await
        .unwrap();
    assert_eq!(lists[0]["options"][1]["value"], "event");
    let save = |version: i64| {
        json!({ "org": "acme", "list": "lead-sources", "expected_version": version, "reason": "They sell at fairs.",
        "options": [{ "value": "website", "label": "Website", "hidden": true }, { "value": "event", "label": "Fair" }, { "value": "other", "label": "Other" }, { "label": "Walk in" }] })
    };
    let saved = mcp.call("save_org_list", save(0)).await.unwrap();
    assert_eq!(saved["options"][3]["value"], "walk-in");
    assert!(
        mcp.call("save_org_list", save(0)).await.is_err(),
        "a stale version"
    );
    let described = mcp
        .call("describe_portal", json!({ "org": "acme" }))
        .await
        .unwrap();
    assert_eq!(
        described["modules"][0]["fields"][1]["options"],
        json!(["event", "other", "walk-in"])
    );
    assert!(
        mcp.call("describe_portal", json!({ "org": "nobody" }))
            .await
            .is_err()
    );
    h.drop().await;
}
