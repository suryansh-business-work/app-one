//! How the assistant works for one organization: its name and words, which parts are on, how much it may do, what it
//! is told and how strict the guard is. Managers change it; every change is in the audit.

use super::audit::Entry;
use super::{SETTINGS, guard, help, short, turn};
use crate::desk::{Desk, bad_field, checked, clash, now_iso};
use mongodb::bson::{Document, doc};
use portal_engine::ai::PromptEdit;
use portal_engine::error::ApiResult;
use portal_engine::mcp::schemars;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

/// The parts that can be switched off one by one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
#[allow(clippy::struct_excessive_bools)]
pub struct Features {
    pub knowledge: bool,
    pub history: bool,
    pub memory: bool,
    pub changes: bool,
    pub undo: bool,
    pub handover: bool,
    pub alerts: bool,
    /// Pictures, tables and texts sent along with a question.
    pub files: bool,
    /// Questions about where something is are answered by AI; without it, pages are found by their words.
    pub help: bool,
    /// A second, small AI call that checks every answer.
    pub checking: bool,
}

impl Default for Features {
    fn default() -> Self {
        Self {
            knowledge: true,
            history: true,
            memory: true,
            changes: true,
            undo: true,
            handover: true,
            alerts: true,
            files: true,
            help: true,
            checking: false,
        }
    }
}

/// What the assistant is told besides the question.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ContextRules {
    pub notes: bool,
    pub person: bool,
    pub guide: bool,
    /// Passages of articles sent along; 0 leaves it to the article search.
    pub passages: i64,
    pub max_chars: i64,
}

impl Default for ContextRules {
    fn default() -> Self {
        Self {
            notes: true,
            person: true,
            guide: true,
            passages: 4,
            max_chars: 12_000,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
#[allow(clippy::struct_excessive_bools)]
pub struct GuardRules {
    /// Giving the assistant another role is stopped, not only noted.
    pub strict: bool,
    pub block_claims: bool,
    pub block_links: bool,
    /// Found text that reads like orders is left out, not only noted.
    pub leave_out: bool,
    pub phrases: Vec<String>,
    pub suspend: bool,
    pub suspend_after: i64,
    pub suspend_window_minutes: i64,
    pub suspend_hours: i64,
}

impl Default for GuardRules {
    fn default() -> Self {
        Self {
            strict: false,
            block_claims: false,
            block_links: false,
            leave_out: true,
            phrases: Vec::new(),
            suspend: true,
            suspend_after: 5,
            suspend_window_minutes: 60,
            suspend_hours: 24,
        }
    }
}

/// What a role may do: owners and admins, or members.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RolePolicy {
    pub enabled: bool,
    pub changes: bool,
    pub per_minute: i64,
    pub per_day: i64,
    pub instructions: String,
    /// Tools this role may not use.
    pub blocked: Vec<String>,
}

impl Default for RolePolicy {
    fn default() -> Self {
        Self {
            enabled: true,
            changes: true,
            per_minute: 10,
            per_day: 200,
            instructions: String::new(),
            blocked: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub name: String,
    pub greeting: String,
    pub instructions: String,
    /// The stop button: nobody is answered.
    pub stopped: bool,
    pub stop_reason: String,
    /// The other stop button: answers go on, changes do not.
    pub changes_stopped: bool,
    pub changes_reason: String,
    pub features: Features,
    pub context: ContextRules,
    pub guard: GuardRules,
    pub managers: RolePolicy,
    pub members: RolePolicy,
    /// Managers may read the questions and answers asked while this is on.
    pub read_texts: bool,
    pub keep_days: i64,
    /// Earlier questions of a chat sent along.
    pub earlier: i64,
    /// How often tools may be used for one answer.
    pub rounds: i64,
    pub max_tokens: i64,
    /// Answers below this are marked as unsure, 0 to 1.
    pub unsure_below: f64,
    pub version: i64,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            name: "Assistant".into(),
            greeting: "Ask about how things work here, or about your own AI usage.".into(),
            instructions: String::new(),
            stopped: false,
            stop_reason: String::new(),
            changes_stopped: false,
            changes_reason: String::new(),
            features: Features::default(),
            context: ContextRules::default(),
            guard: GuardRules::default(),
            managers: RolePolicy::default(),
            members: RolePolicy::default(),
            read_texts: false,
            keep_days: 180,
            earlier: 6,
            rounds: 3,
            max_tokens: 1200,
            unsure_below: 0.5,
            version: 0,
        }
    }
}

impl Settings {
    pub fn role(&self, manages: bool) -> &RolePolicy {
        if manages {
            &self.managers
        } else {
            &self.members
        }
    }

    fn check(&self) -> Map<String, Value> {
        let mut e = Map::new();
        let mut range = |key: &str, n: i64, from: i64, to: i64| {
            if !(from..=to).contains(&n) {
                e.insert(
                    key.into(),
                    format!("Use a whole number from {from} to {to}.").into(),
                );
            }
        };
        range("keepDays", self.keep_days, 30, 730);
        range("earlier", self.earlier, 0, 20);
        range("rounds", self.rounds, 0, 6);
        range("maxTokens", self.max_tokens, 200, 4000);
        range("context.passages", self.context.passages, 0, 10);
        range("context.maxChars", self.context.max_chars, 2000, 40_000);
        range("guard.suspendAfter", self.guard.suspend_after, 2, 50);
        range(
            "guard.suspendWindowMinutes",
            self.guard.suspend_window_minutes,
            5,
            1440,
        );
        range("guard.suspendHours", self.guard.suspend_hours, 1, 720);
        for (key, r) in [("managers", &self.managers), ("members", &self.members)] {
            range(&format!("{key}.perMinute"), r.per_minute, 1, 120);
            range(&format!("{key}.perDay"), r.per_day, 1, 10_000);
        }
        let texts = [
            ("name", &self.name, 40),
            ("greeting", &self.greeting, 300),
            ("instructions", &self.instructions, 4000),
            ("managers.instructions", &self.managers.instructions, 2000),
            ("members.instructions", &self.members.instructions, 2000),
        ];
        for (key, text, max) in texts {
            if text.trim().chars().count() > max {
                e.insert(key.into(), format!("Use {max} characters at most.").into());
            }
        }
        if self.name.trim().is_empty() {
            e.insert("name".into(), "Give the assistant a name.".into());
        }
        if !(0.0..=1.0).contains(&self.unsure_below) {
            e.insert("unsureBelow".into(), "Use a number from 0 to 1.".into());
        }
        let odd = |p: &String| !(3..=120).contains(&p.trim().chars().count());
        if self.guard.phrases.len() > 100 || self.guard.phrases.iter().any(odd) {
            let why = "Use at most 100 phrases of 3 to 120 characters.";
            e.insert("guard.phrases".into(), why.into());
        }
        e
    }
}

/// `changes` over `base`, part by part.
fn merged(base: &mut Value, changes: &Value) {
    match (base, changes) {
        (Value::Object(b), Value::Object(c)) => {
            for (k, v) in c {
                merged(b.entry(k.clone()).or_insert(Value::Null), v);
            }
        }
        (base, v) => *base = v.clone(),
    }
}

/// What only the stop buttons change, and what nobody types.
const NOT_HERE: [&str; 5] = [
    "stopped",
    "stopReason",
    "changesStopped",
    "changesReason",
    "version",
];

#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
pub struct SettingsInput {
    /// Only what changes, in the shape the settings have.
    pub changes: Map<String, Value>,
    /// The version that was read.
    pub version: i64,
}

#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
pub struct StopInput {
    /// `all` or `changes`.
    pub what: String,
    pub on: bool,
    /// Why, when it is stopped: people read it instead of an answer.
    #[serde(default)]
    pub why: String,
}

#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
pub struct ModelsInput {
    /// Empty: the AI connection's default.
    pub answer: String,
    /// The small model: it checks answers and shows people the way.
    pub check: String,
}

impl Desk {
    pub async fn assistant(&self) -> ApiResult<Settings> {
        let found = self
            .store::<Document>(SETTINGS)
            .find_one(doc! { "_id": &self.org })
            .await?;
        let mut s: Settings = found
            .as_ref()
            .and_then(|d| d.get_str("settings").ok())
            .and_then(|t| serde_json::from_str(t).ok())
            .unwrap_or_default();
        s.version = found
            .and_then(|d| d.get_i64("version").ok())
            .unwrap_or_default();
        Ok(s)
    }

    /// Writes the settings over the version that was read.
    async fn keep_settings(&self, s: &Settings) -> ApiResult<Settings> {
        let new = doc! {
            "_id": &self.org, "settings": json!(s).to_string(), "version": s.version + 1, "by": &self.email, "at": now_iso(),
        };
        let changed = || {
            clash("Somebody else changed the settings a moment ago. Reload the page and try again.")
        };
        let store = self.store::<Document>(SETTINGS);
        if s.version == 0 {
            store.insert_one(new).await.map_err(|_| changed())?;
        } else {
            let was = doc! { "_id": &self.org, "version": s.version };
            if store.replace_one(was, new).await?.matched_count == 0 {
                return Err(changed());
            }
        }
        self.assistant().await
    }

    pub async fn save_assistant(&self, input: &SettingsInput) -> ApiResult<Settings> {
        let mut s = json!(self.assistant().await?);
        let changes: Map<String, Value> = input
            .changes
            .iter()
            .filter(|(k, _)| !NOT_HERE.contains(&k.as_str()))
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect();
        let parts: Vec<&str> = changes.keys().map(String::as_str).collect();
        if let Some(odd) = parts.iter().find(|k| s.get(**k).is_none()) {
            return Err(bad_field(odd, "There is no such setting."));
        }
        merged(&mut s, &Value::Object(changes.clone()));
        let mut s: Settings = serde_json::from_value(s)
            .map_err(|_| bad_field("changes", "One of the values has the wrong kind."))?;
        s.version = input.version;
        s.guard.phrases = s
            .guard
            .phrases
            .iter()
            .map(|p| short(p, 121))
            .filter(|p| !p.is_empty())
            .collect();
        checked(s.check())?;
        let saved = self.keep_settings(&s).await?;
        self.seal(Entry::new("settings").note(format!("Changed: {}", parts.join(", "))))
            .await?;
        Ok(saved)
    }

    /// The stop buttons. Pulling one needs a reason, which people read instead of an answer.
    pub async fn stop_assistant(&self, input: &StopInput) -> ApiResult<Settings> {
        let reason = short(&input.why, 300);
        if input.on && reason.chars().count() < 3 {
            return Err(bad_field(
                "why",
                "Say why, in at least 3 characters. People read it.",
            ));
        }
        let mut s = self.assistant().await?;
        let reason = if input.on { reason } else { String::new() };
        match input.what.as_str() {
            "all" => (s.stopped, s.stop_reason) = (input.on, reason.clone()),
            "changes" => (s.changes_stopped, s.changes_reason) = (input.on, reason.clone()),
            _ => return Err(bad_field("what", "Pick all or changes.")),
        }
        let saved = self.keep_settings(&s).await?;
        let what = if input.what == "all" {
            "The assistant"
        } else {
            "Changes by the assistant"
        };
        let note = if input.on {
            format!("{what} stopped: {reason}")
        } else {
            format!("{what} started again")
        };
        self.seal(Entry::new("stop").note(note).severe(input.on))
            .await?;
        Ok(saved)
    }

    /// What the guard would do with a text. Nothing is kept.
    pub async fn test_guard(&self, text: &str, manages: bool) -> ApiResult<Value> {
        let s = self.assistant().await?;
        let found = guard::look(&short(text, 2000), &s.guard, manages);
        Ok(json!({ "stops": found.iter().any(|f| f.blocks), "findings": found }))
    }

    /// The models of the assistant's prompts; the texts are edited where every prompt of this portal is.
    pub async fn assistant_models(&self) -> ApiResult<Value> {
        let mut out = Map::new();
        for (name, key) in [
            ("answer", turn::ANSWER),
            ("rules", turn::RULES),
            ("check", turn::CHECK),
        ] {
            out.insert(name.into(), self.records.ai().prompt(&self.org, key).await?);
        }
        Ok(out.into())
    }

    pub async fn save_assistant_models(&self, input: &ModelsInput) -> ApiResult<Value> {
        for (key, model) in [
            (turn::ANSWER, &input.answer),
            (turn::CHECK, &input.check),
            (help::HELP, &input.check),
        ] {
            let now = self.records.ai().prompt(&self.org, key).await?;
            if now["model"].as_str().unwrap_or_default() == model.trim() {
                continue;
            }
            let edit = PromptEdit {
                content: now["content"].as_str().unwrap_or_default(),
                model: Some(model.trim()),
                enabled: None,
                version: now["version"].as_i64().unwrap_or_default(),
            };
            self.records
                .ai()
                .save_prompt(&self.org, key, &edit, &self.email)
                .await?;
            let named = if model.trim().is_empty() {
                "the default"
            } else {
                model.trim()
            };
            self.seal(Entry::new("settings").note(format!("Model of {key}: {named}")))
                .await?;
        }
        self.assistant_models().await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn holds_every_setting_to_its_range() {
        assert!(Settings::default().check().is_empty());
        let mut s = Settings {
            name: " ".into(),
            rounds: 9,
            unsure_below: 2.0,
            ..Settings::default()
        };
        s.members.per_day = 0;
        s.guard.phrases = vec!["ab".into()];
        s.instructions = "x".repeat(4001);
        let mut keys: Vec<String> = s.check().keys().cloned().collect();
        keys.sort();
        assert_eq!(
            keys,
            [
                "guard.phrases",
                "instructions",
                "members.perDay",
                "name",
                "rounds",
                "unsureBelow"
            ]
        );
    }

    #[test]
    fn changes_only_what_is_said() {
        let mut s = json!(Settings::default());
        merged(
            &mut s,
            &json!({ "features": { "memory": false }, "name": "Helper" }),
        );
        let s: Settings = serde_json::from_value(s).unwrap();
        assert!(!s.features.memory && s.features.undo);
        assert_eq!((s.name.as_str(), s.rounds), ("Helper", 3));
    }
}
