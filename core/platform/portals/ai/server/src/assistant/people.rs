//! The rules for single people, as managers read and change them.

use super::access::{PersonRule, known_tools};
use super::audit::Entry;
use super::{COUNTS, PEOPLE, read, short, shown};
use crate::desk::{Desk, bad_field, checked};
use crate::util::{day_of, instant_ms, now_ms};
use mongodb::bson::{Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::mcp::schemars;
use portal_engine::tenancy;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::HashMap;

#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct PersonInput {
    /// `role`, `read-only` or `blocked`.
    pub access: String,
    pub per_minute: Option<i64>,
    pub per_day: Option<i64>,
    pub instructions: String,
    pub note: String,
    pub allow: Vec<String>,
    pub block: Vec<String>,
    /// An ISO 8601 moment; for good without it.
    pub ends_at: Option<String>,
}

impl Desk {
    /// Everybody in the organization who can open this portal, with their rules and their questions of today.
    pub async fn assistant_people(&self) -> ApiResult<Value> {
        let rules = self
            .store::<PersonRule>(PEOPLE)
            .find(doc! { "org": &self.org })
            .await?;
        let mut rules: HashMap<String, PersonRule> = read(rules)
            .await?
            .into_iter()
            .map(|r| (r.email.clone(), r))
            .collect();
        let (now, offset) = (now_ms(), self.limit_settings().await?.utc_offset_minutes);
        let today = day_of(now, offset);
        let members = tenancy::members(&self.records.db, &self.org).await?;
        let ids: Vec<String> = members
            .iter()
            .map(|m| format!("{}|{}|{today}", self.org, m.email))
            .collect();
        let counts = self
            .store::<Document>(COUNTS)
            .find(doc! { "_id": { "$in": ids } })
            .await?;
        let counts: HashMap<String, i64> = read(counts)
            .await?
            .iter()
            .map(|d| {
                (
                    d.get_str("_id").unwrap_or_default().to_owned(),
                    d.get_i64("n").unwrap_or_default(),
                )
            })
            .collect();
        let s = self.assistant().await?;
        let mut items = Vec::new();
        for m in members {
            let manages = m.role != "member";
            let rule = rules.remove(&m.email);
            let caps = super::access::caps_of(&s, rule.as_ref(), manages, now);
            items.push(json!({
                "email": m.email, "name": self.records.staff().name_of(&m.email).await?, "role": m.role,
                "today": counts.get(&format!("{}|{}|{today}", self.org, m.email)).copied().unwrap_or_default(),
                "perMinute": caps.per_minute, "perDay": caps.per_day, "shut": caps.shut, "noChanges": caps.no_changes,
                "suspended": rule.as_ref().is_some_and(|r| r.suspended_until > now),
                "rule": rule.as_ref().map(shown),
            }));
        }
        Ok(json!({ "items": items }))
    }

    /// Whose rules these are: somebody of the organization, and not the one at the desk.
    async fn somebody(&self, email: &str) -> ApiResult<String> {
        let email = email.trim().to_lowercase();
        if email == self.email && !self.platform {
            return Err(ApiError::forbidden(
                "You cannot change your own rules. Ask another owner or admin.",
            ));
        }
        let members = tenancy::members(&self.records.db, &self.org).await?;
        if members.iter().any(|m| m.email == email) {
            Ok(email)
        } else {
            Err(ApiError::not_found(
                "Nobody in this organization has that email.",
            ))
        }
    }

    /// Writes the rules of one person. Plain role rules with nothing added take the entry away.
    pub async fn save_person(&self, email: &str, input: &PersonInput) -> ApiResult<Value> {
        let email = self.somebody(email).await?;
        let mut e = Map::new();
        if !["", "role", "read-only", "blocked"].contains(&input.access.as_str()) {
            e.insert("access".into(), "Pick role, read-only or blocked.".into());
        }
        for (key, n, max) in [
            ("perMinute", input.per_minute, 120),
            ("perDay", input.per_day, 10_000),
        ] {
            if n.is_some_and(|n| !(1..=max).contains(&n)) {
                e.insert(
                    key.into(),
                    format!("Use a whole number from 1 to {max}.").into(),
                );
            }
        }
        let mut tools = |key: &str, ids: &[String]| {
            known_tools(ids).unwrap_or_else(|why| {
                e.insert(key.into(), why.into());
                Vec::new()
            })
        };
        let (allow, block) = (tools("allow", &input.allow), tools("block", &input.block));
        let ends = input
            .ends_at
            .as_deref()
            .map(str::trim)
            .filter(|t| !t.is_empty());
        let ends_at = ends.and_then(instant_ms);
        if ends.is_some() && ends_at.is_none_or(|t| t <= now_ms()) {
            e.insert("endsAt".into(), "Use a moment in the future.".into());
        }
        checked(e)?;
        let was = self.person_rule(&email).await?.unwrap_or_default();
        let access = if input.access.is_empty() {
            "role"
        } else {
            &input.access
        };
        let rule = PersonRule {
            id: self.person_id(&email),
            org: self.org.clone(),
            email: email.clone(),
            access: access.to_owned(),
            per_minute: input.per_minute,
            per_day: input.per_day,
            instructions: short(&input.instructions, 2000),
            note: short(&input.note, 300),
            allow,
            block,
            ends_at,
            suspended_until: was.suspended_until,
            by: self.email.clone(),
            at: now_ms(),
        };
        self.store::<PersonRule>(PEOPLE)
            .replace_one(self.named(&rule.id), &rule)
            .upsert(true)
            .await?;
        self.seal(Entry::new("access").note(format!("Rules of {email}: {access}")))
            .await?;
        Ok(shown(&rule))
    }

    /// Ends a suspension.
    pub async fn lift_suspension(&self, email: &str) -> ApiResult<Value> {
        let email = self.somebody(email).await?;
        let done = self
            .store::<PersonRule>(PEOPLE)
            .update_one(
                doc! { "_id": self.person_id(&email), "suspendedUntil": { "$gt": now_ms() } },
                doc! { "$set": { "suspendedUntil": 0_i64 } },
            )
            .await?;
        if done.matched_count == 0 {
            return Err(bad_field("email", "This person is not suspended."));
        }
        self.seal(Entry::new("access").note(format!("Suspension of {email} lifted")))
            .await?;
        Ok(json!({ "email": email, "suspended": false }))
    }
}
