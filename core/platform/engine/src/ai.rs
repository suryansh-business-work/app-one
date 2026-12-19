//! AI calls from a portal (README "AI"): named prompts each organization may edit, switch off and reset; usage
//! limits per person and per organization; and answers as text or as JSON checked against a schema.
//!
//! Portals never hold provider keys. A call goes the way every outgoing message goes: the portal queues an
//! `<portal>.ai-requests.created` event (record-shaped, `values.channel = "ai"`), the Integrations portal runs it on
//! the organization's default AI connection and records a delivery whose `source` is
//! `<portal>.ai-requests:<request id>`; the portal reads the answer from the `integrations.ai-answers.created` event
//! with the same `source` (`values.answer`, or `values.error` with status `failed`). The answer itself is not kept
//! in Integrations: its delivery only says which model answered, for whom and how many tokens it took.
//! See README "AI requests (contract for Integrations)".
//!
//! ```ignore
//! fn ai_prompts(&self) -> Vec<PromptDef> {
//!     vec![
//!         PromptDef::system("lead-quality.system", "Lead quality: rules", "You score venues …"),
//!         PromptDef::user("lead-quality.user", "Lead quality: lead", "Score {{lead}}").require(&["lead"]),
//!     ]
//! }
//! #[derive(Deserialize, JsonSchema)] struct Score { score: u8, reasons: Vec<String> }
//! let s: Score = records.ai().ask_json(&org, AiAsk::new("lead-quality.user")
//!     .system("lead-quality.system").var("lead", lead_json).by(&user.email)).await?;
//! ```

use crate::error::{ApiError, ApiResult};
use crate::events::{Envelope, OUTBOX};
use crate::http::{AppState, limited};
use crate::records::Records;
use crate::values::civil_from_days;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use futures::TryStreamExt;
use mongodb::IndexModel;
use mongodb::bson::{Bson, DateTime, Document, doc};
use mongodb::options::{IndexOptions, ReturnDocument};
use schemars::JsonSchema;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Map, Value, json};
use std::sync::OnceLock;
use std::time::Duration;

pub const PROMPTS: &str = "_ai_prompts";
pub const SETTINGS: &str = "_ai_settings";
pub const USAGE: &str = "_ai_usage";
pub const REQUESTS: &str = "_ai_requests";
/// The longest prompt text an organization may save.
pub const CONTENT_MAX: usize = 20_000;
/// The default UTC offset of usage periods: India (UTC+5:30).
pub const DEFAULT_OFFSET: i32 = 330;
/// The most pictures one question holds, and their size together.
pub const IMAGES_MAX: usize = 4;
pub const IMAGE_BYTES_MAX: usize = 3 * 1024 * 1024;
const POLL: Duration = Duration::from_millis(250);
/// How an Integrations portal that does not know the `ask` of a request refuses it (see [`AiAsk::wants`]).
const EMPTY: &str = "The question is empty.";
const ORG_TOTAL: &str = "*";

/// Who a prompt speaks as.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    System,
    User,
}

impl Role {
    fn as_str(self) -> &'static str {
        match self {
            Self::System => "system",
            Self::User => "user",
        }
    }
}

/// A prompt the portal ships (`Extension::ai_prompts`); organizations may change its text.
#[derive(Debug, Clone)]
pub struct PromptDef {
    pub(crate) key: String,
    name: String,
    description: String,
    role: Role,
    content: String,
    required: Vec<String>,
    model: Option<String>,
}

impl PromptDef {
    fn new(role: Role, key: &str, name: &str, content: &str) -> Self {
        Self {
            key: key.to_owned(),
            name: name.to_owned(),
            description: String::new(),
            role,
            content: content.to_owned(),
            required: Vec::new(),
            model: None,
        }
    }

    /// The rules the model follows (sent as the system message).
    pub fn system(key: &str, name: &str, content: &str) -> Self {
        Self::new(Role::System, key, name, content)
    }

    /// The request itself, with `{{placeholders}}` filled per call.
    pub fn user(key: &str, name: &str, content: &str) -> Self {
        Self::new(Role::User, key, name, content)
    }

    /// What it is for, shown to admins next to the text.
    pub fn describe(mut self, text: &str) -> Self {
        text.clone_into(&mut self.description);
        self
    }

    /// Placeholders an edited text must keep (`{{lead}}`).
    pub fn require(mut self, names: &[&str]) -> Self {
        self.required = names.iter().map(|n| (*n).to_owned()).collect();
        self
    }

    /// A model to ask for instead of the connection's default.
    pub fn model(mut self, model: &str) -> Self {
        self.model = Some(model.to_owned());
        self
    }
}

fn key_ok(key: &str) -> bool {
    (2..=80).contains(&key.len())
        && key.starts_with(|c: char| c.is_ascii_lowercase())
        && key
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || "-_.".contains(c))
}

/// Checks the prompts at startup: keys, uniqueness, and that the shipped text keeps its required placeholders.
pub(crate) fn check(prompts: &[PromptDef]) -> Result<(), String> {
    let mut seen = std::collections::HashSet::new();
    for p in prompts {
        if !key_ok(&p.key) {
            return Err(format!(
                "AI prompt \"{}\": keys are lowercase letters, digits, - _ and . (2 to 80 characters)",
                p.key
            ));
        }
        if !seen.insert(p.key.as_str()) {
            return Err(format!("AI prompt \"{}\" is declared twice", p.key));
        }
        if let Some(missing) = missing_required(&p.content, &p.required).first() {
            return Err(format!(
                "AI prompt \"{}\" does not use its required placeholder {{{{{missing}}}}}",
                p.key
            ));
        }
    }
    Ok(())
}

fn placeholder_re() -> &'static regex::Regex {
    static RE: OnceLock<regex::Regex> = OnceLock::new();
    RE.get_or_init(|| {
        regex::Regex::new(r"\{\{\s*([A-Za-z0-9_.\-]+)\s*\}\}").expect("placeholder pattern")
    })
}

/// The placeholders a text uses, in order, without repeats.
pub fn placeholders(text: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for c in placeholder_re().captures_iter(text) {
        let name = c[1].to_owned();
        if !out.contains(&name) {
            out.push(name);
        }
    }
    out
}

fn missing_required(text: &str, required: &[String]) -> Vec<String> {
    let used = placeholders(text);
    required
        .iter()
        .filter(|r| !used.contains(r))
        .cloned()
        .collect()
}

/// A value as prompt text: strings as they are, anything else as JSON.
fn as_text(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Null => String::new(),
        other => serde_json::to_string_pretty(other).unwrap_or_default(),
    }
}

/// Fills `{{name}}` from `vars`; placeholders without a value stay as written and are listed in the second part.
pub fn render(text: &str, vars: &Map<String, Value>) -> (String, Vec<String>) {
    let mut missing: Vec<String> = Vec::new();
    let out = placeholder_re().replace_all(text, |c: &regex::Captures<'_>| {
        let name = &c[1];
        if let Some(v) = vars.get(name) {
            as_text(v)
        } else {
            if !missing.iter().any(|m| m == name) {
                missing.push(name.to_owned());
            }
            c[0].to_owned()
        }
    });
    (out.into_owned(), missing)
}

/// An organization's AI settings (README `AiSettings`).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSettings {
    pub enabled: bool,
    /// `day`, `week` (ISO, from Monday) or `month`.
    pub period: String,
    pub utc_offset_minutes: i32,
    /// Limits per period; 0 = no limit.
    pub org_calls: u64,
    pub person_calls: u64,
    pub org_tokens: u64,
    pub person_tokens: u64,
    /// How long a call waits for its answer (5 to 120 seconds).
    pub timeout_seconds: u64,
    #[serde(default)]
    pub version: i64,
}

impl Default for AiSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            period: "month".into(),
            utc_offset_minutes: DEFAULT_OFFSET,
            org_calls: 0,
            person_calls: 0,
            org_tokens: 0,
            person_tokens: 0,
            timeout_seconds: 60,
            version: 0,
        }
    }
}

impl AiSettings {
    fn check(&self) -> ApiResult<()> {
        let mut errors = crate::values::FieldErrors::new();
        if !["day", "week", "month"].contains(&self.period.as_str()) {
            errors.insert("period".into(), "Choose day, week or month.".into());
        }
        if !(-720..=840).contains(&self.utc_offset_minutes) {
            errors.insert(
                "utcOffsetMinutes".into(),
                "Use an offset between -720 and 840 minutes.".into(),
            );
        }
        if !(5..=120).contains(&self.timeout_seconds) {
            errors.insert("timeoutSeconds".into(), "Use 5 to 120 seconds.".into());
        }
        if errors.is_empty() {
            Ok(())
        } else {
            Err(ApiError::invalid(errors))
        }
    }

    #[allow(clippy::cast_possible_wrap, clippy::cast_sign_loss)]
    fn from_doc(d: &Document) -> Self {
        let n = |k: &str| d.get_i64(k).unwrap_or(0).max(0) as u64;
        Self {
            enabled: d.get_bool("enabled").unwrap_or(true),
            period: d.get_str("period").unwrap_or("month").to_owned(),
            utc_offset_minutes: d.get_i32("utcOffsetMinutes").unwrap_or(DEFAULT_OFFSET),
            org_calls: n("orgCalls"),
            person_calls: n("personCalls"),
            org_tokens: n("orgTokens"),
            person_tokens: n("personTokens"),
            timeout_seconds: d.get_i64("timeoutSeconds").map_or(60, |t| t.max(5) as u64),
            version: d.get_i64("version").unwrap_or(0),
        }
    }
}

/// The period a moment falls in: `2026-12-13` (day), `2026-W50` (ISO week) or `2026-12` (month), at `offset`
/// minutes from UTC.
pub fn period_key(period: &str, at_ms: i64, offset_minutes: i32) -> String {
    let local = at_ms + i64::from(offset_minutes) * 60_000;
    let days = local.div_euclid(86_400_000);
    let date = civil_from_days(days);
    match period {
        "day" => date,
        "week" => {
            // ISO weeks: the week belongs to the year of its Thursday.
            let weekday = (days + 3).rem_euclid(7); // Monday = 0
            let thursday = days - weekday + 3;
            let th = civil_from_days(thursday);
            let year: i64 = th[..4].parse().unwrap_or(1970);
            let jan1 = crate::values::days_from_civil(year, 1, 1);
            format!("{year}-W{:02}", (thursday - jan1) / 7 + 1)
        }
        _ => date[..7].to_owned(),
    }
}

/// Calls and tokens in one period.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize)]
pub struct Usage {
    pub calls: u64,
    pub tokens: u64,
}

impl Usage {
    #[allow(clippy::cast_sign_loss)]
    fn from_doc(d: Option<&Document>) -> Self {
        d.map_or_else(Self::default, |d| Self {
            calls: d.get_i64("calls").unwrap_or(0).max(0) as u64,
            tokens: d.get_i64("tokens").unwrap_or(0).max(0) as u64,
        })
    }
}

/// One AI call: a user prompt, optionally a system prompt, the values of its placeholders and who asks.
#[derive(Debug, Clone, Default)]
pub struct AiAsk {
    prompt: String,
    system: Option<String>,
    vars: Map<String, Value>,
    by: Option<String>,
    schema: Option<Value>,
    max_tokens: Option<u32>,
    model: Option<String>,
    images: Vec<Vec<u8>>,
}

impl AiAsk {
    /// Asks with the user prompt `key`.
    pub fn new(key: &str) -> Self {
        Self {
            prompt: key.to_owned(),
            ..Self::default()
        }
    }

    /// Sends the system prompt `key` first.
    pub fn system(mut self, key: &str) -> Self {
        self.system = Some(key.to_owned());
        self
    }

    /// Fills `{{name}}` (strings as they are, anything else as JSON).
    pub fn var(mut self, name: &str, value: impl Into<Value>) -> Self {
        self.vars.insert(name.to_owned(), value.into());
        self
    }

    /// Fills several placeholders from an object.
    pub fn vars(mut self, vars: Map<String, Value>) -> Self {
        self.vars.extend(vars);
        self
    }

    /// The person asking: their limits apply and their usage counts.
    pub fn by(mut self, email: &str) -> Self {
        self.by = Some(email.to_owned());
        self
    }

    /// The JSON Schema the answer must match ([`Ai::ask_value`]; [`Ai::ask_json`] sets it from the type).
    pub fn schema(mut self, schema: Value) -> Self {
        self.schema = Some(schema);
        self
    }

    /// The most tokens the answer may use.
    pub fn max_tokens(mut self, n: u32) -> Self {
        self.max_tokens = Some(n);
        self
    }

    /// The model a person picked for this one question ("" leaves the choice to the prompt and the connection).
    /// Integrations checks that the organization's AI connection offers it, and refuses the question otherwise.
    pub fn model(mut self, model: &str) -> Self {
        self.model = Some(model.trim().to_owned()).filter(|m| !m.is_empty());
        self
    }

    /// A picture the question is about: PNG, JPEG or WebP, told by its bytes. At most [`IMAGES_MAX`] of them and
    /// [`IMAGE_BYTES_MAX`] together.
    pub fn image(mut self, bytes: Vec<u8>) -> Self {
        self.images.push(bytes);
        self
    }

    /// The part of the request that a question with a picked model or pictures adds, with the text of the question in
    /// it. The request's own `prompt` stays empty then: an Integrations portal that does not know this part refuses the
    /// question at once, where it would otherwise ask another model, or answer without having seen the pictures.
    fn wants(&self, prompt: &str) -> ApiResult<Option<Value>> {
        if self.model.is_none() && self.images.is_empty() {
            return Ok(None);
        }
        let bad = |why: String| Err(ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, why));
        if self
            .model
            .as_ref()
            .is_some_and(|m| m.chars().count() > 100 || m.chars().any(char::is_control))
        {
            return bad("Choose a model from the list.".into());
        }
        if self.images.len() > IMAGES_MAX {
            return bad(format!("Use at most {IMAGES_MAX} pictures."));
        }
        if self.images.iter().map(Vec::len).sum::<usize>() > IMAGE_BYTES_MAX {
            let mb = IMAGE_BYTES_MAX / 1024 / 1024;
            return bad(format!(
                "The pictures are too large: use at most {mb} MB together."
            ));
        }
        let mut images = Vec::new();
        for bytes in &self.images {
            match crate::files::sniff(bytes, "picture") {
                Some(mime @ ("image/png" | "image/jpeg" | "image/webp")) => {
                    images.push(json!({ "mime": mime, "data": STANDARD.encode(bytes) }));
                }
                _ => return bad("Use PNG, JPEG or WebP pictures.".into()),
            }
        }
        Ok(Some(
            json!({ "prompt": prompt, "model": self.model, "images": images }),
        ))
    }
}

/// An organization's change to a prompt.
#[derive(Debug, Clone, Copy)]
pub struct PromptEdit<'a> {
    pub content: &'a str,
    /// A model instead of the connection's default ("" or None: the default).
    pub model: Option<&'a str>,
    /// Switch the feature on or off (None: as it is).
    pub enabled: Option<bool>,
    /// The version read (0 for the shipped text).
    pub version: i64,
}

/// A text answer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AiAnswer {
    pub text: String,
    pub model: String,
    pub tokens: u64,
    /// The request's id (`<portal>.ai-requests:<id>` in Integrations' deliveries).
    pub request: String,
}

/// The portal's AI: `records.ai()`.
pub struct Ai<'a> {
    records: &'a Records,
}

impl Records {
    /// AI prompts, settings, usage and calls of this portal.
    pub fn ai(&self) -> Ai<'_> {
        Ai { records: self }
    }
}

pub(crate) async fn ensure_indexes(db: &mongodb::Database) -> Result<(), mongodb::error::Error> {
    let ttl = |days: u64| {
        IndexOptions::builder()
            .expire_after(Duration::from_secs(days * 86_400))
            .build()
    };
    db.collection::<Document>(REQUESTS)
        .create_index(
            IndexModel::builder()
                .keys(doc! { "createdAt": 1 })
                .options(ttl(7))
                .build(),
        )
        .await?;
    db.collection::<Document>(USAGE)
        .create_indexes([
            IndexModel::builder()
                .keys(doc! { "orgId": 1, "periodKey": 1 })
                .build(),
            IndexModel::builder()
                .keys(doc! { "updatedAt": 1 })
                .options(ttl(400))
                .build(),
        ])
        .await?;
    Ok(())
}

fn iso(d: &Document, key: &str) -> Value {
    d.get_datetime(key)
        .ok()
        .and_then(|t| t.try_to_rfc3339_string().ok())
        .map_or(Value::Null, Value::String)
}

impl Ai<'_> {
    fn def(&self, key: &str) -> ApiResult<&PromptDef> {
        self.records
            .hooks
            .prompt(key)
            .ok_or_else(|| ApiError::not_found(format!("No AI prompt {key} in this portal.")))
    }

    fn coll(&self, name: &str) -> mongodb::Collection<Document> {
        self.records.db.collection(name)
    }

    /// The prompt as the organization has it (`AiPrompt`).
    pub async fn prompt(&self, org: &str, key: &str) -> ApiResult<Value> {
        let def = self.def(key)?;
        let saved = self
            .coll(PROMPTS)
            .find_one(doc! { "_id": format!("{org}|{key}") })
            .await?;
        Ok(prompt_view(def, saved.as_ref()))
    }

    /// Every prompt of the portal, as the organization has them.
    pub async fn prompts(&self, org: &str) -> ApiResult<Vec<Value>> {
        let saved: Vec<Document> = self
            .coll(PROMPTS)
            .find(doc! { "orgId": org })
            .await?
            .try_collect()
            .await?;
        Ok(self
            .records
            .hooks
            .prompts
            .iter()
            .map(|def| {
                prompt_view(
                    def,
                    saved
                        .iter()
                        .find(|d| d.get_str("key").ok() == Some(&def.key)),
                )
            })
            .collect())
    }

    /// Saves the organization's text (and model, on or off) of a prompt; `edit.version` is the one read.
    pub async fn save_prompt(
        &self,
        org: &str,
        key: &str,
        edit: &PromptEdit<'_>,
        by: &str,
    ) -> ApiResult<Value> {
        let PromptEdit {
            content,
            model,
            enabled,
            version,
        } = *edit;
        let def = self.def(key)?;
        let mut errors = crate::values::FieldErrors::new();
        if content.trim().is_empty() {
            errors.insert("content".into(), "Write the prompt.".into());
        } else if content.chars().count() > CONTENT_MAX {
            errors.insert(
                "content".into(),
                format!("Use at most {CONTENT_MAX} characters."),
            );
        } else if let Some(m) = missing_required(content, &def.required).first() {
            errors.insert(
                "content".into(),
                format!("Keep the placeholder {{{{{m}}}}} in the text."),
            );
        }
        if model.is_some_and(|m| m.chars().count() > 100) {
            errors.insert("model".into(), "Use at most 100 characters.".into());
        }
        if !errors.is_empty() {
            return Err(ApiError::invalid(errors));
        }
        let current = self.prompt(org, key).await?;
        if current["version"].as_i64() != Some(version) {
            return Err(stale(current));
        }
        let id = format!("{org}|{key}");
        let set = doc! {
            "orgId": org, "key": key, "content": content,
            "model": model.map(str::trim).filter(|m| !m.is_empty()).map_or(Bson::Null, |m| Bson::String(m.to_owned())),
            "enabled": enabled.unwrap_or(current["enabled"].as_bool().unwrap_or(true)),
            "version": version + 1, "updatedBy": by, "updatedAt": DateTime::now(),
        };
        let saved = self
            .coll(PROMPTS)
            .find_one_and_update(
                doc! { "_id": &id, "version": version },
                doc! { "$set": set },
            )
            .upsert(version == 0)
            .return_document(ReturnDocument::After)
            .await;
        match saved {
            Ok(Some(d)) => Ok(prompt_view(def, Some(&d))),
            Ok(None) => Err(stale(self.prompt(org, key).await?)),
            Err(e) if is_duplicate(&e) => Err(stale(self.prompt(org, key).await?)),
            Err(e) => Err(e.into()),
        }
    }

    /// Back to the shipped text.
    pub async fn reset_prompt(&self, org: &str, key: &str) -> ApiResult<Value> {
        let def = self.def(key)?;
        self.coll(PROMPTS)
            .delete_one(doc! { "_id": format!("{org}|{key}") })
            .await?;
        Ok(prompt_view(def, None))
    }

    /// The prompt's text with `vars` filled in, and the placeholders left without a value.
    pub async fn preview(
        &self,
        org: &str,
        key: &str,
        vars: &Map<String, Value>,
    ) -> ApiResult<(String, Vec<String>)> {
        let p = self.prompt(org, key).await?;
        Ok(render(p["content"].as_str().unwrap_or_default(), vars))
    }

    /// The organization's settings (defaults until saved).
    pub async fn settings(&self, org: &str) -> ApiResult<AiSettings> {
        Ok(self
            .coll(SETTINGS)
            .find_one(doc! { "_id": org })
            .await?
            .as_ref()
            .map_or_else(AiSettings::default, AiSettings::from_doc))
    }

    /// Saves the settings; `s.version` is the one read.
    pub async fn save_settings(&self, org: &str, s: &AiSettings) -> ApiResult<AiSettings> {
        s.check()?;
        let current = self.settings(org).await?;
        if current.version != s.version {
            return Err(stale(json!(current)));
        }
        #[allow(clippy::cast_possible_wrap)]
        let set = doc! {
            "enabled": s.enabled, "period": &s.period, "utcOffsetMinutes": s.utc_offset_minutes,
            "orgCalls": s.org_calls as i64, "personCalls": s.person_calls as i64,
            "orgTokens": s.org_tokens as i64, "personTokens": s.person_tokens as i64,
            "timeoutSeconds": s.timeout_seconds as i64, "version": s.version + 1, "updatedAt": DateTime::now(),
        };
        let saved = self
            .coll(SETTINGS)
            .find_one_and_update(
                doc! { "_id": org, "version": s.version },
                doc! { "$set": set },
            )
            .upsert(s.version == 0)
            .return_document(ReturnDocument::After)
            .await;
        match saved {
            Ok(Some(d)) => Ok(AiSettings::from_doc(&d)),
            Ok(None) => Err(stale(json!(self.settings(org).await?))),
            Err(e) if is_duplicate(&e) => Err(stale(json!(self.settings(org).await?))),
            Err(e) => Err(e.into()),
        }
    }

    /// The current period's key under `s`.
    fn period_now(s: &AiSettings) -> String {
        period_key(
            &s.period,
            DateTime::now().timestamp_millis(),
            s.utc_offset_minutes,
        )
    }

    /// This period's usage of the organization (`who` = None) or of one person.
    pub async fn usage(&self, org: &str, who: Option<&str>) -> ApiResult<Usage> {
        let s = self.settings(org).await?;
        let key = Self::period_now(&s);
        let d = self
            .coll(USAGE)
            .find_one(doc! { "_id": format!("{org}|{key}|{}", who.unwrap_or(ORG_TOTAL)) })
            .await?;
        Ok(Usage::from_doc(d.as_ref()))
    }

    /// This period's usage per person, most calls first.
    pub async fn usage_by_person(&self, org: &str) -> ApiResult<Vec<Value>> {
        let s = self.settings(org).await?;
        let key = Self::period_now(&s);
        let rows: Vec<Document> = self
            .coll(USAGE)
            .find(doc! { "orgId": org, "periodKey": &key, "who": { "$ne": ORG_TOTAL } })
            .sort(doc! { "calls": -1, "who": 1 })
            .limit(500)
            .await?
            .try_collect()
            .await?;
        Ok(rows
            .iter()
            .map(|r| {
                let u = Usage::from_doc(Some(r));
                json!({ "email": r.get_str("who").unwrap_or_default(), "calls": u.calls, "tokens": u.tokens })
            })
            .collect())
    }

    async fn count(
        &self,
        org: &str,
        key: &str,
        who: &str,
        calls: i64,
        tokens: i64,
    ) -> ApiResult<()> {
        self.coll(USAGE)
            .update_one(
                doc! { "_id": format!("{org}|{key}|{who}") },
                doc! {
                    "$inc": { "calls": calls, "tokens": tokens },
                    "$set": { "orgId": org, "periodKey": key, "who": who, "updatedAt": DateTime::now() },
                },
            )
            .upsert(true)
            .await?;
        Ok(())
    }

    /// Refuses a call the settings or limits do not allow, and counts it.
    async fn admit(&self, org: &str, ask: &AiAsk) -> ApiResult<AiSettings> {
        let s = self.settings(org).await?;
        if !s.enabled {
            return Err(ApiError::forbidden(
                "AI is switched off for this organization.",
            ));
        }
        let period = match s.period.as_str() {
            "day" => "today",
            "week" => "this week",
            _ => "this month",
        };
        let limit = |msg: String| ApiError::new(StatusCode::TOO_MANY_REQUESTS, msg);
        let org_use = self.usage(org, None).await?;
        if (s.org_calls > 0 && org_use.calls >= s.org_calls)
            || (s.org_tokens > 0 && org_use.tokens >= s.org_tokens)
        {
            return Err(limit(format!(
                "Your organization has used its AI allowance for {period}."
            )));
        }
        if let Some(by) = &ask.by {
            let mine = self.usage(org, Some(by)).await?;
            if (s.person_calls > 0 && mine.calls >= s.person_calls)
                || (s.person_tokens > 0 && mine.tokens >= s.person_tokens)
            {
                return Err(limit(format!(
                    "You have used your AI allowance for {period}."
                )));
            }
        }
        let key = Self::period_now(&s);
        self.count(org, &key, ORG_TOTAL, 1, 0).await?;
        if let Some(by) = &ask.by {
            self.count(org, &key, by, 1, 0).await?;
        }
        Ok(s)
    }

    /// The organization's text of a prompt, refused when switched off.
    async fn text_of(&self, org: &str, key: &str) -> ApiResult<(Value, Role)> {
        let def = self.def(key)?;
        let p = self.prompt(org, key).await?;
        if p["enabled"] == json!(false) {
            return Err(ApiError::forbidden(format!(
                "The AI feature \"{}\" is switched off.",
                def.name
            )));
        }
        Ok((p, def.role))
    }

    /// Asks the model and waits for a text answer.
    pub async fn ask_text(&self, org: &str, ask: AiAsk) -> ApiResult<AiAnswer> {
        if !self.records.events {
            return Err(ApiError::new(
                StatusCode::SERVICE_UNAVAILABLE,
                "AI is not available: this portal runs without events.",
            ));
        }
        let (user, _) = self.text_of(org, &ask.prompt).await?;
        let system = match &ask.system {
            Some(k) => Some(self.text_of(org, k).await?),
            None => None,
        };
        let (prompt, _) = render(user["content"].as_str().unwrap_or_default(), &ask.vars);
        let mut system_text = system
            .as_ref()
            .map(|(p, _)| render(p["content"].as_str().unwrap_or_default(), &ask.vars).0)
            .unwrap_or_default();
        if let Some(schema) = &ask.schema {
            if !system_text.is_empty() {
                system_text.push_str("\n\n");
            }
            system_text.push_str(&format!(
                "Answer with one JSON value only, no other text, matching this JSON Schema:\n{schema}"
            ));
        }
        let model = user["model"]
            .as_str()
            .filter(|m| !m.is_empty())
            .or_else(|| {
                system
                    .as_ref()
                    .and_then(|(p, _)| p["model"].as_str())
                    .filter(|m| !m.is_empty())
            })
            .unwrap_or_default()
            .to_owned();
        let wants = ask.wants(&prompt)?;
        let extended = wants.is_some();
        let settings = self.admit(org, &ask).await?;
        let id = uuid::Uuid::new_v4().simple().to_string();
        let portal = &self.records.def.id;
        let now = DateTime::now();
        self.coll(REQUESTS)
            .insert_one(doc! {
                "_id": &id, "orgId": org, "key": &ask.prompt, "person": ask.by.clone().map_or(Bson::Null, Bson::String),
                "status": "queued", "answer": Bson::Null, "error": Bson::Null, "model": &model, "tokens": 0_i64,
                "createdAt": now, "answeredAt": Bson::Null,
            })
            .await?;
        let actor = ask.by.clone().unwrap_or_else(|| format!("ai@{portal}"));
        let mut values = json!({
            "status": "queued",
            "channel": "ai",
            "feature": ask.prompt,
            "system": system_text,
            "prompt": if extended { "" } else { &prompt },
            "responseFormat": if ask.schema.is_some() { "json_schema" } else { "text" },
            "schema": ask.schema.as_ref().map(Value::to_string),
            "model": model,
            "maxTokens": ask.max_tokens,
            "person": ask.by,
        });
        if let Some(wants) = wants {
            values["ask"] = wants;
        }
        let ev = Envelope::new(
            &format!("{portal}.ai-requests.created"),
            portal,
            org,
            &actor,
            0,
            json!({ "id": id, "title": ask.prompt, "values": values, "changed": [], "source": null }),
        );
        self.coll(OUTBOX).insert_one(ev.outbox_doc()).await?;
        self.records.outbox_ready.notify_one();
        let deadline = tokio::time::Instant::now() + Duration::from_secs(settings.timeout_seconds);
        loop {
            let row = self
                .coll(REQUESTS)
                .find_one(doc! { "_id": &id })
                .await?
                .ok_or_else(|| ApiError::internal(&"the AI request disappeared"))?;
            match row.get_str("status").unwrap_or_default() {
                "answered" => {
                    #[allow(clippy::cast_sign_loss)]
                    return Ok(AiAnswer {
                        text: row.get_str("answer").unwrap_or_default().to_owned(),
                        model: row.get_str("model").unwrap_or_default().to_owned(),
                        tokens: row.get_i64("tokens").unwrap_or(0).max(0) as u64,
                        request: id,
                    });
                }
                "failed" => {
                    let why = row.get_str("error").unwrap_or("The AI call failed.");
                    if extended && why == EMPTY {
                        return Err(ApiError::new(
                            StatusCode::NOT_IMPLEMENTED,
                            "Questions with pictures or a model of your choice are not available yet.",
                        ));
                    }
                    return Err(ApiError::new(
                        StatusCode::BAD_GATEWAY,
                        format!("The AI call failed: {why}"),
                    ));
                }
                _ => {}
            }
            if tokio::time::Instant::now() >= deadline {
                self.coll(REQUESTS)
                    .update_one(
                        doc! { "_id": &id, "status": "queued" },
                        doc! { "$set": { "status": "timeout" } },
                    )
                    .await?;
                return Err(ApiError::new(
                    StatusCode::GATEWAY_TIMEOUT,
                    "The AI did not answer in time. Try again.",
                ));
            }
            tokio::time::sleep(POLL).await;
        }
    }

    /// Asks for JSON matching `ask`'s schema (required) and answers the checked value.
    pub async fn ask_value(&self, org: &str, ask: AiAsk) -> ApiResult<Value> {
        let schema = ask
            .schema
            .clone()
            .ok_or_else(|| ApiError::internal(&"ask_value needs a schema"))?;
        let answer = self.ask_text(org, ask).await?;
        let bad = |why: String| {
            tracing::warn!(request = %answer.request, error = %why, "an AI answer was not the JSON asked for");
            ApiError::new(
                StatusCode::BAD_GATEWAY,
                "The AI answer was not in the expected format. Try again.",
            )
        };
        let value = extract_json(&answer.text).ok_or_else(|| bad("not JSON".into()))?;
        validate(&schema, &value).map_err(bad)?;
        Ok(value)
    }

    /// Asks for JSON of type `T` (its schema is sent and the answer checked against it).
    pub async fn ask_json<T: DeserializeOwned + JsonSchema>(
        &self,
        org: &str,
        ask: AiAsk,
    ) -> ApiResult<T> {
        let schema =
            serde_json::to_value(schemars::schema_for!(T)).map_err(|e| ApiError::internal(&e))?;
        let value = self.ask_value(org, ask.schema(schema)).await?;
        serde_json::from_value(value).map_err(|e| {
            tracing::warn!(error = %e, "an AI answer did not fit its type");
            ApiError::new(
                StatusCode::BAD_GATEWAY,
                "The AI answer was not in the expected format. Try again.",
            )
        })
    }
}

fn is_duplicate(e: &mongodb::error::Error) -> bool {
    use mongodb::error::{ErrorKind, WriteFailure};
    matches!(&*e.kind, ErrorKind::Write(WriteFailure::WriteError(w)) if w.code == 11000)
        || matches!(&*e.kind, ErrorKind::Command(c) if c.code == 11000)
}

/// 409 with the current value.
fn stale(current: Value) -> ApiError {
    ApiError {
        extra: Some(("current", current)),
        ..ApiError::new(
            StatusCode::CONFLICT,
            "Someone else changed this meanwhile. Review the latest version and try again.",
        )
    }
}

fn prompt_view(def: &PromptDef, saved: Option<&Document>) -> Value {
    let content = saved
        .and_then(|d| d.get_str("content").ok())
        .unwrap_or(&def.content);
    let model = saved
        .and_then(|d| d.get_str("model").ok())
        .or(def.model.as_deref())
        .unwrap_or_default();
    json!({
        "key": def.key, "name": def.name, "description": def.description, "role": def.role.as_str(),
        "required": def.required, "placeholders": placeholders(content),
        "content": content, "defaultContent": def.content, "isDefault": saved.is_none(),
        "model": model,
        "enabled": saved.and_then(|d| d.get_bool("enabled").ok()).unwrap_or(true),
        "version": saved.and_then(|d| d.get_i64("version").ok()).unwrap_or(0),
        "updatedBy": saved.and_then(|d| d.get_str("updatedBy").ok()),
        "updatedAt": saved.map_or(Value::Null, |d| iso(d, "updatedAt")),
    })
}

/// Bindings that bring AI answers back: Integrations' deliveries.
pub(crate) fn bindings(records: &Records) -> Vec<String> {
    if records.hooks.prompts.is_empty() {
        return Vec::new();
    }
    vec![
        "integrations.ai-answers.created".into(),
        "integrations.deliveries.created".into(),
        "integrations.deliveries.updated".into(),
    ]
}

/// Stores an answer (or failure) from Integrations for one of this portal's requests.
pub(crate) async fn on_event(records: &Records, ev: &Envelope) -> Result<(), String> {
    let answers = ev.kind == "integrations.ai-answers.created"
        || ev.kind.starts_with("integrations.deliveries.");
    if ev.source != "integrations" || !answers {
        return Ok(());
    }
    let prefix = format!("{}.ai-requests:", records.def.id);
    let Some(id) = ev.data["source"]
        .as_str()
        .and_then(|s| s.strip_prefix(&prefix))
    else {
        return Ok(());
    };
    let v = &ev.data["values"];
    let answer = v["answer"].as_str().filter(|a| !a.trim().is_empty());
    let error = v["error"].as_str().filter(|e| !e.trim().is_empty());
    let failed = v["status"].as_str() == Some("failed");
    let num = |k: &str| {
        v[k].as_u64()
            .or_else(|| v[k].as_f64().map(|f| f.max(0.0) as u64))
    };
    #[allow(clippy::cast_possible_wrap)]
    let tokens = (num("tokensIn").unwrap_or(0) + num("tokensOut").unwrap_or(0)) as i64;
    let set = if let Some(a) = answer {
        let mut set = doc! { "status": "answered", "answer": a, "tokens": tokens, "answeredAt": DateTime::now() };
        if let Some(m) = v["model"].as_str().filter(|m| !m.is_empty()) {
            set.insert("model", m);
        }
        set
    } else if failed || error.is_some() {
        doc! { "status": "failed", "error": error.unwrap_or("The AI call failed."), "answeredAt": DateTime::now() }
    } else {
        return Ok(()); // still on its way
    };
    let coll = records.db.collection::<Document>(REQUESTS);
    let row = coll
        .find_one_and_update(
            doc! { "_id": id, "orgId": &ev.org_id, "status": { "$in": ["queued", "timeout"] } },
            doc! { "$set": set },
        )
        .await
        .map_err(|e| e.to_string())?;
    if let Some(row) = row
        && tokens > 0
    {
        let ai = records.ai();
        let s = ai.settings(&ev.org_id).await.map_err(|e| e.message)?;
        let key = Ai::period_now(&s);
        ai.count(&ev.org_id, &key, ORG_TOTAL, 0, tokens)
            .await
            .map_err(|e| e.message)?;
        if let Ok(person) = row.get_str("person") {
            ai.count(&ev.org_id, &key, person, 0, tokens)
                .await
                .map_err(|e| e.message)?;
        }
    }
    Ok(())
}

// JSON answers

/// The JSON in a model's answer: the whole text, a fenced block, or the outermost object or list in it.
pub fn extract_json(text: &str) -> Option<Value> {
    let t = text.trim();
    if let Ok(v) = serde_json::from_str::<Value>(t) {
        return Some(v);
    }
    if let Some(start) = t.find("```") {
        let rest = &t[start + 3..];
        let rest = rest.strip_prefix("json").unwrap_or(rest);
        if let Some(end) = rest.find("```")
            && let Ok(v) = serde_json::from_str::<Value>(rest[..end].trim())
        {
            return Some(v);
        }
    }
    for (open, close) in [('{', '}'), ('[', ']')] {
        if let (Some(a), Some(b)) = (t.find(open), t.rfind(close))
            && a < b
            && let Ok(v) = serde_json::from_str::<Value>(&t[a..=b])
        {
            return Some(v);
        }
    }
    None
}

/// Checks `value` against a JSON Schema: `type`, `enum`, `const`, `properties`, `required`,
/// `additionalProperties: false`, `items`, `minItems`/`maxItems`, `minimum`/`maximum`, `minLength`/`maxLength`,
/// `anyOf`/`oneOf`/`allOf` and local `$ref`s (`#/$defs/…`) — what schemars produces for Rust types.
pub fn validate(schema: &Value, value: &Value) -> Result<(), String> {
    check_at(schema, schema, value, "$", 0)
}

fn resolve<'a>(root: &'a Value, schema: &'a Value) -> &'a Value {
    let mut s = schema;
    for _ in 0..16 {
        let Some(r) = s.get("$ref").and_then(Value::as_str) else {
            return s;
        };
        let Some(path) = r.strip_prefix("#/") else {
            return s;
        };
        let mut target = root;
        for part in path.split('/') {
            match target.get(part) {
                Some(t) => target = t,
                None => return s,
            }
        }
        s = target;
    }
    s
}

fn type_ok(t: &str, v: &Value) -> bool {
    match t {
        "null" => v.is_null(),
        "boolean" => v.is_boolean(),
        "string" => v.is_string(),
        "array" => v.is_array(),
        "object" => v.is_object(),
        "number" => v.is_number(),
        "integer" => v.is_i64() || v.is_u64() || v.as_f64().is_some_and(|f| f.fract() == 0.0),
        _ => true,
    }
}

#[allow(clippy::too_many_lines)]
fn check_at(root: &Value, schema: &Value, v: &Value, at: &str, depth: u32) -> Result<(), String> {
    if depth > 64 {
        return Err(format!("{at}: the schema nests too deep"));
    }
    let s = resolve(root, schema);
    if s == &Value::Bool(true) || s.as_object().is_some_and(serde_json::Map::is_empty) {
        return Ok(());
    }
    if s == &Value::Bool(false) {
        return Err(format!("{at}: no value is allowed here"));
    }
    match s.get("type") {
        Some(Value::String(t)) if !type_ok(t, v) => {
            return Err(format!("{at}: expected {t}"));
        }
        Some(Value::Array(ts)) if !ts.iter().filter_map(Value::as_str).any(|t| type_ok(t, v)) => {
            return Err(format!(
                "{at}: expected one of {}",
                Value::Array(ts.clone())
            ));
        }
        _ => {}
    }
    if let Some(options) = s.get("enum").and_then(Value::as_array)
        && !options.contains(v)
    {
        return Err(format!("{at}: not one of the allowed values"));
    }
    if let Some(c) = s.get("const")
        && c != v
    {
        return Err(format!("{at}: must be {c}"));
    }
    for key in ["anyOf", "oneOf"] {
        if let Some(options) = s.get(key).and_then(Value::as_array)
            && !options
                .iter()
                .any(|o| check_at(root, o, v, at, depth + 1).is_ok())
        {
            return Err(format!("{at}: matches none of the allowed shapes"));
        }
    }
    if let Some(all) = s.get("allOf").and_then(Value::as_array) {
        for o in all {
            check_at(root, o, v, at, depth + 1)?;
        }
    }
    if let Some(n) = v.as_f64() {
        if let Some(min) = s.get("minimum").and_then(Value::as_f64)
            && n < min
        {
            return Err(format!("{at}: below {min}"));
        }
        if let Some(max) = s.get("maximum").and_then(Value::as_f64)
            && n > max
        {
            return Err(format!("{at}: above {max}"));
        }
    }
    if let Some(text) = v.as_str() {
        let len = text.chars().count() as u64;
        if s.get("minLength")
            .and_then(Value::as_u64)
            .is_some_and(|m| len < m)
        {
            return Err(format!("{at}: too short"));
        }
        if s.get("maxLength")
            .and_then(Value::as_u64)
            .is_some_and(|m| len > m)
        {
            return Err(format!("{at}: too long"));
        }
    }
    if let Some(items) = v.as_array() {
        let n = items.len() as u64;
        if s.get("minItems")
            .and_then(Value::as_u64)
            .is_some_and(|m| n < m)
        {
            return Err(format!("{at}: too few items"));
        }
        if s.get("maxItems")
            .and_then(Value::as_u64)
            .is_some_and(|m| n > m)
        {
            return Err(format!("{at}: too many items"));
        }
        if let Some(item) = s.get("items").filter(|i| i.is_object() || i.is_boolean()) {
            for (i, x) in items.iter().enumerate() {
                check_at(root, item, x, &format!("{at}[{i}]"), depth + 1)?;
            }
        }
    }
    if let Some(obj) = v.as_object() {
        let props = s.get("properties").and_then(Value::as_object);
        if let Some(req) = s.get("required").and_then(Value::as_array) {
            for r in req.iter().filter_map(Value::as_str) {
                if !obj.contains_key(r) {
                    return Err(format!("{at}.{r}: missing"));
                }
            }
        }
        for (k, x) in obj {
            match props.and_then(|p| p.get(k)) {
                Some(p) => check_at(root, p, x, &format!("{at}.{k}"), depth + 1)?,
                None => match s.get("additionalProperties") {
                    Some(Value::Bool(false)) => {
                        return Err(format!("{at}.{k}: not expected"));
                    }
                    Some(extra @ Value::Object(_)) => {
                        check_at(root, extra, x, &format!("{at}.{k}"), depth + 1)?;
                    }
                    _ => {}
                },
            }
        }
    }
    Ok(())
}

// HTTP routes

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/ai/prompts", get(list_prompts))
        .route(
            "/o/{org}/ai/prompts/{key}",
            get(read_prompt).put(save_prompt),
        )
        .route("/o/{org}/ai/prompts/{key}/reset", post(reset_prompt))
        .route("/o/{org}/ai/prompts/{key}/preview", post(preview))
        .route(
            "/o/{org}/ai/settings",
            get(read_settings).put(save_settings),
        )
        .route("/o/{org}/ai/usage", get(usage))
}

/// The signed-in person (and whether they are an admin) of a portal that has AI prompts.
async fn who(s: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<(String, bool)> {
    if s.records.hooks.prompts.is_empty() {
        return Err(ApiError::not_found("Not available in this portal."));
    }
    let (user, access) = s.org(headers, org).await?;
    let admin = !limited(&user, &access);
    Ok((user.email, admin))
}

fn admins_only(admin: bool) -> ApiResult<()> {
    if admin {
        Ok(())
    } else {
        Err(ApiError::forbidden(
            "Only the organization's owners and admins can change this.",
        ))
    }
}

async fn list_prompts(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    who(&s, &headers, &org).await?;
    Ok(Json(
        json!({ "items": s.records.ai().prompts(&org).await? }),
    ))
}

async fn read_prompt(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, key)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    who(&s, &headers, &org).await?;
    Ok(Json(s.records.ai().prompt(&org, &key).await?))
}

#[derive(Deserialize)]
struct PromptBody {
    content: String,
    model: Option<String>,
    enabled: Option<bool>,
    version: i64,
}

async fn save_prompt(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, key)): Path<(String, String)>,
    Json(b): Json<PromptBody>,
) -> ApiResult<Json<Value>> {
    let (email, admin) = who(&s, &headers, &org).await?;
    admins_only(admin)?;
    Ok(Json(
        s.records
            .ai()
            .save_prompt(
                &org,
                &key,
                &PromptEdit {
                    content: &b.content,
                    model: b.model.as_deref(),
                    enabled: b.enabled,
                    version: b.version,
                },
                &email,
            )
            .await?,
    ))
}

async fn reset_prompt(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, key)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let (_, admin) = who(&s, &headers, &org).await?;
    admins_only(admin)?;
    Ok(Json(s.records.ai().reset_prompt(&org, &key).await?))
}

#[derive(Deserialize)]
struct PreviewBody {
    #[serde(default)]
    vars: Map<String, Value>,
}

async fn preview(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, key)): Path<(String, String)>,
    Json(b): Json<PreviewBody>,
) -> ApiResult<Json<Value>> {
    who(&s, &headers, &org).await?;
    let (text, missing) = s.records.ai().preview(&org, &key, &b.vars).await?;
    Ok(Json(json!({ "text": text, "missing": missing })))
}

async fn read_settings(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<AiSettings>> {
    who(&s, &headers, &org).await?;
    Ok(Json(s.records.ai().settings(&org).await?))
}

async fn save_settings(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<AiSettings>,
) -> ApiResult<Json<AiSettings>> {
    let (_, admin) = who(&s, &headers, &org).await?;
    admins_only(admin)?;
    Ok(Json(s.records.ai().save_settings(&org, &b).await?))
}

async fn usage(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let (email, admin) = who(&s, &headers, &org).await?;
    let ai = s.records.ai();
    let settings = ai.settings(&org).await?;
    let people = if admin {
        ai.usage_by_person(&org).await?
    } else {
        Vec::new()
    };
    Ok(Json(json!({
        "period": settings.period,
        "periodKey": Ai::period_now(&settings),
        "org": ai.usage(&org, None).await?,
        "me": ai.usage(&org, Some(&email)).await?,
        "people": people,
        "settings": settings,
    })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_placeholders() {
        let mut vars = Map::new();
        vars.insert("name".into(), json!("Cafe Blue"));
        vars.insert("data".into(), json!({ "a": 1 }));
        let (text, missing) = render("Hi {{ name }} {{data}} {{city}} {{city}}", &vars);
        assert!(text.starts_with("Hi Cafe Blue {\n"), "{text}");
        assert!(text.ends_with("{{city}} {{city}}"));
        assert_eq!(missing, vec!["city".to_owned()]);
        assert_eq!(placeholders("{{a}} {{b}} {{a}}"), vec!["a", "b"]);
    }

    #[test]
    fn checks_prompt_definitions() {
        let ok = PromptDef::user("lead.score", "Score", "Score {{lead}}").require(&["lead"]);
        assert!(check(std::slice::from_ref(&ok)).is_ok());
        assert!(
            check(&[PromptDef::user("lead.score", "Score", "Score").require(&["lead"])]).is_err()
        );
        assert!(check(&[ok.clone(), ok]).is_err());
        assert!(check(&[PromptDef::user("Bad Key", "x", "y")]).is_err());
    }

    #[test]
    fn computes_period_keys() {
        // 2026-12-13 20:00 UTC is 2026-12-14 01:30 in India.
        let at = crate::values::days_from_civil(2026, 12, 13) * 86_400_000 + 20 * 3_600_000;
        assert_eq!(period_key("day", at, 0), "2026-12-13");
        assert_eq!(period_key("day", at, 330), "2026-12-14");
        assert_eq!(period_key("month", at, 330), "2026-12");
        assert_eq!(period_key("week", at, 0), "2026-W50");
        let jan1 = crate::values::days_from_civil(2027, 1, 1) * 86_400_000;
        assert_eq!(period_key("week", jan1, 0), "2026-W53");
        let d = crate::values::days_from_civil(2021, 1, 4) * 86_400_000;
        assert_eq!(period_key("week", d, 0), "2021-W01");
    }

    #[test]
    fn extracts_json() {
        assert_eq!(extract_json(" {\"a\":1} "), Some(json!({ "a": 1 })));
        assert_eq!(
            extract_json("Here:\n```json\n{\"a\": [1]}\n```\nDone"),
            Some(json!({ "a": [1] }))
        );
        assert_eq!(
            extract_json("The answer is {\"ok\": true}."),
            Some(json!({ "ok": true }))
        );
        assert_eq!(extract_json("[1,2]"), Some(json!([1, 2])));
        assert_eq!(extract_json("no json here"), None);
    }

    #[test]
    fn checks_the_pictures_and_the_model_of_a_question() {
        let png = b"\x89PNG\r\n\x1a\n....".to_vec();
        let ask = || AiAsk::new("score.user");
        assert_eq!(ask().model("  ").wants("Hi").unwrap(), None);
        let full = ask().model(" big-1 ").image(png.clone()).wants("Hi");
        let data = STANDARD.encode(&png);
        assert_eq!(
            full.unwrap().unwrap(),
            json!({ "prompt": "Hi", "model": "big-1", "images": [{ "mime": "image/png", "data": data }] })
        );
        let many = (0..=IMAGES_MAX).fold(ask(), |a, _| a.image(png.clone()));
        let mut large = png.clone();
        large.resize(IMAGE_BYTES_MAX + 1, 0);
        for (bad, why) in [
            (ask().model(&"x".repeat(101)), "from the list"),
            (ask().model("a\nb"), "from the list"),
            (many, "at most 4 pictures"),
            (ask().image(large), "at most 3 MB"),
            (ask().image(b"GIF89a......".to_vec()), "PNG, JPEG or WebP"),
            (ask().image(b"<svg/>".to_vec()), "PNG, JPEG or WebP"),
        ] {
            let e = bad.wants("Hi").unwrap_err();
            assert_eq!(e.status, StatusCode::UNPROCESSABLE_ENTITY);
            assert!(e.message.contains(why), "{}", e.message);
        }
    }

    #[derive(Deserialize, JsonSchema)]
    #[allow(dead_code)]
    struct Score {
        score: u8,
        reasons: Vec<String>,
        level: Level,
        note: Option<String>,
    }

    #[derive(Deserialize, JsonSchema)]
    #[serde(rename_all = "lowercase")]
    #[allow(dead_code)]
    enum Level {
        High,
        Low,
    }

    #[test]
    fn validates_against_schemars_schemas() {
        let schema = serde_json::to_value(schemars::schema_for!(Score)).unwrap();
        let ok = json!({ "score": 7, "reasons": ["near"], "level": "high", "note": null });
        assert_eq!(validate(&schema, &ok), Ok(()));
        let cases = [
            json!({ "score": 7, "reasons": ["near"] }),
            json!({ "score": "7", "reasons": [], "level": "high" }),
            json!({ "score": 700, "reasons": [], "level": "high" }),
            json!({ "score": 7, "reasons": [1], "level": "high" }),
            json!({ "score": 7, "reasons": [], "level": "medium" }),
            json!([1]),
        ];
        for bad in cases {
            assert!(validate(&schema, &bad).is_err(), "{bad}");
        }
        let strict = json!({ "type": "object", "properties": { "a": { "type": "integer" } }, "additionalProperties": false });
        assert!(validate(&strict, &json!({ "a": 1 })).is_ok());
        assert!(validate(&strict, &json!({ "a": 1.5 })).is_err());
        assert!(validate(&strict, &json!({ "a": 1, "b": 2 })).is_err());
    }
}
