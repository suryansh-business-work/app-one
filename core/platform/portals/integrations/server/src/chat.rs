//! Team chat besides Slack: Discord (a channel webhook) and Telegram (a bot).

use crate::adapters::Sent;
use crate::http::{Ctx, json_or_error};
use crate::oauth::value_str;
use crate::store::Conn;
use serde_json::{Value, json};

pub fn supported(id: &str) -> bool {
    matches!(id, "discord" | "telegram")
}

async fn send_json(req: crate::http::Req) -> Result<Value, String> {
    json_or_error(req.send().await.map_err(|e| e.to_string())?).await
}

/// Telegram answers `{ ok, result }`, or `{ ok: false, description }` with an error status.
async fn telegram(ctx: &Ctx, conn: &Conn, method: &str, body: &Value) -> Result<Value, String> {
    let url = format!(
        "https://api.telegram.org/bot{}/{method}",
        conn.secret("bot_token")
    );
    let v = send_json(ctx.http.post(ctx.url(&url)).json(body))
        .await
        .map_err(|e| format!("Telegram: {e}"))?;
    if v["ok"] == json!(true) {
        Ok(v["result"].clone())
    } else {
        Err(format!("Telegram: {}", value_str(&v["description"])))
    }
}

/// Where a Telegram message goes: the message's chat (an id like -100…, or @channel), else the default chat.
fn telegram_chat(conn: &Conn, to: &str) -> String {
    let to = to.trim().trim_start_matches('#');
    if to.starts_with('@')
        || to.starts_with('-')
        || to.chars().next().is_some_and(|c| c.is_ascii_digit())
    {
        to.to_owned()
    } else {
        conn.cfg("default_chat_id")
    }
}

pub async fn test(ctx: &Ctx, conn: &mut Conn) -> Result<String, String> {
    match conn.provider.id.as_str() {
        "discord" => {
            // GET on a webhook URL returns the webhook without its token being usable elsewhere.
            let hook = send_json(ctx.http.get(ctx.url(&conn.secret("webhook_url")))).await?;
            conn.account.insert("id".into(), hook["channel_id"].clone());
            conn.account.insert("name".into(), hook["name"].clone());
            Ok(format!(
                "Posting as {} to channel {}.",
                value_str(&hook["name"]),
                value_str(&hook["channel_id"])
            ))
        }
        "telegram" => {
            let me = telegram(ctx, conn, "getMe", &json!({})).await?;
            conn.account.insert("id".into(), me["id"].clone());
            conn.account.insert(
                "name".into(),
                json!(format!("@{}", value_str(&me["username"]))),
            );
            Ok(format!("Posting as @{}.", value_str(&me["username"])))
        }
        other => Err(format!("{other} is not a chat provider.")),
    }
}

pub async fn send(ctx: &Ctx, conn: &Conn, to: &str, text: &str) -> Result<Sent, String> {
    if text.trim().is_empty() {
        return Err("Write the message.".into());
    }
    match conn.provider.id.as_str() {
        "discord" => {
            // Discord caps a message at 2000 characters; `wait=true` returns the message.
            let content: String = text.chars().take(2000).collect();
            // The address may name a thread already (`?thread_id=`).
            let m = send_json(
                ctx.http
                    .post(ctx.url(&conn.secret("webhook_url")))
                    .query(&[("wait", "true")])
                    .json(&json!({ "content": content, "allowed_mentions": { "parse": [] } })),
            )
            .await
            .map_err(|e| format!("Discord: {e}"))?;
            Ok(Sent::new(value_str(&m["id"]), "sent"))
        }
        "telegram" => {
            let chat = telegram_chat(conn, to);
            if chat.is_empty() {
                return Err(
                    "Enter a Telegram chat id or @channel, or set a default chat on the connection."
                        .into(),
                );
            }
            let text: String = text.chars().take(4096).collect();
            let m = telegram(
                ctx,
                conn,
                "sendMessage",
                &json!({ "chat_id": chat, "text": text }),
            )
            .await?;
            Ok(Sent::new(
                format!("{chat}/{}", value_str(&m["message_id"])),
                "sent",
            ))
        }
        other => Err(format!("{other} is not a chat provider.")),
    }
}
