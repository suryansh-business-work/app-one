//! Customers, loyalty points, reviews and the dashboard.

use super::*;

#[tokio::test]
async fn customers_are_kept_once() {
    let w = shop().await;
    let new = |values: Value| json!({ "values": values });
    let asha = json!({ "name": "Asha", "email": "Asha@Example.com", "tags": ["vip"] });
    let c = w.done("/customers", new(asha)).await;
    let id = c["id"].as_str().unwrap().to_owned();
    assert_eq!(c["values"]["email"], "asha@example.com");
    for (values, field) in [
        (json!({ "name": "B", "email": "asha@example.com" }), "email"),
        (json!({ "name": "B", "points": 5 }), "points"),
        (json!({ "email": "b@example.com" }), "name"),
    ] {
        w.refused("/customers", new(values), INVALID, field).await;
    }
    let path = format!("/customers/{id}");
    let put = async |values: Value| {
        let body = json!({ "version": 1, "values": values });
        w.call(&w.member, Method::PUT, &path, Some(body)).await
    };
    let (s, v) = put(json!({ "city": "Lucknow" })).await;
    assert_eq!((s, &v["values"]["name"]), (OK, &json!("Asha")), "{v}");
    assert_eq!(put(json!({})).await.0, CONFLICT);

    w.product("Mug", "MUG", "100", 10).await;
    w.delivered(&[("MUG", 1)]).await;
    let v = w.get(&path).await;
    assert_eq!(v["orders"].as_array().unwrap().len(), 1);
    assert_eq!(v["record"]["values"]["spent"], 100.0);
    let delete = async |who: &str, path: &str| w.call(who, Method::DELETE, path, None).await.0;
    assert_eq!(delete(&w.member, &path).await, FORBIDDEN);
    assert_eq!(delete(&w.owner, &path).await, CONFLICT);
    let spare = w.done("/customers", new(json!({ "name": "Spare" }))).await;
    let spare = format!("/customers/{}", spare["id"].as_str().unwrap());
    assert_eq!(delete(&w.owner, &spare).await, OK);
    let (s, _) = w.call(&w.member, Method::GET, &spare, None).await;
    assert_eq!(s, NOT_FOUND);
    w.h.drop().await;
}

#[tokio::test]
async fn points_are_given_by_owners() {
    let w = shop().await;
    let c = w
        .done("/customers", json!({ "values": { "name": "Asha" } }))
        .await;
    let id = c["id"].clone();
    let give = |points: i64, note: &str| json!({ "customer": id, "points": points, "note": note });
    assert_eq!(w.post("/loyalty", give(5, "x")).await.0, FORBIDDEN);
    for (body, status) in [
        (give(0, "x"), INVALID),
        (give(5, " "), INVALID),
        (give(-5, "x"), CONFLICT),
        (
            json!({ "customer": "none", "points": 5, "note": "x" }),
            NOT_FOUND,
        ),
    ] {
        let (s, v) = w.call(&w.owner, Method::POST, "/loyalty", Some(body)).await;
        assert_eq!(s, status, "{v}");
    }
    let now = w.managed("/loyalty", give(120, "Welcome")).await;
    assert_eq!(now["points"], 120);
    let l = w.get("/loyalty").await;
    for (k, n) in [
        ("members", 1),
        ("outstanding", 120),
        ("worth", 120),
        ("adjusted", 120),
        ("used", 0),
    ] {
        assert_eq!(l[k], n, "{k}");
    }
    assert_eq!(l["top"][0]["values"]["name"], "Asha");
    let page = w.get(&format!("/customers/{}", id.as_str().unwrap())).await;
    assert_eq!(page["pointsWorth"], 120);
    assert_eq!(page["points"][0]["values"]["note"], "Welcome");
    w.h.drop().await;
}

#[tokio::test]
async fn reviews_count_when_they_are_shown() {
    let w = shop().await;
    let mug = w.product("Mug", "MUG", "100", 10).await;
    w.delivered(&[("MUG", 1)]).await;
    let rating = async || {
        let p = w.values("products", &mug).await;
        (p["rating"].clone(), p["reviewCount"].clone())
    };
    let review = |rating: i64, email: &str, show: bool| json!({ "product": mug, "reviewer": "Asha", "email": email, "rating": rating, "comment": "Nice", "show": show });
    let a = w
        .done("/reviews", review(5, "asha@example.com", false))
        .await;
    assert_eq!(a["values"]["status"], "pending");
    assert_eq!(a["values"]["verified"], json!(true));
    assert_eq!(rating().await.0, Value::Null);
    let path = format!("/reviews/{}", a["id"].as_str().unwrap());
    let shown = json!({ "status": "published", "reply": "Thank you" });
    let a = w.done(&path, shown).await;
    assert!(a["values"]["repliedAt"].is_string());
    let b = w.done("/reviews", review(4, "", true)).await;
    assert_eq!(b["values"]["verified"], json!(false));
    w.done("/reviews", review(4, "", true)).await;
    assert_eq!(rating().await, (json!(4.3), json!(3)));
    let a = w
        .done(&path, json!({ "status": "hidden", "reply": "" }))
        .await;
    assert_eq!(a["values"]["reply"], Value::Null);
    assert_eq!(a["values"]["repliedAt"], Value::Null);
    assert_eq!(rating().await, (json!(4), json!(2)));
    w.refused(&path, json!({}), BAD, "").await;
    w.refused(&path, json!({ "status": "loved" }), INVALID, "status")
        .await;
    let mut nowhere = review(5, "", false);
    nowhere["product"] = json!("none");
    let mut without = nowhere.clone();
    without["product"] = json!("");
    for (body, field) in [
        (review(6, "", false), "rating"),
        (nowhere, "product"),
        (without, "product"),
    ] {
        w.refused("/reviews", body, INVALID, field).await;
    }
    let path = format!("/reviews/{}", b["id"].as_str().unwrap());
    let delete = async |who: &str| w.call(who, Method::DELETE, &path, None).await.0;
    assert_eq!(delete(&w.member).await, FORBIDDEN);
    assert_eq!(delete(&w.owner).await, OK);
    assert_eq!(delete(&w.owner).await, NOT_FOUND);
    assert_eq!(rating().await.1, 1);
    w.h.drop().await;
}

#[tokio::test]
async fn the_dashboard_adds_up() {
    let w = shop().await;
    let empty = w.get("/dashboard").await;
    assert_eq!((&empty["sales"], &empty["average"]), (&json!(0), &json!(0)));
    assert_eq!(empty["trend"].as_array().unwrap().len(), 30);
    w.product("Mug", "MUG", "100", 10).await;
    w.product("Cup", "CUP", "50.50", 3).await;
    w.order(&[("MUG", 2)], true).await;
    w.order(&[("CUP", 1)], false).await;
    let gone = w.order(&[("MUG", 5)], true).await;
    w.done(&format!("/orders/{}/cancel", id_of(&gone)), json!({}))
        .await;
    let d = w.get("/dashboard?days=7&offset=330").await;
    for (k, v) in [
        ("sales", json!(250.5)),
        ("orders", json!(2)),
        ("units", json!(3)),
        ("average", json!(125.25)),
        ("buyers", json!(1)),
        ("newCustomers", json!(1)),
        ("cancelled", json!(1)),
        ("currency", json!("INR")),
    ] {
        assert_eq!(d[k], v, "{k}");
    }
    let trend = d["trend"].as_array().unwrap();
    assert_eq!((trend.len(), &trend[6]["day"]), (7, &d["to"]));
    assert_eq!(trend[6]["sales"], 250.5);
    assert_eq!(d["topProducts"][0]["name"], "Mug");
    assert_eq!(d["lowStock"][0]["sku"], "CUP");
    assert_eq!(d["byStatus"].as_array().unwrap().len(), 3);
    assert_eq!(d["byChannel"][0]["label"], "Not set");
    for (k, n) in [
        ("pack", 1),
        ("unpaid", 1),
        ("owed", 1),
        ("low", 1),
        ("out", 0),
    ] {
        assert_eq!(d["todo"][k], n, "{k}");
    }
    for q in ["days=5", "offset=9999"] {
        let path = format!("/dashboard?{q}");
        let (s, _) = w.call(&w.member, Method::GET, &path, None).await;
        assert_eq!(s, INVALID, "{q}");
    }
    w.h.drop().await;
}
