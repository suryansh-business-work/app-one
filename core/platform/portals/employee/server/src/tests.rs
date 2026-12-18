//! The Employee API end to end against MongoDB (`TEST_MONGODB_URI`): members sign in with cookies and act only on
//! their own records; HR's records arrive through the module API as the reactions would put them.

use crate::Employee;
use crate::rules::today;
use axum::http::{Method, StatusCode};
use portal_engine::calendar::add_days;
use portal_engine::events::Envelope;
use portal_engine::extension::Extension;
use portal_engine::records::Actor;
use portal_engine::seal::{BANK_TRANSIT_VAR, DEV_KEY, Sealer, bank_transit_place};
use portal_engine::testing::{Harness, member_event, org_event, sso};
use serde_json::{Map, Value, json};
use std::sync::Arc;

const DEFINITION: &str = include_str!("../../portal.json");
const ORG: &str = "acme";

/// The extension with the transit key that the HR portal would hold too.
fn test_employee() -> Employee {
    Employee {
        transit: Sealer::from_base64(DEV_KEY, BANK_TRANSIT_VAR).unwrap(),
    }
}

struct World {
    h: Harness,
    asha: String,
    ravi: String,
    meera: String,
}

impl World {
    async fn call(
        &self,
        who: &str,
        method: Method,
        path: &str,
        body: Option<Value>,
    ) -> (StatusCode, Value) {
        self.h
            .call(method, &format!("/api/o/{ORG}{path}"), body, Some(who))
            .await
    }

    /// A record as a reaction (from HR) would write it.
    async fn seed(&self, module: &str, values: Value) -> String {
        let values: Map<String, Value> = values.as_object().unwrap().clone();
        self.h
            .records
            .create(ORG, module, &values, None, &Actor::person("hr@events"))
            .await
            .unwrap_or_else(|e| panic!("seed {module}: {} {:?}", e.message, e.extra))
            .id
    }
}

/// Asha reports to Meera, Ravi too; Saturdays and Sundays off; casual leave with 2 days left, unpaid leave.
async fn world() -> World {
    let h = Harness::with_ext(DEFINITION, true, false, Some(Arc::new(test_employee()))).await;
    h.send(org_event(ORG, 1, "Acme")).await;
    for (email, role) in [
        ("asha@acme.com", "member"),
        ("ravi@acme.com", "member"),
        ("meera@acme.com", "member"),
    ] {
        h.send(member_event(ORG, email, role, &["employee"], 1))
            .await;
    }
    let w = World {
        h,
        asha: sso("asha@acme.com", false),
        ravi: sso("ravi@acme.com", false),
        meera: sso("meera@acme.com", false),
    };
    // The balances are of the leave year that the tests ask leave in.
    let monday = next_monday();
    let year = &monday[..4];
    let balances = json!({ "year": year.parse::<i64>().unwrap(), "from": format!("{year}-01-01"), "to": format!("{year}-12-31"), "balances": [
        { "code": "casual", "name": "Casual", "paid": true, "granted": 12, "carried": 0, "adjusted": 0, "taken": 10, "pending": 0, "available": 2, "closing": 2 },
        { "code": "unpaid", "name": "Unpaid", "paid": false, "granted": 0, "carried": 0, "adjusted": 0, "taken": 0, "pending": 0, "available": null, "closing": 0 }
    ]});
    w.seed("profiles", json!({ "name": "Asha Rao", "email": "asha@acme.com", "managerEmail": "meera@acme.com", "status": "active",
        "joinDate": "2020-01-01", "ifsc": "HDFC0001234", "bankAccountMasked": "••••9012", "leaveBalances": balances.to_string() })).await;
    w.seed("profiles", json!({ "name": "Ravi Kumar", "email": "ravi@acme.com", "managerEmail": "meera@acme.com", "status": "active", "joinDate": "2020-01-01" })).await;
    w.seed("profiles", json!({ "name": "Meera Iyer", "email": "meera@acme.com", "status": "active", "joinDate": "2020-01-01" })).await;
    w.seed("work-rules", json!({ "name": "default", "weeklyOffDays": ["sat", "sun"], "leaveYearStartMonth": "1", "backdateDays": 30 })).await;
    w.seed("leave-types", json!({ "name": "Casual", "code": "casual", "paid": true, "annualQuota": 12, "allowHalfDay": true, "active": true })).await;
    w.seed("leave-types", json!({ "name": "Unpaid", "code": "unpaid", "paid": false, "annualQuota": 0, "allowHalfDay": false, "active": true })).await;
    w.seed("leave-types", json!({ "name": "Sick", "code": "sick", "paid": true, "annualQuota": 6, "allowHalfDay": true, "active": false })).await;
    w
}

/// The next Monday at least a week away (so the backdate window and weekends never get in the way), in a week that
/// does not run into the next leave year.
fn next_monday() -> String {
    let mut d = add_days(&today(), 7);
    while portal_engine::calendar::weekday(&d) != Some(1) || add_days(&d, 8)[..4] != d[..4] {
        d = add_days(&d, 1);
    }
    d
}

fn leave(start: &str, end: &str, kind: &str) -> Value {
    json!({ "summary": "Family wedding", "leaveType": kind, "startDate": start, "endDate": end })
}

#[tokio::test]
async fn me_answers_the_record_rules_types_and_reports() {
    let w = world().await;
    let (s, me) = w.call(&w.asha, Method::GET, "/me", None).await;
    assert_eq!(s, StatusCode::OK, "{me}");
    assert_eq!(me["profile"]["values"]["name"], "Asha Rao");
    assert_eq!(me["balances"]["balances"][0]["available"], 2);
    assert_eq!(me["rules"]["weeklyOffs"], json!([6, 0]));
    assert_eq!(
        me["leaveTypes"].as_array().unwrap().len(),
        2,
        "the inactive type is left out"
    );
    assert_eq!(me["reports"], 0);
    let (_, boss) = w.call(&w.meera, Method::GET, "/me", None).await;
    assert_eq!(boss["reports"], 2);
    // Someone HR has not added yet.
    w.h.send(member_event(
        ORG,
        "new@acme.com",
        "member",
        &["employee"],
        1,
    ))
    .await;
    let (s, none) = w
        .call(&sso("new@acme.com", false), Method::GET, "/me", None)
        .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(none["profile"], Value::Null);
    // Not a member of the organization.
    let (s, _) = w
        .call(&sso("x@other.com", false), Method::GET, "/me", None)
        .await;
    assert!(
        s == StatusCode::FORBIDDEN || s == StatusCode::NOT_FOUND,
        "{s}"
    );
    w.h.drop().await;
}

#[tokio::test]
async fn contact_details_change_only_on_the_own_record() {
    let w = world().await;
    let (s, bad) = w
        .call(
            &w.asha,
            Method::PUT,
            "/me/contact",
            Some(json!({ "personalEmail": "nope" })),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        bad["fields"]["personalEmail"],
        "Enter a valid personal email"
    );
    let (s, ok) = w
        .call(&w.asha, Method::PUT, "/me/contact", Some(json!({ "phone": "+91 98765 43210", "address": "12 MG Road", "emergencyContact": "Ravi 98765 00000" })))
        .await;
    assert_eq!(s, StatusCode::OK, "{ok}");
    assert_eq!(ok["profile"]["values"]["phone"], "+91 98765 43210");
    assert!(ok["profile"]["values"]["contactUpdatedAt"].is_string());
    let (_, ravi) = w.call(&w.ravi, Method::GET, "/me", None).await;
    assert_eq!(
        ravi["profile"]["values"]["phone"],
        Value::Null,
        "Ravi's record is untouched"
    );
    w.h.send(member_event(
        ORG,
        "new@acme.com",
        "member",
        &["employee"],
        1,
    ))
    .await;
    let (s, none) = w
        .call(
            &sso("new@acme.com", false),
            Method::PUT,
            "/me/contact",
            Some(json!({})),
        )
        .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    assert_eq!(none["error"], "HR has not added your employee record yet");
    w.h.drop().await;
}

#[tokio::test]
async fn leave_is_previewed_applied_checked_and_cancelled() {
    let w = world().await;
    let monday = next_monday();
    let friday = add_days(&monday, 4);
    let sunday = add_days(&monday, 6);
    w.seed("holidays", json!({ "name": "Founders' day", "date": add_days(&monday, 2), "optional": false, "cancelled": false })).await;

    // Monday to Sunday with a holiday on Wednesday: four working days.
    let (s, p) = w
        .call(
            &w.asha,
            Method::POST,
            "/me/leave/preview",
            Some(leave(&monday, &sunday, "unpaid")),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{p}");
    assert_eq!(p["days"], 4.0);
    assert_eq!(p["holidays"][0]["name"], "Founders' day");

    let (s, e) = w
        .call(
            &w.asha,
            Method::POST,
            "/me/leave",
            Some(leave(&friday, &monday, "casual")),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        e["fields"]["endDate"],
        "The last day cannot be before the first day"
    );

    // More casual leave than is left.
    let (s, e) = w
        .call(
            &w.asha,
            Method::POST,
            "/me/leave",
            Some(leave(&monday, &friday, "casual")),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        e["error"],
        "Not enough Casual left: 2 day(s) available, this needs 4"
    );

    let (s, e) = w
        .call(
            &w.asha,
            Method::POST,
            "/me/leave",
            Some(leave(&monday, &monday, "sick")),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(e["error"], "Sick is no longer offered");

    let mut half = leave(&monday, &monday, "unpaid");
    half["halfDay"] = json!("first-half");
    let (s, e) = w.call(&w.asha, Method::POST, "/me/leave", Some(half)).await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(e["error"], "Unpaid cannot be taken as a half day");

    let saturday = add_days(&monday, 5);
    let (s, e) = w
        .call(
            &w.asha,
            Method::POST,
            "/me/leave",
            Some(leave(&saturday, &sunday, "casual")),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        e["error"],
        "Every date you picked is a weekly off or a holiday"
    );

    let long_ago = add_days(&today(), -60);
    let (s, e) = w
        .call(
            &w.asha,
            Method::POST,
            "/me/leave",
            Some(leave(&long_ago, &long_ago, "unpaid")),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(e["error"], "Leave can be asked for at most 30 days back");

    // Two casual days: created for HR with the days counted.
    let tuesday = add_days(&monday, 1);
    let mut body = leave(&monday, &tuesday, "casual");
    body["handover"] = json!("Ravi covers");
    let (s, made) = w.call(&w.asha, Method::POST, "/me/leave", Some(body)).await;
    assert_eq!(s, StatusCode::CREATED, "{made}");
    let v = &made["request"]["values"];
    assert_eq!(v["employee"], "asha@acme.com");
    assert_eq!(v["employeeName"], "Asha Rao");
    assert_eq!(v["days"], 2);
    assert_eq!(v["status"], "pending");
    assert_eq!(v["handover"], "Ravi covers");

    let (s, e) = w
        .call(
            &w.asha,
            Method::POST,
            "/me/leave",
            Some(leave(&tuesday, &tuesday, "unpaid")),
        )
        .await;
    assert_eq!(s, StatusCode::CONFLICT);
    assert_eq!(e["error"], format!("You already have leave on {tuesday}"));

    let id = made["request"]["id"].as_str().unwrap();
    let (s, _) = w
        .call(
            &w.ravi,
            Method::POST,
            &format!("/me/leave/{id}/cancel"),
            None,
        )
        .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "Ravi cannot cancel Asha's leave");
    let (s, c) = w
        .call(
            &w.asha,
            Method::POST,
            &format!("/me/leave/{id}/cancel"),
            None,
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{c}");
    assert_eq!(c["request"]["values"]["status"], "cancelled");
    let (s, e) = w
        .call(
            &w.asha,
            Method::POST,
            &format!("/me/leave/{id}/cancel"),
            None,
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(e["error"], "This request is already closed");
    w.h.drop().await;
}

#[tokio::test]
async fn managers_see_their_team_and_the_calendar_shows_colleagues() {
    let w = world().await;
    let monday = next_monday();
    let (s, _) = w
        .call(
            &w.ravi,
            Method::POST,
            "/me/leave",
            Some(leave(&monday, &monday, "unpaid")),
        )
        .await;
    assert_eq!(s, StatusCode::CREATED);
    let (_, team) = w.call(&w.meera, Method::GET, "/me/team", None).await;
    assert_eq!(team["members"].as_array().unwrap().len(), 2);
    assert_eq!(team["leave"][0]["values"]["employee"], "ravi@acme.com");
    let (_, none) = w.call(&w.asha, Method::GET, "/me/team", None).await;
    assert_eq!(none["members"], json!([]));

    let month = &monday[..7];
    let (s, cal) = w
        .call(
            &w.asha,
            Method::GET,
            &format!("/me/calendar?month={month}"),
            None,
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{cal}");
    assert_eq!(cal["weeklyOffs"], json!([6, 0]));
    let event = &cal["leave"][0];
    assert_eq!(
        event["name"], "Ravi Kumar",
        "a colleague with the same manager"
    );
    assert_eq!(event["mine"], false);
    let (s, e) = w
        .call(&w.asha, Method::GET, "/me/calendar?month=2026-13", None)
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(e["fields"]["month"], "Use a YYYY-MM month");
    w.h.drop().await;
}

#[tokio::test]
async fn targets_are_reported_once_by_their_owner() {
    let w = world().await;
    let id = w
        .seed("targets", json!({ "title": "Close 10 deals", "employee": "asha@acme.com", "month": "2026-12", "status": "assigned" }))
        .await;
    let path = format!("/me/targets/{id}/submit");
    let (s, e) = w
        .call(
            &w.asha,
            Method::POST,
            &path,
            Some(json!({ "selfPercent": 120, "selfComment": "ok" })),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        e["fields"]["selfPercent"],
        "Completion must be between 0 and 100"
    );
    assert_eq!(e["fields"]["selfComment"], "Say what you achieved");
    let body =
        json!({ "selfPercent": 80, "achievedValue": 8, "selfComment": "Closed eight deals" });
    let (s, _) = w
        .call(&w.ravi, Method::POST, &path, Some(body.clone()))
        .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (s, t) = w
        .call(&w.asha, Method::POST, &path, Some(body.clone()))
        .await;
    assert_eq!(s, StatusCode::OK, "{t}");
    assert_eq!(t["target"]["values"]["status"], "submitted");
    assert_eq!(t["target"]["values"]["selfPercent"], 80);
    assert!(t["target"]["values"]["submittedAt"].is_string());
    let (s, e) = w.call(&w.asha, Method::POST, &path, Some(body)).await;
    assert_eq!(s, StatusCode::CONFLICT);
    assert_eq!(e["error"], "This target is no longer open for a report");
    w.h.drop().await;
}

#[tokio::test]
async fn a_bank_change_waits_for_hr_one_at_a_time() {
    let w = world().await;
    let proof =
        |id: &str| json!({ "id": id, "name": "cheque.png", "mime": "image/png", "size": 10 });
    let (s, e) = w
        .call(
            &w.asha,
            Method::POST,
            "/me/bank-changes",
            Some(json!({ "accountName": "Asha Rao", "accountNumber": "12", "ifsc": "x" })),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        e["fields"]["accountNumber"],
        "Account number is 6 to 18 digits"
    );
    assert_eq!(
        e["fields"]["proof"],
        "Upload a cancelled cheque or the first page of your passbook"
    );
    let (s, e) = w
        .call(&w.asha, Method::POST, "/me/bank-changes", Some(json!({ "accountName": "Asha Rao", "accountNumber": "123456789012", "ifsc": "HDFC0001234", "proof": proof("a") })))
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(e["error"], "This is already your salary account");
    // A proof that was never uploaded is refused by the engine; with a real upload the change is saved.
    let (s, _) = w
        .call(&w.asha, Method::POST, "/me/bank-changes", Some(json!({ "accountName": "Asha Rao", "accountNumber": "999988887777", "ifsc": "ICIC0004321", "proof": proof("0123456789abcdef0123456789abcdef") })))
        .await;
    assert!(s.is_client_error(), "{s}");
    w.seed("bank-changes", json!({ "accountName": "Asha Rao", "employee": "asha@acme.com", "accountNumber": "999988887777", "ifsc": "ICIC0004321", "status": "pending" })).await;
    let (s, e) = w
        .call(&w.asha, Method::POST, "/me/bank-changes", Some(json!({ "accountName": "Asha Rao", "accountNumber": "111122223333", "ifsc": "SBIN0000001", "proof": proof("b") })))
        .await;
    assert_eq!(s, StatusCode::CONFLICT);
    assert_eq!(e["error"], "You already have a bank change waiting for HR");
    w.h.drop().await;
}

#[tokio::test]
async fn own_records_come_back_for_any_role_in_their_order() {
    let w = world().await;
    w.h.send(member_event(ORG, "boss@acme.com", "admin", &[], 1))
        .await;
    let boss = sso("boss@acme.com", false);
    for (who, month) in [
        ("asha@acme.com", "2026-10"),
        ("asha@acme.com", "2026-11"),
        ("boss@acme.com", "2026-11"),
    ] {
        w.seed(
            "payslips",
            json!({ "month": month, "employee": who, "net": 1000 }),
        )
        .await;
    }
    let (s, mine) = w
        .call(&w.asha, Method::GET, "/me/records/payslips", None)
        .await;
    assert_eq!(s, StatusCode::OK, "{mine}");
    let months: Vec<&str> = mine["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["values"]["month"].as_str().unwrap())
        .collect();
    assert_eq!(months, ["2026-11", "2026-10"], "newest month first");
    let (_, theirs) = w
        .call(&boss, Method::GET, "/me/records/payslips", None)
        .await;
    assert_eq!(
        theirs["items"].as_array().unwrap().len(),
        1,
        "an admin sees only their own here"
    );
    let (s, _) = w
        .call(&w.asha, Method::GET, "/me/records/requests", None)
        .await;
    assert_eq!(s, StatusCode::NOT_FOUND, "requests have no owner");
    w.h.drop().await;
}

#[tokio::test]
async fn a_bank_change_keeps_the_tail_and_seals_the_number_for_hr() {
    let w = world().await;
    let png = [
        0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, b'I', b'H', b'D', b'R',
    ];
    let (s, file) =
        w.h.upload(
            &format!("/api/o/{ORG}/files?module=bank-changes&field=proof"),
            "cheque.png",
            &png,
            Some(&w.asha),
        )
        .await;
    assert!(s.is_success(), "{file}");
    let proof = if file["file"].is_object() {
        file["file"].clone()
    } else {
        file
    };
    let (s, made) = w
        .call(&w.asha, Method::POST, "/me/bank-changes", Some(json!({ "accountName": "Asha Rao", "accountNumber": "999988887777", "ifsc": "ICIC0004321", "proof": proof })))
        .await;
    assert_eq!(s, StatusCode::CREATED, "{made}");
    assert!(!made.to_string().contains("999988887777"));
    assert_eq!(made["change"]["values"]["accountNumber"], "•••• 7777");
    let sealed = made["change"]["values"]["accountSealed"].as_str().unwrap();
    let key = test_employee().transit;
    let place = bank_transit_place(ORG, "asha@acme.com");
    assert_eq!(key.open_text(sealed, &place).unwrap(), "999988887777");
    w.h.drop().await;
}

#[tokio::test]
async fn numbers_kept_in_full_by_earlier_versions_are_masked_at_start() {
    let w = world().await;
    let id = w.seed("bank-changes", json!({ "accountName": "Asha Rao", "employee": "asha@acme.com", "accountNumber": "999988887777", "ifsc": "ICIC0004321", "status": "approved" })).await;
    test_employee().init(&w.h.records).await.unwrap();
    let r =
        w.h.records
            .get(ORG, "bank-changes", &id)
            .await
            .unwrap()
            .unwrap();
    assert_eq!(r.values["accountNumber"], "•••• 7777");
    w.h.drop().await;
}

#[tokio::test]
async fn an_expense_claim_is_the_employees_only_until_finance_decides() {
    let w = world().await;
    let claim = |status: &str, amount: i64| json!({ "description": "Cab", "employee": "asha@acme.com", "amount": amount, "category": "travel", "date": "2026-12-01", "status": status });
    let (s, _) = w
        .call(
            &w.asha,
            Method::POST,
            "/m/expense-claims",
            Some(json!({ "values": claim("approved", 400) })),
        )
        .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "nobody approves their own claim");
    let (s, made) = w
        .call(
            &w.asha,
            Method::POST,
            "/m/expense-claims",
            Some(json!({ "values": claim("submitted", 400) })),
        )
        .await;
    assert_eq!(s, StatusCode::CREATED, "{made}");
    let path = format!("/m/expense-claims/{}", made["id"].as_str().unwrap());
    let (s, _) = w
        .call(
            &w.asha,
            Method::PUT,
            &path,
            Some(json!({ "values": claim("paid", 400), "version": made["version"] })),
        )
        .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, edited) = w
        .call(
            &w.asha,
            Method::PUT,
            &path,
            Some(json!({ "values": claim("submitted", 450), "version": made["version"] })),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{edited}");

    // Finance approves it: the claim follows, and is then closed to its owner.
    w.h.send(Envelope::new(
        "finance.expenses.updated",
        "finance",
        ORG,
        "finance@acme.com",
        0,
        json!({ "id": "e1", "title": "Cab", "changed": ["status"],
            "source": format!("employee.expense-claims:{}", made["id"].as_str().unwrap()), "values": { "status": "approved" } }),
    ))
    .await;
    let (_, now) = w.call(&w.asha, Method::GET, &path, None).await;
    assert_eq!(now["values"]["status"], "approved", "{now}");
    let (s, e) = w
        .call(
            &w.asha,
            Method::PUT,
            &path,
            Some(json!({ "values": claim("submitted", 9000), "version": now["version"] })),
        )
        .await;
    assert_eq!(s, StatusCode::CONFLICT, "{e}");
    let (s, _) = w.call(&w.asha, Method::DELETE, &path, None).await;
    assert_eq!(s, StatusCode::CONFLICT);
    w.h.drop().await;
}
