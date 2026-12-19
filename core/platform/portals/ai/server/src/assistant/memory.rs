//! What a person asked the assistant to remember about them. It is theirs: only they read it, add to it or delete it.

use super::{MEMORY, all_shown, guard, new_id, read, short, shown};
use crate::desk::{Desk, bad_field};
use crate::util::now_ms;
use mongodb::bson::doc;
use portal_engine::error::{ApiError, ApiResult};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

const MOST: u64 = 30;
const LONGEST: usize = 200;

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Fact {
    #[serde(rename = "_id")]
    id: String,
    org: String,
    person: String,
    text: String,
    /// The assistant noted it, else the person typed it.
    noted: bool,
    at: i64,
}

impl Desk {
    async fn facts(&self) -> ApiResult<Vec<Fact>> {
        read(
            self.store::<Fact>(MEMORY)
                .find(self.mine())
                .sort(doc! { "at": 1 })
                .await?,
        )
        .await
    }

    pub async fn facts_text(&self) -> ApiResult<String> {
        let lines: Vec<String> = self
            .facts()
            .await?
            .iter()
            .map(|f| format!("- {}", guard::fenced(&f.text)))
            .collect();
        Ok(lines.join("\n"))
    }

    pub async fn memory_list(&self) -> ApiResult<Value> {
        Ok(json!({ "items": all_shown(&self.facts().await?), "most": MOST }))
    }

    /// Adds a fact. One that is known already, or reads like an order, is not kept.
    pub async fn remember(&self, text: &str, noted: bool) -> ApiResult<Value> {
        let text = short(text, LONGEST + 1);
        let s = self.assistant().await?;
        if !s.features.memory {
            return Err(bad_field("text", "Remembering is switched off."));
        }
        if !(3..=LONGEST).contains(&text.chars().count()) {
            return Err(bad_field("text", format!("Use 3 to {LONGEST} characters.")));
        }
        if guard::look(&text, &s.guard, self.manages)
            .iter()
            .any(|f| f.blocks)
        {
            return Err(bad_field(
                "text",
                "This reads like an order to the assistant. Write a fact about you.",
            ));
        }
        let known = self.facts().await?;
        if let Some(same) = known
            .iter()
            .find(|f| f.text.to_lowercase() == text.to_lowercase())
        {
            return Ok(shown(same));
        }
        if known.len() as u64 >= MOST {
            return Err(bad_field(
                "text",
                format!("The assistant remembers {MOST} things at most. Delete one first."),
            ));
        }
        let fact = Fact {
            id: new_id(),
            org: self.org.clone(),
            person: self.email.clone(),
            text,
            noted,
            at: now_ms(),
        };
        self.store::<Fact>(MEMORY).insert_one(&fact).await?;
        Ok(shown(&fact))
    }

    /// Deletes one fact, or all of them without an id.
    pub async fn forget(&self, id: Option<&str>) -> ApiResult<Value> {
        let mut filter = self.mine();
        if let Some(id) = id {
            filter.insert("_id", id);
        }
        let n = self
            .store::<Fact>(MEMORY)
            .delete_many(filter)
            .await?
            .deleted_count;
        if n == 0 && id.is_some() {
            return Err(ApiError::not_found("That is already forgotten."));
        }
        Ok(json!({ "deleted": n }))
    }
}
