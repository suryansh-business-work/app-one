//! A site on the organization's own domain. The owner of the domain points it here and proves it is theirs with a TXT
//! record; only then does this server answer at that name (`/site/…`, which the web server in front passes every
//! address of an unknown host to). An address under the platform's own domain is never served: a site's scripts there
//! would read the portals' sessions.

use crate::public::open_org;
use crate::routes::{internal, live, member};
use crate::rules::{self, text};
use crate::{seo, serve};
use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{Html, IntoResponse, Response};
use futures::TryStreamExt;
use futures::channel::oneshot;
use mongodb::bson::{Bson, Document, doc};
use mongodb::options::UpdateOptions;
use mongodb::{Database, IndexModel};
use portal_engine::catalog::catalog;
use portal_engine::config::portal_url;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::records::{RecordView, Records};
use serde_json::{Value, json};
use std::collections::BTreeSet;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, ToSocketAddrs, UdpSocket};
use std::time::Duration;

const DOMAINS: &str = "_site_domains";
/// The name of the TXT record in front of the domain.
const LABEL: &str = "_dashapp-site";

pub async fn ensure_indexes(db: &Database) -> Result<(), mongodb::error::Error> {
    let keys = doc! { "host": 1, "owned": 1 };
    db.collection::<Document>(DOMAINS)
        .create_index(IndexModel::builder().keys(keys).build())
        .await
        .map(|_| ())
}

// ---- Asking DNS ----

const A: u16 = 1;
const TXT: u16 = 16;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Answers {
    pub addresses: BTreeSet<Ipv4Addr>,
    pub texts: Vec<String>,
}

fn question(id: u16, name: &str, kind: u16) -> Vec<u8> {
    // Asks the server to look further by itself; one question.
    let mut out = [&id.to_be_bytes()[..], &[1, 0, 0, 1, 0, 0, 0, 0, 0, 0]].concat();
    for label in name.split('.') {
        out.push(u8::try_from(label.len()).unwrap_or(0));
        out.extend(label.as_bytes());
    }
    out.push(0);
    out.extend([kind.to_be_bytes(), [0, 1]].concat());
    out
}

fn short(b: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_be_bytes([*b.get(at)?, *b.get(at + 1)?]))
}

/// Where the name that starts at `at` ends.
fn after_name(b: &[u8], mut at: usize) -> Option<usize> {
    loop {
        match *b.get(at)? {
            0 => return Some(at + 1),
            n if n >= 0xc0 => return Some(at + 2),
            n => at += usize::from(n) + 1,
        }
    }
}

fn read(b: &[u8], id: u16) -> Option<Answers> {
    let failed = !matches!(b.get(3)? & 15, 0 | 3); // 3: there is no such name.
    if short(b, 0)? != id || failed {
        return None;
    }
    let mut at = 12;
    for _ in 0..short(b, 4)? {
        at = after_name(b, at)? + 4;
    }
    let mut out = Answers::default();
    for _ in 0..short(b, 6)? {
        at = after_name(b, at)?;
        let (kind, length) = (short(b, at)?, usize::from(short(b, at + 8)?));
        let data = b.get(at + 10..at + 10 + length)?;
        match (kind, data) {
            (A, [a, b, c, d]) => {
                out.addresses.insert(Ipv4Addr::new(*a, *b, *c, *d));
            }
            (TXT, _) => {
                let (mut text, mut rest) = (Vec::new(), data);
                while let Some((n, more)) = rest.split_first() {
                    let (part, next) = more.split_at_checked(usize::from(*n))?;
                    text.extend(part);
                    rest = next;
                }
                out.texts.push(String::from_utf8_lossy(&text).into_owned());
            }
            _ => {}
        }
        at += 10 + length;
    }
    Some(out)
}

fn ask(server: SocketAddr, name: &str, kind: u16) -> Option<Answers> {
    let id = u16::try_from(rules::now_millis().rem_euclid(65_521)).unwrap_or(7);
    let socket = UdpSocket::bind(("0.0.0.0", 0)).ok()?;
    socket.connect(server).ok()?;
    socket.set_read_timeout(Some(Duration::from_secs(3))).ok()?;
    for _ in 0..2 {
        socket.send(&question(id, name, kind)).ok()?;
        let mut b = [0; 4096];
        if let Ok(n) = socket.recv(&mut b)
            && let Some(found) = read(&b[..n], id)
        {
            return Some(found);
        }
    }
    None
}

/// The resolver of this machine, or a public one.
fn resolver() -> SocketAddr {
    let of_machine = std::fs::read_to_string("/etc/resolv.conf").unwrap_or_default();
    let ip = of_machine
        .lines()
        .filter_map(|l| l.strip_prefix("nameserver "))
        .find_map(|l| l.trim().parse::<IpAddr>().ok().filter(IpAddr::is_ipv4));
    SocketAddr::new(ip.unwrap_or(Ipv4Addr::new(1, 1, 1, 1).into()), 53)
}

/// What DNS says about a domain: where it points and the texts of its proof. None when DNS did not answer.
#[derive(Debug, Clone, Default)]
pub struct Found {
    pub domain: Answers,
    pub here: BTreeSet<Ipv4Addr>,
}

pub async fn look(server: SocketAddr, host: &str) -> Option<Found> {
    let host = host.to_owned();
    apart(move || {
        let mut domain = ask(server, &host, A)?;
        domain.texts = ask(server, &format!("{LABEL}.{host}"), TXT)?.texts;
        Some(Found {
            domain,
            here: here(),
        })
    })
    .await
    .flatten()
}

/// DNS answers late or never: the wait is on a thread of its own.
async fn apart<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Option<T> {
    let (tell, told) = oneshot::channel();
    std::thread::spawn(move || {
        // Nobody waits any more when the request was dropped.
        let _ = tell.send(work());
    });
    told.await.ok()
}

fn own_host() -> String {
    rules::clean_domain(&portal_url("website"))
}

/// This server's own addresses.
fn here() -> BTreeSet<Ipv4Addr> {
    let host = own_host();
    let name = host.split(':').next().unwrap_or_default();
    let all = (name, 443).to_socket_addrs().into_iter().flatten();
    all.filter_map(|a| match a.ip() {
        IpAddr::V4(ip) => Some(ip),
        IpAddr::V6(_) => None,
    })
    .collect()
}

// ---- What is kept ----

/// Under the platform's own domain, like shop.dashapp.cloud.
fn ours(host: &str) -> bool {
    let own = own_host();
    let here = own.split_once('.').map_or(own.as_str(), |(_, b)| b);
    [here, catalog().domain.as_str()]
        .iter()
        .any(|base| host == *base || host.ends_with(&format!(".{base}")))
}

fn proof(org: &str) -> String {
    format!("dashapp-site={org}")
}

fn hosts(site: &RecordView) -> Vec<String> {
    let list = site.values.get("domains").and_then(Value::as_array);
    list.into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(rules::clean_domain)
        .filter(|d| !d.is_empty())
        .collect()
}

fn key(org: &str, host: &str) -> Document {
    doc! { "_id": format!("{org}:{host}") }
}

/// Looks every domain of a site up now and keeps what was found.
pub async fn check(records: &Records, org: &str, id: &str, server: SocketAddr) -> ApiResult<Value> {
    let site = live(records, org, "sites", id, "Site not found").await?;
    for host in hosts(&site).iter().filter(|h| !ours(h)) {
        // Without an answer what was known stays: DNS that is away for a moment takes no website down.
        if let Some(found) = look(server, host).await {
            keep(records, org, id, host, &found)
                .await
                .map_err(|e| internal(&e))?;
        }
    }
    overview(records, org, id).await
}

async fn keep(
    records: &Records,
    org: &str,
    site: &str,
    host: &str,
    found: &Found,
) -> Result<(), mongodb::error::Error> {
    let coll = records.db.collection::<Document>(DOMAINS);
    let owned = found.domain.texts.iter().any(|t| t.trim() == proof(org));
    let points = found
        .domain
        .addresses
        .iter()
        .any(|a| found.here.contains(a));
    let addresses: Vec<String> = found
        .domain
        .addresses
        .iter()
        .map(ToString::to_string)
        .collect();
    if owned {
        // The domain changed hands: the newest proof counts.
        let others = doc! { "host": host, "orgId": { "$ne": org } };
        coll.update_many(others, doc! { "$set": { "owned": false } })
            .await?;
    }
    let set = doc! { "orgId": org, "site": site, "host": host, "owned": owned, "points": points, "addresses": addresses, "checkedAt": Bson::Int64(rules::now_millis()) };
    coll.update_one(key(org, host), doc! { "$set": set })
        .with_options(UpdateOptions::builder().upsert(true).build())
        .await
        .map(|_| ())
}

/// The domains of a site: the records to set at whoever runs the domain, and what the last look found.
pub async fn overview(records: &Records, org: &str, id: &str) -> ApiResult<Value> {
    let site = live(records, org, "sites", id, "Site not found").await?;
    let mut items = Vec::new();
    let target = own_host();
    for host in hosts(&site) {
        let row = records
            .db
            .collection::<Document>(DOMAINS)
            .find_one(key(org, &host))
            .await
            .map_err(|e| internal(&e))?;
        let is = |k: &str| row.as_ref().is_some_and(|d| d.get_bool(k).unwrap_or(false));
        let state = match (&row, is("owned"), is("points")) {
            _ if ours(&host) => "ours",
            (None, _, _) => "unknown",
            (_, true, true) => "works",
            (_, true, false) => "elsewhere",
            (_, false, _) => "unproven",
        };
        let found: Vec<&str> = row
            .iter()
            .filter_map(|d| d.get_array("addresses").ok())
            .flatten()
            .filter_map(Bson::as_str)
            .collect();
        let checked = row.as_ref().and_then(|d| d.get_i64("checkedAt").ok());
        items.push(json!({
            "host": host, "state": state, "found": found, "checkedAt": checked.map(rules::rfc3339),
            "records": [
                { "type": "TXT", "name": format!("{LABEL}.{host}"), "value": proof(org) },
                { "type": "CNAME", "name": host, "value": target },
            ],
        }));
    }
    let site_on = site.values.get("active").and_then(Value::as_bool) != Some(false);
    let here = apart(here).await.unwrap_or_default();
    let addresses: Vec<String> = here.iter().map(ToString::to_string).collect();
    Ok(json!({ "items": items, "addresses": addresses, "active": site_on }))
}

/// Looks at every proven domain again, so one that was sold or moved away stops being served.
pub async fn check_all(records: &Records) -> Result<(), String> {
    let rows: Vec<Document> = async {
        let coll = records.db.collection::<Document>(DOMAINS);
        coll.find(doc! { "owned": true }).await?.try_collect().await
    }
    .await
    .map_err(|e: mongodb::error::Error| e.to_string())?;
    for d in rows {
        let of = |k: &str| d.get_str(k).unwrap_or_default();
        if let Some(found) = look(resolver(), of("host")).await {
            keep(records, of("orgId"), of("site"), of("host"), &found)
                .await
                .map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// The organization and site key that may answer at `host`.
async fn owner(records: &Records, host: &str) -> ApiResult<Option<(String, String)>> {
    if ours(host) {
        return Ok(None);
    }
    let coll = records.db.collection::<Document>(DOMAINS);
    let row = coll
        .find_one(doc! { "host": host, "owned": true })
        .await
        .map_err(|e| internal(&e))?;
    let Some(row) = row else { return Ok(None) };
    let of = |k: &str| row.get_str(k).unwrap_or_default().to_owned();
    let org = of("orgId");
    let site = records.get(&org, "sites", &of("site")).await?;
    let on = site.filter(|s| {
        s.deleted_at.is_none()
            && s.values.get("active").and_then(Value::as_bool) != Some(false)
            && hosts(s).iter().any(|h| h == host)
    });
    if open_org(records, &org).await.is_err() {
        return Ok(None);
    }
    Ok(on.and_then(|s| Some((org, text(&s.values, "key")?))))
}

// ---- Routes ----

pub async fn list_route(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    member(&state, &headers, &org).await?;
    Ok(Json(overview(&state.records, &org, &id).await?))
}

pub async fn check_route(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    member(&state, &headers, &org).await?;
    Ok(Json(check(&state.records, &org, &id, resolver()).await?))
}

/// For the MCP tool.
pub async fn check_now(records: &Records, org: &str, id: &str) -> ApiResult<Value> {
    check(records, org, id, resolver()).await
}

/// `GET /api/public/domains/{host}`: 200 when a site answers there, so the web server in front may ask for a certificate.
pub async fn known(
    State(state): State<AppState>,
    Path(host): Path<String>,
) -> ApiResult<Json<Value>> {
    let host = rules::clean_domain(&host);
    owner(&state.records, &host)
        .await?
        .map(|_| Json(json!({ "host": host })))
        .ok_or_else(|| ApiError::not_found("No site answers at this domain."))
}

const NO_PAGE: &str = "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><title>Page not found</title><body style=\"font-family:system-ui,sans-serif;padding:48px 24px\"><h1>Page not found</h1><p>There is nothing at this address.</p></body></html>";

/// `GET /site/{path}`: the page of the site whose domain the visitor opened.
pub async fn serve_page(
    State(state): State<AppState>,
    headers: HeaderMap,
    path: Option<Path<String>>,
    Query(mut a): Query<serve::Address>,
) -> ApiResult<Response> {
    let host = headers.get(header::HOST).and_then(|h| h.to_str().ok());
    let host = host.unwrap_or_default().split(':').next();
    let host = rules::clean_domain(host.unwrap_or_default());
    let records = &state.records;
    let Some((org, key)) = owner(records, &host).await? else {
        return Ok((StatusCode::NOT_FOUND, Html(NO_PAGE)).into_response());
    };
    let path = path.map(|Path(p)| p).unwrap_or_default();
    match path.as_str() {
        "sitemap.xml" => return seo::sitemap_of(records, &org, &key).await,
        "robots.txt" => return seo::robots_of(records, &org, &key).await,
        _ => {}
    }
    a.path = format!("/{}", path.trim_end_matches('/'));
    match serve::document(records, &org, &key, &a, serve::SITE_CSP).await {
        Err(e) if e.status == StatusCode::NOT_FOUND => {
            Ok((StatusCode::NOT_FOUND, Html(NO_PAGE)).into_response())
        }
        other => other,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::{ORG, World, world};

    /// A DNS server that knows `texts` for every proof and this machine's own address for every name.
    fn dns(text: &str, address: Ipv4Addr) -> SocketAddr {
        let socket = UdpSocket::bind(("127.0.0.1", 0)).unwrap();
        let at = socket.local_addr().unwrap();
        let text = text.to_owned();
        std::thread::spawn(move || {
            let mut b = [0; 512];
            while let Ok((n, from)) = socket.recv_from(&mut b) {
                let end = after_name(&b[..n], 12).unwrap();
                let kind = short(&b, end).unwrap();
                let data = if kind == TXT {
                    [&[u8::try_from(text.len()).unwrap()], text.as_bytes()].concat()
                } else {
                    address.octets().to_vec()
                };
                let mut out = b[..n].to_vec();
                (out[2], out[3], out[7]) = (0x81, 0x80, 2);
                // An alias comes first, as real servers answer.
                for (kind, data) in [(5, vec![0]), (kind, data)] {
                    out.extend([0xc0, 12]);
                    out.extend(kind.to_be_bytes());
                    out.extend([0, 1, 0, 0, 0, 60]);
                    out.extend(u16::try_from(data.len()).unwrap().to_be_bytes());
                    out.extend(data);
                }
                let _ = socket.send_to(&out, from);
            }
        });
        at
    }

    async fn visit(w: &World, host: &str, path: &str) -> Response {
        let headers = HeaderMap::from_iter([(header::HOST, host.parse().unwrap())]);
        let path = path.strip_prefix("/site/").map(|p| Path(p.to_owned()));
        let address = Query(serve::Address::default());
        serve_page(State(w.h.state.clone()), headers, path, address)
            .await
            .unwrap()
    }

    #[test]
    fn dns_answers_are_read_and_broken_ones_are_not() {
        let at = dns("x", Ipv4Addr::new(10, 1, 2, 3));
        let a = ask(at, "shop.example", A).unwrap();
        assert_eq!(a.addresses.into_iter().collect::<Vec<_>>().len(), 1);
        assert_eq!(ask(at, "shop.example", TXT).unwrap().texts, ["x"]);
        for broken in [
            &[][..],
            &[0, 7, 0, 2],
            &[0, 7, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 9],
        ] {
            assert!(read(broken, 7).is_none());
        }
        assert!(ours("shop.dashapp.cloud") && !ours("dashapp.cloud.example"));
    }

    #[tokio::test]
    async fn a_site_answers_at_its_own_domain_once_it_is_proven() {
        let w = world().await;
        let s = w.site().await;
        w.publish("pages", &s.home, "<h1>Welcome</h1>").await;
        let r = &w.h.records;
        let path = format!("/sites/{}/domains", s.id);
        let (_, b) = w.get(&path).await;
        assert_eq!(b["items"][0]["state"], "unknown");
        assert_eq!(
            b["items"][0]["records"][0]["name"],
            "_dashapp-site.www.acme.com"
        );
        assert_eq!(visit(&w, "www.acme.com", "/site").await.status(), 404);

        let away = Ipv4Addr::new(203, 0, 113, 9);
        let wrong = dns("dashapp-site=someone-else", away);
        let b = check(r, ORG, &s.id, wrong).await.unwrap();
        assert_eq!(b["items"][0]["state"], "unproven");
        assert_eq!(b["items"][0]["found"], json!(["203.0.113.9"]));
        let b = check(r, ORG, &s.id, dns("dashapp-site=acme", away))
            .await
            .unwrap();
        assert_eq!(b["items"][0]["state"], "elsewhere");

        let page = visit(&w, "WWW.acme.com:443", "/site").await;
        assert_eq!(page.status(), 200);
        let csp = page.headers()[header::CONTENT_SECURITY_POLICY]
            .to_str()
            .unwrap();
        assert!(!csp.contains("sandbox"), "{csp}");
        assert!(!page.headers().contains_key("x-robots-tag"));
        assert!(
            crate::tests_sites::text_of(page)
                .await
                .contains("<h1>Welcome</h1>")
        );
        assert_eq!(
            visit(&w, "www.acme.com", "/site/nothing").await.status(),
            404
        );
        assert_eq!(w.raw_get("/site").await.status(), 404);
        assert_eq!(w.raw_get("/site/about").await.status(), 404);
        let robots = visit(&w, "www.acme.com", "/site/robots.txt").await;
        assert!(
            crate::tests_sites::text_of(robots)
                .await
                .contains("Sitemap: https://www.acme.com")
        );
        assert_eq!(
            visit(&w, "www.acme.com", "/site/sitemap.xml")
                .await
                .status(),
            200
        );
        assert_eq!(
            w.raw_get("/api/public/domains/www.acme.com").await.status(),
            200
        );
        assert_eq!(
            w.raw_get("/api/public/domains/other.com").await.status(),
            404
        );
        // Never under the platform's own domain, and not once the site gave the domain up.
        assert_eq!(
            visit(&w, "website.dashapp.cloud", "/site").await.status(),
            404
        );
        w.change("sites", &s.id, json!({ "domains": ["shop.dashapp.cloud"] }))
            .await;
        assert_eq!(visit(&w, "www.acme.com", "/site").await.status(), 404);
        let (_, b) = w.get(&path).await;
        assert_eq!(b["items"][0]["state"], "ours");
        w.h.drop().await;
    }
}
