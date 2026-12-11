//! Stress tests (in process): many concurrent writers and readers against a real MongoDB.
//! The HTTP-level load test against the deployed stack is k6 (deploy/tests/stress/).
mod common;

use common::{TestApp, valid_input};
use dashapp_server::config::AppEnv;
use dashapp_server::leads::Lead;
use mongodb::bson::doc;
use serde_json::json;
use std::time::Instant;

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn concurrent_submissions_are_all_saved_once() {
    let app = std::sync::Arc::new(TestApp::start(AppEnv::Production).await);
    let started = Instant::now();
    let mut tasks = Vec::new();
    for i in 0..200 {
        let app = app.clone();
        tasks.push(tokio::spawn(async move {
            app.submit(
                valid_input(&format!("load{i}@example.com")),
                &format!("10.0.{}.{}", i / 250, i % 250),
            )
            .await
        }));
    }
    for t in tasks {
        assert_eq!(t.await.unwrap()["__typename"], "SubmitContactSuccess");
    }
    let elapsed = started.elapsed();
    let count = app
        .db
        .collection::<Lead>("leads")
        .count_documents(doc! {})
        .await
        .unwrap();
    assert_eq!(count, 200);
    assert!(elapsed.as_secs() < 30, "200 submissions took {elapsed:?}");
    std::sync::Arc::try_unwrap(app)
        .ok()
        .expect("single owner")
        .cleanup()
        .await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn concurrent_status_updates_never_lose_a_write() {
    let app = TestApp::start(AppEnv::Staging).await;
    let id = app
        .submit(valid_input("race@example.com"), "10.1.0.1")
        .await["id"]
        .as_str()
        .unwrap()
        .to_owned();
    // 20 operators race to update version 1: exactly one wins, the rest see a conflict.
    let mut tasks = Vec::new();
    for i in 0..20 {
        let mut mcp = app.mcp().await;
        let id = id.clone();
        tasks.push(tokio::spawn(async move {
            mcp.call("update_lead_status", json!({ "id": id, "status": "contacted", "expected_version": 1, "reason": format!("op {i}") })).await
        }));
    }
    let mut wins = 0;
    for t in tasks {
        match t.await.unwrap() {
            Ok(v) => {
                wins += 1;
                assert_eq!(v["version"], 2);
            }
            Err(e) => assert!(e.contains("current version 2"), "{e}"),
        }
    }
    assert_eq!(wins, 1);
    app.cleanup().await;
}

#[test]
fn rate_limiter_handles_many_keys_and_prunes_idle_ones() {
    use dashapp_server::security::RateLimiter;
    use std::time::Duration;
    let rl = RateLimiter::new(1, Duration::from_millis(10));
    let t0 = std::time::Instant::now();
    for i in 0..10_002 {
        assert!(rl.check(&format!("k{i}"), t0).is_ok());
    }
    // After the window, the next check prunes idle keys and still answers correctly.
    let later = t0 + Duration::from_millis(20);
    assert!(rl.check("k0", later).is_ok());
    assert!(rl.check("k0", later).is_err());
}
