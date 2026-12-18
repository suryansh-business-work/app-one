//! Goods that come back.

use super::*;

#[tokio::test]
async fn a_return_brings_back_goods_and_money() {
    let w = shop().await;
    let mug = w.product("Mug", "MUG", "33.33", 10).await;
    let o = w.order(&[("MUG", 3)], true).await;
    let id = id_of(&o);
    let of = |lines: Value| json!({ "order": id, "lines": lines });
    let ask = |n: i64| of(json!([{ "variant": "mug", "quantity": n }]));
    w.refused("/returns", ask(1), CONFLICT, "").await;
    let delivered = json!({ "status": "delivered" });
    w.done(&format!("/orders/{id}/status"), delivered).await;
    let mut odd = ask(1);
    odd["why"] = json!("moon");
    let one = json!({ "variant": "MUG", "quantity": 1 });
    for (body, field) in [
        (of(json!([])), "lines"),
        (ask(0), "lines.0"),
        (ask(4), "lines.0"),
        (of(json!([{ "variant": "CUP", "quantity": 1 }])), "lines.0"),
        (of(json!([one, one])), "lines.1"),
        (odd, "reason"),
    ] {
        w.refused("/returns", body, INVALID, field).await;
    }
    let (s, _) = w
        .post("/returns", json!({ "order": "none", "lines": [one] }))
        .await;
    assert_eq!(s, NOT_FOUND);
    let mut two = ask(2);
    two["why"] = json!("damaged");
    let r = w.done("/returns", two).await;
    let ret = id_of(&r);
    assert_eq!(r["record"]["values"]["status"], "requested");
    assert_eq!(r["worth"], 66.66);
    let left = w.refused("/returns", ask(2), INVALID, "lines.0").await;
    assert_eq!(left, "Return 1 to 1 of Mug.");
    let o = w.get(&format!("/orders/{id}")).await;
    assert_eq!(o["returns"][0]["values"]["number"], "RET-1002");

    let step = format!("/returns/{ret}/status");
    let refund = format!("/returns/{ret}/refund");
    let money = || json!({ "method": "card" });
    let tried = async || {
        w.call(&w.owner, Method::POST, &refund, Some(money()))
            .await
            .0
    };
    assert_eq!(tried().await, CONFLICT, "not received yet");
    w.done(&step, json!({ "status": "approved", "version": 1 }))
        .await;
    w.refused(&step, json!({ "status": "approved" }), CONFLICT, "")
        .await;
    w.refused(&step, json!({ "status": "lost" }), INVALID, "status")
        .await;
    let got =
        |n: i64| json!({ "status": "received", "restock": [{ "variant": "MUG", "quantity": n }] });
    w.refused(&step, got(3), INVALID, "restock.0").await;
    let r = w.done(&step, got(1)).await;
    assert_eq!(r["lines"][0]["restocked"], 1);
    assert_eq!(r["record"]["values"]["restocked"], json!(true));
    let p = w.values("products", &mug).await;
    assert_eq!((&p["stock"], &p["sold"]), (&json!(8), &json!(1)));
    assert_eq!(w.post(&refund, money()).await.0, FORBIDDEN);
    let r = w.managed(&refund, money()).await;
    assert_eq!(r["record"]["values"]["status"], "refunded");
    assert_eq!(r["record"]["values"]["refundAmount"], 66.66);
    assert_eq!(tried().await, CONFLICT, "only once");
    let o = w.get(&format!("/orders/{id}")).await;
    assert_eq!(o["record"]["values"]["refunded"], 66.66);
    assert_eq!(o["refundable"], 33.33);
    // The last piece is worth what is left, to the paisa.
    let r = w.done("/returns", ask(1)).await;
    assert_eq!(r["worth"], 33.33);
    let none = w.refused("/returns", ask(1), INVALID, "lines.0").await;
    assert_eq!(none, "All of Mug already came back.");
    let step = format!("/returns/{}/status", id_of(&r));
    w.done(&step, json!({ "status": "received" })).await;
    let r = w.done(&step, json!({ "status": "closed" })).await;
    assert_eq!(r["record"]["values"]["status"], "closed");
    assert_eq!(w.events("ecomm.returns.created").await, 2);
    w.h.drop().await;
}

#[tokio::test]
async fn a_rejected_return_frees_its_pieces_and_late_ones_need_an_owner() {
    let w = shop().await;
    w.product("Mug", "MUG", "100", 10).await;
    let cake = json!({ "values": { "name": "Cake", "status": "active", "returnable": false },
        "variants": [{ "sku": "CAKE", "price": 5, "stock": 5 }] });
    w.done("/products", cake).await;
    let o = w.delivered(&[("MUG", 1), ("CAKE", 1)]).await;
    let id = id_of(&o);
    let ask = |sku: &str| json!({ "order": id, "lines": [{ "variant": sku, "quantity": 1 }] });
    let why = w.refused("/returns", ask("CAKE"), INVALID, "lines.0").await;
    assert!(why.contains("cannot be returned"));
    for _ in 0..2 {
        let r = w.done("/returns", ask("MUG")).await;
        let step = format!("/returns/{}/status", id_of(&r));
        let no = json!({ "status": "rejected", "note": "Used" });
        w.done(&step, no).await;
    }

    // Twenty days later.
    let now = mongodb::bson::DateTime::now().timestamp_millis();
    let long_ago = mongodb::bson::DateTime::from_millis(now - 20 * 86_400_000);
    let at = long_ago.try_to_rfc3339_string().unwrap();
    w.h.records
        .coll("orders")
        .update_one(
            doc! { "_id": &id },
            doc! { "$set": { "values.deliveredAt": at } },
        )
        .await
        .unwrap();
    let o = w.get(&format!("/orders/{id}")).await;
    assert_eq!(o["actions"]["return"], json!(false));
    assert_eq!(o["actions"]["lateReturn"], json!(true));
    let why = w.refused("/returns", ask("MUG"), CONFLICT, "").await;
    assert!(why.contains("14 days"), "{why}");
    let mut late = ask("MUG");
    late["late"] = json!(true);
    assert_eq!(w.post("/returns", late.clone()).await.0, FORBIDDEN);
    w.managed("/returns", late.clone()).await;
    w.settings(json!({ "returnsOn": false })).await;
    let (s, _) = w.call(&w.owner, Method::POST, "/returns", Some(late)).await;
    assert_eq!(s, CONFLICT);
    let (s, _) = w.call(&w.member, Method::GET, "/returns/none", None).await;
    assert_eq!(s, NOT_FOUND);
    w.h.drop().await;
}
