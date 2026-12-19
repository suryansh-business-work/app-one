//! What goes out without a person: which comments and messages get an answer, and the limits every automatic answer
//! passes right before it leaves. Everything is off until the organization switches it on.

use super::accounts::{self, Account};
use super::chats::{self, Chat, Message};
use super::comments::{self, Comment};
use super::queue::{self, Action};
use super::rules::{self, Rule};
use super::{DAY, HOUR};
use crate::common::{Viewer, fields, keep_settings, settings};
use crate::sequences::in_quiet_hours;
use crate::store::{self, Row, key};
use crate::util::{flag, now_ms, text};
use mongodb::bson::doc;
use portal_engine::error::ApiResult;
use portal_engine::mcp::schemars::JsonSchema;
use portal_engine::records::Records;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

const KIND: &str = "social";

/// How much the portal does by itself with comments and direct messages.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct Automation {
    /// AI reads every new comment: sentiment, urgency, whether it looks like a lead, and a suggested answer.
    pub read: bool,
    /// AI answers comments (this reads them too).
    pub answer: bool,
    /// The keyword rules work.
    pub rules: bool,
    /// The accounts automatic answers are for, by connection.
    pub accounts: Vec<String>,
    /// AI's answers wait for a person's yes.
    pub approve: bool,
    /// Which comments AI answers: positive, neutral, negative.
    pub sentiments: Vec<String>,
    /// What AI flags as abuse or spam is hidden at the network.
    pub hide: bool,
    /// Automatic answers per account in 24 hours.
    pub daily: i64,
    /// Hours before the same person gets another automatic answer.
    pub gap: i64,
    /// Comments older than this many hours get none.
    pub max_age: i64,
    /// Minutes to wait before an automatic answer.
    pub delay: i64,
    pub quiet_on: bool,
    /// Hours (0 to 23) on the organization's clock.
    pub quiet_from: u32,
    pub quiet_to: u32,
    /// Minutes ahead of UTC.
    pub offset: i64,
    /// A comment or message with one of these words is left to people.
    pub hold: Vec<String>,
    /// What AI should keep to in its answers.
    pub guidelines: String,
    /// A person who writes one of these words gets no automatic message any more.
    pub stop: Vec<String>,
    /// People may answer a direct message between one and seven days after it came; Meta wants its Human Agent
    /// permission for that.
    pub late: bool,
    /// When automatic answers were switched on; what came before gets none.
    pub since: i64,
    pub version: i64,
}

impl Default for Automation {
    fn default() -> Self {
        let words = |w: &[&str]| w.iter().map(|w| (*w).to_owned()).collect();
        Self {
            read: false,
            answer: false,
            rules: false,
            accounts: Vec::new(),
            approve: true,
            sentiments: words(&["positive"]),
            hide: false,
            daily: 50,
            gap: 24,
            max_age: 24,
            delay: 2,
            quiet_on: true,
            quiet_from: 21,
            quiet_to: 9,
            offset: 330,
            hold: words(&["refund", "payment", "police", "legal", "accident", "injury"]),
            guidelines: String::new(),
            stop: words(&["stop", "unsubscribe"]),
            late: false,
            since: 0,
            version: 0,
        }
    }
}

impl Automation {
    pub fn on(&self) -> bool {
        self.answer || self.rules
    }

    fn problems(&self) -> Vec<(&'static str, &'static str)> {
        let mut out = Vec::new();
        let mut check = |bad: bool, field, why| {
            if bad {
                out.push((field, why));
            }
        };
        check(
            self.on() && self.accounts.is_empty(),
            "accounts",
            "Pick the accounts automatic answers are for",
        );
        check(
            self.answer && self.sentiments.is_empty(),
            "sentiments",
            "Pick which comments AI answers",
        );
        let known = |s: &String| ["positive", "neutral", "negative"].contains(&s.as_str());
        check(
            !self.sentiments.iter().all(known),
            "sentiments",
            "Pick positive, neutral or negative",
        );
        check(
            !(1..=500).contains(&self.daily),
            "daily",
            "Allow 1 to 500 answers a day",
        );
        check(!(1..=168).contains(&self.gap), "gap", "Wait 1 to 168 hours");
        check(
            !(1..=168).contains(&self.max_age),
            "maxAge",
            "Pick 1 to 168 hours",
        );
        check(
            !(0..=240).contains(&self.delay),
            "delay",
            "Wait 0 to 240 minutes",
        );
        check(
            self.quiet_from > 23,
            "quietFrom",
            "Pick an hour from 0 to 23",
        );
        check(self.quiet_to > 23, "quietTo", "Pick an hour from 0 to 23");
        check(
            !(-840..=840).contains(&self.offset),
            "offset",
            "Pick a clock from UTC-14 to UTC+14",
        );
        let long = |w: &[String]| w.len() > 40 || w.iter().any(|w| w.chars().count() > 40);
        check(
            long(&self.hold),
            "hold",
            "Use at most 40 words of 40 characters",
        );
        check(
            long(&self.stop),
            "stop",
            "Use at most 40 words of 40 characters",
        );
        check(
            self.guidelines.chars().count() > 2000,
            "guidelines",
            "Use at most 2,000 characters",
        );
        out
    }
}

pub async fn load(records: &Records, org: &str) -> ApiResult<Automation> {
    settings(records, org, KIND).await
}

pub async fn store(
    records: &Records,
    org: &str,
    mut s: Automation,
    by: &str,
) -> ApiResult<Automation> {
    let was = load(records, org).await?;
    if s.version != was.version {
        return Err(crate::common::conflict(
            "Somebody else changed these settings a moment ago. Reload the page and try again.",
        ));
    }
    for list in [&mut s.hold, &mut s.stop, &mut s.accounts] {
        *list = list
            .iter()
            .map(|w| w.trim().to_owned())
            .filter(|w| !w.is_empty())
            .collect();
        list.sort();
        list.dedup();
    }
    s.guidelines = s.guidelines.trim().to_owned();
    let problems = s.problems();
    if !problems.is_empty() {
        return Err(fields(&problems));
    }
    let known = accounts::all(records, org).await?;
    let there = |c: &String| known.iter().any(|a| a.data.connection == *c);
    if !s.accounts.iter().all(there) {
        return Err(fields(&[(
            "accounts",
            "One of these accounts is not connected any more",
        )]));
    }
    s.version = was.version + 1;
    // A pause starts anew: what came while it was off is not answered afterwards.
    s.since = match (was.on(), s.on()) {
        (true, true) => was.since,
        (false, true) => now_ms(),
        _ => 0,
    };
    keep_settings(records, org, KIND, &s, by).await?;
    Ok(s)
}

#[derive(Debug, PartialEq, Eq)]
pub enum Verdict {
    Go,
    /// Not now: quiet hours.
    Wait,
    Skip(&'static str),
}

/// May this automatic answer leave now? Asked right before it does, whatever was true when it was chosen.
pub async fn check(
    records: &Records,
    org: &str,
    s: &Automation,
    a: &Action,
    now: i64,
) -> ApiResult<Verdict> {
    let skip = |why| Ok(Verdict::Skip(why));
    let on = if a.source == "ai" { s.answer } else { s.rules };
    if !on || !s.accounts.contains(&a.connection) {
        return skip("Automatic answers were switched off.");
    }
    let account = store::seek::<Account>(records, org, &key(org, &a.connection)).await?;
    if !account.is_some_and(|x| x.data.ready(&a.kind)) {
        return skip("The account may not do this at the moment.");
    }
    if a.about_at < now - s.max_age * HOUR {
        return skip("It is too old for an automatic answer by now.");
    }
    if a.chat.is_empty() {
        if !comments::waits(records, org, &a.item).await? {
            return skip("Somebody took care of it.");
        }
    } else {
        let chat = store::get::<Chat>(records, org, &a.chat).await?.data;
        if chat.stopped {
            return skip("This person wants no automatic messages.");
        }
        if chat.last_out > a.about_at {
            return skip("Somebody took care of it.");
        }
        if chats::window(chat.last_in, now, false) != "open" {
            return skip("The network takes no answer after 24 hours.");
        }
    }
    let auto = |from: i64| {
        doc! { "data.source": { "$ne": "person" }, "data.connection": &a.connection, "data.sent": { "$gt": from } }
    };
    if store::count::<Action>(records, org, auto(now - DAY)).await? >= s.daily {
        return skip("The day's limit of automatic answers was reached.");
    }
    if a.kind == "hide" {
        return Ok(Verdict::Go);
    }
    if a.person.is_empty() {
        return skip("The network does not say who wrote it.");
    }
    let mut same = auto(now - s.gap * HOUR);
    same.insert("data.person", &a.person);
    same.insert("data.kind", doc! { "$ne": "hide" });
    if store::count::<Action>(records, org, same).await? > 0 {
        return skip("This person got an automatic answer not long ago.");
    }
    if s.quiet_on && in_quiet_hours(now, s.quiet_from, s.quiet_to, s.offset) {
        return Ok(Verdict::Wait);
    }
    Ok(Verdict::Go)
}

/// Something a person should read before it goes out: an address, a number, or a gap nobody filled in.
fn risky(text: &str) -> bool {
    let t = text.to_lowercase();
    let mut digits = 0;
    for c in t.chars() {
        if c.is_ascii_digit() {
            digits += 1;
        } else if !matches!(c, ' ' | '-' | '+' | '(' | ')') {
            digits = 0;
        }
        if digits >= 7 {
            return true;
        }
    }
    ["http", "www.", "@", "{", "["]
        .iter()
        .any(|x| t.contains(x))
}

/// What AI wants to say to a comment it read; or why a person has to.
async fn from_ai(
    records: &Records,
    org: &str,
    s: &Automation,
    c: &Comment,
) -> ApiResult<Result<Action, String>> {
    let leave = |why: &str| Ok(Err(why.to_owned()));
    let Ok(item) = crate::common::live(records, org, "inbox", &c.item).await else {
        return leave("Somebody deleted it here.");
    };
    let v = &item.values;
    let mut a = if flag(v, "flagged") == Some(true) {
        if !s.hide {
            return leave("It was flagged.");
        }
        comments::action(c, "hide", "")
    } else {
        let mood = text(v, "sentiment").unwrap_or_default();
        if !s.sentiments.contains(&mood) {
            return leave("AI does not answer comments like this one.");
        }
        let words = text(v, "suggestion").unwrap_or_default();
        if crate::api_social::check_reply(&c.network, &words).is_err() {
            return leave("AI had no answer for it.");
        }
        comments::action(c, "reply", &words)
    };
    a.source = "ai".into();
    a.state = if s.approve || risky(&a.text) {
        "waiting"
    } else {
        "scheduled"
    }
    .into();
    Ok(Ok(a))
}

/// Looks at everything new once and decides who answers it: a rule, AI or a person.
pub async fn choose(records: &Records, org: &str, s: &Automation, now: i64) -> ApiResult<()> {
    if !s.on() {
        return Ok(());
    }
    let rules = if s.rules {
        rules::active(records, org).await?
    } else {
        Vec::new()
    };
    let from = s.since.max(now - s.max_age * HOUR);
    let fresh = doc! { "data.decided": null, "data.connection": { "$in": &s.accounts }, "data.at": { "$gte": from } };
    let first = doc! { "data.at": 1, "_id": 1 };
    for c in store::some::<Comment>(records, org, fresh.clone(), first.clone(), 0, 200).await? {
        let Some(said) = comment(records, org, s, &rules, &c.data, now).await? else {
            continue;
        };
        store::change::<Comment>(records, org, &c.id, |d| d.decided = Some(said.clone())).await?;
    }
    for m in store::some::<Message>(records, org, fresh, first, 0, 200).await? {
        let said = message(records, org, s, &rules, &m.data, now).await?;
        store::change::<Message>(records, org, &m.id, |d| d.decided = Some(said.clone())).await?;
    }
    Ok(())
}

/// `None`: AI has to read it first.
async fn comment(
    records: &Records,
    org: &str,
    s: &Automation,
    rules: &[Row<Rule>],
    c: &Comment,
    now: i64,
) -> ApiResult<Option<String>> {
    let leave = |why: &str| Ok(Some(why.to_owned()));
    if !comments::waits(records, org, &c.item).await? {
        return leave("Somebody took care of it.");
    }
    if let Some(word) = rules::found(&s.hold, &c.text) {
        return Ok(Some(format!("Left to people: it says “{word}”.")));
    }
    let rule = rules
        .iter()
        .find(|r| r.data.fits("comment", &c.connection, &c.text));
    let a = if let Some(r) = rule {
        let kind = if r.data.action == "reply" {
            "reply"
        } else {
            "private-reply"
        };
        let who = [("name", c.name.as_str()), ("handle", c.author.as_str())];
        let mut a = comments::action(c, kind, "");
        if let Err(why) = rules::answer(records, r, &who, &mut a).await? {
            return Ok(Some(why));
        }
        a
    } else if !s.answer {
        return leave("No rule fits.");
    } else if c.read.is_none() && c.tries < super::triage::TRIES {
        return Ok(None);
    } else {
        match from_ai(records, org, s, c).await? {
            Ok(a) => a,
            Err(why) => return Ok(Some(why)),
        }
    };
    plan(records, org, s, a, now).await?;
    leave("answer")
}

async fn message(
    records: &Records,
    org: &str,
    s: &Automation,
    rules: &[Row<Rule>],
    m: &Message,
    now: i64,
) -> ApiResult<String> {
    let leave = |why: &str| Ok(why.to_owned());
    if m.out {
        return leave("It is ours.");
    }
    if let Some(word) = rules::found(&s.hold, &m.text) {
        return Ok(format!("Left to people: it says “{word}”."));
    }
    let chat = store::get::<Chat>(records, org, &m.chat).await?;
    let fits = |trigger: &str| {
        rules
            .iter()
            .find(|r| r.data.fits(trigger, &m.connection, &m.text))
    };
    let rule = fits("message").or_else(|| fits("welcome").filter(|_| m.first));
    let Some(r) = rule else {
        return leave("No rule fits.");
    };
    let mut a = chats::action(&chat, "");
    a.target.clone_from(&m.message);
    a.about.clone_from(&m.text);
    a.about_at = m.at;
    let who = chat.data.who();
    if let Err(why) = rules::answer(records, r, &who, &mut a).await? {
        return Ok(why);
    }
    plan(records, org, s, a, now).await?;
    leave("answer")
}

async fn plan(
    records: &Records,
    org: &str,
    s: &Automation,
    mut a: Action,
    now: i64,
) -> ApiResult<()> {
    a.due = now + s.delay * 60_000;
    queue::plan(records, org, a).await
}

/// The settings page: what is set, who may change it, and how reading goes.
pub async fn view(records: &Records, org: &str, who: &Viewer) -> ApiResult<Value> {
    Ok(json!({
        "settings": load(records, org).await?, "accounts": accounts::list(records, org).await?,
        "canManage": who.manager, "reading": super::triage::state(records, org).await?,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_what_a_person_should_read_first() {
        for bad in [
            "See https://x.test",
            "Write to a@b.test",
            "Call +91 98765 43210",
            "It costs {price}",
            "Hi [name]",
        ] {
            assert!(risky(bad), "{bad}");
        }
        assert!(!risky("Thank you, see you on 24 March at 18:30!"));
    }

    #[test]
    fn checks_the_settings() {
        assert!(Automation::default().problems().is_empty());
        let bad = Automation {
            answer: true,
            sentiments: vec!["odd".into()],
            daily: 0,
            gap: 0,
            max_age: 999,
            delay: -1,
            quiet_from: 24,
            quiet_to: 24,
            offset: 900,
            hold: vec!["x".repeat(41)],
            stop: vec!["x".into(); 41],
            guidelines: "x".repeat(2001),
            ..Automation::default()
        };
        let names: Vec<&str> = bad.problems().iter().map(|p| p.0).collect();
        assert_eq!(
            names,
            [
                "accounts",
                "sentiments",
                "daily",
                "gap",
                "maxAge",
                "delay",
                "quietFrom",
                "quietTo",
                "offset",
                "hold",
                "stop",
                "guidelines"
            ]
        );
    }
}
