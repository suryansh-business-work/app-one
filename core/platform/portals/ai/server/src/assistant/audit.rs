//! The assistant's audit: every question, tool, change, violation and setting, one row after the other. Each row is
//! sealed with a hash over its own content and the seal of the row before it, so a row that was changed, taken out or
//! slipped in later shows. Rows are only ever added. They say what happened, not what people wrote; the one
//! exception is a message the guard stopped, whose words are kept with secrets hidden.

use super::guard::Finding;
use super::{AUDIT, AUDIT_HEADS, guard, read, short, shown};
use crate::calls::page_of;
use crate::desk::{Desk, clash, pick};
use crate::util::now_ms;
use mongodb::bson::{Document, doc};
use mongodb::options::FindOptions;
use portal_engine::error::ApiResult;
use portal_engine::links::token_hash;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;

const TRIES: usize = 40;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Row {
    #[serde(rename = "_id")]
    id: String,
    org: String,
    seq: i64,
    pub at: i64,
    kind: String,
    person: String,
    role: String,
    note: String,
    tool: String,
    chat: String,
    message: String,
    /// `info`, `warning` or `serious`.
    level: String,
    /// What kind of violation it was, if it was one.
    violation: String,
    prev: String,
    hash: String,
}

impl Row {
    fn seal_of(&self) -> String {
        let parts = json!([
            self.org,
            self.seq,
            self.at,
            self.kind,
            self.person,
            self.role,
            self.note,
            self.tool,
            self.chat,
            self.message,
            self.level,
            self.violation,
            self.prev
        ]);
        token_hash(&parts.to_string())
    }

    fn intact(&self) -> bool {
        self.hash == self.seal_of()
    }
}

/// One thing to write down.
#[derive(Debug, Clone, Default)]
pub struct Entry {
    kind: &'static str,
    note: String,
    tool: String,
    chat: String,
    message: String,
    level: &'static str,
    violation: &'static str,
}

impl Entry {
    pub fn new(kind: &'static str) -> Self {
        Self {
            kind,
            level: "info",
            ..Self::default()
        }
    }

    pub fn note(mut self, note: impl Into<String>) -> Self {
        self.note = short(&note.into(), 600);
        self
    }

    pub fn tool(mut self, tool: &str) -> Self {
        tool.clone_into(&mut self.tool);
        self
    }

    /// Where in the chats it happened.
    pub fn on(mut self, chat: &str, message: &str) -> Self {
        chat.clone_into(&mut self.chat);
        message.clone_into(&mut self.message);
        self
    }

    pub fn severe(mut self, yes: bool) -> Self {
        if yes {
            self.level = "serious";
        }
        self
    }

    /// Something against the rules: `kind` is one of the guard's.
    pub fn violation(mut self, kind: &'static str, serious: bool) -> Self {
        self.violation = kind;
        self.level = if serious { "serious" } else { "warning" };
        self
    }
}

/// The rules a text broke, for a row's note.
pub fn labels(found: &[Finding]) -> String {
    found.iter().map(|f| f.label).collect::<Vec<_>>().join("; ")
}

/// What a list of the audit may be narrowed to.
fn narrowed(desk: &Desk, q: &HashMap<String, String>) -> Document {
    let mut filter = doc! { "org": &desk.org };
    match pick(q, "show") {
        Some("violations") => filter.insert("violation", doc! { "$ne": "" }),
        Some("changes") => filter.insert(
            "kind",
            doc! { "$in": ["proposed", "approved", "failed", "refused-change", "undone"] },
        ),
        Some("rules") => filter.insert(
            "kind",
            doc! { "$in": ["settings", "stop", "access", "article", "note"] },
        ),
        _ => None,
    };
    for key in ["person", "kind", "violation", "chat"] {
        if let Some(v) = pick(q, key) {
            filter.insert(key, v);
        }
    }
    filter
}

impl Desk {
    /// Adds a row for the person at the desk.
    pub async fn seal(&self, e: Entry) -> ApiResult<()> {
        let rows = self.store::<Row>(AUDIT);
        for _ in 0..TRIES {
            let last = rows
                .find_one(doc! { "org": &self.org })
                .sort(doc! { "seq": -1 })
                .await?
                .unwrap_or_default();
            let seq = last.seq + 1;
            let mut row = Row {
                id: format!("{}|{seq}", self.org),
                org: self.org.clone(),
                seq,
                at: now_ms().max(last.at),
                kind: e.kind.into(),
                person: self.email.clone(),
                role: self.role().into(),
                note: e.note.clone(),
                tool: e.tool.clone(),
                chat: e.chat.clone(),
                message: e.message.clone(),
                level: e.level.into(),
                violation: e.violation.into(),
                prev: last.hash,
                hash: String::new(),
            };
            row.hash = row.seal_of();
            // Two rows at once want the same number: one of them takes the next.
            if rows.insert_one(&row).await.is_ok() {
                self.store::<Document>(AUDIT_HEADS)
                    .update_one(doc! { "_id": &self.org }, doc! { "$max": { "seq": seq } })
                    .upsert(true)
                    .await?;
                return Ok(());
            }
        }
        Err(clash("The assistant is very busy. Try again in a moment."))
    }

    pub async fn audit_list(&self, q: &HashMap<String, String>) -> ApiResult<Value> {
        let filter = narrowed(self, q);
        let (page, size) = page_of(q);
        let rows = self.store::<Row>(AUDIT);
        let total = rows.count_documents(filter.clone()).await?;
        let options = FindOptions::builder()
            .sort(doc! { "seq": -1 })
            .skip(page * size.unsigned_abs())
            .limit(size)
            .build();
        let found = read(rows.find(filter).with_options(options).await?).await?;
        let items: Vec<Value> = found
            .iter()
            .map(|r| {
                let mut v = shown(r);
                v["intact"] = r.intact().into();
                v
            })
            .collect();
        Ok(json!({ "items": items, "total": total, "page": page, "pageSize": size }))
    }

    /// Reads the whole audit and checks every seal. `broken` names the first rows that do not fit.
    pub async fn verify_audit(&self) -> ApiResult<Value> {
        let mut rows = self
            .store::<Row>(AUDIT)
            .find(doc! { "org": &self.org })
            .sort(doc! { "seq": 1 })
            .await?;
        let (mut seq, mut prev, mut checked) = (0_i64, String::new(), 0_u64);
        let mut broken: Vec<i64> = Vec::new();
        while rows.advance().await? {
            let row: Row = rows.deserialize_current()?;
            if !row.intact() || row.seq != seq + 1 || row.prev != prev {
                broken.push(row.seq);
            }
            (seq, prev) = (row.seq, row.hash.clone());
            checked += 1;
        }
        let head = self
            .store::<Document>(AUDIT_HEADS)
            .find_one(doc! { "_id": &self.org })
            .await?
            .and_then(|d| d.get_i64("seq").ok())
            .unwrap_or_default();
        // Rows cut off the end leave nothing behind but the number.
        if head > seq {
            broken.push(seq + 1);
        }
        let count = broken.len();
        broken.truncate(20);
        Ok(
            json!({ "checked": checked, "intact": count == 0, "broken": broken, "brokenCount": count }),
        )
    }

    /// The person's violations since `since`, leaving out plain "too many questions".
    pub async fn violations_since(&self, since: i64) -> ApiResult<u64> {
        let filter = doc! {
            "org": &self.org, "person": &self.email, "at": { "$gte": since },
            "violation": { "$in": [guard::ORDERS, guard::ROLE, guard::TOOL] }, "level": "serious",
        };
        Ok(self.store::<Row>(AUDIT).count_documents(filter).await?)
    }
}
