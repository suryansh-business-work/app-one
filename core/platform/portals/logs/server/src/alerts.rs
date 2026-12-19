//! Alert rules that tell somebody. Once a minute every enabled rule counts what it watches over its last minutes: events
//! of any portal, logs apps sent, one kind of error, new kinds of errors, or messages that failed. Too many, or many more than usual, raise an alert
//! (`alert-messages`, whose event the Communications portal sends on), and the rule stays quiet for a while.

use crate::find::{self, LOGS, MESSAGES, within};
use crate::groups;
use crate::monitor::topic_matches;
use futures::TryStreamExt;
use mongodb::bson::{Bson, DateTime, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::events::AUDIT;
use portal_engine::extension::{Draft, WriteKind};
use portal_engine::records::{Actor, RecordView, Records};
use portal_engine::schedule;
use portal_engine::values::{FieldErrors, is_email};
use serde_json::{Map, Value, json};
use std::collections::HashMap;

pub const RULES: &str = "alert-rules";
pub const RAISED: &str = "alert-messages";
const STATE: &str = "logs_alert_state";
/// Periods before this one that say what is usual.
const BEFORE: i64 = 24;
/// A rise of fewer than this is noise, whatever the percentage.
const FEW: u64 = 5;
const MINUTE: i64 = 60_000;

/// A rule as it is checked. Rules from before they could watch logs count events, once, over five minutes.
#[derive(Debug, Clone)]
pub struct Rule {
    pub id: String,
    pub name: String,
    pub watch: String,
    pub pattern: String,
    pub severity: String,
    pub enabled: bool,
    pub level: String,
    pub environment: String,
    pub app: String,
    rise: bool,
    threshold: f64,
    minutes: i64,
    quiet: i64,
    channel: String,
    recipient: String,
}

impl Rule {
    pub fn of(r: &RecordView) -> Self {
        let word = |k: &str, otherwise: &str| {
            r.values
                .get(k)
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .unwrap_or(otherwise)
                .to_owned()
        };
        Self {
            id: r.id.clone(),
            name: word("name", ""),
            watch: word("watch", "events"),
            pattern: word("pattern", ""),
            severity: word("severity", "info"),
            enabled: r.values.get("enabled").and_then(Value::as_bool) == Some(true),
            level: word("level", "error"),
            environment: word("environment", ""),
            app: word("app", ""),
            rise: word("when", "count") == "rise",
            threshold: r
                .values
                .get("threshold")
                .and_then(Value::as_f64)
                .unwrap_or(1.0),
            minutes: word("minutes", "5").parse().unwrap_or(5),
            quiet: word("quiet", "60").parse().unwrap_or(60),
            channel: word("channel", "email"),
            recipient: word("recipient", ""),
        }
    }

    /// A rule that watches nothing yet, for the tests of what uses rules.
    #[cfg(test)]
    pub fn blank(id: &str) -> Self {
        let row = doc! { "_id": id, "values": { "name": format!("Rule {id}"), "severity": "warning", "enabled": true } };
        Self::of(&RecordView::from_doc(&row))
    }

    /// Is this too many, when `usual` is what a period normally has?
    fn too_many(&self, count: u64, usual: f64) -> bool {
        #[allow(clippy::cast_precision_loss)]
        let n = count as f64;
        if self.rise {
            count >= FEW && n > usual * (1.0 + self.threshold / 100.0)
        } else {
            n >= self.threshold
        }
    }

    /// The app and environment it watches, in words.
    fn place(&self) -> String {
        let part = |word: &str, value: &str| {
            if value.is_empty() {
                String::new()
            } else {
                format!(" {word} {value}")
            }
        };
        part("of", &self.app) + &part("in", &self.environment)
    }

    /// The logs it watches: of one level, and of its app and environment when it names them.
    fn logs(&self, org: &str, level: &str, from: i64, to: i64) -> Document {
        let mut found = within("occurredAt", Some(from), Some(to));
        found.insert("orgId", org);
        for (key, value) in [
            ("level", level),
            ("environment", &self.environment),
            ("app", &self.app),
        ] {
            if !value.is_empty() {
                found.insert(format!("values.{key}"), value);
            }
        }
        found
    }

    /// What it counts, in words.
    fn what(&self) -> String {
        match self.watch.as_str() {
            "logs" => {
                let kind = if self.level == "warn" {
                    "warnings"
                } else {
                    "errors"
                };
                format!("{kind}{}", self.place())
            }
            "groups" => format!("errors of one kind{}", self.place()),
            "new-errors" => format!("new kinds of errors{}", self.place()),
            "messages" => "messages that failed".into(),
            _ => format!("events like {}", self.pattern),
        }
    }
}

pub async fn rules(records: &Records, org: &str) -> ApiResult<Vec<Rule>> {
    let all = records.all(org, RULES, &Map::new()).await?;
    Ok(all.iter().map(Rule::of).collect())
}

/// How often it happened from `from` until `to`.
async fn count(records: &Records, org: &str, rule: &Rule, from: i64, to: i64) -> ApiResult<u64> {
    let span = doc! { "$gt": DateTime::from_millis(from), "$lte": DateTime::from_millis(to) };
    match rule.watch.as_str() {
        "logs" => {
            let found = rule.logs(org, &rule.level, from, to);
            Ok(records.coll(LOGS).count_documents(found).await?)
        }
        "new-errors" => groups::fresh(records, org, (&rule.app, &rule.environment), from, to).await,
        "messages" => {
            let failed = doc! { "orgId": org, "updatedAt": span, "values.status": { "$in": ["failed", "bounced"] } };
            Ok(records.coll(MESSAGES).count_documents(failed).await?)
        }
        _ => {
            let kinds: Vec<Document> = records
                .db
                .collection::<Document>(AUDIT)
                .aggregate([
                    doc! { "$match": { "orgId": org, "occurredAt": span } },
                    doc! { "$group": { "_id": "$type", "count": { "$sum": 1 } } },
                ])
                .await?
                .try_collect()
                .await?;
            // An alert is an event too: a rule for every event must not answer itself.
            let own = format!("logs.{RAISED}.");
            #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
            Ok(kinds
                .iter()
                .filter(|k| {
                    let kind = k.get_str("_id").unwrap_or_default();
                    !kind.starts_with(&own) && topic_matches(&rule.pattern, kind)
                })
                .map(|k| find::number(k, "count") as u64)
                .sum())
        }
    }
}

/// The kind of error that happened most from `from` until `to`, and how often.
async fn loudest(
    records: &Records,
    org: &str,
    rule: &Rule,
    from: i64,
    to: i64,
) -> ApiResult<Option<(String, u64)>> {
    let mut found = rule.logs(org, "error", from, to);
    let quiet = groups::ignored(records, org).await?;
    found.insert("values.group", doc! { "$nin": quiet, "$type": "string" });
    let rows: Vec<Document> = records
        .coll(LOGS)
        .aggregate([
            doc! { "$match": found },
            doc! { "$group": { "_id": "$values.group", "count": { "$sum": 1 } } },
            doc! { "$sort": { "count": -1, "_id": 1 } },
            doc! { "$limit": 1 },
        ])
        .await?
        .try_collect()
        .await?;
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    Ok(rows.first().and_then(|r| {
        let group = r.get_str("_id").ok()?.to_owned();
        Some((group, find::number(r, "count") as u64))
    }))
}

/// How often one kind of error happened from `from` until `to`.
async fn of_group(
    records: &Records,
    org: &str,
    rule: &Rule,
    group: &str,
    (from, to): (i64, i64),
) -> ApiResult<u64> {
    let mut found = rule.logs(org, "error", from, to);
    found.insert("values.group", group);
    Ok(records.coll(LOGS).count_documents(found).await?)
}

/// What a rule sees at `now`.
pub struct Reading {
    count: u64,
    usual: f64,
    /// The kind of error it is about, for a rule that watches each on its own.
    group: Option<String>,
    /// When it last raised an alert.
    raised: Option<i64>,
    quiet: bool,
}

async fn read(
    records: &Records,
    org: &str,
    rule: &Rule,
    raised: Option<i64>,
    now: i64,
) -> ApiResult<Reading> {
    let period = rule.minutes * MINUTE;
    let start = (now - period).max(raised.unwrap_or(0));
    let (group, count) = if rule.watch == "groups" {
        let most = loudest(records, org, rule, start, now).await?;
        most.map_or((None, 0), |(group, n)| (Some(group), n))
    } else {
        (None, count(records, org, rule, start, now).await?)
    };
    let first = now - period;
    let span = (first - BEFORE * period, first);
    let before = match &group {
        _ if !rule.rise => 0,
        Some(group) => of_group(records, org, rule, group, span).await?,
        None => self::count(records, org, rule, span.0, span.1).await?,
    };
    #[allow(clippy::cast_precision_loss)]
    let usual = before as f64 / BEFORE as f64;
    Ok(Reading {
        count,
        usual,
        group,
        raised,
        quiet: raised.is_some_and(|at| now < at + rule.quiet * MINUTE),
    })
}

async fn last_raised(records: &Records, org: &str) -> ApiResult<HashMap<String, i64>> {
    let rows: Vec<Document> = records
        .db
        .collection::<Document>(STATE)
        .find(doc! { "org": org })
        .await?
        .try_collect()
        .await?;
    Ok(rows
        .iter()
        .filter_map(|r| {
            let at = r.get_datetime("at").ok()?.timestamp_millis();
            Some((r.get_str("_id").ok()?.to_owned(), at))
        })
        .collect())
}

fn period(minutes: i64) -> String {
    match minutes {
        60 => "the last hour".into(),
        1440 => "the last day".into(),
        n => format!("the last {n} minutes"),
    }
}

/// Raises the alert: one message for whoever the rule names. Without anyone to tell, it stays here as failed.
async fn raise(
    records: &Records,
    org: &str,
    rule: &Rule,
    subject: &str,
    body: &str,
    figures: (u64, f64),
) -> ApiResult<Vec<RecordView>> {
    let mut to: Vec<&str> = rule
        .recipient
        .split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();
    let nobody = to.is_empty();
    if nobody {
        to.push("");
    }
    let mut made = Vec::new();
    // A message goes to one address, so each has its own row with its own result.
    for (i, address) in to.into_iter().enumerate() {
        let mut values = json!({
            "subject": subject, "body": body, "severity": rule.severity, "rule": rule.id, "channel": rule.channel,
            "to": address, "copy": i > 0, "count": figures.0, "usual": find::cents(figures.1), "status": "queued",
        });
        if nobody {
            values["status"] = json!("failed");
            values["error"] = json!("The rule does not say who to tell.");
        }
        let values = values.as_object().cloned().unwrap_or_default();
        let by = Actor::person("alerts@logs");
        made.push(records.create(org, RAISED, &values, None, &by).await?);
    }
    Ok(made)
}

/// Checks one organization's rules at `now`; how many alerts were raised.
pub async fn check(records: &Records, org: &str, now: i64) -> ApiResult<usize> {
    let raised = last_raised(records, org).await?;
    let mut alerts = 0;
    for rule in rules(records, org).await?.iter().filter(|r| r.enabled) {
        let seen = read(records, org, rule, raised.get(&rule.id).copied(), now).await?;
        if seen.quiet || !rule.too_many(seen.count, seen.usual) {
            continue;
        }
        let at = doc! { "$set": { "org": org, "at": DateTime::from_millis(now) } };
        records
            .db
            .collection::<Document>(STATE)
            .update_one(doc! { "_id": &rule.id }, at)
            .upsert(true)
            .await?;
        let what = rule.what();
        let usual = if rule.rise {
            format!(" Usually there are {}.", find::cents(seen.usual))
        } else {
            String::new()
        };
        let which = match &seen.group {
            Some(group) => format!("\n\n{}", groups::title(records, org, group).await),
            None => String::new(),
        };
        let body = format!(
            "{} {what} in {}.{usual}{which}\n\nOpen the Logs portal to see them.",
            seen.count,
            period(rule.minutes)
        );
        let subject = format!("{}: {} {what}", rule.name, seen.count);
        raise(
            records,
            org,
            rule,
            &subject,
            &body,
            (seen.count, seen.usual),
        )
        .await?;
        alerts += 1;
    }
    Ok(alerts)
}

/// The check of every organization; one that fails does not stop the others.
pub async fn check_all(records: Records) -> Result<(), String> {
    let now = find::now_ms();
    for org in schedule::orgs(&records).await? {
        if let Err(e) = check(&records, &org, now).await {
            tracing::error!(org, error = %e.message, "checking the alert rules failed");
        }
    }
    Ok(())
}

/// Every rule with what it counts right now.
pub async fn now(records: &Records, org: &str) -> ApiResult<Vec<Value>> {
    let (raised, now) = (last_raised(records, org).await?, find::now_ms());
    let mut out = Vec::new();
    for rule in rules(records, org).await? {
        let seen = read(records, org, &rule, raised.get(&rule.id).copied(), now).await?;
        let state = if !rule.enabled {
            "off"
        } else if seen.quiet {
            "quiet"
        } else {
            "watching"
        };
        out.push(json!({
            "id": rule.id, "name": rule.name, "what": rule.what(), "severity": rule.severity, "state": state, "minutes": rule.minutes,
            "rise": rule.rise, "threshold": rule.threshold, "count": seen.count, "usual": rule.rise.then(|| find::cents(seen.usual)),
            "raisedAt": seen.raised.map(find::iso), "channel": rule.channel, "to": rule.recipient,
        }));
    }
    Ok(out)
}

/// Sends a rule's alert once as a test, so its channel and address are known to work before they are needed.
pub async fn test(records: &Records, org: &str, id: &str) -> ApiResult<Value> {
    let Some(rule) = rules(records, org).await?.into_iter().find(|r| r.id == id) else {
        return Err(ApiError::not_found("That alert rule is gone."));
    };
    if rule.recipient.is_empty() {
        let say = "Say who to tell first.".to_owned();
        return Err(ApiError::invalid(FieldErrors::from([(
            "recipient".into(),
            say,
        )])));
    }
    let subject = format!("Test: {}", rule.name);
    let body = format!("This is a test. The rule counts {}.", rule.what());
    let made = raise(records, org, &rule, &subject, &body, (0, 0.0)).await?;
    let to: Vec<&str> = made
        .iter()
        .filter_map(|r| r.values["to"].as_str())
        .collect();
    Ok(json!({ "id": made.first().map(|r| &r.id), "to": to.join(", ") }))
}

/// A rule is saved only when it can work: events need a pattern, and every address has to look like one.
pub fn before_write(draft: &Draft) -> ApiResult<()> {
    if draft.module != RULES || !matches!(draft.kind, WriteKind::Create | WriteKind::Update) {
        return Ok(());
    }
    let mut wrong = FieldErrors::new();
    let mut say = |field: &str, text: &str| {
        wrong.insert(field.to_owned(), text.to_owned());
    };
    if matches!(draft.text("watch"), "" | "events") && draft.text("pattern").trim().is_empty() {
        say("pattern", "Say which events, such as finance.invoices.#.");
    }
    let threshold = draft.values.get("threshold").and_then(Value::as_f64);
    if threshold.is_some_and(|n| n < 1.0) {
        say("threshold", "Use 1 or more.");
    }
    let to = draft.text("recipient").trim();
    if !to.is_empty() {
        let mut each = to.split(',').map(str::trim);
        match draft.text("channel") {
            "" | "email" if !each.all(is_email) => {
                say(
                    "recipient",
                    "Write email addresses, with commas between them.",
                );
            }
            _ => {}
        }
    }
    if wrong.is_empty() {
        Ok(())
    } else {
        Err(ApiError::invalid(wrong))
    }
}

/// How many alerts each rule raised since a day, for the Monitoring page; one to several addresses counts once.
pub async fn raised_since(
    records: &Records,
    org: &str,
    from: i64,
) -> ApiResult<HashMap<String, u64>> {
    let rows: Vec<Document> = records
        .coll(RAISED)
        .aggregate([
            doc! { "$match": { "orgId": org, "deletedAt": Bson::Null, "values.copy": { "$ne": true }, "createdAt": { "$gte": DateTime::from_millis(from) } } },
            doc! { "$group": { "_id": "$values.rule", "count": { "$sum": 1 } } },
        ])
        .await?
        .try_collect()
        .await?;
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    Ok(rows
        .iter()
        .filter_map(|r| {
            Some((
                r.get_str("_id").ok()?.to_owned(),
                find::number(r, "count") as u64,
            ))
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rule(values: Value) -> Rule {
        let mut row = RecordView::from_doc(&doc! { "_id": "r1" });
        row.values = values.as_object().unwrap().clone();
        Rule::of(&row)
    }

    #[test]
    fn an_old_rule_tells_at_the_first_event() {
        let r = rule(json!({ "name": "Deals", "pattern": "crm.deals.*", "enabled": true }));
        assert_eq!((r.watch.as_str(), r.minutes, r.quiet), ("events", 5, 60));
        assert!(r.too_many(1, 0.0) && !r.too_many(0, 0.0));
        assert_eq!(r.what(), "events like crm.deals.*");
    }

    #[test]
    fn a_rise_is_measured_against_the_usual() {
        let r = rule(
            json!({ "watch": "logs", "when": "rise", "threshold": 50, "app": "shop", "environment": "production", "level": "warn" }),
        );
        assert!(r.too_many(16, 10.0));
        assert!(!r.too_many(15, 10.0), "exactly half more is not above it");
        assert!(!r.too_many(4, 0.0), "a few are noise");
        assert!(r.too_many(5, 0.0));
        assert_eq!(r.what(), "warnings of shop in production");
        assert_eq!(
            rule(json!({ "watch": "messages" })).what(),
            "messages that failed"
        );
        assert_eq!(rule(json!({ "watch": "logs" })).what(), "errors");
        assert_eq!(
            rule(json!({ "watch": "groups", "app": "shop" })).what(),
            "errors of one kind of shop"
        );
        assert_eq!(
            rule(json!({ "watch": "new-errors", "environment": "staging" })).what(),
            "new kinds of errors in staging"
        );
        assert_eq!(period(60), "the last hour");
        assert_eq!(period(1440), "the last day");
        assert_eq!(period(15), "the last 15 minutes");
    }
}
