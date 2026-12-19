//! Emails. A portal never sends mail itself: each one is a record of `notices`, which Communications sends and reports
//! back on. No email holds a screenshot, a window title or what somebody did, only hours.

use crate::people::{Grant, Viewer};
use portal_engine::error::ApiResult;
use portal_engine::http::AppState;
use portal_engine::mail::{Mail, MailOutbox, button, escape};
use portal_engine::records::{Actor, Records};
use portal_engine::tenancy;

pub fn outbox() -> MailOutbox {
    MailOutbox::new("notices", "email", "subject", "body")
        .set("status", "queued")
        .set("category", "internal")
}

/// One letter in plain text; `table` is HTML of this file's own making.
#[derive(Default)]
pub struct Letter {
    pub kind: &'static str,
    pub to: String,
    pub name: String,
    pub subject: String,
    pub lines: Vec<String>,
    pub table: String,
    pub button: Option<(&'static str, String)>,
}

/// Minutes as people say them: `7 h 05 min`.
pub fn spell(minutes: i64) -> String {
    match (minutes / 60, minutes % 60) {
        (0, m) => format!("{m} min"),
        (h, 0) => format!("{h} h"),
        (h, m) => format!("{h} h {m:02} min"),
    }
}

fn paragraph(text: &str) -> String {
    format!("<p style=\"margin:0 0 12px\">{}</p>", escape(text))
}

/// Rows under their titles, the first column on the left and the others on the right.
pub fn table(titles: &[&str], rows: &[Vec<String>]) -> String {
    let cell = |tag: &str, i: usize, t: &str| {
        let side = if i == 0 { "left" } else { "right" };
        format!(
            "<{tag} style=\"text-align:{side};padding:6px 10px;border-bottom:1px solid #e4e7eb\">{}</{tag}>",
            escape(t)
        )
    };
    let line = |tag: &str, cells: Vec<&str>| {
        let cells: String = cells
            .into_iter()
            .enumerate()
            .map(|(i, t)| cell(tag, i, t))
            .collect();
        format!("<tr>{cells}</tr>")
    };
    let head = line("th", titles.to_vec());
    let body: String = rows
        .iter()
        .map(|r| line("td", r.iter().map(String::as_str).collect()))
        .collect();
    format!(
        "<table style=\"border-collapse:collapse;margin:0 0 16px;font-size:14px\">{head}{body}</table>"
    )
}

pub async fn send(records: &Records, org: &str, letter: Letter, by: &str) -> ApiResult<()> {
    let org_name = tenancy::org_name(&records.db, org).await?;
    let lines: String = letter.lines.iter().map(|l| paragraph(l)).collect();
    let link = letter
        .button
        .as_ref()
        .map(|(label, url)| button(label, url))
        .unwrap_or_default();
    let html = format!(
        "<div style=\"font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f2933;max-width:640px\">\
         <p style=\"margin:0 0 16px;font-weight:bold\">{}</p>{}{lines}{}{link}</div>",
        escape(&org_name),
        paragraph(&format!("Hello {},", letter.name)),
        letter.table,
    );
    let mail = Mail::new(&letter.to, &letter.subject, &html).value("kind", letter.kind);
    records.mail().send(org, mail, &Actor::person(by)).await?;
    Ok(())
}

pub async fn invite(s: &AppState, v: &Viewer, g: &Grant) -> ApiResult<()> {
    let org_name = tenancy::org_name(&s.records.db, &v.org).await?;
    let (settings, _) = crate::settings::read(&s.records, &v.org).await?;
    let mut lines = vec![
        format!("{} gave you access to the Time Tracker.", v.name),
        "Get the app for your computer, sign in, and read what it records. Nothing is recorded before you accept.".into(),
    ];
    if !settings.login_link.is_empty() {
        lines.push(format!(
            "The app asks for your organization's link: {}",
            settings.login_link
        ));
    }
    let letter = Letter {
        kind: "invite",
        to: g.email.clone(),
        name: g.called(),
        subject: format!("Track your time with {org_name}"),
        lines,
        button: Some((
            "Get the app",
            format!("{}/o/{}/downloads", s.cfg.public_origin, v.org),
        )),
        ..Letter::default()
    };
    send(&s.records, &v.org, letter, &v.email).await
}
