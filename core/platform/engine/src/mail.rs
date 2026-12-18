//! Email from a portal (README "Mail and mentions"). A portal never sends mail itself: it writes a record of its
//! outbox module (CRM's `broadcast-messages`), which Communications turns into a message and Integrations delivers
//! on the organization's email connection — the path every portal email takes. The extension names that module
//! and its fields once ([`MailOutbox`]); [`Mailer::send`] then writes one email, and [`Mailer::notify_mentions`]
//! emails the colleagues newly @mentioned in a note.
//!
//! ```ignore
//! fn mail_outbox(&self) -> Option<MailOutbox> {
//!     Some(MailOutbox::new("broadcast-messages", "recipient", "subject", "body")
//!         .set("channel", "email").set("status", "queued"))
//! }
//! records.mail().notify_mentions(&org, &Mention { by: &user, before: Some(&old_html), after: &new_html,
//!     about: "Cafe Blue", link: &format!("{}/leads/{id}", portal_url("crm")) }).await;
//! ```

use crate::auth::User;
use crate::def::PortalDef;
use crate::error::{ApiError, ApiResult};
use crate::records::{Actor, RecordView, Records};
use crate::values::is_email;
use serde_json::{Map, Value};
use std::sync::OnceLock;

/// Where the portal's emails go: a module and which of its fields take the address, subject and body, plus
/// fixed values every email gets (`channel`, `status`, `category`).
#[derive(Debug, Clone)]
pub struct MailOutbox {
    module: String,
    to: String,
    subject: String,
    body: String,
    fixed: Map<String, Value>,
}

impl MailOutbox {
    pub fn new(module: &str, to: &str, subject: &str, body: &str) -> Self {
        Self {
            module: module.to_owned(),
            to: to.to_owned(),
            subject: subject.to_owned(),
            body: body.to_owned(),
            fixed: Map::new(),
        }
    }

    /// A value every email record gets.
    pub fn set(mut self, field: &str, value: impl Into<Value>) -> Self {
        self.fixed.insert(field.to_owned(), value.into());
        self
    }

    /// The module and fields exist.
    pub(crate) fn check(&self, def: &PortalDef) -> Result<(), String> {
        let m = def
            .module(&self.module)
            .ok_or_else(|| format!("mail outbox: no module {}", self.module))?;
        for f in [&self.to, &self.subject, &self.body]
            .into_iter()
            .chain(self.fixed.keys())
        {
            if m.field(f).is_none() {
                return Err(format!("mail outbox: {} has no field {f}", self.module));
            }
        }
        Ok(())
    }
}

/// One email.
#[derive(Debug, Clone, PartialEq)]
pub struct Mail {
    pub to: String,
    pub subject: String,
    /// HTML.
    pub body: String,
    /// More values of the outbox record (a link to the lead it is about).
    pub values: Map<String, Value>,
}

impl Mail {
    pub fn new(to: &str, subject: &str, body: &str) -> Self {
        Self {
            to: to.to_owned(),
            subject: subject.to_owned(),
            body: body.to_owned(),
            values: Map::new(),
        }
    }

    /// Another value of the outbox record.
    pub fn value(mut self, field: &str, value: impl Into<Value>) -> Self {
        self.values.insert(field.to_owned(), value.into());
        self
    }
}

/// A note that may @mention colleagues.
#[derive(Debug, Clone, Copy)]
pub struct Mention<'a> {
    /// Who wrote it (never emailed about their own note).
    pub by: &'a User,
    /// The note's HTML before this change (None for a new note): people already mentioned there are not emailed again.
    pub before: Option<&'a str>,
    pub after: &'a str,
    /// What it is about, for the subject: "Asha mentioned you on Cafe Blue".
    pub about: &'a str,
    /// Where to open it.
    pub link: &'a str,
}

/// The portal's mail: `records.mail()`.
pub struct Mailer<'a> {
    records: &'a Records,
}

impl Records {
    /// Email through the portal's outbox module.
    pub fn mail(&self) -> Mailer<'_> {
        Mailer { records: self }
    }
}

impl Mailer<'_> {
    fn outbox(&self) -> ApiResult<&MailOutbox> {
        self.records.hooks.mail.as_ref().ok_or_else(|| {
            ApiError::internal(&"this portal has no mail outbox (Extension::mail_outbox)")
        })
    }

    /// Writes one email into the outbox module (as `actor`); Communications sends it.
    pub async fn send(&self, org: &str, mail: Mail, actor: &Actor) -> ApiResult<RecordView> {
        let outbox = self.outbox()?;
        if !is_email(mail.to.trim()) {
            return Err(ApiError::bad_request(format!(
                "{} is not an email address.",
                mail.to
            )));
        }
        let mut values = outbox.fixed.clone();
        values.extend(mail.values);
        values.insert(
            outbox.to.clone(),
            Value::String(mail.to.trim().to_lowercase()),
        );
        values.insert(
            outbox.subject.clone(),
            Value::String(mail.subject.chars().take(300).collect()),
        );
        values.insert(outbox.body.clone(), Value::String(mail.body));
        self.records
            .create(org, &outbox.module, &values, None, actor)
            .await
    }

    /// Emails the colleagues mentioned in `m.after` who were not in `m.before`, except its author: one email each.
    /// Best effort: a failure is logged and the others still go. Returns who was emailed.
    pub async fn notify_mentions(&self, org: &str, m: &Mention<'_>) -> Vec<String> {
        let before = m.before.map(mentions_in).unwrap_or_default();
        let fresh: Vec<String> = mentions_in(m.after)
            .into_iter()
            .filter(|e| !before.contains(e) && *e != m.by.email)
            .collect();
        let mut sent = Vec::new();
        if fresh.is_empty() {
            return sent;
        }
        let author = if m.by.name.trim().is_empty() {
            m.by.email.clone()
        } else {
            m.by.name.clone()
        };
        let excerpt = escape(&truncate(&plain_text(m.after), 500));
        let subject = format!("{author} mentioned you on {}", m.about);
        let body = format!(
            "<p>{} mentioned you on <a href=\"{}\">{}</a>:</p><blockquote>{excerpt}</blockquote><p><a href=\"{}\">Open it</a></p>",
            escape(&author),
            escape(m.link),
            escape(m.about),
            escape(m.link)
        );
        let actor = Actor::person(&m.by.email);
        for email in fresh {
            match self.records.staff().is_staff(org, &email).await {
                Ok(true) => {}
                Ok(false) => continue,
                Err(e) => {
                    tracing::warn!(error = %e.message, "checking a mentioned colleague failed");
                    continue;
                }
            }
            match self
                .send(org, Mail::new(&email, &subject, &body), &actor)
                .await
            {
                Ok(_) => sent.push(email),
                Err(e) => tracing::warn!(error = %e.message, to = %email, "a mention email failed"),
            }
        }
        sent
    }
}

fn mention_tag() -> &'static regex::Regex {
    static RE: OnceLock<regex::Regex> = OnceLock::new();
    RE.get_or_init(|| regex::Regex::new(r"(?i)<span\b[^>]*>").expect("span pattern"))
}

fn attr(tag: &str, name: &str) -> Option<String> {
    let re = regex::Regex::new(&format!(r#"(?i)\b{name}\s*=\s*("([^"]*)"|'([^']*)')"#)).ok()?;
    let c = re.captures(tag)?;
    c.get(2).or_else(|| c.get(3)).map(|m| m.as_str().to_owned())
}

/// The emails mentioned in rich text: `<span data-type="mention" data-id="a@x.com">` (the editor's mention
/// markup), lowercased, without repeats, in order.
pub fn mentions_in(html: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for tag in mention_tag().find_iter(html) {
        let tag = tag.as_str();
        if attr(tag, "data-type").as_deref() != Some("mention") {
            continue;
        }
        let Some(id) = attr(tag, "data-id").map(|i| i.trim().to_lowercase()) else {
            continue;
        };
        if is_email(&id) && !out.contains(&id) {
            out.push(id);
        }
    }
    out
}

/// The text of rich text: tags dropped, common entities decoded, whitespace collapsed.
pub fn plain_text(html: &str) -> String {
    static TAG: OnceLock<regex::Regex> = OnceLock::new();
    let tag = TAG.get_or_init(|| regex::Regex::new(r"<[^>]*>").expect("tag pattern"));
    let text = tag.replace_all(html, " ");
    let text = text
        .replace("&nbsp;", " ")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&amp;", "&");
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn truncate(s: &str, n: usize) -> String {
    if s.chars().count() <= n {
        s.to_owned()
    } else {
        let mut t: String = s.chars().take(n).collect();
        t.push('…');
        t
    }
}

/// The one thing to do next in an email: a button, and its address in words for programs that show no button.
#[must_use]
pub fn button(label: &str, url: &str) -> String {
    format!(
        "<p style=\"margin:20px 0\"><a href=\"{0}\" style=\"display:inline-block;padding:12px 20px;background:#1f2933;color:#ffffff;text-decoration:none;border-radius:6px\">{1}</a></p>\
         <p style=\"margin:0;font-size:12px;color:#52606d\">If the button does not work, open {0}</p>",
        escape(url),
        escape(label)
    )
}

/// Text safe inside HTML.
pub fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_mentions() {
        let html = r#"<p>Hi <span class="mention" data-type="mention" data-id="Asha@X.io" data-label="Asha">@Asha</span>
            and <span data-id='ravi@x.io' data-type='mention'>@Ravi</span>, again
            <span data-type="mention" data-id="asha@x.io">@Asha</span> <span data-id="b@x.io">not a mention</span>
            <span data-type="mention" data-id="not-an-email">x</span></p>"#;
        assert_eq!(mentions_in(html), vec!["asha@x.io", "ravi@x.io"]);
        assert!(mentions_in("plain").is_empty());
    }

    #[test]
    fn makes_text_and_escapes() {
        assert_eq!(plain_text("<p>A &amp; B</p><p>c&nbsp;d</p>"), "A & B c d");
        assert_eq!(
            escape("<a href=\"x\">'"),
            "&lt;a href=&quot;x&quot;&gt;&#39;"
        );
        assert_eq!(truncate("abcdef", 3), "abc…");
    }
}
