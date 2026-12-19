//! Products, variants, stock, categories, brands and the shop settings.

use super::*;
use portal_engine::events::Envelope;

#[tokio::test]
async fn products_are_made_and_changed_with_their_variants() {
    let w = shop().await;
    let cat = w.made("categories", json!({ "name": "Tees" })).await;
    let p = w
        .done(
            "/products",
            json!({
                "values": { "name": "Plain Tee", "category": cat, "tags": ["cotton"] },
                "options": [{ "name": "Size", "values": ["S", "M"] }],
                "variants": [
                    { "options": ["S"], "price": 499.5, "compareAtPrice": 799, "stock": 3 },
                    { "options": ["M"], "price": 550, "sku": "tee-m", "stock": 10, "barcode": "890" },
                ],
                "content": { "highlights": ["Soft"], "specifications": [{ "name": "Cloth", "value": "Cotton" }] },
            }),
        )
        .await;
    let id = id_of(&p);
    let v = &p["record"]["values"];
    assert_eq!((&v["price"], &v["stock"]), (&json!(499.5), &json!(13)));
    assert_eq!(
        (&v["slug"], &v["sku"]),
        (&json!("plain-tee"), &json!("SKU-1001-1"))
    );
    assert_eq!(
        (&v["status"], &v["stockStatus"]),
        (&json!("draft"), &json!("low-stock"))
    );
    assert_eq!(v["codes"], "890 SKU-1001-1 TEE-M");
    assert_eq!(p["record"]["refs"]["category"]["title"], "Tees");
    assert_eq!(p["content"]["highlights"], json!(["Soft"]));
    assert_eq!(w.list("stock-movements").await.len(), 2);
    assert_eq!(w.events("ecomm.products.created").await, 1);
    assert_eq!(w.events("ecomm.stock-movements.created").await, 0);

    // Stock of a variant that is there stays; a removed variant leaves the log; one SKU belongs to one product.
    let m = p["variants"][1]["id"].clone();
    let path = format!("/products/{id}");
    let change = json!({
        "version": 1, "values": { "name": "Tee", "slug": "best tee" },
        "variants": [{ "id": m, "options": ["M"], "price": 600, "stock": 99 }],
    });
    let (s, q) = w
        .call(&w.member, Method::PUT, &path, Some(change.clone()))
        .await;
    assert_eq!(s, OK, "{q}");
    assert_eq!(
        (&q["variants"][0]["stock"], &q["variants"][0]["sku"]),
        (&json!(10), &json!("TEE-M"))
    );
    assert_eq!(q["record"]["values"]["slug"], "best-tee");
    let log = w.list("stock-movements").await;
    assert_eq!(
        (&log[2]["kind"], &log[2]["quantity"], &log[2]["balance"]),
        (&json!("removed"), &json!(-3), &json!(0))
    );
    let (s, v) = w.call(&w.member, Method::PUT, &path, Some(change)).await;
    assert_eq!((s, &v["current"]["version"]), (CONFLICT, &json!(2)));
    let taken =
        json!({ "values": { "name": "Tee" }, "variants": [{ "sku": "tee-m", "price": 1 }] });
    assert!(
        w.refused("/products", taken, INVALID, "variants.0.sku")
            .await
            .contains("Tee")
    );
    let same = json!({ "values": { "name": "Best tee" }, "variants": [{ "price": 1 }] });
    assert_eq!(
        w.done("/products", same.clone()).await["record"]["values"]["slug"],
        "best-tee-2"
    );
    let asked =
        json!({ "values": { "name": "x", "slug": "best-tee" }, "variants": [{ "price": 1 }] });
    w.refused("/products", asked, INVALID, "slug").await;

    let full = w.get(&path).await;
    assert_eq!(
        full["recent"],
        json!({ "orders": 0, "units": 0, "sales": 0 })
    );
    w.h.drop().await;
}

#[tokio::test]
async fn bad_products_name_every_problem() {
    let w = shop().await;
    for (body, status, field) in [
        (
            json!({ "values": { "stock": 4 }, "variants": [{}] }),
            INVALID,
            "stock",
        ),
        (json!({ "values": { "name": "x" } }), INVALID, "variants"),
        (json!({ "values": {}, "variants": [{}] }), INVALID, "name"),
        (
            json!({ "values": { "name": "x", "category": "none" }, "variants": [{}] }),
            INVALID,
            "category",
        ),
        (
            json!({ "values": { "name": "x", "images": ["gone"] }, "variants": [{}] }),
            INVALID,
            "images",
        ),
        (
            json!({ "values": { "name": "x", "lowStockAt": -1 }, "variants": [{}] }),
            INVALID,
            "lowStockAt",
        ),
        (
            json!({ "values": { "name": "x", "productType": "rocket" }, "variants": [{}] }),
            INVALID,
            "productType",
        ),
        (
            json!({ "values": { "name": "x" }, "variants": [{ "price": 1.999 }] }),
            BAD,
            "",
        ),
        (
            json!({ "values": { "name": "x" }, "variants": [{ "cost": -1 }] }),
            BAD,
            "",
        ),
        (json!({ "title": "x" }), BAD, ""),
    ] {
        w.refused("/products", body, status, field).await;
    }
    let (s, _) = w
        .call(&w.member, Method::PUT, "/products/none", Some(json!({})))
        .await;
    assert_eq!(s, NOT_FOUND);
    let (s, _) = w.call(&w.member, Method::GET, "/products/none", None).await;
    assert_eq!(s, NOT_FOUND);
    // The engine's own writes do not touch what the shop works out.
    let (s, _) = w.record(&w.owner, "products", json!({ "name": "x" })).await;
    assert_eq!(s, FORBIDDEN);
    w.h.drop().await;
}

#[tokio::test]
async fn photos_belong_to_the_product() {
    let w = shop().await;
    let png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0\x01\0\0\0\x01\x08\x06\0\0\0";
    let path = format!("/api/o/{ORG}/files");
    let (s, f) = w.h.upload(&path, "tee.png", png, Some(&w.owner)).await;
    assert!(s.is_success(), "{f}");
    let file = f["id"]
        .as_str()
        .or(f["file"]["id"].as_str())
        .unwrap()
        .to_owned();
    let p = w
        .done(
            "/products",
            json!({ "values": { "name": "Tee", "images": [file] }, "variants": [{ "price": 10, "image": file, "sku": "T" }] }),
        )
        .await;
    assert_eq!(p["record"]["values"]["images"][0]["mime"], "image/png");
    assert_eq!(p["variants"][0]["image"], json!(file));
    assert_eq!(w.get("/stock").await["items"][0]["image"], json!(file));
    let (s, p) = w
        .call(
            &w.member,
            Method::PUT,
            &format!("/products/{}", id_of(&p)),
            Some(json!({ "values": { "images": [] } })),
        )
        .await;
    assert_eq!((s, &p["variants"][0]["image"]), (OK, &Value::Null));
    w.h.drop().await;
}

#[tokio::test]
async fn products_go_on_sale_when_they_are_ready() {
    let w = world().await;
    let p = w
        .done(
            "/products",
            json!({ "values": { "name": "Mug" }, "variants": [{ "price": 0, "sku": "MUG" }] }),
        )
        .await;
    let id = id_of(&p);
    let needed: Vec<&str> = p["checks"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|c| c["needed"] == true)
        .filter_map(|c| c["id"].as_str())
        .collect();
    assert_eq!(needed, ["price", "photo", "category"]);
    let status = |status: &str| json!({ "ids": [id, "none"], "status": status });
    let r = w.done("/products/status", status("active")).await;
    assert!(
        r["results"][0]["error"]
            .as_str()
            .unwrap()
            .contains("a price on every variant")
    );
    assert_eq!(r["results"][1]["error"], "No such product.");
    w.settings(json!({ "publishNeeds": ["taxCode", "parcel"] }))
        .await;
    let variant = &p["variants"][0]["id"];
    let needs = |r: &Value, what: &str| r["results"][0]["error"].as_str().unwrap().contains(what);
    let r = w.done("/products/status", status("active")).await;
    assert!(needs(
        &r,
        "a tax code, the weight and size of every variant"
    ));
    let sized = json!({ "values": { "taxCode": "6912" }, "variants": [{ "id": variant, "weight": 300, "length": 12, "width": 9, "height": 10 }] });
    w.call(
        &w.member,
        Method::PUT,
        &format!("/products/{id}"),
        Some(sized),
    )
    .await;
    let r = w.done("/products/status", status("active")).await;
    assert!(needs(&r, "needs a price on every variant."));
    w.settings(json!({ "publishNeeds": [] })).await;
    let price = json!({ "variants": [{ "id": variant, "price": 99 }] });
    w.call(
        &w.member,
        Method::PUT,
        &format!("/products/{id}"),
        Some(price),
    )
    .await;
    let r = w.done("/products/status", status("active")).await;
    assert_eq!(
        (&r["results"][0]["ok"], &r["results"][0]["name"]),
        (&json!(true), &json!("Mug"))
    );
    assert_eq!(w.values("products", &id).await["status"], "active");
    w.done("/products/status", status("active")).await;
    w.refused("/products/status", status("sold"), INVALID, "status")
        .await;
    w.refused(
        "/products/status",
        json!({ "ids": [], "status": "draft" }),
        BAD,
        "",
    )
    .await;
    w.h.drop().await;
}

#[tokio::test]
async fn products_are_copied_and_deleted() {
    let w = shop().await;
    let id = w.product("Mug", "MUG", "250", 4).await;
    let c = w
        .done(&format!("/products/{id}/duplicate"), json!({}))
        .await;
    let v = &c["record"]["values"];
    assert_eq!(
        (&v["name"], &v["status"], &v["stock"]),
        (&json!("Mug (copy)"), &json!("draft"), &json!(0))
    );
    assert_ne!(v["sku"], "MUG");

    let o = w.order(&[("MUG", 1)], false).await;
    let path = format!("/products/{id}");
    let (s, _) = w.call(&w.member, Method::DELETE, &path, None).await;
    assert_eq!(s, FORBIDDEN);
    let (s, v) = w.call(&w.owner, Method::DELETE, &path, None).await;
    assert_eq!(s, CONFLICT, "{v}");
    w.done(&format!("/orders/{}/cancel", id_of(&o)), json!({}))
        .await;
    let (s, v) = w.call(&w.owner, Method::DELETE, &path, None).await;
    assert_eq!(s, OK, "{v}");
    assert_eq!(w.events("ecomm.products.deleted").await, 1);
    // Its SKU and web address are free again.
    w.product("Mug", "MUG", "250", 4).await;
    w.h.drop().await;
}

#[tokio::test]
async fn stock_is_changed_by_hand_and_written_down() {
    let w = shop().await;
    let id = w.product("Mug", "MUG", "250", 10).await;
    let r = w
        .done("/stock", json!({ "lines": [{ "variant": "mug", "change": 5 }], "why": "new-delivery", "note": "Lorry" }))
        .await;
    assert_eq!(
        (&r["lines"][0]["stock"], &r["lines"][0]["change"]),
        (&json!(15), &json!(5))
    );
    w.done(
        "/stock",
        json!({ "lines": [{ "variant": "MUG", "change": -2 }], "why": "damaged" }),
    )
    .await;
    w.done(
        "/stock",
        json!({ "lines": [{ "variant": "MUG", "change": -1 }] }),
    )
    .await;
    w.done(
        "/stock",
        json!({ "lines": [{ "variant": "MUG", "count": 4 }] }),
    )
    .await;
    // A count that finds what was expected changes nothing.
    w.done(
        "/stock",
        json!({ "lines": [{ "variant": "MUG", "count": 4 }] }),
    )
    .await;
    let log = w.list("stock-movements").await;
    let kinds: Vec<&Value> = log.iter().map(|m| &m["kind"]).collect();
    assert_eq!(
        json!(kinds),
        json!(["initial", "received", "damaged", "removed", "counted"])
    );
    assert_eq!(
        (&log[4]["quantity"], &log[4]["balance"], &log[4]["by"]),
        (&json!(-8), &json!(4), &json!("mina@acme.com"))
    );
    assert_eq!(log[1]["reason"], "new-delivery");
    let v = w.values("products", &id).await;
    assert_eq!(
        (&v["stock"], &v["stockStatus"]),
        (&json!(4), &json!("low-stock"))
    );
    // Others hear when it ran low; editing it goes on, because its version stays.
    assert_eq!(w.events("ecomm.products.updated").await, 1);
    let p =
        w.h.records
            .get(ORG, "products", &id)
            .await
            .unwrap()
            .unwrap();
    assert_eq!(p.version, 1);

    let one = |l: Value| json!({ "lines": [l] });
    for (body, status, field) in [
        (json!({ "lines": [] }), BAD, ""),
        (one(json!({ "variant": "MUG" })), INVALID, "lines.0"),
        (
            one(json!({ "variant": "MUG", "change": 1, "count": 1 })),
            INVALID,
            "lines.0",
        ),
        (
            one(json!({ "variant": "MUG", "change": 0 })),
            INVALID,
            "lines.0",
        ),
        (
            one(json!({ "variant": "MUG", "change": -5 })),
            INVALID,
            "lines.0",
        ),
        (
            one(json!({ "variant": "none", "change": 5 })),
            INVALID,
            "lines.0",
        ),
        (
            json!({ "lines": [{ "variant": "MUG", "change": 5 }], "why": "moon" }),
            INVALID,
            "why",
        ),
        (
            json!({ "lines": [{ "variant": "MUG", "change": 5 }, { "variant": "no", "change": 5 }] }),
            INVALID,
            "lines.1",
        ),
    ] {
        w.refused("/stock", body, status, field).await;
    }
    assert_eq!(w.stock_of(&id).await, 4);
    let open = json!({ "values": { "trackStock": false } });
    let (s, p) = w
        .call(
            &w.member,
            Method::PUT,
            &format!("/products/{id}"),
            Some(open),
        )
        .await;
    assert_eq!(
        (s, &p["record"]["values"]["stockStatus"]),
        (OK, &json!("not-tracked"))
    );
    let why = w
        .refused(
            "/stock",
            one(json!({ "variant": "MUG", "change": 5 })),
            INVALID,
            "lines.0",
        )
        .await;
    assert!(why.contains("not tracked"));
    w.h.drop().await;
}

#[tokio::test]
async fn stock_levels_are_listed_the_emptiest_first() {
    let w = shop().await;
    w.product("Big (mug)", "B", "10", 50).await;
    w.product("Cup", "C", "10", 2).await;
    w.product("Dish", "D", "10", 0).await;
    let names = |v: &Value| -> Vec<String> {
        v["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|i| i["name"].as_str().unwrap().to_owned())
            .collect()
    };
    let all = w.get("/stock").await;
    assert_eq!(
        (names(&all), &all["total"]),
        (
            vec!["Dish".into(), "Cup".into(), "Big (mug)".into()],
            &json!(3)
        )
    );
    assert_eq!(all["items"][0]["state"], "out-of-stock");
    assert_eq!(names(&w.get("/stock?only=low").await), ["Dish", "Cup"]);
    assert_eq!(names(&w.get("/stock?only=out&active=true").await), ["Dish"]);
    assert_eq!(names(&w.get("/stock?q=(mug").await), ["Big (mug)"]);
    assert_eq!(
        names(&w.get("/stock?page=2&pageSize=2").await),
        ["Big (mug)"]
    );
    let (s, _) = w
        .call(&w.member, Method::GET, "/stock?only=all", None)
        .await;
    assert_eq!(s, INVALID);
    // A new level for the shop counts at once.
    w.settings(json!({ "lowStockAt": 60 })).await;
    assert_eq!(names(&w.get("/stock?only=low").await).len(), 3);
    let big = w.list("products").await;
    assert_eq!(big[0]["stockStatus"], "low-stock");
    w.h.drop().await;
}

#[tokio::test]
async fn categories_and_brands_keep_their_order() {
    let w = shop().await;
    let a = w
        .made("categories", json!({ "name": "Home & Living" }))
        .await;
    let b = w
        .made("categories", json!({ "name": "Kitchen", "parent": a }))
        .await;
    let c = w
        .made("categories", json!({ "name": "Mugs", "parent": b }))
        .await;
    assert_eq!(w.values("categories", &a).await["slug"], "home-living");
    let again = w
        .made("categories", json!({ "name": "Home & Living" }))
        .await;
    assert_eq!(
        w.values("categories", &again).await["slug"],
        "home-living-2"
    );
    for (values, field) in [
        (json!({ "name": "x", "slug": "Mugs" }), "slug"),
        (json!({ "name": "x", "parent": c }), "parent"),
    ] {
        let (s, v) = w.record(&w.member, "categories", values).await;
        assert_eq!(s, INVALID, "{v}");
        assert!(v["fields"][field].is_string(), "{v}");
    }
    let put = async |id: &str, parent: &str| {
        let path = format!("/api/o/{ORG}/m/categories/{id}");
        let body = json!({ "version": 1, "values": { "name": "Home", "parent": parent } });
        w.h.call(Method::PUT, &path, Some(body), Some(&w.owner))
            .await
    };
    // Not inside itself, also not through what is below it; and no fourth level.
    assert_eq!(put(&a, &a).await.0, INVALID);
    assert_eq!(put(&a, &c).await.0, INVALID);
    assert_eq!(put(&a, &again).await.0, INVALID);
    assert_eq!(put(&c, &a).await.0, OK);
    assert_eq!(put(&again, &c).await.0, OK);

    let brand = w.made("brands", json!({ "name": "Mitra" })).await;
    w.done(
        "/products",
        json!({ "values": { "name": "Mug", "category": c, "brand": brand }, "variants": [{}] }),
    )
    .await;
    let delete = async |module: &str, id: &str| {
        let path = format!("/api/o/{ORG}/m/{module}/{id}");
        w.h.call(Method::DELETE, &path, None, Some(&w.owner)).await
    };
    for (module, id, why) in [
        ("categories", &c, "1 product"),
        ("brands", &brand, "1 product"),
        ("categories", &a, "inside it"),
    ] {
        let (s, v) = delete(module, id).await;
        assert_eq!(s, CONFLICT, "{v}");
        assert!(v["error"].as_str().unwrap().contains(why), "{v}");
    }
    assert!(delete("categories", &b).await.0.is_success());
    let spare = w.made("brands", json!({ "name": "Spare" })).await;
    assert!(delete("brands", &spare).await.0.is_success());
    w.h.drop().await;
}

#[tokio::test]
async fn rates_are_for_owners_and_admins() {
    let w = shop().await;
    let (s, v) = w
        .record(
            &w.member,
            "tax-rates",
            json!({ "name": "GST 5", "rate": 5 }),
        )
        .await;
    assert_eq!(s, FORBIDDEN, "{v}");
    // Nor through a workflow that runs as a member; one of an owner may.
    for (id, person, rates) in [("a1", "mina@acme.com", 0), ("a2", "olga@acme.com", 1)] {
        let ask = json!({ "portal": "ecomm", "module": "tax-rates", "action": "create", "person": person,
            "values": { "name": "GST 12", "rate": 12 } });
        let data = json!({ "id": id, "values": ask });
        let kind = "workflows.record-actions.created";
        w.h.send(Envelope::new(kind, "workflows", ORG, person, 0, data))
            .await;
        assert_eq!(w.list("tax-rates").await.len(), rates, "{person}");
    }
    for (module, values, field) in [
        ("tax-rates", json!({ "name": "x", "rate": 101 }), "rate"),
        ("tax-rates", json!({ "name": "x", "rate": 1.234 }), "rate"),
        (
            "shipping-rates",
            json!({ "name": "x", "amount": 5, "minSubtotal": 10, "maxSubtotal": 9 }),
            "maxSubtotal",
        ),
        (
            "shipping-rates",
            json!({ "name": "x", "amount": 5, "maxWeight": -1 }),
            "maxWeight",
        ),
    ] {
        let (s, v) = w.record(&w.owner, module, values).await;
        assert_eq!(s, INVALID, "{v}");
        assert!(v["fields"][field].is_string(), "{v}");
    }
    let tax = w
        .made("tax-rates", json!({ "name": "GST 5", "rate": 5 }))
        .await;
    let ship = w
        .made(
            "shipping-rates",
            json!({ "name": "Standard", "amount": 50 }),
        )
        .await;
    let p = w
        .done(
            "/products",
            json!({ "values": { "name": "Mug", "taxRate": tax }, "variants": [{}] }),
        )
        .await;
    let path = format!("/api/o/{ORG}/m/tax-rates/{tax}");
    let (s, v) = w.h.call(Method::DELETE, &path, None, Some(&w.owner)).await;
    assert_eq!(s, CONFLICT, "{v}");
    let (s, _) = w
        .call(
            &w.owner,
            Method::DELETE,
            &format!("/products/{}", id_of(&p)),
            None,
        )
        .await;
    assert_eq!(s, OK);
    let (s, _) = w.h.call(Method::DELETE, &path, None, Some(&w.owner)).await;
    assert!(s.is_success());
    let path = format!("/api/o/{ORG}/m/shipping-rates/{ship}");
    let (s, _) = w.h.call(Method::DELETE, &path, None, Some(&w.member)).await;
    assert_eq!(s, FORBIDDEN);
    w.h.drop().await;
}

#[tokio::test]
async fn settings_are_kept_per_organization() {
    let w = world().await;
    let s = w.get("/settings").await;
    assert_eq!(
        (&s["version"], &s["open"], &s["orderPrefix"]),
        (&json!(0), &json!(true), &json!("ORD-"))
    );
    let (code, _) = w
        .call(
            &w.member,
            Method::PUT,
            "/settings",
            Some(json!({ "open": false })),
        )
        .await;
    assert_eq!(code, FORBIDDEN);
    let s = w
        .settings(json!({ "version": 0, "shopName": "Mitra", "minOrder": 99.5 }))
        .await;
    assert_eq!((&s["version"], &s["minOrder"]), (&json!(1), &json!(99.5)));
    let (code, v) = w
        .call(
            &w.owner,
            Method::PUT,
            "/settings",
            Some(json!({ "version": 0, "open": false })),
        )
        .await;
    assert_eq!(
        (code, &v["current"]["shopName"]),
        (CONFLICT, &json!("Mitra"))
    );
    let (code, v) = w
        .call(
            &w.owner,
            Method::PUT,
            "/settings",
            Some(json!({ "email": "x" })),
        )
        .await;
    assert_eq!(code, INVALID, "{v}");
    let (code, _) = w
        .call(
            &w.owner,
            Method::PUT,
            "/settings",
            Some(json!({ "colour": "x" })),
        )
        .await;
    assert_eq!(code, BAD);
    let (_, o) =
        w.h.call(
            Method::GET,
            "/api/o/other/shop/settings",
            None,
            Some(&w.other),
        )
        .await;
    assert_eq!(o["shopName"], "");
    w.h.drop().await;
}

#[tokio::test]
async fn other_organizations_see_nothing() {
    let w = shop().await;
    let id = w.product("Mug", "MUG", "250", 4).await;
    for path in [
        "/dashboard",
        "/settings",
        "/stock",
        "/loyalty",
        &format!("/products/{id}"),
    ] {
        let (s, _) = w.call(&w.other, Method::GET, path, None).await;
        assert_eq!(s, FORBIDDEN, "{path}");
        let (s, _) =
            w.h.call(Method::GET, &format!("/api/o/{ORG}/shop{path}"), None, None)
                .await;
        assert_eq!(s, StatusCode::UNAUTHORIZED, "{path}");
    }
    let theirs = |path: &str| format!("/api/o/other/shop{path}");
    let (s, _) =
        w.h.call(
            Method::GET,
            &theirs(&format!("/products/{id}")),
            None,
            Some(&w.other),
        )
        .await;
    assert_eq!(s, NOT_FOUND);
    let (_, v) =
        w.h.call(Method::GET, &theirs("/stock"), None, Some(&w.other))
            .await;
    assert_eq!(v["total"], 0);
    let body = json!({ "name": "x", "lines": [{ "variant": "MUG", "quantity": 1 }] });
    let (s, v) =
        w.h.call(Method::POST, &theirs("/orders"), Some(body), Some(&w.other))
            .await;
    assert_eq!(s, INVALID, "{v}");
    // The same SKU may be used by another organization.
    let body = json!({ "values": { "name": "Mug" }, "variants": [{ "sku": "MUG" }] });
    let (s, v) =
        w.h.call(
            Method::POST,
            &theirs("/products"),
            Some(body),
            Some(&w.other),
        )
        .await;
    assert_eq!(s, OK, "{v}");
    w.h.drop().await;
}

#[tokio::test]
async fn goods_past_their_date_are_not_sold() {
    let w = super::store::open_shop().await;
    let day = crate::util::day_in;
    let make = |more: Value| {
        let mut v = json!({ "sku": "JAM", "price": 10, "stock": 40 });
        v.as_object_mut()
            .unwrap()
            .extend(more.as_object().unwrap().clone());
        json!({ "values": { "name": "Jam", "status": "active" }, "variants": [v] })
    };
    for (bad, field) in [
        (json!({ "expiresOn": "soon" }), "expiresOn"),
        (
            json!({ "madeOn": "2026-02-02", "expiresOn": "2026-02-01" }),
            "expiresOn",
        ),
        (json!({ "least": -1 }), "least"),
        (json!({ "least": 5, "most": 4 }), "most"),
    ] {
        let field = format!("variants.0.{field}");
        w.refused("/products", make(bad), INVALID, &field).await;
    }
    let jam = make(
        json!({ "batch": "B-7", "madeOn": "2026-01-01", "expiresOn": day(5), "least": 2, "most": 6 }),
    );
    let v = w.done("/products", jam).await;
    let path = format!("/products/{}", id_of(&v));
    let one = &v["variants"][0];
    assert_eq!(
        (&one["batch"], &one["expired"]),
        (&json!("B-7"), &json!(false))
    );
    // It is told in time.
    let soon = w.get("/stock?only=expiring").await;
    assert_eq!(
        (&soon["total"], &soon["items"][0]["batch"]),
        (&json!(1), &json!("B-7"))
    );
    assert_eq!(w.get("/dashboard").await["todo"]["expiring"], 1);

    let order = |n: i64| json!({ "lines": [{ "variant": "JAM", "quantity": n }] });
    for n in [1, 7] {
        let why = w
            .refused("/orders/quote", order(n), INVALID, "lines.0")
            .await;
        assert_eq!(why, "Order 2 to 6 of one variant.");
    }
    let line = async |n: i64| w.sent("/cart", order(n)).await["lines"][0].clone();
    assert_eq!(line(1).await["problem"], "Order at least 2.");
    assert_eq!(line(7).await["problem"], "Only 6 can be ordered.");
    assert!(line(2).await["problem"].is_null());
    let shown = w.seen("/products/jam").await["variants"][0].clone();
    assert_eq!(
        (&shown["least"], &shown["most"], &shown["soldOut"]),
        (&json!(2), &json!(6), &json!(false))
    );
    // The day passes: nobody can order it any more, on the page or at the desk.
    let mut old = v["variants"][0].clone();
    for k in ["label", "stock", "expired"] {
        old.as_object_mut().unwrap().remove(k);
    }
    old["expiresOn"] = json!(day(-1));
    let (s, v) = w
        .call(
            &w.member,
            Method::PUT,
            &path,
            Some(json!({ "variants": [old] })),
        )
        .await;
    assert_eq!((s, &v["variants"][0]["expired"]), (OK, &json!(true)), "{v}");
    assert_eq!(line(2).await["problem"], "Sold out.");
    assert_eq!(
        w.seen("/products/jam").await["variants"][0]["soldOut"],
        json!(true)
    );
    let why = w.refused("/orders", order(2), INVALID, "lines.0").await;
    assert!(why.contains("past its date"), "{why}");
    w.h.drop().await;
}

#[tokio::test]
async fn a_product_remembers_what_happened() {
    let w = super::store::open_shop().await;
    let id = w.product("Mug", "MUG", "100", 10).await;
    let path = format!("/products/{id}/activity");
    for _ in 0..4 {
        w.seen("/products/mug").await;
    }
    w.order(&[("MUG", 2)], true).await;
    let change = json!({ "values": { "name": "Big mug", "featured": true, "tags": ["new"] } });
    let product = format!("/products/{id}");
    let (s, _) = w
        .call(&w.member, Method::PUT, &product, Some(change.clone()))
        .await;
    assert_eq!(s, OK);
    let (s, _) = w.call(&w.member, Method::PUT, &product, Some(change)).await;
    assert_eq!(s, OK, "nothing new is not written down");
    w.done(
        "/products/status",
        json!({ "ids": [id], "status": "draft" }),
    )
    .await;
    let v = w.get(&path).await;
    let days = v["days"].as_array().unwrap();
    assert_eq!(days.len(), 30);
    let today = &days[29];
    assert_eq!(
        (
            &today["views"],
            &today["units"],
            &today["sales"],
            &today["in"],
            &today["out"]
        ),
        (&json!(4), &json!(2), &json!(200), &json!(10), &json!(2))
    );
    assert_eq!((&v["views"], &v["rate"]), (&json!(4), &json!(50)));
    let said: Vec<&Value> = v["changes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| &c["what"])
        .collect();
    assert_eq!(said.len(), 2, "{v}");
    assert!(said[1].to_string().contains("Name: Mug to Big mug"), "{v}");
    assert!(said[0].to_string().contains("active to draft"), "{v}");
    assert_eq!(v["changes"][0]["by"], "mina@acme.com");
    let (s, _) = w.call(&w.other, Method::GET, &path, None).await;
    assert_ne!(s, OK);
    let (s, _) = w
        .call(&w.member, Method::GET, "/products/none/activity", None)
        .await;
    assert_eq!(s, NOT_FOUND);
    let mut t = super::tools::Tools(w.h.mcp().await);
    assert_eq!(
        t.read("get_product_activity", json!({ "id": id })).await["views"],
        4
    );
    w.h.drop().await;
}
