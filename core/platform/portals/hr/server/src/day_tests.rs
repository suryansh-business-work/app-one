//! The organization's own day, and what the events of Admin and the Employee portal change (see `tests.rs`).

use crate::store::today;
use crate::tests::{ORG, World, world};
use axum::http::{Method, StatusCode};
use portal_engine::events::Envelope;
use serde_json::{Value, json};

/// Their days never overlap: 26 hours apart.
const EARLIEST: &str = "Pacific/Kiritimati";
const LATEST: &str = "Etc/GMT+12";

impl World {
    async fn admin_set(&self, kind: &str, zone: &str, changed: Value) {
        let data = json!({ "id": "app", "title": "App settings", "changed": changed,
            "values": { "key": "default", "timeZone": zone, "currency": "INR" } });
        let ev = Envelope::new(kind, "admin", ORG, "olga@acme.com", 0, data);
        self.h.send(ev).await;
    }

    async fn zone(&self) -> Value {
        self.get("/settings").await["settings"]["values"]["timeZone"].clone()
    }
}

#[tokio::test]
async fn the_day_is_the_organizations_and_follows_admin_until_hr_chooses() {
    let w = world().await;
    assert_eq!(today(&w.h.records, ORG).await, crate::rules::today());
    w.admin_set("admin.app-settings.created", EARLIEST, Value::Null)
        .await;
    assert_eq!(w.zone().await, EARLIEST);
    let early = today(&w.h.records, ORG).await;
    w.settings(json!({ "timeZone": LATEST })).await;
    let late = today(&w.h.records, ORG).await;
    assert!(late < early, "{late} {early}");

    // Someone who joins on the later day has not joined yet where the day is still the earlier one.
    let job = json!({ "name": "Asha Rao", "email": "asha@acme.com", "jobTitle": "Engineer", "employmentType": "full-time",
        "joinDate": early, "compensation": { "effectiveFrom": early, "reason": "hire", "currency": "INR",
            "lines": [{ "label": "Basic", "kind": "earning", "amount": 100 }] } });
    let (s, v) = w.post("/hire", job).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["employee"]["values"]["status"], "onboarding");

    // Another change in Admin leaves HR's zone; a new zone there replaces it; a zone nobody knows does not.
    let updated = "admin.app-settings.updated";
    w.admin_set(updated, EARLIEST, json!(["currency"])).await;
    assert_eq!(w.zone().await, LATEST);
    w.admin_set(updated, "Nowhere/Land", json!(["timeZone"]))
        .await;
    assert_eq!(w.zone().await, LATEST);
    w.admin_set(updated, "Asia/Kolkata", json!(["timeZone"]))
        .await;
    assert_eq!(w.zone().await, "Asia/Kolkata");
    w.admin_set(updated, "", json!(["timeZone"])).await;
    assert_eq!(w.zone().await, "Asia/Kolkata");

    for (key, bad) in [
        ("timeZone", json!("Nowhere/Land")),
        ("timeZone", json!("$values.name")),
        ("targetRemindBefore", json!(40)),
        ("targetRemindAfter", json!(-1)),
    ] {
        let body = Some(json!({ "values": { key: bad } }));
        let (s, v) = w.call(&w.hr, Method::PUT, "/settings", body).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{key}");
        assert!(v["fields"][key].is_string(), "{v}");
    }
    // Without one of its own, HR's day is the one of Admin's settings.
    w.settings(json!({ "timeZone": LATEST })).await;
    w.admin_set(updated, EARLIEST, json!(["currency"])).await;
    assert_eq!(today(&w.h.records, ORG).await, late);
    w.settings(json!({ "timeZone": "" })).await;
    assert_eq!(today(&w.h.records, ORG).await, early);
    w.h.drop().await;
}

#[tokio::test]
async fn contact_details_changed_by_the_employee_reach_the_record_and_its_history() {
    let w = world().await;
    let asha = w.hire("Asha Rao", "asha@acme.com", false).await;
    let sent = |source: Value, phone: &str, changed: Value| {
        let data = json!({ "id": "p1", "title": "Asha Rao", "source": source, "changed": changed,
            "values": { "email": "asha@acme.com", "phone": phone, "address": "12 Lake Road", "jobTitle": "Boss" } });
        Envelope::new(
            "employee.profiles.updated",
            "employee",
            ORG,
            "asha@acme.com",
            0,
            data,
        )
    };
    let own = json!(format!("hr.employees:{asha}"));
    let contact = json!(["phone", "contactUpdatedAt"]);
    // Not a contact change, not from HR's record, or a record HR does not have: nothing happens.
    w.h.send(sent(own.clone(), "111", json!(["leaveBalances"])))
        .await;
    w.h.send(sent(Value::Null, "111", contact.clone())).await;
    w.h.send(sent(json!("hr.employees:nobody"), "111", contact.clone()))
        .await;
    assert!(w.values("employees", &asha).await["phone"].is_null());

    w.h.send(sent(own.clone(), "+91 98000 00000", contact.clone()))
        .await;
    let now = w.values("employees", &asha).await;
    assert_eq!(now["phone"], "+91 98000 00000");
    assert_eq!(now["jobTitle"], "Engineer", "only contact details");
    let path = format!("/employees/{asha}/profile");
    let history = w.get(&path).await["history"].clone();
    let entry = &history[0];
    assert_eq!(entry["values"]["kind"], "contact-updated");
    assert_eq!(entry["createdBy"], "asha@acme.com");
    let details = entry["values"]["details"].as_str().unwrap();
    assert!(
        details.contains("Lake Road") && details.contains("Phone"),
        "{details}"
    );
    // The same details again are no change.
    w.h.send(sent(own, "+91 98000 00000", contact)).await;
    assert_eq!(
        w.get(&path).await["history"].as_array().unwrap().len(),
        history.as_array().unwrap().len()
    );
    w.h.drop().await;
}

#[tokio::test]
async fn pay_names_its_employee_and_older_pay_is_named_by_the_schedule() {
    use portal_engine::records::Actor;
    let w = world().await;
    let asha = w.hire("Asha Rao", "asha@acme.com", true).await;
    let pay = async || {
        w.h.records
            .all(ORG, "compensation", &serde_json::Map::new())
            .await
            .unwrap()
            .into_iter()
            .find(|c| c.values["employee"] == asha.as_str())
            .unwrap()
    };
    let rec = pay().await;
    assert_eq!(rec.values["employeeEmail"], "asha@acme.com");
    // As an earlier version left it.
    let mut old = rec.values.clone();
    old.remove("employeeEmail");
    let by = Actor::person("hr@acme.com");
    w.h.records
        .update(ORG, "compensation", &rec.id, &old, rec.version, &by)
        .await
        .unwrap();
    w.h.run_schedules().await;
    let named = pay().await;
    assert_eq!(named.values["employeeEmail"], "asha@acme.com");
    w.h.run_schedules().await;
    assert_eq!(pay().await.version, named.version, "only once");
    w.h.drop().await;
}
