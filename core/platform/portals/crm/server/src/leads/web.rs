//! Reading other websites from the server (a lead's website pages, an image by its link): only `http(s)` links on
//! public hosts, a time limit, a size limit and the CRM's own user agent.

use portal_engine::error::{ApiError, ApiResult};
use std::net::IpAddr;
use std::time::Duration;

const UA: &str = "Mozilla/5.0 (compatible; DashAppCRM/1.0; +https://dashapp.cloud)";
pub const FETCH_TIMEOUT: Duration = Duration::from_secs(15);
/// The most bytes read from one page or image.
pub const MAX_BYTES: usize = 8 * 1024 * 1024;

/// A user-typed website as an absolute `http(s)` URL (`acme.in` → `https://acme.in/`), or None.
pub fn normalise_site(raw: &str) -> Option<url::Url> {
    let v = raw.trim();
    if v.is_empty() {
        return None;
    }
    let lower = v.to_ascii_lowercase();
    let with = if lower.starts_with("http://") || lower.starts_with("https://") {
        v.to_owned()
    } else if lower.contains("://") {
        return None;
    } else {
        format!("https://{v}")
    };
    let u = url::Url::parse(&with).ok()?;
    (matches!(u.scheme(), "http" | "https") && u.host_str().is_some_and(|h| !h.is_empty()))
        .then_some(u)
}

fn private_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            v.is_private()
                || v.is_loopback()
                || v.is_link_local()
                || v.is_unspecified()
                || v.is_broadcast()
                || v.octets()[0] == 0
                || (v.octets()[0] == 100 && (64..128).contains(&v.octets()[1]))
        }
        IpAddr::V6(v) => {
            v.is_loopback()
                || v.is_unspecified()
                || (v.segments()[0] & 0xfe00) == 0xfc00
                || (v.segments()[0] & 0xffc0) == 0xfe80
        }
    }
}

/// Whether the server may read this link: `http(s)` on a public host (tests may read their own mock on 127.0.0.1).
pub fn allowed(u: &url::Url) -> bool {
    if !matches!(u.scheme(), "http" | "https") {
        return false;
    }
    let Some(host) = u.host_str() else {
        return false;
    };
    if cfg!(test) {
        return true;
    }
    let h = host.trim_matches(['[', ']']).to_ascii_lowercase();
    if h == "localhost"
        || h.ends_with(".localhost")
        || h.ends_with(".internal")
        || h.ends_with(".local")
    {
        return false;
    }
    match h.parse::<IpAddr>() {
        Ok(ip) => !private_ip(ip),
        Err(_) => true,
    }
}

pub fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(FETCH_TIMEOUT)
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= 5 || !allowed(attempt.url()) {
                attempt.stop()
            } else {
                attempt.follow()
            }
        }))
        .user_agent(UA)
        .build()
        .unwrap_or_default()
}

/// What one read answered.
pub struct Fetched {
    pub status: u16,
    pub body: Vec<u8>,
    #[allow(dead_code)]
    pub content_type: String,
}

/// Reads a link (at most [`MAX_BYTES`]); refuses private hosts.
pub async fn fetch(http: &reqwest::Client, link: &str) -> ApiResult<Fetched> {
    let u = url::Url::parse(link).map_err(|_| ApiError::bad_request("This link is not valid."))?;
    if !allowed(&u) {
        return Err(ApiError::bad_request(
            "Only public http and https links can be read.",
        ));
    }
    let mut res = http
        .get(u)
        .header(
            "accept",
            "text/html,application/xhtml+xml,application/xml,image/*;q=0.9,*/*;q=0.8",
        )
        .send()
        .await
        .map_err(|e| {
            ApiError::bad_request(if e.is_timeout() {
                "Request timed out".to_owned()
            } else {
                format!("Could not open the page: {e}")
            })
        })?;
    let status = res.status().as_u16();
    let content_type = res
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .to_owned();
    let mut body = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|e| {
        ApiError::bad_request(if e.is_timeout() {
            "Request timed out".to_owned()
        } else {
            format!("Could not read the page: {e}")
        })
    })? {
        body.extend_from_slice(&chunk);
        if body.len() > MAX_BYTES {
            body.truncate(MAX_BYTES);
            break;
        }
    }
    Ok(Fetched {
        status,
        body,
        content_type,
    })
}

#[cfg(test)]
mod unit {
    use super::*;

    #[test]
    fn sites_are_normalised_and_private_hosts_spotted() {
        assert_eq!(
            normalise_site("acme.in").unwrap().as_str(),
            "https://acme.in/"
        );
        assert_eq!(
            normalise_site("HTTP://acme.in/menu").unwrap().as_str(),
            "http://acme.in/menu"
        );
        assert!(normalise_site("  ").is_none());
        assert!(normalise_site("ftp://acme.in").is_none());
        assert!(private_ip("10.0.0.1".parse().unwrap()));
        assert!(private_ip("127.0.0.1".parse().unwrap()));
        assert!(private_ip("169.254.169.254".parse().unwrap()));
        assert!(private_ip("::1".parse().unwrap()));
        assert!(!private_ip("8.8.8.8".parse().unwrap()));
    }
}
