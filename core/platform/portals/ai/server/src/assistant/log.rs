//! What managers see of other people's questions: who asked when, how it ended, which tools were used and what it
//! cost. The words stay with the person, except where they were told otherwise: questions asked while reading is
//! switched on, messages the guard stopped, and answers they rated. Passwords, long numbers and addresses are hidden
//! in all of them, and opening a chat is itself written into the audit.

use super::audit::Entry;
use super::chats::Chat;
use super::turn::{BLOCKED, Message};
use super::{CHATS, MESSAGES, guard, read, shown};
use crate::calls::{contains, page_of};
use crate::desk::{Desk, pick};
use crate::util::now_ms;
use mongodb::bson::{Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use serde_json::{Value, json};
use std::collections::HashMap;

/// A chat with a question in the last minutes is going on now.
const LIVE: i64 = 5 * 60_000;

fn readable(m: &Message) -> bool {
    m.shared || m.status == BLOCKED || m.rating != 0
}

/// A message as managers see it.
pub fn for_managers(m: &Message) -> Value {
    let mut v = shown(m);
    let may = readable(m);
    if let Some(o) = v.as_object_mut() {
        o.insert("readable".into(), may.into());
        if !may {
            o.insert("files".into(), Value::Array(Vec::new()));
        }
        for key in ["remembered", "shared"] {
            o.remove(key);
        }
        for key in ["question", "answer", "comment", "doubt"] {
            let text = o
                .get(key)
                .and_then(Value::as_str)
                .filter(|_| may)
                .map(guard::masked);
            o.insert(key.into(), text.into());
        }
    }
    v
}

impl Desk {
    /// Questions of everybody, newest first.
    pub async fn question_log(&self, q: &HashMap<String, String>) -> ApiResult<Value> {
        let w = self.window(crate::desk::days_of(q)).await?;
        let mut filter = doc! { "org": &self.org, "askedAt": { "$gte": w.since } };
        for key in ["status", "person"] {
            if let Some(v) = pick(q, key) {
                filter.insert(key, v);
            }
        }
        if let Some(t) = pick(q, "tool") {
            filter.insert("tools.name", t);
        }
        if let Some(words) = pick(q, "q") {
            // Only where the words may be read: a search must not say what is in the others.
            let like = contains(words);
            let may = doc! { "$or": [{ "shared": true }, { "status": BLOCKED }, { "rating": { "$ne": 0_i64 } }] };
            let has = doc! { "$or": [{ "question": like.clone() }, { "answer": like }] };
            filter.insert("$and", vec![may, has]);
        }
        let (page, size) = page_of(q);
        let messages = self.store::<Message>(MESSAGES);
        let total = messages.count_documents(filter.clone()).await?;
        let rows = messages
            .find(filter)
            .sort(doc! { "askedAt": -1 })
            .skip(page.saturating_mul(size.unsigned_abs()))
            .limit(size)
            .await?;
        let items: Vec<Value> = read(rows).await?.iter().map(for_managers).collect();
        Ok(
            json!({ "items": items, "total": total, "page": page, "pageSize": size, "rangeDays": w.days }),
        )
    }

    /// Chats of everybody without their words: who, since when, how many questions. `live`: only what goes on now.
    pub async fn chat_log(&self, q: &HashMap<String, String>) -> ApiResult<Value> {
        let live = now_ms() - LIVE;
        let mut filter = doc! { "org": &self.org };
        if let Some(person) = pick(q, "person") {
            filter.insert("person", person);
        }
        let chats = self.store::<Chat>(CHATS);
        let mut going = filter.clone();
        going.insert("updatedAt", doc! { "$gte": live });
        let live_now = chats.count_documents(going.clone()).await?;
        if pick(q, "live") == Some("true") {
            filter = going;
        }
        let (page, size) = page_of(q);
        let total = chats.count_documents(filter.clone()).await?;
        let rows = chats
            .find(filter)
            .sort(doc! { "updatedAt": -1 })
            .skip(page.saturating_mul(size.unsigned_abs()))
            .limit(size)
            .await?;
        let found = read(rows).await?;
        let ids: Vec<&str> = found.iter().map(|c| c.id.as_str()).collect();
        let sums = self
            .store::<Document>(MESSAGES)
            .aggregate([
                doc! { "$match": { "org": &self.org, "chat": { "$in": ids } } },
                doc! { "$sort": { "askedAt": 1 } },
                doc! { "$group": { "_id": "$chat", "questions": { "$sum": 1_i64 }, "tokens": { "$sum": "$tokens" }, "last": { "$last": "$status" } } },
            ])
            .await?;
        let sums: HashMap<String, Document> = read(sums)
            .await?
            .into_iter()
            .map(|d: Document| (d.get_str("_id").unwrap_or_default().to_owned(), d))
            .collect();
        let items: Vec<Value> = found
            .iter()
            .map(|c| {
                let sum = sums.get(&c.id);
                let n = |key: &str| sum.and_then(|d| d.get_i64(key).ok()).unwrap_or_default();
                let mut v = shown(c);
                v["title"] = Value::Null;
                v["questions"] = n("questions").into();
                v["tokens"] = n("tokens").into();
                v["last"] = sum.and_then(|d| d.get_str("last").ok()).into();
                v["live"] = (c.updated_at >= live).into();
                v
            })
            .collect();
        Ok(
            json!({ "items": items, "total": total, "page": page, "pageSize": size, "live": live_now }),
        )
    }

    /// One chat of somebody: every message, with the words where they may be read. Looking is written down.
    pub async fn chat_of_somebody(&self, id: &str) -> ApiResult<Value> {
        let chat = self
            .store::<Chat>(CHATS)
            .find_one(self.named(id))
            .await?
            .ok_or_else(|| ApiError::not_found("That chat no longer exists."))?;
        let messages = self.messages_of(id).await?;
        let read = messages.iter().filter(|m| readable(m)).count();
        let note = format!(
            "Opened a chat of {}; readable messages: {read}",
            chat.person
        );
        self.seal(Entry::new("opened").note(note).on(id, ""))
            .await?;
        let items: Vec<Value> = messages.iter().map(for_managers).collect();
        Ok(
            json!({ "person": chat.person, "createdAt": crate::util::iso(chat.created_at), "messages": items }),
        )
    }
}
