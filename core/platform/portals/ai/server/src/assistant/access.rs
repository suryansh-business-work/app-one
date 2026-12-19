//! What the assistant may do for whom: the tools it has, the rules of a role, the rules of one person on top, and how
//! many questions there are in a minute and a day. Tools run as the person, so nobody reaches more through the
//! assistant than through the pages.

use super::audit::Entry;
use super::settings::Settings;
use super::{COUNTS, PEOPLE, guard};
use crate::calls::in_days;
use crate::desk::{DAY_MS, Desk};
use crate::util::{day_of, now_ms};
use axum::http::StatusCode;
use mongodb::bson::{Document, doc};
use mongodb::options::ReturnDocument;
use portal_engine::error::{ApiError, ApiResult};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// Something the assistant can look up or change.
pub struct Tool {
    pub id: &'static str,
    pub label: &'static str,
    /// What it does, for people and for the model.
    pub about: &'static str,
    /// Its arguments, as the model reads them.
    pub args: &'static str,
    /// Only for owners and admins, whatever the settings say.
    pub managers: bool,
    /// Changes something, so it waits for the person's yes.
    pub changes: bool,
}

const fn look(
    id: &'static str,
    label: &'static str,
    about: &'static str,
    args: &'static str,
    managers: bool,
) -> Tool {
    Tool {
        id,
        label,
        about,
        args,
        managers,
        changes: false,
    }
}

const fn change(
    id: &'static str,
    label: &'static str,
    about: &'static str,
    args: &'static str,
    managers: bool,
) -> Tool {
    Tool {
        changes: true,
        ..look(id, label, about, args, managers)
    }
}

pub const SEARCH: &str = "search_articles";
pub const READ: &str = "read_article";

pub const TOOLS: [Tool; 16] = [
    look(
        "find_page",
        "Find a page",
        "Where something is in DashApp: pages the person may open, with their links. Give the link with your answer.",
        r#"{"query": "words, in English"}"#,
        false,
    ),
    look(
        SEARCH,
        "Search articles",
        "Finds articles of the organization that fit some words.",
        r#"{"query": "words"}"#,
        false,
    ),
    look(
        READ,
        "Read an article",
        "One article in full.",
        r#"{"id": "from search_articles"}"#,
        false,
    ),
    look(
        "my_usage",
        "My AI usage",
        "The person's own AI allowance, what they used and their requests for more.",
        "{}",
        false,
    ),
    look(
        "find_prompts",
        "Search the prompt library",
        "Prompts people keep in the library.",
        r#"{"query": "words"}"#,
        false,
    ),
    look(
        "read_prompt",
        "Read a prompt",
        "One prompt of the library in full.",
        r#"{"id": "from find_prompts"}"#,
        false,
    ),
    look(
        "ai_overview",
        "AI overview",
        "What AI cost and how it ran over the last days, for the whole organization.",
        r#"{"days": 30}"#,
        true,
    ),
    look(
        "ai_features",
        "AI features",
        "Every AI feature, whether it is on and what it used.",
        "{}",
        true,
    ),
    look(
        "ai_limits",
        "AI limits",
        "Where channels, apps and people stand against their limits.",
        "{}",
        true,
    ),
    look(
        "limit_requests",
        "Requests for more",
        "Requests for more AI usage that wait for an answer.",
        "{}",
        true,
    ),
    look(
        "ai_flows",
        "Automation flows",
        "The automation flows and whether they are on.",
        "{}",
        true,
    ),
    change(
        "request_more_usage",
        "Ask for more AI usage",
        "Asks the admins for more AI usage for the person.",
        r#"{"amountUsd": 5, "reason": "at least 10 characters"}"#,
        false,
    ),
    change(
        "create_prompt",
        "Add a prompt",
        "Puts a new prompt into the library.",
        r#"{"title": "", "prompt": "", "description": "", "category": "general"}"#,
        false,
    ),
    change(
        "switch_feature",
        "Switch an AI feature",
        "Switches an AI feature on or off for the whole organization.",
        r#"{"id": "from ai_features", "enabled": false}"#,
        true,
    ),
    change(
        "set_flow_status",
        "Switch a flow",
        "Makes an automation flow active or paused.",
        r#"{"id": "from ai_flows", "status": "active or paused"}"#,
        true,
    ),
    change(
        "draft_article",
        "Draft an article",
        "Writes an article as a draft a manager can publish.",
        r#"{"title": "", "body": "", "topic": ""}"#,
        true,
    ),
];

pub fn tool(id: &str) -> Option<&'static Tool> {
    TOOLS.iter().find(|t| t.id == id)
}

/// The ids among `wanted` that are tools, once each; an unknown one is refused by name.
pub fn known_tools(wanted: &[String]) -> Result<Vec<String>, String> {
    match wanted.iter().find(|w| tool(w).is_none()) {
        Some(odd) => Err(format!("There is no tool called {odd}.")),
        None => Ok(TOOLS
            .iter()
            .map(|t| t.id.to_owned())
            .filter(|id| wanted.contains(id))
            .collect()),
    }
}

/// Rules for one person on top of their role's.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PersonRule {
    #[serde(rename = "_id")]
    pub id: String,
    pub org: String,
    pub email: String,
    /// `role` (the role's rules), `read-only` or `blocked`; empty is `role`.
    pub access: String,
    pub per_minute: Option<i64>,
    pub per_day: Option<i64>,
    pub instructions: String,
    /// Why; the person reads it when they are blocked.
    pub note: String,
    /// Tools given back although the role may not use them.
    pub allow: Vec<String>,
    pub block: Vec<String>,
    /// After this the role's rules count again.
    pub ends_at: Option<i64>,
    /// Set by the guard after too many violations.
    pub suspended_until: i64,
    pub by: String,
    pub at: i64,
}

/// What the person at the desk may do right now.
#[derive(Debug, Clone, PartialEq)]
pub struct Caps {
    /// Why they get no answer at all.
    pub shut: Option<String>,
    /// Why nothing may be changed.
    pub no_changes: Option<&'static str>,
    pub per_minute: i64,
    pub per_day: i64,
    pub instructions: String,
    pub blocked: Vec<String>,
}

pub fn caps_of(s: &Settings, rule: Option<&PersonRule>, manages: bool, now: i64) -> Caps {
    let role = s.role(manages);
    let suspended = rule.is_some_and(|r| r.suspended_until > now);
    let rule = rule.filter(|r| r.ends_at.is_none_or(|e| e > now));
    let access = rule.map_or("", |r| r.access.as_str());
    let shut = if s.stopped {
        Some(format!("{} is stopped: {}", s.name, s.stop_reason))
    } else if suspended {
        Some("You cannot use the assistant for now, because several messages broke its rules. An admin can lift this.".into())
    } else if access == "blocked" {
        let why = rule.map_or("", |r| r.note.as_str());
        Some(if why.is_empty() {
            "An admin switched the assistant off for you.".into()
        } else {
            format!("An admin switched the assistant off for you: {why}")
        })
    } else if role.enabled {
        None
    } else {
        Some("The assistant is switched off for your role.".into())
    };
    let no_changes = if !s.features.changes {
        Some("Changes by the assistant are switched off.")
    } else if s.changes_stopped {
        Some("Changes by the assistant are stopped for now.")
    } else if !role.changes {
        Some("Your role may not change things through the assistant.")
    } else if access == "read-only" {
        Some("You may only look things up with the assistant.")
    } else {
        None
    };
    let mut blocked: Vec<String> = role.blocked.clone();
    if let Some(r) = rule {
        blocked.retain(|t| !r.allow.contains(t));
        blocked.extend(r.block.iter().cloned());
    }
    Caps {
        shut,
        no_changes,
        per_minute: rule.and_then(|r| r.per_minute).unwrap_or(role.per_minute),
        per_day: rule.and_then(|r| r.per_day).unwrap_or(role.per_day),
        instructions: rule.map(|r| r.instructions.clone()).unwrap_or_default(),
        blocked,
    }
}

impl Caps {
    /// Why this tool may not be used; nothing when it may.
    pub fn refuses(&self, t: &Tool, s: &Settings, manages: bool) -> Option<&'static str> {
        if t.managers && !manages {
            Some("Only owners and admins may use this.")
        } else if [SEARCH, READ, "draft_article"].contains(&t.id) && !s.features.knowledge {
            Some("Articles are switched off.")
        } else if self.blocked.iter().any(|b| b == t.id) {
            Some("An admin switched this tool off.")
        } else if t.changes {
            self.no_changes
        } else {
            None
        }
    }

    /// The tools this person has, as the model reads them.
    pub fn tools_text(&self, s: &Settings, manages: bool) -> String {
        let lines: Vec<String> = TOOLS
            .iter()
            .filter(|t| self.refuses(t, s, manages).is_none())
            .map(|t| {
                let waits = if t.changes {
                    " It only writes a proposal: the person approves it."
                } else {
                    ""
                };
                format!("- {}: {}{waits} Arguments: {}", t.id, t.about, t.args)
            })
            .collect();
        if lines.is_empty() {
            "You have no tools.".into()
        } else {
            lines.join("\n")
        }
    }
}

impl Desk {
    pub fn person_id(&self, email: &str) -> String {
        format!("{}|{email}", self.org)
    }

    pub async fn person_rule(&self, email: &str) -> ApiResult<Option<PersonRule>> {
        Ok(self
            .store::<PersonRule>(PEOPLE)
            .find_one(self.named(&self.person_id(email)))
            .await?)
    }

    pub async fn caps(&self, s: &Settings) -> ApiResult<Caps> {
        let rule = self.person_rule(&self.email).await?;
        Ok(caps_of(s, rule.as_ref(), self.manages, now_ms()))
    }

    /// Counts a question, and refuses it when the minute or the day is full.
    pub async fn count_question(&self, caps: &Caps) -> ApiResult<()> {
        let now = now_ms();
        let offset = self.limit_settings().await?.utc_offset_minutes;
        let spans = [
            (format!("m{}", now / 60_000), caps.per_minute, "minute"),
            (day_of(now, offset), caps.per_day, "day"),
        ];
        for (span, max, name) in spans {
            let id = format!("{}|{}|{span}", self.org, self.email);
            let n = self
                .store::<Document>(COUNTS)
                .find_one_and_update(
                    doc! { "_id": id },
                    doc! { "$inc": { "n": 1_i64 }, "$setOnInsert": { "expireAt": in_days(2) } },
                )
                .upsert(true)
                .return_document(ReturnDocument::After)
                .await?
                .and_then(|d| d.get_i64("n").ok())
                .unwrap_or_default();
            if n > max {
                // Once per minute or day is enough to know.
                if n == max + 1 {
                    let note = format!("More than {max} questions in one {name}");
                    self.seal(
                        Entry::new("refused")
                            .note(note)
                            .violation(guard::LIMIT, false),
                    )
                    .await?;
                }
                let why = format!(
                    "You asked {max} questions this {name}, the most you can. Try again next {name}."
                );
                return Err(ApiError::new(StatusCode::TOO_MANY_REQUESTS, why));
            }
        }
        Ok(())
    }

    /// Suspends the person when they broke the rules too often; says whether it did.
    pub async fn suspend_if_needed(&self, s: &Settings) -> ApiResult<bool> {
        let g = &s.guard;
        let since = now_ms() - g.suspend_window_minutes * 60_000;
        if !g.suspend || self.violations_since(since).await? < g.suspend_after.unsigned_abs() {
            return Ok(false);
        }
        let until = now_ms() + g.suspend_hours * DAY_MS / 24;
        self.store::<PersonRule>(PEOPLE)
            .update_one(
                self.named(&self.person_id(&self.email)),
                doc! { "$set": { "suspendedUntil": until, "email": &self.email } },
            )
            .upsert(true)
            .await?;
        let note = format!(
            "Suspended for {} hours after {} violations",
            g.suspend_hours, g.suspend_after
        );
        self.seal(Entry::new("suspended").note(note).severe(true))
            .await?;
        Ok(true)
    }

    /// Every tool with who may use it, for the settings page.
    pub async fn tool_list(&self) -> ApiResult<Value> {
        let s = self.assistant().await?;
        let state = |t: &Tool, manages: bool| {
            let caps = caps_of(&s, None, manages, now_ms());
            json!({ "on": caps.refuses(t, &s, manages).is_none(), "why": caps.refuses(t, &s, manages) })
        };
        let items: Vec<Value> = TOOLS
            .iter()
            .map(|t| {
                json!({ "id": t.id, "label": t.label, "about": t.about, "changes": t.changes, "managersOnly": t.managers,
                    "managers": state(t, true), "members": state(t, false) })
            })
            .collect();
        Ok(json!({ "items": items }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_000_000;

    fn rule(access: &str) -> PersonRule {
        PersonRule {
            access: access.into(),
            ..PersonRule::default()
        }
    }

    #[test]
    fn says_why_somebody_gets_no_answer() {
        let mut s = Settings::default();
        assert_eq!(caps_of(&s, None, false, NOW).shut, None);
        let blocked = PersonRule {
            note: "On leave".into(),
            ..rule("blocked")
        };
        assert!(
            caps_of(&s, Some(&blocked), false, NOW)
                .shut
                .unwrap()
                .ends_with("On leave")
        );
        assert!(
            caps_of(&s, Some(&rule("blocked")), true, NOW)
                .shut
                .is_some()
        );
        let over = PersonRule {
            ends_at: Some(NOW - 1),
            ..blocked
        };
        assert_eq!(caps_of(&s, Some(&over), false, NOW).shut, None);
        let suspended = PersonRule {
            suspended_until: NOW + 1,
            ..over
        };
        assert!(caps_of(&s, Some(&suspended), false, NOW).shut.is_some());
        s.members.enabled = false;
        assert!(
            caps_of(&s, None, false, NOW).shut.is_some()
                && caps_of(&s, None, true, NOW).shut.is_none()
        );
        (s.stopped, s.stop_reason) = (true, "Under repair".into());
        assert!(
            caps_of(&s, None, true, NOW)
                .shut
                .unwrap()
                .contains("Under repair")
        );
    }

    #[test]
    fn gives_each_person_their_own_tools() {
        let mut s = Settings::default();
        s.members.blocked = vec!["find_prompts".into(), "read_prompt".into()];
        let mine = PersonRule {
            allow: vec!["find_prompts".into()],
            block: vec!["my_usage".into()],
            ..rule("read-only")
        };
        let caps = caps_of(&s, Some(&mine), false, NOW);
        let why = |id: &str| caps.refuses(tool(id).unwrap(), &s, false);
        assert_eq!(why("find_prompts"), None);
        assert!(
            why("read_prompt").is_some()
                && why("my_usage").is_some()
                && why("create_prompt").is_some()
        );
        assert!(why("ai_overview").unwrap().contains("owners"));
        let text = caps.tools_text(&s, false);
        assert!(
            text.contains("find_prompts")
                && !text.contains("my_usage")
                && !text.contains("proposal")
        );
        s.features.knowledge = false;
        s.features.changes = false;
        let all = caps_of(&s, None, true, NOW);
        assert!(all.refuses(tool(SEARCH).unwrap(), &s, true).is_some());
        assert!(
            all.refuses(tool("switch_feature").unwrap(), &s, true)
                .unwrap()
                .contains("switched off")
        );
        s.features.changes = true;
        s.changes_stopped = true;
        assert!(
            caps_of(&s, None, true, NOW)
                .no_changes
                .unwrap()
                .contains("stopped")
        );
        s.changes_stopped = false;
        s.managers.changes = false;
        assert!(
            caps_of(&s, None, true, NOW)
                .no_changes
                .unwrap()
                .contains("role")
        );
        let none = Caps {
            blocked: TOOLS.iter().map(|t| t.id.to_owned()).collect(),
            ..caps
        };
        assert_eq!(none.tools_text(&s, true), "You have no tools.");
    }

    #[test]
    fn knows_its_tools() {
        assert_eq!(
            known_tools(&["read_article".into(), "search_articles".into()]).unwrap(),
            ["search_articles", "read_article"]
        );
        assert!(known_tools(&["fly".into()]).is_err());
    }
}
