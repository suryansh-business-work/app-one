//! What an organization decided about Intel (`_intel_settings`), how its AI last answered (`_intel_state`) and how
//! many questions each person asked today (`_intel_days`).

use crate::audit;
use crate::known::is_source;
use crate::reach::{Reach, managers_only, viewer};
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::get;
use axum::{Json, Router};
use mongodb::bson::{DateTime, Document, doc};
use mongodb::options::{IndexOptions, ReturnDocument};
use mongodb::{Database, IndexModel};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::values::FieldErrors;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::time::Duration;

pub const SETTINGS: &str = "_intel_settings";
pub const STATE: &str = "_intel_state";
const DAYS: &str = "_intel_days";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Settings {
    /// What the assistant is called, at most 40 characters.
    pub assistant_name: String,
    /// Extra instructions for every answer: tone, language, words the business uses. At most 2000 characters.
    pub instructions: String,
    /// Questions offered on the start screen, at most 6. Empty: made from the sources.
    pub suggestions: Vec<String>,
    /// What a new question starts with: quick or thorough.
    pub depth: String,
    /// Leave records out of answers whose text reads like orders to an AI.
    pub leave_out_suspicious: bool,
    /// May members (not owners and admins) ask the AI? They can always search.
    pub members_ask: bool,
    /// The portals members may use as sources, out of those they can open. Empty: all of those.
    pub member_portals: Vec<String>,
    /// The most questions one person may ask in a day; 0 for no limit.
    pub daily_questions: u32,
    /// Portals nobody finds or is quoted records of.
    pub sources_off: Vec<String>,
    /// May members write notes for everyone? If not, theirs wait as suggestions for an owner or admin.
    #[serde(default = "yes")]
    pub members_publish: bool,
    /// The version read: saving an older one is refused.
    pub version: i64,
}

/// Settings saved before there was a choice let members write for everyone.
const fn yes() -> bool {
    true
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            assistant_name: "Intel".into(),
            instructions: String::new(),
            suggestions: Vec::new(),
            depth: "quick".into(),
            leave_out_suspicious: true,
            members_ask: true,
            member_portals: Vec::new(),
            daily_questions: 0,
            sources_off: Vec::new(),
            members_publish: true,
            version: 0,
        }
    }
}

pub const DEPTHS: [&str; 2] = ["quick", "thorough"];

impl Settings {
    /// The same settings with spaces trimmed and empty suggestions gone, or what is wrong with them.
    fn checked(mut self) -> ApiResult<Self> {
        let mut wrong = FieldErrors::new();
        self.assistant_name = self.assistant_name.trim().to_owned();
        self.instructions = self.instructions.trim().to_owned();
        self.suggestions = self
            .suggestions
            .iter()
            .map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))
            .filter(|s| !s.is_empty())
            .collect();
        for list in [&mut self.member_portals, &mut self.sources_off] {
            list.sort();
            list.dedup();
        }
        if !(1..=40).contains(&self.assistant_name.chars().count()) {
            wrong.insert("assistantName".into(), "Use 1 to 40 characters.".into());
        }
        if self.instructions.chars().count() > 2000 {
            wrong.insert("instructions".into(), "Use at most 2000 characters.".into());
        }
        if self.suggestions.len() > 6 || self.suggestions.iter().any(|s| s.chars().count() > 200) {
            wrong.insert(
                "suggestions".into(),
                "Use at most 6 questions of at most 200 characters.".into(),
            );
        }
        if !DEPTHS.contains(&self.depth.as_str()) {
            wrong.insert("depth".into(), "Choose quick or thorough.".into());
        }
        if self.daily_questions > 10_000 {
            wrong.insert("dailyQuestions".into(), "Use at most 10000.".into());
        }
        for (key, list) in [
            ("memberPortals", &self.member_portals),
            ("sourcesOff", &self.sources_off),
        ] {
            if let Some(bad) = list.iter().find(|id| !is_source(id)) {
                wrong.insert(key.into(), format!("{bad} is not a source."));
            }
        }
        if wrong.is_empty() {
            Ok(self)
        } else {
            Err(ApiError::invalid(wrong))
        }
    }
}

pub async fn ensure_indexes(db: &Database) -> Result<(), mongodb::error::Error> {
    db.collection::<Document>(DAYS)
        .create_index(
            IndexModel::builder()
                .keys(doc! { "at": 1 })
                .options(
                    IndexOptions::builder()
                        .expire_after(Duration::from_secs(3 * 86_400))
                        .build(),
                )
                .build(),
        )
        .await
        .map(|_| ())
}

pub async fn load(db: &Database, org: &str) -> ApiResult<Settings> {
    let row = db
        .collection::<Document>(SETTINGS)
        .find_one(doc! { "_id": org })
        .await?;
    Ok(row
        .and_then(|d| d.get_str("json").ok().map(str::to_owned))
        .and_then(|j| serde_json::from_str(&j).ok())
        .unwrap_or_default())
}

/// Saves the settings an admin sent. An older version than the saved one is a conflict.
pub async fn save(db: &Database, org: &str, by: &str, input: Settings) -> ApiResult<Settings> {
    let mut s = input.checked()?;
    let current = load(db, org).await?;
    if current.version != s.version {
        return Err(ApiError::conflict(json!(current)));
    }
    s.version += 1;
    let body = serde_json::to_string(&s).map_err(|e| ApiError::internal(&e))?;
    let set =
        doc! { "json": body, "version": s.version, "updatedBy": by, "updatedAt": DateTime::now() };
    let coll = db.collection::<Document>(SETTINGS);
    let saved = if current.version == 0 {
        let mut row = set;
        row.insert("_id", org);
        coll.insert_one(row).await.is_ok()
    } else {
        coll.update_one(
            doc! { "_id": org, "version": current.version },
            doc! { "$set": set },
        )
        .await?
        .matched_count
            == 1
    };
    if saved {
        Ok(s)
    } else {
        Err(ApiError::conflict(json!(load(db, org).await?)))
    }
}

/// [`save`] by an owner or admin, with a line in the audit that names what changed.
pub async fn change(db: &Database, reach: &Reach, input: Settings) -> ApiResult<Settings> {
    managers_only(reach)?;
    let saved = save(db, &reach.org, &reach.email, input).await?;
    let (old, new) = (json!(reach.settings), json!(saved));
    let changed: Vec<&str> = new
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(key, value)| *key != "version" && old[key.as_str()] != **value)
        .map(|(key, _)| key.as_str())
        .collect();
    audit::note(db, reach, "settings", &changed.join(", ")).await;
    Ok(saved)
}

/// How the organization's AI last answered Intel: `{ state, message, at }`; state `unknown` before the first call.
pub async fn ai_state(db: &Database, org: &str) -> ApiResult<Value> {
    let row = db
        .collection::<Document>(STATE)
        .find_one(doc! { "_id": org })
        .await?
        .unwrap_or_default();
    Ok(json!({
        "state": row.get_str("state").unwrap_or("unknown"),
        "message": row.get_str("message").unwrap_or_default(),
        "at": row.get_i64("stateAt").ok(),
    }))
}

pub async fn remember(db: &Database, org: &str, set: Document) -> ApiResult<()> {
    db.collection::<Document>(STATE)
        .update_one(doc! { "_id": org }, doc! { "$set": set })
        .upsert(true)
        .await?;
    Ok(())
}

pub async fn remember_ai(db: &Database, org: &str, state: &str, message: &str) -> ApiResult<()> {
    let now = DateTime::now().timestamp_millis();
    remember(
        db,
        org,
        doc! { "state": state, "message": message, "stateAt": now },
    )
    .await
}

fn day_id(org: &str, person: &str) -> String {
    let today: String = DateTime::now()
        .try_to_rfc3339_string()
        .unwrap_or_default()
        .chars()
        .take(10)
        .collect();
    format!("{org}|{person}|{today}")
}

/// How many questions the person has left today; `None` without a limit.
pub async fn left_today(db: &Database, reach: &Reach) -> ApiResult<Option<u32>> {
    if reach.settings.daily_questions == 0 {
        return Ok(None);
    }
    let row = db
        .collection::<Document>(DAYS)
        .find_one(doc! { "_id": day_id(&reach.org, &reach.email) })
        .await?;
    let asked = row.and_then(|d| d.get_i64("n").ok()).unwrap_or(0);
    let left = i64::from(reach.settings.daily_questions) - asked;
    Ok(Some(u32::try_from(left).unwrap_or(0)))
}

/// Counts one question and refuses it when the person used up the day.
pub async fn count_question(db: &Database, reach: &Reach) -> ApiResult<()> {
    if !reach.settings.members_ask && !reach.manager {
        return Err(ApiError::forbidden(
            "Asking is for owners and admins in this organization. You can still search.",
        ));
    }
    let limit = reach.settings.daily_questions;
    let row = db
        .collection::<Document>(DAYS)
        .find_one_and_update(
            doc! { "_id": day_id(&reach.org, &reach.email) },
            doc! { "$inc": { "n": 1_i64 }, "$setOnInsert": { "at": DateTime::now() } },
        )
        .upsert(true)
        .return_document(ReturnDocument::After)
        .await?;
    let n = row.and_then(|d| d.get_i64("n").ok()).unwrap_or(1);
    if limit > 0 && n > i64::from(limit) {
        return Err(ApiError::new(
            StatusCode::TOO_MANY_REQUESTS,
            format!(
                "You asked {limit} questions today, the most one person may ask. Search still works."
            ),
        ));
    }
    Ok(())
}

pub fn router() -> Router<AppState> {
    Router::new().route("/o/{org}/intel/settings", get(show).put(store))
}

async fn show(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Settings>> {
    let reach = viewer(&s, &headers, &org).await?;
    managers_only(&reach)?;
    Ok(Json(reach.settings))
}

async fn store(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(body): Json<Settings>,
) -> ApiResult<Json<Settings>> {
    let reach = viewer(&s, &headers, &org).await?;
    Ok(Json(change(&s.records.db, &reach, body).await?))
}
