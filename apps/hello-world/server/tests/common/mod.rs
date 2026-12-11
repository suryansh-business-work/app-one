//! Shared helpers for integration and e2e tests.
//! Tests need a MongoDB replica set: `TEST_MONGODB_URI` (default `mongodb://localhost:27017/?replicaSet=rs0&directConnection=true`).
//! Every test gets its own database, dropped by `TestApp::cleanup`.
#![allow(dead_code)]

use hello_world_server::app;
use hello_world_server::audit;
use hello_world_server::config::{AppEnv, Config, MongoConfig, PostalConfig};
use mongodb::bson::oid::ObjectId;
use mongodb::{Client, Database};
use serde_json::{Value, json};
use std::time::Duration;

pub const TOKEN: &str = "test-token-0123456789abcdef0123456789abcdef";

pub fn mongo_uri() -> String {
    std::env::var("TEST_MONGODB_URI").unwrap_or_else(|_| {
        "mongodb://localhost:27017/?replicaSet=rs0&directConnection=true".to_owned()
    })
}

/// A MongoDB URI that never answers, for database-failure paths.
pub const BROKEN_URI: &str =
    "mongodb://127.0.0.1:1/?serverSelectionTimeoutMS=300&connectTimeoutMS=300";

pub fn unique_db_name() -> String {
    format!("test_{}", ObjectId::new().to_hex())
}

pub fn config(env: AppEnv, uri: &str, db_name: &str) -> Config {
    Config {
        app_env: env,
        bind_addr: "127.0.0.1:0".parse().expect("valid addr"),
        mongo: MongoConfig {
            uri: uri.to_owned(),
            db_name: db_name.to_owned(),
        },
        postal: PostalConfig {
            api_url: "http://127.0.0.1:1".to_owned(),
            api_key: "test".to_owned(),
        },
        mcp_token: TOKEN.to_owned(),
        public_host: "hello.example.com".to_owned(),
        startup_retry: Duration::from_millis(200),
    }
}

pub async fn database(uri: &str, name: &str) -> Database {
    Client::with_uri_str(uri)
        .await
        .expect("mongo client")
        .database(name)
}

pub struct TestApp {
    pub base: String,
    pub db: Database,
    pub http: reqwest::Client,
}

impl TestApp {
    /// Serves the real router on a random local port against a fresh database.
    pub async fn start(env: AppEnv) -> Self {
        let name = unique_db_name();
        let db = database(&mongo_uri(), &name).await;
        audit::ensure_schema(&db).await.expect("schema");
        Self::serve(env, db, &mongo_uri(), &name).await
    }

    /// Serves the router against a database that cannot be reached.
    pub async fn start_broken(env: AppEnv) -> Self {
        let db = database(BROKEN_URI, "broken").await;
        Self::serve(env, db, BROKEN_URI, "broken").await
    }

    async fn serve(env: AppEnv, db: Database, uri: &str, name: &str) -> Self {
        let router = app::router(db.clone(), &config(env, uri, name));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .expect("bind");
        let addr = listener.local_addr().expect("addr");
        tokio::spawn(async move { axum::serve(listener, router).await.expect("serve") });
        Self {
            base: format!("http://{addr}"),
            db,
            http: reqwest::Client::new(),
        }
    }

    pub async fn cleanup(self) {
        let _ = self.db.drop().await;
    }

    pub async fn graphql(&self, query: &str, variables: Value) -> Value {
        self.http
            .post(format!("{}/api/graphql", self.base))
            .json(&json!({ "query": query, "variables": variables }))
            .send()
            .await
            .expect("graphql request")
            .json()
            .await
            .expect("graphql json")
    }

    pub async fn greet(&self, name: Value) -> Value {
        self.graphql(GREET, json!({ "name": name })).await["data"]["greet"].clone()
    }

    pub async fn mcp(&self) -> McpSession {
        McpSession::open(&self.http, &format!("{}/mcp", self.base), TOKEN, None).await
    }
}

pub const GREET: &str = "query Greet($name: String) { greet(name: $name) { __typename \
    ... on Greeting { message } ... on ValidationError { fields { field message } } } }";

/// A minimal MCP client over Streamable HTTP (JSON or SSE responses).
pub struct McpSession {
    http: reqwest::Client,
    url: String,
    token: String,
    host: Option<String>,
    pub session: String,
    pub instructions: String,
    next_id: u64,
}

impl McpSession {
    pub async fn open(http: &reqwest::Client, url: &str, token: &str, host: Option<&str>) -> Self {
        let mut s = Self {
            http: http.clone(),
            url: url.to_owned(),
            token: token.to_owned(),
            host: host.map(str::to_owned),
            session: String::new(),
            instructions: String::new(),
            next_id: 1,
        };
        let init = json!({ "jsonrpc": "2.0", "id": 0, "method": "initialize", "params": {
            "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "hello-tests", "version": "1" } } });
        let resp = s.post(&init).await;
        assert_eq!(resp.status(), 200, "initialize status");
        s.session = resp
            .headers()
            .get("mcp-session-id")
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default()
            .to_owned();
        let body = Self::parse(resp).await;
        assert_eq!(body["result"]["serverInfo"]["name"], "hello-world");
        s.instructions = body["result"]["instructions"]
            .as_str()
            .unwrap_or_default()
            .to_owned();
        let note = s
            .post(&json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }))
            .await;
        assert_eq!(note.status(), 202);
        s
    }

    pub async fn post(&self, body: &Value) -> reqwest::Response {
        let mut req = self
            .http
            .post(&self.url)
            .header("content-type", "application/json")
            .header("accept", "application/json, text/event-stream")
            .header("authorization", format!("Bearer {}", self.token))
            .json(body);
        if !self.session.is_empty() {
            req = req.header("mcp-session-id", &self.session);
        }
        if let Some(h) = &self.host {
            req = req.header("host", h);
        }
        req.send().await.expect("mcp request")
    }

    /// Reads a JSON-RPC response from a JSON or SSE body.
    pub async fn parse(resp: reqwest::Response) -> Value {
        let text = resp.text().await.expect("mcp body");
        if let Ok(v) = serde_json::from_str::<Value>(&text) {
            return v;
        }
        text.lines()
            .filter_map(|l| l.strip_prefix("data:"))
            .filter_map(|d| serde_json::from_str::<Value>(d.trim()).ok())
            .find(|v| v.get("id").is_some())
            .unwrap_or(Value::Null)
    }

    pub async fn request(&mut self, method: &str, params: Value) -> Value {
        self.next_id += 1;
        let resp = self
            .post(&json!({ "jsonrpc": "2.0", "id": self.next_id, "method": method, "params": params }))
            .await;
        Self::parse(resp).await
    }

    /// Calls a tool: `Ok(json)` with the tool's JSON text, or `Err(message)` for a JSON-RPC error or a
    /// tool result with `isError: true`.
    pub async fn call(&mut self, tool: &str, args: Value) -> Result<Value, String> {
        let v = self
            .request("tools/call", json!({ "name": tool, "arguments": args }))
            .await;
        if let Some(err) = v.get("error") {
            return Err(err["message"].as_str().unwrap_or_default().to_owned());
        }
        let text = v["result"]["content"][0]["text"]
            .as_str()
            .expect("tool text");
        if v["result"]["isError"] == Value::Bool(true) {
            return Err(text.to_owned());
        }
        Ok(serde_json::from_str(text).expect("tool json"))
    }
}
