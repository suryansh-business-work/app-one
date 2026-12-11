//! Integration tests: the GraphQL API over HTTP against a real MongoDB.
mod common;

use common::{SUBMIT, TestApp, valid_input};
use dashapp_server::config::AppEnv;
use dashapp_server::graphql::build_schema;
use dashapp_server::leads::Lead;
use mongodb::bson::{doc, oid::ObjectId};
use serde_json::json;

#[tokio::test]
async fn health_query_reports_database_up() {
    let app = TestApp::start(AppEnv::Staging).await;
    let v = app
        .graphql("{ getHealth { status database } }", json!({}))
        .await;
    assert_eq!(
        v["data"]["getHealth"],
        json!({ "status": "ok", "database": true })
    );
    app.cleanup().await;
}

#[tokio::test]
async fn submit_saves_a_normalized_lead() {
    let app = TestApp::start(AppEnv::Staging).await;
    let input = json!({ "name": "  Asha Rao ", "email": " Asha@Example.COM ", "company": "  ", "message": "  We want to build a pet-care app.  " });
    let r = app.submit(input, "198.51.100.1").await;
    assert_eq!(r["__typename"], "SubmitContactSuccess");
    let id = ObjectId::parse_str(r["id"].as_str().unwrap()).unwrap();
    let lead: Lead = app
        .db
        .collection("leads")
        .find_one(doc! { "_id": id })
        .await
        .unwrap()
        .unwrap();
    assert_eq!(lead.name, "Asha Rao");
    assert_eq!(lead.email, "asha@example.com");
    assert_eq!(lead.company, None);
    assert_eq!(lead.message, "We want to build a pet-care app.");
    assert_eq!(
        (lead.status.as_str(), lead.source.as_str(), lead.version),
        ("new", "website", 1)
    );
    app.cleanup().await;
}

#[tokio::test]
async fn invalid_input_returns_field_errors_and_saves_nothing() {
    let app = TestApp::start(AppEnv::Staging).await;
    let r = app
        .submit(
            json!({ "name": "A", "email": "nope", "message": "short" }),
            "198.51.100.2",
        )
        .await;
    assert_eq!(r["__typename"], "ValidationError");
    let fields: Vec<&str> = r["fields"]
        .as_array()
        .unwrap()
        .iter()
        .map(|f| f["field"].as_str().unwrap())
        .collect();
    assert_eq!(fields, ["email", "message", "name"]);
    assert_eq!(
        app.db
            .collection::<Lead>("leads")
            .count_documents(doc! {})
            .await
            .unwrap(),
        0
    );
    app.cleanup().await;
}

#[tokio::test]
async fn honeypot_looks_successful_but_stores_nothing() {
    let app = TestApp::start(AppEnv::Staging).await;
    let mut input = valid_input("bot@example.com");
    input["website"] = json!("http://spam.example");
    let r = app.submit(input, "198.51.100.3").await;
    assert_eq!(r, json!({ "__typename": "SubmitContactSuccess", "id": "" }));
    assert_eq!(
        app.db
            .collection::<Lead>("leads")
            .count_documents(doc! {})
            .await
            .unwrap(),
        0
    );
    app.cleanup().await;
}

#[tokio::test]
async fn sixth_message_from_one_ip_is_rate_limited() {
    let app = TestApp::start(AppEnv::Staging).await;
    for i in 0..5 {
        let r = app
            .submit(valid_input(&format!("u{i}@example.com")), "198.51.100.4")
            .await;
        assert_eq!(r["__typename"], "SubmitContactSuccess");
    }
    let r = app
        .submit(valid_input("u6@example.com"), "198.51.100.4")
        .await;
    assert_eq!(r["__typename"], "RateLimitedError");
    assert!(r["retryAfterSeconds"].as_u64().unwrap() >= 1);
    // Another address is not affected.
    let r = app
        .submit(valid_input("other@example.com"), "198.51.100.5")
        .await;
    assert_eq!(r["__typename"], "SubmitContactSuccess");
    app.cleanup().await;
}

#[tokio::test]
async fn unknown_input_fields_are_refused() {
    let app = TestApp::start(AppEnv::Staging).await;
    let mut input = valid_input("x@example.com");
    input["status"] = json!("qualified");
    let v = app.graphql(SUBMIT, json!({ "input": input })).await;
    assert!(v["data"].is_null());
    assert!(
        v["errors"][0]["message"]
            .as_str()
            .unwrap()
            .contains("status")
    );
    app.cleanup().await;
}

#[tokio::test]
async fn database_failure_returns_internal_error_without_details() {
    let app = TestApp::start_broken(AppEnv::Production).await;
    let v = app
        .graphql_from(
            SUBMIT,
            json!({ "input": valid_input("x@example.com") }),
            Some("198.51.100.6"),
        )
        .await;
    assert_eq!(
        v["errors"][0]["message"],
        "Could not save your message. Please try again."
    );
    assert_eq!(v["errors"][0]["extensions"]["code"], "INTERNAL");
    let h = app
        .graphql("{ getHealth { status database } }", json!({}))
        .await;
    assert_eq!(
        h["data"]["getHealth"],
        json!({ "status": "degraded", "database": false })
    );
}

#[tokio::test]
async fn production_hides_schema_staging_shows_it() {
    let prod = TestApp::start(AppEnv::Production).await;
    let v = prod
        .graphql("{ __schema { queryType { name } } }", json!({}))
        .await;
    assert!(v["data"]["__schema"].is_null());
    prod.cleanup().await;
    let staging = TestApp::start(AppEnv::Staging).await;
    let v = staging
        .graphql("{ __schema { queryType { name } } }", json!({}))
        .await;
    assert_eq!(v["data"]["__schema"]["queryType"]["name"], "QueryRoot");
    staging.cleanup().await;
}

#[tokio::test]
async fn deep_queries_are_refused() {
    let app = TestApp::start(AppEnv::Staging).await;
    let deep = "{ __schema { types { fields { type { ofType { ofType { ofType { ofType { name } } } } } } } } }";
    let v = app.graphql(deep, json!({})).await;
    assert!(
        v["errors"][0]["message"]
            .as_str()
            .unwrap()
            .to_lowercase()
            .contains("nested too deep")
    );
    app.cleanup().await;
}

#[tokio::test]
async fn schema_without_client_ip_uses_one_shared_bucket() {
    let app = TestApp::start(AppEnv::Staging).await;
    let schema = build_schema(app.services.clone(), AppEnv::Staging);
    let req = async_graphql::Request::new(SUBMIT).variables(async_graphql::Variables::from_json(
        json!({ "input": valid_input("noip@example.com") }),
    ));
    let resp = schema.execute(req).await;
    assert!(resp.errors.is_empty(), "{:?}", resp.errors);
    let data = resp.data.into_json().unwrap();
    assert_eq!(data["submitContact"]["__typename"], "SubmitContactSuccess");
    app.cleanup().await;
}

#[tokio::test]
async fn oversized_body_is_rejected() {
    let app = TestApp::start(AppEnv::Staging).await;
    let big = "x".repeat(dashapp_server::app::BODY_LIMIT + 1);
    let resp = app
        .http
        .post(format!("{}/api/graphql", app.base))
        .header("content-type", "application/json")
        .body(big)
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), 413);
    app.cleanup().await;
}

#[tokio::test]
async fn health_endpoint_reflects_database() {
    let app = TestApp::start(AppEnv::Staging).await;
    let ok = app
        .http
        .get(format!("{}/health", app.base))
        .send()
        .await
        .unwrap();
    assert_eq!(ok.status(), 200);
    assert_eq!(
        ok.json::<serde_json::Value>().await.unwrap(),
        json!({ "status": "ok", "database": true })
    );
    app.cleanup().await;
    let broken = TestApp::start_broken(AppEnv::Staging).await;
    let down = broken
        .http
        .get(format!("{}/health", broken.base))
        .send()
        .await
        .unwrap();
    assert_eq!(down.status(), 503);
    assert_eq!(
        down.json::<serde_json::Value>().await.unwrap(),
        json!({ "status": "degraded", "database": false })
    );
}

#[test]
fn contact_input_round_trips_and_rejects_other_values() {
    use async_graphql::{InputType, Value, value};
    use dashapp_server::graphql::SubmitContactInput;
    let round_trip = SubmitContactInput::parse(Some(value!({
        "name": "Ada",
        "email": "ada@example.com",
        "message": "Hello from the tests",
    })))
    .map(|input| input.to_value())
    .ok();
    let expected = value!({
        "name": "Ada",
        "email": "ada@example.com",
        "company": null,
        "message": "Hello from the tests",
        "website": null,
    });
    assert_eq!(round_trip, Some(expected));
    assert!(SubmitContactInput::parse(Some(Value::from(1))).is_err());
    assert!(SubmitContactInput::parse(None).is_err());
}
