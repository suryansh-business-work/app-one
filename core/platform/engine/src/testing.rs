//! A portal under test, for the engine's own integration tests and for portal crates with an extension
//! (`portal-engine = { …, features = ["testing"] }` in their dev-dependencies). It runs against a real MongoDB
//! (`TEST_MONGODB_URI`, default the local replica set), each harness in its own database, dropped by [`Harness::drop`].
//! Events go through `events::handle`, without RabbitMQ.

use crate::config::Config;
use crate::def::PortalDef;
use crate::events::{self, Envelope, EventStatus};
use crate::extension::Extension;
use crate::records::Records;
use axum::Router;
use axum::body::Body;
use axum::http::{Method, Request, StatusCode};
use http_body_util::BodyExt;
use jsonwebtoken::{Algorithm, EncodingKey, Header, encode};
use serde_json::{Value, json};
use std::sync::Arc;
use tower::ServiceExt;

// A throwaway Ed25519 key pair used only by tests (generated with openssl genpkey -algorithm ed25519).
pub const PRIVATE: &str = "-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEIAMX1HJTrm16I7I3LRxumyR4tRs9rv8kjp+PY1FZQF58\n-----END PRIVATE KEY-----\n";
pub const PUBLIC: &str = "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAuBgrLhLm65/wR4C37a1WXXdPjPZrAUBOnl/ip0GNd2w=\n-----END PUBLIC KEY-----\n";

/// A JWT signed with the test key.
pub fn token(claims: Value) -> String {
    encode(
        &Header::new(Algorithm::EdDSA),
        &claims,
        &EncodingKey::from_ed_pem(PRIVATE.as_bytes()).expect("test key"),
    )
    .expect("signing")
}

/// The `dashapp_sso` cookie value of a signed-in person for ten minutes.
pub fn sso(email: &str, admin: bool) -> String {
    let now = jsonwebtoken::get_current_timestamp();
    token(json!({
        "sub": email, "email": email, "name": "Tester", "adm": admin,
        "iss": crate::auth::ISSUER, "aud": crate::auth::AUDIENCE, "iat": now, "exp": now + 600
    }))
}

pub fn mongodb_uri() -> String {
    std::env::var("TEST_MONGODB_URI").unwrap_or_else(|_| {
        "mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true".into()
    })
}

/// `superadmin.org.upserted` for organization `slug`.
pub fn org_event(slug: &str, version: i64, name: &str) -> Envelope {
    Envelope::new(
        "superadmin.org.upserted",
        "superadmin",
        slug,
        "root@dashapp.cloud",
        0,
        json!({
            "slug": slug, "name": name, "status": "active", "version": version,
            "logo": { "mime": "image/png", "data": "iVBORw0KGgo=" }
        }),
    )
}

/// `superadmin.member.upserted`: `email` joins `org` with `role` and `portals`.
pub fn member_event(
    org: &str,
    email: &str,
    role: &str,
    portals: &[&str],
    version: i64,
) -> Envelope {
    Envelope::new(
        "superadmin.member.upserted",
        "superadmin",
        org,
        "root@dashapp.cloud",
        0,
        json!({ "org": org, "email": email, "role": role, "portals": portals, "version": version }),
    )
}

pub struct Harness {
    pub app: Router,
    pub records: Records,
}

impl Harness {
    /// The portal of `def`: `sso` signs in with cookies (else every request is the development admin and the
    /// organization "demo" exists); `events_on` queues events in `_outbox`.
    pub async fn new(def: &str, sso: bool, events_on: bool) -> Self {
        Self::with_ext(def, sso, events_on, None).await
    }

    pub async fn with_ext(
        def: &str,
        sso: bool,
        events_on: bool,
        ext: Option<Arc<dyn Extension>>,
    ) -> Self {
        let def = PortalDef::parse(def).expect("definition");
        let db = format!("it_{}_{}", def.id, uuid::Uuid::new_v4().simple());
        let mut cfg = Config::for_tests(&def.id, &mongodb_uri(), &db);
        if sso {
            cfg.dev_user = None;
            cfg.sso_public_key = Some(PUBLIC.as_bytes().to_vec());
        }
        if events_on {
            cfg.amqp_url = Some("amqp://unused".into());
        }
        let (records, auth) = crate::connect(def, &cfg, ext, std::future::pending::<()>())
            .await
            .expect("connect");
        let records = records.expect("records");
        let app = crate::router(
            records.clone(),
            Arc::new(cfg),
            auth,
            Arc::new(EventStatus::default()),
        );
        Self { app, records }
    }

    /// One request; writes carry `x-portal-request: 1`. `cookie` is an [`sso`] value.
    pub async fn call(
        &self,
        method: Method,
        path: &str,
        body: Option<Value>,
        cookie: Option<&str>,
    ) -> (StatusCode, Value) {
        self.call_with(method, path, body, cookie, &[]).await
    }

    /// [`Harness::call`] with more request headers (`x-real-ip`, `origin`, …).
    pub async fn call_with(
        &self,
        method: Method,
        path: &str,
        body: Option<Value>,
        cookie: Option<&str>,
        headers: &[(&str, &str)],
    ) -> (StatusCode, Value) {
        let mut req = Request::builder().method(method.clone()).uri(path);
        for (k, v) in headers {
            req = req.header(*k, *v);
        }
        if method != Method::GET {
            req = req
                .header("x-portal-request", "1")
                .header("content-type", "application/json");
        }
        if let Some(c) = cookie {
            req = req.header("cookie", format!("{}={c}", crate::auth::COOKIE));
        }
        let req = req
            .body(body.map_or_else(Body::empty, |b| Body::from(b.to_string())))
            .expect("request");
        let res = self.app.clone().oneshot(req).await.expect("response");
        let status = res.status();
        let bytes = res.into_body().collect().await.expect("body").to_bytes();
        (
            status,
            serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        )
    }

    pub async fn get(&self, path: &str) -> (StatusCode, Value) {
        self.call(Method::GET, path, None, None).await
    }

    pub async fn post(&self, path: &str, body: Value) -> (StatusCode, Value) {
        self.call(Method::POST, path, Some(body), None).await
    }

    pub async fn put(&self, path: &str, body: Value) -> (StatusCode, Value) {
        self.call(Method::PUT, path, Some(body), None).await
    }

    /// Delivers an event as the queue would.
    pub async fn send(&self, ev: Envelope) {
        events::handle(&self.records, &ev).await.expect("event");
    }

    pub async fn drop(self) {
        self.records.db.drop().await.expect("drop");
    }
}
