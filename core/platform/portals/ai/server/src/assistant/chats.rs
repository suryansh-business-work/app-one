//! A person's chats: theirs alone to read, rename, rate and delete.

use super::audit::Entry;
use super::files::FILES;
use super::turn::{BLOCKED, Message, QuestionInput, STOPPED, THINKING};
use super::{CHATS, MESSAGES, new_id, read, short, shown};
use crate::calls::{contains, in_days};
use crate::desk::{Desk, bad_field, clash, pick};
use crate::util::now_ms;
use mongodb::bson::{DateTime, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::mcp::schemars;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::time::Duration;

/// The newest chats a list shows.
const LISTED: i64 = 100;
/// How long an AI client waits for its answer.
const PATIENCE: i64 = 100_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Chat {
    #[serde(rename = "_id")]
    pub id: String,
    org: String,
    pub person: String,
    pub title: String,
    pub created_at: i64,
    pub updated_at: i64,
    expire_at: DateTime,
}

#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
pub struct RateInput {
    /// 1, -1, or 0 to take it back.
    pub rating: i64,
    #[serde(default)]
    pub comment: String,
}

impl Desk {
    /// The person's own chat.
    pub async fn chat(&self, id: &str) -> ApiResult<Chat> {
        let mut filter = self.mine();
        filter.insert("_id", id);
        let found = self.store::<Chat>(CHATS).find_one(filter).await?;
        found.ok_or_else(|| ApiError::not_found("That chat no longer exists."))
    }

    pub async fn open_chat(&self, question: &str, days: i64) -> ApiResult<Chat> {
        let now = now_ms();
        let chat = Chat {
            id: new_id(),
            org: self.org.clone(),
            person: self.email.clone(),
            title: short(question.lines().next().unwrap_or_default(), 80),
            created_at: now,
            updated_at: now,
            expire_at: in_days(days),
        };
        self.store::<Chat>(CHATS).insert_one(&chat).await?;
        Ok(chat)
    }

    /// The person's chats, newest first; `q` looks in titles, questions and answers.
    pub async fn chat_list(&self, q: &HashMap<String, String>) -> ApiResult<Value> {
        if !self.assistant().await?.features.history {
            return Ok(json!({ "items": [], "kept": false }));
        }
        let mut filter = self.mine();
        if let Some(words) = pick(q, "q") {
            let like = contains(words);
            let mut said = self.mine();
            let any = vec![
                doc! { "question": like.clone() },
                doc! { "answer": like.clone() },
            ];
            said.insert("$or", any);
            let ids = self
                .store::<Document>(MESSAGES)
                .distinct("chat", said)
                .await?;
            filter.insert(
                "$or",
                vec![doc! { "title": like }, doc! { "_id": { "$in": ids } }],
            );
        }
        let rows = self
            .store::<Chat>(CHATS)
            .find(filter)
            .sort(doc! { "updatedAt": -1 })
            .limit(LISTED)
            .await?;
        let items: Vec<Value> = read(rows).await?.iter().map(chat_view).collect();
        Ok(json!({ "items": items, "kept": true }))
    }

    pub async fn messages_of(&self, chat: &str) -> ApiResult<Vec<Message>> {
        let rows = self
            .store::<Message>(MESSAGES)
            .find(doc! { "org": &self.org, "chat": chat })
            .sort(doc! { "askedAt": 1 })
            .await?;
        read(rows).await
    }

    /// One chat with everything in it.
    pub async fn chat_detail(&self, id: &str) -> ApiResult<Value> {
        let chat = self.chat(id).await?;
        self.drop_lost(id).await?;
        let messages: Vec<Value> = self
            .messages_of(id)
            .await?
            .iter()
            .map(message_view)
            .collect();
        Ok(
            json!({ "chat": chat_view(&chat), "messages": messages, "actions": self.actions_of(id).await? }),
        )
    }

    pub async fn rename_chat(&self, id: &str, title: &str) -> ApiResult<Value> {
        let title = short(title, 81);
        if !(1..=80).contains(&title.chars().count()) {
            return Err(bad_field("title", "Use 1 to 80 characters."));
        }
        let mut chat = self.chat(id).await?;
        self.store::<Chat>(CHATS)
            .update_one(self.named(id), doc! { "$set": { "title": &title } })
            .await?;
        chat.title = title;
        Ok(chat_view(&chat))
    }

    /// Deletes one chat, or all of the person's without an id.
    pub async fn delete_chats(&self, id: Option<&str>) -> ApiResult<Value> {
        let (mut chats, mut inside) = (self.mine(), self.mine());
        if let Some(id) = id {
            self.chat(id).await?;
            chats.insert("_id", id);
            inside.insert("chat", id);
        }
        self.forget_actions(inside.clone()).await?;
        self.store::<Document>(FILES)
            .delete_many(inside.clone())
            .await?;
        self.store::<Message>(MESSAGES).delete_many(inside).await?;
        let n = self
            .store::<Chat>(CHATS)
            .delete_many(chats)
            .await?
            .deleted_count;
        let entry = Entry::new("chat-deleted").note(format!("Chats: {n}"));
        self.seal(entry.on(id.unwrap_or_default(), "")).await?;
        Ok(json!({ "deleted": n }))
    }

    /// The person's own message.
    pub async fn message(&self, id: &str) -> ApiResult<Message> {
        let mut filter = self.mine();
        filter.insert("_id", id);
        let found = self.store::<Message>(MESSAGES).find_one(filter).await?;
        found.ok_or_else(|| ApiError::not_found("That message no longer exists."))
    }

    /// Stops waiting for an answer.
    pub async fn stop_answer(&self, id: &str) -> ApiResult<Value> {
        let m = self.message(id).await?;
        let mut filter = self.named(id);
        filter.insert("status", THINKING);
        let set = doc! { "status": STOPPED, "answer": "You stopped this answer.", "answeredAt": now_ms() };
        let done = self
            .store::<Message>(MESSAGES)
            .update_one(filter, doc! { "$set": set })
            .await?;
        if done.matched_count == 0 {
            return Err(clash("The answer is already there."));
        }
        self.seal(Entry::new("stopped").on(&m.chat, id)).await?;
        self.count_message(id).await?;
        self.tell_chat(&m.chat, id, STOPPED).await;
        Ok(message_view(&self.message(id).await?))
    }

    /// The person's word on an answer. Managers read a rated question and its answer.
    pub async fn rate_answer(&self, id: &str, input: &RateInput) -> ApiResult<Value> {
        if !(-1..=1).contains(&input.rating) {
            return Err(bad_field("rating", "Use 1, -1 or 0."));
        }
        let m = self.message(id).await?;
        if [THINKING, STOPPED, BLOCKED].contains(&m.status.as_str()) {
            return Err(clash("There is no answer to rate."));
        }
        let (comment, review) = if input.rating == 0 {
            (String::new(), "")
        } else {
            (short(&input.comment, 500), "open")
        };
        let set =
            doc! { "rating": input.rating, "comment": comment, "review": review, "reviewNote": "" };
        self.store::<Message>(MESSAGES)
            .update_one(self.named(id), doc! { "$set": set })
            .await?;
        let entry = Entry::new("rated").note(input.rating.to_string());
        self.seal(entry.on(&m.chat, id)).await?;
        self.count_message(id).await?;
        Ok(message_view(&self.message(id).await?))
    }

    /// Asks and waits for the answer, for AI clients that cannot listen.
    pub async fn ask_and_wait(&self, input: &QuestionInput) -> ApiResult<Value> {
        let mut m = self.ask_assistant(input).await?;
        let until = now_ms() + PATIENCE;
        while m.status == THINKING && now_ms() < until {
            tokio::time::sleep(Duration::from_millis(200)).await;
            m = self.message(&m.id).await?;
        }
        let actions = self.actions_of(&m.chat).await?;
        Ok(json!({ "message": message_view(&m), "actions": actions }))
    }
}

fn without(mut v: Value, keys: &[&str]) -> Value {
    if let Some(o) = v.as_object_mut() {
        keys.iter().for_each(|k| {
            o.remove(*k);
        });
    }
    v
}

fn chat_view(c: &Chat) -> Value {
    without(shown(c), &["person"])
}

/// A message as its own person sees it.
pub fn message_view(m: &Message) -> Value {
    without(shown(m), &["person", "role", "reviewNote"])
}
