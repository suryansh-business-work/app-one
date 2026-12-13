//! Domains, DNS records and certificates: how close a registration or a certificate is to lapsing, which hosts
//! production answers for that staging does not (and the other way round), and where each host's traffic goes.
//!
//! Staging lives in the same zone as production, one label deeper: `admin` is answered by `admin` and its staging
//! replica by `staging.admin`; the apex pair is `@` and `staging`.

use crate::clock::{flag, number, text};
use portal_engine::records::RecordView;
use serde::Serialize;
use std::collections::BTreeMap;

// ---- Expiry ----

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Level {
    Expired,
    Critical,
    Soon,
    Healthy,
    Unknown,
}

/// Days-left boundaries for a level: a 90-day certificate needs tighter ones than a domain.
#[derive(Debug, Clone, Copy)]
pub struct Thresholds {
    pub critical: i64,
    pub soon: i64,
}

/// Inside a month is the last point a transfer or a payment problem can still be fixed calmly.
pub const DOMAIN: Thresholds = Thresholds {
    critical: 30,
    soon: 90,
};
/// An automated renewal runs with 30 days left: under 30 means it has not happened yet, under two weeks that it has
/// been failing for a while.
pub const CERTIFICATE: Thresholds = Thresholds {
    critical: 14,
    soon: 30,
};

pub fn expiry_level(days: Option<i64>, t: Thresholds) -> Level {
    match days {
        None => Level::Unknown,
        Some(d) if d < 0 => Level::Expired,
        Some(d) if d <= t.critical => Level::Critical,
        Some(d) if d <= t.soon => Level::Soon,
        Some(_) => Level::Healthy,
    }
}

/// Auto-renew off is only reassuring when the expiry is far away; near the deadline it is why the domain will go.
pub fn renew_warning(auto_renew: bool, level: Level) -> bool {
    !auto_renew && level != Level::Healthy
}

// ---- Staging pairs ----

const STAGING_APEX: &str = "staging";
const STAGING_PREFIX: &str = "staging.";
const APEX: &str = "@";
/// The types that name a host and so have a staging twin. A TXT token or an MX route belongs to the domain.
pub const PAIRED_TYPES: [&str; 3] = ["A", "AAAA", "CNAME"];

#[derive(Debug, Clone, PartialEq)]
pub struct Rec {
    pub id: String,
    pub kind: String,
    pub name: String,
    pub value: String,
    pub ttl: Option<i64>,
}

impl Rec {
    #[allow(clippy::cast_possible_truncation)]
    pub fn from_record(r: &RecordView) -> Self {
        Self {
            id: r.id.clone(),
            kind: text(&r.values, "type").unwrap_or_default().to_uppercase(),
            name: text(&r.values, "name").unwrap_or_default().to_lowercase(),
            value: text(&r.values, "value").unwrap_or_default(),
            ttl: number(&r.values, "ttl").map(|n| n as i64),
        }
    }
}

pub fn is_staging(name: &str) -> bool {
    name == STAGING_APEX || name.starts_with(STAGING_PREFIX)
}

fn production_name_of(name: &str) -> String {
    if name == STAGING_APEX {
        APEX.into()
    } else {
        name[STAGING_PREFIX.len()..].to_owned()
    }
}

pub fn staging_name_of(name: &str) -> String {
    if name == APEX {
        STAGING_APEX.into()
    } else {
        format!("{STAGING_PREFIX}{name}")
    }
}

pub fn host_of(name: &str, domain: &str) -> String {
    if name == APEX {
        domain.to_owned()
    } else {
        format!("{name}.{domain}")
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum PairState {
    Matched,
    MissingStaging,
    MissingProduction,
    ValueDiffers,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Pair {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub name: String,
    pub host: String,
    pub staging_name: String,
    pub staging_host: String,
    pub production_values: Vec<String>,
    pub staging_values: Vec<String>,
    pub ttl: Option<i64>,
    pub state: PairState,
    /// A sync copies production onto staging; with no production side there is nothing to copy.
    pub fixable: bool,
}

fn state_of(production: &[String], staging: &[String]) -> PairState {
    if production.is_empty() {
        PairState::MissingProduction
    } else if staging.is_empty() {
        PairState::MissingStaging
    } else if production == staging {
        PairState::Matched
    } else {
        PairState::ValueDiffers
    }
}

/// Production and staging records of one (type, production name).
type Sides<'a> = (Vec<&'a Rec>, Vec<&'a Rec>);

/// Every host either side answers for, with what the other holds. Keyed on the production name, so a staging
/// record whose production twin was removed still shows, as missing production.
pub fn host_pairs(records: &[Rec], domain: &str) -> Vec<Pair> {
    let mut buckets: BTreeMap<(String, String), Sides> = BTreeMap::new();
    for r in records {
        // A wildcard already answers for every host under it, staging included.
        if !PAIRED_TYPES.contains(&r.kind.as_str()) || r.name.contains('*') {
            continue;
        }
        let staging = is_staging(&r.name);
        let base = if staging {
            production_name_of(&r.name)
        } else {
            r.name.clone()
        };
        let bucket = buckets.entry((r.kind.clone(), base)).or_default();
        if staging {
            bucket.1.push(r)
        } else {
            bucket.0.push(r)
        }
    }
    let values = |rs: &[&Rec]| {
        let mut v: Vec<String> = rs.iter().map(|r| r.value.clone()).collect();
        v.sort();
        v
    };
    let mut pairs: Vec<Pair> = buckets
        .into_iter()
        .map(|((kind, name), (prod, stag))| {
            let production = values(&prod);
            let staging = values(&stag);
            let staging_name = staging_name_of(&name);
            Pair {
                id: format!("{kind}|{name}"),
                host: host_of(&name, domain),
                staging_host: host_of(&staging_name, domain),
                ttl: prod.first().and_then(|r| r.ttl),
                state: state_of(&production, &staging),
                fixable: !production.is_empty(),
                kind,
                name,
                staging_name,
                production_values: production,
                staging_values: staging,
            }
        })
        .collect();
    pairs.sort_by(|a, b| a.host.cmp(&b.host).then_with(|| a.kind.cmp(&b.kind)));
    pairs
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TypeGroup {
    #[serde(rename = "type")]
    pub kind: String,
    pub total: usize,
    pub production: usize,
    pub staging: usize,
}

/// Every record type with how many of it each side holds.
pub fn type_groups(records: &[Rec]) -> Vec<TypeGroup> {
    let mut groups: BTreeMap<String, TypeGroup> = BTreeMap::new();
    for r in records {
        let g = groups.entry(r.kind.clone()).or_insert_with(|| TypeGroup {
            kind: r.kind.clone(),
            total: 0,
            production: 0,
            staging: 0,
        });
        g.total += 1;
        if is_staging(&r.name) {
            g.staging += 1
        } else {
            g.production += 1
        }
    }
    groups.into_values().collect()
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Compare {
    pub production_count: usize,
    pub staging_count: usize,
    pub matched: usize,
    pub missing_staging: usize,
    pub missing_production: usize,
    pub differs: usize,
    pub in_sync: bool,
    pub paired_types: Vec<&'static str>,
    pub pairs: Vec<Pair>,
    pub types: Vec<TypeGroup>,
}

pub fn compare(records: &[Rec], domain: &str) -> Compare {
    let pairs = host_pairs(records, domain);
    let count = |s: PairState| pairs.iter().filter(|p| p.state == s).count();
    let missing_staging = count(PairState::MissingStaging);
    let missing_production = count(PairState::MissingProduction);
    let differs = count(PairState::ValueDiffers);
    Compare {
        production_count: pairs.iter().map(|p| p.production_values.len()).sum(),
        staging_count: pairs.iter().map(|p| p.staging_values.len()).sum(),
        matched: count(PairState::Matched),
        missing_staging,
        missing_production,
        differs,
        in_sync: missing_staging == 0 && missing_production == 0 && differs == 0,
        paired_types: PAIRED_TYPES.to_vec(),
        types: type_groups(records),
        pairs,
    }
}

/// What a sync does to one pair's staging records: the values to keep, write over and add, and the records to
/// remove, so staging ends with exactly production's values (never the other way round).
#[derive(Debug, Clone, PartialEq, Default)]
pub struct SyncPlan {
    /// (staging record id, new value)
    pub update: Vec<(String, String)>,
    pub create: Vec<String>,
    pub remove: Vec<String>,
}

pub fn sync_plan(pair: &Pair, staging_records: &[Rec]) -> SyncPlan {
    let mut plan = SyncPlan::default();
    let mut unused: Vec<&Rec> = staging_records.iter().collect();
    let mut missing: Vec<String> = Vec::new();
    for value in &pair.production_values {
        if let Some(at) = unused.iter().position(|r| &r.value == value) {
            unused.remove(at);
        } else {
            missing.push(value.clone());
        }
    }
    for value in missing {
        if unused.is_empty() {
            plan.create.push(value);
        } else {
            let r = unused.remove(0);
            plan.update.push((r.id.clone(), value));
        }
    }
    plan.remove = unused.into_iter().map(|r| r.id.clone()).collect();
    plan
}

// ---- Port mapping ----

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Route {
    pub id: String,
    pub domain: String,
    pub location: String,
    pub target: String,
    pub host: Option<String>,
    pub port: Option<u16>,
    pub tls: bool,
}

/// `http://127.0.0.1:2001/x` as host and port; a scheme's default port when none is written; sockets and variables
/// have no port.
pub fn resolve_target(target: &str) -> (Option<String>, Option<u16>) {
    let t = target.trim();
    let (scheme, rest) = match t.find("://") {
        Some(at) if t[..at].chars().all(|c| c.is_ascii_alphabetic()) && at > 0 => {
            (t[..at].to_lowercase(), &t[at + 3..])
        }
        _ => ("http".to_owned(), t),
    };
    if rest.starts_with("unix:") {
        return (Some(rest.to_owned()), None);
    }
    let authority = rest.split('/').next().unwrap_or("");
    if authority.is_empty() || authority.contains('$') {
        return (None, None);
    }
    let default = match scheme.as_str() {
        "http" | "grpc" => Some(80),
        "https" | "grpcs" => Some(443),
        _ => None,
    };
    let (host, port) = if let Some(end) = authority.strip_prefix('[').and_then(|r| r.find(']')) {
        let host = &authority[..end + 2];
        (host, authority[end + 2..].strip_prefix(':'))
    } else {
        match authority.split_once(':') {
            Some((h, p)) if !p.contains(':') => (h, Some(p)),
            Some(_) => return (Some(authority.to_owned()), None),
            None => (authority, None),
        }
    };
    match port {
        Some(p) => (Some(host.to_owned()), p.parse().ok()),
        None => (Some(host.to_owned()), default),
    }
}

/// Every host with a proxy target, as `domain → address` routes, sorted by host then location.
pub fn routes(records: &[RecordView], domains: &BTreeMap<String, String>) -> Vec<Route> {
    let mut out: Vec<Route> = records
        .iter()
        .filter_map(|r| {
            let target = text(&r.values, "proxyTarget")?;
            let name = text(&r.values, "name")
                .unwrap_or_else(|| APEX.into())
                .to_lowercase();
            let domain = text(&r.values, "domain")
                .and_then(|id| domains.get(&id).cloned())
                .map_or_else(|| name.clone(), |d| host_of(&name, &d));
            let (host, port) = resolve_target(&target);
            Some(Route {
                id: r.id.clone(),
                domain,
                location: text(&r.values, "proxyPath").unwrap_or_else(|| "/".into()),
                target,
                host,
                port,
                tls: flag(&r.values, "tls"),
            })
        })
        .collect();
    out.sort_by(|a, b| {
        a.domain
            .cmp(&b.domain)
            .then_with(|| a.location.cmp(&b.location))
    });
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rec(kind: &str, name: &str, value: &str) -> Rec {
        Rec {
            id: format!("{kind}-{name}-{value}"),
            kind: kind.into(),
            name: name.into(),
            value: value.into(),
            ttl: Some(600),
        }
    }

    #[test]
    fn expiry_levels() {
        assert_eq!(expiry_level(None, DOMAIN), Level::Unknown);
        assert_eq!(expiry_level(Some(-1), DOMAIN), Level::Expired);
        assert_eq!(expiry_level(Some(0), DOMAIN), Level::Critical);
        assert_eq!(expiry_level(Some(30), DOMAIN), Level::Critical);
        assert_eq!(expiry_level(Some(31), DOMAIN), Level::Soon);
        assert_eq!(expiry_level(Some(90), DOMAIN), Level::Soon);
        assert_eq!(expiry_level(Some(91), DOMAIN), Level::Healthy);
        assert_eq!(expiry_level(Some(14), CERTIFICATE), Level::Critical);
        assert_eq!(expiry_level(Some(15), CERTIFICATE), Level::Soon);
        assert_eq!(expiry_level(Some(31), CERTIFICATE), Level::Healthy);
        assert!(renew_warning(false, Level::Soon));
        assert!(!renew_warning(false, Level::Healthy));
        assert!(!renew_warning(true, Level::Critical));
    }

    #[test]
    fn staging_names() {
        assert!(is_staging("staging"));
        assert!(is_staging("staging.admin"));
        assert!(!is_staging("stagingx"));
        assert_eq!(staging_name_of("@"), "staging");
        assert_eq!(staging_name_of("admin"), "staging.admin");
        assert_eq!(host_of("@", "acme.com"), "acme.com");
        assert_eq!(
            host_of("staging.admin", "acme.com"),
            "staging.admin.acme.com"
        );
    }

    #[test]
    fn pairs_compare_each_host_with_its_staging_twin() {
        let records = vec![
            rec("A", "@", "1.1.1.1"),
            rec("A", "staging", "1.1.1.1"),
            rec("A", "admin", "1.1.1.1"),
            rec("A", "admin", "2.2.2.2"),
            rec("A", "staging.admin", "2.2.2.2"),
            rec("A", "staging.admin", "1.1.1.1"),
            rec("CNAME", "shop", "shops.example.net"),
            rec("CNAME", "staging.old", "gone.example.net"),
            rec("A", "api", "1.1.1.1"),
            rec("A", "staging.api", "9.9.9.9"),
            rec("TXT", "@", "verify=1"),
            rec("A", "*", "1.1.1.1"),
        ];
        let c = compare(&records, "acme.com");
        let state = |id: &str| c.pairs.iter().find(|p| p.id == id).unwrap().state;
        assert_eq!(state("A|@"), PairState::Matched);
        assert_eq!(
            state("A|admin"),
            PairState::Matched,
            "the same values in a different order match"
        );
        assert_eq!(state("CNAME|shop"), PairState::MissingStaging);
        assert_eq!(state("CNAME|old"), PairState::MissingProduction);
        assert_eq!(state("A|api"), PairState::ValueDiffers);
        assert_eq!(c.pairs.len(), 5, "TXT and wildcards have no twin");
        assert_eq!(
            (
                c.matched,
                c.missing_staging,
                c.missing_production,
                c.differs
            ),
            (2, 1, 1, 1)
        );
        assert!(!c.in_sync);
        assert_eq!(c.production_count, 5);
        let shop = c.pairs.iter().find(|p| p.id == "CNAME|shop").unwrap();
        assert_eq!(shop.staging_host, "staging.shop.acme.com");
        assert!(shop.fixable);
        assert!(
            !c.pairs
                .iter()
                .find(|p| p.id == "CNAME|old")
                .unwrap()
                .fixable
        );
        let a = c.types.iter().find(|t| t.kind == "A").unwrap();
        assert_eq!((a.total, a.production, a.staging), (9, 5, 4));
        assert!(compare(&[rec("A", "@", "1"), rec("A", "staging", "1")], "x.io").in_sync);
    }

    #[test]
    fn a_sync_writes_staging_to_exactly_production() {
        let pair = host_pairs(
            &[rec("A", "api", "1.1.1.1"), rec("A", "api", "3.3.3.3")],
            "acme.com",
        )
        .remove(0);
        let plan = sync_plan(&pair, &[]);
        assert_eq!(plan.create, vec!["1.1.1.1", "3.3.3.3"]);
        let staging = vec![
            rec("A", "staging.api", "3.3.3.3"),
            rec("A", "staging.api", "9.9.9.9"),
            rec("A", "staging.api", "8.8.8.8"),
        ];
        let plan = sync_plan(&pair, &staging);
        assert_eq!(
            plan.update,
            vec![(staging[1].id.clone(), "1.1.1.1".to_owned())]
        );
        assert!(plan.create.is_empty());
        assert_eq!(plan.remove, vec![staging[2].id.clone()]);
    }

    #[test]
    fn targets_resolve_to_host_and_port() {
        assert_eq!(
            resolve_target("http://127.0.0.1:2001/x"),
            (Some("127.0.0.1".into()), Some(2001))
        );
        assert_eq!(
            resolve_target("https://example.com"),
            (Some("example.com".into()), Some(443))
        );
        assert_eq!(
            resolve_target("example.com/path"),
            (Some("example.com".into()), Some(80))
        );
        assert_eq!(
            resolve_target("GRPCS://svc"),
            (Some("svc".into()), Some(443))
        );
        assert_eq!(resolve_target("ftp://files"), (Some("files".into()), None));
        assert_eq!(
            resolve_target("127.0.0.1:3000"),
            (Some("127.0.0.1".into()), Some(3000))
        );
        assert_eq!(
            resolve_target("unix:/run/app.sock"),
            (Some("unix:/run/app.sock".into()), None)
        );
        assert_eq!(
            resolve_target("http://[::1]:9000"),
            (Some("[::1]".into()), Some(9000))
        );
        assert_eq!(resolve_target("http://a:b:c"), (Some("a:b:c".into()), None));
        assert_eq!(resolve_target("http://$upstream"), (None, None));
    }
}
