//! Onboarding and exit checklists (see `checklists.rs` and `tests.rs`).

use crate::tests::{ORG, World, world_with};
use axum::http::{Method, StatusCode};
use futures::TryStreamExt;
use mongodb::bson::{Document, doc};
use portal_engine::events::{Envelope, OUTBOX};
use serde_json::{Value, json};

const OK: StatusCode = StatusCode::OK;
const MADE: StatusCode = StatusCode::CREATED;
const ASHA: &str = "asha@acme.com";

impl World {
    async fn lists(&self) -> Value {
        self.get("/checklists").await
    }

    async fn tick(&self, id: &str, key: &str, done: bool) -> (StatusCode, Value) {
        let path = format!("/checklists/{id}/steps/{key}");
        let body = Some(json!({ "done": done, "note": " Seen " }));
        self.call(&self.hr, Method::PUT, &path, body).await
    }

    async fn template(&self, purpose: &str, steps: Value) -> String {
        let body = json!({ "name": format!("Our {purpose}"), "purpose": purpose, "auto": true, "steps": steps });
        let (s, v) = self.post("/checklist-templates", body).await;
        assert_eq!(s, MADE, "{v}");
        v["id"].as_str().unwrap().to_owned()
    }

    /// A tick of Asha on the Employee portal.
    async fn ticked_there(&self, list: &str, key: &str, done: bool, changed: &str) {
        let tick = json!({ "key": key, "done": done }).to_string();
        let data = json!({ "id": "e1", "title": "Our list", "source": format!("hr.checklists:{list}"),
            "changed": [changed], "values": { "tick": tick } });
        let kind = "employee.checklists.updated";
        let ev = Envelope::new(kind, "employee", ORG, ASHA, 0, data);
        self.h.send(ev).await;
    }

    /// What the Employee portal heard about checklists.
    async fn told(&self) -> Vec<String> {
        let rows = self.h.records.db.collection::<Document>(OUTBOX);
        let all: Vec<Document> = rows
            .find(doc! {})
            .await
            .unwrap()
            .try_collect()
            .await
            .unwrap();
        let text = all.iter().map(|d| format!("{d:?}"));
        text.filter(|t| t.contains("hr.checklists.")).collect()
    }
}

fn steps() -> Value {
    json!([{ "label": "Contract", "owner": "hr", "days": -1 }, { "label": "Read the handbook", "owner": "employee", "days": 2 }])
}

#[tokio::test]
async fn a_joiner_gets_the_checklist_that_starts_by_itself() {
    let w = world_with(true).await;
    let first = w.lists().await;
    let two = first["templates"].as_array().unwrap().len();
    assert_eq!(two, 2, "two to start from: {first}");
    let t = w.template("joining", steps()).await;
    let asha = w.hire("Asha Rao", ASHA, false).await;
    let all = w.lists().await;
    assert_eq!(all["checklists"].as_array().unwrap().len(), 1);
    let list = &all["checklists"][0];
    assert_eq!(list["employeeId"], json!(asha));
    assert_eq!(list["baseDate"], "2024-01-01");
    assert_eq!(list["steps"][0]["due"], "2023-12-31");
    assert_eq!(list["steps"][1]["due"], "2024-01-03");
    assert_eq!(list["late"], 2);
    let id = list["id"].as_str().unwrap().to_owned();
    // One open checklist of a kind for each person.
    let again = json!({ "employeeId": asha, "templateId": t });
    let (s, v) = w.post("/checklists", again.clone()).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");

    let (s, v) = w.tick(&id, "s1", true).await;
    assert_eq!(s, OK, "{v}");
    assert_eq!(v["done"], 1);
    assert_eq!(v["steps"][0]["by"], "hr@acme.com");
    assert_eq!(v["steps"][0]["note"], "Seen");
    let (s, _) = w.tick(&id, "s9", true).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    // She ticks hers on the Employee portal, and twice is once. HR's step is not hers to change; an event without a
    // tick and one for a checklist that is gone change nothing.
    w.ticked_there(&id, "s2", true, "tickedAt").await;
    w.ticked_there(&id, "s2", true, "tickedAt").await;
    w.ticked_there(&id, "s1", false, "tickedAt").await;
    w.ticked_there(&id, "s2", false, "items").await;
    w.ticked_there("gone", "s2", true, "tickedAt").await;
    let v = w.get(&format!("/checklists/{id}")).await;
    assert_eq!(v["status"], "done", "{v}");
    assert_eq!(v["steps"][1]["by"], ASHA);
    let told = w.told().await;
    assert_eq!(told.len(), 3, "started, and one for each tick: {told:?}");
    // Finished: a new one may start.
    let (s, v) = w.post("/checklists", again).await;
    assert_eq!(s, MADE, "{v}");
    w.h.drop().await;
}

#[tokio::test]
async fn an_exit_is_not_finished_while_equipment_is_out() {
    let w = world_with(true).await;
    let give_back = json!([{ "label": "Return the laptop", "owner": "employee", "days": 0 }]);
    let t = w.template("leaving", give_back).await;
    let asha = w.hire("Asha Rao", ASHA, false).await;
    let start = json!({ "employeeId": asha, "templateId": t });
    let (s, v) = w.post("/checklists", start).await;
    assert_eq!(s, StatusCode::CONFLICT, "no last day yet: {v}");
    let laptop = json!({ "title": "Laptop 14", "employee": ASHA, "area": "equipment" });
    let laptop = w.made("documents", laptop).await;
    let exit =
        json!({ "exitType": "resignation", "exitDate": "2999-01-31", "eligibleForRehire": true });
    let path = format!("/employees/{asha}/exit");
    let (s, v) = w.post(&path, exit).await;
    assert_eq!(s, OK, "{v}");
    let list = w.lists().await["checklists"][0].clone();
    assert_eq!(list["steps"][0]["due"], "2999-01-31", "{list}");
    let id = list["id"].as_str().unwrap().to_owned();
    let (s, v) = w.tick(&id, "s1", true).await;
    assert_eq!(s, StatusCode::CONFLICT);
    assert!(v["error"].as_str().unwrap().contains("Laptop 14"), "{v}");
    // The same from the Employee portal: the checklist is told again as it is.
    let before = w.told().await.len();
    w.ticked_there(&id, "s1", true, "tickedAt").await;
    assert_eq!(w.told().await.len(), before + 1);
    let seen = w.get(&format!("/checklists/{id}")).await;
    assert_eq!(seen["status"], "open");
    assert_eq!(seen["held"][0]["title"], "Laptop 14");

    let day = crate::store::today(&w.h.records, ORG).await;
    let (s, v) = w
        .change("documents", &laptop, json!({ "returnedOn": day }))
        .await;
    assert_eq!(s, OK, "{v}");
    let (s, v) = w.tick(&id, "s1", true).await;
    assert_eq!(s, OK, "{v}");
    assert_eq!(v["status"], "done");
    let (_, v) = w.tick(&id, "s1", false).await;
    assert_eq!(v["status"], "open");
    assert!(v["steps"][0]["by"].is_null());

    // The exit is called off: its open checklist goes too.
    let cancel = json!({ "reason": "Stays" });
    let (s, v) = w.post(&format!("{path}/cancel"), cancel).await;
    assert_eq!(s, OK, "{v}");
    assert_eq!(w.lists().await["checklists"], json!([]));
    w.h.drop().await;
}

#[tokio::test]
async fn templates_are_checked_changed_and_stay_removed() {
    let w = world_with(false).await;
    assert_eq!(w.lists().await["checklists"], json!([]));
    let wrong = StatusCode::UNPROCESSABLE_ENTITY;
    let bad = json!({ "name": " ", "purpose": "party", "steps": [{ "label": "", "owner": "cat", "days": 999 }] });
    let (s, v) = w.post("/checklist-templates", bad).await;
    assert_eq!(s, wrong);
    for key in [
        "name",
        "purpose",
        "steps.0.label",
        "steps.0.owner",
        "steps.0.days",
    ] {
        assert!(v["fields"][key].is_string(), "{key}: {v}");
    }
    let bare = json!({ "name": "A", "purpose": "joining", "steps": [] });
    let (s, v) = w.post("/checklist-templates", bare).await;
    assert_eq!(s, wrong);
    assert!(v["fields"]["steps"].is_string());
    let id = w.template("joining", steps()).await;
    let path = format!("/checklist-templates/{id}");
    let badge = json!([{ "label": "Badge", "owner": "it", "days": 0 }]);
    let new = json!({ "name": "Interns", "purpose": "joining", "auto": false, "steps": badge });
    let (s, v) = w.call(&w.hr, Method::PUT, &path, Some(new.clone())).await;
    assert_eq!(s, OK, "{v}");
    assert_eq!(v["name"], "Interns");
    assert_eq!(v["auto"], false);
    for path in [path, format!("/checklist-templates/{ORG}.joining")] {
        let (s, _) = w.call(&w.hr, Method::DELETE, &path, None).await;
        assert_eq!(s, OK);
        let (s, _) = w.call(&w.hr, Method::DELETE, &path, None).await;
        assert_eq!(s, StatusCode::NOT_FOUND);
        let (s, _) = w.call(&w.hr, Method::PUT, &path, Some(new.clone())).await;
        assert_eq!(s, StatusCode::NOT_FOUND);
    }
    assert_eq!(w.lists().await["templates"].as_array().unwrap().len(), 1);
    let (s, _) = w.call(&w.member, Method::GET, "/checklists", None).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    w.h.drop().await;
}

#[tokio::test]
async fn the_tools_do_what_the_pages_do() {
    let w = world_with(false).await;
    let asha = w.hire("Asha Rao", ASHA, false).await;
    let mut mcp = w.h.mcp_as(ORG, "hr@acme.com", true).await;
    let why = "HR asked for it";
    let hello = json!([{ "label": "Say hello", "owner": "hr", "days": 0 }]);
    let t = json!({ "name": "Short", "purpose": "joining", "reason": why, "steps": hello });
    let t = mcp.call("save_checklist_template", t).await.unwrap();
    let start = json!({ "employee_id": asha, "template_id": t["id"], "reason": why });
    let list = mcp.call("start_checklist", start).await.unwrap();
    let tick = json!({ "checklist_id": list["id"], "step": "s1", "done": true, "reason": why });
    let ticked = mcp.call("tick_checklist_step", tick).await.unwrap();
    assert_eq!(ticked["status"], "done");
    let all = mcp.call("list_checklists", json!({})).await.unwrap();
    assert_eq!(all["checklists"][0]["title"], "Short");
    let day = crate::store::today(&w.h.records, ORG).await;
    let mark = json!({ "employees": [ASHA], "day": day, "status": "present", "reason": why });
    let marked = mcp.call("mark_attendance", mark).await.unwrap();
    assert_eq!(marked["marked"], 1);
    let month = mcp.call("get_attendance_month", json!({})).await.unwrap();
    let today = &month["rows"][0]["marks"][day.as_str()];
    assert_eq!(today["status"], "present");
    for (tool, key, id) in [
        ("delete_checklist", "checklist_id", &list["id"]),
        ("delete_checklist_template", "template_id", &t["id"]),
    ] {
        let mut args = json!({ key: id, "reason": why });
        let asked = mcp.call(tool, args.clone()).await;
        assert!(asked.is_err(), "{tool} asks first");
        args["confirm"] = json!(true);
        mcp.call(tool, args).await.unwrap();
    }
    w.h.drop().await;
}
