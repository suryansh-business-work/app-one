//! The "Web request" step: public https addresses only. The host is looked up first and every address it has must be
//! public; the connection then goes to exactly those addresses, so a name that changes its mind cannot lead inside.
//! No redirects, no proxy, a time limit and at most 256 KB of answer.

use portal_engine::net::public_ip;
use serde_json::{Map, Value, json};
use std::net::SocketAddr;
use std::time::Duration;
use url::{Host, Url};

pub const MAX_BODY: usize = 256 * 1024;
/// Keys and passwords belong in Integrations; the others are the client's own.
const REFUSED_HEADERS: [&str; 10] = [
    "authorization",
    "proxy-authorization",
    "cookie",
    "x-api-key",
    "api-key",
    "x-auth-token",
    "host",
    "content-length",
    "transfer-encoding",
    "connection",
];

/// How the step reaches the internet. Tests send every request to a local server instead.
#[derive(Debug, Clone, Default)]
pub struct Net {
    pub base: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct Request {
    pub method: String,
    pub url: String,
    pub headers: Vec<(String, String)>,
    pub body: String,
    pub timeout: u64,
}

/// The address of a request, when it may be called at all. `allowed` narrows it to the organization's own list.
pub fn address(text: &str, allowed: &[String]) -> Result<(Url, String), String> {
    let url = Url::parse(text.trim()).map_err(|_| format!("\"{text}\" is not an address."))?;
    if url.scheme() != "https" || url.port().is_some() {
        return Err("Only https:// addresses on the usual port can be called.".into());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("Leave names and passwords out of the address.".into());
    }
    let Some(Host::Domain(host)) = url.host() else {
        return Err("Use a name such as api.example.com, not a number.".into());
    };
    let host = host.trim_end_matches('.').to_lowercase();
    let inside = [".local", ".internal", ".localhost", ".lan", ".home.arpa"]
        .iter()
        .any(|end| host.ends_with(end));
    if !host.contains('.') || inside {
        return Err(format!("{host} is not a public address."));
    }
    let listed = allowed.iter().any(|a| {
        let a = a.trim().to_lowercase();
        host == a || host.ends_with(&format!(".{a}"))
    });
    if !allowed.is_empty() && !listed {
        return Err(format!(
            "Settings do not let workflows call {host}. Add it to the allowed addresses."
        ));
    }
    Ok((url, host))
}

async fn public_addresses(host: &str) -> Result<Vec<SocketAddr>, String> {
    let found: Vec<SocketAddr> = tokio::net::lookup_host((host, 443))
        .await
        .map_err(|_| format!("{host} was not found."))?
        .collect();
    if found.is_empty() {
        return Err(format!("{host} was not found."));
    }
    if !found.iter().all(|a| public_ip(a.ip())) {
        return Err(format!("{host} is not a public address."));
    }
    Ok(found)
}

impl Net {
    /// Calls the address; `{ status, ok, headers, body }`, with the body read as JSON when it is JSON. An answer of
    /// 400 or more is an error with the start of what it said.
    pub async fn call(&self, r: &Request, allowed: &[String]) -> Result<Value, String> {
        let (mut url, host) = address(&r.url, allowed)?;
        let mut client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .no_proxy()
            .timeout(Duration::from_secs(r.timeout.clamp(1, 90)))
            .user_agent("DashApp-Workflows/1");
        if let Some(base) = &self.base {
            let to = format!("{base}{}", &url[url::Position::BeforePath..]);
            url = Url::parse(&to).map_err(|e| e.to_string())?;
        } else {
            let to = public_addresses(&host).await?;
            client = client.resolve_to_addrs(&host, &to);
        }
        let client = client.build().map_err(|e| e.to_string())?;
        let method = reqwest::Method::from_bytes(r.method.as_bytes())
            .map_err(|_| format!("\"{}\" is not a method.", r.method))?;
        let mut call = client.request(method, url);
        for (name, value) in &r.headers {
            if REFUSED_HEADERS.contains(&name.to_lowercase().as_str()) {
                return Err(format!(
                    "The header \"{name}\" is not allowed. Keys belong in Integrations."
                ));
            }
            call = call.header(name, value);
        }
        if !r.body.trim().is_empty() {
            let typed = r
                .headers
                .iter()
                .any(|(n, _)| n.eq_ignore_ascii_case("content-type"));
            if !typed && serde_json::from_str::<Value>(&r.body).is_ok() {
                call = call.header("content-type", "application/json");
            }
            call = call.body(r.body.clone());
        }
        let answer = call.send().await.map_err(|e| {
            if e.is_timeout() {
                format!("{host} did not answer in time.")
            } else if e.is_builder() {
                "A header or the body cannot be sent as it is.".to_owned()
            } else {
                format!("{host} could not be reached.")
            }
        })?;
        read(answer, &host).await
    }
}

async fn read(mut answer: reqwest::Response, host: &str) -> Result<Value, String> {
    let status = answer.status();
    let headers: Map<String, Value> = ["content-type", "location", "retry-after"]
        .iter()
        .filter_map(|n| {
            let v = answer.headers().get(*n)?.to_str().ok()?;
            Some(((*n).to_owned(), json!(v)))
        })
        .collect();
    let mut bytes = Vec::new();
    while let Some(chunk) = answer
        .chunk()
        .await
        .map_err(|_| format!("{host} stopped answering."))?
    {
        bytes.extend_from_slice(&chunk);
        if bytes.len() > MAX_BODY {
            return Err(format!("{host} answered more than 256 KB."));
        }
    }
    let text = String::from_utf8_lossy(&bytes).into_owned();
    if status.as_u16() >= 400 {
        return Err(format!(
            "{host} answered {}: {}",
            status.as_u16(),
            crate::store::short(text.trim(), 300)
        ));
    }
    let body = serde_json::from_str(&text).unwrap_or(json!(text));
    Ok(
        json!({ "status": status.as_u16(), "ok": status.is_success(), "headers": headers, "body": body }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_addresses() {
        for (bad, why) in [
            ("nope", "not an address"),
            ("http://example.com", "Only https"),
            ("https://example.com:8443/", "Only https"),
            ("https://me:pw@example.com/", "names and passwords"),
            ("https://127.0.0.1/", "not a number"),
            ("https://2130706433/", "not a number"),
            ("https://[::1]/", "not a number"),
            ("https://localhost/", "not a public"),
            ("https://db.internal/", "not a public"),
        ] {
            let e = address(bad, &[]).unwrap_err();
            assert!(e.contains(why), "{bad}: {e}");
        }
        let only = ["example.com".to_owned()];
        assert!(address("https://api.example.com/x", &only).is_ok());
        assert!(
            address("https://notexample.com/x", &only)
                .unwrap_err()
                .contains("Settings")
        );
        assert!(address("https://api.other.com/x", &[]).is_ok());
    }

    #[tokio::test]
    async fn looks_names_up_first() {
        // `localhost.localdomain`-like names answer with a private address or not at all; both are refused.
        let net = Net::default();
        let r = Request {
            method: "GET".into(),
            url: "https://nothing-here.invalid/".into(),
            timeout: 5,
            ..Request::default()
        };
        assert!(net.call(&r, &[]).await.unwrap_err().contains("not found"));
        assert!(public_addresses("localhost").await.is_err());
    }
}
