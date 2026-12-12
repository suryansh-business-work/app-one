//! End-to-end tests: run the real `hello-world-server` binary as Docker runs it (configuration from the
//! environment, logs on stdout, stop with SIGTERM) and drive it over HTTP.
#![cfg(unix)]
mod common;

use common::{BROKEN_URI, GREET, TOKEN, mongo_uri, unique_db_name};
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
        let mut cmd = Command::new(env!("CARGO_BIN_EXE_hello-world-server"));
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

fn base_env<'a>(uri: &'a str, db: &'a str) -> Vec<(&'a str, &'a str)> {
    vec![
        ("APP_ENV", "staging"),
        ("BIND_ADDR", "127.0.0.1:0"),
        ("MONGODB_URI", uri),
        ("MONGODB_DB_NAME", db),
        ("POSTAL_API_URL", "http://127.0.0.1:1"),
        ("POSTAL_API_KEY", "test"),
        ("MCP_TOKEN", TOKEN),
    ]
}

#[tokio::test]
async fn serves_greetings_and_stops_on_sigterm() {
    let uri = mongo_uri();
    let db = unique_db_name();
    let server = Server::spawn(&base_env(&uri, &db));
    let line = server.wait_for("hello-world-server listening");
    let addr = serde_json::from_str::<Value>(&line).unwrap()["fields"]["addr"]
        .as_str()
        .unwrap()
        .to_owned();
    let http = reqwest::Client::new();
    let health: Value = http
        .get(format!("http://{addr}/health"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(health["status"], "ok");
    let v: Value = http
        .post(format!("http://{addr}/api/graphql"))
        .json(&json!({ "query": GREET, "variables": { "name": "Asha" } }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(v["data"]["greet"]["message"], "Hello, Asha!");
    server.signal("-TERM");
    server.wait_for("hello-world-server stopped");
    assert!(server.wait().success());
    common::database(&uri, &db).await.drop().await.unwrap();
}

#[test]
fn stops_on_sigint_while_waiting_for_mongodb() {
    let server = Server::spawn(&base_env(BROKEN_URI, "broken"));
    // Wait for the second attempt, so the retry wait has run out once, then stop during the next wait.
    server.wait_for("\"attempt\":2");
    server.signal("-INT");
    server.wait_for("shutdown requested before MongoDB was ready");
    assert!(server.wait().success());
}

#[test]
fn exits_with_failure_on_bad_configuration() {
    let server = Server::spawn(&[("APP_ENV", "staging"), ("RUST_LOG", "")]);
    server.wait_for("MONGODB_URI is required");
    assert!(!server.wait().success());
    let server = Server::spawn(&base_env("mongodb://localhost:99999", "x"));
    server.wait_for("cannot use MONGODB_URI");
    assert!(!server.wait().success());
    let uri = mongo_uri();
    let db = unique_db_name();
    let mut env = base_env(&uri, &db);
    env[1] = ("BIND_ADDR", "203.0.113.1:9");
    let server = Server::spawn(&env);
    server.wait_for("cannot listen");
    assert!(!server.wait().success());
}
