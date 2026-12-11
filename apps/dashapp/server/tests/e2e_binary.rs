//! End-to-end tests: run the real `dashapp-server` binary as Docker runs it (configuration from the
//! environment, logs on stdout, stop with SIGTERM) and drive it over HTTP: website form → MongoDB → MCP.
#![cfg(unix)]
mod common;

use common::{BROKEN_URI, McpSession, TOKEN, mongo_uri, unique_db_name, valid_input};
use serde_json::{Value, json};
use std::io::{BufRead, BufReader};
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::mpsc;
use std::time::Duration;

struct Server {
    child: Child,
    lines: mpsc::Receiver<String>,
}

impl Server {
    fn spawn(env: &[(&str, &str)]) -> Self {
        let mut cmd = Command::new(env!("CARGO_BIN_EXE_dashapp-server"));
        cmd.env_clear()
            .env("RUST_LOG", "info")
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        if let Ok(p) = std::env::var("LLVM_PROFILE_FILE") {
            cmd.env("LLVM_PROFILE_FILE", p); // keep coverage from the child process
        }
        // An empty value removes the variable, e.g. ("RUST_LOG", "") runs with the default log level.
        for (k, v) in env {
            if v.is_empty() {
                cmd.env_remove(k);
            } else {
                cmd.env(k, v);
            }
        }
        let mut child = cmd.spawn().expect("spawn server");
        let stdout = child.stdout.take().expect("stdout");
        let (tx, lines) = mpsc::channel();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                let _ = tx.send(line);
            }
        });
        Self { child, lines }
    }

    /// Waits for a log line containing `needle` and returns it.
    fn wait_for(&self, needle: &str) -> String {
        loop {
            let line = self
                .lines
                .recv_timeout(Duration::from_secs(30))
                .unwrap_or_else(|_| panic!("no log line with {needle:?}"));
            if line.contains(needle) {
                return line;
            }
        }
    }

    fn signal(&self, sig: &str) {
        let ok = Command::new("kill")
            .args([sig, &self.child.id().to_string()])
            .status()
            .expect("kill")
            .success();
        assert!(ok);
    }

    fn wait(mut self) -> ExitStatus {
        for _ in 0..300 {
            if let Some(status) = self.child.try_wait().expect("try_wait") {
                return status;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        let _ = self.child.kill();
        panic!("server did not exit");
    }
}

fn env<'a>(uri: &'a str, db: &'a str, bind: &'a str) -> Vec<(&'a str, &'a str)> {
    vec![
        ("APP_ENV", "production"),
        ("BIND_ADDR", bind),
        ("MONGODB_URI", uri),
        ("MONGODB_DB_NAME", db),
        ("MCP_TOKEN", TOKEN),
        ("PUBLIC_HOST", "dashapp.cloud"),
    ]
}

#[test]
fn missing_configuration_exits_with_failure() {
    // Without RUST_LOG the server falls back to the `info` level, so the error is still logged.
    let s = Server::spawn(&[("APP_ENV", "production"), ("RUST_LOG", "")]);
    assert!(
        s.wait_for("dashapp-server stopped")
            .contains("MONGODB_URI is required")
    );
    assert_eq!(s.wait().code(), Some(1));
}

#[test]
fn unparsable_mongodb_uri_exits_with_failure() {
    let s = Server::spawn(&env("mongodb://", "x", "127.0.0.1:0"));
    assert!(s.wait_for("dashapp-server stopped").contains("MONGODB_URI"));
    assert_eq!(s.wait().code(), Some(1));
}

#[test]
fn port_in_use_exits_with_failure() {
    let taken = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = taken.local_addr().unwrap().to_string();
    let db = unique_db_name();
    let uri = mongo_uri();
    let s = Server::spawn(&env(&uri, &db, &addr));
    assert!(
        s.wait_for("dashapp-server stopped")
            .contains("cannot listen")
    );
    assert_eq!(s.wait().code(), Some(1));
}

#[test]
fn sigterm_while_waiting_for_mongodb_exits_cleanly() {
    let s = Server::spawn(&env(BROKEN_URI, "x", "127.0.0.1:0"));
    s.wait_for("MongoDB not ready");
    s.signal("-TERM");
    s.wait_for("shutdown requested before MongoDB was ready");
    assert_eq!(s.wait().code(), Some(0));
}

#[tokio::test(flavor = "multi_thread")]
async fn full_journey_from_contact_form_to_mcp_then_graceful_stop() {
    let db = unique_db_name();
    let uri = mongo_uri();
    let s = Server::spawn(&env(&uri, &db, "127.0.0.1:0"));
    let line = s.wait_for("dashapp-server listening");
    let v: Value = serde_json::from_str(&line).expect("json log");
    let base = format!("http://{}", v["fields"]["addr"].as_str().expect("addr"));
    let http = reqwest::Client::new();

    // 1. Health
    let health: Value = http
        .get(format!("{base}/health"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(health, json!({ "status": "ok", "database": true }));

    // 2. A visitor sends the contact form.
    let resp: Value = http
        .post(format!("{base}/api/graphql"))
        .header("x-real-ip", "192.0.2.10")
        .json(&json!({ "query": common::SUBMIT, "variables": { "input": valid_input("journey@example.com") } }))
        .send().await.unwrap().json().await.unwrap();
    let id = resp["data"]["submitContact"]["id"]
        .as_str()
        .expect("lead id")
        .to_owned();

    // 3. An operator's AI assistant finds it over MCP and qualifies it.
    let mut mcp =
        McpSession::open(&http, &format!("{base}/mcp"), TOKEN, Some("dashapp.cloud")).await;
    let leads = mcp
        .call("list_leads", json!({ "status": "new" }))
        .await
        .unwrap();
    assert_eq!(leads["leads"][0]["id"], id);
    assert_eq!(leads["leads"][0]["email"], "journey@example.com");
    let done = mcp.call("update_lead_status", json!({ "id": id, "status": "qualified", "expected_version": 1, "reason": "E2E journey" })).await.unwrap();
    assert_eq!(done["status"], "qualified");
    drop(mcp);

    // 4. Docker stop sends SIGTERM: the server drains and exits 0.
    s.signal("-TERM");
    s.wait_for("dashapp-server stopped");
    assert_eq!(s.wait().code(), Some(0));
    common::database(&uri, &db).await.drop().await.unwrap();
}

#[test]
fn sigint_stops_a_running_server() {
    let db = unique_db_name();
    let uri = mongo_uri();
    let s = Server::spawn(&env(&uri, &db, "127.0.0.1:0"));
    s.wait_for("dashapp-server listening");
    s.signal("-INT");
    s.wait_for("SIGINT received");
    assert_eq!(s.wait().code(), Some(0));
}
