//! Orders from the quote to delivery, their money, stock and points.

use super::*;

#[tokio::test]
async fn an_order_goes_from_payment_to_delivery() {
    let w = shop().await;
    let mug = w.product("Mug", "MUG", "250.50", 10).await;
    let o = w.order(&[("MUG", 2)], false).await;
    let id = id_of(&o);
    let v = &o["record"]["values"];
    assert_eq!(
        (&v["number"], &v["status"], &v["paymentStatus"]),
        (&json!("ORD-1001"), &json!("pending"), &json!("unpaid"))
    );
    assert_eq!(
        (&v["total"], &v["due"], &v["email"]),
        (&json!(501.0), &json!(501.0), &json!("asha@example.com"))
    );
    assert_eq!(w.stock_of(&mug).await, 8);
    assert_eq!(w.values("products", &mug).await["sold"], 2);
    assert_eq!(o["actions"]["pack"], json!(false));

    let step = format!("/orders/{id}/status");
    let why = w
        .refused(&step, json!({ "status": "packed" }), CONFLICT, "")
        .await;
    assert!(why.contains("not paid"), "{why}");
    let pay = format!("/orders/{id}/payments");
    for (body, field) in [
        (json!({ "method": "shells" }), "method"),
        (json!({ "method": "cash", "amount": 600 }), "amount"),
        (json!({ "method": "cash", "amount": 0 }), "amount"),
    ] {
        w.refused(&pay, body, INVALID, field).await;
    }
    let o = w
        .done(&pay, json!({ "method": "cash", "amount": 100.25 }))
        .await;
    let v = &o["record"]["values"];
    assert_eq!(
        (&v["paymentStatus"], &v["due"], &v["status"]),
        (&json!("partly-paid"), &json!(400.75), &json!("pending"))
    );
    let o = w
        .done(&pay, json!({ "method": "card", "reference": "TX 9" }))
        .await;
    assert_eq!(o["record"]["values"]["status"], "paid");
    assert_eq!(o["payments"][1]["values"]["amount"], 400.75);
    w.refused(&pay, json!({ "method": "cash" }), CONFLICT, "")
        .await;

    w.done(&step, json!({ "status": "packed" })).await;
    w.refused(&step, json!({ "status": "packed" }), CONFLICT, "")
        .await;
    let odd = json!({ "status": "shipped", "courier": "rocket" });
    w.refused(&step, odd, INVALID, "courier").await;
    let sent = json!({ "status": "shipped", "courier": "postal-service", "trackingNumber": "EX 1", "trackingUrl": "https://post.example/EX1" });
    let o = w.done(&step, sent).await;
    assert!(o["record"]["values"]["shippedAt"].is_string());
    let other = json!({ "status": "shipped", "trackingNumber": "EX 2" });
    let o = w.done(&step, other).await;
    assert_eq!(o["record"]["values"]["trackingNumber"], "EX 2");
    let last = json!({ "status": "delivered", "note": "At the door" });
    let o = w.done(&step, last).await;
    assert!(o["record"]["values"]["deliveredAt"].is_string());
    let events = o["events"].as_array().unwrap();
    let kinds: Vec<&Value> = events.iter().map(|e| &e["kind"]).collect();
    assert_eq!(
        json!(kinds),
        json!([
            "placed",
            "payment",
            "payment",
            "packed",
            "shipped",
            "shipped",
            "delivered"
        ])
    );
    assert_eq!(events[6]["note"], "At the door");
    for (to, status, field) in [
        ("paid", INVALID, "status"),
        ("cancelled", INVALID, "status"),
        ("lost", INVALID, "status"),
        ("shipped", CONFLICT, ""),
    ] {
        w.refused(&step, json!({ "status": to }), status, field)
            .await;
    }
    w.refused(&format!("/orders/{id}/cancel"), json!({}), CONFLICT, "")
        .await;

    let c = w.list("customers").await;
    assert_eq!(
        (&c[0]["orders"], &c[0]["spent"], &c[0]["name"]),
        (&json!(1), &json!(501.0), &json!("Asha Rao"))
    );
    assert_eq!(w.events("ecomm.orders.created").await, 1);
    assert_eq!(w.events("ecomm.payments.created").await, 2);
    assert_eq!(w.get("/orders/ORD-1001").await["record"]["id"], json!(id));
    w.h.drop().await;
}

#[tokio::test]
async fn two_orders_cannot_sell_the_same_last_piece() {
    let w = shop().await;
    let mug = w.product("Mug", "MUG", "100", 5).await;
    let cup = w.product("Cup", "CUP", "100", 50).await;
    // Twelve people want one of the last five mugs at the same moment, each with a cup.
    let asked = (0..12).map(|i| {
        let lines = if i % 2 == 0 {
            ["MUG", "CUP"]
        } else {
            ["CUP", "MUG"]
        };
        let lines: Vec<Value> = lines
            .iter()
            .map(|v| json!({ "variant": v, "quantity": 1 }))
            .collect();
        let body = json!({ "name": format!("Buyer {i}"), "email": format!("b{i}@example.com"), "lines": lines });
        w.post("/orders", body)
    });
    let answers = futures::future::join_all(asked).await;
    let placed = answers.iter().filter(|(s, _)| *s == OK).count();
    assert_eq!(placed, 5, "{answers:?}");
    for (s, v) in answers.iter().filter(|(s, _)| *s != OK) {
        assert_eq!(*s, CONFLICT, "{v}");
        let why = v["error"].as_str().unwrap();
        assert!(why.contains("Mug is out of stock"), "{v}");
    }
    assert_eq!((w.stock_of(&mug).await, w.stock_of(&cup).await), (0, 45));
    let log = w.list("stock-movements").await;
    assert_eq!(log.iter().filter(|m| m["kind"] == "sold").count(), 10);
    assert_eq!(
        w.values("products", &mug).await["stockStatus"],
        "out-of-stock"
    );
    assert_eq!(w.list("customers").await.len(), 5);
    let mut numbers: Vec<String> = w
        .list("orders")
        .await
        .iter()
        .map(|o| o["number"].to_string())
        .collect();
    numbers.sort();
    numbers.dedup();
    assert_eq!(numbers.len(), 5);

    let many = json!({ "lines": [{ "variant": "CUP", "quantity": 46 }] });
    let why = w.refused("/orders", many.clone(), CONFLICT, "").await;
    assert_eq!(why, "Only 45 of Cup left.");
    // A product that may be sold without stock goes below zero.
    let open = json!({ "values": { "allowBackorder": true } });
    let path = format!("/products/{cup}");
    w.call(&w.member, Method::PUT, &path, Some(open)).await;
    w.done("/orders", many).await;
    assert_eq!(w.stock_of(&cup).await, -1);
    w.h.drop().await;
}

#[tokio::test]
async fn a_quote_counts_tax_discount_and_shipping() {
    let w = shop().await;
    let tax = w
        .made("tax-rates", json!({ "name": "GST 12", "rate": 12 }))
        .await;
    w.done(
        "/products",
        json!({ "values": { "name": "Tee", "status": "active", "taxRate": tax, "taxCode": "6109" },
            "variants": [{ "sku": "TEE", "price": 1120, "stock": 1, "weight": 400 }] }),
    )
    .await;
    let near = json!({ "name": "Near", "amount": 50, "postalPrefixes": ["226"], "freeAbove": 2000, "position": 2 });
    let near = w.made("shipping-rates", near).await;
    let heavy = json!({ "name": "Heavy", "amount": 500, "countries": ["India"], "maxWeight": 500 });
    w.made("shipping-rates", heavy).await;
    let delivery = json!({ "line1": "1 Mall Road", "city": "Lucknow", "postalCode": "226001", "country": "India" });
    let body = json!({ "lines": [{ "variant": "TEE", "quantity": 2 }], "delivery": delivery, "discountKind": "percent", "discount": 10, "shippingRate": near });
    let q = w.done("/orders/quote", body).await;
    assert_eq!(
        (&q["subtotal"], &q["discount"], &q["shipping"], &q["total"]),
        (&json!(2240), &json!(224), &json!(0), &json!(2016))
    );
    assert_eq!(
        q["taxes"],
        json!([{ "name": "GST 12", "rate": 12, "taxable": 1800, "tax": 216 }])
    );
    assert_eq!(
        (&q["lines"][0]["left"], &q["lines"][0]["short"]),
        (&json!(1), &json!(true))
    );
    let rates = q["shippingRates"].as_array().unwrap();
    assert_eq!((rates.len(), &rates[0]["name"]), (1, &json!("Near")));
    assert!(w.list("orders").await.is_empty());

    // Tax on top, tax on shipping and whole totals.
    w.settings(json!({ "pricesIncludeTax": false, "shippingTax": 18, "roundTotal": true }))
        .await;
    let body =
        json!({ "lines": [{ "variant": "TEE", "quantity": 1, "price": 99.99 }], "shipping": 10 });
    let q = w.done("/orders/quote", body).await;
    // 99.99 + 12.00 + 10 + 1.80 = 123.79
    assert_eq!((&q["tax"], &q["total"]), (&json!(13.8), &json!(124)));
    assert_eq!(q["roundOff"], json!({ "minus": false, "amount": 0.21 }));

    let line = json!([{ "variant": "TEE", "quantity": 1 }]);
    w.settings(json!({ "minOrder": 500, "maxPerLine": 5 }))
        .await;
    for (body, field) in [
        (json!({ "lines": [] }), "lines"),
        (
            json!({ "lines": [{ "variant": "NO", "quantity": 1 }] }),
            "lines.0",
        ),
        (
            json!({ "lines": [{ "variant": "TEE", "quantity": 6 }] }),
            "lines.0",
        ),
        (
            json!({ "lines": [{ "variant": "TEE", "quantity": 0 }] }),
            "lines.0",
        ),
        (
            json!({ "lines": [{ "variant": "TEE", "quantity": 1 }, { "variant": "tee", "quantity": 1 }] }),
            "lines.1",
        ),
        (
            json!({ "lines": [{ "variant": "TEE", "quantity": 1, "price": 1 }] }),
            "lines",
        ),
        (json!({ "lines": line, "discount": 1121 }), "discount"),
        (
            json!({ "lines": line, "discountKind": "percent", "discount": 101 }),
            "discount",
        ),
        (
            json!({ "lines": line, "shippingRate": "none" }),
            "shippingRate",
        ),
        (json!({ "lines": line, "points": 5 }), "points"),
        (
            json!({ "lines": line, "delivery": { "city": "x".repeat(201) } }),
            "delivery.city",
        ),
        (
            json!({ "lines": [{ "variant": "TEE", "quantity": 5, "price": 9_000_000_000_i64 }] }),
            "lines",
        ),
    ] {
        w.refused("/orders/quote", body, INVALID, field).await;
    }
    w.h.drop().await;
}

#[tokio::test]
async fn orders_check_who_and_how() {
    let w = shop().await;
    w.product("Mug", "MUG", "100", 50).await;
    let draft = json!({ "values": { "name": "Draft" }, "variants": [{ "sku": "DRAFT", "price": 5, "stock": 5 }] });
    w.done("/products", draft).await;
    let with = |extra: Value| {
        let mut b = json!({ "lines": [{ "variant": "MUG", "quantity": 1 }] });
        let extra = extra.as_object().unwrap().clone();
        b.as_object_mut().unwrap().extend(extra);
        b
    };
    for (extra, field) in [
        (json!({ "email": "a@example.com" }), "name"),
        (json!({ "name": "A", "email": "nope" }), "email"),
        (json!({ "channel": "moon" }), "channel"),
        (json!({ "customer": "none" }), "customer"),
        (json!({ "payment": { "method": "shells" } }), "method"),
        (
            json!({ "lines": [{ "variant": "DRAFT", "quantity": 1 }] }),
            "lines.0",
        ),
    ] {
        w.refused("/orders", with(extra), INVALID, field).await;
    }
    // Nobody's name is a walk-in; no customer is kept for them.
    let first = with(json!({ "channel": "shop", "reference": "web-7" }));
    let o = w.done("/orders", first).await;
    assert_eq!(o["record"]["values"]["customerName"], "Walk-in customer");
    assert!(w.list("customers").await.is_empty());
    let twice = with(json!({ "reference": "web-7" }));
    let why = w.refused("/orders", twice, CONFLICT, "").await;
    assert!(why.contains("ORD-1001"), "{why}");
    // A known customer fills in the rest, and is found again by email and by phone.
    let o = w.order(&[("MUG", 1)], false).await;
    let customer = o["record"]["values"]["customer"].clone();
    let again = w
        .done("/orders", with(json!({ "customer": customer })))
        .await;
    assert_eq!(again["record"]["values"]["phone"], "+91 98765 43210");
    let called = with(json!({ "name": "A", "phone": "+91 98765 43210" }));
    w.done("/orders", called).await;
    assert_eq!(w.list("customers").await[0]["orders"], 3);
    // An order that costs nothing is paid.
    let free = w.done("/orders", with(json!({ "discount": 100 }))).await;
    let v = &free["record"]["values"];
    assert_eq!(
        (&v["status"], &v["paymentStatus"]),
        (&json!("paid"), &json!("paid"))
    );

    w.settings(json!({ "open": false })).await;
    let why = w.refused("/orders", with(json!({})), CONFLICT, "").await;
    assert!(why.contains("closed"));
    w.h.drop().await;
}

#[tokio::test]
async fn a_waiting_order_can_be_changed() {
    let w = shop().await;
    let mug = w.product("Mug", "MUG", "100", 10).await;
    let cup = w.product("Cup", "CUP", "40", 10).await;
    let o = w.order(&[("MUG", 3)], false).await;
    let id = id_of(&o);
    let path = format!("/orders/{id}");
    let put = async |body: Value| w.call(&w.member, Method::PUT, &path, Some(body)).await;
    // The price of what was ordered stays, also when the product is dearer or gone from sale.
    let dearer = json!({ "values": { "status": "archived" }, "variants": [{ "id": o["lines"][0]["variant"], "price": 900 }] });
    let product = format!("/products/{mug}");
    let (s, v) = w.call(&w.member, Method::PUT, &product, Some(dearer)).await;
    assert_eq!(s, OK, "{v}");
    let change = |mugs: i64, cups: i64| {
        json!({ "name": "Asha Rao", "email": "asha@example.com", "version": 1,
            "lines": [{ "variant": "MUG", "quantity": mugs }, { "variant": "CUP", "quantity": cups }] })
    };
    let q = w.done(&format!("{path}/quote"), change(10, 1)).await;
    assert_eq!(
        (&q["lines"][0]["left"], &q["lines"][0]["short"]),
        (&json!(10), &json!(false))
    );
    let (s, o) = put(change(1, 2)).await;
    assert_eq!(s, OK, "{o}");
    assert_eq!(o["record"]["values"]["total"], 180.0);
    assert_eq!((w.stock_of(&mug).await, w.stock_of(&cup).await), (9, 8));
    assert_eq!(w.values("products", &mug).await["sold"], 1);
    assert_eq!(put(change(1, 2)).await.0, CONFLICT, "an old version");
    let part = json!({ "method": "cash", "amount": 150 });
    w.done(&format!("{path}/payments"), part).await;
    let mut less = change(1, 1);
    less["version"] = json!(3);
    let (s, v) = put(less.clone()).await;
    assert_eq!(s, CONFLICT);
    assert!(v["error"].as_str().unwrap().contains("already paid"), "{v}");
    assert_eq!(w.stock_of(&cup).await, 8, "nothing is half done");
    // Down to exactly what was paid: the order is paid.
    less["discount"] = json!(30);
    less["lines"][1]["quantity"] = json!(2);
    let (s, o) = put(less).await;
    assert_eq!(s, OK, "{o}");
    assert_eq!(o["record"]["values"]["status"], "paid");
    let mut late = change(1, 1);
    late["version"] = Value::Null;
    let (s, v) = put(late).await;
    assert_eq!(s, CONFLICT, "{v}");

    let contact = format!("{path}/contact");
    let moved = json!({ "phone": "+91 90000 00000", "delivery": { "city": "Agra" }, "billing": { "name": "Firm" } });
    let o = w.done(&contact, moved).await;
    assert_eq!(o["record"]["values"]["city"], "Agra");
    assert_eq!(o["billing"]["name"], "Firm");
    let o = w
        .done(&contact, json!({ "name": "Asha R", "billing": {} }))
        .await;
    assert_eq!(o["record"]["values"]["customerName"], "Asha R");
    assert_eq!(o["billing"], Value::Null);
    w.refused(&contact, json!({ "email": "x" }), INVALID, "email")
        .await;
    w.done(&format!("{path}/status"), json!({ "status": "shipped" }))
        .await;
    w.refused(&contact, json!({ "note": "x" }), CONFLICT, "")
        .await;
    let notes = format!("{path}/notes");
    let o = w.done(&notes, json!({ "note": "Call first" })).await;
    let last = o["events"].as_array().unwrap().last().unwrap().clone();
    assert_eq!(last["note"], "Call first");
    w.refused(&notes, json!({ "note": " " }), INVALID, "note")
        .await;
    w.h.drop().await;
}

#[tokio::test]
async fn cancelling_puts_everything_back() {
    let w = shop().await;
    let mug = w.product("Mug", "MUG", "100", 10).await;
    let o = w.order(&[("MUG", 4)], true).await;
    let cancel = format!("/orders/{}/cancel", id_of(&o));
    let refund = json!({ "why": "customer-asked", "refund": { "method": "card" } });
    let (s, _) = w.post(&cancel, refund.clone()).await;
    assert_eq!(s, FORBIDDEN, "members do not give money back");
    w.refused(&cancel, json!({ "why": "moon" }), INVALID, "cancelReason")
        .await;
    let o = w.managed(&cancel, refund).await;
    let v = &o["record"]["values"];
    assert_eq!(
        (&v["status"], &v["paymentStatus"]),
        (&json!("cancelled"), &json!("refunded"))
    );
    assert_eq!((&v["refunded"], &v["due"]), (&json!(400.0), &json!(0.0)));
    assert_eq!(w.stock_of(&mug).await, 10);
    assert_eq!(w.values("products", &mug).await["sold"], 0);
    let c = &w.list("customers").await[0];
    assert_eq!(
        (&c["orders"], &c["spent"], &c["lastOrderAt"]),
        (&json!(0), &json!(0.0), &Value::Null)
    );
    w.refused(&cancel, json!({}), CONFLICT, "").await;
    let step = format!("/orders/{}/status", id_of(&o));
    w.refused(&step, json!({ "status": "packed" }), CONFLICT, "")
        .await;

    // Broken goods do not go back on the shelf; a member may cancel without money.
    let o = w.order(&[("MUG", 2)], false).await;
    let cancel = format!("/orders/{}/cancel", id_of(&o));
    let o = w.done(&cancel, json!({ "restock": false })).await;
    assert_eq!(o["record"]["values"]["paymentStatus"], "unpaid");
    assert_eq!(w.stock_of(&mug).await, 8);
    w.h.drop().await;
}

#[tokio::test]
async fn pay_on_delivery_and_refunds() {
    let w = shop().await;
    w.product("Mug", "MUG", "100", 10).await;
    let body = json!({ "name": "Ravi", "phone": "98", "payOnDelivery": true, "lines": [{ "variant": "MUG", "quantity": 1 }] });
    let (s, v) = w.post("/orders", body.clone()).await;
    assert_eq!(s, INVALID, "{v}");
    let mut body = body;
    body["phone"] = json!("9876543210");
    let o = w.done("/orders", body).await;
    let path = format!("/orders/{}", id_of(&o));
    let o = w
        .done(&format!("{path}/status"), json!({ "status": "delivered" }))
        .await;
    assert_eq!(o["record"]["values"]["due"], 100.0);
    assert_eq!(o["actions"]["pay"], json!(true));
    let refund = format!("{path}/refunds");
    let give = |amount: f64| json!({ "method": "cash", "amount": amount });
    let tried = async |amount| {
        let body = Some(give(amount));
        w.call(&w.owner, Method::POST, &refund, body).await.0
    };
    assert_eq!(tried(1.0).await, CONFLICT, "nothing was paid yet");
    w.done(&format!("{path}/payments"), json!({ "method": "cash" }))
        .await;
    assert_eq!(w.post(&refund, give(1.0)).await.0, FORBIDDEN);
    assert_eq!(tried(100.01).await, INVALID);
    let o = w.managed(&refund, give(40.0)).await;
    assert_eq!(o["record"]["values"]["paymentStatus"], "partly-refunded");
    assert_eq!(o["refundable"], 60);
    let o = w
        .managed(&refund, json!({ "method": "bank-transfer" }))
        .await;
    assert_eq!(o["record"]["values"]["paymentStatus"], "refunded");
    let log = w.list("payments").await;
    assert_eq!(
        (&log[2]["kind"], &log[2]["amount"], &log[2]["number"]),
        (&json!("refund"), &json!(60.0), &json!("PAY-1003"))
    );
    assert_eq!(w.list("customers").await[0]["spent"], 0.0);
    w.h.drop().await;
}

#[tokio::test]
async fn points_are_earned_used_and_taken_back() {
    let w = shop().await;
    w.product("Mug", "MUG", "1000", 50).await;
    w.settings(json!({ "loyaltyOn": true, "spendPerPoint": 10, "pointValue": 1, "minPoints": 10, "maxPointsPercent": 50 }))
        .await;
    let o = w.delivered(&[("MUG", 1)]).await;
    assert_eq!(o["pointsEarned"], 100);
    let customer = o["record"]["values"]["customer"]
        .as_str()
        .unwrap()
        .to_owned();
    let points = async || w.values("customers", &customer).await["points"].clone();
    assert_eq!(points().await, 100);

    let with = |points: i64| json!({ "customer": customer, "points": points, "lines": [{ "variant": "MUG", "quantity": 1 }] });
    w.refused("/orders", with(101), INVALID, "points").await;
    w.refused("/orders", with(5), INVALID, "points").await;
    let used = w.done("/orders", with(60)).await;
    assert_eq!(used["record"]["values"]["total"], 940.0);
    assert_eq!(used["pointsWorth"], 60);
    assert_eq!(points().await, 40);
    // The points of a placed order stay when it changes, as long as they fit.
    let path = format!("/orders/{}", id_of(&used));
    let cheaper = json!({ "customer": customer, "lines": [{ "variant": "MUG", "quantity": 1, "price": 59 }] });
    let (s, v) = w.call(&w.member, Method::PUT, &path, Some(cheaper)).await;
    assert_eq!(s, INVALID, "{v}");
    let (s, v) = w.call(&w.member, Method::PUT, &path, Some(with(0))).await;
    assert_eq!(s, OK, "{v}");
    assert_eq!(v["pointsUsed"], 60);
    w.done(&format!("{path}/cancel"), json!({})).await;
    assert_eq!(points().await, 100);

    // Half the money back takes half the points; never more than are left.
    let refund = format!("/orders/{}/refunds", id_of(&o));
    w.managed(&refund, json!({ "method": "card", "amount": 500 }))
        .await;
    assert_eq!(points().await, 50);
    let less = json!({ "customer": customer, "points": -45, "note": "Mistake" });
    w.managed("/loyalty", less).await;
    let o = w.managed(&refund, json!({ "method": "card" })).await;
    assert_eq!(points().await, 0);
    assert_eq!(o["pointsEarned"], 45);
    let log = w.list("loyalty-entries").await;
    let kinds: Vec<&Value> = log.iter().map(|e| &e["kind"]).collect();
    assert_eq!(
        json!(kinds),
        json!([
            "earned",
            "used",
            "given-back",
            "taken-back",
            "adjusted",
            "taken-back"
        ])
    );
    w.h.drop().await;
}
