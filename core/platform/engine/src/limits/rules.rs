//! Rate-limit rules, without a database, a clock or a counter store: does a rule govern a request, what does it count
//! per, who is exempt, and how each algorithm counts a run of requests. The Tech portal writes the rules; it and every
//! portal's own limiter ([`super`]) read them the same way.

use crate::records::RecordView;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::HashMap;
use std::net::IpAddr;

pub const SURFACES: [&str; 8] = [
    "native",
    "mweb",
    "portal",
    "admin-portal",
    "website",
    "api",
    "server",
    "unknown",
];
pub const ANY: &str = "*";

/// A rule as Tech saved it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Rule {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    pub mode: String,
    pub priority: i64,
    pub surface: String,
    pub app: String,
    pub channel: String,
    pub audience: String,
    pub operations: Vec<String>,
    pub operation_type: String,
    pub paths: Vec<String>,
    pub methods: Vec<String>,
    pub key_by: String,
    pub algorithm: String,
    pub limit: i64,
    pub window_seconds: i64,
    pub burst: i64,
    pub block_seconds: i64,
    pub exempt_roles: Vec<String>,
    pub exempt_ips: Vec<String>,
    pub message: Option<String>,
    /// Tell the team when it refuses many requests in an hour.
    pub notify_team: bool,
}

impl Default for Rule {
    fn default() -> Self {
        Self {
            id: String::new(),
            name: String::new(),
            enabled: true,
            mode: "enforce".into(),
            priority: 100,
            surface: "all".into(),
            app: ANY.into(),
            channel: "all".into(),
            audience: "all".into(),
            operations: vec![],
            operation_type: "all".into(),
            paths: vec![],
            methods: vec![],
            key_by: "ip".into(),
            algorithm: "sliding-window".into(),
            limit: 100,
            window_seconds: 60,
            burst: 0,
            block_seconds: 0,
            exempt_roles: vec![],
            exempt_ips: vec![],
            message: None,
            notify_team: false,
        }
    }
}

fn text(v: &Map<String, Value>, key: &str) -> Option<String> {
    let t = v.get(key)?.as_str()?.trim();
    (!t.is_empty()).then(|| t.to_owned())
}

/// A list kept as JSON or as text, one item per line or comma.
fn list(v: &Map<String, Value>, key: &str) -> Vec<String> {
    let items: Vec<&str> = match v.get(key) {
        Some(Value::Array(items)) => items.iter().filter_map(Value::as_str).collect(),
        Some(Value::String(t)) => t.split([',', '\n']).collect(),
        _ => Vec::new(),
    };
    let items = items.into_iter().map(str::trim).filter(|s| !s.is_empty());
    items.map(str::to_owned).collect()
}

#[allow(clippy::cast_possible_truncation)]
fn int(v: &Map<String, Value>, key: &str, fallback: i64) -> i64 {
    v.get(key)
        .and_then(Value::as_f64)
        .map_or(fallback, |n| n.round() as i64)
}

impl Rule {
    pub fn from_record(r: &RecordView) -> Self {
        let v = &r.values;
        let d = Self::default();
        Self {
            id: r.id.clone(),
            name: text(v, "name").unwrap_or_default(),
            enabled: v.get("enabled").and_then(Value::as_bool).unwrap_or(true),
            mode: text(v, "mode").unwrap_or(d.mode),
            priority: int(v, "priority", d.priority),
            surface: text(v, "surface").unwrap_or(d.surface),
            app: text(v, "app").unwrap_or(d.app),
            channel: text(v, "channel").unwrap_or(d.channel),
            audience: text(v, "audience").unwrap_or(d.audience),
            operations: list(v, "operations"),
            operation_type: text(v, "operationType").unwrap_or(d.operation_type),
            paths: list(v, "paths"),
            methods: list(v, "methods")
                .iter()
                .map(|m| m.to_uppercase())
                .collect(),
            key_by: text(v, "keyBy").unwrap_or(d.key_by),
            algorithm: text(v, "algorithm").unwrap_or(d.algorithm),
            limit: int(v, "limit", d.limit),
            window_seconds: int(v, "windowSeconds", d.window_seconds),
            burst: int(v, "burst", 0),
            block_seconds: int(v, "blockSeconds", 0),
            exempt_roles: list(v, "exemptRoles"),
            exempt_ips: list(v, "exemptIps"),
            message: text(v, "message"),
            notify_team: v.get("notifyTeam").and_then(Value::as_bool) == Some(true),
        }
    }
}

/// One inbound request, reduced to everything a rule can match on.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Request {
    pub channel: String,
    pub surface: String,
    pub app: String,
    /// GraphQL: the first top-level field.
    pub operation: Option<String>,
    /// GraphQL: every top-level field the document selects.
    pub fields: Vec<String>,
    pub operation_type: Option<String>,
    pub path: Option<String>,
    pub method: Option<String>,
    pub ip: String,
    pub user_id: Option<String>,
    pub roles: Vec<String>,
    pub device_id: Option<String>,
    pub api_key_id: Option<String>,
}

/// The declared surface, reduced to one the rules can name (`ADMIN_PORTAL` and `admin-portal` alike).
pub fn normalise_surface(raw: Option<&str>) -> String {
    let value = raw.unwrap_or("").trim().to_lowercase().replace('_', "-");
    if SURFACES.contains(&value.as_str()) {
        value
    } else {
        "unknown".into()
    }
}

/// The declared app, reduced to a key: lower case, at most 40 characters; anything else is a dash.
pub fn normalise_app(raw: Option<&str>) -> String {
    let value: String = raw
        .unwrap_or("")
        .trim()
        .to_lowercase()
        .chars()
        .take(40)
        .collect();
    let mut bytes = value.bytes();
    let first_ok = bytes
        .next()
        .is_some_and(|b| b.is_ascii_lowercase() || b.is_ascii_digit());
    let rest_ok = value
        .bytes()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if first_ok && rest_ok {
        value
    } else {
        "-".into()
    }
}

/// Glob match supporting `*` only, anchored at both ends and ignoring case: `/upload` does not match `/uploads-admin`.
pub fn glob_matches(pattern: &str, value: &str) -> bool {
    let p = pattern.trim();
    if p.is_empty() || p == ANY {
        return true;
    }
    let p = p.to_lowercase();
    let v = value.to_lowercase();
    if !p.contains('*') {
        return p == v;
    }
    let parts: Vec<&str> = p.split('*').collect();
    let (first, last) = (parts[0], parts[parts.len() - 1]);
    if v.len() < first.len() + last.len() || !v.starts_with(first) || !v.ends_with(last) {
        return false;
    }
    let mut rest = &v[first.len()..v.len() - last.len()];
    for middle in &parts[1..parts.len() - 1] {
        match rest.find(middle) {
            Some(at) => rest = &rest[at + middle.len()..],
            None => return false,
        }
    }
    true
}

/// Any pattern matches; an empty list means no restriction, and a missing value never matches a restriction.
fn list_matches(patterns: &[String], value: Option<&str>) -> bool {
    if patterns.is_empty() {
        return true;
    }
    value.is_some_and(|v| patterns.iter().any(|p| glob_matches(p, v)))
}

fn audience_matches(rule: &Rule, req: &Request) -> bool {
    let signed_in = req.user_id.as_deref().is_some_and(|u| !u.is_empty());
    match rule.audience.as_str() {
        "anonymous" => !signed_in,
        "authenticated" => signed_in,
        _ => true,
    }
}

/// The GraphQL half. A rule that names REST paths is a rule about REST, whatever its channel says.
fn matches_operation(rule: &Rule, req: &Request) -> bool {
    if !rule.paths.is_empty() {
        return false;
    }
    if rule.operation_type != "all"
        && req.operation_type.as_deref() != Some(rule.operation_type.as_str())
    {
        return false;
    }
    if rule.operations.is_empty() {
        return true;
    }
    let fields: Vec<&str> = if req.fields.is_empty() {
        vec![req.operation.as_deref().unwrap_or("")]
    } else {
        req.fields.iter().map(String::as_str).collect()
    };
    fields
        .iter()
        .any(|f| rule.operations.iter().any(|p| glob_matches(p, f)))
}

/// The REST and socket half: path and method. A rule that names GraphQL operations is a rule about GraphQL.
fn matches_route(rule: &Rule, req: &Request) -> bool {
    if !rule.operations.is_empty() {
        return false;
    }
    if !list_matches(&rule.paths, req.path.as_deref()) {
        return false;
    }
    let method = req.method.as_deref().map(str::to_uppercase);
    let methods: Vec<String> = rule.methods.iter().map(|m| m.to_uppercase()).collect();
    list_matches(&methods, method.as_deref())
}

/// Does this rule govern this request at all?
pub fn rule_matches(rule: &Rule, req: &Request) -> bool {
    if !rule.enabled {
        return false;
    }
    if rule.channel != "all" && rule.channel != req.channel {
        return false;
    }
    if rule.surface != "all" && rule.surface != req.surface {
        return false;
    }
    if !glob_matches(&rule.app, &req.app) {
        return false;
    }
    if !audience_matches(rule, req) {
        return false;
    }
    if req.channel == "graphql" {
        matches_operation(rule, req)
    } else {
        matches_route(rule, req)
    }
}

fn present(v: Option<&String>) -> Option<&str> {
    v.map(String::as_str).filter(|s| !s.is_empty())
}

/// The identity the allowance is kept per, as `<kind>:<value>`; None when the request cannot supply it (the rule is
/// then skipped rather than collapsed onto one shared bucket).
pub fn limit_key(rule: &Rule, req: &Request) -> Option<String> {
    let ip = Some(req.ip.as_str()).filter(|s| !s.is_empty());
    match rule.key_by.as_str() {
        "ip" => ip.map(|i| format!("ip:{i}")),
        "user" => present(req.user_id.as_ref()).map(|u| format!("user:{u}")),
        "device" => present(req.device_id.as_ref()).map(|d| format!("device:{d}")),
        "api-key" => present(req.api_key_id.as_ref()).map(|k| format!("key:{k}")),
        "ip-user" => present(req.user_id.as_ref())
            .map(|u| format!("user:{u}"))
            .or_else(|| ip.map(|i| format!("ip:{i}"))),
        "system" => Some(format!("sys:{}:{}", req.surface, req.app)),
        _ => Some("all".into()),
    }
}

/// Is this caller exempt from this rule (its own lists plus the organization's exempt roles)?
pub fn is_exempt(rule: &Rule, req: &Request, global_roles: &[String]) -> bool {
    if req
        .roles
        .iter()
        .any(|r| rule.exempt_roles.contains(r) || global_roles.contains(r))
    {
        return true;
    }
    !req.ip.is_empty() && ip_listed(&rule.exempt_ips, &req.ip)
}

/// Is this address on a list? Ranges are written `10.1.2.0/24` or `10.1.2.*`.
pub fn ip_listed(list: &[String], ip: &str) -> bool {
    list.iter().any(|p| match p.trim().split_once('/') {
        Some((net, bits)) => in_range(net, bits, ip).unwrap_or(false),
        None => glob_matches(p, ip),
    })
}

/// Do the first `bits` of both addresses agree? None when one is no address, or they are of different kinds.
fn in_range(net: &str, bits: &str, ip: &str) -> Option<bool> {
    let bits: u32 = bits.parse().ok()?;
    let (net, ip, size) = match (net.parse().ok()?, ip.trim().parse().ok()?) {
        (IpAddr::V4(a), IpAddr::V4(b)) => (
            u128::from(u32::from(a)) << 96,
            u128::from(u32::from(b)) << 96,
            32,
        ),
        (IpAddr::V6(a), IpAddr::V6(b)) => (u128::from(a), u128::from(b), 128),
        _ => return None,
    };
    let differ = net ^ ip;
    Some(bits <= size && (bits == 0 || differ >> (128 - bits) == 0))
}

// ---- Counting (the in-process engine, as a pure walk over request times) ----

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Consumed {
    pub count: i64,
    pub remaining: i64,
    pub reset_seconds: i64,
    pub exceeded: bool,
}

#[derive(Debug, Clone, Default)]
struct Entry {
    stamps: Vec<i64>,
    tokens: f64,
    refilled_at: i64,
    expires_at: i64,
}

/// A counter store for one key, fed request times in order.
#[derive(Debug, Clone, Default)]
pub struct Counter {
    entries: HashMap<String, Entry>,
}

/// Milliseconds as whole seconds, at least one.
pub fn ceil_seconds(ms: f64) -> i64 {
    #[allow(clippy::cast_possible_truncation)]
    let s = (ms / 1000.0).ceil() as i64;
    s.max(1)
}

impl Counter {
    fn entry(&mut self, key: &str, now: i64, window_ms: i64, capacity: f64) -> &mut Entry {
        let fresh = self.entries.get(key).is_none_or(|e| e.expires_at <= now);
        if fresh {
            self.entries.insert(
                key.to_owned(),
                Entry {
                    stamps: vec![],
                    tokens: capacity,
                    refilled_at: now,
                    expires_at: now + window_ms,
                },
            );
        }
        self.entries.get_mut(key).expect("entry")
    }

    /// One request at `now` (epoch ms) against an allowance.
    #[allow(clippy::cast_precision_loss, clippy::cast_possible_truncation)]
    pub fn consume(
        &mut self,
        algorithm: &str,
        limit: i64,
        window_seconds: i64,
        burst: i64,
        now: i64,
    ) -> Consumed {
        let window_ms = window_seconds * 1000;
        let capacity = (limit + burst) as f64;
        match algorithm {
            "token-bucket" => {
                let e = self.entry("bucket", now, window_ms, capacity);
                let refill_per_ms = limit as f64 / window_ms as f64;
                let gained = (now - e.refilled_at) as f64 * refill_per_ms;
                e.tokens = capacity.min(e.tokens + gained);
                e.refilled_at = now;
                e.expires_at = now + window_ms;
                if e.tokens < 1.0 {
                    let wait = (1.0 - e.tokens) / refill_per_ms;
                    return Consumed {
                        count: limit + burst,
                        remaining: 0,
                        reset_seconds: ceil_seconds(wait),
                        exceeded: true,
                    };
                }
                e.tokens -= 1.0;
                Consumed {
                    count: (capacity - e.tokens).round() as i64,
                    remaining: e.tokens.floor() as i64,
                    reset_seconds: window_seconds,
                    exceeded: false,
                }
            }
            "fixed-window" => {
                let start = now.div_euclid(window_ms) * window_ms;
                let e = self.entry(&format!("fixed:{start}"), now, window_ms, capacity);
                e.stamps.push(now);
                e.expires_at = start + window_ms;
                let count = i64::try_from(e.stamps.len()).unwrap_or(i64::MAX);
                Consumed {
                    count,
                    remaining: (limit - count).max(0),
                    reset_seconds: ceil_seconds((start + window_ms - now) as f64),
                    exceeded: count > limit,
                }
            }
            _ => {
                let e = self.entry("sliding", now, window_ms, capacity);
                e.stamps.retain(|t| now - t < window_ms);
                e.stamps.push(now);
                e.expires_at = now + window_ms;
                let count = i64::try_from(e.stamps.len()).unwrap_or(i64::MAX);
                let oldest = e.stamps.iter().copied().min().unwrap_or(now).min(now);
                Consumed {
                    count,
                    remaining: (limit - count).max(0),
                    reset_seconds: ceil_seconds((oldest + window_ms - now) as f64),
                    exceeded: count > limit,
                }
            }
        }
    }
}

impl Counter {
    /// Is anything in it still running at `now`?
    pub fn in_use(&self, now: i64) -> bool {
        self.entries.values().any(|e| e.expires_at > now)
    }

    /// Drops what no longer matters: windows that ended, and times beyond the first refusal.
    pub fn trim(&mut self, limit: i64, now: i64) {
        self.entries.retain(|_, e| e.expires_at > now);
        let keep = usize::try_from(limit).unwrap_or(0) + 1;
        for e in self.entries.values_mut() {
            let more = e.stamps.len().saturating_sub(keep);
            e.stamps.drain(..more);
        }
    }
}

/// The organization's rate-limit settings that the decision reads.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Global {
    pub enabled: bool,
    pub monitor_only: bool,
    pub exempt_roles: Vec<String>,
    pub allow_ips: Vec<String>,
    pub block_ips: Vec<String>,
    pub default_message: String,
}
