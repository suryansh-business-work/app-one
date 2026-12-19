//! Opening an address on the internet to see whether it works: the status it answers, how long that took and the
//! certificate it shows. Only public `https://` names are opened. The name is looked up first and every address it has
//! must be public; the connection then goes to exactly those addresses, so nobody can make this server read a machine
//! inside. Redirects are not followed blindly: an answer that points elsewhere counts as an answer, and [`Net::json`]
//! checks every step like the first one.

use crate::clock::{DAY_MS, HOUR_MS, MINUTE_MS};
use portal_engine::calendar::day_number;
use portal_engine::net::public_ip;
use reqwest::{Client, Response, Url, redirect::Policy, tls::TlsInfo};
use serde::Serialize;
use serde_json::Value;
use std::net::SocketAddr;
use std::time::{Duration, Instant};

const PATIENCE: Duration = Duration::from_secs(10);
const JSON_MAX: usize = 512 * 1024;
const HOPS: usize = 3;

/// How checks reach the internet. With `base`, every request goes to that server instead (the tests).
#[derive(Debug, Clone, Default)]
pub struct Net {
    pub base: Option<String>,
}

/// What a certificate says, in whole days where a person reads it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Certificate {
    pub issuer: String,
    pub valid_from: i64,
    pub valid_to: i64,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Answer {
    pub status: Option<u16>,
    pub ms: i64,
    pub error: Option<String>,
    pub certificate: Option<Certificate>,
}

/// The address, when it may be opened at all, with its host name.
pub fn address(text: &str) -> Result<(Url, String), String> {
    let url =
        Url::parse(text.trim()).map_err(|_| "Enter an address such as https://example.com.")?;
    let plain = url.scheme() == "https"
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none();
    if !plain {
        return Err("Use a plain https:// address, without a port, name or password.".into());
    }
    let host = url.domain().unwrap_or_default().trim_end_matches('.');
    let last = host.rsplit('.').next().unwrap_or_default();
    if !host.contains('.') || ["local", "internal", "localhost", "lan", "arpa"].contains(&last) {
        return Err("Use a public name such as api.example.com.".into());
    }
    let host = host.to_lowercase();
    Ok((url, host))
}

async fn open_to(host: &str) -> Result<Vec<SocketAddr>, String> {
    let found: Vec<SocketAddr> = match tokio::net::lookup_host((host, 443)).await {
        Ok(all) => all.collect(),
        Err(_) => Vec::new(),
    };
    if found.is_empty() {
        Err("The name was not found (DNS).".into())
    } else if found.iter().any(|a| !public_ip(a.ip())) {
        Err("The name leads to an address that is not public.".into())
    } else {
        Ok(found)
    }
}

/// Why a request failed, in words a status board can show.
fn why(e: &reqwest::Error) -> String {
    let mut causes = String::new();
    let mut at: Option<&dyn std::error::Error> = Some(e);
    while let Some(cause) = at {
        causes.push_str(&cause.to_string().to_lowercase());
        at = cause.source();
    }
    if e.is_timeout() {
        "No answer within 10 seconds.".into()
    } else if causes.contains("certificate") {
        "Its certificate is not valid (run out, or for another name).".into()
    } else {
        "It could not be reached.".into()
    }
}

impl Net {
    async fn get(&self, address_text: &str) -> Result<Response, String> {
        let (url, host) = address(address_text)?;
        let setup = Client::builder()
            .redirect(Policy::none())
            .no_proxy()
            .timeout(PATIENCE)
            .tls_info(true)
            .user_agent("DashApp-Status/1");
        let (setup, url) = match &self.base {
            Some(base) => {
                let query = url.query().map_or(String::new(), |q| format!("?{q}"));
                let local = format!("{base}/{host}{}{query}", url.path());
                (setup, Url::parse(&local).map_err(|e| e.to_string())?)
            }
            None => (setup.resolve_to_addrs(&host, &open_to(&host).await?), url),
        };
        let client = setup.build().map_err(|e| e.to_string())?;
        client.get(url).send().await.map_err(|e| why(&e))
    }

    /// Opens an address once.
    pub async fn check(&self, address_text: &str) -> Answer {
        let started = Instant::now();
        let got = self.get(address_text).await;
        let ms = i64::try_from(started.elapsed().as_millis()).unwrap_or(i64::MAX);
        match got {
            Ok(answer) => Answer {
                status: Some(answer.status().as_u16()),
                ms,
                error: None,
                certificate: answer
                    .extensions()
                    .get::<TlsInfo>()
                    .and_then(TlsInfo::peer_certificate)
                    .and_then(read_certificate),
            },
            Err(error) => Answer {
                ms,
                error: Some(error),
                ..Answer::default()
            },
        }
    }

    /// A public JSON document of at most 512 KB, following at most three redirects, each checked like the first.
    pub async fn json(&self, address_text: &str) -> Result<Value, String> {
        let mut next = address_text.to_owned();
        for _ in 0..=HOPS {
            let mut answer = self.get(&next).await?;
            if answer.status().is_redirection() {
                let to = answer
                    .headers()
                    .get("location")
                    .and_then(|v| v.to_str().ok());
                next = to.ok_or("It points nowhere.")?.to_owned();
                continue;
            }
            if !answer.status().is_success() {
                return Err(format!("It answered {}.", answer.status().as_u16()));
            }
            let mut body = Vec::new();
            while let Some(part) = answer.chunk().await.map_err(|e| why(&e))? {
                body.extend_from_slice(&part);
                if body.len() > JSON_MAX {
                    return Err("It answered too much.".into());
                }
            }
            return serde_json::from_slice(&body).map_err(|_| "It did not answer JSON.".into());
        }
        Err("It keeps pointing elsewhere.".into())
    }
}

// ---- Reading a certificate (the few DER parts a date and an issuer need) ----

/// One DER element: its tag, what it holds, and what follows it.
fn element(der: &[u8]) -> Option<(u8, &[u8], &[u8])> {
    let (&tag, rest) = der.split_first()?;
    let (&first, rest) = rest.split_first()?;
    let (len, rest) = if first < 0x80 {
        (usize::from(first), rest)
    } else {
        let n = usize::from(first & 0x7f);
        if n == 0 || n > 4 || rest.len() < n {
            return None;
        }
        let len = rest[..n]
            .iter()
            .fold(0, |sum, b| (sum << 8) | usize::from(*b));
        (len, &rest[n..])
    };
    (rest.len() >= len).then(|| (tag, &rest[..len], &rest[len..]))
}

/// `YYMMDDHHMMSSZ` (tag 0x17) or `YYYYMMDDHHMMSSZ` (tag 0x18) as epoch milliseconds.
fn moment(tag: u8, raw: &[u8]) -> Option<i64> {
    let text = std::str::from_utf8(raw).ok()?.strip_suffix('Z')?;
    if !text.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let full = match (tag, text.len()) {
        (0x17, 12) if text < "50" => format!("20{text}"),
        (0x17, 12) => format!("19{text}"),
        (0x18, 14) => text.to_owned(),
        _ => return None,
    };
    let part = |from: usize| full[from..from + 2].parse::<i64>().ok();
    let day = day_number(&format!("{}-{}-{}", &full[..4], &full[4..6], &full[6..8]))?;
    Some(day * DAY_MS + part(8)? * HOUR_MS + part(10)? * MINUTE_MS + part(12)? * 1000)
}

/// The organization (or else the common name) in a distinguished name.
fn named(mut name: &[u8]) -> String {
    let (mut organization, mut common) = (String::new(), String::new());
    while let Some((_, set, rest)) = element(name) {
        name = rest;
        let pair = element(set).map(|(_, pair, _)| pair);
        let Some((6, kind, value)) = pair.and_then(element) else {
            continue;
        };
        let text = element(value).map_or_else(String::new, |(_, v, _)| {
            String::from_utf8_lossy(v).into_owned()
        });
        match kind {
            [0x55, 4, 10] => organization = text,
            [0x55, 4, 3] => common = text,
            _ => {}
        }
    }
    if organization.is_empty() {
        common
    } else {
        organization
    }
}

/// Who issued a certificate and from when to when it counts.
pub fn read_certificate(der: &[u8]) -> Option<Certificate> {
    let (_, whole, _) = element(der)?;
    let (_, mut body, _) = element(whole)?;
    // The version is optional; then the serial number and the algorithm.
    if body.first() == Some(&0xa0) {
        body = element(body)?.2;
    }
    let body = element(element(body)?.2)?.2;
    let (_, issuer, body) = element(body)?;
    let (_, dates, _) = element(body)?;
    let (from_tag, from, rest) = element(dates)?;
    let (to_tag, to, _) = element(rest)?;
    Some(Certificate {
        issuer: named(issuer),
        valid_from: moment(from_tag, from)?,
        valid_to: moment(to_tag, to)?,
    })
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use crate::clock::format;
    use axum::http::{StatusCode, header};
    use axum::response::IntoResponse;
    use base64::Engine;
    use base64::engine::general_purpose::STANDARD;
    use std::sync::{Arc, Mutex};

    /// What the pretend internet answers: path (`/<host>/<path>`, with or without `?query`) to status and body,
    /// changed as a test goes on.
    pub type World = Arc<Mutex<std::collections::HashMap<String, (u16, String)>>>;

    /// A local server in place of the internet. An address nobody set answers 404; status 302 redirects to its body.
    pub async fn internet() -> (Net, World) {
        let world = World::default();
        let seen = world.clone();
        let app = axum::Router::new().fallback(move |uri: axum::http::Uri| {
            let found = {
                let all = seen.lock().unwrap();
                let whole = uri.path_and_query().map_or("", |p| p.as_str());
                all.get(whole).or_else(|| all.get(uri.path())).cloned()
            };
            async move {
                let (status, body) = found.unwrap_or((404, String::new()));
                let code = StatusCode::from_u16(status).unwrap();
                if status == 302 {
                    (code, [(header::LOCATION, body)]).into_response()
                } else {
                    (code, body).into_response()
                }
            }
        });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await });
        (Net { base: Some(base) }, world)
    }

    pub fn say(world: &World, path: &str, status: u16, body: &str) {
        world
            .lock()
            .unwrap()
            .insert(path.into(), (status, body.into()));
    }

    #[test]
    fn only_public_https_names_are_opened() {
        for bad in [
            "nope",
            "http://example.com",
            "https://example.com:8443",
            "https://me:pw@example.com",
            "https://127.0.0.1/",
            "https://[::1]/",
            "https://localhost/",
            "https://db.internal/",
            "ftp://example.com",
        ] {
            assert!(address(bad).is_err(), "{bad}");
        }
        assert_eq!(
            address(" https://API.example.com/x ").unwrap().1,
            "api.example.com"
        );
    }

    #[tokio::test]
    async fn a_name_must_exist_and_lead_outside() {
        let gone = Net::default().check("https://nothing-here.invalid/").await;
        assert_eq!(gone.error.unwrap(), "The name was not found (DNS).");
        assert!(
            open_to("localhost")
                .await
                .unwrap_err()
                .contains("not public")
        );
    }

    #[tokio::test]
    async fn answers_and_documents_are_read() {
        let (net, world) = internet().await;
        say(&world, "/example.com/", 200, "hello");
        say(&world, "/example.com/a", 302, "https://example.org/b");
        say(&world, "/example.org/b", 200, "{\"ok\":true}");
        say(&world, "/example.com/loop", 302, "https://example.com/loop");
        assert_eq!(net.check("https://example.com").await.status, Some(200));
        assert_eq!(net.check("https://example.com/x").await.status, Some(404));
        assert_eq!(net.json("https://example.com/a").await.unwrap()["ok"], true);
        for (path, what) in [("", "JSON"), ("x", "404"), ("loop", "elsewhere")] {
            let e = net.json(&format!("https://example.com/{path}")).await;
            assert!(e.unwrap_err().contains(what), "{path}");
        }
        let nobody = Net {
            base: Some("http://127.0.0.1:1".into()),
        };
        let e = nobody.check("https://example.com").await.error.unwrap();
        assert_eq!(e, "It could not be reached.");
    }

    #[test]
    fn certificates_are_read() {
        // Made with openssl for O=Example Trust, CN=example.com.
        let der = STANDARD
            .decode(concat!(
                "MIIBtDCCAVmgAwIBAgIUSvMqNlott18mKm66PkhLQKozgiUwCgYIKoZIzj0EAwIwLjEWMBQGA1UECgwNRXhhbXBsZSBUcnVz",
                "dDEUMBIGA1UEAwwLZXhhbXBsZS5jb20wIBcNMjYwMTAyMDMwNDA1WhgPMjA1MTAxMDIwMzA0MDVaMC4xFjAUBgNVBAoMDUV4",
                "YW1wbGUgVHJ1c3QxFDASBgNVBAMMC2V4YW1wbGUuY29tMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEivsHSvgx3oWp2fnA",
                "gc60+SCHm51px4VIMbdsDmcfbQtQWGL6QTcnsNUrx2soU15LV6o/U8kG0ftzDtWW7S/PD6NTMFEwHQYDVR0OBBYEFO3WsQgV",
                "BaqusdJq5VDk73xwsBZgMB8GA1UdIwQYMBaAFO3WsQgVBaqusdJq5VDk73xwsBZgMA8GA1UdEwEB/wQFMAMBAf8wCgYIKoZI",
                "zj0EAwIDSQAwRgIhAOQ4lxXjp71l+Oc1eXL6iQbHoGE4SAeA9bmy+rAKeb/pAiEAj9vtF8D/CxSL6hfadOywYonK5rv2Ca1n",
                "8sgX0WnfgNM=",
            ))
            .unwrap();
        let c = read_certificate(&der).unwrap();
        assert_eq!(c.issuer, "Example Trust");
        assert_eq!(format(c.valid_from), "2026-01-02T03:04:05Z");
        assert_eq!(format(c.valid_to), "2051-01-02T03:04:05Z");
        for cut in 0..der.len().min(120) {
            assert!(read_certificate(&der[..cut]).is_none());
        }
        assert_eq!(
            moment(0x17, b"991231235959Z").map(format),
            Some("1999-12-31T23:59:59Z".into())
        );
        assert_eq!(moment(0x17, b"99123123595"), None);
        assert_eq!(moment(0x17, b"9912312359xxZ"), None);
        assert_eq!(moment(0x04, b"991231235959Z"), None);
    }
}
