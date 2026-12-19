//! Handing a question over to people: the person says what is missing, sends the chat along if they want to, and a
//! manager answers. The answer stands in the chat and goes to the person by email. A handover is a record
//! (`assistant-handovers`), so other portals hear of it through its events; the conversation is private to this one.

use super::audit::Entry;
use super::{guard, short};
use crate::allowances::{Mail, admins, queue};
use crate::desk::{Desk, bad_field, clash, now_iso, obj, refuse};
use crate::util::{now_ms, same_email, text, text_or};
use portal_engine::error::ApiResult;
use portal_engine::mcp::schemars;
use portal_engine::records::RecordView;
use serde::Deserialize;
use serde_json::{Value, json};

pub const HANDOVERS: &str = "assistant-handovers";
/// Questions and answers of the chat that go along.
const ALONG: usize = 10;

#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct HandoverInput {
    pub chat: String,
    /// What the person still needs.
    pub need: String,
    /// The managers may read the chat up to now.
    #[serde(default)]
    pub with_chat: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AnswerInput {
    pub answer: String,
}

impl Desk {
    /// Asks the managers. One open handover per chat.
    pub async fn hand_over(&self, input: &HandoverInput) -> ApiResult<RecordView> {
        if !self.assistant().await?.features.handover {
            return Err(refuse("Handing over is switched off."));
        }
        let need = input.need.trim();
        if !(10..=2000).contains(&need.chars().count()) {
            return Err(bad_field(
                "need",
                "Say what you need, in 10 to 2000 characters.",
            ));
        }
        let chat = self.chat(&input.chat).await?;
        let open = obj(json!({ "chat": chat.id, "status": "open" }));
        if !self
            .records
            .all(&self.org, HANDOVERS, &open)
            .await?
            .is_empty()
        {
            return Err(clash("This chat is already with the admins."));
        }
        let mut said = String::new();
        if input.with_chat {
            let messages = self.messages_of(&chat.id).await?;
            let last = messages.len().saturating_sub(ALONG);
            let lines: Vec<String> = messages[last..]
                .iter()
                .map(|m| {
                    format!(
                        "Question: {}\nAnswer: {}",
                        guard::masked(&m.question),
                        guard::masked(&m.answer)
                    )
                })
                .collect();
            said = lines.join("\n\n");
        }
        let values = obj(json!({
            "title": short(need.lines().next().unwrap_or_default(), 120), "person": self.email, "need": need,
            "conversation": (!said.is_empty()).then_some(said), "chat": chat.id, "status": "open",
        }));
        let saved = self.create(HANDOVERS, &values).await?;
        self.seal(
            Entry::new("handover")
                .note("Asked the admins")
                .on(&chat.id, ""),
        )
        .await?;
        let subject = format!("{} needs help from an admin", self.email);
        let body = format!("{need}\n\nAnswer it under Assistant, Handed over in the AI portal.");
        for to in admins(&self.records, &self.org, &self.limit_settings().await?).await? {
            if !same_email(&to, &self.email) {
                self.mail_handover(&to, &subject, &body).await?;
            }
        }
        Ok(saved)
    }

    async fn mail_handover(&self, to: &str, subject: &str, body: &str) -> ApiResult<()> {
        let mail = Mail {
            about: "handover",
            recipient: to,
            scope: "person",
            target: &self.email,
            period: &now_iso(),
            subject,
            body,
        };
        queue(&self.records, &self.org, &self.email, mail).await
    }

    /// The manager's answer to the handover of the address.
    pub async fn answer_handover(&self, input: &AnswerInput) -> ApiResult<RecordView> {
        let answer = input.answer.trim();
        if !(2..=4000).contains(&answer.chars().count()) {
            return Err(bad_field(
                "answer",
                "Write an answer of 2 to 4000 characters.",
            ));
        }
        let now = self.open_handover().await?;
        let set = json!({ "status": "answered", "answer": answer, "answeredBy": self.email, "answeredAt": now_iso() });
        let saved = self.patch(HANDOVERS, &now, obj(set)).await?;
        let person = text_or(&now.values, "person");
        self.seal(Entry::new("handover").note(format!("Answered {person}")))
            .await?;
        let body = format!("You asked: {}\n\n{answer}", text_or(&now.values, "need"));
        self.mail_handover(&person, "An admin answered your question", &body)
            .await?;
        Ok(saved)
    }

    /// Closes a handover without an answer: the manager's note, or the person does not need it any more.
    pub async fn close_handover(&self) -> ApiResult<RecordView> {
        let now = self.open_handover().await?;
        let set = json!({ "status": "closed", "answeredBy": self.email, "answeredAt": now_iso() });
        let saved = self.patch(HANDOVERS, &now, obj(set)).await?;
        self.seal(Entry::new("handover").note("Closed without an answer"))
            .await?;
        Ok(saved)
    }

    async fn open_handover(&self) -> ApiResult<RecordView> {
        let found = self.one(HANDOVERS, "question").await?;
        let own = text(&found.values, "person").is_some_and(|p| same_email(&p, &self.email));
        if !own {
            self.managers_only()?;
        }
        if text_or(&found.values, "status") != "open" {
            return Err(clash("This was answered or closed already."));
        }
        Ok(found)
    }

    /// The handovers of one chat, for the chat page.
    pub async fn handovers_of(&self, chat: &str) -> ApiResult<Vec<Value>> {
        let of = obj(json!({ "chat": chat, "person": self.email }));
        let rows = self.records.all(&self.org, HANDOVERS, &of).await?;
        Ok(rows.iter().map(handover_view).collect())
    }

    /// The person's handovers answered since a moment.
    pub async fn answered_handovers(&self, since: i64) -> ApiResult<Vec<RecordView>> {
        let of = obj(json!({ "person": self.email, "status": "answered" }));
        let mut rows = self.records.all(&self.org, HANDOVERS, &of).await?;
        rows.retain(|r| {
            crate::calls::moment(text(&r.values, "answeredAt").as_deref()) >= since.min(now_ms())
        });
        Ok(rows)
    }
}

fn handover_view(r: &RecordView) -> Value {
    let part = |key: &str| text(&r.values, key);
    json!({ "id": r.id, "need": part("need"), "status": part("status"), "answer": part("answer"),
        "answeredBy": part("answeredBy"), "answeredAt": part("answeredAt"), "withChat": part("conversation").is_some(),
        "at": r.created_at })
}
