//! Email APIs besides the mailboxes in `adapters.rs`: Postal (self-hosted), Mailgun, Brevo and Postmark.

use crate::adapters::{Sent, is_html};
use crate::http::{Ctx, json_or_error, truncate};
use crate::oauth::value_str;
use crate::store::Conn;
use serde_json::{Value, json};

pub fn supported(id: &str) -> bool {
    matches!(id, "postal" | "mailgun" | "brevo" | "postmark")
}

async fn call(req: reqwest::RequestBuilder) -> Result<Value, String> {
    json_or_error(req.send().await.map_err(|e| e.to_string())?).await
}

/// Postal answers every request with HTTP 200 and `{ status: success | parameter-error | error, data }`.
async fn postal(
    ctx: &Ctx,
    conn: &Conn,
    path: &str,
    body: &Value,
) -> Result<Value, (String, String)> {
    let url = format!(
        "{}/api/v1/{path}",
        conn.cfg("base_url").trim_end_matches('/')
    );
    let v = call(
        ctx.http
            .post(ctx.url(&url))
            .header("X-Server-API-Key", conn.secret("api_key"))
            .json(body),
    )
    .await
    .map_err(|e| (String::new(), e))?;
    if v["status"] == "success" {
        Ok(v["data"].clone())
    } else {
        Err((
            value_str(&v["data"]["code"]),
            value_str(&v["data"]["message"]),
        ))
    }
}

fn mailgun_base(conn: &Conn) -> &'static str {
    if conn.cfg("region") == "eu" {
        "https://api.eu.mailgun.net"
    } else {
        "https://api.mailgun.net"
    }
}

/// `Name <address>` when the connection has a sender name.
fn from(conn: &Conn) -> String {
    let (name, email) = (conn.cfg("from_name"), conn.cfg("from_email"));
    if name.is_empty() {
        email
    } else {
        format!("{} <{email}>", name.replace(['<', '>', '"'], ""))
    }
}

pub async fn test(ctx: &Ctx, conn: &mut Conn) -> Result<String, String> {
    match conn.provider.id.as_str() {
        "postal" => {
            // Postal has no ping: looking up message 0 reads nothing and fails as MessageNotFound once the key is good.
            match postal(ctx, conn, "messages/message", &json!({ "id": 0 })).await {
                Ok(_) => Ok("The server API key works.".into()),
                Err((code, message)) => match code.as_str() {
                    "InvalidServerAPIKey" | "AccessDenied" | "" => Err(format!(
                        "Postal refused the server API key: {}",
                        if message.is_empty() { code } else { message }
                    )),
                    _ => Ok("The server API key works.".into()),
                },
            }
        }
        "mailgun" => {
            let domain = conn.cfg("domain");
            let v = call(
                ctx.http
                    .get(ctx.url(&format!("{}/v3/domains/{domain}", mailgun_base(conn))))
                    .basic_auth("api", Some(conn.secret("api_key"))),
            )
            .await
            .map_err(|e| format!("Mailgun: {e}"))?;
            Ok(format!(
                "Sending from {domain} ({}).",
                value_str(&v["domain"]["state"])
            ))
        }
        "brevo" => {
            let v = call(
                ctx.http
                    .get(ctx.url("https://api.brevo.com/v3/account"))
                    .header("api-key", conn.secret("api_key"))
                    .header("accept", "application/json"),
            )
            .await
            .map_err(|e| format!("Brevo: {e}"))?;
            conn.account.insert("name".into(), v["email"].clone());
            Ok(format!(
                "Connected to the Brevo account of {}.",
                value_str(&v["companyName"])
            ))
        }
        "postmark" => {
            let v = call(
                ctx.http
                    .get(ctx.url("https://api.postmarkapp.com/server"))
                    .header("X-Postmark-Server-Token", conn.secret("server_token"))
                    .header("accept", "application/json"),
            )
            .await
            .map_err(|e| format!("Postmark: {e}"))?;
            Ok(format!(
                "Sending through the server {}.",
                value_str(&v["Name"])
            ))
        }
        other => Err(format!("{other} is not an email API.")),
    }
}

pub async fn send(
    ctx: &Ctx,
    conn: &Conn,
    to: &str,
    subject: &str,
    body: &str,
) -> Result<Sent, String> {
    let to = to.trim();
    if to.is_empty() {
        return Err("Enter who to send it to.".into());
    }
    let subject = if subject.is_empty() {
        "(no subject)"
    } else {
        subject
    };
    let html = is_html(body);
    match conn.provider.id.as_str() {
        "postal" => {
            let mut m = json!({ "to": [to], "from": from(conn), "subject": subject });
            m[if html { "html_body" } else { "plain_body" }] = json!(body);
            let data = postal(ctx, conn, "send/message", &m)
                .await
                .map_err(|(code, msg)| format!("Postal: {code} {msg}").trim().to_owned())?;
            Ok(Sent::new(value_str(&data["message_id"]), "sent"))
        }
        "mailgun" => {
            let domain = conn.cfg("domain");
            let from = from(conn);
            let form = [
                ("from", from.as_str()),
                ("to", to),
                ("subject", subject),
                (if html { "html" } else { "text" }, body),
            ];
            let v = call(
                ctx.http
                    .post(ctx.url(&format!("{}/v3/{domain}/messages", mailgun_base(conn))))
                    .basic_auth("api", Some(conn.secret("api_key")))
                    .form(&form),
            )
            .await
            .map_err(|e| format!("Mailgun: {e}"))?;
            Ok(Sent::new(value_str(&v["id"]), "sent"))
        }
        "brevo" => {
            let mut sender = json!({ "email": conn.cfg("from_email") });
            if !conn.cfg("from_name").is_empty() {
                sender["name"] = json!(conn.cfg("from_name"));
            }
            let mut m = json!({ "sender": sender, "to": [{ "email": to }], "subject": subject });
            m[if html { "htmlContent" } else { "textContent" }] = json!(body);
            let v = call(
                ctx.http
                    .post(ctx.url("https://api.brevo.com/v3/smtp/email"))
                    .header("api-key", conn.secret("api_key"))
                    .header("accept", "application/json")
                    .json(&m),
            )
            .await
            .map_err(|e| format!("Brevo: {e}"))?;
            Ok(Sent::new(value_str(&v["messageId"]), "sent"))
        }
        "postmark" => {
            let mut m = json!({ "From": from(conn), "To": to, "Subject": subject, "MessageStream": conn.cfg("message_stream") });
            m[if html { "HtmlBody" } else { "TextBody" }] = json!(body);
            let res = ctx
                .http
                .post(ctx.url("https://api.postmarkapp.com/email"))
                .header("X-Postmark-Server-Token", conn.secret("server_token"))
                .header("accept", "application/json")
                .json(&m)
                .send()
                .await
                .map_err(|e| e.to_string())?;
            let ok = res.status().is_success();
            let v: Value = res.json().await.unwrap_or(Value::Null);
            // Postmark explains a refusal in `Message`, with `ErrorCode` other than 0.
            if ok && v["ErrorCode"].as_i64().unwrap_or(0) == 0 {
                Ok(Sent::new(value_str(&v["MessageID"]), "sent"))
            } else {
                Err(format!(
                    "Postmark: {}",
                    truncate(&value_str(&v["Message"]), 300)
                ))
            }
        }
        other => Err(format!("{other} is not an email API.")),
    }
}
