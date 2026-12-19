//! The DNS records people wrote down against what the internet answers, asked over HTTPS from a public resolver. Every
//! record is looked up once a day and by a button; the answers live in `tech_dns_checks`, so what people typed is
//! never overwritten. The same questions find the records a domain has that nobody wrote down yet.

use crate::clock::{flag, format, now_ms, number, text};
use crate::desk::Answer;
use crate::dns::host_of;
use crate::domains::DOMAINS;
use crate::monitors::whole;
use crate::probe::Net;
use crate::routes::{every, field_error, member};
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::routing::get;
use axum::{Extension, Json, Router};
use futures::{StreamExt, TryStreamExt};
use mongodb::Collection;
use mongodb::bson::{Document, doc};
use portal_engine::error::ApiResult;
use portal_engine::http::AppState;
use portal_engine::ratelimit::Limit;
use portal_engine::records::{Actor, RecordView, Records};
use portal_engine::writes::live;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, BTreeSet, HashMap};

const RECORDS: &str = "dns-records";
const CHECKS: &str = "tech_dns_checks";
const RESOLVER: &str = "https://dns.google/resolve";
/// Records one run asks about.
const MAX: usize = 300;
const AT_ONCE: usize = 6;
/// Runs started by hand, per organization.
const BY_HAND: Limit = Limit::per_minute(u32::MAX, 4);
/// The kinds of records, with their numbers in a DNS answer.
const KINDS: [(&str, i64); 8] = [
    ("a", 1),
    ("aaaa", 28),
    ("cname", 5),
    ("mx", 15),
    ("txt", 16),
    ("ns", 2),
    ("srv", 33),
    ("caa", 257),
];
/// What a domain usually has: the name and the kinds to ask for.
const USUAL: [(&str, &[&str]); 12] = [
    ("@", &["a", "aaaa", "mx", "txt", "ns", "caa"]),
    ("www", &["cname", "a", "aaaa"]),
    ("api", &["cname", "a"]),
    ("app", &["cname", "a"]),
    ("admin", &["cname", "a"]),
    ("blog", &["cname", "a"]),
    ("shop", &["cname", "a"]),
    ("mail", &["cname", "a"]),
    ("staging", &["cname", "a"]),
    ("autodiscover", &["cname"]),
    ("_dmarc", &["txt"]),
    ("_mta-sts", &["txt"]),
];

/// One answer of the resolver.
#[derive(Debug, Clone, PartialEq)]
struct Seen {
    value: String,
    ttl: i64,
}

/// A value as two people would write it the same: no quotes around a text, no dot after a name, small letters in names.
fn tidy(kind: &str, value: &str) -> String {
    let v = value.trim();
    if kind == "txt" {
        return v.trim_matches('"').replace("\" \"", "");
    }
    v.trim_end_matches('.').to_lowercase()
}

async fn ask(net: &Net, kind: &str, host: &str) -> Result<Vec<Seen>, String> {
    let code = KINDS
        .iter()
        .find(|(k, _)| *k == kind)
        .map_or(0, |(_, c)| *c);
    let answer = net
        .json(&format!("{RESOLVER}?name={host}&type={code}"))
        .await?;
    // 0: answered, 3: there is no such name. Anything else is trouble at the name servers.
    if !matches!(answer["Status"].as_i64(), Some(0 | 3)) {
        return Err("Its name servers did not answer properly.".into());
    }
    Ok(answer["Answer"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|a| a["type"] == code)
        .filter_map(|a| {
            Some(Seen {
                value: tidy(kind, a["data"].as_str()?),
                ttl: a["TTL"].as_i64().unwrap_or(3600),
            })
        })
        .collect())
}

/// How a record stands against what was seen.
fn compare(r: &RecordView, seen: &[Seen]) -> &'static str {
    let v = &r.values;
    let kind = text(v, "type").unwrap_or_default();
    let wanted = tidy(&kind, &text(v, "value").unwrap_or_default());
    // A mail or service record may be written with its priority in front, or in its own field.
    let full = number(v, "priority").map(|p| format!("{p} {wanted}"));
    if seen.is_empty() {
        "missing"
    } else if seen
        .iter()
        .any(|s| s.value == wanted || Some(&s.value) == full.as_ref())
    {
        "matches"
    } else if flag(v, "proxied") {
        "proxied"
    } else {
        "differs"
    }
}

fn table(records: &Records) -> Collection<Document> {
    records.db.collection(CHECKS)
}

async fn names(records: &Records, org: &str) -> ApiResult<HashMap<String, String>> {
    let all = every(records, org, DOMAINS).await?;
    let name = |d: &RecordView| text(&d.values, "domain").unwrap_or_default();
    Ok(all
        .iter()
        .map(|d| (d.id.clone(), name(d).trim_start_matches("*.").to_owned()))
        .collect())
}

/// Looks every record of the organization up; answers how many. Records of one name and kind are one question.
pub async fn check_all(records: &Records, net: &Net, org: &str) -> ApiResult<usize> {
    let domains = names(records, org).await?;
    let mut all = every(records, org, RECORDS).await?;
    all.truncate(MAX);
    let question = |r: &RecordView| {
        let of = |k: &str| text(&r.values, k).unwrap_or_default();
        let domain = domains.get(&of("domain")).map_or("", String::as_str);
        (of("type"), host_of(&of("name"), domain))
    };
    let questions: BTreeSet<(String, String)> = all.iter().map(question).collect();
    let answers: HashMap<(String, String), Result<Vec<Seen>, String>> =
        futures::stream::iter(questions)
            .map(|q| async move {
                let seen = ask(net, &q.0, &q.1).await;
                (q, seen)
            })
            .buffer_unordered(AT_ONCE)
            .collect()
            .await;
    for r in &all {
        let row = match &answers[&question(r)] {
            Ok(seen) => {
                let values: Vec<&str> = seen.iter().map(|s| s.value.as_str()).take(20).collect();
                doc! { "_id": &r.id, "orgId": org, "at": now_ms(), "state": compare(r, seen), "seen": values }
            }
            Err(e) => {
                doc! { "_id": &r.id, "orgId": org, "at": now_ms(), "state": "unknown", "seen": [], "error": e }
            }
        };
        table(records)
            .replace_one(doc! { "_id": &r.id }, row)
            .upsert(true)
            .await?;
    }
    Ok(all.len())
}

/// Once a day, for every organization.
pub async fn sweep(records: &Records, net: &Net) -> Result<(), String> {
    for org in portal_engine::schedule::orgs(records).await? {
        check_all(records, net, &org).await.map_err(|e| e.message)?;
    }
    Ok(())
}

/// What the internet answered last, for every record that is there: its host, its state and what was seen.
pub async fn last(records: &Records, org: &str) -> ApiResult<Value> {
    let domains = names(records, org).await?;
    let rows: Vec<Document> = table(records)
        .find(doc! { "orgId": org })
        .await?
        .try_collect()
        .await?;
    let by: HashMap<&str, &Document> = rows
        .iter()
        .map(|d| (d.get_str("_id").unwrap_or_default(), d))
        .collect();
    let mut counts: BTreeMap<&str, u64> = BTreeMap::new();
    let mut newest = 0;
    let all = every(records, org, RECORDS).await?;
    let items: Vec<Value> = all
        .iter()
        .map(|r| {
            let of = |k: &str| text(&r.values, k).unwrap_or_default();
            let domain = domains.get(&of("domain")).map_or("", String::as_str);
            let row = by.get(r.id.as_str());
            let state = row.map_or("waiting", |d| d.get_str("state").unwrap_or("unknown"));
            *counts.entry(state).or_default() += 1;
            let at = row.map_or(0, |d| whole(d, "at"));
            newest = newest.max(at);
            let seen: Vec<&str> = row
                .and_then(|d| d.get_array("seen").ok())
                .into_iter()
                .flatten()
                .filter_map(|b| b.as_str())
                .collect();
            json!({ "id": r.id, "host": host_of(&of("name"), domain), "type": of("type"), "value": of("value"), "state": state,
                "seen": seen, "error": row.and_then(|d| d.get_str("error").ok()) })
        })
        .collect();
    Ok(
        json!({ "items": items, "counts": counts, "checkedAt": Some(newest).filter(|t| *t > 0).map(format) }),
    )
}

/// A record the internet answers, as it would be written down.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Found {
    #[serde(rename = "type")]
    pub kind: String,
    pub name: String,
    pub value: String,
    #[serde(default)]
    pub ttl: Option<i64>,
    #[serde(default)]
    pub priority: Option<i64>,
}

/// The records of a domain at the usual names that nobody wrote down yet.
pub async fn find(records: &Records, net: &Net, org: &str, domain: &str) -> ApiResult<Value> {
    let d = live(records, org, DOMAINS, domain).await?;
    let host = text(&d.values, "domain").unwrap_or_default();
    let host = host.trim_start_matches("*.");
    let questions: Vec<(String, String)> = USUAL
        .iter()
        .flat_map(|(name, kinds)| kinds.iter().map(|k| (name.to_string(), k.to_string())))
        .collect();
    let answers: Vec<(String, String, Result<Vec<Seen>, String>)> =
        futures::stream::iter(questions)
            .map(|(name, kind)| async move {
                let seen = ask(net, &kind, &host_of(&name, host)).await;
                (name, kind, seen)
            })
            .buffered(AT_ONCE)
            .collect()
            .await;
    if let Some(e) = answers
        .iter()
        .all(|a| a.2.is_err())
        .then(|| answers[0].2.as_ref().err())
        .flatten()
    {
        return Err(crate::routes::refuse(e.clone()));
    }
    let mut mine = Map::new();
    mine.insert("domain".into(), json!(domain));
    let known = records.all(org, RECORDS, &mine).await?;
    let aliased: BTreeSet<&str> = answers
        .iter()
        .filter(|(_, kind, seen)| kind == "cname" && seen.as_ref().is_ok_and(|s| !s.is_empty()))
        .map(|(name, ..)| name.as_str())
        .collect();
    let mut found: Vec<Found> = Vec::new();
    for (name, kind, seen) in &answers {
        // Behind an alias the addresses are the other host's.
        if kind != "cname" && aliased.contains(name.as_str()) {
            continue;
        }
        for s in seen.iter().flatten() {
            let (priority, value) = match s.value.split_once(' ') {
                Some((p, rest)) if kind == "mx" => (p.parse().ok(), rest.to_owned()),
                _ => (None, s.value.clone()),
            };
            let have = known.iter().any(|r| {
                text(&r.values, "type").as_deref() == Some(kind.as_str())
                    && text(&r.values, "name").as_deref() == Some(name.as_str())
                    && compare(r, std::slice::from_ref(s)) == "matches"
            });
            if !have {
                found.push(Found {
                    kind: kind.clone(),
                    name: name.clone(),
                    value,
                    ttl: Some(s.ttl),
                    priority,
                });
            }
        }
    }
    Ok(json!({ "domain": host, "items": found }))
}

/// Writes found records down; one that is there already, or does not fit, is left out and said.
pub async fn add(
    records: &Records,
    org: &str,
    domain: &str,
    items: &[Found],
    by: &str,
) -> ApiResult<Value> {
    live(records, org, DOMAINS, domain).await?;
    if items.is_empty() || items.len() > 100 {
        return Err(field_error("records", "Choose from 1 to 100 records."));
    }
    let mut added = 0;
    let mut left: Vec<String> = Vec::new();
    for f in items {
        let values = json!({ "domain": domain, "type": f.kind, "name": f.name, "value": f.value, "ttl": f.ttl, "priority": f.priority });
        let values = values.as_object().cloned().unwrap_or_default();
        match records
            .create(org, RECORDS, &values, None, &Actor::person(by))
            .await
        {
            Ok(_) => added += 1,
            Err(e) if e.status.is_client_error() => {
                left.push(format!("{} {}", f.kind.to_uppercase(), f.name));
            }
            Err(e) => return Err(e),
        }
    }
    Ok(json!({ "added": added, "left": left }))
}

/// A run somebody asked for, a few a minute at most; the same for the page and the assistants.
pub async fn check_now(s: &AppState, net: &Net, org: &str) -> ApiResult<Value> {
    s.limiter.check("tech-dns", None, org, BY_HAND)?;
    check_all(&s.records, net, org).await?;
    last(&s.records, org).await
}

pub async fn find_now(s: &AppState, net: &Net, org: &str, domain: &str) -> ApiResult<Value> {
    s.limiter.check("tech-dns", None, org, BY_HAND)?;
    find(&s.records, net, org, domain).await
}

pub fn router(net: Net) -> Router<AppState> {
    let t = "/o/{org}/tech/dns";
    Router::new()
        .route(&format!("{t}/live"), get(seen).post(look))
        .route(&format!("{t}/found"), get(search).post(write_down))
        .layer(Extension(net))
}

async fn seen(State(s): State<AppState>, h: HeaderMap, Path(org): Path<String>) -> Answer {
    member(&s, &h, &org).await?;
    last(&s.records, &org).await.map(Json)
}

async fn look(
    State(s): State<AppState>,
    Extension(net): Extension<Net>,
    h: HeaderMap,
    Path(org): Path<String>,
) -> Answer {
    member(&s, &h, &org).await?;
    check_now(&s, &net, &org).await.map(Json)
}

#[derive(Deserialize)]
struct Of {
    domain: String,
}

async fn search(
    State(s): State<AppState>,
    Extension(net): Extension<Net>,
    h: HeaderMap,
    Path(org): Path<String>,
    Query(of): Query<Of>,
) -> Answer {
    member(&s, &h, &org).await?;
    find_now(&s, &net, &org, &of.domain).await.map(Json)
}

#[derive(Deserialize)]
struct Chosen {
    domain: String,
    records: Vec<Found>,
}

async fn write_down(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(org): Path<String>,
    Json(c): Json<Chosen>,
) -> Answer {
    let (user, _) = member(&s, &h, &org).await?;
    add(&s.records, &org, &c.domain, &c.records, &user.email)
        .await
        .map(Json)
}

#[cfg(test)]
mod tests {
    use super::tidy;

    #[test]
    fn values_are_compared_without_their_dressing() {
        assert_eq!(tidy("cname", "Shops.Example.com."), "shops.example.com");
        assert_eq!(tidy("mx", "10 mx.example.com."), "10 mx.example.com");
        assert_eq!(tidy("txt", "\"v=spf1 \" \"-all\""), "v=spf1 -all");
        assert_eq!(tidy("txt", "Case.Stays"), "Case.Stays");
    }
}
