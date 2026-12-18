//! What each provider does: test the connection, identify the account, send. Messaging providers (WhatsApp, SMS,
//! calls) live in `messaging.rs`.

use crate::attachments::File;
use crate::email::{Mail, header_map, put};
use crate::http::{Call, Ctx, json_or_error, note, truncate};
use crate::oauth::{self, META, value_str};
use crate::providers::Category;
#[cfg(test)]
use crate::providers::Provider;
use crate::store::Conn;
use crate::{
    ai, analytics, chat, code, domains, email, lookups, maps, messaging, push, storage, stores,
};
use base64::Engine;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use lettre::message::header::{ContentType, HeaderName, HeaderValue};
use lettre::message::{Attachment, Mailbox, MultiPart, SinglePart};
use lettre::transport::smtp::authentication::Credentials;
use lettre::{AsyncSmtpTransport, AsyncTransport, Tokio1Executor};
use serde_json::{Value, json};
use std::time::{Duration, Instant};

/// What a message may say beyond its text. Each provider takes what it knows.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Options {
    /// WhatsApp: the template's language; empty for the connection's.
    pub language: String,
    /// WhatsApp: the picture, video or document on top of a template.
    pub media_url: Option<String>,
    /// WhatsApp: the values of a template with named places, in the order of its text.
    pub named: Vec<(String, String)>,
    /// WhatsApp: a sign-in template, whose button copies the code.
    pub code_button: bool,
    /// Email
    pub cc: Vec<String>,
    pub bcc: Vec<String>,
    pub reply_to: String,
    /// Addresses of the files to attach, read into `files` right before sending.
    pub links: Vec<String>,
    pub files: Vec<File>,
    /// Where one click stops these emails (https).
    pub unsubscribe: String,
}

/// What a portal asked to send.
#[derive(Debug, Clone)]
pub enum Outbound {
    /// Email, SMS or WhatsApp. `template` and `params` for providers that need approved templates.
    Message {
        to: String,
        subject: String,
        body: String,
        template: Option<String>,
        params: Vec<String>,
        options: Options,
    },
    /// A WhatsApp message people answer with a tap: up to three buttons or a list, with or without a file. Providers
    /// without them get the choices as numbered lines.
    Rich {
        to: String,
        body: String,
        buttons: Vec<Choice>,
        /// What opens the list.
        list_button: String,
        rows: Vec<Choice>,
        media_url: Option<String>,
    },
    /// Ring `agent` first, then connect `to`.
    Call { to: String, agent: String },
    /// A social post. Instagram needs an image URL, YouTube a video URL.
    Post {
        text: String,
        title: String,
        media_url: Option<String>,
        link: Option<String>,
    },
    /// A question to a language model; the answer comes back in [`Sent::detail`].
    Prompt { prompt: String },
}

/// A button or a list row: `id` comes back when it is tapped.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Choice {
    pub id: String,
    pub title: String,
    pub description: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Sent {
    /// The provider's id for what was sent.
    pub reference: String,
    /// sent | initiated | published | completed
    pub status: &'static str,
    pub link: Option<String>,
    /// What came back worth showing: a model's answer.
    pub detail: Option<String>,
}

impl Sent {
    pub fn new(reference: impl Into<String>, status: &'static str) -> Self {
        Self {
            reference: reference.into(),
            status,
            link: None,
            detail: None,
        }
    }
}

#[cfg(test)]
pub fn supported(p: &Provider) -> bool {
    matches!(
        p.id.as_str(),
        "gmail"
            | "microsoft365"
            | "smtp"
            | "mailflare"
            | "sendgrid"
            | "resend"
            | "facebook"
            | "instagram"
            | "threads"
            | "linkedin"
            | "x"
            | "youtube"
            | "google-maps"
            | "leaflet"
            | "mapbox"
            | "slack"
    ) || messaging::supported(&p.id)
        || chat::supported(&p.id)
        || email::supported(&p.id)
        || maps::supported(&p.id)
        || storage::supported(&p.id)
        || ai::supported(&p.id)
        || stores::supported(&p.id)
        || code::supported(&p.id)
        || domains::supported(&p.id)
        || analytics::supported(&p.id)
        || lookups::supported(&p.id)
        || push::supported(&p.id)
}

async fn get(ctx: &Ctx, url: &str, token: &str) -> Result<Value, String> {
    json_or_error(
        ctx.http
            .get(ctx.url(url))
            .bearer_auth(token)
            .send()
            .await
            .map_err(|e| e.to_string())?,
    )
    .await
}

/// Who the OAuth connection belongs to.
pub async fn identify(ctx: &Ctx, conn: &mut Conn) -> Result<(), String> {
    let (token, _) = oauth::access_token(ctx, conn).await?;
    let (id, name) = match conn.provider.id.as_str() {
        "gmail" => {
            let me = get(
                ctx,
                "https://openidconnect.googleapis.com/v1/userinfo",
                &token,
            )
            .await?;
            (value_str(&me["sub"]), value_str(&me["email"]))
        }
        "microsoft365" => {
            let me = get(
                ctx,
                "https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName,displayName",
                &token,
            )
            .await?;
            let mail = if me["mail"].is_string() {
                value_str(&me["mail"])
            } else {
                value_str(&me["userPrincipalName"])
            };
            (mail.clone(), mail)
        }
        "linkedin" => {
            let me = get(ctx, "https://api.linkedin.com/v2/userinfo", &token).await?;
            (value_str(&me["sub"]), value_str(&me["name"]))
        }
        "x" => {
            let me = get(ctx, "https://api.x.com/2/users/me", &token).await?;
            (
                value_str(&me["data"]["id"]),
                format!("@{}", value_str(&me["data"]["username"])),
            )
        }
        "youtube" => {
            let me = get(
                ctx,
                "https://youtube.googleapis.com/youtube/v3/channels?part=id,snippet&mine=true",
                &token,
            )
            .await?;
            let ch = me["items"]
                .get(0)
                .ok_or("This Google account has no YouTube channel.")?;
            (value_str(&ch["id"]), value_str(&ch["snippet"]["title"]))
        }
        _ => return Ok(()),
    };
    conn.account.insert("id".into(), json!(id));
    conn.account.insert("name".into(), json!(name));
    Ok(())
}

/// A harmless call that proves the credentials work. Returns a line for the person.
pub async fn test(ctx: &Ctx, conn: &mut Conn) -> Result<String, String> {
    match conn.provider.category {
        Category::Whatsapp | Category::Sms | Category::Voice => {
            return messaging::test(ctx, conn).await;
        }
        Category::Storage => return storage::test(ctx, conn).await,
        Category::Ai => return ai::test(ctx, conn).await,
        Category::Push => return push::test(ctx, conn).await,
        Category::Store => return stores::test(ctx, conn).await,
        Category::Code => return code::test(ctx, conn).await,
        Category::Domains => return domains::test(ctx, conn).await,
        Category::Analytics => return analytics::test(ctx, conn).await,
        Category::Search | Category::Verify => return lookups::test(ctx, conn).await,
        Category::Chat if chat::supported(&conn.provider.id) => {
            return chat::test(ctx, conn).await;
        }
        Category::Email if email::supported(&conn.provider.id) => {
            return email::test(ctx, conn).await;
        }
        Category::Maps if maps::supported(&conn.provider.id) => {
            return maps::test(ctx, conn).await;
        }
        _ => {}
    }
    match conn.provider.id.as_str() {
        "slack" => {
            let me = slack(ctx, conn, "auth.test", &[]).await?;
            Ok(format!(
                "Posting to {} as {}.",
                value_str(&me["team"]),
                value_str(&me["user"])
            ))
        }
        "gmail" | "microsoft365" | "linkedin" | "x" | "youtube" => {
            identify(ctx, conn).await?;
            Ok(format!("Connected as {}.", conn.account("name")))
        }
        "facebook" => {
            let page = conn.account("id");
            let me = get(
                ctx,
                &format!("https://graph.facebook.com/{META}/{page}?fields=id,name"),
                &conn.secret("page_token"),
            )
            .await?;
            Ok(format!("Posting to the Page {}.", value_str(&me["name"])))
        }
        "instagram" => {
            let (token, _) = oauth::access_token(ctx, conn).await?;
            let me = get(
                ctx,
                &format!("https://graph.instagram.com/{META}/me?fields=user_id,username"),
                &token,
            )
            .await?;
            Ok(format!("Connected as @{}.", value_str(&me["username"])))
        }
        "threads" => {
            let (token, _) = oauth::access_token(ctx, conn).await?;
            let me = get(
                ctx,
                "https://graph.threads.com/v1.0/me?fields=id,username",
                &token,
            )
            .await?;
            Ok(format!("Connected as @{}.", value_str(&me["username"])))
        }
        "smtp" => {
            let ok = smtp_transport(conn)?
                .test_connection()
                .await
                .map_err(|e| e.to_string())?;
            if ok {
                Ok(format!("Signed in to {}.", conn.cfg("host")))
            } else {
                Err("The SMTP server did not accept the connection.".into())
            }
        }
        "mailflare" => {
            // No ping endpoint: an empty send is rejected for its body (400) only after the key and scope pass (401).
            let url = format!("{}/api/v1/send", conn.cfg("base_url").trim_end_matches('/'));
            let res = ctx
                .http
                .post(ctx.url(&url))
                .bearer_auth(conn.secret("api_key"))
                .json(&json!({}))
                .send()
                .await
                .map_err(|e| e.to_string())?;
            match res.status().as_u16() {
                400 | 422 => Ok("The API key can send.".into()),
                401 | 403 => {
                    Err("Mailflare refused the API key (it needs the \"send\" scope).".into())
                }
                s => Err(format!("Mailflare answered {s}.")),
            }
        }
        "sendgrid" => {
            let host = if conn.cfg("region") == "eu" {
                "https://api.eu.sendgrid.com"
            } else {
                "https://api.sendgrid.com"
            };
            let scopes = get(ctx, &format!("{host}/v3/scopes"), &conn.secret("api_key")).await?;
            if scopes["scopes"]
                .as_array()
                .is_some_and(|s| s.iter().any(|x| x == "mail.send"))
            {
                Ok("The API key can send mail.".into())
            } else {
                Err("The API key works but lacks the Mail Send permission.".into())
            }
        }
        "resend" => {
            let res = ctx
                .http
                .get(ctx.url("https://api.resend.com/domains?limit=1"))
                .bearer_auth(conn.secret("api_key"))
                .send()
                .await
                .map_err(|e| e.to_string())?;
            let status = res.status().as_u16();
            let body: Value = res.json().await.unwrap_or(Value::Null);
            match (status, body["name"].as_str()) {
                (200, _) => Ok("The API key works.".into()),
                (401, Some("restricted_api_key")) => Ok("The sending-only API key works.".into()),
                _ => Err(format!("Resend refused the API key ({status}).")),
            }
        }
        "google-maps" => {
            let key = conn.secret("server_api_key");
            if key.is_empty() {
                return Ok("Saved. Add a server key to test it here; the browser key is checked by the map preview.".into());
            }
            let res = json_or_error(
                ctx.http
                    .get(ctx.url("https://maps.googleapis.com/maps/api/geocode/json"))
                    .query(&[("address", "India Gate, New Delhi"), ("key", key.as_str())])
                    .send()
                    .await
                    .map_err(|e| e.to_string())?,
            )
            .await?;
            match res["status"].as_str() {
                Some("OK" | "ZERO_RESULTS") => Ok("The Geocoding API answered.".into()),
                Some(s) => Err(format!("{s}: {}", value_str(&res["error_message"]))),
                None => Err("Unexpected answer from Google.".into()),
            }
        }
        "leaflet" => {
            let base = conn.cfg("geocoder_url");
            let res = json_or_error(
                ctx.http
                    .get(ctx.url(&format!("{}/search", base.trim_end_matches('/'))))
                    .query(&[("q", "New Delhi"), ("format", "jsonv2"), ("limit", "1")])
                    .send()
                    .await
                    .map_err(|e| e.to_string())?,
            )
            .await?;
            if res.as_array().is_some_and(|a| !a.is_empty()) {
                Ok("Address search answered.".into())
            } else {
                Err("The geocoder returned nothing.".into())
            }
        }
        "mapbox" => {
            let res = ctx
                .http
                .get(ctx.url("https://api.mapbox.com/search/geocode/v6/forward"))
                .query(&[
                    ("q", "New Delhi"),
                    ("limit", "1"),
                    ("access_token", conn.cfg("public_token").as_str()),
                ])
                .header("Referer", "https://integrations.dashapp.cloud/")
                .send()
                .await
                .map_err(|e| e.to_string())?;
            match res.status().as_u16() {
                200 => Ok("The token works.".into()),
                401 => Err("Mapbox: invalid token.".into()),
                403 => Err("Mapbox refused the token: check its URL restrictions include https://*.dashapp.cloud.".into()),
                s => Err(format!("Mapbox answered {s}.")),
            }
        }
        other => Err(format!("No test for {other}.")),
    }
}

fn mailbox(conn: &Conn, address: &str) -> Result<Mailbox, String> {
    let name = conn.cfg("from_name");
    if address.contains('<') || name.is_empty() {
        return address
            .parse::<Mailbox>()
            .map_err(|e| format!("From address: {e}"));
    }
    Ok(Mailbox::new(
        Some(name),
        address.parse().map_err(|e| format!("From address: {e}"))?,
    ))
}

/// A body written as HTML (a rendered email template) goes out as HTML; anything else as plain text.
pub fn is_html(body: &str) -> bool {
    let t = body.trim_start();
    t.starts_with('<') && body.contains("</")
}

fn content_type(body: &str) -> ContentType {
    if is_html(body) {
        ContentType::TEXT_HTML
    } else {
        ContentType::TEXT_PLAIN
    }
}

/// The message as a mail server takes it. `keep_bcc`: Gmail reads the hidden recipients from the header and takes
/// them out itself.
fn mime(
    conn: &Conn,
    from: &str,
    mail: &Mail,
    subject: &str,
    keep_bcc: bool,
) -> Result<lettre::Message, String> {
    let address = |what: &str, a: &str| {
        a.parse::<Mailbox>()
            .map_err(|e| format!("{what} address: {e}"))
    };
    let o = mail.options;
    let mut b = lettre::Message::builder()
        .from(mailbox(conn, from)?)
        .to(address("To", mail.to)?)
        .subject(subject);
    for a in &o.cc {
        b = b.cc(address("CC", a)?);
    }
    for a in &o.bcc {
        b = b.bcc(address("BCC", a)?);
    }
    if !o.reply_to.is_empty() {
        b = b.reply_to(address("Reply-to", &o.reply_to)?);
    }
    if keep_bcc {
        b = b.keep_bcc();
    }
    let text = SinglePart::builder()
        .header(content_type(mail.body))
        .body(mail.body.to_owned());
    let mut msg = if o.files.is_empty() {
        b.singlepart(text)
    } else {
        let mut parts = MultiPart::mixed().singlepart(text);
        for f in &o.files {
            let kind = ContentType::parse(&f.mime).unwrap_or(ContentType::TEXT_PLAIN);
            parts = parts.singlepart(Attachment::new(f.name.clone()).body(f.bytes.clone(), kind));
        }
        b.multipart(parts)
    }
    .map_err(|e| e.to_string())?;
    for (name, value) in mail.headers() {
        msg.headers_mut().insert_raw(HeaderValue::new(
            HeaderName::new_from_ascii_str(name),
            value,
        ));
    }
    Ok(msg)
}

fn smtp_transport(conn: &Conn) -> Result<AsyncSmtpTransport<Tokio1Executor>, String> {
    let host = conn.cfg("host");
    let port: u16 = conn
        .cfg("port")
        .parse()
        .map_err(|_| "Port must be a number.")?;
    let builder = if conn.cfg("security") == "tls" {
        AsyncSmtpTransport::<Tokio1Executor>::relay(&host)
    } else {
        AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(&host)
    }
    .map_err(|e| e.to_string())?
    .port(port)
    .timeout(Some(Duration::from_secs(20)));
    let user = conn.cfg("username");
    Ok(if user.is_empty() {
        builder
    } else {
        builder.credentials(Credentials::new(user, conn.secret("password")))
    }
    .build())
}

pub async fn send(ctx: &Ctx, conn: &mut Conn, out: &Outbound) -> Result<Sent, String> {
    match conn.provider.category {
        Category::Whatsapp | Category::Sms | Category::Voice => {
            messaging::send(ctx, conn, out).await
        }
        Category::Email => match out {
            Outbound::Message {
                to,
                subject,
                body,
                options,
                ..
            } => {
                let mail = Mail {
                    to,
                    subject,
                    body,
                    options,
                };
                if email::supported(&conn.provider.id) {
                    email::send(ctx, conn, &mail).await
                } else {
                    send_email(ctx, conn, &mail).await
                }
            }
            _ => Err("Email connections only send messages.".into()),
        },
        Category::Social => match out {
            Outbound::Post { .. } => publish(ctx, conn, out).await,
            _ => Err("Social connections only publish posts.".into()),
        },
        Category::Push => match out {
            Outbound::Message {
                to, subject, body, ..
            } => push::send(ctx, conn, to, subject, body).await,
            _ => Err("Push connections only send notifications.".into()),
        },
        Category::Maps => Err("Maps connections do not send anything.".into()),
        Category::Chat => match out {
            Outbound::Message { to, body, .. } if chat::supported(&conn.provider.id) => {
                chat::send(ctx, conn, to, body).await
            }
            Outbound::Message { to, body, .. } => send_slack(ctx, conn, to, body).await,
            _ => Err("Team chat connections only post messages.".into()),
        },
        Category::Ai => match out {
            Outbound::Prompt { prompt } => ai::prompt(ctx, conn, prompt).await,
            _ => Err("AI connections only answer prompts.".into()),
        },
        Category::Storage => Err("Storage connections take uploads, not messages.".into()),
        Category::Search | Category::Verify => {
            Err("Search and checking connections answer questions, they send nothing.".into())
        }
        Category::Store | Category::Code | Category::Domains | Category::Analytics => Err(format!(
            "{} connections are tested, not sent through.",
            conn.provider.name
        )),
    }
}

/// One Slack Web API call with the bot token, form-encoded (every method takes that). Slack answers a refusal with
/// HTTP 200 and `ok: false`.
async fn slack(
    ctx: &Ctx,
    conn: &Conn,
    method: &str,
    form: &[(&str, &str)],
) -> Result<Value, String> {
    let v = json_or_error(
        ctx.http
            .post(ctx.url(&format!("https://slack.com/api/{method}")))
            .bearer_auth(conn.secret("bot_token"))
            .form(form)
            .send()
            .await
            .map_err(|e| e.to_string())?,
    )
    .await?;
    if v["ok"] == json!(true) {
        Ok(v)
    } else {
        let error = value_str(&v["error"]);
        Err(match error.as_str() {
            "not_in_channel" => {
                "Slack: the bot is not in that channel; invite it with /invite first.".into()
            }
            "channel_not_found" => {
                "Slack: no channel by that name or ID that the bot can see.".into()
            }
            "invalid_auth" | "not_authed" | "token_revoked" => {
                "Slack refused the bot token; paste a current xoxb- token.".into()
            }
            "missing_scope" => format!(
                "Slack: the bot token lacks the {} scope.",
                value_str(&v["needed"])
            ),
            "" => "Slack did not accept the request.".into(),
            other => format!("Slack: {other}"),
        })
    }
}

/// Posts to a channel (the message's, else the connection's default) and links to the posted message.
async fn send_slack(ctx: &Ctx, conn: &Conn, to: &str, text: &str) -> Result<Sent, String> {
    let channel = Some(to.trim().to_owned())
        .filter(|c| !c.is_empty())
        .unwrap_or_else(|| conn.cfg("default_channel"));
    if channel.is_empty() {
        return Err("Choose a Slack channel, or set a default channel on the connection.".into());
    }
    if text.trim().is_empty() {
        return Err("Slack messages need text.".into());
    }
    let posted = slack(
        ctx,
        conn,
        "chat.postMessage",
        &[
            ("channel", channel.as_str()),
            ("text", text),
            ("unfurl_links", "false"),
        ],
    )
    .await?;
    let (id, ts) = (value_str(&posted["channel"]), value_str(&posted["ts"]));
    // The link is a nicety: a message that went out is sent even when Slack will not say where.
    let link = slack(
        ctx,
        conn,
        "chat.getPermalink",
        &[("channel", id.as_str()), ("message_ts", ts.as_str())],
    )
    .await
    .ok()
    .map(|v| value_str(&v["permalink"]))
    .filter(|l| !l.is_empty());
    Ok(Sent {
        link,
        ..Sent::new(format!("{id}/{ts}"), "sent")
    })
}

async fn send_email(ctx: &Ctx, conn: &mut Conn, mail: &Mail<'_>) -> Result<Sent, String> {
    let (to, body, o) = (mail.to, mail.body, mail.options);
    let subject = if mail.subject.is_empty() {
        "(no subject)"
    } else {
        mail.subject
    };
    match conn.provider.id.as_str() {
        "gmail" => {
            let (token, _) = oauth::access_token(ctx, conn).await?;
            let raw = mime(conn, &conn.account("name"), mail, subject, true)?.formatted();
            let res = json_or_error(
                ctx.http
                    .post(ctx.url("https://gmail.googleapis.com/gmail/v1/users/me/messages/send"))
                    .bearer_auth(token)
                    .json(&json!({ "raw": URL_SAFE_NO_PAD.encode(raw) }))
                    .send()
                    .await
                    .map_err(|e| e.to_string())?,
            )
            .await?;
            Ok(Sent::new(value_str(&res["id"]), "sent"))
        }
        "microsoft365" => {
            let (token, _) = oauth::access_token(ctx, conn).await?;
            let people = |list: &[String]| {
                json!(
                    list.iter()
                        .map(|a| json!({ "emailAddress": { "address": a } }))
                        .collect::<Vec<_>>()
                )
            };
            let mut m = json!({ "subject": subject,
                "body": { "contentType": if is_html(body) { "HTML" } else { "Text" }, "content": body },
                "toRecipients": people(&[to.to_owned()]) });
            put(&mut m, "ccRecipients", people(&o.cc));
            put(&mut m, "bccRecipients", people(&o.bcc));
            if !o.reply_to.is_empty() {
                m["replyTo"] = people(std::slice::from_ref(&o.reply_to));
            }
            // Microsoft lets an app set only headers that start with "x-", so no List-Unsubscribe here.
            let mut files = mail.files("name", "contentType", "contentBytes");
            for f in &mut files {
                f["@odata.type"] = json!("#microsoft.graph.fileAttachment");
            }
            put(&mut m, "attachments", json!(files));
            json_or_error(
                ctx.http
                    .post(ctx.url("https://graph.microsoft.com/v1.0/me/sendMail"))
                    .bearer_auth(token)
                    .json(&json!({ "message": m, "saveToSentItems": true }))
                    .send()
                    .await
                    .map_err(|e| e.to_string())?,
            )
            .await?;
            Ok(Sent::new("", "sent"))
        }
        "smtp" => {
            let msg = mime(conn, &conn.cfg("from_email"), mail, subject, false)?;
            let started = Instant::now();
            let sent = smtp_transport(conn)?.send(msg).await;
            // A mail server that was never reached, or that said "not now", has not taken the email.
            let unreached = |e: &lettre::transport::smtp::Error| {
                e.is_tls() || e.to_string().starts_with("Connection error")
            };
            note(Call {
                method: "SMTP".into(),
                host: conn.cfg("host"),
                status: match &sent {
                    Ok(_) => Some(250),
                    Err(e) => e.status().map(u16::from),
                },
                millis: u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX),
                error: sent.as_ref().err().map(ToString::to_string),
                unreached: sent.as_ref().is_err_and(unreached),
                busy: sent
                    .as_ref()
                    .is_err_and(lettre::transport::smtp::Error::is_transient),
                ..Call::default()
            });
            let res = sent.map_err(|e| e.to_string())?;
            Ok(Sent::new(
                truncate(&res.message().collect::<Vec<_>>().join(" "), 120),
                "sent",
            ))
        }
        "mailflare" => {
            if !(o.cc.is_empty() && o.bcc.is_empty() && o.files.is_empty()) {
                return Err("Mailflare takes no CC, BCC or attachments.".into());
            }
            let url = format!("{}/api/v1/send", conn.cfg("base_url").trim_end_matches('/'));
            let res = json_or_error(ctx.http.post(ctx.url(&url)).bearer_auth(conn.secret("api_key")).json(&json!({
                "mailboxId": conn.cfg("mailbox_id"), "from": conn.cfg("from_email"), "to": [to], "subject": subject, "text": body
            })).send().await.map_err(|e| e.to_string())?).await?;
            Ok(Sent::new(
                value_str(
                    res.get("id")
                        .or_else(|| res.get("messageId"))
                        .unwrap_or(&Value::Null),
                ),
                "sent",
            ))
        }
        "sendgrid" => {
            let host = if conn.cfg("region") == "eu" {
                "https://api.eu.sendgrid.com"
            } else {
                "https://api.sendgrid.com"
            };
            let mut from = json!({ "email": conn.cfg("from_email") });
            if !conn.cfg("from_name").is_empty() {
                from["name"] = json!(conn.cfg("from_name"));
            }
            let people = |list: &[String]| {
                json!(
                    list.iter()
                        .map(|a| json!({ "email": a }))
                        .collect::<Vec<_>>()
                )
            };
            let mut who = json!({ "to": [{ "email": to }] });
            put(&mut who, "cc", people(&o.cc));
            put(&mut who, "bcc", people(&o.bcc));
            let mut m = json!({ "personalizations": [who], "from": from, "subject": subject,
                "content": [{ "type": if is_html(body) { "text/html" } else { "text/plain" }, "value": body }] });
            if !o.reply_to.is_empty() {
                m["reply_to"] = json!({ "email": o.reply_to });
            }
            put(&mut m, "headers", header_map(mail));
            put(
                &mut m,
                "attachments",
                json!(mail.files("filename", "type", "content")),
            );
            let res = ctx
                .http
                .post(ctx.url(&format!("{host}/v3/mail/send")))
                .bearer_auth(conn.secret("api_key"))
                .json(&m)
                .send()
                .await
                .map_err(|e| e.to_string())?;
            let id = res
                .headers()
                .get("x-message-id")
                .and_then(|v| v.to_str().ok())
                .unwrap_or_default()
                .to_owned();
            json_or_error(res).await?;
            Ok(Sent::new(id, "sent"))
        }
        "resend" => {
            let mut m = json!({ "from": conn.cfg("from_email"), "to": [to], "subject": subject,
                (if is_html(body) { "html" } else { "text" }): body });
            put(&mut m, "cc", json!(o.cc));
            put(&mut m, "bcc", json!(o.bcc));
            put(&mut m, "reply_to", json!(o.reply_to));
            put(&mut m, "headers", header_map(mail));
            put(
                &mut m,
                "attachments",
                json!(mail.files("filename", "content_type", "content")),
            );
            let mut req = ctx
                .http
                .post(ctx.url("https://api.resend.com/emails"))
                .bearer_auth(conn.secret("api_key"))
                .json(&m);
            // Resend sends an email with the same key only once, however often it is asked.
            if !conn.key.is_empty() {
                req = req.header("Idempotency-Key", &conn.key);
            }
            let res = json_or_error(req.send().await.map_err(|e| e.to_string())?).await?;
            Ok(Sent::new(value_str(&res["id"]), "sent"))
        }
        other => Err(format!("{other} cannot send email.")),
    }
}

async fn wait_ready(ctx: &Ctx, url: &str, token: &str, field: &str) -> Result<(), String> {
    for attempt in 0..20 {
        let s = get(ctx, url, token).await?;
        match s[field].as_str() {
            Some("FINISHED" | "PUBLISHED") | None => return Ok(()),
            Some("ERROR" | "EXPIRED") => {
                return Err(format!(
                    "The media could not be processed: {}",
                    value_str(&s["error_message"])
                ));
            }
            _ => {}
        }
        tokio::time::sleep(Duration::from_millis(if attempt == 0 { 500 } else { 3000 })).await;
    }
    Err("The media was still processing after a minute.".into())
}

async fn publish(ctx: &Ctx, conn: &mut Conn, out: &Outbound) -> Result<Sent, String> {
    let Outbound::Post {
        text,
        title,
        media_url,
        link,
    } = out
    else {
        unreachable!()
    };
    let with_link = |t: &str| match link {
        Some(l) if !t.contains(l.as_str()) => format!("{t}\n\n{l}"),
        _ => t.to_owned(),
    };
    match conn.provider.id.as_str() {
        "facebook" => {
            let page = conn.account("id");
            let mut form = vec![
                ("message", text.clone()),
                ("access_token", conn.secret("page_token")),
            ];
            if let Some(l) = link {
                form.push(("link", l.clone()));
            }
            let res = json_or_error(
                ctx.http
                    .post(ctx.url(&format!("https://graph.facebook.com/{META}/{page}/feed")))
                    .form(&form)
                    .send()
                    .await
                    .map_err(|e| e.to_string())?,
            )
            .await?;
            let id = value_str(&res["id"]);
            Ok(Sent {
                link: Some(format!("https://www.facebook.com/{id}")),
                ..Sent::new(id, "published")
            })
        }
        "instagram" => {
            let image = media_url
                .as_deref()
                .ok_or("Instagram needs an image URL (public JPEG).")?;
            let (token, _) = oauth::access_token(ctx, conn).await?;
            let user = conn.account("id");
            let base = format!("https://graph.instagram.com/{META}");
            let c = json_or_error(
                ctx.http
                    .post(ctx.url(&format!("{base}/{user}/media")))
                    .form(&[
                        ("image_url", image),
                        ("caption", &with_link(text)),
                        ("access_token", &token),
                    ])
                    .send()
                    .await
                    .map_err(|e| e.to_string())?,
            )
            .await?;
            let container = value_str(&c["id"]);
            wait_ready(
                ctx,
                &format!("{base}/{container}?fields=status_code"),
                &token,
                "status_code",
            )
            .await?;
            let p = json_or_error(
                ctx.http
                    .post(ctx.url(&format!("{base}/{user}/media_publish")))
                    .form(&[
                        ("creation_id", container.as_str()),
                        ("access_token", &token),
                    ])
                    .send()
                    .await
                    .map_err(|e| e.to_string())?,
            )
            .await?;
            Ok(Sent::new(value_str(&p["id"]), "published"))
        }
        "threads" => {
            let (token, _) = oauth::access_token(ctx, conn).await?;
            let user = conn.account("id");
            let base = "https://graph.threads.com/v1.0";
            let body = with_link(text);
            if body.chars().count() > 500 {
                return Err("Threads posts are at most 500 characters.".into());
            }
            let mut form = vec![("text", body), ("access_token", token.clone())];
            match media_url {
                Some(m) => {
                    form.push(("media_type", "IMAGE".into()));
                    form.push(("image_url", m.clone()));
                }
                None => form.push(("media_type", "TEXT".into())),
            }
            let c = json_or_error(
                ctx.http
                    .post(ctx.url(&format!("{base}/{user}/threads")))
                    .form(&form)
                    .send()
                    .await
                    .map_err(|e| e.to_string())?,
            )
            .await?;
            let container = value_str(&c["id"]);
            wait_ready(
                ctx,
                &format!("{base}/{container}?fields=status"),
                &token,
                "status",
            )
            .await?;
            let p = json_or_error(
                ctx.http
                    .post(ctx.url(&format!("{base}/{user}/threads_publish")))
                    .form(&[
                        ("creation_id", container.as_str()),
                        ("access_token", &token),
                    ])
                    .send()
                    .await
                    .map_err(|e| e.to_string())?,
            )
            .await?;
            Ok(Sent::new(value_str(&p["id"]), "published"))
        }
        "linkedin" => {
            let (token, _) = oauth::access_token(ctx, conn).await?;
            let version = conn.cfg("linkedin_version");
            let res = ctx.http.post(ctx.url("https://api.linkedin.com/rest/posts")).bearer_auth(token)
                .header("Linkedin-Version", version).header("X-Restli-Protocol-Version", "2.0.0")
                .json(&json!({
                    "author": format!("urn:li:person:{}", conn.account("id")), "commentary": with_link(text), "visibility": "PUBLIC",
                    "distribution": { "feedDistribution": "MAIN_FEED", "targetEntities": [], "thirdPartyDistributionChannels": [] },
                    "lifecycleState": "PUBLISHED", "isReshareDisabledByAuthor": false
                })).send().await.map_err(|e| e.to_string())?;
            let urn = res
                .headers()
                .get("x-restli-id")
                .and_then(|v| v.to_str().ok())
                .unwrap_or_default()
                .to_owned();
            json_or_error(res).await?;
            Ok(Sent {
                link: (!urn.is_empty())
                    .then(|| format!("https://www.linkedin.com/feed/update/{urn}/")),
                ..Sent::new(urn, "published")
            })
        }
        "x" => {
            let (token, _) = oauth::access_token(ctx, conn).await?;
            let res = json_or_error(
                ctx.http
                    .post(ctx.url("https://api.x.com/2/tweets"))
                    .bearer_auth(token)
                    .json(&json!({ "text": with_link(text) }))
                    .send()
                    .await
                    .map_err(|e| e.to_string())?,
            )
            .await?;
            let id = value_str(&res["data"]["id"]);
            Ok(Sent {
                link: Some(format!("https://x.com/i/web/status/{id}")),
                ..Sent::new(id, "published")
            })
        }
        "youtube" => {
            let video = media_url.as_deref().ok_or("YouTube needs a video URL.")?;
            let (token, _) = oauth::access_token(ctx, conn).await?;
            let src = ctx
                .http
                .get(video)
                .send()
                .await
                .map_err(|e| e.to_string())?;
            if !src.status().is_success() {
                return Err(format!("Could not download the video ({}).", src.status()));
            }
            let len = src
                .content_length()
                .ok_or("The video URL must report its size (Content-Length).")?;
            let kind = src
                .headers()
                .get("content-type")
                .and_then(|v| v.to_str().ok())
                .unwrap_or("application/octet-stream")
                .to_owned();
            let init = ctx.http.post(ctx.url("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status"))
                .bearer_auth(&token).header("X-Upload-Content-Length", len.to_string()).header("X-Upload-Content-Type", &kind)
                .json(&json!({ "snippet": { "title": if title.is_empty() { truncate(text, 90) } else { title.clone() }, "description": with_link(text), "categoryId": "22" }, "status": { "privacyStatus": "private" } }))
                .send().await.map_err(|e| e.to_string())?;
            let session = init
                .headers()
                .get("location")
                .and_then(|v| v.to_str().ok())
                .map(str::to_owned);
            json_or_error(init).await?;
            let session = session.ok_or("YouTube did not open an upload session.")?;
            let up = json_or_error(
                ctx.http
                    .put(session)
                    .header("Content-Type", kind)
                    .header("Content-Length", len.to_string())
                    .body(reqwest::Body::wrap_stream(src.bytes_stream()))
                    .timeout(Duration::from_secs(3600))
                    .send()
                    .await
                    .map_err(|e| e.to_string())?,
            )
            .await?;
            let id = value_str(&up["id"]);
            Ok(Sent {
                link: Some(format!("https://youtu.be/{id}")),
                ..Sent::new(id, "published")
            })
        }
        other => Err(format!("{other} cannot publish posts.")),
    }
}

/// What the browser needs to draw a map (nothing secret).
pub fn browser_config(conn: &Conn) -> Option<Value> {
    Some(match conn.provider.id.as_str() {
        "google-maps" => {
            json!({ "kind": "google", "key": conn.cfg("browser_api_key"), "mapId": conn.cfg("map_id") })
        }
        "leaflet" => {
            json!({ "kind": "leaflet", "tileUrl": conn.cfg("tile_url"), "attribution": conn.cfg("attribution") })
        }
        "mapbox" => {
            json!({ "kind": "mapbox", "token": conn.cfg("public_token"), "style": conn.cfg("style") })
        }
        _ => return maps::browser_config(conn),
    })
}

#[allow(dead_code)]
pub fn b64(bytes: &[u8]) -> String {
    STANDARD.encode(bytes)
}
