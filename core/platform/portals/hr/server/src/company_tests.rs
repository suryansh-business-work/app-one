//! Company setup, work arrangements, places and leave terms on the HR desk (see `tests.rs`).

use crate::tests::{ORG, World, world, world_with};
use axum::http::{Method, StatusCode};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use portal_engine::events::Envelope;
use serde_json::{Value, json};

const OK: StatusCode = StatusCode::OK;
const MADE: StatusCode = StatusCode::CREATED;
const WRONG: StatusCode = StatusCode::UNPROCESSABLE_ENTITY;
const CONFLICT: StatusCode = StatusCode::CONFLICT;
const ASHA: &str = "asha@acme.com";

/// `values` with `more` on top.
pub fn with(mut values: Value, more: &Value) -> Value {
    let extra = more.as_object().unwrap().clone();
    values.as_object_mut().unwrap().extend(extra);
    values
}

impl World {
    pub async fn put(&self, path: &str, body: Value) -> (StatusCode, Value) {
        self.call(&self.hr, Method::PUT, path, Some(body)).await
    }

    async fn remove(&self, path: &str) -> (StatusCode, Value) {
        self.call(&self.hr, Method::DELETE, path, None).await
    }

    /// An entry of a setup list; its id.
    pub async fn entry(&self, list: &str, name: &str, values: Value) -> String {
        let body = json!({ "name": name, "values": values });
        let (s, v) = self.post(&format!("/setup/{list}"), body).await;
        assert_eq!(s, MADE, "{v}");
        v["id"].as_str().unwrap().to_owned()
    }

    pub async fn named(&self, list: &str, name: &str) -> Value {
        let all = self.get("/setup").await;
        let rows = all["lists"][list].as_array().unwrap();
        rows.iter().find(|r| r["name"] == name).cloned().unwrap()
    }

    async fn details(&self, id: &str, body: Value) -> Value {
        let (s, v) = self.put(&format!("/employees/{id}/details"), body).await;
        assert_eq!(s, OK, "{v}");
        v
    }

    /// What the last event of a kind said about someone.
    pub async fn last(&self, kind: &str, email: &str) -> Value {
        let all = self.h.told(kind).await;
        let found = all.into_iter().rfind(|v| v["employee"] == email);
        found.unwrap_or_default()
    }

    async fn balance(&self, id: &str, code: &str) -> Value {
        let p = self.get(&format!("/employees/{id}/profile")).await;
        let all = p["balances"]["balances"].as_array().unwrap();
        let found = all.iter().find(|b| b["code"] == code);
        found.cloned().unwrap_or(Value::Null)
    }

    /// Every body is refused with a message on its field.
    pub async fn wrong(&self, path: &str, cases: Vec<(Value, &str)>) {
        for (body, field) in cases {
            let (s, v) = self.post(path, body).await;
            assert_eq!(s, WRONG, "{field}: {v}");
            assert!(v["fields"][field].is_string(), "{field}: {v}");
        }
    }
}

fn photo(bytes: usize) -> String {
    let mut picture = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
    picture.resize(bytes, 1);
    format!("data:image/png;base64,{}", STANDARD.encode(picture))
}

#[tokio::test]
async fn departments_positions_and_teams_are_kept_as_lists() {
    let w = world_with(true).await;
    let asha = w.hire("Asha Rao", ASHA, false).await;
    let job = json!({ "jobTitle": "Engineer", "employmentType": "full-time", "department": "Tech", "location": "Pune",
        "effectiveDate": "2025-01-01", "reason": "transfer" });
    let (s, v) = w.post(&format!("/employees/{asha}/job"), job).await;
    assert_eq!(s, OK, "{v}");
    // A name that only the employee record knows becomes an entry.
    let tech = w.named("department", "Tech").await;
    assert_eq!(tech["people"], 1);
    let id = tech["id"].as_str().unwrap();
    let path = format!("/setup/department/{id}");
    let values = json!({ "code": "TEC", "head": asha, "description": "Builds it" });
    let changed = json!({ "name": "Technology", "version": tech["version"], "values": values });
    let (s, v) = w.put(&path, changed.clone()).await;
    assert_eq!(s, OK, "{v}");
    let on_record = w.values("employees", &asha).await;
    assert_eq!(on_record["department"], "Technology");
    let (s, _) = w.put(&path, changed).await;
    assert_eq!(s, CONFLICT, "someone changed it in between");
    let settings = w.get("/settings").await;
    let kept = &settings["settings"]["values"]["departments"];
    assert_eq!(kept, &json!(["Technology"]));

    let pay = json!({ "level": 5, "minPay": 1000, "maxPay": 2000.505 });
    let grade = w.entry("grade", "G5", pay).await;
    let lead =
        json!({ "department": id, "grade": grade, "headcount": 3, "employmentType": "full-time" });
    let position = w.entry("position", "Lead", lead).await;
    let platform = json!({ "department": id, "lead": asha });
    let team = w.entry("team", "Platform", platform).await;
    assert_eq!(w.named("grade", "G5").await["values"]["maxPay"], 2000.51);

    // What people or other entries use stays.
    for (path, why) in [
        (path.clone(), "1 person"),
        (format!("/setup/grade/{grade}"), "a position or team"),
    ] {
        let (s, v) = w.remove(&path).await;
        assert_eq!(s, CONFLICT);
        assert!(v["error"].as_str().unwrap().contains(why), "{v}");
    }
    let work = json!({ "position": position, "team": team, "grade": grade });
    let d = w.details(&asha, work).await;
    let names = json!({ "position": "Lead", "team": "Platform", "grade": "G5", "shift": "" });
    assert_eq!(d["names"], names);
    let core = json!({ "name": "Core", "values": {} });
    let (s, _) = w.put(&format!("/setup/team/{team}"), core).await;
    assert_eq!(s, OK);
    let told = w.last("hr.people-details.updated", ASHA).await;
    assert_eq!(told["team"], "Core");
    let found = w.get("/employees?team=Core").await;
    assert_eq!(
        (&found["total"], &found["teams"]),
        (&json!(1), &json!(["Core"]))
    );
    assert_eq!(found["items"][0]["team"], "Core");

    let spare = w.entry("team", "Spare", json!({})).await;
    let (s, _) = w.remove(&format!("/setup/team/{spare}")).await;
    assert_eq!(s, OK);
    let delhi = json!({ "timeZone": "Asia/Kolkata", "country": "in", "city": "Delhi" });
    let office = w.entry("location", "Delhi", delhi).await;
    let (s, _) = w.remove(&format!("/setup/location/{office}")).await;
    assert_eq!(s, OK);
    let settings = w.get("/settings").await;
    let kept = &settings["settings"]["values"]["locations"];
    assert_eq!(kept, &json!(["Pune"]));
    w.h.drop().await;
}

#[tokio::test]
async fn setup_entries_are_checked_and_only_the_desk_has_them() {
    let w = world().await;
    let shift = |starts: &str, ends: &str| json!({ "starts": starts, "ends": ends });
    for (list, name, values, field) in [
        ("team", "", json!({}), "name"),
        ("team", "A", json!({ "lead": "nobody" }), "lead"),
        (
            "team",
            "A",
            json!({ "description": "x".repeat(501) }),
            "description",
        ),
        ("position", "A", json!({}), "department"),
        (
            "position",
            "A",
            json!({ "department": "none" }),
            "department",
        ),
        (
            "position",
            "A",
            json!({ "employmentType": "none" }),
            "employmentType",
        ),
        ("position", "A", json!({ "headcount": 1.5 }), "headcount"),
        ("grade", "A", json!({ "level": "x" }), "level"),
        ("grade", "A", json!({ "minPay": -1 }), "minPay"),
        ("grade", "A", json!({ "minPay": 2, "maxPay": 1 }), "maxPay"),
        ("shift", "A", shift("9", "18:00"), "starts"),
        ("shift", "A", shift("09:00", "09:00"), "ends"),
        (
            "location",
            "A",
            json!({ "timeZone": "Mars/One" }),
            "timeZone",
        ),
        (
            "leave-terms",
            "",
            json!({ "annualQuota": 2.2 }),
            "annualQuota",
        ),
    ] {
        let body = json!({ "name": name, "values": values });
        w.wrong(&format!("/setup/{list}"), vec![(body, field)])
            .await;
    }
    w.entry("shift", "Day", shift("09:00", "18:00")).await;
    let again = json!({ "name": "day", "values": shift("10:00", "19:00") });
    w.wrong("/setup/shift", vec![(again, "name")]).await;
    let a = json!({ "name": "A" });
    let (s, _) = w.post("/setup/planets", a.clone()).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (s, _) = w.put("/setup/team/nope", a.clone()).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (s, _) = w.remove("/setup/team/nope").await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (s, _) = w.post("/setup/employment-type", a).await;
    assert_eq!(s, CONFLICT, "its list is on the Lists page");
    for path in [
        "/setup",
        "/exits",
        "/notices",
        "/reporting",
        "/payroll/plan?month=2024-03",
    ] {
        let (s, _) = w.call(&w.member, Method::GET, path, None).await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{path}");
    }
    w.h.drop().await;
}

#[tokio::test]
async fn how_someone_works_is_checked() {
    let w = world().await;
    let asha = w.hire("Asha Rao", ASHA, false).await;
    let path = format!("/employees/{asha}/details");
    let link = |label: &str, url: &str| json!({ "label": label, "url": url });
    for (body, field) in [
        (json!({ "shift": "none" }), "shift"),
        (json!({ "workTime": "some" }), "workTime"),
        (json!({ "workFrom": "moon" }), "workFrom"),
        (json!({ "hoursPerDay": 25 }), "hoursPerDay"),
        (json!({ "workDays": ["someday"] }), "workDays"),
        (json!({ "country": "XX" }), "country"),
        (json!({ "workNote": "x".repeat(301) }), "workNote"),
        (json!({ "bio": "x".repeat(601) }), "bio"),
        (
            json!({ "links": [link("", "https://a.co")] }),
            "links.0.label",
        ),
        (json!({ "links": [link("A", "ftp://a")] }), "links.0.url"),
        (
            json!({ "links": vec![link("A", "https://a.co"); 9] }),
            "links",
        ),
        (json!({ "photo": "data:text/plain;base64,aGk=" }), "photo"),
        (json!({ "photo": photo(101 * 1024) }), "photo"),
    ] {
        let (s, v) = w.put(&path, body).await;
        assert_eq!(s, WRONG, "{field}: {v}");
        assert!(v["fields"][field].is_string(), "{field}: {v}");
    }
    let (s, _) = w.put(&path, json!({ "workDays": 4 })).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    for key in ["hoursPerDay", "runFromDay"] {
        let body = json!({ "values": { key: 40 } });
        let (s, v) = w.put("/settings", body).await;
        assert_eq!((s, v["fields"][key].is_string()), (WRONG, true), "{v}");
    }
    w.h.drop().await;
}

#[tokio::test]
async fn how_someone_works_decides_their_hours_and_days_off() {
    let w = world_with(true).await;
    let asha = w.hire("Asha Rao", ASHA, false).await;
    let ravi = w.hire("Ravi Shah", "ravi@acme.com", false).await;
    w.settings(json!({ "country": "in", "hoursPerDay": 8 }))
        .await;
    let usual = w.last("hr.work-arrangements.updated", ASHA).await;
    assert_eq!(
        (&usual["targetMinutes"], &usual["days"]),
        (&json!(480.0), &json!([]))
    );
    let early = json!({ "starts": "06:00", "ends": "14:00" });
    let shift = w.entry("shift", "Early", early).await;
    let part = json!({ "shift": shift, "workTime": "part", "workFrom": "hybrid", "workNote": " Mondays at home ",
        "hoursPerDay": 5.5, "workDays": ["wed", "mon", "tue", "mon"], "country": "gb", "region": "Scotland", "version": 0 });
    let d = w.details(&asha, part).await;
    assert_eq!(d["workDays"], json!(["mon", "tue", "wed"]));
    assert_eq!(d["workNote"], "Mondays at home");
    let told = w.last("hr.work-arrangements.updated", ASHA).await;
    assert_eq!(told["targetMinutes"], 330.0);
    assert_eq!(told["days"], json!(["mon", "tue", "wed"]));
    let about = w.last("hr.people-details.updated", ASHA).await;
    assert_eq!(
        (&about["shiftStarts"], &about["country"]),
        (&json!("06:00"), &json!("gb"))
    );
    let stale = json!({ "version": 0, "city": "Leeds" });
    let (s, _) = w.put(&format!("/employees/{asha}/details"), stale).await;
    assert_eq!(s, CONFLICT, "read before the last change");

    // Friday 2 January 2026 is free in India, Monday 5 January only in Scotland.
    let india = json!({ "name": "New year rest", "date": "2026-01-02", "countries": ["in"] });
    let scotland = json!({ "name": "Northern rest", "date": "2026-01-05", "countries": ["gb"], "regions": ["scotland"] });
    w.made("holidays", india).await;
    w.made("holidays", scotland).await;
    let month = w.get("/attendance?month=2026-01").await;
    let rows = month["rows"].as_array().unwrap();
    let is_off = |who: &str, day: &str| {
        let row = rows.iter().find(|r| r["email"] == who).unwrap();
        row["off"].as_array().unwrap().contains(&json!(day))
    };
    for (day, asha_off, ravi_off) in [
        ("2026-01-01", true, false),
        ("2026-01-02", true, true),
        ("2026-01-03", true, true),
        ("2026-01-05", true, false),
        ("2026-01-06", false, false),
    ] {
        let off = (is_off(ASHA, day), is_off("ravi@acme.com", day));
        assert_eq!(off, (asha_off, ravi_off), "{day}");
    }
    let path = format!("/employees/{ravi}/photo");
    let (s, _) = w.call(&w.hr, Method::GET, &path, None).await;
    assert_eq!(s, StatusCode::NOT_FOUND);

    // Another office: the tracker learns its time zone.
    let pune = json!({ "timeZone": "Asia/Kolkata" });
    w.entry("location", "Pune", pune).await;
    let job = json!({ "jobTitle": "Engineer", "employmentType": "full-time", "location": "Pune",
        "effectiveDate": "2025-01-01", "reason": "transfer" });
    let (s, v) = w.post(&format!("/employees/{asha}/job"), job).await;
    assert_eq!(s, OK, "{v}");
    let told = w.last("hr.work-arrangements.updated", ASHA).await;
    assert_eq!(told["timeZone"], "Asia/Kolkata");
    w.h.drop().await;
}

#[tokio::test]
async fn holidays_say_what_they_are_and_where() {
    let w = world().await;
    let rest = |more: Value| with(json!({ "name": "Rest day", "date": "2026-05-01" }), &more);
    let goa = rest(json!({ "regions": ["Goa"] }));
    let (s, v) = w.make(&w.hr, "holidays", goa).await;
    assert_eq!(s, WRONG);
    assert!(v["fields"]["countries"].is_string(), "{v}");
    let id = w.made("holidays", rest(json!({ "optional": true }))).await;
    assert_eq!(w.values("holidays", &id).await["kind"], "optional");
    for (change, kind, optional) in [
        (json!({ "kind": "public" }), "public", false),
        (json!({ "kind": "restricted" }), "restricted", true),
        (json!({ "optional": false }), "public", false),
    ] {
        let (s, v) = w.change("holidays", &id, change).await;
        assert_eq!(s, OK, "{v}");
        let now = w.values("holidays", &id).await;
        assert_eq!(
            (&now["kind"], &now["optional"]),
            (&json!(kind), &json!(optional))
        );
    }
    // Two on one day, in two places.
    let other = json!({ "name": "Other rest day", "date": "2026-05-01", "countries": ["gb"] });
    w.made("holidays", other).await;
    w.h.drop().await;
}

#[tokio::test]
async fn leave_terms_of_a_country_count_for_the_people_there() {
    let w = world_with(true).await;
    w.leave_type("casual", true, 12).await;
    w.leave_type("sick", true, 6).await;
    let asha = w.hire("Asha Rao", ASHA, false).await;
    assert_eq!(w.balance(&asha, "casual").await["granted"], 12.0);
    let terms = |leave: &str, offered: bool, quota: f64| json!({ "leaveType": leave, "country": "gb", "offered": offered, "annualQuota": quota, "carryForwardMax": 0 });
    let casual = w
        .entry("leave-terms", "", terms("casual", true, 20.0))
        .await;
    w.entry("leave-terms", "", terms("sick", false, 0.0)).await;
    let twice = json!({ "values": terms("casual", true, 1.0) });
    w.wrong("/setup/leave-terms", vec![(twice, "country")])
        .await;
    let here = w.balance(&asha, "casual").await;
    assert_eq!(here["granted"], 12.0, "she does not work there");
    w.details(&asha, json!({ "country": "gb" })).await;
    assert_eq!(w.balance(&asha, "casual").await["granted"], 20.0);
    assert_eq!(w.balance(&asha, "sick").await, Value::Null);
    let told = w.last("hr.people-details.updated", ASHA).await;
    assert_eq!(told["leaveNotOffered"], json!(["sick"]));
    let path = format!("/setup/leave-terms/{casual}");
    let more = json!({ "values": terms("casual", true, 25.0) });
    let (s, _) = w.put(&path, more).await;
    assert_eq!(s, OK);
    assert_eq!(w.balance(&asha, "casual").await["granted"], 25.0);
    let (s, _) = w.remove(&path).await;
    assert_eq!(s, OK);
    assert_eq!(w.balance(&asha, "casual").await["granted"], 12.0);
    w.h.drop().await;
}

#[tokio::test]
async fn a_photo_and_links_come_from_the_desk_or_the_person() {
    let w = world_with(true).await;
    let asha = w.hire("Asha Rao", ASHA, false).await;
    let links = json!([{ "label": " Site ", "url": "https://asha.example" }]);
    let about = json!({ "photo": photo(64), "links": links, "bio": " Builds things " });
    let d = w.details(&asha, about).await;
    assert_eq!(
        (&d["bio"], &d["links"][0]["label"]),
        (&json!("Builds things"), &json!("Site"))
    );
    assert_eq!(d["photo"], d["version"]);
    let path = format!("/employees/{asha}/photo");
    let (s, _) = w.call(&w.hr, Method::GET, &path, None).await;
    assert_eq!(s, OK);
    let (s, _) = w.call(&w.member, Method::GET, &path, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let lines = w.get("/reporting").await;
    assert_eq!(lines["people"][0]["photo"], d["photo"]);

    let from_employee = |who: &str, more: Value| {
        let values = with(json!({ "employee": who }), &more);
        let data = json!({ "id": "x", "title": "Asha", "changed": ["bio"], "values": values });
        Envelope::new("employee.about-me.updated", "employee", ORG, who, 0, data)
    };
    let tea = json!({ "bio": "Likes tea", "photo": "", "grade": "boss" });
    w.h.send(from_employee(ASHA, tea)).await;
    let path = format!("/employees/{asha}/details");
    let d = w.get(&path).await;
    assert_eq!(
        (&d["bio"], &d["photo"], &d["grade"]),
        (&json!("Likes tea"), &Value::Null, &json!(""))
    );
    // What is not valid, and someone unknown, change nothing and do not come back.
    let long = json!({ "bio": "x".repeat(700) });
    w.h.send(from_employee(ASHA, long)).await;
    w.h.send(from_employee("who@acme.com", json!({ "bio": "Hello" })))
        .await;
    assert_eq!(w.get(&path).await["version"], d["version"]);
    let p = w.get(&format!("/employees/{asha}/profile")).await;
    assert_eq!(p["details"]["bio"], "Likes tea");
    let said = p["history"].to_string();
    assert!(said.contains("Photo, bio or links changed"), "{said}");
    w.h.drop().await;
}
