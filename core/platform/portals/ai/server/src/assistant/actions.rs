//! Changes the assistant proposes. Nothing happens until the person it answered says yes; they can say no, and take
//! back what can be taken back. A proposal is checked again when it is approved, and grows old after half an hour.

use super::access::{Tool, tool};
use super::audit::Entry;
use super::tools::why_of;
use super::{ACTIONS, new_id, read, shown};
use crate::calls::in_days;
use crate::desk::{Desk, clash, obj, refuse};
use crate::util::now_ms;
use mongodb::bson::{DateTime, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

const WAITS: i64 = 30 * 60_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Detail {
    label: String,
    value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Action {
    #[serde(rename = "_id")]
    pub id: String,
    org: String,
    person: String,
    chat: String,
    message: String,
    tool: String,
    label: String,
    pub summary: String,
    details: Vec<Detail>,
    /// The arguments as JSON text.
    args: String,
    /// `pending`, `running`, `done`, `failed`, `refused`, `expired` or `undone`.
    status: String,
    result: String,
    /// What taking it back needs, as JSON text; empty when it cannot be.
    undo: String,
    at: i64,
    decided_at: i64,
    expire_at: DateTime,
}

fn args_of(text: &str) -> Map<String, Value> {
    serde_json::from_str(text).map(obj).unwrap_or_default()
}

/// An action as the chat shows it.
fn view(a: &Action) -> Value {
    let mut v = shown(a);
    if a.status == "pending" && a.at + WAITS < now_ms() {
        v["status"] = "expired".into();
    }
    v["canUndo"] = (a.status == "done" && !a.undo.is_empty()).into();
    for key in ["args", "undo", "person"] {
        v.as_object_mut().and_then(|o| o.remove(key));
    }
    v
}

impl Desk {
    /// Writes a proposal for the person at the desk, and says what it would do.
    pub async fn propose(
        &self,
        t: &Tool,
        args: &Map<String, Value>,
        chat: &str,
        message: &str,
        keep_days: i64,
    ) -> ApiResult<String> {
        let plan = self.plan(t, args).await?;
        let action = Action {
            id: new_id(),
            org: self.org.clone(),
            person: self.email.clone(),
            chat: chat.into(),
            message: message.into(),
            tool: t.id.into(),
            label: t.label.into(),
            summary: plan.summary,
            details: plan
                .details
                .into_iter()
                .filter(|(_, v)| !v.is_empty())
                .map(|(label, value)| Detail {
                    label: label.into(),
                    value,
                })
                .collect(),
            args: json!(args).to_string(),
            status: "pending".into(),
            result: String::new(),
            undo: String::new(),
            at: now_ms(),
            decided_at: 0,
            expire_at: in_days(keep_days),
        };
        self.store::<Action>(ACTIONS).insert_one(&action).await?;
        self.seal(
            Entry::new("proposed")
                .tool(t.id)
                .note(&action.summary)
                .on(chat, message),
        )
        .await?;
        Ok(action.summary)
    }

    pub async fn actions_of(&self, chat: &str) -> ApiResult<Vec<Value>> {
        let mut filter = self.mine();
        filter.insert("chat", chat);
        let rows = self
            .store::<Action>(ACTIONS)
            .find(filter)
            .sort(doc! { "at": 1 })
            .await?;
        Ok(read(rows).await?.iter().map(view).collect())
    }

    async fn action(&self, id: &str) -> ApiResult<Action> {
        let mut filter = self.mine();
        filter.insert("_id", id);
        let found = self.store::<Action>(ACTIONS).find_one(filter).await?;
        found.ok_or_else(|| ApiError::not_found("That proposal no longer exists."))
    }

    /// Moves an action on, if it is still where it was.
    async fn step(&self, a: &Action, from: &str, set: Document) -> ApiResult<()> {
        let filter = doc! { "_id": &a.id, "org": &self.org, "status": from };
        let done = self
            .store::<Action>(ACTIONS)
            .update_one(filter, doc! { "$set": set })
            .await?;
        if done.matched_count == 0 {
            return Err(clash("This was answered already."));
        }
        Ok(())
    }

    /// The person's answer to a proposal.
    pub async fn decide_action(&self, id: &str, yes: bool) -> ApiResult<Value> {
        let a = self.action(id).await?;
        let sealed = |kind| {
            Entry::new(kind)
                .tool(&a.tool)
                .note(&a.summary)
                .on(&a.chat, &a.message)
        };
        if !yes {
            self.step(
                &a,
                "pending",
                doc! { "status": "refused", "decidedAt": now_ms() },
            )
            .await?;
            self.seal(sealed("refused-change")).await?;
            return Ok(view(&self.action(id).await?));
        }
        if a.at + WAITS < now_ms() {
            return Err(clash("This proposal is too old. Ask again."));
        }
        let s = self.assistant().await?;
        let caps = self.caps(&s).await?;
        let no = tool(&a.tool).and_then(|t| caps.refuses(t, &s, self.manages));
        if let Some(why) = caps.shut.as_deref().or(no) {
            return Err(refuse(why));
        }
        self.step(
            &a,
            "pending",
            doc! { "status": "running", "decidedAt": now_ms() },
        )
        .await?;
        let set = match self.perform(&a.tool, &args_of(&a.args)).await {
            Ok(done) => {
                self.seal(sealed("approved")).await?;
                let undo = done.undo.filter(|_| s.features.undo).map(|u| u.to_string());
                doc! { "status": "done", "result": done.text, "undo": undo.unwrap_or_default() }
            }
            Err(e) => {
                self.seal(sealed("failed")).await?;
                doc! { "status": "failed", "result": why_of(&e) }
            }
        };
        self.step(&a, "running", set).await?;
        Ok(view(&self.action(id).await?))
    }

    pub async fn undo_action(&self, id: &str) -> ApiResult<Value> {
        let a = self.action(id).await?;
        if a.undo.is_empty() {
            return Err(clash("This cannot be undone."));
        }
        self.step(&a, "done", doc! { "status": "running" }).await?;
        if let Err(e) = self.take_back(&a.tool, &args_of(&a.undo)).await {
            self.step(&a, "running", doc! { "status": "done" }).await?;
            return Err(e);
        }
        self.step(&a, "running", doc! { "status": "undone", "undo": "" })
            .await?;
        self.seal(
            Entry::new("undone")
                .tool(&a.tool)
                .note(&a.summary)
                .on(&a.chat, &a.message),
        )
        .await?;
        Ok(view(&self.action(id).await?))
    }

    /// The waiting proposals of the person, whichever chat they are in.
    pub async fn waiting_actions(&self) -> ApiResult<u64> {
        let mut filter = self.mine();
        filter.insert("status", "pending");
        filter.insert("at", doc! { "$gt": now_ms() - WAITS });
        Ok(self
            .store::<Action>(ACTIONS)
            .count_documents(filter)
            .await?)
    }

    pub async fn forget_actions(&self, filter: Document) -> ApiResult<()> {
        self.store::<Action>(ACTIONS).delete_many(filter).await?;
        Ok(())
    }
}
