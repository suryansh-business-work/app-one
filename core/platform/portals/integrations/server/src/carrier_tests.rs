//! Credit, call records and the steps of a sign-in code, at each provider.

use crate::carrier::{balance, code_step, records};
use crate::inbound_tests::harness;
use crate::mock_tests::{Seen, answer, conn, mock, mock_live, ok};
use axum::http::StatusCode;
use serde_json::{Value, json};

#[tokio::test]
async fn reads_the_credit_at_each_carrier() {
    for (provider, config, path, reply, amount, currency) in [
        (
            "twilio-sms",
            json!({ "account_sid": "AC1" }),
            "/2010-04-01/Accounts/AC1/Balance.json",
            json!({ "balance": "12.50", "currency": "USD" }),
            12.5,
            "USD",
        ),
        (
            "plivo-voice",
            json!({ "auth_id": "A" }),
            "/v1/Account/A/",
            json!({ "cash_credits": "3.1" }),
            3.1,
            "USD",
        ),
        (
            "vobiz",
            json!({ "auth_id": "A" }),
            "/api/v1/Account/A/balance/INR",
            json!({ "available_balance": 250, "currency": "INR" }),
            250.0,
            "INR",
        ),
        (
            "vonage",
            json!({ "api_key": "k" }),
            "/account/get-balance",
            json!({ "value": 7.25 }),
            7.25,
            "EUR",
        ),
        (
            "fast2sms",
            json!({}),
            "/dev/wallet",
            json!({ "return": true, "wallet": "1,250.00" }),
            1250.0,
            "INR",
        ),
    ] {
        let (ctx, seen) = mock(vec![(path, ok(reply))]).await;
        let c = conn(
            provider,
            config,
            json!({ "auth_token": "t", "api_secret": "s", "api_key": "k" }),
        );
        let b = balance(&ctx, &c)
            .await
            .unwrap_or_else(|e| panic!("{provider}: {e} {:?}", seen.lock().unwrap()));
        assert!((b.amount - amount).abs() < 1e-9, "{provider}: {b:?}");
        assert_eq!(b.currency, currency, "{provider}");
    }
    let (ctx, _) = mock(vec![("/v1/Account/A/", ok(json!({})))]).await;
    let c = conn(
        "plivo-sms",
        json!({ "auth_id": "A" }),
        json!({ "auth_token": "t" }),
    );
    assert!(balance(&ctx, &c).await.unwrap_err().contains("did not say"));
    let c = conn("exotel", json!({}), json!({}));
    assert!(balance(&ctx, &c).await.is_err());
}

#[tokio::test]
async fn reads_the_calls_of_each_carrier() {
    let (ctx, seen) = mock(vec![
        (
            "/2010-04-01/Accounts/AC1/Calls.json",
            ok(json!({ "calls": [{ "sid": "CA1", "from": "+1", "to": "+919876543210", "status": "completed",
                "duration": "61", "price": "-0.02", "price_unit": "usd", "direction": "outbound-api",
                "start_time": "Thu, 09 Oct 2025 08:53:20 +0000" }] })),
        ),
        (
            "/v1/Account/A/Call/",
            ok(json!({ "objects": [{ "call_uuid": "u1", "from_number": "1", "to_number": "2", "call_duration": 5,
                "total_amount": "0.01", "hangup_cause_name": "Normal Hangup" }] })),
        ),
        (
            "/api/v1/Account/A/cdr",
            ok(json!({ "data": [{ "uuid": "v1", "caller_id_number": "1", "destination_number": "2", "billsec": 9,
                "total_cost": 0.4, "hangup_cause": "NORMAL_CLEARING" }] })),
        ),
        (
            "/v1/Accounts/AC1/Calls.json",
            ok(json!({ "Calls": [{ "Sid": "e1", "From": "1", "To": "2", "Status": "no-answer", "Duration": null, "Price": null }] })),
        ),
    ])
    .await;
    let c = |provider: &str, config: Value| {
        conn(
            provider,
            config,
            json!({ "auth_token": "t", "api_token": "t" }),
        )
    };
    let twilio = c("twilio-voice", json!({ "account_sid": "AC1" }));
    let (rows, more) = records(&ctx, &twilio, 2, "98765 43210", "").await.unwrap();
    let r = &rows[0];
    assert_eq!(
        (r.id.as_str(), r.seconds, r.cost, r.currency.as_str(), more),
        ("CA1", 61.0, Some(0.02), "USD", false)
    );
    let q = seen.lock().unwrap()[0].query.clone();
    assert!(
        q.contains("Page=2") && q.contains("To=%2B919876543210"),
        "{q}"
    );
    let plivo = c("plivo-voice", json!({ "auth_id": "A" }));
    let (rows, _) = records(&ctx, &plivo, 1, "", "").await.unwrap();
    assert_eq!(
        (rows[0].id.as_str(), rows[0].status.as_str()),
        ("u1", "Normal Hangup")
    );
    assert!(seen.lock().unwrap()[1].query.contains("offset=20"));
    let vobiz = c("vobiz", json!({ "auth_id": "A" }));
    let (rows, _) = records(&ctx, &vobiz, 0, "", "").await.unwrap();
    assert_eq!(
        (rows[0].from.as_str(), rows[0].seconds, rows[0].cost),
        ("1", 9.0, Some(0.4))
    );
    let exotel = c("exotel", json!({ "account_sid": "AC1", "api_key": "k" }));
    let (rows, _) = records(&ctx, &exotel, 0, "", "").await.unwrap();
    assert_eq!((rows[0].status.as_str(), rows[0].cost), ("no-answer", None));
    assert!(
        records(&ctx, &c("vonage", json!({})), 0, "", "")
            .await
            .is_err()
    );
}

#[tokio::test]
async fn sends_a_code_again_and_checks_it() {
    const CHECK: &str = "/api/v5/widget/verifyOtp";
    let (ctx, seen, replies) = mock_live(vec![
        ("/api/v5/widget/retryOtp", ok(json!({ "type": "success" }))),
        (
            CHECK,
            ok(json!({ "type": "success", "message": "jwt.secret.token" })),
        ),
    ])
    .await;
    let c = conn(
        "msg91-otp",
        json!({ "widget_id": "w1" }),
        json!({ "authkey": "k" }),
    );
    let said = code_step(&ctx, &c, "resend", "r1", "", "voice").await;
    assert_eq!(said.unwrap(), "Sent again.");
    let said = code_step(&ctx, &c, "check", " r1 ", "482913", "").await;
    assert_eq!(said.unwrap(), "The code is right.", "the token stays here");
    let body: Vec<Value> = seen.lock().unwrap().iter().map(Seen::json).collect();
    assert_eq!(
        body,
        [
            json!({ "widgetId": "w1", "reqId": "r1", "retryChannel": 4 }),
            json!({ "widgetId": "w1", "reqId": "r1", "otp": "482913" })
        ]
    );
    answer(
        &replies,
        CHECK,
        ok(json!({ "type": "error", "message": "invalid otp" })),
    );
    let e = code_step(&ctx, &c, "check", "r1", "1111", "")
        .await
        .unwrap_err();
    assert!(e.starts_with("MSG91:"), "{e}");
    for (step, reference, code, by) in [
        ("check", "r1", "12a4", ""),
        ("check", "", "1234", ""),
        ("resend", "r1", "", "pigeon"),
        ("other", "r1", "", ""),
    ] {
        let said = code_step(&ctx, &c, step, reference, code, by).await;
        assert!(said.is_err(), "{step} {reference} {code} {by}");
    }
    let other = conn("twilio-sms", json!({}), json!({}));
    assert!(
        code_step(&ctx, &other, "check", "r", "1234", "")
            .await
            .is_err()
    );
}

#[tokio::test]
async fn the_pages_routes_answer_and_warn() {
    const LEFT: &str = "/2010-04-01/Accounts/AC1/Balance.json";
    let (ctx, _, replies) = mock_live(vec![
        (LEFT, ok(json!({ "balance": "4.00", "currency": "USD" }))),
        (
            "/2010-04-01/Accounts/AC1/Calls.json",
            ok(json!({ "calls": [] })),
        ),
    ])
    .await;
    let h = harness(ctx).await;
    let (s, c) = h
        .post(
            "/api/o/demo/connections",
            json!({ "provider": "twilio-voice", "name": "Calls", "values": {
                "account_sid": "AC1", "auth_token": "12345", "from": "+14155550100", "low_balance": "5" } }),
        )
        .await;
    assert_eq!(s, StatusCode::CREATED, "{c}");
    let at = |what: &str| {
        format!(
            "/api/o/demo/connections/{}/{what}",
            c["id"].as_str().unwrap()
        )
    };
    let (s, b) = h.get(&at("balance")).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(
        b,
        json!({ "balance": { "amount": 4.0, "currency": "USD" }, "low": true })
    );
    let (_, all) = h.get("/api/o/demo/connections").await;
    let kept = &all["connections"][0]["balance"];
    assert_eq!(
        (&kept["low"], kept["at"].is_i64()),
        (&json!(true), true),
        "{kept}"
    );
    let (s, r) = h.get(&at("call-records?page=1&number=")).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(r, json!({ "records": [], "page": 1, "more": false }));
    let check = json!({ "step": "check", "reference": "x", "code": "1234" });
    let (s, r) = h.post(&at("code"), check).await;
    assert_eq!((s, &r["ok"]), (StatusCode::OK, &json!(false)));
    answer(
        &replies,
        LEFT,
        (401, json!({ "message": "Authenticate" }), vec![]),
    );
    let (s, e) = h.get(&at("balance")).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    assert!(e.to_string().contains("Authenticate"), "{e}");
    let (s, _) = h.get("/api/o/demo/connections/nope/balance").await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    h.drop().await;
}
