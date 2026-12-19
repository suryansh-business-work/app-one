//! What people thought of answers, and what managers do about it: accept it and improve an article, or put it aside.

use super::audit::Entry;
use super::log::for_managers;
use super::turn::Message;
use super::{MESSAGES, read, short};
use crate::calls::page_of;
use crate::desk::{Desk, bad_field, clash, pick};
use mongodb::bson::doc;
use portal_engine::error::ApiResult;
use portal_engine::mcp::schemars;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::HashMap;

#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
pub struct ReviewInput {
    /// `accepted`, `dismissed`, or `open` to look at it again.
    pub review: String,
    #[serde(default)]
    pub note: String,
}

impl Desk {
    /// Rated answers, newest first, with the question: whoever rates an answer is told that managers read it.
    pub async fn feedback_list(&self, q: &HashMap<String, String>) -> ApiResult<Value> {
        let messages = self.store::<Message>(MESSAGES);
        let mut counts = Map::new();
        for review in ["open", "accepted", "dismissed"] {
            let n = messages
                .count_documents(doc! { "org": &self.org, "review": review })
                .await?;
            counts.insert(review.into(), n.into());
        }
        let mut filter = doc! { "org": &self.org, "review": pick(q, "review").unwrap_or("open") };
        match pick(q, "rating") {
            Some("up") => filter.insert("rating", 1_i64),
            Some("down") => filter.insert("rating", -1_i64),
            _ => None,
        };
        let (page, size) = page_of(q);
        let total = messages.count_documents(filter.clone()).await?;
        let rows = messages
            .find(filter)
            .sort(doc! { "askedAt": -1 })
            .skip(page.saturating_mul(size.unsigned_abs()))
            .limit(size)
            .await?;
        let items: Vec<Value> = read(rows).await?.iter().map(for_managers).collect();
        Ok(
            json!({ "items": items, "total": total, "page": page, "pageSize": size, "counts": counts }),
        )
    }

    pub async fn review_feedback(&self, id: &str, input: &ReviewInput) -> ApiResult<Value> {
        if !["open", "accepted", "dismissed"].contains(&input.review.as_str()) {
            return Err(bad_field("review", "Pick accepted, dismissed or open."));
        }
        let messages = self.store::<Message>(MESSAGES);
        let mut filter = self.named(id);
        filter.insert("rating", doc! { "$ne": 0_i64 });
        let set = doc! { "review": &input.review, "reviewNote": short(&input.note, 500) };
        let done = messages.update_one(filter, doc! { "$set": set }).await?;
        if done.matched_count == 0 {
            return Err(clash("This answer is no longer rated."));
        }
        self.seal(Entry::new("reviewed").note(&input.review).on("", id))
            .await?;
        let saved = messages.find_one(self.named(id)).await?;
        Ok(saved.as_ref().map(for_managers).unwrap_or_default())
    }
}
