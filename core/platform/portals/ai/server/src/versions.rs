//! Every earlier version of a prompt. Before a prompt's text, title, model or role changes, it is kept as it was, so
//! it can be compared and brought back. Bringing one back makes a new version: nothing is ever lost.

use crate::desk::{Desk, obj};
use crate::util::text_or;
use mongodb::IndexModel;
use mongodb::bson::{Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::{RecordView, Records};
use serde::Serialize;
use serde_json::{Map, Value, json};

const VERSIONS: &str = "_prompt_versions";
/// What makes a new version of a prompt.
const TRACKED: [&str; 4] = ["title", "prompt", "model", "role"];

pub async fn ensure_indexes(records: &Records) -> Result<(), mongodb::error::Error> {
    let newest = IndexModel::builder()
        .keys(doc! { "orgId": 1, "prompt": 1, "version": -1 })
        .build();
    records
        .db
        .collection::<Document>(VERSIONS)
        .create_index(newest)
        .await?;
    Ok(())
}

/// Keeps the prompt as it is now when the new values change what a version is made of.
pub async fn keep_version(
    records: &Records,
    org: &str,
    current: &RecordView,
    new: &Map<String, Value>,
) -> ApiResult<()> {
    if TRACKED
        .iter()
        .all(|k| text_or(&current.values, k) == text_or(new, k))
    {
        return Ok(());
    }
    let mut snapshot = doc! {
        "orgId": org, "prompt": &current.id, "version": current.version, "at": &current.updated_at,
        "by": &current.updated_by,
    };
    for key in TRACKED {
        snapshot.insert(format!("was_{key}"), text_or(&current.values, key));
    }
    records
        .db
        .collection::<Document>(VERSIONS)
        .update_one(
            doc! { "_id": format!("{}:{}", current.id, current.version) },
            doc! { "$setOnInsert": snapshot },
        )
        .upsert(true)
        .await?;
    Ok(())
}

/// One state of a prompt, as the history shows it.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Version {
    pub version: i64,
    pub current: bool,
    pub at: String,
    pub by: String,
    /// What this version changed on the one before it; empty for the oldest one kept.
    pub changed: Vec<String>,
    /// title, prompt, model and role, in the order of [`TRACKED`].
    #[serde(skip)]
    parts: [String; 4],
    pub title: String,
    pub prompt: String,
    pub model: String,
    pub role: String,
}

impl Version {
    fn new(version: i64, current: bool, at: &str, by: &str, parts: [String; 4]) -> Self {
        let [title, prompt, model, role] = parts.clone();
        Self {
            version,
            current,
            at: at.to_owned(),
            by: by.to_owned(),
            changed: Vec::new(),
            parts,
            title,
            prompt,
            model,
            role,
        }
    }
}

/// Says on every version what it changed; `versions` are newest first.
fn mark_changes(versions: &mut [Version]) {
    for i in 1..versions.len() {
        let older = versions[i].parts.clone();
        versions[i - 1].changed = TRACKED
            .iter()
            .zip(versions[i - 1].parts.iter().zip(&older))
            .filter(|(_, (new, old))| new != old)
            .map(|(key, _)| (*key).to_owned())
            .collect();
    }
}

impl Desk {
    async fn versions_of(&self, p: &RecordView) -> ApiResult<Vec<Version>> {
        let now = TRACKED.map(|k| text_or(&p.values, k));
        let mut out = vec![Version::new(
            p.version,
            true,
            &p.updated_at,
            &p.updated_by,
            now,
        )];
        let mut rows = self
            .records
            .db
            .collection::<Document>(VERSIONS)
            .find(doc! { "orgId": &self.org, "prompt": &p.id, "version": { "$lt": p.version } })
            .sort(doc! { "version": -1 })
            .limit(200)
            .await?;
        while rows.advance().await? {
            let d: Document = rows.deserialize_current()?;
            let part = |k: &str| d.get_str(k).unwrap_or_default();
            let was = TRACKED.map(|k| part(&format!("was_{k}")).to_owned());
            let version = d.get_i64("version").unwrap_or(0);
            out.push(Version::new(version, false, part("at"), part("by"), was));
        }
        mark_changes(&mut out);
        Ok(out)
    }

    pub async fn prompt_versions(&self) -> ApiResult<Value> {
        let p = self.prompt().await?;
        Ok(json!({ "items": self.versions_of(&p).await? }))
    }

    /// Bring back an earlier version as a new one.
    pub async fn restore_prompt(&self, version: i64) -> ApiResult<RecordView> {
        let p = self.prompt().await?;
        let old = self
            .versions_of(&p)
            .await?
            .into_iter()
            .find(|v| v.version == version && !v.current)
            .ok_or_else(|| ApiError::not_found("That version no longer exists."))?;
        let values: Map<String, Value> = TRACKED
            .iter()
            .zip(old.parts)
            .map(|(k, v)| ((*k).to_owned(), Value::String(v)))
            .collect();
        self.change_prompt(&p, obj(Value::Object(values))).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn says_what_each_version_changed() {
        let v = |n, title: &str, prompt: &str| {
            let parts = [title, prompt, "", "system"].map(str::to_owned);
            Version::new(n, false, "", "", parts)
        };
        let mut list = vec![v(3, "B", "two"), v(2, "A", "two"), v(1, "A", "one")];
        mark_changes(&mut list);
        let changed: Vec<Vec<String>> = list.into_iter().map(|v| v.changed).collect();
        assert_eq!(changed, [vec!["title"], vec!["prompt"], vec![]]);
    }
}
