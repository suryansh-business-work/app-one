//! What the website's forms take and send (the one `form-settings` record): the emails a visitor and the team get,
//! whether files may be attached, and whether a small sum is asked. Also the standard texts of the careers emails.

use crate::routes::{internal, view};
use crate::rules::{Errors, text};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::{Actor, Outcome, RecordView, Records};
use portal_engine::values::is_email;
use serde_json::{Map, Value, json};

const MODULE: &str = "form-settings";
const REPLY_SUBJECT: &str = "We have your message";
const REPLY_TEXT: &str =
    "Thank you for writing to us. Your message has arrived and we will answer as soon as we can.";
const WELCOME_SUBJECT: &str = "Welcome to our newsletter";
const WELCOME_TEXT: &str =
    "Thank you for signing up. You will hear from us when there is something worth reading.";
const SUBJECT_MAX: usize = 150;
const TEXT_MAX: usize = 4000;
const ALERTS_MAX: usize = 10;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FormSettings {
    pub alert_emails: Vec<String>,
    pub auto_reply: bool,
    pub reply_subject: String,
    pub reply_text: String,
    pub welcome: bool,
    pub welcome_subject: String,
    pub welcome_text: String,
    pub allow_files: bool,
    pub ask_question: bool,
}

impl FormSettings {
    /// A saved record's values; whatever it leaves out keeps the default.
    pub fn from_values(values: &Map<String, Value>) -> Self {
        let on =
            |key: &str, default: bool| values.get(key).and_then(Value::as_bool).unwrap_or(default);
        let or = |key: &str, default: &str| text(values, key).unwrap_or_else(|| default.to_owned());
        Self {
            alert_emails: emails(values),
            auto_reply: on("autoReply", false),
            reply_subject: or("replySubject", REPLY_SUBJECT),
            reply_text: or("replyText", REPLY_TEXT),
            welcome: on("welcome", true),
            welcome_subject: or("welcomeSubject", WELCOME_SUBJECT),
            welcome_text: or("welcomeText", WELCOME_TEXT),
            allow_files: on("allowFiles", true),
            ask_question: on("askQuestion", false),
        }
    }

    pub fn json(&self) -> Value {
        json!({
            "alertEmails": self.alert_emails, "autoReply": self.auto_reply, "replySubject": self.reply_subject,
            "replyText": self.reply_text, "welcome": self.welcome, "welcomeSubject": self.welcome_subject,
            "welcomeText": self.welcome_text, "allowFiles": self.allow_files, "askQuestion": self.ask_question,
        })
    }
}

fn emails(values: &Map<String, Value>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for e in values
        .get("alertEmails")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
    {
        let e = e.trim().to_lowercase();
        if !e.is_empty() && !out.contains(&e) {
            out.push(e);
        }
    }
    out
}

/// What the settings screen and the tool may save, or what to correct.
fn check(values: &Map<String, Value>) -> Result<(), Errors> {
    let mut e = Errors::new();
    let to = emails(values);
    if let Some(bad) = to.iter().find(|m| !is_email(m)) {
        e.insert("alertEmails".into(), format!("“{bad}” is not an email."));
    } else if to.len() > ALERTS_MAX {
        e.insert(
            "alertEmails".into(),
            format!("At most {ALERTS_MAX} emails."),
        );
    }
    for (key, max) in [
        ("replySubject", SUBJECT_MAX),
        ("welcomeSubject", SUBJECT_MAX),
        ("replyText", TEXT_MAX),
        ("welcomeText", TEXT_MAX),
    ] {
        if text(values, key).is_some_and(|t| t.chars().count() > max) {
            e.insert(key.into(), format!("Use {max} characters or fewer"));
        }
    }
    if e.is_empty() { Ok(()) } else { Err(e) }
}

async fn record(records: &Records, org: &str) -> ApiResult<Option<RecordView>> {
    Ok(records
        .all(org, MODULE, &Map::new())
        .await?
        .into_iter()
        .next())
}

pub async fn load(records: &Records, org: &str) -> ApiResult<FormSettings> {
    let found = record(records, org).await?;
    Ok(FormSettings::from_values(
        &found.map(|r| r.values).unwrap_or_default(),
    ))
}

/// The settings as the screen shows them, with the version a save names.
pub async fn read(records: &Records, org: &str) -> ApiResult<Value> {
    let found = record(records, org).await?;
    let version = found.as_ref().map(|r| r.version);
    let settings = FormSettings::from_values(&found.map(|r| r.values).unwrap_or_default());
    Ok(json!({ "settings": settings.json(), "version": version }))
}

/// Saves what `set` names over the settings; `version` (of the last read) refuses a save over someone else's.
pub async fn save(
    records: &Records,
    org: &str,
    set: &Map<String, Value>,
    version: Option<i64>,
    by: &str,
) -> ApiResult<Value> {
    check(set).map_err(ApiError::invalid)?;
    let found = record(records, org).await?;
    let mut values = found.as_ref().map(|r| r.values.clone()).unwrap_or_default();
    values.extend(set.clone());
    values.insert("alertEmails".into(), json!(emails(&values)));
    values.insert("name".into(), json!("default"));
    let actor = Actor::person(by);
    match found {
        None => {
            records.create(org, MODULE, &values, None, &actor).await?;
        }
        Some(r) => {
            let version = version.unwrap_or(r.version);
            match records
                .update(org, MODULE, &r.id, &values, version, &actor)
                .await?
            {
                Outcome::Done(_) => {}
                Outcome::Conflict(c) => return Err(ApiError::conflict(view(&c))),
                Outcome::NotFound => {
                    return Err(internal(&mongodb::error::Error::custom(
                        "the form settings are gone",
                    )));
                }
            }
        }
    }
    read(records, org).await
}

/// A name as an email may greet it. Public forms take any text, so one that holds an address greets nobody: an email
/// from the organization must never carry a stranger's link.
pub fn greeting(name: &str) -> String {
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
    let plain = name.chars().count() <= 60
        && !name.contains(['/', '\\', '@', '<', '>', ':'])
        && !name.to_lowercase().contains("www.")
        && !name
            .split(' ')
            .any(|w| w.trim_end_matches('.').contains('.') && w.len() > 4);
    if plain { name } else { String::new() }
}

/// The paragraphs of a text someone wrote for an email, `{name}` filled in.
pub fn paragraphs(body: &str, name: &str) -> Vec<String> {
    body.replace("\r\n", "\n")
        .replace("{name}", &greeting(name))
        .split("\n\n")
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .map(str::to_owned)
        .collect()
}

/// What an applicant reads when HR adds no words of its own.
pub fn status_text(status: &str, role: &str) -> String {
    match status {
        "shortlisted" => format!(
            "Good news: we would like to take your application for {role} further. We will contact you about the next step."
        ),
        "hired" => format!(
            "We are happy to tell you that you have been chosen for {role}. We will contact you about the next steps."
        ),
        "rejected" => format!(
            "Thank you for the time you put into your application for {role}. This time we have decided to go ahead with other candidates."
        ),
        _ => format!("We are looking at your application for {role} again."),
    }
}

/// `text` with every run of spaces and line breaks as one space: a subject or a name is one line.
pub fn one_line(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// How many web addresses a text holds: more than a person would send is a robot.
pub fn links_in(s: &str) -> usize {
    let s = s.to_lowercase();
    s.matches("http://").count() + s.matches("https://").count()
}

#[cfg(test)]
mod unit {
    use super::*;

    #[test]
    fn settings_keep_defaults_and_say_what_is_wrong() {
        let d = FormSettings::from_values(&Map::new());
        assert!(d.welcome && d.allow_files && !d.auto_reply && !d.ask_question);
        assert_eq!(d.reply_subject, REPLY_SUBJECT);
        let v = json!({ "alertEmails": [" A@x.co ", "a@x.co", "", 5], "autoReply": true, "welcomeSubject": " Hi " });
        let s = FormSettings::from_values(v.as_object().unwrap());
        assert_eq!(s.alert_emails, ["a@x.co"]);
        assert_eq!((s.auto_reply, s.welcome_subject.as_str()), (true, "Hi"));
        assert_eq!(s.json()["alertEmails"][0], "a@x.co");
        assert!(check(v.as_object().unwrap()).is_ok());
        let many: Vec<String> = (0..11).map(|n| format!("a{n}@x.co")).collect();
        let long = "x".repeat(151);
        for (bad, field) in [
            (json!({ "alertEmails": ["nope"] }), "alertEmails"),
            (json!({ "alertEmails": many }), "alertEmails"),
            (json!({ "replySubject": long }), "replySubject"),
        ] {
            let e = check(bad.as_object().unwrap()).unwrap_err();
            assert!(e.contains_key(field), "{e:?}");
        }
    }

    #[test]
    fn a_name_with_an_address_greets_nobody() {
        assert_eq!(greeting("  Asha\n Rao "), "Asha Rao");
        assert_eq!(greeting("Dr. J. R. Lee"), "Dr. J. R. Lee");
        for bad in [
            "Win at http://evil.example",
            "www.evil.example",
            "evil.example",
            "a@b.co",
            &"x".repeat(61),
        ] {
            assert_eq!(greeting(bad), "", "{bad}");
        }
        assert_eq!(
            paragraphs("Hi {name},\r\nwelcome.\n\n\n\nBye", "Asha"),
            ["Hi Asha,\nwelcome.", "Bye"]
        );
    }

    #[test]
    fn every_status_has_its_words() {
        for s in ["shortlisted", "hired", "rejected", "new"] {
            assert!(status_text(s, "QA Tester").contains("QA Tester"));
        }
        assert_eq!(one_line(" a\n b\tc "), "a b c");
        assert_eq!(links_in("http://a HTTPS://b x"), 2);
        assert_eq!(text(&Map::new(), "x"), None);
    }
}
