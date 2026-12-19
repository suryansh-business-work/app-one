//! Importing a file from a public `https` link. The server opens an address a person typed, so it only ever talks to
//! public machines: every address of the host must be public (`portal_engine::net`) and the connection goes to exactly
//! those (a name cannot answer differently the second time). Redirects are not followed: the person is told where the
//! link leads. What arrives is held to the same rules as any upload.

use crate::model::{FileRow, KINDS, Viewer};
use crate::rules::{self, size_text};
use crate::store::{self, PART};
use crate::upload::{self, NewUpload, Session};
use mongodb::bson::doc;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::net::public_addresses;
use portal_engine::records::Records;
use reqwest::{Client, Response, redirect};
use std::net::SocketAddr;
use std::time::Duration;
use url::{Host, Url};

const TIMEOUT: Duration = Duration::from_secs(90);
const UA: &str = "DashApp-Uploads/1.0";

/// How links are opened. `local` lets this crate's tests read a server on 127.0.0.1; a portal never sets it.
#[derive(Debug, Clone, Copy, Default)]
pub struct Importer {
    pub local: bool,
}

/// Where a redirect leads, in words.
fn moved(from: &Url, res: &Response) -> ApiError {
    let to = res
        .headers()
        .get("location")
        .and_then(|l| l.to_str().ok())
        .and_then(|l| from.join(l).ok())
        .filter(|u| u.as_str().len() <= 500);
    ApiError::bad_request(match to {
        Some(u) => format!("This link leads on to {u}. Import that one if you trust it."),
        None => "This link leads somewhere else. Use the file's own link.".into(),
    })
}

fn unreachable(e: &reqwest::Error) -> ApiError {
    ApiError::bad_request(if e.is_timeout() {
        "The other site took too long to answer."
    } else {
        "The other site could not be reached."
    })
}

impl Importer {
    /// The link, if it may be opened at all.
    fn parse(self, raw: &str) -> ApiResult<Url> {
        let u = Url::parse(raw.trim())
            .map_err(|_| ApiError::bad_request("Enter a whole link, starting with https://."))?;
        if self.local {
            return Ok(u);
        }
        if u.scheme() != "https" {
            return Err(ApiError::bad_request(
                "Only links that start with https:// can be imported.",
            ));
        }
        if !u.username().is_empty() || u.password().is_some() {
            return Err(ApiError::bad_request(
                "The link carries a user name or password. Use one without.",
            ));
        }
        if u.port().is_some() {
            return Err(ApiError::bad_request(
                "Links with a port number cannot be imported.",
            ));
        }
        Ok(u)
    }

    /// The link's host and the addresses to connect to; an error when any of them is not public.
    async fn addresses(self, u: &Url) -> ApiResult<(String, Vec<SocketAddr>)> {
        let host = match u.host() {
            Some(Host::Ipv6(ip)) => ip.to_string(),
            Some(h) => h.to_string(),
            None => return Err(ApiError::bad_request("The link names no site.")),
        };
        let found = if self.local {
            let port = u.port_or_known_default().unwrap_or(80);
            tokio::net::lookup_host((host.as_str(), port))
                .await
                .map(Iterator::collect)
                .map_err(|e| e.to_string())
        } else {
            public_addresses(&host).await
        };
        match found {
            Ok(at) => Ok((host, at)),
            Err(why) => Err(ApiError::bad_request(format!(
                "{why} Only public links can be imported."
            ))),
        }
    }

    /// Opens the link, at exactly the addresses that were checked.
    async fn open(self, raw: &str) -> ApiResult<Response> {
        let u = self.parse(raw)?;
        let (host, at) = self.addresses(&u).await?;
        let http = Client::builder()
            .resolve_to_addrs(&host, &at)
            .redirect(redirect::Policy::none())
            .no_proxy()
            .timeout(TIMEOUT)
            .user_agent(UA)
            .build()
            .map_err(|e| ApiError::internal(&e))?;
        let res = http
            .get(u.clone())
            .send()
            .await
            .map_err(|e| unreachable(&e))?;
        if res.status().is_redirection() {
            return Err(moved(&u, &res));
        }
        Ok(res)
    }

    /// Reads the link into the library.
    pub async fn import(
        self,
        records: &Records,
        org: &str,
        link: &str,
        new: NewUpload,
        who: &Viewer,
    ) -> ApiResult<FileRow> {
        let rules = rules::load(records, org, "portals").await?;
        let most = KINDS.iter().map(|k| rules.max_bytes(k)).max().unwrap_or(0);
        let mut res = self.open(link).await?;
        if !res.status().is_success() {
            return Err(ApiError::bad_request(format!(
                "The other site answered {} instead of a file.",
                res.status().as_u16()
            )));
        }
        let too_large = || {
            ApiError::bad_request(format!(
                "This file is larger than {}, the most taken here.",
                size_text(most)
            ))
        };
        let promised = res.content_length().and_then(|n| i64::try_from(n).ok());
        if promised.is_some_and(|n| n > most) {
            return Err(too_large());
        }
        let name = if new.name.trim().is_empty() {
            name_in(res.url())
        } else {
            new.name.clone()
        };
        // Checks the folder, the visibility and the room like any upload; the size is known at the end.
        let mut s = upload::start(
            records,
            org,
            NewUpload {
                name,
                size: promised.filter(|n| *n > 0).unwrap_or(1),
                source: "import",
                from: Some(link.trim().to_owned()),
                ..new
            },
            who,
        )
        .await?;
        match self.copy(records, &mut s, &mut res, most).await {
            Ok(true) => upload::finish(records, &s, who).await,
            Ok(false) => {
                upload::cancel(records, &s).await?;
                Err(too_large())
            }
            Err(e) => {
                upload::cancel(records, &s).await?;
                Err(e)
            }
        }
    }

    /// The bytes, part by part; false when there are more than `most`.
    async fn copy(
        self,
        records: &Records,
        s: &mut Session,
        res: &mut Response,
        most: i64,
    ) -> ApiResult<bool> {
        let mut part: Vec<u8> = Vec::with_capacity(PART);
        let (mut n, mut size) = (0_i64, 0_i64);
        while let Some(bytes) = res.chunk().await.map_err(|e| unreachable(&e))? {
            size += i64::try_from(bytes.len()).unwrap_or(i64::MAX);
            if size > most {
                return Ok(false);
            }
            part.extend_from_slice(&bytes);
            while part.len() >= PART {
                let rest = part.split_off(PART);
                store::put_part(&records.db, &s.id, n, &part).await?;
                part = rest;
                n += 1;
            }
        }
        if !part.is_empty() {
            store::put_part(&records.db, &s.id, n, &part).await?;
        }
        if size == 0 {
            return Err(ApiError::bad_request("The other site sent an empty file."));
        }
        s.size = size;
        upload::sessions(records)
            .update_one(doc! { "_id": &s.id }, doc! { "$set": { "size": size } })
            .await?;
        Ok(true)
    }
}

/// The file's name in a link: its last part, or the site's name.
fn name_in(u: &Url) -> String {
    let last = u
        .path_segments()
        .and_then(|mut p| p.next_back())
        .unwrap_or_default();
    let name = percent_decoded(last);
    if name.trim().is_empty() {
        u.host_str().unwrap_or("file").replace('.', "-")
    } else {
        name
    }
}

fn percent_decoded(text: &str) -> String {
    let b = text.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        let hex = (b[i] == b'%')
            .then(|| text.get(i + 1..i + 3))
            .flatten()
            .and_then(|h| u8::from_str_radix(h, 16).ok());
        out.push(hex.unwrap_or(b[i]));
        i += if hex.is_some() { 3 } else { 1 };
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn links_to_private_places_are_refused() {
        let i = Importer::default();
        for (link, why) in [
            ("not a link", "whole link"),
            ("http://example.com/a.png", "https://"),
            ("ftp://example.com/a.png", "https://"),
            ("https://me:pw@example.com/a.png", "user name or password"),
            ("https://example.com:8443/a.png", "port number"),
            ("https://127.0.0.1/a.png", "127.0.0.1 is not a public"),
            ("https://[::1]/a.png", "::1 is not a public"),
            ("https://2130706433/a.png", "127.0.0.1 is not a public"),
            ("https://localhost/a.png", "localhost is not a public"),
            ("https://nothing-here.invalid/a.png", "was not found"),
        ] {
            let e = i.open(link).await.unwrap_err();
            assert!(e.message.contains(why), "{link}: {}", e.message);
        }
    }

    #[test]
    fn a_name_comes_from_the_link() {
        let n = |l: &str| name_in(&Url::parse(l).unwrap());
        assert_eq!(n("https://a.com/x/My%20photo.png?s=1"), "My photo.png");
        assert_eq!(n("https://a.com/100%25.pdf"), "100%.pdf");
        assert_eq!(n("https://a.com/50%-off.pdf"), "50%-off.pdf");
        assert_eq!(n("https://files.a.com/"), "files-a-com");
    }
}
