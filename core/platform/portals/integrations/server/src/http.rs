//! The outbound HTTP client. Tests point every provider URL at a local mock server with `base`.
//!
//! Every call made inside [`traced`] is noted: method, host, path, answer and time, never a header or a body. The
//! notes become the connection's request log, and tell whether a failed send may be tried again.

use serde::Serialize;
use serde_json::Value;
use std::cell::RefCell;
use std::time::{Duration, Instant};

/// One call to a provider, as it ended.
#[derive(Debug, Clone, Default)]
pub struct Call {
    pub method: String,
    pub host: String,
    pub path: String,
    /// The HTTP (or SMTP) status, when there was an answer.
    pub status: Option<u16>,
    pub millis: u64,
    /// Why there was no answer.
    pub error: Option<String>,
    /// The connection was never made, so nothing was sent.
    pub unreached: bool,
    /// Asking twice does no harm: a read, a token, or a call with an idempotency key.
    pub safe: bool,
    /// The provider said no because it is busy.
    pub busy: bool,
    /// How long the provider asks to wait, in seconds.
    pub wait: Option<u64>,
}

impl Call {
    /// Is it certain that the provider did not take it?
    fn refused(&self) -> bool {
        self.unreached
            || self.busy
            || self.status.is_some_and(|s| (400..500).contains(&s))
            || (self.status == Some(503) && self.wait.is_some())
    }

    /// May the same call work in a while?
    fn temporary(&self) -> bool {
        self.unreached
            || self.busy
            || self.status == Some(429)
            || (self.status == Some(503) && self.wait.is_some())
            || (self.safe && self.status.is_none_or(|s| s >= 500))
    }
}

/// After a failed send: `Some(seconds the provider asked to wait)` when the last call failed for a while only and no
/// call before it may have been taken. Anything unsure is `None`: nothing is ever sent twice.
pub fn may_retry(calls: &[Call]) -> Option<u64> {
    let last = calls.last()?;
    let unsure = calls.iter().any(|c| !c.safe && !c.refused());
    (last.temporary() && !unsure).then(|| last.wait.unwrap_or(0))
}

tokio::task_local! {
    static CALLS: RefCell<Vec<Call>>;
}

/// Runs `f` and returns what it called.
pub async fn traced<F: Future>(f: F) -> (F::Output, Vec<Call>) {
    CALLS
        .scope(RefCell::new(Vec::new()), async {
            let out = f.await;
            (out, CALLS.with(|c| c.take()))
        })
        .await
}

pub fn note(call: Call) {
    let _ = CALLS.try_with(|c| c.borrow_mut().push(call));
}

/// The provider refused the last call because it is busy, and said so in the body only.
pub fn note_busy() {
    let _ = CALLS.try_with(|c| {
        if let Some(last) = c.borrow_mut().last_mut() {
            last.busy = true;
        }
    });
}

/// Meta answers 400 when an app or a number sends too fast.
const META_BUSY: [i64; 6] = [4, 80007, 130_429, 131_048, 131_056, 133_016];

#[derive(Clone)]
pub struct Client(reqwest::Client);

macro_rules! verbs {
    ($($name:ident $method:ident),*) => {
        $(pub fn $name(&self, url: impl reqwest::IntoUrl) -> Req {
            self.request(reqwest::Method::$method, url)
        })*
    };
}

impl Client {
    pub fn request(&self, method: reqwest::Method, url: impl reqwest::IntoUrl) -> Req {
        Req(self.0.request(method, url))
    }

    verbs!(get GET, post POST, put PUT, patch PATCH, delete DELETE, head HEAD);
}

/// A request being built: `reqwest::RequestBuilder`, noted when it is sent.
pub struct Req(reqwest::RequestBuilder);

impl Req {
    pub fn header(self, name: impl AsRef<str>, value: impl AsRef<[u8]>) -> Self {
        Self(self.0.header(name.as_ref(), value.as_ref()))
    }

    pub fn bearer_auth(self, token: impl std::fmt::Display) -> Self {
        Self(self.0.bearer_auth(token))
    }

    pub fn basic_auth(
        self,
        user: impl std::fmt::Display,
        password: Option<impl std::fmt::Display>,
    ) -> Self {
        Self(self.0.basic_auth(user, password))
    }

    pub fn json<T: Serialize + ?Sized>(self, body: &T) -> Self {
        Self(self.0.json(body))
    }

    pub fn form<T: Serialize + ?Sized>(self, body: &T) -> Self {
        Self(self.0.form(body))
    }

    pub fn query<T: Serialize + ?Sized>(self, q: &T) -> Self {
        Self(self.0.query(q))
    }

    pub fn body(self, body: impl Into<reqwest::Body>) -> Self {
        Self(self.0.body(body))
    }

    pub fn timeout(self, d: Duration) -> Self {
        Self(self.0.timeout(d))
    }

    pub async fn send(self) -> Result<reqwest::Response, reqwest::Error> {
        let (client, built) = self.0.build_split();
        let req = built?;
        let path = req.url().path().to_owned();
        let mut call = Call {
            method: req.method().to_string(),
            host: req.url().host_str().unwrap_or_default().to_owned(),
            safe: matches!(*req.method(), reqwest::Method::GET | reqwest::Method::HEAD)
                || req.headers().contains_key("idempotency-key")
                || path.to_lowercase().trim_end_matches('/').ends_with("token"),
            path,
            ..Call::default()
        };
        let started = Instant::now();
        // The address may hold a key: it is left out of the reason.
        let res = client
            .execute(req)
            .await
            .map_err(reqwest::Error::without_url);
        call.millis = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
        match &res {
            Ok(r) => {
                call.status = Some(r.status().as_u16());
                call.wait = r
                    .headers()
                    .get("retry-after")
                    .and_then(|v| v.to_str().ok())
                    .and_then(|v| v.trim().parse().ok());
            }
            Err(e) => {
                call.unreached = e.is_connect();
                call.error = Some(if e.is_timeout() {
                    "no answer in time".into()
                } else {
                    e.to_string()
                });
            }
        }
        note(call);
        res
    }
}

#[derive(Clone)]
pub struct Ctx {
    pub http: Client,
    /// Replaces scheme, host and port of every provider URL (tests only).
    pub base: Option<String>,
}

impl Ctx {
    pub fn new() -> Self {
        Self {
            http: Client(
                reqwest::Client::builder()
                    .user_agent("dashapp-integrations/1.0 (+https://dashapp.cloud)")
                    .connect_timeout(Duration::from_secs(10))
                    .timeout(Duration::from_secs(60))
                    .build()
                    .expect("HTTP client"),
            ),
            base: None,
        }
    }

    pub fn url(&self, u: &str) -> String {
        match (&self.base, url::Url::parse(u)) {
            (Some(base), Ok(parsed)) => {
                let tail = &u[parsed.origin().ascii_serialization().len()..];
                format!("{}{tail}", base.trim_end_matches('/'))
            }
            _ => u.to_owned(),
        }
    }
}

/// The JSON body of a successful response, or the provider's own error message.
pub async fn json_or_error(res: reqwest::Response) -> Result<Value, String> {
    let status = res.status();
    let text = res.text().await.map_err(|e| e.to_string())?;
    let body: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    if status.is_success() {
        return Ok(if body.is_null() && !text.is_empty() {
            Value::String(text)
        } else {
            body
        });
    }
    if status.as_u16() == 400 && META_BUSY.iter().any(|c| body["error"]["code"] == *c) {
        note_busy();
    }
    Err(format!(
        "{} {}",
        status.as_u16(),
        provider_message(&body).unwrap_or_else(|| truncate(&text, 300))
    ))
}

pub fn provider_message(body: &Value) -> Option<String> {
    let pick = |v: &Value| -> Option<String> {
        match v {
            Value::String(s) if !s.is_empty() => Some(s.clone()),
            Value::Object(o) => [
                "message",
                "error_description",
                "detail",
                "title",
                "error_message",
            ]
            .iter()
            .find_map(|k| o.get(*k).and_then(Value::as_str).map(str::to_owned)),
            Value::Array(a) => a
                .first()
                .and_then(|x| x.get("message").and_then(Value::as_str).map(str::to_owned)),
            _ => None,
        }
    };
    [
        "error",
        "errors",
        "message",
        "error_description",
        "detail",
        "errorMessage",
        "msg",
    ]
    .iter()
    .find_map(|k| body.get(*k).and_then(pick))
    .or_else(|| pick(body))
}

pub fn truncate(s: &str, n: usize) -> String {
    let t: String = s.chars().take(n).collect();
    if t.len() < s.len() {
        format!("{t}…")
    } else {
        t
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn tries_again_only_what_surely_did_not_go_out() {
        let call = |safe: bool, status: Option<u16>, wait: Option<u64>| Call {
            safe,
            status,
            wait,
            ..Call::default()
        };
        assert_eq!(may_retry(&[]), None);
        assert_eq!(may_retry(&[call(false, Some(429), Some(7))]), Some(7));
        assert_eq!(may_retry(&[call(false, Some(400), None)]), None);
        // No answer, or a broken one: it may have gone out.
        assert_eq!(may_retry(&[call(false, None, None)]), None);
        assert_eq!(may_retry(&[call(false, Some(500), None)]), None);
        assert_eq!(may_retry(&[call(false, Some(503), None)]), None);
        assert_eq!(may_retry(&[call(false, Some(503), Some(1))]), Some(1));
        // With an idempotency key, or before anything was sent, asking again is harmless.
        assert_eq!(may_retry(&[call(true, None, None)]), Some(0));
        assert_eq!(may_retry(&[call(true, Some(502), None)]), Some(0));
        // One step went through before the failure.
        assert_eq!(
            may_retry(&[call(false, Some(200), None), call(false, Some(429), None)]),
            None
        );
        let unreached = Call {
            unreached: true,
            ..Call::default()
        };
        assert_eq!(may_retry(&[unreached]), Some(0));
        let busy = Call {
            busy: true,
            status: Some(200),
            ..Call::default()
        };
        assert_eq!(may_retry(&[busy]), Some(0));
    }

    #[test]
    fn rewrites_hosts_and_reads_errors() {
        let ctx = Ctx {
            base: Some("http://127.0.0.1:9".into()),
            ..Ctx::new()
        };
        assert_eq!(
            ctx.url("https://api.twilio.com/2010-04-01/Accounts/AC1.json?x=1"),
            "http://127.0.0.1:9/2010-04-01/Accounts/AC1.json?x=1"
        );
        assert_eq!(Ctx::new().url("https://a.b/c"), "https://a.b/c");
        assert_eq!(
            provider_message(&json!({ "error": { "message": "Invalid token" } })).unwrap(),
            "Invalid token"
        );
        assert_eq!(
            provider_message(&json!({ "errors": [{ "message": "bad from" }] })).unwrap(),
            "bad from"
        );
        assert_eq!(
            provider_message(&json!({ "message": "nope" })).unwrap(),
            "nope"
        );
        assert_eq!(
            provider_message(&json!({ "error": "invalid_grant", "error_description": "expired" }))
                .unwrap(),
            "invalid_grant"
        );
    }
}
