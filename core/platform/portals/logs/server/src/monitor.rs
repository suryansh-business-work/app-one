//! Monitoring: the figures of the Logs portal's Monitoring page, worked out from the stored logs of a window of days.
//! Telemetry by level and day with the noisiest errors, delivery rates per message channel, payment success, blocked
//! requests per rule, events per portal, and how many events each enabled alert rule matched.

use portal_engine::calendar::add_days;
use serde::Serialize;
use std::collections::BTreeMap;

pub const LEVELS: &[&str] = &["error", "warn", "info", "debug"];
pub const CHANNELS: &[&str] = &["email", "sms", "otp", "whatsapp"];
/// Message statuses that count as sent (the delivery rate's denominator) and as arrived.
const SENT: &[&str] = &["sent", "delivered", "read", "bounced", "failed"];
const ARRIVED: &[&str] = &["delivered", "read"];
const NOT_ARRIVED: &[&str] = &["bounced", "failed"];
/// How many error groups and rules the page lists.
const TOP: usize = 5;

/// Does a routing key match a topic pattern? `*` is exactly one word, `#` zero or more (RabbitMQ topic rules).
pub fn topic_matches(pattern: &str, key: &str) -> bool {
    fn go(p: &[&str], k: &[&str]) -> bool {
        match (p.first(), k.first()) {
            (None, None) => true,
            (Some(&"#"), _) => go(&p[1..], k) || (!k.is_empty() && go(p, &k[1..])),
            (Some(&"*"), Some(_)) => go(&p[1..], &k[1..]),
            (Some(a), Some(b)) if a == b => go(&p[1..], &k[1..]),
            _ => false,
        }
    }
    let p: Vec<&str> = pattern.trim().split('.').collect();
    let k: Vec<&str> = key.split('.').collect();
    go(&p, &k)
}

#[derive(Debug, Clone, Default)]
pub struct Log {
    pub id: String,
    pub day: String,
    pub when: String,
    pub level: String,
    pub environment: String,
    pub summary: String,
    pub error_name: String,
    pub page: String,
}

#[derive(Debug, Clone, Default)]
pub struct Message {
    pub day: String,
    pub channel: String,
    pub status: String,
}

#[derive(Debug, Clone, Default)]
pub struct Payment {
    pub day: String,
    pub status: String,
    pub amount: f64,
}

#[derive(Debug, Clone, Default)]
pub struct Blocked {
    pub day: String,
    pub mode: String,
    pub rule: String,
}

#[derive(Debug, Clone, Default)]
pub struct Event {
    pub day: String,
    pub kind: String,
    pub source: String,
}

#[derive(Debug, Clone, Default)]
pub struct Rule {
    pub id: String,
    pub name: String,
    pub pattern: String,
    pub severity: String,
    pub enabled: bool,
}

#[derive(Debug, Default)]
pub struct Input {
    pub logs: Vec<Log>,
    pub messages: Vec<Message>,
    pub payments: Vec<Payment>,
    pub blocked: Vec<Blocked>,
    pub events: Vec<Event>,
    pub rules: Vec<Rule>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct LevelDay {
    pub day: String,
    pub error: u64,
    pub warn: u64,
    pub info: u64,
    pub debug: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ErrorGroup {
    pub summary: String,
    pub error_name: String,
    pub page: String,
    pub count: u64,
    pub last_seen: String,
    /// The latest log of the group, to open it.
    pub id: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Change {
    pub current: u64,
    pub previous: u64,
    /// (current − previous) ÷ previous; null when there were none before.
    pub ratio: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Telemetry {
    pub total: u64,
    pub by_level: BTreeMap<String, u64>,
    pub production_errors: u64,
    pub per_day: Vec<LevelDay>,
    pub top_errors: Vec<ErrorGroup>,
    pub errors: Change,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ChannelFigures {
    pub channel: String,
    pub total: u64,
    pub sent: u64,
    pub delivered: u64,
    pub failed: u64,
    /// delivered ÷ sent; null when nothing was sent.
    pub rate: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Payments {
    pub total: u64,
    pub captured: u64,
    pub captured_amount: f64,
    pub failed: u64,
    pub refunded: u64,
    /// captured ÷ (captured + failed); null when neither happened.
    pub success_rate: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Named {
    pub name: String,
    pub count: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockedFigures {
    pub enforced: u64,
    pub monitored: u64,
    pub top_rules: Vec<Named>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Events {
    pub total: u64,
    pub by_source: Vec<Named>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AlertMatch {
    pub id: String,
    pub name: String,
    pub pattern: String,
    pub severity: String,
    pub matched: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Monitoring {
    pub days: i64,
    pub from: String,
    pub to: String,
    pub telemetry: Telemetry,
    pub messages: Vec<ChannelFigures>,
    pub payments: Payments,
    pub blocked: BlockedFigures,
    pub events: Events,
    pub alerts: Vec<AlertMatch>,
}

#[allow(clippy::cast_precision_loss)]
fn ratio(part: u64, whole: u64) -> Option<f64> {
    (whole > 0).then(|| part as f64 / whole as f64)
}

/// Counts by name, largest first (ties by name), at most `n`.
fn top(counts: BTreeMap<String, u64>, n: usize) -> Vec<Named> {
    let mut list: Vec<Named> = counts
        .into_iter()
        .map(|(name, count)| Named { name, count })
        .collect();
    list.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.name.cmp(&b.name)));
    list.truncate(n);
    list
}

fn telemetry(logs: &[Log], from: &str, to: &str, days: i64) -> Telemetry {
    let inside: Vec<&Log> = logs
        .iter()
        .filter(|l| l.day.as_str() >= from && l.day.as_str() <= to)
        .collect();
    let mut by_level: BTreeMap<String, u64> = LEVELS.iter().map(|l| ((*l).to_owned(), 0)).collect();
    for l in &inside {
        *by_level.entry(l.level.clone()).or_default() += 1;
    }
    let per_day = (0..days)
        .map(|i| {
            let day = add_days(from, i);
            let n = |level: &str| {
                inside
                    .iter()
                    .filter(|l| l.day == day && l.level == level)
                    .count() as u64
            };
            LevelDay {
                error: n("error"),
                warn: n("warn"),
                info: n("info"),
                debug: n("debug"),
                day,
            }
        })
        .collect();
    // Errors group by their name and page, else by summary: the same failure seen many times is one line.
    let mut groups: BTreeMap<String, ErrorGroup> = BTreeMap::new();
    for l in inside.iter().filter(|l| l.level == "error") {
        let key = if l.error_name.is_empty() && l.page.is_empty() {
            l.summary.clone()
        } else {
            format!("{}|{}", l.error_name, l.page)
        };
        let g = groups.entry(key).or_insert_with(|| ErrorGroup {
            summary: l.summary.clone(),
            error_name: l.error_name.clone(),
            page: l.page.clone(),
            count: 0,
            last_seen: String::new(),
            id: String::new(),
        });
        g.count += 1;
        if l.when >= g.last_seen {
            g.last_seen.clone_from(&l.when);
            g.id.clone_from(&l.id);
            g.summary.clone_from(&l.summary);
        }
    }
    let mut top_errors: Vec<ErrorGroup> = groups.into_values().collect();
    top_errors.sort_by(|a, b| {
        b.count
            .cmp(&a.count)
            .then_with(|| b.last_seen.cmp(&a.last_seen))
    });
    top_errors.truncate(TOP);
    let before = add_days(from, -days);
    let previous = logs
        .iter()
        .filter(|l| {
            l.level == "error" && l.day.as_str() >= before.as_str() && l.day.as_str() < from
        })
        .count() as u64;
    let current = by_level.get("error").copied().unwrap_or(0);
    #[allow(clippy::cast_precision_loss)]
    let change = (previous > 0).then(|| (current as f64 - previous as f64) / previous as f64);
    Telemetry {
        total: inside.len() as u64,
        production_errors: inside
            .iter()
            .filter(|l| l.level == "error" && l.environment == "production")
            .count() as u64,
        by_level,
        per_day,
        top_errors,
        errors: Change {
            current,
            previous,
            ratio: change,
        },
    }
}

fn messages(rows: &[&Message]) -> Vec<ChannelFigures> {
    CHANNELS
        .iter()
        .map(|c| {
            let of: Vec<&&Message> = rows.iter().filter(|m| m.channel == *c).collect();
            let count = |set: &[&str]| {
                of.iter()
                    .filter(|m| set.contains(&m.status.as_str()))
                    .count() as u64
            };
            let sent = count(SENT);
            let delivered = count(ARRIVED);
            ChannelFigures {
                channel: (*c).to_owned(),
                total: of.len() as u64,
                sent,
                delivered,
                failed: count(NOT_ARRIVED),
                rate: ratio(delivered, sent),
            }
        })
        .collect()
}

fn payments(rows: &[&Payment]) -> Payments {
    let count = |s: &str| rows.iter().filter(|p| p.status == s).count() as u64;
    let captured = count("captured");
    let failed = count("failed");
    let amount: f64 = rows
        .iter()
        .filter(|p| p.status == "captured")
        .map(|p| p.amount)
        .sum();
    Payments {
        total: rows.len() as u64,
        captured,
        captured_amount: (amount * 100.0).round() / 100.0,
        failed,
        refunded: count("refunded") + count("partially-refunded"),
        success_rate: ratio(captured, captured + failed),
    }
}

/// The page's figures for the `days` days that end on `today` (both included).
pub fn summarize(input: &Input, today: &str, days: i64) -> Monitoring {
    let days = days.clamp(1, 90);
    let from = add_days(today, 1 - days);
    let within = |day: &str| day >= from.as_str() && day <= today;
    let msgs: Vec<&Message> = input.messages.iter().filter(|m| within(&m.day)).collect();
    let pays: Vec<&Payment> = input.payments.iter().filter(|p| within(&p.day)).collect();
    let blocked: Vec<&Blocked> = input.blocked.iter().filter(|b| within(&b.day)).collect();
    let events: Vec<&Event> = input.events.iter().filter(|e| within(&e.day)).collect();
    let mut rules: BTreeMap<String, u64> = BTreeMap::new();
    for b in &blocked {
        *rules
            .entry(if b.rule.is_empty() {
                "(no rule)".into()
            } else {
                b.rule.clone()
            })
            .or_default() += 1;
    }
    let mut sources: BTreeMap<String, u64> = BTreeMap::new();
    for e in &events {
        *sources.entry(e.source.clone()).or_default() += 1;
    }
    let mut alerts: Vec<AlertMatch> = input
        .rules
        .iter()
        .filter(|r| r.enabled)
        .map(|r| AlertMatch {
            id: r.id.clone(),
            name: r.name.clone(),
            pattern: r.pattern.clone(),
            severity: r.severity.clone(),
            matched: events
                .iter()
                .filter(|e| topic_matches(&r.pattern, &e.kind))
                .count() as u64,
        })
        .collect();
    alerts.sort_by(|a, b| b.matched.cmp(&a.matched).then_with(|| a.name.cmp(&b.name)));
    Monitoring {
        telemetry: telemetry(&input.logs, &from, today, days),
        messages: messages(&msgs),
        payments: payments(&pays),
        blocked: BlockedFigures {
            enforced: blocked.iter().filter(|b| b.mode == "enforce").count() as u64,
            monitored: blocked.iter().filter(|b| b.mode == "monitor").count() as u64,
            top_rules: top(rules, TOP),
        },
        events: Events {
            total: events.len() as u64,
            by_source: top(sources, 16),
        },
        alerts,
        days,
        from,
        to: today.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn log(id: &str, day: &str, level: &str, name: &str, page: &str) -> Log {
        Log {
            id: id.into(),
            day: day.into(),
            when: format!("{day}T10:00:00Z"),
            level: level.into(),
            environment: "production".into(),
            summary: format!("{page} failed"),
            error_name: name.into(),
            page: page.into(),
        }
    }

    #[test]
    fn topic_patterns_follow_rabbitmq() {
        assert!(topic_matches("crm.deals.*", "crm.deals.created"));
        assert!(!topic_matches("crm.deals.*", "crm.deals"));
        assert!(!topic_matches("crm.*", "crm.deals.created"));
        assert!(topic_matches("finance.#", "finance.invoices.updated"));
        assert!(topic_matches("finance.#", "finance"));
        assert!(topic_matches("#", "anything.at.all"));
        assert!(topic_matches("*.*.deleted", "hr.leave.deleted"));
        assert!(topic_matches("#.deleted", "hr.leave.deleted"));
        assert!(!topic_matches("#.deleted", "hr.leave.created"));
        assert!(!topic_matches(
            "support.tickets.created",
            "support.tickets.updated"
        ));
    }

    #[test]
    fn telemetry_is_counted_by_level_and_day_and_errors_are_grouped() {
        let input = Input {
            logs: vec![
                log("a", "2026-12-12", "error", "TypeError", "/checkout"),
                log("b", "2026-12-11", "error", "TypeError", "/checkout"),
                log("c", "2026-12-12", "error", "", ""),
                log("d", "2026-12-10", "warn", "", "/home"),
                log("e", "2026-12-06", "info", "", "/home"),
                // The week before: two errors.
                log("f", "2026-12-04", "error", "RangeError", "/cart"),
                log("g", "2026-11-29", "error", "RangeError", "/cart"),
                // Before that: not counted at all.
                log("h", "2026-11-28", "error", "RangeError", "/cart"),
            ],
            ..Input::default()
        };
        let m = summarize(&input, "2026-12-12", 7);
        let t = &m.telemetry;
        assert_eq!(m.from, "2026-12-06");
        assert_eq!(t.total, 5);
        assert_eq!(t.by_level["error"], 3);
        assert_eq!(t.by_level["warn"], 1);
        assert_eq!(t.by_level["debug"], 0);
        assert_eq!(t.production_errors, 3);
        assert_eq!(t.per_day.len(), 7);
        assert_eq!(t.per_day[6].error, 2);
        assert_eq!(t.per_day[0].info, 1);
        assert_eq!(t.top_errors[0].count, 2);
        assert_eq!(t.top_errors[0].error_name, "TypeError");
        assert_eq!(t.top_errors[0].id, "a", "the latest log of the group");
        assert_eq!(t.top_errors.len(), 2);
        assert_eq!(
            t.errors,
            Change {
                current: 3,
                previous: 2,
                ratio: Some(0.5)
            }
        );
    }

    #[test]
    fn delivery_rates_are_per_channel() {
        let m = |channel: &str, status: &str| Message {
            day: "2026-12-12".into(),
            channel: channel.into(),
            status: status.into(),
        };
        let input = Input {
            messages: vec![
                m("email", "delivered"),
                m("email", "read"),
                m("email", "bounced"),
                m("email", "sent"),
                m("email", "queued"),
                m("sms", "failed"),
                Message {
                    day: "2026-01-01".into(),
                    channel: "sms".into(),
                    status: "delivered".into(),
                },
            ],
            ..Input::default()
        };
        let s = summarize(&input, "2026-12-12", 7);
        let email = &s.messages[0];
        assert_eq!(
            (email.total, email.sent, email.delivered, email.failed),
            (5, 4, 2, 1)
        );
        assert_eq!(email.rate, Some(0.5));
        assert_eq!(s.messages[1].rate, Some(0.0));
        assert_eq!(s.messages[2].rate, None, "no OTP sent");
        assert_eq!(s.messages.len(), 4);
    }

    #[test]
    fn payments_blocked_requests_events_and_alerts() {
        let day = "2026-12-12".to_string();
        let p = |status: &str, amount: f64| Payment {
            day: day.clone(),
            status: status.into(),
            amount,
        };
        let b = |mode: &str, rule: &str| Blocked {
            day: day.clone(),
            mode: mode.into(),
            rule: rule.into(),
        };
        let e = |kind: &str| Event {
            day: day.clone(),
            kind: kind.into(),
            source: kind.split('.').next().unwrap().into(),
        };
        let rule = |id: &str, pattern: &str, enabled: bool| Rule {
            id: id.into(),
            name: format!("Rule {id}"),
            pattern: pattern.into(),
            severity: "warning".into(),
            enabled,
        };
        let input = Input {
            payments: vec![
                p("captured", 1000.25),
                p("captured", 499.5),
                p("failed", 10.0),
                p("refunded", 5.0),
            ],
            blocked: vec![
                b("enforce", "login"),
                b("enforce", "login"),
                b("monitor", "search"),
                b("enforce", ""),
            ],
            events: vec![
                e("crm.deals.created"),
                e("crm.deals.updated"),
                e("hr.leave.deleted"),
            ],
            rules: vec![
                rule("1", "crm.deals.*", true),
                rule("2", "#.deleted", true),
                rule("3", "#", false),
            ],
            ..Input::default()
        };
        let s = summarize(&input, "2026-12-12", 30);
        assert_eq!(s.payments.captured, 2);
        assert!((s.payments.captured_amount - 1499.75).abs() < 1e-9);
        assert_eq!(s.payments.refunded, 1);
        let rate = s.payments.success_rate.unwrap();
        assert!((rate - 2.0 / 3.0).abs() < 1e-9);
        assert_eq!((s.blocked.enforced, s.blocked.monitored), (3, 1));
        assert_eq!(
            s.blocked.top_rules[0],
            Named {
                name: "login".into(),
                count: 2
            }
        );
        assert_eq!(s.events.total, 3);
        assert_eq!(
            s.events.by_source[0],
            Named {
                name: "crm".into(),
                count: 2
            }
        );
        assert_eq!(s.alerts.len(), 2, "disabled rules are left out");
        assert_eq!((s.alerts[0].id.as_str(), s.alerts[0].matched), ("1", 2));
        assert_eq!(s.alerts[1].matched, 1);
    }

    #[test]
    fn an_empty_window_has_no_rates() {
        let s = summarize(&Input::default(), "2026-12-12", 7);
        assert_eq!(s.telemetry.total, 0);
        assert_eq!(s.telemetry.errors.ratio, None);
        assert_eq!(s.payments.success_rate, None);
        assert!(s.alerts.is_empty());
    }
}
