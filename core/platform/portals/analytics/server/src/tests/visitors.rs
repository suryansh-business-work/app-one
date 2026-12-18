//! Visits from a website: what the public address takes and refuses, and the visitor reports with known numbers.

use super::*;
use crate::period::{DAY_MS, parse_instant};

const CHROME: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36";
const PHONE: &str = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1";
const SITE: &str = "https://www.shop.example.test";

impl World {
    /// A batch as a browser sends it.
    pub(super) async fn browse(
        &self,
        key: &str,
        headers: &[(&str, &str)],
        body: &Value,
    ) -> (StatusCode, Value) {
        let mut req = Request::builder()
            .method(Method::POST)
            .uri("/api/analytics/ingest")
            .header("content-type", "application/json")
            .header(KEY_HEADER, key);
        for (k, v) in headers {
            req = req.header(*k, *v);
        }
        let req = req.body(Body::from(body.to_string())).unwrap();
        let res = self.h.app.clone().oneshot(req).await.unwrap();
        let status = res.status();
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        (
            status,
            serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        )
    }

    pub(super) async fn website(&self) -> String {
        let source = self
            .seed(
                "sources",
                json!({ "name": "Shop", "kind": "website", "domain": "shop.example.test", "status": "active" }),
            )
            .await;
        self.key_for(&source).await
    }

    pub(super) async fn save_settings(&self, change: Value) {
        let (_, mut now) = self.get("/analytics/settings").await;
        for (k, v) in change.as_object().unwrap() {
            now[k] = v.clone();
        }
        let (s, out) = self
            .call(&self.owner, Method::PUT, "/analytics/settings", Some(now))
            .await;
        assert_eq!(s, StatusCode::OK, "{out}");
    }

    pub(super) async fn stored(&self) -> u64 {
        store::coll(&self.h.records.db, store::EVENTS)
            .count_documents(doc! { "orgId": ORG })
            .await
            .unwrap()
    }
}

fn ev(id: &str, session: &str, name: &str, at: &str) -> Value {
    json!({ "eventName": name, "clientEventId": id, "sessionId": session, "occurredAt": at, "platform": "web", "screenName": "Home", "path": "/" })
}

fn one(device: &str, context: Value, events: Vec<Value>) -> Value {
    json!({ "deviceId": device, "context": context, "events": events })
}

#[tokio::test]
async fn a_website_key_takes_only_its_own_visitors() {
    let w = world().await;
    let key = w.website().await;
    let batch = |id: &str, name: &str| one("dev-1", Value::Null, vec![ev(id, "s1", name, &ago(5))]);
    let ok = [("origin", SITE), ("user-agent", CHROME)];

    let (s, took) = w.browse(&key, &ok, &batch("e1", "screen_view")).await;
    assert_eq!(
        (s, took["accepted"].as_u64()),
        (StatusCode::ACCEPTED, Some(1))
    );
    // The same key copied onto another site, or into a page with no site of its own, is refused.
    for origin in [
        "https://copy.test",
        "https://shop.example.test.copy.test",
        "null",
    ] {
        let (s, _) = w
            .browse(&key, &[("origin", origin)], &batch("e2", "screen_view"))
            .await;
        assert_eq!(s, StatusCode::FORBIDDEN, "{origin}");
    }
    // Someone who asked not to be tracked, and a search engine's robot, are answered and not stored.
    for (name, value) in [
        ("dnt", "1"),
        ("sec-gpc", "1"),
        ("user-agent", "Mozilla/5.0 (compatible; Googlebot/2.1)"),
    ] {
        let (s, took) = w
            .browse(
                &key,
                &[("origin", SITE), (name, value)],
                &batch("e3", "screen_view"),
            )
            .await;
        assert_eq!(
            (s, took["accepted"].as_u64(), took["dropped"].as_u64()),
            (StatusCode::ACCEPTED, Some(0), Some(1)),
            "{name}"
        );
    }
    assert_eq!(w.stored().await, 1);
    // A signed-in browser's cookie changes nothing: only the key is read.
    let (s, _) = w
        .browse(
            "pak_wrong",
            &[
                ("origin", SITE),
                ("cookie", &format!("dashapp_session={}", w.owner)),
            ],
            &batch("e4", "screen_view"),
        )
        .await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    // Neither the address nor the full User-Agent is kept.
    w.browse(
        &key,
        &[
            ("origin", SITE),
            ("user-agent", CHROME),
            ("x-real-ip", "203.0.113.77"),
        ],
        &batch("e5", "screen_view"),
    )
    .await;
    for name in [store::EVENTS, store::SESSIONS] {
        let kept = store::coll(&w.h.records.db, name)
            .find_one(doc! { "orgId": ORG })
            .sort(doc! { "_id": -1 })
            .await
            .unwrap()
            .unwrap()
            .to_string();
        assert!(!kept.contains("203.0.113.77") && !kept.contains("AppleWebKit"));
    }

    // Two requests with the same events at the same moment store and count them once.
    let twice = one(
        "dev-9",
        Value::Null,
        (0..8)
            .map(|i| ev(&format!("r{i}"), "s9", "screen_view", &ago(3)))
            .collect(),
    );
    let answers = futures::future::join_all((0..4).map(|_| w.browse(&key, &ok, &twice))).await;
    let accepted: u64 = answers
        .iter()
        .map(|(s, a)| {
            assert_eq!(*s, StatusCode::ACCEPTED, "{a}");
            a["accepted"].as_u64().unwrap()
        })
        .sum();
    assert_eq!(accepted, 8);
    let (_, session) = w.get("/analytics/sessions/s9").await;
    assert_eq!(session["session"]["events"], 8);
    w.h.drop().await;
}

#[tokio::test]
async fn visitors_are_counted_once_and_goals_credited() {
    let w = world().await;
    let key = w.website().await;
    let search = json!({ "referrer": "https://www.google.com/", "landingPath": "/offers?gclid=secret", "language": "en-IN", "timeZone": "Asia/Kolkata" });
    let campaign = json!({ "referrer": "https://l.instagram.com/", "utmSource": "instagram", "utmMedium": "cpc", "utmCampaign": "Diwali", "timeZone": "Europe/London", "language": "fr" });
    let computer = [("origin", SITE), ("user-agent", CHROME)];
    let phone = [("origin", SITE), ("user-agent", PHONE)];
    let send = async |headers: &[(&str, &str)], body: Value| {
        let (s, out) = w.browse(&key, headers, &body).await;
        assert_eq!(s, StatusCode::ACCEPTED, "{out}");
    };
    // Asha: two visits by search on a computer, then one by an ad on the same computer, where she buys.
    send(
        &computer,
        one(
            "asha-pc",
            search.clone(),
            vec![
                ev("a1", "a-1", "screen_view", &ago(300)),
                ev("a2", "a-1", "screen_view", &ago(299)),
            ],
        ),
    )
    .await;
    send(
        &computer,
        one(
            "asha-pc",
            search.clone(),
            vec![ev("a3", "a-2", "screen_view", &ago(200))],
        ),
    )
    .await;
    let mut buy = ev("a5", "a-3", "purchase", &ago(98));
    buy["properties"] = json!({ "value": 499.5 });
    buy["userId"] = json!("asha");
    send(
        &computer,
        one(
            "asha-pc",
            campaign.clone(),
            vec![ev("a4", "a-3", "screen_view", &ago(100)), buy.clone()],
        ),
    )
    .await;
    // The same purchase sent again, and a later batch that names another campaign: neither changes anything.
    send(&computer, one("asha-pc", search.clone(), vec![buy])).await;
    // Ravi: one visit by the ad on a phone. Someone typed the address on another phone.
    send(
        &phone,
        one(
            "ravi-phone",
            campaign,
            vec![ev("b1", "b-1", "screen_view", &ago(50))],
        ),
    )
    .await;
    send(
        &phone,
        one(
            "new-phone",
            json!({}),
            vec![ev("c1", "c-1", "screen_view", &ago(40))],
        ),
    )
    .await;

    let (s, r) = w.get("/analytics/traffic?days=7").await;
    assert_eq!(s, StatusCode::OK, "{r}");
    let tile = |r: &Value, key: &str| {
        r["tiles"]
            .as_array()
            .unwrap()
            .iter()
            .find(|t| t["key"] == key)
            .unwrap()["value"]
            .clone()
    };
    assert_eq!(
        tile(&r, "traffic-visitors"),
        3.0,
        "Asha is one person over three visits"
    );
    assert_eq!(tile(&r, "traffic-sessions"), 5.0);
    assert_eq!(
        (tile(&r, "traffic-goals"), tile(&r, "traffic-value")),
        (json!(1.0), json!(499.5))
    );
    let rows = |r: &Value, dimension: &str| -> Vec<(String, i64, i64, i64)> {
        r["groups"][dimension]
            .as_array()
            .unwrap()
            .iter()
            .map(|g| {
                let n = |k: &str| g[k].as_i64().unwrap();
                (
                    g["key"].as_str().unwrap().to_owned(),
                    n("visitors"),
                    n("sessions"),
                    n("goals"),
                )
            })
            .collect()
    };
    let row = |k: &str, v, s, g| (k.to_owned(), v, s, g);
    assert_eq!(
        rows(&r, "channel"),
        [
            row("paid", 2, 2, 1),
            row("direct", 1, 1, 0),
            row("search", 1, 2, 0)
        ]
    );
    assert_eq!(
        rows(&r, "country"),
        [row("GB", 2, 2, 1), row("", 1, 1, 0), row("IN", 1, 2, 0)]
    );
    assert_eq!(
        rows(&r, "device"),
        [row("phone", 2, 2, 0), row("desktop", 1, 3, 1)]
    );
    assert_eq!(rows(&r, "campaign")[0].0, "Diwali");
    assert_eq!(
        rows(&r, "landing")[1],
        row("/offers", 1, 2, 0),
        "no query is kept"
    );
    assert_eq!(
        rows(&r, "browser"),
        [row("Safari", 2, 2, 0), row("Chrome", 1, 3, 1)]
    );

    // Credited to the first visit ever, the purchase belongs to the search that brought her.
    let (_, first) = w.get("/analytics/traffic?days=7&credit=first").await;
    let search_row = first["groups"]["channel"]
        .as_array()
        .unwrap()
        .iter()
        .find(|g| g["key"] == "search")
        .cloned()
        .unwrap();
    assert_eq!(
        (
            search_row["goals"].as_i64(),
            search_row["value"].as_f64(),
            search_row["goalRate"].as_f64()
        ),
        (Some(1), Some(499.5), None)
    );

    // Narrowed to one value, and to visits that never told.
    let (_, gb) = w
        .get("/analytics/traffic?days=7&country=GB&device=desktop")
        .await;
    assert_eq!(
        (tile(&gb, "traffic-visitors"), tile(&gb, "traffic-goals")),
        (json!(1.0), json!(1.0))
    );
    let (_, none) = w.get("/analytics/traffic?days=7&country=(none)").await;
    assert_eq!(
        (
            tile(&none, "traffic-sessions"),
            tile(&none, "traffic-goals")
        ),
        (json!(1.0), json!(0.0))
    );
    for bad in [
        "credit=half",
        "country=",
        "compare=decade",
        "preset=someday",
    ] {
        assert_eq!(
            w.get(&format!("/analytics/traffic?{bad}")).await.0,
            StatusCode::BAD_REQUEST,
            "{bad}"
        );
    }
    // Other goals, chosen by the organization.
    w.save_settings(json!({ "goalEvents": ["screen_view"] }))
        .await;
    let (_, views) = w.get("/analytics/traffic?days=7").await;
    assert_eq!(tile(&views, "traffic-goals"), 6.0);

    // Live: only what happened in the last minutes counts as now.
    let (_, live) = w.get("/analytics/live").await;
    assert_eq!(
        (
            live["activeNow"].as_i64(),
            live["feed"].as_array().unwrap().len()
        ),
        (Some(0), 0)
    );
    send(
        &phone,
        one(
            "ravi-phone",
            json!({}),
            vec![ev("b2", "b-2", "screen_view", &ago(1))],
        ),
    )
    .await;
    send(
        &phone,
        one(
            "ravi-phone",
            json!({}),
            vec![ev("b3", "b-2", "element_click", &ago(0))],
        ),
    )
    .await;
    let (s, live) = w.get("/analytics/live").await;
    assert_eq!(s, StatusCode::OK, "{live}");
    assert_eq!(
        (live["activeNow"].as_i64(), live["sessions"].as_i64()),
        (Some(1), Some(1))
    );
    assert_eq!(live["screens"], json!([{ "key": "Home", "count": 1 }]));
    assert_eq!(live["devices"][0]["key"], "phone");

    // Another organization's owner reads none of it.
    let other = sso("eve@other.com", false);
    for path in [
        "/analytics/traffic",
        "/analytics/live",
        "/analytics/settings",
        "/analytics/sessions",
    ] {
        assert_eq!(
            w.call(&other, Method::GET, path, None).await.0,
            StatusCode::FORBIDDEN,
            "{path}"
        );
    }
    w.h.drop().await;
}

#[tokio::test]
async fn days_are_the_organizations_and_compare_with_last_year() {
    let w = world().await;
    let key = w.website().await;
    let now = store::now();
    // 20:00 UTC two days ago is already the next day in India.
    let late = (now / DAY_MS - 2) * DAY_MS + 20 * 3_600_000;
    w.browse(
        &key,
        &[("origin", SITE)],
        &one(
            "d1",
            json!({}),
            vec![ev("e1", "s1", "screen_view", &iso(late))],
        ),
    )
    .await;
    let seen_on = async || {
        let (_, r) = w.get("/analytics/traffic?days=7&offset=0").await;
        let counts = r["series"]["counts"].as_array().unwrap();
        let i = counts.iter().position(|c| c == 1).unwrap();
        (
            r["series"]["buckets"][i].as_str().unwrap().to_owned(),
            counts.iter().filter(|c| **c == 1).count(),
        )
    };
    assert_eq!(seen_on().await, (crate::period::day_key(late, 0), 1));
    w.save_settings(json!({ "utcOffsetMinutes": 330 })).await;
    assert_eq!(
        seen_on().await,
        (crate::period::day_key(late, 330), 1),
        "the organization's zone wins"
    );

    // A payment on the same day last year is what this year's is compared with; the months between are neither.
    let day = crate::period::day_key(now, 330);
    let (year, rest) = day.split_once('-').unwrap();
    let last_year = if rest == "02-29" { "02-28" } else { rest };
    let before = format!("{}-{last_year}", year.parse::<i64>().unwrap() - 1);
    for (reference, on, amount) in [
        ("now", day.clone(), 300),
        ("then", before, 200),
        (
            "between",
            crate::period::day_key(now - 60 * DAY_MS, 330),
            999,
        ),
    ] {
        w.seed(
            "revenue",
            json!({ "reference": reference, "amount": amount, "status": "captured", "paidOn": on }),
        )
        .await;
    }
    let (s, b) = w
        .get("/analytics/board/revenue?preset=today&compare=year")
        .await;
    assert_eq!(s, StatusCode::OK, "{b}");
    assert_eq!(b["window"]["compare"], "year");
    let t = b["board"]["tiles"]
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["key"] == "revenue-collected")
        .unwrap();
    assert_eq!(
        (t["value"].as_f64(), t["previous"].as_f64()),
        (Some(300.0), Some(200.0))
    );
    w.h.drop().await;
}

#[tokio::test]
async fn tracking_is_stopped_narrowed_and_old_events_deleted() {
    let w = world().await;
    let key = w.website().await;
    let (s, bad) = w
        .call(
            &w.owner,
            Method::PUT,
            "/analytics/settings",
            Some(json!({ "retentionDays": 5, "excludedPaths": ["admin"] })),
        )
        .await;
    assert_eq!(
        (s, bad["fields"].as_object().unwrap().len()),
        (StatusCode::UNPROCESSABLE_ENTITY, 2)
    );
    let (s, _) = w
        .call(
            &w.member,
            Method::PUT,
            "/analytics/settings",
            Some(json!({})),
        )
        .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let send = async |id: &str, name: &str, path: &str| {
        let mut e = ev(id, "s1", name, &ago(5));
        e["path"] = json!(path);
        let (s, took) = w
            .browse(&key, &[("origin", SITE)], &one("d1", json!({}), vec![e]))
            .await;
        assert_eq!(s, StatusCode::ACCEPTED);
        took["accepted"].as_u64().unwrap()
    };
    w.save_settings(json!({ "collecting": false })).await;
    assert_eq!(send("e1", "screen_view", "/").await, 0);
    w.save_settings(
        json!({ "collecting": true, "excludedEvents": ["scroll"], "excludedPaths": ["/admin"] }),
    )
    .await;
    assert_eq!(
        send("e1", "screen_view", "/").await,
        1,
        "the same event is taken once tracking is on again"
    );
    assert_eq!(send("e2", "scroll", "/").await, 0);
    assert_eq!(send("e3", "screen_view", "/admin/users?x=1").await, 0);
    assert_eq!(send("e4", "screen_view", "/administration").await, 1);

    // Nothing is deleted until the organization says how long to keep; then only what is older, and only its own.
    let old = DateTime::from_millis(parse_instant("2020-01-01T00:00:00Z").unwrap());
    let db = &w.h.records.db;
    for org in [ORG, "globex"] {
        store::coll(db, store::EVENTS).insert_one(doc! { "_id": format!("old-{org}"), "orgId": org, "deviceId": "d", "clientEventId": "old", "occurredAt": old }).await.unwrap();
        store::coll(db, store::SESSIONS).insert_one(doc! { "_id": format!("old-{org}"), "orgId": org, "sessionId": "old", "startedAt": old }).await.unwrap();
    }
    let now = store::now();
    assert_eq!(crate::settings::sweep(db, ORG, now).await.unwrap(), (0, 0));
    w.save_settings(json!({ "retentionDays": 30 })).await;
    assert!(
        w.h.run_schedules()
            .await
            .contains(&"analytics.sweep".to_owned())
    );
    assert_eq!(w.stored().await, 2);
    let left = store::coll(db, store::EVENTS)
        .count_documents(doc! { "orgId": "globex" })
        .await
        .unwrap();
    assert_eq!(left, 1);
    w.h.drop().await;
}

#[tokio::test]
async fn problem_visits_are_listed_a_page_at_a_time() {
    let w = world().await;
    let key = w.website().await;
    for i in 0..5 {
        let name = [
            "screen_view",
            "render_error",
            "rage_click",
            "screen_view",
            "screen_view",
        ][i];
        let mut e = ev(
            &format!("e{i}"),
            &format!("s{i}"),
            name,
            &ago(10 + i as i64),
        );
        if i == 4 {
            e["userId"] = json!("u-1");
        }
        w.browse(
            &key,
            &[("origin", SITE)],
            &one(&format!("d{i}"), json!({}), vec![e]),
        )
        .await;
    }
    let ids = async |q: &str| {
        let (s, r) = w.get(&format!("/analytics/sessions?days=7&{q}")).await;
        assert_eq!(s, StatusCode::OK, "{r}");
        let list: Vec<String> = r["sessions"]
            .as_array()
            .unwrap()
            .iter()
            .map(|s| s["sessionId"].as_str().unwrap().to_owned())
            .collect();
        (r["total"].as_i64().unwrap(), list.join(" "))
    };
    assert_eq!(ids("pageSize=2&page=2").await, (5, "s2 s3".into()));
    assert_eq!(ids("problem=errors").await, (1, "s1".into()));
    assert_eq!(ids("problem=frustration").await, (1, "s2".into()));
    assert_eq!(ids("problem=any").await, (2, "s1 s2".into()));
    assert_eq!(ids("person=u-1").await, (1, "s4".into()));
    assert_eq!(ids("person=d:d0").await, (1, "s0".into()));
    assert_eq!(
        w.get("/analytics/sessions?problem=slow").await.0,
        StatusCode::BAD_REQUEST
    );
    w.h.drop().await;
}

#[tokio::test]
async fn assistants_read_the_reports_and_change_settings_only_when_confirmed() {
    let w = world().await;
    let source = w
        .seed(
            "sources",
            json!({ "name": "Web app", "kind": "web-app", "status": "active" }),
        )
        .await;
    let key = w.key_for(&source).await;
    w.ingest(Some(&key), None, visit()).await;
    w.seed("revenue", json!({ "reference": "P-1", "amount": 1000, "status": "captured", "paidOn": crate::period::day_key(store::now(), 0) })).await;
    let alert = w.seed("alerts", json!({ "name": "Big day", "tile": "revenue-collected", "condition": "above", "threshold": 500, "days": "7", "recipients": ["olga@acme.com"], "active": true })).await;
    let mut mcp = w.h.mcp().await;
    mcp.tools().await;
    let week = json!({ "days": 7 });
    for (tool, args, at, want) in [
        (
            "get_visitors_report",
            json!({ "period": week, "filters": { "channel": "(none)" } }),
            "/tiles/0/value",
            json!(1.0),
        ),
        ("get_live_visitors", json!({}), "/activeNow", json!(0)),
        (
            "get_product_overview",
            json!({ "period": week }),
            "/overview/now/events",
            json!(5),
        ),
        (
            "get_tracked_events",
            json!({ "period": week, "name": "purchase" }),
            "/recent/0/actor",
            json!("u-1"),
        ),
        (
            "get_screen_report",
            json!({ "period": week, "name": "Home" }),
            "/detail/views",
            json!(1),
        ),
        (
            "get_click_report",
            json!({ "period": week }),
            "/elements/0/clicks",
            json!(1),
        ),
        (
            "list_visits",
            json!({ "period": week, "person": "u-1" }),
            "/total",
            json!(1),
        ),
        (
            "compute_funnel",
            json!({ "period": week, "steps": ["screen:Home", "event:purchase"] }),
            "/result/1/entered",
            json!(1),
        ),
        (
            "get_retention",
            json!({ "period": week, "signed_up": true, "weekly": true }),
            "/retention/rows/0/size",
            json!(1),
        ),
        (
            "get_time_spent",
            json!({ "period": week }),
            "/timeSpent/sessions",
            json!(1),
        ),
        (
            "list_active_people",
            json!({ "period": week, "search": "u-" }),
            "/total",
            json!(1),
        ),
        (
            "get_business_dashboard",
            json!({ "dashboard": "revenue", "period": week }),
            "/board/tiles/0/value",
            json!(1000.0),
        ),
        (
            "get_tracking_settings",
            json!({}),
            "/samplePercent",
            json!(100),
        ),
    ] {
        let mut args = args;
        args["org"] = json!(ORG);
        let out = mcp
            .call(tool, args)
            .await
            .unwrap_or_else(|e| panic!("{tool}: {e}"));
        assert_eq!(out.pointer(at), Some(&want), "{tool}: {out}");
    }
    let refused = mcp
        .call(
            "get_business_dashboard",
            json!({ "org": ORG, "dashboard": "testing" }),
        )
        .await;
    assert!(refused.unwrap_err().contains("platform team"));
    let change = json!({ "org": ORG, "reason": "The owner asked for it", "sample_percent": 50, "retention_days": 0 });
    assert!(
        mcp.call("update_tracking_settings", change.clone())
            .await
            .is_err(),
        "asks first"
    );
    let mut yes = change;
    yes["confirm"] = json!(true);
    let out = mcp.call("update_tracking_settings", yes).await.unwrap();
    assert_eq!(
        (out["samplePercent"].as_i64(), &out["goalEvents"]),
        (Some(50), &json!(["sign_up", "purchase"]))
    );
    let reason = "The owner asked for it";
    let out = mcp
        .call(
            "check_alert_now",
            json!({ "org": ORG, "reason": reason, "alert_id": alert }),
        )
        .await
        .unwrap();
    assert_eq!(out["status"], "triggered");
    assert!(
        mcp.call(
            "check_alert_now",
            json!({ "org": ORG, "reason": reason, "alert_id": "nope" })
        )
        .await
        .is_err()
    );
    w.h.drop().await;
}
