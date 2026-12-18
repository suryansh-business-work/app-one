//! How a webhook reaches the internet: public https addresses only. The host is looked up first and every address it
//! has must be public; the connection then goes to exactly those addresses, so a name that changes its mind cannot
//! lead inside. Redirects are not followed (the next address would be one nobody checked), no proxy, ten seconds.

use crate::common::short;
use portal_engine::net::public_ip;
use std::net::SocketAddr;
use std::time::{Duration, Instant};
use url::{Host, Position, Url};

const PATIENCE: Duration = Duration::from_secs(10);
/// The most of an answer that is read.
const ANSWER_MAX: usize = 16 * 1024;

/// With `base`, every request goes to that server instead (the tests).
#[derive(Debug, Clone, Default)]
pub struct Net {
    pub base: Option<String>,
}

/// What came of a call. `error` is set whenever the address did not take it.
#[derive(Debug, Clone, Default)]
pub struct Reply {
    pub status: Option<u16>,
    pub ms: i64,
    pub body: String,
    pub error: Option<String>,
}

/// The address with its host name, when it may be called at all.
pub fn address(text: &str) -> Result<(Url, String), String> {
    let url = Url::parse(text.trim())
        .map_err(|_| "Enter an address such as https://api.example.com/hooks.")?;
    if url.scheme() != "https" {
        return Err("Webhooks must use https://".into());
    }
    if url.port().is_some() || !url.username().is_empty() || url.password().is_some() {
        return Err("Leave the port, name and password out of the address.".into());
    }
    let Some(Host::Domain(host)) = url.host() else {
        return Err("Use a name such as api.example.com, not a number.".into());
    };
    let host = host.trim_end_matches('.').to_lowercase();
    let last = host.rsplit('.').next().unwrap_or_default();
    if !host.contains('.') || ["local", "internal", "localhost", "lan", "arpa"].contains(&last) {
        return Err("Use a public name such as api.example.com.".into());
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
    /// Whether the address can be called: its form, and that its name leads to public machines.
    pub async fn reachable(&self, text: &str) -> Result<(), String> {
        let (_, host) = address(text)?;
        if self.base.is_none() {
            public_addresses(&host).await?;
        }
        Ok(())
    }

    /// Posts a JSON body.
    pub async fn post(&self, to: &str, headers: &[(&str, String)], body: &str) -> Reply {
        let started = Instant::now();
        let mut reply = match self.try_post(to, headers, body).await {
            Ok(r) => r,
            Err(error) => Reply {
                error: Some(error),
                ..Reply::default()
            },
        };
        reply.ms = i64::try_from(started.elapsed().as_millis()).unwrap_or(i64::MAX);
        reply
    }

    async fn try_post(
        &self,
        to: &str,
        headers: &[(&str, String)],
        body: &str,
    ) -> Result<Reply, String> {
        let (mut url, host) = address(to)?;
        let mut client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .no_proxy()
            .timeout(PATIENCE)
            .user_agent("DashApp-Webhooks/1");
        if let Some(base) = &self.base {
            let local = format!("{base}{}", &url[Position::BeforePath..]);
            url = Url::parse(&local).map_err(|e| e.to_string())?;
        } else {
            let found = public_addresses(&host).await?;
            client = client.resolve_to_addrs(&host, &found);
        }
        let client = client.build().map_err(|e| e.to_string())?;
        let mut call = client.post(url).header("content-type", "application/json");
        for (name, value) in headers {
            call = call.header(*name, value);
        }
        let mut answer = call.body(body.to_owned()).send().await.map_err(|e| {
            if e.is_timeout() {
                format!("{host} did not answer within 10 seconds.")
            } else {
                format!("{host} could not be reached.")
            }
        })?;
        let status = answer.status();
        let mut bytes = Vec::new();
        // A broken end of an answer does not undo that the address took the event.
        while let Ok(Some(chunk)) = answer.chunk().await {
            bytes.extend_from_slice(&chunk);
            if bytes.len() >= ANSWER_MAX {
                break;
            }
        }
        let error = if status.is_success() {
            None
        } else if status.is_redirection() {
            Some(format!(
                "{host} answered {}. Redirects are not followed: use the final address.",
                status.as_u16()
            ))
        } else {
            Some(format!("{host} answered {}.", status.as_u16()))
        };
        Ok(Reply {
            status: Some(status.as_u16()),
            ms: 0,
            body: short(&String::from_utf8_lossy(&bytes), ANSWER_MAX),
            error,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_public_https_names_are_taken() {
        for (bad, why) in [
            ("nope", "such as"),
            ("http://example.com", "https://"),
            ("https://example.com:8443/", "port"),
            ("https://me:pw@example.com/", "password"),
            ("https://127.0.0.1/", "not a number"),
            ("https://2130706433/", "not a number"),
            ("https://[::1]/", "not a number"),
            ("https://localhost/", "public name"),
            ("https://db.internal./", "public name"),
        ] {
            let e = address(bad).unwrap_err();
            assert!(e.contains(why), "{bad}: {e}");
        }
        assert_eq!(
            address(" https://API.example.com/x?y=1 ").unwrap().1,
            "api.example.com"
        );
    }

    #[tokio::test]
    async fn names_are_looked_up_before_the_call() {
        let net = Net::default();
        let r = net.post("https://nothing-here.invalid/", &[], "{}").await;
        assert!(r.status.is_none() && r.error.unwrap().contains("not found"));
        assert!(
            net.reachable("https://nothing-here.invalid/")
                .await
                .is_err()
        );
        assert!(public_addresses("localhost").await.is_err());
    }
}
