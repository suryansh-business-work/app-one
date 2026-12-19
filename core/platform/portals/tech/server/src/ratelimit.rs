//! Rate limiting, without a database, a clock or a counter store: does a rule govern a request, what does it count
//! per, who is exempt, how each algorithm counts a run of requests, and what the limiter would decide.

use crate::clock::{list, number, text};
use portal_engine::records::RecordView;
use portal_engine::values::FieldErrors;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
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
pub const CHANNELS: [&str; 3] = ["graphql", "rest", "socket"];
pub const KEYS: [&str; 7] = [
    "ip", "user", "device", "ip-user", "api-key", "system", "global",
];
pub const ALGORITHMS: [&str; 3] = ["fixed-window", "sliding-window", "token-bucket"];
pub const MODES: [&str; 2] = ["enforce", "monitor"];
pub const AUDIENCES: [&str; 3] = ["all", "anonymous", "authenticated"];
pub const OPERATION_TYPES: [&str; 4] = ["all", "query", "mutation", "subscription"];
pub const METHODS: [&str; 7] = ["get", "post", "put", "patch", "delete", "head", "options"];
pub const ANY: &str = "*";

#[derive(Debug, Clone, PartialEq)]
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

#[allow(clippy::cast_possible_truncation)]
fn int(v: &Map<String, Value>, key: &str, fallback: i64) -> i64 {
    number(v, key).map_or(fallback, |n| n.round() as i64)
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
            notify_team: crate::clock::flag(v, "notifyTeam"),
        }
    }
}

/// One inbound request, reduced to everything a rule can match on.
#[derive(Debug, Clone, Default, Deserialize)]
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
    blocked_until: Option<i64>,
}

fn ceil_seconds(ms: f64) -> i64 {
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

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    /// Milliseconds after the first request.
    pub at: i64,
    pub allowed: bool,
    /// Refused by the cool-off after an earlier breach, without counting.
    pub cooling: bool,
    pub count: i64,
    pub remaining: i64,
    pub retry_after: i64,
}

/// What a rule does to requests arriving `offsets` ms after `start`: the enforcer's order, cool-off first.
pub fn simulate(rule: &Rule, start: i64, offsets: &[i64], monitor: bool) -> Vec<Step> {
    let mut counter = Counter::default();
    let enforce = !monitor && rule.mode == "enforce";
    offsets
        .iter()
        .map(|&at| {
            let now = start + at;
            if rule.block_seconds > 0
                && enforce
                && let Some(until) = counter.blocked_until.filter(|u| *u > now)
            {
                #[allow(clippy::cast_precision_loss)]
                let wait = ceil_seconds((until - now) as f64);
                return Step {
                    at,
                    allowed: false,
                    cooling: true,
                    count: 0,
                    remaining: 0,
                    retry_after: wait,
                };
            }
            let c = counter.consume(
                &rule.algorithm,
                rule.limit,
                rule.window_seconds,
                rule.burst,
                now,
            );
            if c.exceeded && enforce && rule.block_seconds > 0 {
                counter.blocked_until = Some(now + rule.block_seconds * 1000);
            }
            let retry = if rule.block_seconds > 0 {
                rule.block_seconds
            } else {
                c.reset_seconds
            };
            Step {
                at,
                allowed: !(c.exceeded && enforce),
                cooling: false,
                count: c.count,
                remaining: c.remaining,
                retry_after: if c.exceeded { retry } else { 0 },
            }
        })
        .collect()
}

// ---- The decision for one request (the tester) ----

/// The organization's rate-limit settings that the decision reads.
#[derive(Debug, Clone, Default)]
pub struct Global {
    pub enabled: bool,
    pub monitor_only: bool,
    pub exempt_roles: Vec<String>,
    pub allow_ips: Vec<String>,
    pub block_ips: Vec<String>,
    pub default_message: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleTrace {
    pub id: String,
    pub name: String,
    pub matches: bool,
    pub exempt: bool,
    pub key: Option<String>,
    pub mode: String,
    /// Why the rule does not count this request, when it does not.
    pub skipped: Option<String>,
}

/// Which rules a request would count against, in the order the limiter asks them, and the global answer first.
pub fn decide(global: &Global, rules: &[Rule], raw: &Request) -> Value {
    let mut req = raw.clone();
    req.surface = normalise_surface(Some(&raw.surface));
    req.app = normalise_app(Some(&raw.app));
    req.channel = raw.channel.trim().to_lowercase();
    if !global.enabled {
        return json!({ "outcome": "off", "message": "Rate limiting is switched off: every request passes.", "rules": [] });
    }
    if !req.ip.is_empty() && ip_listed(&global.allow_ips, &req.ip) {
        return json!({ "outcome": "allow-listed", "message": "This address is always allowed.", "rules": [] });
    }
    if !req.ip.is_empty() && ip_listed(&global.block_ips, &req.ip) {
        return json!({ "outcome": "block-listed", "message": global.default_message, "retryAfter": 3600, "rules": [] });
    }
    let mut ordered: Vec<&Rule> = rules.iter().collect();
    ordered.sort_by(|a, b| a.priority.cmp(&b.priority).then_with(|| a.id.cmp(&b.id)));
    let trace: Vec<RuleTrace> = ordered
        .iter()
        .map(|rule| {
            let matches = rule_matches(rule, &req);
            let exempt = matches && is_exempt(rule, &req, &global.exempt_roles);
            let key = if matches && !exempt {
                limit_key(rule, &req)
            } else {
                None
            };
            let skipped = if !rule.enabled {
                Some("Switched off.".to_owned())
            } else if !matches {
                Some("Does not govern this request.".to_owned())
            } else if exempt {
                Some("This caller is exempt.".to_owned())
            } else if key.is_none() {
                Some(format!("The request has no {} to count per.", rule.key_by))
            } else {
                None
            };
            RuleTrace {
                id: rule.id.clone(),
                name: rule.name.clone(),
                matches,
                exempt,
                key,
                mode: if global.monitor_only {
                    "monitor".into()
                } else {
                    rule.mode.clone()
                },
                skipped,
            }
        })
        .collect();
    let counted = trace.iter().filter(|t| t.skipped.is_none()).count();
    json!({
        "outcome": if counted == 0 { "unlimited" } else { "counted" },
        "message": if counted == 0 { "No rule counts this request.".to_owned() } else { format!("{counted} rule(s) count this request.") },
        "request": { "channel": req.channel, "surface": req.surface, "app": req.app },
        "rules": trace,
    })
}

// ---- The rule editor's checks (the form's schema, repeated on the server) ----

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RuleInput {
    pub name: String,
    pub description: Option<String>,
    pub enabled: bool,
    pub mode: String,
    pub priority: f64,
    pub surface: String,
    pub app: String,
    pub channel: String,
    pub audience: String,
    pub operations: String,
    pub operation_type: String,
    pub paths: String,
    pub methods: Vec<String>,
    pub key_by: String,
    pub algorithm: String,
    pub limit: f64,
    pub window_seconds: f64,
    pub burst: f64,
    pub block_seconds: f64,
    pub exempt_roles: Vec<String>,
    pub exempt_ips: String,
    pub message: Option<String>,
    pub notify_team: bool,
}

fn whole(errors: &mut FieldErrors, key: &str, v: f64, min: f64, max: f64, min_message: &str) {
    if v.fract() != 0.0 || !v.is_finite() {
        errors.insert(key.into(), "Use whole numbers.".into());
    } else if v < min {
        errors.insert(key.into(), min_message.into());
    } else if v > max {
        errors.insert(key.into(), format!("Use at most {max}."));
    }
}

fn one_of(errors: &mut FieldErrors, key: &str, v: &str, allowed: &[&str]) {
    if !allowed.contains(&v) {
        errors.insert(key.into(), "Pick one of the options.".into());
    }
}

/// The values a rule is saved with, or the messages by field.
pub fn check_rule(input: &RuleInput) -> Result<Map<String, Value>, FieldErrors> {
    let mut e = FieldErrors::new();
    let name = input.name.trim();
    if name.chars().count() < 3 {
        e.insert(
            "name".into(),
            "Give the rule a name of at least 3 characters.".into(),
        );
    } else if name.chars().count() > 80 {
        e.insert("name".into(), "Use at most 80 characters.".into());
    }
    let description = input.description.as_deref().map(str::trim).unwrap_or("");
    if description.chars().count() > 400 {
        e.insert("description".into(), "Use at most 400 characters.".into());
    }
    one_of(&mut e, "mode", &input.mode, &MODES);
    whole(
        &mut e,
        "priority",
        input.priority,
        0.0,
        10_000.0,
        "Use 0 or more.",
    );
    let surfaces: Vec<&str> = std::iter::once("all").chain(SURFACES).collect();
    one_of(&mut e, "surface", &input.surface, &surfaces);
    let app = input.app.trim();
    if app.is_empty() {
        e.insert("app".into(), "Name the app, or * for every app.".into());
    } else if app.chars().count() > 40 {
        e.insert("app".into(), "Use at most 40 characters.".into());
    }
    let channels: Vec<&str> = std::iter::once("all").chain(CHANNELS).collect();
    one_of(&mut e, "channel", &input.channel, &channels);
    one_of(&mut e, "audience", &input.audience, &AUDIENCES);
    one_of(
        &mut e,
        "operationType",
        &input.operation_type,
        &OPERATION_TYPES,
    );
    for (key, raw) in [
        ("operations", &input.operations),
        ("paths", &input.paths),
        ("exemptIps", &input.exempt_ips),
    ] {
        if raw.chars().count() > 600 {
            e.insert(key.into(), "Use at most 600 characters.".into());
        }
    }
    let methods: Vec<String> = input
        .methods
        .iter()
        .map(|m| m.trim().to_lowercase())
        .collect();
    if methods.iter().any(|m| !METHODS.contains(&m.as_str())) {
        e.insert("methods".into(), "Pick methods from the list.".into());
    }
    one_of(&mut e, "keyBy", &input.key_by, &KEYS);
    one_of(&mut e, "algorithm", &input.algorithm, &ALGORITHMS);
    whole(
        &mut e,
        "limit",
        input.limit,
        1.0,
        1_000_000.0,
        "Allow at least 1.",
    );
    whole(
        &mut e,
        "windowSeconds",
        input.window_seconds,
        1.0,
        86_400.0,
        "Allow at least 1.",
    );
    whole(
        &mut e,
        "burst",
        input.burst,
        0.0,
        1_000_000.0,
        "Use 0 or more.",
    );
    whole(
        &mut e,
        "blockSeconds",
        input.block_seconds,
        0.0,
        86_400.0,
        "Use 0 or more.",
    );
    // A burst only means anything to the token bucket: "60/min with a burst of 20" must not quietly enforce 60.
    if input.algorithm != "token-bucket" && input.burst != 0.0 && !e.contains_key("burst") {
        e.insert(
            "burst".into(),
            "A burst only applies to the token bucket.".into(),
        );
    }
    let message = input.message.as_deref().map(str::trim).unwrap_or("");
    if message.chars().count() > 300 {
        e.insert("message".into(), "Use at most 300 characters.".into());
    }
    if !e.is_empty() {
        return Err(e);
    }
    let text_or_null = |s: &str| if s.is_empty() { Value::Null } else { json!(s) };
    let joined = |s: &str| {
        let items = crate::clock::split_list(s);
        if items.is_empty() {
            Value::Null
        } else {
            json!(items.join("\n"))
        }
    };
    let mut v = Map::new();
    v.insert("name".into(), json!(name));
    v.insert("description".into(), text_or_null(description));
    v.insert("enabled".into(), json!(input.enabled));
    v.insert("mode".into(), json!(input.mode));
    v.insert("priority".into(), json!(input.priority));
    v.insert("surface".into(), json!(input.surface));
    v.insert("app".into(), json!(app));
    v.insert("channel".into(), json!(input.channel));
    v.insert("audience".into(), json!(input.audience));
    v.insert("operations".into(), joined(&input.operations));
    v.insert("operationType".into(), json!(input.operation_type));
    v.insert("paths".into(), joined(&input.paths));
    v.insert("methods".into(), json!(methods));
    v.insert("keyBy".into(), json!(input.key_by));
    v.insert("algorithm".into(), json!(input.algorithm));
    v.insert("limit".into(), json!(input.limit));
    v.insert("windowSeconds".into(), json!(input.window_seconds));
    v.insert("burst".into(), json!(input.burst));
    v.insert("blockSeconds".into(), json!(input.block_seconds));
    v.insert(
        "exemptRoles".into(),
        json!(
            input
                .exempt_roles
                .iter()
                .map(|r| r.trim())
                .filter(|r| !r.is_empty())
                .collect::<Vec<_>>()
        ),
    );
    v.insert("exemptIps".into(), joined(&input.exempt_ips));
    v.insert("message".into(), text_or_null(message));
    v.insert("notifyTeam".into(), json!(input.notify_team));
    Ok(v)
}

/// Requests and blocks per calling system (surface and app): what it asked lately (`asked`, requests and refusals by
/// `surface/app`), its blocked clients, and how many rules name it.
pub fn systems(
    rules: &[Rule],
    blocked: &[RecordView],
    asked: &HashMap<String, (i64, i64)>,
) -> Vec<Value> {
    let mut rows: HashMap<(String, String), (i64, i64, Option<String>)> = HashMap::new();
    for b in blocked {
        let surface = text(&b.values, "surface").unwrap_or_else(|| "unknown".into());
        let app = text(&b.values, "app").unwrap_or_else(|| "-".into());
        let entry = rows.entry((surface, app)).or_insert((0, 0, None));
        entry.0 += 1;
        if text(&b.values, "status").as_deref() != Some("lifted") {
            entry.1 += 1;
        }
        let at = text(&b.values, "blockedAt");
        if at > entry.2 {
            entry.2 = at;
        }
    }
    for system in asked.keys() {
        if let Some((surface, app)) = system.split_once('/') {
            rows.entry((surface.to_owned(), app.to_owned()))
                .or_insert((0, 0, None));
        }
    }
    for r in rules {
        if r.surface != "all" && r.app != ANY && !r.app.contains('*') {
            rows.entry((r.surface.clone(), r.app.clone()))
                .or_insert((0, 0, None));
        }
    }
    let mut out: Vec<Value> = rows
        .into_iter()
        .map(|((surface, app), (breaches, active, last))| {
            let probe = Request { surface: surface.clone(), app: app.clone(), ..Request::default() };
            let rule_count = rules
                .iter()
                .filter(|r| r.enabled && (r.surface == "all" || r.surface == probe.surface) && glob_matches(&r.app, &probe.app))
                .count();
            let (requests, refused) = asked.get(&format!("{surface}/{app}")).copied().unwrap_or_default();
            json!({ "surface": surface, "app": app, "requests": requests, "refused": refused, "breaches": breaches, "blocked": active, "ruleCount": rule_count, "lastBlockedAt": last })
        })
        .collect();
    out.sort_by(|a, b| {
        let busy = |v: &Value| (v["requests"].as_i64(), v["breaches"].as_i64());
        busy(b).cmp(&busy(a)).then_with(|| {
            (a["surface"].as_str(), a["app"].as_str())
                .cmp(&(b["surface"].as_str(), b["app"].as_str()))
        })
    });
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rule(edit: impl FnOnce(&mut Rule)) -> Rule {
        let mut r = Rule {
            app: ANY.into(),
            key_by: "ip".into(),
            ..Rule::default()
        };
        edit(&mut r);
        r
    }

    fn req(edit: impl FnOnce(&mut Request)) -> Request {
        let mut r = Request {
            channel: "graphql".into(),
            surface: "mweb".into(),
            app: "shop".into(),
            ip: "10.1.2.3".into(),
            ..Request::default()
        };
        edit(&mut r);
        r
    }

    #[test]
    fn surfaces_and_apps_are_normalised() {
        assert_eq!(normalise_surface(Some(" mweb ")), "mweb");
        assert_eq!(normalise_surface(Some("Admin_Portal")), "admin-portal");
        assert_eq!(normalise_surface(Some("desktop")), "unknown");
        assert_eq!(normalise_surface(None), "unknown");
        assert_eq!(normalise_app(Some(" Shop-Admin ")), "shop-admin");
        assert_eq!(normalise_app(Some("a1")), "a1");
        assert_eq!(normalise_app(Some("")), "-");
        assert_eq!(normalise_app(Some("-leading")), "-");
        assert_eq!(normalise_app(Some("has space")), "-");
        assert_eq!(normalise_app(Some(&"a".repeat(60))), "a".repeat(40));
    }

    #[test]
    fn globs_match_like_the_limiter() {
        assert!(glob_matches("", "x"));
        assert!(glob_matches("  ", "x"));
        assert!(glob_matches("*", "anything"));
        assert!(glob_matches("/Upload", "/upload"));
        assert!(!glob_matches("/upload", "/uploads-admin"));
        assert!(glob_matches("/upload*", "/UPLOAD/avatar"));
        assert!(glob_matches("*/avatar", "/upload/avatar"));
        assert!(glob_matches("/a*c", "/abbbc"));
        assert!(!glob_matches("/a*c", "/abbbcd"));
        assert!(glob_matches("10.1.2.*", "10.1.2.77"));
        assert!(!glob_matches("10.1.2.*", "10.1.20.7"));
        assert!(!glob_matches("a.b*", "axb"));
        assert!(glob_matches("a.b*", "a.bc"));
        assert!(glob_matches("(x)*", "(x)y"));
        assert!(!glob_matches("[a]+*", "aa"));
        assert!(!glob_matches("ab*ba", "aba"), "the two ends cannot overlap");
    }

    #[test]
    fn the_common_gates() {
        assert!(!rule_matches(&rule(|r| r.enabled = false), &req(|_| {})));
        assert!(!rule_matches(
            &rule(|r| r.channel = "rest".into()),
            &req(|_| {})
        ));
        assert!(rule_matches(
            &rule(|r| r.channel = "graphql".into()),
            &req(|_| {})
        ));
        assert!(!rule_matches(
            &rule(|r| r.surface = "portal".into()),
            &req(|_| {})
        ));
        assert!(rule_matches(
            &rule(|r| r.surface = "mweb".into()),
            &req(|_| {})
        ));
        assert!(!rule_matches(
            &rule(|r| r.app = "admin*".into()),
            &req(|_| {})
        ));
        assert!(rule_matches(&rule(|r| r.app = "sh*".into()), &req(|_| {})));
        let anon = rule(|r| r.audience = "anonymous".into());
        let authed = rule(|r| r.audience = "authenticated".into());
        let user = req(|q| q.user_id = Some("u1".into()));
        assert!(rule_matches(&anon, &req(|_| {})));
        assert!(!rule_matches(&anon, &user));
        assert!(rule_matches(&authed, &user));
        assert!(!rule_matches(&authed, &req(|_| {})));
    }

    #[test]
    fn graphql_requests() {
        assert!(!rule_matches(
            &rule(|r| r.paths = vec!["/upload*".into()]),
            &req(|_| {})
        ));
        let mutation = rule(|r| r.operation_type = "mutation".into());
        assert!(!rule_matches(
            &mutation,
            &req(|q| q.operation_type = Some("query".into()))
        ));
        assert!(rule_matches(
            &mutation,
            &req(|q| q.operation_type = Some("mutation".into()))
        ));
        let named = rule(|r| r.operations = vec!["login*".into()]);
        assert!(rule_matches(
            &named,
            &req(|q| q.fields = vec!["me".into(), "loginWithOtp".into()])
        ));
        assert!(!rule_matches(
            &named,
            &req(|q| q.fields = vec!["me".into(), "orders".into()])
        ));
        assert!(rule_matches(
            &named,
            &req(|q| q.operation = Some("login".into()))
        ));
        assert!(!rule_matches(
            &named,
            &req(|q| q.operation = Some("orders".into()))
        ));
        assert!(!rule_matches(&named, &req(|_| {})));
        assert!(rule_matches(&rule(|_| {}), &req(|_| {})));
    }

    #[test]
    fn rest_requests() {
        let rest = |edit: fn(&mut Request)| {
            req(|q| {
                q.channel = "rest".into();
                q.path = Some("/upload/avatar".into());
                q.method = Some("post".into());
                edit(q);
            })
        };
        assert!(!rule_matches(
            &rule(|r| r.operations = vec!["me".into()]),
            &rest(|_| {})
        ));
        assert!(rule_matches(
            &rule(|r| {
                r.paths = vec!["/upload*".into()];
                r.methods = vec!["POST".into()];
            }),
            &rest(|_| {})
        ));
        assert!(rule_matches(
            &rule(|r| {
                r.paths = vec!["/upload*".into()];
                r.methods = vec!["post".into()];
            }),
            &rest(|_| {})
        ));
        assert!(!rule_matches(
            &rule(|r| r.paths = vec!["/other".into()]),
            &rest(|_| {})
        ));
        assert!(!rule_matches(
            &rule(|r| {
                r.paths = vec!["/upload*".into()];
                r.methods = vec!["GET".into()];
            }),
            &rest(|_| {})
        ));
        assert!(!rule_matches(
            &rule(|r| r.paths = vec!["/upload*".into()]),
            &rest(|q| q.path = None)
        ));
        assert!(!rule_matches(
            &rule(|r| r.methods = vec!["GET".into()]),
            &rest(|q| q.method = None)
        ));
        assert!(rule_matches(
            &rule(|_| {}),
            &rest(|q| {
                q.path = None;
                q.method = None;
            })
        ));
    }

    #[test]
    fn limit_keys() {
        type Case = (&'static str, fn(&mut Request), Option<&'static str>);
        let cases: [Case; 13] = [
            ("ip", |_| {}, None),
            ("ip", |q| q.ip = "1.1.1.1".into(), Some("ip:1.1.1.1")),
            ("user", |_| {}, None),
            ("user", |q| q.user_id = Some("u1".into()), Some("user:u1")),
            ("device", |_| {}, None),
            (
                "device",
                |q| q.device_id = Some("d1".into()),
                Some("device:d1"),
            ),
            ("api-key", |_| {}, None),
            (
                "api-key",
                |q| q.api_key_id = Some("k1".into()),
                Some("key:k1"),
            ),
            (
                "ip-user",
                |q| {
                    q.user_id = Some("u1".into());
                    q.ip = "1.1.1.1".into();
                },
                Some("user:u1"),
            ),
            ("ip-user", |q| q.ip = "1.1.1.1".into(), Some("ip:1.1.1.1")),
            ("ip-user", |_| {}, None),
            ("system", |_| {}, Some("sys:mweb:shop")),
            ("global", |_| {}, Some("all")),
        ];
        for (key_by, edit, expected) in cases {
            let r = rule(|r| r.key_by = key_by.into());
            let q = req(|q| {
                q.ip = String::new();
                edit(q);
            });
            assert_eq!(limit_key(&r, &q).as_deref(), expected, "{key_by}");
        }
    }

    #[test]
    fn exemptions_and_lists() {
        let support = vec!["support".to_owned()];
        let owner = vec!["owner".to_owned()];
        assert!(is_exempt(
            &rule(|r| r.exempt_roles = support.clone()),
            &req(|q| q.roles = support.clone()),
            &[]
        ));
        assert!(is_exempt(
            &rule(|_| {}),
            &req(|q| q.roles = owner.clone()),
            &owner
        ));
        assert!(!is_exempt(
            &rule(|r| r.exempt_roles = support.clone()),
            &req(|q| q.roles = vec!["user".into()]),
            &owner
        ));
        assert!(is_exempt(
            &rule(|r| r.exempt_ips = vec!["10.1.2.*".into()]),
            &req(|_| {}),
            &[]
        ));
        assert!(!is_exempt(
            &rule(|r| r.exempt_ips = vec!["10.9.*".into()]),
            &req(|_| {}),
            &[]
        ));
        assert!(!is_exempt(&rule(|_| {}), &req(|_| {}), &[]));
        assert!(ip_listed(
            &["1.2.3.4".into(), "10.0.0.*".into()],
            "10.0.0.9"
        ));
        assert!(!ip_listed(&["1.2.3.4".into()], "1.2.3.5"));
        assert!(!ip_listed(&[], "1.2.3.4"));
    }

    /// A whole minute, so fixed windows start exactly here (2026-09-01T10:00:00Z).
    const T0: i64 = 1_788_256_800_000;

    fn c(count: i64, remaining: i64, reset_seconds: i64, exceeded: bool) -> Consumed {
        Consumed {
            count,
            remaining,
            reset_seconds,
            exceeded,
        }
    }

    #[test]
    fn fixed_window_counts_until_the_wall_clock_window_rolls() {
        assert_eq!(T0 % 60_000, 0);
        let mut k = Counter::default();
        assert_eq!(
            k.consume("fixed-window", 2, 60, 0, T0 + 10_000),
            c(1, 1, 50, false)
        );
        assert_eq!(
            k.consume("fixed-window", 2, 60, 0, T0 + 10_000),
            c(2, 0, 50, false)
        );
        assert_eq!(
            k.consume("fixed-window", 2, 60, 0, T0 + 59_500),
            c(3, 0, 1, true)
        );
        assert_eq!(
            k.consume("fixed-window", 2, 60, 0, T0 + 60_000),
            c(1, 1, 60, false)
        );
    }

    #[test]
    fn sliding_window_counts_the_trailing_window() {
        let mut k = Counter::default();
        assert_eq!(
            k.consume("sliding-window", 2, 10, 0, T0),
            c(1, 1, 10, false)
        );
        assert_eq!(
            k.consume("sliding-window", 2, 10, 0, T0 + 4_000),
            c(2, 0, 6, false)
        );
        assert_eq!(
            k.consume("sliding-window", 2, 10, 0, T0 + 8_000),
            c(3, 0, 2, true)
        );
        // The request at 0 s has left the window; 4 s and 8 s are still in it.
        assert_eq!(
            k.consume("sliding-window", 2, 10, 0, T0 + 12_000),
            c(3, 0, 2, true)
        );
        let mut idle = Counter::default();
        idle.consume("sliding-window", 2, 10, 0, T0);
        idle.consume("sliding-window", 2, 10, 0, T0);
        assert_eq!(
            idle.consume("sliding-window", 2, 10, 0, T0 + 25_000).count,
            1
        );
    }

    #[test]
    fn token_bucket_spends_burst_and_refills() {
        // limit 2 per 10 s plus a burst of 1: capacity 3, refilling 0.2 tokens a second.
        let mut k = Counter::default();
        assert_eq!(k.consume("token-bucket", 2, 10, 1, T0), c(1, 2, 10, false));
        assert_eq!(k.consume("token-bucket", 2, 10, 1, T0), c(2, 1, 10, false));
        assert_eq!(k.consume("token-bucket", 2, 10, 1, T0), c(3, 0, 10, false));
        assert_eq!(k.consume("token-bucket", 2, 10, 1, T0), c(3, 0, 5, true));
        assert_eq!(
            k.consume("token-bucket", 2, 10, 1, T0 + 6_000),
            c(3, 0, 10, false)
        );

        let mut cap = Counter::default();
        cap.consume("token-bucket", 2, 10, 1, T0);
        // 1.8 tokens regained on top of 2 would be 3.8, capped at 3.
        let r = cap.consume("token-bucket", 2, 10, 1, T0 + 9_000);
        assert_eq!((r.remaining, r.exceeded), (2, false));

        let mut soon = Counter::default();
        for _ in 0..3 {
            soon.consume("token-bucket", 2, 10, 1, T0);
        }
        let r = soon.consume("token-bucket", 2, 10, 1, T0 + 4_999);
        assert_eq!((r.exceeded, r.reset_seconds), (true, 1));
    }

    #[test]
    fn the_simulator_applies_the_cool_off_and_monitor_mode() {
        let r = rule(|r| {
            r.algorithm = "fixed-window".into();
            r.limit = 2;
            r.window_seconds = 60;
            r.block_seconds = 30;
        });
        let steps = simulate(&r, T0, &[0, 1_000, 2_000, 10_000, 70_000], false);
        let allowed: Vec<bool> = steps.iter().map(|s| s.allowed).collect();
        assert_eq!(allowed, vec![true, true, false, false, true]);
        assert_eq!(steps[2].retry_after, 30);
        assert!(steps[3].cooling);
        assert_eq!(steps[3].retry_after, 22);
        // 70 s: the cool-off is over and a new minute has started.
        let watch = simulate(
            &rule(|r| {
                r.mode = "monitor".into();
                r.limit = 1;
                r.algorithm = "fixed-window".into();
            }),
            T0,
            &[0, 1, 2],
            false,
        );
        assert!(watch.iter().all(|s| s.allowed));
        assert!(watch[2].count == 3);
    }

    #[test]
    fn the_tester_reports_global_lists_then_rules() {
        let global = Global {
            enabled: true,
            allow_ips: vec!["9.9.9.9".into()],
            block_ips: vec!["6.6.*".into()],
            default_message: "Slow down".into(),
            ..Global::default()
        };
        let rules = vec![
            rule(|r| {
                r.id = "b".into();
                r.name = "Logins".into();
                r.priority = 10;
                r.operations = vec!["login*".into()];
            }),
            rule(|r| {
                r.id = "a".into();
                r.name = "Everything".into();
                r.priority = 100;
                r.key_by = "user".into();
            }),
        ];
        let off = decide(&Global::default(), &rules, &req(|_| {}));
        assert_eq!(off["outcome"], "off");
        assert_eq!(
            decide(&global, &rules, &req(|q| q.ip = "9.9.9.9".into()))["outcome"],
            "allow-listed"
        );
        assert_eq!(
            decide(&global, &rules, &req(|q| q.ip = "6.6.1.1".into()))["outcome"],
            "block-listed"
        );
        let d = decide(
            &global,
            &rules,
            &req(|q| {
                q.operation = Some("loginWithOtp".into());
                q.surface = "MWEB".into();
            }),
        );
        assert_eq!(d["outcome"], "counted");
        assert_eq!(d["rules"][0]["name"], "Logins", "lower priority first");
        assert_eq!(d["rules"][0]["key"], "ip:10.1.2.3");
        assert_eq!(
            d["rules"][1]["skipped"],
            "The request has no user to count per."
        );
    }

    #[test]
    fn the_rule_editor_is_checked() {
        let base = RuleInput {
            name: "Login".into(),
            enabled: true,
            mode: "monitor".into(),
            priority: 100.0,
            surface: "all".into(),
            app: "*".into(),
            channel: "all".into(),
            audience: "all".into(),
            operation_type: "all".into(),
            key_by: "ip".into(),
            algorithm: "sliding-window".into(),
            limit: 100.0,
            window_seconds: 60.0,
            ..RuleInput::default()
        };
        let v = check_rule(&RuleInput {
            methods: vec!["POST".into()],
            paths: "/login, /otp".into(),
            ..base.clone()
        })
        .unwrap();
        assert_eq!(v["methods"], json!(["post"]));
        assert_eq!(v["paths"], "/login\n/otp");
        let e = check_rule(&RuleInput {
            name: "ab".into(),
            limit: 0.0,
            window_seconds: 1.5,
            burst: 5.0,
            app: " ".into(),
            mode: "x".into(),
            ..base.clone()
        })
        .unwrap_err();
        assert_eq!(e["name"], "Give the rule a name of at least 3 characters.");
        assert_eq!(e["limit"], "Allow at least 1.");
        assert_eq!(e["windowSeconds"], "Use whole numbers.");
        assert_eq!(e["burst"], "A burst only applies to the token bucket.");
        assert!(e.contains_key("app") && e.contains_key("mode"));
        assert!(
            check_rule(&RuleInput {
                algorithm: "token-bucket".into(),
                burst: 5.0,
                ..base
            })
            .is_ok()
        );
    }
}
