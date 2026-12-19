//! One organization's rules at work, in memory: who is over which limit, who is kept out, and what was counted. The
//! Tech portal asks it for servers outside; every portal asks its own for its own requests ([`super`]).

use super::rules::{
    Consumed, Counter, Global, Request, Rule, ip_listed, is_exempt, limit_key, normalise_app,
    normalise_surface, rule_matches,
};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::collections::HashMap;

const HOUR_MS: i64 = 3_600_000;
/// Callers counted by name in one hour; past it only the totals grow.
const CALLERS: usize = 500;
const COUNTERS: usize = 20_000;
/// Breaches written down in one minute; the rest are kept in memory only.
const WRITTEN: u32 = 200;

/// A caller that may not come in: until a moment, or until somebody lifts it.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Block {
    pub client: String,
    pub key_by: String,
    /// The id of the rule that stopped it; empty for one written by hand, which stops everything.
    pub rule: String,
    pub since: i64,
    pub until: Option<i64>,
}

impl Block {
    fn same(&self, other: &Self) -> bool {
        (&self.client, &self.key_by, &self.rule) == (&other.client, &other.key_by, &other.rule)
    }

    fn open(&self, now: i64) -> bool {
        self.until.is_none_or(|u| u > now)
    }

    /// Is this request from the blocked caller? An address may be written as a range.
    fn is_of(&self, req: &Request) -> bool {
        if self.key_by == "ip" {
            return !req.ip.is_empty() && ip_listed(std::slice::from_ref(&self.client), &req.ip);
        }
        let counted = Rule {
            key_by: self.key_by.clone(),
            ..Rule::default()
        };
        limit_key(&counted, req).is_some_and(|k| client_of(&k).eq_ignore_ascii_case(&self.client))
    }
}

/// The caller as a block names it: the key without its kind.
pub fn client_of(key: &str) -> String {
    match key.split_once(':') {
        Some(("sys", system)) => system.replacen(':', "/", 1),
        Some((_, who)) => who.to_owned(),
        None => "everyone".into(),
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
pub struct Tally {
    pub requests: i64,
    pub refused: i64,
    /// Over a limit that only watches.
    pub watched: i64,
}

/// The counts of one system, rule or caller in one hour (epoch milliseconds).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Count {
    pub hour: i64,
    pub kind: String,
    pub name: String,
    #[serde(flatten)]
    pub tally: Tally,
}

/// What the limiter says about one request.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Verdict {
    pub allowed: bool,
    pub outcome: &'static str,
    /// The name of the rule that refused.
    pub rule: String,
    pub message: String,
    pub retry_after: i64,
    /// The tightest rule that counted: its limit, what is left, and seconds until it starts again.
    pub left: Option<(i64, i64, i64)>,
}

impl Verdict {
    fn let_in(outcome: &'static str) -> Self {
        Self {
            allowed: true,
            outcome,
            ..Self::default()
        }
    }

    fn stop(outcome: &'static str, message: &str, retry_after: i64) -> Self {
        Self {
            outcome,
            message: message.to_owned(),
            retry_after,
            ..Self::default()
        }
    }

    /// The answer's headers: how much is left, and how long to wait.
    pub fn headers(&self) -> Vec<(&'static str, String)> {
        let mut head = Vec::new();
        if let Some((limit, remaining, reset)) = self.left {
            head.push(("RateLimit-Limit", limit.to_string()));
            head.push(("RateLimit-Remaining", remaining.to_string()));
            head.push(("RateLimit-Reset", reset.to_string()));
        }
        if !self.allowed {
            head.push(("Retry-After", self.retry_after.to_string()));
        }
        head
    }

    /// The answer of Tech's own route, for servers that ask it.
    pub fn shown(&self, headers: bool) -> Value {
        let head = if headers { self.headers() } else { Vec::new() };
        let head: Map<String, Value> = head
            .into_iter()
            .map(|(k, v)| (k.to_owned(), json!(v)))
            .collect();
        json!({ "allowed": self.allowed, "outcome": self.outcome, "rule": self.rule, "message": self.message,
            "retryAfter": self.retry_after, "headers": head })
    }
}

/// A caller that just went over a limit.
#[derive(Debug, Clone)]
pub struct Breach {
    pub rule: Rule,
    /// Whose allowance it was, and until when it lasts: kept out when `enforced`, else only watched.
    pub block: Block,
    pub enforced: bool,
    pub request: Request,
    /// Requests counted when it happened.
    pub hits: i64,
}

/// What else one request led to: a breach to write down, and an alert to send.
#[derive(Debug, Default)]
pub struct After {
    pub breach: Option<Breach>,
    pub alert: Option<(Rule, u64)>,
}

/// Everything a limiter goes by for one organization, as Tech says it.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Book {
    pub global: Global,
    /// Tell callers how much is left.
    pub headers: bool,
    /// Write breaches down.
    pub log: bool,
    /// Refusals of one rule in an hour before the team hears of it.
    pub alert_after: u64,
    /// In the order they are asked.
    pub rules: Vec<Rule>,
    pub blocks: Vec<Block>,
    /// Callers somebody let in again lately; `since` is when.
    pub lifted: Vec<Block>,
}

/// One organization's rules and counters.
#[derive(Default)]
pub struct Place {
    /// When its book was last read.
    pub read_at: i64,
    book: Book,
    /// Blocks made here, until they are read back.
    made: Vec<Block>,
    /// Until when a caller over a limit that only watches was told.
    noted: HashMap<(String, String), i64>,
    /// The last time somebody was let in again.
    lifted_at: i64,
    counters: HashMap<(String, String), Counter>,
    pub(super) tallies: HashMap<(i64, &'static str, String), Tally>,
    refusals: HashMap<(i64, String), u64>,
    written: (i64, u32),
}

impl Place {
    pub fn headers(&self) -> bool {
        self.book.headers
    }

    /// Goes by a newer book. Whoever was let in again starts with a fresh allowance.
    pub fn renew(&mut self, book: Book, now: i64) {
        for l in &book.lifted {
            self.made.retain(|b| b.since > l.since || !b.same(l));
            if l.since > self.lifted_at {
                self.counters
                    .retain(|(rule, key), _| *rule != l.rule || client_of(key) != l.client);
            }
        }
        let last = book.lifted.iter().map(|l| l.since).max();
        self.lifted_at = self.lifted_at.max(last.unwrap_or(0));
        self.book = book;
        self.read_at = now;
    }

    /// The counts since they were last taken.
    pub fn take_counts(&mut self) -> Vec<Count> {
        let all = std::mem::take(&mut self.tallies);
        all.into_iter()
            .map(|((hour, kind, name), tally)| Count {
                hour,
                kind: kind.to_owned(),
                name,
                tally,
            })
            .collect()
    }

    fn count(&mut self, hour: i64, kind: &'static str, name: &str, with: impl Fn(&mut Tally)) {
        let key = (hour, kind, name.to_owned());
        let crowded = kind == "caller"
            && !self.tallies.contains_key(&key)
            && self.tallies.keys().filter(|k| k.1 == kind).count() >= CALLERS;
        if !crowded {
            with(self.tallies.entry(key).or_default());
        }
    }

    /// Counts a refusal of a rule; the rule, when this is the one that should tell the team.
    fn refuse(&mut self, rule: &Rule, hour: i64) -> Option<(Rule, u64)> {
        self.refusals.retain(|(h, _), _| *h == hour);
        let n = self.refusals.entry((hour, rule.id.clone())).or_default();
        *n += 1;
        (rule.notify_team && *n == self.book.alert_after).then(|| (rule.clone(), *n))
    }

    fn enforces(&self, rule: &Rule) -> bool {
        !self.book.global.monitor_only && rule.mode == "enforce"
    }

    /// The block that stops this request: its rule must still govern it, a block without a rule stops everything.
    fn stopped_by(&self, req: &Request, now: i64) -> Option<(Block, Option<Rule>)> {
        if self.book.global.monitor_only {
            return None;
        }
        self.made.iter().chain(&self.book.blocks).find_map(|b| {
            if !b.open(now) || !b.is_of(req) {
                return None;
            }
            if b.rule.is_empty() {
                return Some((b.clone(), None));
            }
            let rule = self.book.rules.iter().find(|r| r.id == b.rule)?;
            let governs = rule_matches(rule, req)
                && self.enforces(rule)
                && !is_exempt(rule, req, &self.book.global.exempt_roles);
            governs.then(|| (b.clone(), Some(rule.clone())))
        })
    }

    /// One request, counted and judged.
    pub fn ask(&mut self, raw: &Request, now: i64) -> (Verdict, After) {
        let req = Request {
            surface: normalise_surface(Some(&raw.surface)),
            app: normalise_app(Some(&raw.app)),
            channel: raw.channel.trim().to_lowercase(),
            ..raw.clone()
        };
        let hour = now.div_euclid(HOUR_MS) * HOUR_MS;
        let (verdict, after) = self.judge(&req, now, hour);
        let refused = i64::from(!verdict.allowed);
        let watched = i64::from(verdict.outcome == "over");
        let system = format!("{}/{}", req.surface, req.app);
        let by_user = Rule {
            key_by: "ip-user".into(),
            ..Rule::default()
        };
        let caller = limit_key(&by_user, &req);
        for (kind, name) in [("system", Some(system)), ("caller", caller)] {
            if let Some(name) = name {
                self.count(hour, kind, &name, |t| {
                    t.requests += 1;
                    t.refused += refused;
                    t.watched += watched;
                });
            }
        }
        (verdict, after)
    }

    fn judge(&mut self, req: &Request, now: i64, hour: i64) -> (Verdict, After) {
        let none = After::default;
        if !self.book.global.enabled {
            return (Verdict::let_in("off"), none());
        }
        if !req.ip.is_empty() && ip_listed(&self.book.global.allow_ips, &req.ip) {
            return (Verdict::let_in("allow-listed"), none());
        }
        let usual = self.book.global.default_message.clone();
        if !req.ip.is_empty() && ip_listed(&self.book.global.block_ips, &req.ip) {
            return (Verdict::stop("block-listed", &usual, 3600), none());
        }
        if let Some((block, rule)) = self.stopped_by(req, now) {
            let wait = block.until.map_or(3600, |u| seconds(u - now));
            let mut v = Verdict::stop("blocked", &usual, wait);
            let mut after = none();
            if let Some(rule) = rule {
                v.rule.clone_from(&rule.name);
                v.message = rule.message.clone().unwrap_or(usual);
                self.count(hour, "rule", &rule.id, |t| t.refused += 1);
                after.alert = self.refuse(&rule, hour);
            }
            return (v, after);
        }
        self.through(req, now, hour)
    }

    /// Counts the request with every rule that governs it, until one is over its limit.
    fn through(&mut self, req: &Request, now: i64, hour: i64) -> (Verdict, After) {
        let mut verdict = Verdict::let_in("passed");
        let mut watched = None;
        for rule in self.book.rules.clone() {
            if !rule_matches(&rule, req) || is_exempt(&rule, req, &self.book.global.exempt_roles) {
                continue;
            }
            let Some(key) = limit_key(&rule, req) else {
                continue;
            };
            let used = self.consume(&rule, &key, now);
            self.count(hour, "rule", &rule.id, |t| t.requests += 1);
            if used.exceeded && self.enforces(&rule) {
                return self.over(&rule, &key, req, &used, (now, hour));
            }
            if used.exceeded {
                self.count(hour, "rule", &rule.id, |t| t.watched += 1);
                verdict.outcome = "over";
                let wait = used.reset_seconds;
                watched = watched.or_else(|| self.watch(&rule, &key, req, used.count, (now, wait)));
                continue;
            }
            if verdict
                .left
                .is_none_or(|(_, left, _)| used.remaining < left)
            {
                verdict.left = Some((rule.limit, used.remaining, used.reset_seconds));
            }
        }
        let after = After {
            breach: watched,
            alert: None,
        };
        (verdict, after)
    }

    /// The first time a caller is over a limit that only watches, in its window.
    fn watch(
        &mut self,
        rule: &Rule,
        key: &str,
        req: &Request,
        hits: i64,
        (now, wait): (i64, i64),
    ) -> Option<Breach> {
        self.noted.retain(|_, until| *until > now);
        let at = (rule.id.clone(), key.to_owned());
        if self.noted.contains_key(&at) || !self.may_write(now) {
            return None;
        }
        self.noted.insert(at, now + wait * 1000);
        Some(Breach {
            rule: rule.clone(),
            block: block_of(rule, key, now, wait),
            enforced: false,
            request: req.clone(),
            hits,
        })
    }

    /// May one more breach be written down in this minute?
    fn may_write(&mut self, now: i64) -> bool {
        let minute = now.div_euclid(60_000);
        if self.written.0 != minute {
            self.written = (minute, 0);
        }
        self.written.1 += 1;
        self.book.log && self.written.1 <= WRITTEN
    }

    fn consume(&mut self, rule: &Rule, key: &str, now: i64) -> Consumed {
        if self.counters.len() >= COUNTERS {
            self.counters.retain(|_, c| c.in_use(now));
            if self.counters.len() >= COUNTERS {
                self.counters.clear();
            }
        }
        let at = (rule.id.clone(), key.to_owned());
        let counter = self.counters.entry(at).or_default();
        let used = counter.consume(
            &rule.algorithm,
            rule.limit,
            rule.window_seconds,
            rule.burst,
            now,
        );
        counter.trim(rule.limit, now);
        used
    }

    fn over(
        &mut self,
        rule: &Rule,
        key: &str,
        req: &Request,
        used: &Consumed,
        (now, hour): (i64, i64),
    ) -> (Verdict, After) {
        let wait = if rule.block_seconds > 0 {
            rule.block_seconds
        } else {
            used.reset_seconds
        };
        let message = rule
            .message
            .as_ref()
            .unwrap_or(&self.book.global.default_message);
        let mut verdict = Verdict::stop("limited", message, wait);
        verdict.rule.clone_from(&rule.name);
        verdict.left = Some((rule.limit, 0, wait));
        self.count(hour, "rule", &rule.id, |t| t.refused += 1);
        let block = block_of(rule, key, now, wait);
        self.made.retain(|b| b.open(now));
        self.made.push(block.clone());
        let breach = Breach {
            rule: rule.clone(),
            block,
            enforced: true,
            request: req.clone(),
            hits: used.count,
        };
        let after = After {
            breach: self.may_write(now).then_some(breach),
            alert: self.refuse(rule, hour),
        };
        (verdict, after)
    }
}

fn block_of(rule: &Rule, key: &str, now: i64, wait: i64) -> Block {
    Block {
        client: client_of(key),
        key_by: rule.key_by.clone(),
        rule: rule.id.clone(),
        since: now,
        until: Some(now + wait * 1000),
    }
}

fn seconds(ms: i64) -> i64 {
    ms.div_euclid(1000).max(0) + 1
}

#[cfg(test)]
mod tests {
    use super::*;

    const T0: i64 = 1_797_649_200_000;

    fn place(rules: Vec<Rule>) -> Place {
        Place {
            book: Book {
                global: Global {
                    enabled: true,
                    default_message: "Slow down".into(),
                    ..Global::default()
                },
                log: true,
                alert_after: 2,
                rules,
                ..Book::default()
            },
            ..Place::default()
        }
    }

    fn rule(id: &str, limit: i64) -> Rule {
        Rule {
            id: id.into(),
            name: format!("Rule {id}"),
            limit,
            algorithm: "fixed-window".into(),
            notify_team: true,
            ..Rule::default()
        }
    }

    fn from(ip: &str) -> Request {
        Request {
            channel: "REST".into(),
            surface: "website".into(),
            app: "Shop".into(),
            ip: ip.into(),
            ..Request::default()
        }
    }

    #[test]
    fn a_caller_over_the_limit_waits_and_others_do_not() {
        let mut p = place(vec![rule("a", 2), rule("b", 50)]);
        let (v, after) = p.ask(&from("1.1.1.1"), T0);
        assert!(v.allowed && after.breach.is_none());
        assert_eq!(v.left, Some((2, 1, 60)), "the tightest rule speaks");
        p.ask(&from("1.1.1.1"), T0 + 1);
        let (v, after) = p.ask(&from("1.1.1.1"), T0 + 2);
        assert_eq!((v.outcome, v.message.as_str()), ("limited", "Slow down"));
        assert!(after.breach.is_some() && after.alert.is_none());
        // The next one is stopped by the block: nothing new is written, and the team hears of it once.
        let (v, after) = p.ask(&from("1.1.1.1"), T0 + 3);
        assert_eq!((v.outcome, v.rule.as_str()), ("blocked", "Rule a"));
        assert!(after.breach.is_none());
        assert_eq!(after.alert.unwrap().1, 2);
        assert!(p.ask(&from("1.1.1.1"), T0 + 4).1.alert.is_none());
        assert!(p.ask(&from("2.2.2.2"), T0 + 5).0.allowed);
        assert!(p.ask(&from("1.1.1.1"), T0 + 61_000).0.allowed);
        let hour = T0.div_euclid(HOUR_MS) * HOUR_MS;
        let of = |kind, name: &str| p.tallies[&(hour, kind, name.to_owned())];
        assert_eq!(of("system", "website/shop").requests, 7);
        assert_eq!(of("rule", "a").refused, 3);
        assert_eq!(of("caller", "ip:1.1.1.1").refused, 3);
    }

    #[test]
    fn a_rule_that_watches_stops_nobody() {
        let mut watching = rule("a", 1);
        watching.mode = "monitor".into();
        let mut p = place(vec![watching]);
        p.ask(&from("1.1.1.1"), T0);
        let (v, after) = p.ask(&from("1.1.1.1"), T0);
        assert!(v.allowed);
        assert_eq!(v.outcome, "over");
        let told = after.breach.unwrap();
        assert!(!told.enforced && told.hits == 2);
        let (_, after) = p.ask(&from("1.1.1.1"), T0);
        assert!(after.breach.is_none(), "once in its window");
        let mut all = place(vec![rule("a", 1)]);
        all.book.global.monitor_only = true;
        all.ask(&from("1.1.1.1"), T0);
        assert!(all.ask(&from("1.1.1.1"), T0).0.allowed);
    }

    #[test]
    fn lists_and_hand_made_blocks_come_first() {
        let mut p = place(vec![rule("a", 1)]);
        p.book.global.allow_ips = vec!["10.0.0.0/8".into()];
        p.book.global.block_ips = vec!["6.6.6.*".into()];
        assert_eq!(p.ask(&from("10.2.3.4"), T0).0.outcome, "allow-listed");
        assert_eq!(p.ask(&from("6.6.6.1"), T0).0.outcome, "block-listed");
        let by_hand = |client: &str, key_by: &str, rule: &str| Block {
            client: client.into(),
            key_by: key_by.into(),
            rule: rule.into(),
            ..Block::default()
        };
        p.book.blocks = vec![
            by_hand("7.7.7.0/24", "ip", ""),
            by_hand("website/shop", "system", "gone"),
            by_hand("Eve@Example.com", "user", ""),
        ];
        assert_eq!(p.ask(&from("7.7.7.9"), T0).0.outcome, "blocked");
        let mut eve = from("8.8.8.8");
        eve.user_id = Some("eve@example.com".into());
        assert_eq!(p.ask(&eve, T0).0.retry_after, 3600);
        assert!(p.ask(&from("8.8.8.8"), T0).0.allowed, "its rule is gone");
        p.book.global.enabled = false;
        assert_eq!(p.ask(&from("6.6.6.1"), T0).0.outcome, "off");
    }

    #[test]
    fn a_rule_without_a_caller_or_with_an_exempt_one_is_skipped() {
        let mut by_key = rule("a", 1);
        by_key.key_by = "api-key".into();
        let mut staff = rule("b", 1);
        staff.exempt_roles = vec!["staff".into()];
        let mut p = place(vec![by_key, staff]);
        let mut req = from("1.1.1.1");
        req.roles = vec!["staff".into()];
        for _ in 0..3 {
            let (v, _) = p.ask(&req, T0);
            assert!(v.allowed && v.left.is_none());
        }
    }

    #[test]
    fn answers_carry_headers_when_asked_for() {
        let mut v = Verdict::stop("limited", "Wait", 30);
        v.left = Some((5, 0, 30));
        let with = v.shown(true);
        assert_eq!(with["headers"]["Retry-After"], "30");
        assert_eq!(with["headers"]["RateLimit-Limit"], "5");
        assert_eq!(v.shown(false)["headers"], json!({}));
        assert_eq!(client_of("sys:website:shop"), "website/shop");
        assert_eq!(client_of("all"), "everyone");
    }

    #[test]
    fn whoever_is_let_in_again_starts_afresh() {
        let mut p = place(vec![rule("a", 1)]);
        p.ask(&from("1.1.1.1"), T0);
        assert_eq!(p.ask(&from("1.1.1.1"), T0).0.outcome, "limited");
        let mut book = p.book.clone();
        p.renew(book.clone(), T0 + 5);
        assert_eq!(p.ask(&from("1.1.1.1"), T0 + 6).0.outcome, "blocked");
        book.lifted = vec![Block {
            since: T0 + 10,
            ..block_of(&rule("a", 1), "ip:1.1.1.1", T0, 1)
        }];
        p.renew(book.clone(), T0 + 11);
        assert_eq!(p.ask(&from("1.1.1.1"), T0 + 12).0.outcome, "passed");
        // The same word again changes nothing: a new breach counts.
        assert_eq!(p.ask(&from("1.1.1.1"), T0 + 13).0.outcome, "limited");
        p.renew(book, T0 + 14);
        assert_eq!(p.ask(&from("1.1.1.1"), T0 + 15).0.outcome, "blocked");
        let counts = p.take_counts();
        assert!(
            counts
                .iter()
                .any(|c| c.kind == "rule" && c.tally.refused == 4)
        );
        assert!(p.take_counts().is_empty());
    }

    #[test]
    fn memory_stays_bounded() {
        let mut p = place(vec![rule("a", 5)]);
        for i in 0..CALLERS + 20 {
            let ip = format!("9.9.{}.{}", i / 250, i % 250);
            p.ask(&from(&ip), T0);
        }
        assert_eq!(
            p.tallies.keys().filter(|k| k.1 == "caller").count(),
            CALLERS
        );
        for i in 0..COUNTERS {
            p.counters
                .insert(("old".into(), i.to_string()), Counter::default());
        }
        p.ask(&from("1.1.1.1"), T0);
        assert!(p.counters.len() < COUNTERS);
    }
}
