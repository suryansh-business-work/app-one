//! DashApp's own errors, told to the Logs portal (README "DashApp's own errors"):
//!
//! - `<portal>.screen-errors.created`: what broke on a page (`ui/src/feedback/errorReports.ts`), sent here with the
//!   signed-in session. Of the person only a hash goes along.
//! - `<portal>.server-errors.created`: an answer 500, a panic, an event, job or scheduled run that failed.
//!
//! They are about the software, not about an organization, so they travel under the organization `platform`. Neither a
//! request's body, query or headers nor the values in an error's text leave the portal ([`plain`]).

use crate::error::{ApiError, ApiResult};
use crate::events::{Envelope, OUTBOX};
use crate::http::AppState;
use crate::links::token_hash;
use crate::ratelimit::{Limit, client_ip};
use crate::records::Records;
use axum::extract::{MatchedPath, Path, Request, State};
use axum::http::{HeaderMap, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::routing::post;
use axum::{Json, Router};
use futures::FutureExt;
use mongodb::bson::Document;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::any::Any;
use std::cell::RefCell;
use std::panic::AssertUnwindSafe;
use std::sync::LazyLock;

const CALLS: Limit = Limit::per_minute(20, 200);
/// The same error of this server once a minute, and sixty different ones.
const SAME: Limit = Limit::per_minute(1, 1);
const ALL: Limit = Limit::per_minute(60, 60);
const MOST: usize = 10;

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
struct Broken {
    name: String,
    message: String,
    stack: String,
    component: String,
    page: String,
    release: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Report {
    errors: Vec<Broken>,
}

/// An error's text without what it may quote: values between quotes, addresses' queries and sign-ins, emails, tokens
/// and long numbers.
pub fn plain(text: &str) -> String {
    static QUOTED: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r#""(?:[^"\\]|\\.)*"|'[^']{12,}'"#).expect("a pattern"));
    static EMAIL: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r#"[^\s@<>"'(/]+@[^\s@<>"')/]+\.[A-Za-z]{2,}"#).expect("a pattern")
    });
    static LOGIN: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"://[^\s/@]+@").expect("a pattern"));
    static QUERY: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(://[^\s?#]+)[?#][^\s)]*").expect("a pattern"));
    static TOKEN: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"[A-Za-z0-9_\-.+=]{32,}").expect("a pattern"));
    static NUMBER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\d{6,}").expect("a pattern"));
    let text: String = text.chars().take(4000).collect();
    let text = QUOTED.replace_all(&text, "[value]");
    let text = LOGIN.replace_all(&text, "://");
    let text = QUERY.replace_all(&text, "$1");
    let text = EMAIL.replace_all(&text, "[email]");
    let text = TOKEN.replace_all(&text, "[token]");
    NUMBER.replace_all(&text, "#").into_owned()
}

async fn tell(records: &Records, what: &str, errors: &[Broken], person: &str) -> ApiResult<()> {
    if !records.events {
        return Ok(());
    }
    let me = &records.def.id;
    let values = json!({ "errors": errors, "person": person });
    let data = json!({ "title": "Errors of DashApp itself", "values": values, "changed": [] });
    let kind = format!("{me}.{what}.created");
    let ev = Envelope::new(&kind, me, "platform", "platform", 0, data);
    let outbox = records.db.collection::<Document>(OUTBOX);
    outbox.insert_one(ev.outbox_doc()).await?;
    records.outbox_ready.notify_one();
    Ok(())
}

async fn report(
    State(state): State<AppState>,
    Path(org): Path<String>,
    headers: HeaderMap,
    Json(mut sent): Json<Report>,
) -> ApiResult<StatusCode> {
    let (user, _) = state.org(&headers, &org).await?;
    let ip = client_ip(&headers);
    state
        .limiter
        .check("screen-errors", ip.as_deref(), &org, CALLS)?;
    sent.errors.truncate(MOST);
    for e in &mut sent.errors {
        for (text, max) in [
            (&mut e.name, 120),
            (&mut e.message, 1000),
            (&mut e.stack, 8000),
            (&mut e.component, 200),
            (&mut e.page, 300),
            (&mut e.release, 80),
        ] {
            *text = text.chars().take(max).collect();
        }
    }
    let person = token_hash(&user.email);
    tell(&state.records, "screen-errors", &sent.errors, &person).await?;
    Ok(StatusCode::ACCEPTED)
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new().route("/o/{org}/screen-errors", post(report))
}

/// Tells the Logs portal that something of this server failed: `name` is the kind of failure, `place` where (a route's
/// pattern, a job's kind, never an address with ids), `why` the error, which is made [`plain`].
pub async fn server(records: &Records, name: &str, place: &str, why: &str) {
    let (name, message) = (name.to_owned(), plain(why));
    let same = format!("{name}|{place}|{message}");
    let limits = &records.faults;
    if limits.check("same", None, &same, SAME).is_err()
        || limits.check("all", None, "all", ALL).is_err()
    {
        return;
    }
    let broken = Broken {
        name,
        message: message.chars().take(1000).collect(),
        component: place.chars().take(200).collect(),
        release: env!("CARGO_PKG_VERSION").into(),
        ..Broken::default()
    };
    if let Err(e) = tell(records, "server-errors", &[broken], "").await {
        tracing::warn!(error = %e.message, "telling the Logs portal about an error failed");
    }
}

tokio::task_local! {
    /// Why the request of this task is about to be answered with a 500.
    static WHY: RefCell<Option<String>>;
}

/// Remembers the reason behind an `ApiError::internal` for [`watch`].
pub(crate) fn because(why: &str) {
    let _ = WHY.try_with(|w| *w.borrow_mut() = Some(why.to_owned()));
}

fn said(panic: &(dyn Any + Send)) -> String {
    let text = panic.downcast_ref::<&str>().map(|s| (*s).to_owned());
    text.or_else(|| panic.downcast_ref::<String>().cloned())
        .unwrap_or_default()
}

/// Around every route: a panic is answered with a 500 like any other failure, and the Logs portal hears of both.
pub(crate) async fn watch(State(state): State<AppState>, req: Request, next: Next) -> Response {
    let path = req.extensions().get::<MatchedPath>();
    let path = path.map_or("the web app", MatchedPath::as_str);
    let place = format!("{} {path}", req.method());
    let answer = async {
        let res = AssertUnwindSafe(next.run(req)).catch_unwind().await;
        (res, WHY.with(RefCell::take))
    };
    let (res, why) = WHY.scope(RefCell::new(None), answer).await;
    let (res, name, why) = match res {
        Ok(res) if res.status() != StatusCode::INTERNAL_SERVER_ERROR => return res,
        Ok(res) => (res, "ServerError", why),
        Err(panic) => {
            let why = said(&*panic);
            tracing::error!(error = %why, %place, "a request panicked");
            let res = ApiError::new(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Something went wrong on our side. Try again.",
            );
            (res.into_response(), "Panic", Some(why))
        }
    };
    let why = why.unwrap_or_else(|| "answered 500".into());
    server(&state.records, name, &place, &why).await;
    res
}

/// An event that failed for good. One about an error is not told again, or the Logs portal would tell itself forever.
pub(crate) async fn event(records: &Records, key: &str, why: &str) {
    if !key.ends_with("-errors.created") {
        server(records, "EventError", key, why).await;
    }
}

/// The values of a `server-errors` or `screen-errors` event, for tests and the Logs portal.
pub fn is_report(kind: &str, source: &str) -> bool {
    let what = kind
        .strip_prefix(source)
        .and_then(|k| k.strip_prefix('.'))
        .unwrap_or_default();
    matches!(what, "screen-errors.created" | "server-errors.created")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::{Harness, member_event, org_event, sso};
    use axum::http::Method;
    use axum::routing::get;

    #[test]
    fn an_errors_text_names_nobody() {
        let said = plain(
            r#"E11000 dup key: { email: "asha@acme.com", pin: "a\"b" } of asha@acme.com at mongodb://root:secret@db:27017/x?key=1 order 1234567 Bearer eyJhbGciOiJFZERTQSJ9.eyJzdWIiOiJ4In0.abc"#,
        );
        assert_eq!(
            said,
            "E11000 dup key: { email: [value], pin: [value] } of [email] at mongodb://db:27017/x order # Bearer [token]"
        );
        assert!(is_report("crm.server-errors.created", "crm"));
        assert!(!is_report("crm.server-errors.created", "hr"));
        assert!(!is_report("crm.deals.created", "crm"));
    }

    struct Breaks;

    impl crate::extension::Extension for Breaks {
        fn routes(self: std::sync::Arc<Self>) -> Router<AppState> {
            Router::new()
                .route(
                    "/o/{org}/fails/{id}",
                    get(|| async { Err::<(), _>(ApiError::internal(&"no disk for \"Asha\"")) }),
                )
                .route(
                    "/o/{org}/panics",
                    get(|| async { panic!("index {} out of bounds", 7) as () }),
                )
                .route(
                    "/o/{org}/bare",
                    get(|| async { StatusCode::INTERNAL_SERVER_ERROR }),
                )
        }
    }

    #[tokio::test]
    async fn failures_of_the_server_reach_the_logs_portal() {
        let ext = std::sync::Arc::new(Breaks);
        let h = Harness::with_ext(crate::testdata::SAMPLE, false, true, Some(ext)).await;
        for path in ["fails/12", "fails/13", "panics", "bare"] {
            let (s, _) = h.get(&format!("/api/o/demo/{path}?token=abc")).await;
            assert_eq!(s, StatusCode::INTERNAL_SERVER_ERROR, "{path}");
        }
        event(&h.records, "x.deals.created", "it broke").await;
        event(&h.records, "x.server-errors.created", "it broke").await;
        let all = h.told("crm.server-errors.created").await;
        let all: Vec<[&str; 3]> = all
            .iter()
            .map(|v| &v["errors"][0])
            .map(|e| [&e["name"], &e["component"], &e["message"]].map(|t| t.as_str().unwrap()))
            .collect();
        assert_eq!(
            all,
            [
                [
                    "ServerError",
                    "GET /api/o/{org}/fails/{id}",
                    "no disk for [value]"
                ],
                ["Panic", "GET /api/o/{org}/panics", "index 7 out of bounds"],
                ["ServerError", "GET /api/o/{org}/bare", "answered 500"],
                ["EventError", "x.deals.created", "it broke"],
            ],
            "the same failure once a minute"
        );
        h.drop().await;
    }

    #[tokio::test]
    async fn pages_report_with_a_session() {
        let h = Harness::new(crate::testdata::SAMPLE, true, true).await;
        h.send(org_event("acme", 1, "Acme")).await;
        h.send(member_event("acme", "max@acme.com", "member", &["crm"], 1))
            .await;
        let error =
            json!({ "name": "TypeError", "message": "x".repeat(2000), "page": "/o/:org/deals" });
        let body = || Some(json!({ "errors": vec![error.clone(); 12] }));
        let path = "/api/o/acme/screen-errors";
        let (s, _) = h.call(Method::POST, path, body(), None).await;
        assert_eq!(s, StatusCode::UNAUTHORIZED);
        let other = sso("eve@globex.com", false);
        let (s, _) = h.call(Method::POST, path, body(), Some(&other)).await;
        assert_eq!(s, StatusCode::FORBIDDEN);
        let max = sso("max@acme.com", false);
        let (s, _) = h.call(Method::POST, path, body(), Some(&max)).await;
        assert_eq!(s, StatusCode::ACCEPTED);
        let sent = h.told("crm.screen-errors.created").await;
        assert_eq!(sent.len(), 1);
        let errors = sent[0]["errors"].as_array().unwrap();
        assert_eq!(errors.len(), MOST);
        assert_eq!(errors[0]["message"].as_str().unwrap().len(), 1000);
        assert!(!sent[0].to_string().contains("max@acme.com"));
        let odd = Some(json!({ "errors": [{ "cookies": "x" }] }));
        let (s, _) = h.call(Method::POST, path, odd, Some(&max)).await;
        assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
        h.drop().await;
    }
}
