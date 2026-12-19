//! Lead quality end to end against MongoDB (`TEST_MONGODB_URI`): the one scoring model (draft, publish with its
//! recalculation job, versions, change log), evidence and the merge with the automatic checks, history, preview,
//! search, analytics, the outside checks against local mocks, and the MCP tools.

use crate::Crm;
use crate::quality::engine::{self, Facts};
use crate::quality::providers::{Outside, Providers};
use crate::quality::{default_config, model};
use axum::Router;
use axum::http::{Method, StatusCode};
use axum::routing::{get, post};
use mongodb::bson::doc;
use portal_engine::records::Actor;
use portal_engine::testing::{Harness, member_event, org_event, sso};
use serde_json::{Map, Value, json};
use std::sync::Arc;

const DEFINITION: &str = include_str!("../../../portal.json");
const ORG: &str = "acme";

struct World {
    h: Harness,
    owner: String,
    member: String,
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
            .call(method, &format!("/api/o/{ORG}/crm{path}"), body, Some(who))
            .await
    }

    async fn lead(&self, name: &str, extra: Value) -> String {
        let mut v = json!({ "name": name, "leadType": "business", "pipelineStage": "new", "stage": "new", "priority": "medium" });
        v.as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        let values: Map<String, Value> = v.as_object().unwrap().clone();
        self.h
            .records
            .create(
                ORG,
                "leads",
                &values,
                None,
                &Actor::person("owner@acme.com"),
            )
            .await
            .unwrap_or_else(|e| panic!("seed lead: {} {:?}", e.message, e.extra))
            .id
    }
}

/// A local web server: a website with a title, a Serper-like places search and a social-profile provider.
async fn mocks() -> String {
    async fn site() -> axum::response::Html<&'static str> {
        axum::response::Html(
            r#"<html><head><meta property="og:title" content="Blue Cafe | Home"></head></html>"#,
        )
    }
    async fn places() -> axum::Json<Value> {
        axum::Json(
            json!({ "places": [{ "title": "Blue Cafe Pune", "address": "FC Road", "rating": 4.4, "ratingCount": 120, "cid": "7" }] }),
        )
    }
    async fn social() -> axum::Json<Value> {
        axum::Json(
            json!({ "name": "bluecafe", "followers": 50, "lastPostAt": "2000-01-01T00:00:00Z" }),
        )
    }
    let app = Router::new()
        .route("/site", get(site))
        .route("/places", post(places))
        .route("/social", get(social));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    format!("http://{addr}")
}

async fn world() -> World {
    let base = mocks().await;
    let ext = Crm::new(format!("{base}/dns"));
    let h = Harness::with_ext(DEFINITION, true, false, Some(Arc::new(ext))).await;
    h.send(org_event(ORG, 1, "Acme")).await;
    h.send(member_event(ORG, "owner@acme.com", "owner", &["crm"], 1))
        .await;
    h.send(member_event(ORG, "sam@acme.com", "member", &["crm"], 2))
        .await;
    World {
        h,
        owner: sso("owner@acme.com", false),
        member: sso("sam@acme.com", false),
    }
}

#[tokio::test]
async fn one_model_with_drafts_versions_and_a_recalculation_job() {
    let w = world().await;
    let id = w
        .lead("Blue Cafe", json!({ "phone": "+91 98765 43210" }))
        .await;

    let (s, m) = w.call(&w.member, Method::GET, "/quality/model", None).await;
    assert_eq!(s, StatusCode::OK, "{m}");
    assert_eq!(m["published"]["version"], 1);
    assert_eq!(m["canManage"], false);
    assert!(
        m["autoChecks"]
            .as_array()
            .unwrap()
            .iter()
            .any(|c| c == "maps-reviews-min")
    );
    // Every lead type reads the same model.
    let (_, b) = w
        .call(&w.member, Method::GET, "/quality/partner", None)
        .await;
    assert_eq!(b["published"]["id"], m["published"]["id"]);
    let (s, _) = w.call(&w.member, Method::GET, "/quality/nope", None).await;
    assert_eq!(s, StatusCode::NOT_FOUND);

    let config = m["published"]["config"].clone();
    let (s, _) = w
        .call(
            &w.member,
            Method::PUT,
            "/quality/model/draft",
            Some(json!({ "config": config })),
        )
        .await;
    assert_eq!(s, StatusCode::FORBIDDEN);

    let mut over = config.clone();
    over["criteria"][0]["weightage"] = json!(90);
    let (s, r) = w
        .call(
            &w.owner,
            Method::PUT,
            "/quality/model/draft",
            Some(json!({ "config": over })),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(
        r["issues"]
            .as_array()
            .unwrap()
            .iter()
            .any(|i| i["code"] == "TOTAL_OVER"),
        "{r}"
    );

    let (s, d) = w
        .call(
            &w.owner,
            Method::PUT,
            "/quality/model/draft",
            Some(json!({ "config": config, "changeNote": "Same again" })),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{d}");
    assert_eq!(d["draft"]["version"], 2);
    let rev = d["draft"]["revision"].as_i64().unwrap();
    let (s, r) = w
        .call(
            &w.owner,
            Method::PUT,
            "/quality/model/draft",
            Some(json!({ "config": config, "revision": rev + 5 })),
        )
        .await;
    assert_eq!(s, StatusCode::CONFLICT);
    assert_eq!(
        r["error"],
        "Someone else saved this draft after you opened it. Reload to see their changes."
    );

    let (s, r) = w
        .call(
            &w.owner,
            Method::POST,
            "/quality/model/publish",
            Some(json!({ "revision": rev + 1 })),
        )
        .await;
    assert_eq!(s, StatusCode::CONFLICT, "{r}");
    let (s, p) = w
        .call(
            &w.owner,
            Method::POST,
            "/quality/model/publish",
            Some(json!({})),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{p}");
    assert_eq!(p["published"]["version"], 2);
    assert_eq!(p["total"], 1);
    assert!(p["recalculationJobId"].is_string());
    assert!(w.h.run_jobs().await >= 1);
    let rec = engine::load(&w.h.records.db, ORG, &id).await.unwrap();
    assert_eq!(rec.config_version, Some(2));

    let (s, r) = w
        .call(
            &w.owner,
            Method::POST,
            "/quality/model/publish",
            Some(json!({})),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        r["error"],
        "There is no draft to publish. Save a draft first."
    );

    let (_, v) = w
        .call(
            &w.owner,
            Method::POST,
            "/quality/model/versions/1/draft",
            None,
        )
        .await;
    assert_eq!(v["draft"]["changeNote"], "Started from version 1");
    let (s, _) = w
        .call(
            &w.owner,
            Method::POST,
            "/quality/model/versions/9/draft",
            None,
        )
        .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (s, _) = w
        .call(&w.owner, Method::DELETE, "/quality/model/draft", None)
        .await;
    assert_eq!(s, StatusCode::OK);
    let (s, _) = w
        .call(&w.owner, Method::DELETE, "/quality/model/draft", None)
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);

    let (_, log) = w
        .call(
            &w.member,
            Method::GET,
            "/quality/model/changes?limit=10",
            None,
        )
        .await;
    let kinds: Vec<&str> = log["events"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["kind"].as_str().unwrap())
        .collect();
    assert_eq!(
        kinds,
        [
            "config-discard",
            "config-draft",
            "config-publish",
            "config-draft"
        ]
    );
    assert_eq!(log["events"][2]["via"], "manual");
    let (_, m) = w.call(&w.member, Method::GET, "/quality/model", None).await;
    let statuses: Vec<&str> = m["versions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v["status"].as_str().unwrap())
        .collect();
    assert_eq!(statuses, ["published", "archived"]);
    assert_eq!(m["versions"][0]["weightageTotal"], 100.0);
    w.h.drop().await;
}

#[tokio::test]
async fn the_model_carries_on_from_a_per_type_model() {
    let w = world().await;
    let mut cfg = default_config();
    cfg.min_qualification_score = Some(45.0);
    w.h.records
        .db
        .collection::<mongodb::bson::Document>("crm_quality")
        .insert_one(doc! {
            "_id": "old", "org": ORG, "leadType": "business", "version": 3_i64, "status": "published",
            "config": mongodb::bson::to_bson(&cfg).unwrap(), "revision": 0_i64, "publishedAt": mongodb::bson::DateTime::now(),
        })
        .await
        .unwrap();
    let m = model::current(&w.h.records.db, ORG, "business")
        .await
        .unwrap();
    assert_eq!((m.version, m.key.as_str()), (1, model::ONE));
    assert_eq!(m.config.min_qualification_score, Some(45.0));
    w.h.drop().await;
}

/// The default model renamed, so a score shows which model it came from.
fn renamed(criterion: &str, min: f64) -> Value {
    let mut cfg = default_config();
    cfg.criteria[0].name = criterion.into();
    cfg.min_qualification_score = Some(min);
    serde_json::to_value(cfg).unwrap()
}

#[tokio::test]
async fn a_lead_type_can_have_its_own_scoring_model() {
    let w = world().await;
    let shop = w.lead("Blue Cafe", json!({})).await;
    let partner = w
        .lead(
            "Asha",
            json!({ "leadType": "partner", "phone": "+91 91234 56789" }),
        )
        .await;
    let get = async |path: &str| w.call(&w.member, Method::GET, path, None).await.1;
    let send =
        async |path: &str, body: Value| w.call(&w.owner, Method::POST, path, Some(body)).await;

    // Until then a lead type shows, and is scored with, the shared model.
    let m = get("/quality/partner").await;
    assert_eq!(
        (&m["own"], &m["leadType"]),
        (&json!(false), &json!("partner"))
    );
    assert_eq!(m["published"]["leadType"], "leads");
    assert_eq!(m["versions"], json!([]));
    assert_eq!(get("/quality/model").await["own"], true);
    assert_eq!(
        send("/quality/partner/publish", json!({})).await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        send("/quality/partner/share", json!({})).await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        send("/quality/model/share", json!({})).await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        send("/quality/partner/versions/9/draft", json!({})).await.0,
        StatusCode::NOT_FOUND
    );

    // Its own draft starts from the shared model and touches nothing until it is published.
    let (s, r) = send("/quality/partner/versions/1/draft?shared=true", json!({})).await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(
        r["draft"]["changeNote"],
        "Started from version 1 of the shared model"
    );
    assert_eq!(
        (&r["draft"]["version"], &r["draft"]["leadType"]),
        (&json!(1), &json!("own:partner"))
    );
    let (s, r) = w
        .call(
            &w.owner,
            Method::PUT,
            "/quality/partner/draft",
            Some(json!({ "config": renamed("Partner fit", 45.0), "revision": r["draft"]["revision"] })),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(get("/quality/model").await["draft"], Value::Null);
    assert_eq!(get("/quality/partner").await["own"], false);
    // The draft previews over the partners only; a business lead has no draft to preview.
    let (_, p) = w
        .call(
            &w.member,
            Method::POST,
            "/quality/preview",
            Some(json!({ "leadType": "partner", "useDraft": true })),
        )
        .await;
    assert_eq!(
        (&p["total"], &p["model"]["leadType"]),
        (&json!(1), &json!("partner"))
    );
    let one = async |id: &str| {
        w.call(
            &w.member,
            Method::POST,
            &format!("/leads/{id}/quality/preview"),
            Some(json!({ "useDraft": true })),
        )
        .await
    };
    assert_eq!(one(&partner).await.1["model"]["own"], true);
    assert_eq!(one(&shop).await.0, StatusCode::UNPROCESSABLE_ENTITY);

    // Published: the partners only are scored again, with their own rules.
    let (s, r) = send("/quality/partner/publish", json!({})).await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(r["total"], 1);
    w.h.run_jobs().await;
    let q = get(&format!("/leads/{partner}/quality")).await;
    assert_eq!(q["result"]["criteria"][0]["name"], "Partner fit");
    assert_eq!((&q["stale"], &q["ownModel"]), (&json!(false), &json!(true)));
    let q = get(&format!("/leads/{shop}/quality")).await;
    assert_ne!(q["config"]["criteria"][0]["name"], "Partner fit");
    assert_eq!(
        (&q["stale"], &q["ownModel"]),
        (&json!(false), &json!(false))
    );
    let m = get("/quality/model").await;
    let own: Vec<&Value> = m["leadTypes"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|t| t["own"] == true)
        .map(|t| &t["value"])
        .collect();
    assert_eq!(own, ["partner"]);
    assert_eq!(m["versions"].as_array().unwrap().len(), 1);

    // A lead that becomes a partner is marked stale by the other model, whatever the version numbers say.
    let l = w.h.records.get(ORG, "leads", &shop).await.unwrap().unwrap();
    let mut values = l.values.clone();
    values.insert("leadType".into(), json!("partner"));
    w.h.records
        .update(
            ORG,
            "leads",
            &shop,
            &values,
            l.version,
            &portal_engine::records::Actor::person("sam@acme.com"),
        )
        .await
        .unwrap();
    let q = get(&format!("/leads/{shop}/quality")).await;
    assert_eq!(q["ownModel"], true);

    // Each model has its own change log; publishing the shared one leaves the partners alone.
    let log = get("/quality/partner/changes").await;
    assert_eq!(log["events"].as_array().unwrap().len(), 3, "{log}");
    assert_eq!(log["events"][0]["model"], "partner");
    assert_eq!(get("/quality/model/changes").await["events"], json!([]));
    send("/quality/model/versions/1/draft", json!({})).await;
    let (_, r) = send("/quality/model/publish", json!({})).await;
    assert_eq!(
        (&r["total"], &r["recalculationJobId"]),
        (&json!(0), &Value::Null),
        "{r}"
    );

    // Back to the shared model: both are scored with it, and the own versions stay to restore from.
    let (s, r) = send("/quality/partner/share", json!({})).await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(r["total"], 2);
    w.h.run_jobs().await;
    let q = get(&format!("/leads/{partner}/quality")).await;
    assert_ne!(q["result"]["criteria"][0]["name"], "Partner fit");
    assert_eq!(
        (&q["stale"], &q["scoredVersion"]),
        (&json!(false), &json!(2))
    );
    let m = get("/quality/partner").await;
    assert_eq!(
        (&m["own"], &m["versions"][0]["status"]),
        (&json!(false), &json!("archived"))
    );
    assert_eq!(
        get("/quality/partner/changes").await["events"][0]["kind"],
        "config-share"
    );
    let (_, r) = send("/quality/partner/versions/1/draft", json!({})).await;
    assert_eq!(r["draft"]["version"], 2);
    assert_eq!(r["draft"]["config"]["criteria"][0]["name"], "Partner fit");
    w.h.drop().await;
}

#[tokio::test]
async fn evidence_checks_history_preview_search_and_analytics() {
    let w = world().await;
    let id = w.lead("Blue Cafe", json!({ "city": "Pune" })).await;
    let other = w
        .lead("Green Bistro", json!({ "phone": "+91 91234 56789" }))
        .await;

    // Refusals list every problem.
    let (s, r) = w
        .call(
            &w.member,
            Method::POST,
            &format!("/leads/{id}/quality/evidence"),
            Some(json!({ "decisions": [
                { "key": "contact.phone", "status": "verified", "evidence": "" },
                { "key": "nope", "status": "failed", "evidence": "x" },
            ] })),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(r["problems"].as_array().unwrap().len(), 2, "{r}");

    // A person verifies the phone the lead does not have: the check disagrees and says so.
    let (s, r) = w
        .call(
            &w.member,
            Method::POST,
            &format!("/leads/{id}/quality/evidence"),
            Some(json!({ "decisions": [
                { "key": "contact.phone", "status": "verified", "evidence": "Called the owner.", "source": "https://example.com/call" },
                { "key": "fit.need", "status": "verified", "evidence": "They asked for a demo." },
            ] })),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(r["evidence"]["contact.phone"]["status"], "verified");
    assert!(
        r["evidence"]["contact.phone"]["conflict"]
            .as_str()
            .unwrap()
            .starts_with("The automatic check now says FAILED")
    );
    assert_eq!(r["conflicts"][0], "contact.phone");
    assert_eq!(r["evidence"]["presence.social"]["auto"], true);

    let (s, d) = w
        .call(
            &w.member,
            Method::GET,
            &format!("/leads/{id}/quality"),
            None,
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{d}");
    assert_eq!(d["scored"], true);
    assert_eq!(d["stale"], false);
    assert!(d["completenessPct"].as_i64().unwrap() > 0);
    assert_eq!(d["evidence"]["contact.phone"]["by"], "sam@acme.com");
    assert!(
        d["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|i| i["key"] == "fit.need" && i["status"] == "verified")
    );
    assert!(
        d["diagnostics"]["evidence"]
            .as_array()
            .unwrap()
            .iter()
            .any(|x| x["code"] == "CONFLICTING_EVIDENCE")
    );

    let (_, h) = w
        .call(
            &w.member,
            Method::GET,
            &format!("/leads/{id}/quality/history"),
            None,
        )
        .await;
    let kinds: Vec<&str> = h["events"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["kind"].as_str().unwrap())
        .collect();
    assert!(
        kinds.contains(&"evidence") && kinds.contains(&"score"),
        "{h}"
    );

    // The older single-item path still works and follows the same rules.
    let (s, _) = w
        .call(
            &w.member,
            Method::PUT,
            &format!("/leads/{id}/evidence"),
            Some(
                json!({ "key": "fit.budget", "status": "failed", "note": "No budget this year." }),
            ),
        )
        .await;
    assert_eq!(s, StatusCode::OK);

    // Preview: nothing saved, no draft to preview.
    let (s, p) = w
        .call(
            &w.member,
            Method::POST,
            &format!("/leads/{id}/quality/preview"),
            Some(json!({})),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{p}");
    assert_eq!(p["saved"], false);
    let (s, r) = w
        .call(
            &w.member,
            Method::POST,
            &format!("/leads/{id}/quality/preview"),
            Some(json!({ "useDraft": true })),
        )
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(r["error"], "There is no draft scoring model to preview.");
    let (s, b) = w
        .call(
            &w.member,
            Method::POST,
            "/quality/preview",
            Some(json!({ "limit": 500 })),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{b}");
    assert_eq!(b["limit"], 300);
    assert_eq!(b["checked"], 2);

    // Search by quality.
    let (_, all) = w
        .call(
            &w.member,
            Method::POST,
            "/quality/search",
            Some(json!({ "sort": "score-desc" })),
        )
        .await;
    assert_eq!(all["total"], 2);
    let (_, hi) = w
        .call(
            &w.member,
            Method::POST,
            "/quality/search",
            Some(json!({ "minScore": 1 })),
        )
        .await;
    assert!(
        hi["items"]
            .as_array()
            .unwrap()
            .iter()
            .all(|i| i["score"].as_f64().unwrap() >= 1.0)
    );
    let (s, _) = w
        .call(
            &w.member,
            Method::POST,
            "/quality/search",
            Some(json!({ "pageSize": 101 })),
        )
        .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);

    // Bulk recalculation needs a manager and runs as a job.
    let (s, _) = w
        .call(
            &w.member,
            Method::POST,
            "/quality/recalculate",
            Some(json!({})),
        )
        .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, j) = w
        .call(
            &w.owner,
            Method::POST,
            "/quality/recalculate",
            Some(json!({ "leadIds": [other] })),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{j}");
    assert_eq!(j["total"], 1);
    w.h.run_jobs().await;
    assert!(
        engine::load(&w.h.records.db, ORG, &other)
            .await
            .unwrap()
            .scored()
    );

    let (s, a) = w
        .call(&w.member, Method::GET, "/quality/analytics", None)
        .await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(a["totals"]["total"], 2);
    assert!(a["generatedAt"].is_string());
    assert_eq!(a["origins"].as_array().unwrap().len(), 2);
    let (_, one) = w
        .call(
            &w.member,
            Method::GET,
            "/quality/analytics?leadType=partner",
            None,
        )
        .await;
    assert_eq!(one["totals"]["total"], 0);
    w.h.drop().await;
}

#[tokio::test]
async fn outside_checks_use_the_providers_and_api_trouble_is_a_diagnostic() {
    let w = world().await;
    let base = mocks().await;
    let crm = Crm::new(format!("{base}/dns"));
    let mut cfg = default_config();
    // presence.website stays website-reachable; make two items call the maps and social providers.
    cfg.criteria[3].sub_criteria[0].auto_check = "maps-reviews-min".into();
    cfg.criteria[3].sub_criteria[0].threshold = Some(100.0);
    cfg.criteria[3].sub_criteria[1].auto_check = "social-followers-min".into();
    cfg.criteria[3].sub_criteria[1].threshold = Some(1000.0);
    let values = json!({ "name": "Blue Cafe", "city": "Pune", "website": format!("{base}/site"), "socialProfile": "https://social.example/bluecafe" })
        .as_object()
        .unwrap()
        .clone();
    let providers = Providers {
        serper_url: format!("{base}/places"),
        serper_key: Some("k".into()),
        social_url: Some(format!("{base}/social")),
        social_key: None,
        ..Providers::default()
    };
    let outside = Outside::with(&crm, providers);
    let got = engine::run_checks(&cfg, &values, &Facts::default(), Some(&outside), false).await;
    let status = |k: &str| {
        got.found
            .iter()
            .find(|f| f.key == k)
            .map(|f| (f.status, f.note.clone()))
    };
    let (s, note) = status("presence.website").unwrap();
    assert_eq!(s, crate::quality::Evidence::Verified);
    assert_eq!(
        note,
        "The website answered with the page \"Blue Cafe | Home\"."
    );
    let (s, note) = status("fit.need").unwrap();
    assert_eq!(s, crate::quality::Evidence::Verified, "{note}");
    assert_eq!(note, "120 reviews on the maps listing (needs 100).");
    let (s, note) = status("fit.budget").unwrap();
    assert_eq!(s, crate::quality::Evidence::Failed);
    assert_eq!(note, "Needs 1000 followers; the social profile has 50.");
    assert_eq!(got.findings.len(), 2);

    // No provider set up: a diagnostic, never an outcome.
    let bare = Outside::with(&crm, Providers::default());
    let got = engine::run_checks(&cfg, &values, &Facts::default(), Some(&bare), false).await;
    assert!(
        got.found
            .iter()
            .all(|f| f.key != "fit.need" && f.key != "fit.budget")
    );
    assert!(
        got.diagnostics
            .iter()
            .any(|d| d.code == "PERMISSION_MISSING" && d.api)
    );
    assert_eq!(got.skipped.len(), 2);
    w.h.drop().await;
}

#[tokio::test]
async fn mcp_tools_cover_the_model_and_the_lead() {
    let w = world().await;
    let id = w
        .lead("Blue Cafe", json!({ "phone": "+91 98765 43210" }))
        .await;
    let mut mcp = w.h.mcp().await;
    let names: Vec<String> = mcp
        .tools()
        .await
        .iter()
        .map(|t| t["name"].as_str().unwrap().to_owned())
        .collect();
    for n in [
        "get_lead_quality_settings",
        "list_lead_quality_versions",
        "get_lead_quality_change_log",
        "validate_lead_quality_model",
        "save_lead_quality_draft",
        "start_lead_quality_draft_from_version",
        "publish_lead_quality_model",
        "discard_lead_quality_draft",
        "share_lead_quality_model",
        "get_lead_quality_analytics",
        "search_crm_leads",
        "get_lead_quality_details",
        "get_lead_quality_history",
        "preview_lead_quality_recalculation",
        "get_lead_verification_diagnostics",
        "verify_lead_evidence",
        "calculate_lead_quality_score",
        "recalculate_lead_scores",
        "get_job_status",
        "cancel_job",
        "crm_lead_quality",
        "crm_recalculate_lead_quality",
        "crm_preview_lead_quality",
        "crm_record_evidence",
        "crm_reverify_lead",
    ] {
        assert!(names.iter().any(|x| x == n), "missing {n}");
    }
    let settings = mcp
        .call("get_lead_quality_settings", json!({ "org": ORG }))
        .await
        .unwrap();
    let config = settings["published"]["config"].clone();
    // An agent's verified decision needs its source.
    let err = mcp
        .call("verify_lead_evidence", json!({ "org": ORG, "reason": "Checked their site", "lead_id": id,
            "decisions": [{ "key": "fit.need", "status": "verified", "evidence": "Asked for a demo" }] }))
        .await
        .unwrap_err();
    assert!(err.contains("needs the public source link"), "{err}");
    let ok = mcp
        .call("verify_lead_evidence", json!({ "org": ORG, "reason": "Checked their site", "lead_id": id,
            "decisions": [{ "key": "fit.need", "status": "verified", "evidence": "Asked for a demo", "source_url": "https://example.com/post" }] }))
        .await
        .unwrap();
    assert_eq!(ok["evidence"]["fit.need"]["via"], "mcp");
    let d = mcp
        .call("crm_lead_quality", json!({ "org": ORG, "lead_id": id }))
        .await
        .unwrap();
    assert!(!d["history"].as_array().unwrap().is_empty());
    mcp.call(
        "save_lead_quality_draft",
        json!({ "org": ORG, "reason": "Same model", "config": config, "change_note": "Try" }),
    )
    .await
    .unwrap();
    let refused = mcp
        .call(
            "publish_lead_quality_model",
            json!({ "org": ORG, "reason": "Ship it" }),
        )
        .await
        .unwrap_err();
    assert!(refused.to_lowercase().contains("confirm"), "{refused}");
    let p = mcp
        .call(
            "publish_lead_quality_model",
            json!({ "org": ORG, "reason": "Ship it", "confirm": true }),
        )
        .await
        .unwrap();
    assert_eq!(p["published"]["version"], 2);
    let log = mcp
        .call("get_lead_quality_change_log", json!({ "org": ORG }))
        .await
        .unwrap();
    assert_eq!(log["events"][0]["via"], "mcp");
    // A lead type's own model, from its first draft back to the shared one.
    let own =
        json!({ "org": ORG, "lead_type": "partner", "reason": "Partners differ", "confirm": true });
    mcp.call(
        "start_lead_quality_draft_from_version",
        json!({ "org": ORG, "lead_type": "partner", "reason": "Partners differ", "version": 2, "shared": true }),
    )
    .await
    .unwrap();
    let p = mcp
        .call("publish_lead_quality_model", own.clone())
        .await
        .unwrap();
    assert_eq!(p["published"]["leadType"], "own:partner");
    let read = json!({ "org": ORG, "lead_type": "partner" });
    let s = mcp
        .call("get_lead_quality_settings", read.clone())
        .await
        .unwrap();
    assert_eq!(s["own"], true);
    let v = mcp
        .call("list_lead_quality_versions", read.clone())
        .await
        .unwrap();
    assert_eq!(v["versions"].as_array().unwrap().len(), 1);
    let r = mcp
        .call("share_lead_quality_model", own.clone())
        .await
        .unwrap();
    assert_eq!(r["total"], 0);
    let log = mcp.call("get_lead_quality_change_log", read).await.unwrap();
    assert_eq!(log["events"][0]["kind"], "config-share");
    let err = mcp
        .call(
            "get_lead_quality_settings",
            json!({ "org": ORG, "lead_type": "nope" }),
        )
        .await
        .unwrap_err();
    assert!(err.contains("No such lead type"), "{err}");
    let job = mcp
        .call(
            "crm_reverify_lead",
            json!({ "org": ORG, "reason": "Recheck", "lead_id": id, "deep": true }),
        )
        .await
        .unwrap();
    assert!(job["jobId"].is_string());
    let a = mcp
        .call("get_lead_quality_analytics", json!({ "org": ORG }))
        .await
        .unwrap();
    assert_eq!(a["totals"]["total"], 1);
    let pv = mcp
        .call(
            "preview_lead_quality_recalculation",
            json!({ "org": ORG, "lead_id": id }),
        )
        .await
        .unwrap();
    assert_eq!(pv["saved"], false);
    w.h.drop().await;
}

/// The organization's own search provider (Integrations) answers before the server's key, and a profile is read from
/// the web search when no social provider is set up.
#[tokio::test]
async fn outside_checks_ask_the_organizations_own_search_provider() {
    let ext = Crm::new("http://127.0.0.1:1/dns").with_providers(Providers::default());
    let h = Harness::with_ext(DEFINITION, true, true, Some(Arc::new(ext))).await;
    h.send(org_event(ORG, 1, "Acme")).await;
    let crm = Crm::new("http://127.0.0.1:1/dns").with_providers(Providers {
        serper_key: Some("server".into()),
        serper_url: "http://127.0.0.1:1/places".into(),
        ..Providers::default()
    });
    let mut cfg = default_config();
    cfg.criteria[3].sub_criteria[0].auto_check = "maps-reviews-min".into();
    cfg.criteria[3].sub_criteria[0].threshold = Some(100.0);
    cfg.criteria[3].sub_criteria[1].auto_check = "social-followers-min".into();
    cfg.criteria[3].sub_criteria[1].threshold = Some(1000.0);
    let values = json!({ "name": "Blue Cafe", "city": "Pune", "socialProfile": "https://www.instagram.com/bluecafe/" })
        .as_object()
        .unwrap()
        .clone();

    // Nothing connected: the server's key is what is left.
    assert!(!Outside::with(&crm, Providers::default()).searches());
    assert!(Outside::of(&crm, &h.records, ORG).await.searches());

    h.connect_lookups(ORG, &["places", "web"]);
    let outside = Outside::of(&crm, &h.records, ORG).await;
    let facts = Facts::default();
    let (got, sent) = tokio::join!(
        engine::run_checks(&cfg, &values, &facts, Some(&outside), false),
        async {
            let places = h
                .lookup_reply(
                    ORG,
                    Ok(json!({ "items": [{ "title": "Blue Cafe", "address": "FC Road", "ratingCount": 120, "url": "https://maps.example/1" }] })),
                )
                .await;
            let web = h
                .lookup_reply(
                    ORG,
                    Ok(json!({ "items": [{ "title": "Blue Cafe (@bluecafe)", "link": "https://instagram.com/bluecafe", "snippet": "12.5K Followers, 80 Following" }] })),
                )
                .await;
            (places, web)
        }
    );
    assert_eq!(
        (&sent.0["kind"], &sent.0["query"]),
        (&json!("places"), &json!("Blue Cafe Pune"))
    );
    assert_eq!(
        (&sent.1["kind"], &sent.1["query"]),
        (&json!("web"), &json!("instagram.com/bluecafe"))
    );
    let note = |k: &str| {
        got.found
            .iter()
            .find(|f| f.key == k)
            .map(|f| f.note.clone())
            .unwrap_or_default()
    };
    assert_eq!(
        note("fit.need"),
        "120 reviews on the maps listing (needs 100)."
    );
    assert_eq!(
        note("fit.budget"),
        "12500 followers on the social profile (needs 1000)."
    );

    // The provider's refusal is its trouble, and a profile the search does not show is not a failed check.
    let (got, ()) = tokio::join!(
        engine::run_checks(&cfg, &values, &facts, Some(&outside), false),
        async {
            h.lookup_reply(ORG, Err((429, "Serper answered 429 Slow down")))
                .await;
            h.lookup_reply(ORG, Ok(json!({ "items": [] }))).await;
        }
    );
    let codes: Vec<(&str, bool)> = got.diagnostics.iter().map(|d| (d.code, d.api)).collect();
    assert_eq!(
        codes,
        vec![("RATE_LIMITED", true), ("UNVERIFIABLE_PROFILE", false)]
    );
    assert!(
        got.found
            .iter()
            .all(|f| f.key != "fit.need" && f.key != "fit.budget")
    );
    h.drop().await;
}
