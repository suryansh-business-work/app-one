//! What waits for the person, shown before they ask: their allowance, answers to what they asked for, and for
//! managers what needs a decision. Each can be put away for a day.

use super::handover::HANDOVERS;
use super::turn::Message;
use super::{AUDIT, DISMISSED, MESSAGES, read};
use crate::calls::{calls_in, in_days};
use crate::desk::{DAY_MS, Desk, obj};
use crate::stats;
use crate::util::{now_ms, text, text_or};
use mongodb::bson::{Document, doc};
use portal_engine::error::ApiResult;
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::HashSet;

/// Answers stay in the list this long.
const FRESH: i64 = 7 * DAY_MS;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Alert {
    /// Changes with the number in it, so a new one shows although the last was put away.
    id: String,
    /// `info` or `warning`.
    level: &'static str,
    text: String,
    /// The section of this portal it is about; nothing when there is none to open.
    section: &'static str,
}

fn alert(id: impl Into<String>, warning: bool, text: String, section: &'static str) -> Alert {
    Alert {
        id: id.into(),
        level: if warning { "warning" } else { "info" },
        text,
        section,
    }
}

/// "1 question" or "3 questions".
fn counted(n: usize, one: &str, many: &str) -> String {
    if n == 1 {
        format!("1 {one}")
    } else {
        format!("{n} {many}")
    }
}

impl Desk {
    async fn how_many(&self, module: &str, filter: Value) -> ApiResult<usize> {
        Ok(self
            .records
            .all(&self.org, module, &obj(filter))
            .await?
            .len())
    }

    /// What waits for anybody: their allowance and their answers.
    async fn own_alerts(&self) -> ApiResult<Vec<Alert>> {
        let mut out = Vec::new();
        let usage = self.my_usage().await?;
        let state = usage["allowance"]["state"]
            .as_str()
            .unwrap_or_default()
            .to_owned();
        let period = usage["period"].as_str().unwrap_or_default();
        let used = format!(
            "{} of {}",
            usage["usedText"].as_str().unwrap_or_default(),
            usage["limitText"].as_str().unwrap_or_default()
        );
        match state.as_str() {
            "near" => out.push(alert(
                format!("near-{period}"),
                false,
                format!("Your AI allowance is nearly used up: {used}."),
                "limits",
            )),
            "reached" | "blocked" => out.push(alert(
                format!("reached-{period}"),
                true,
                format!("Your AI allowance is used up: {used}. Ask for more."),
                "limits",
            )),
            _ => {}
        }
        let since = now_ms() - FRESH;
        for r in usage["requests"].as_array().into_iter().flatten() {
            let v = obj(r["values"].clone());
            let decided = crate::calls::moment(text(&v, "decidedAt").as_deref());
            let status = text_or(&v, "status");
            if status != "pending" && decided >= since {
                let id = r["id"].as_str().unwrap_or_default();
                let word = if status == "approved" {
                    "approved"
                } else {
                    "declined"
                };
                out.push(alert(
                    format!("request-{id}"),
                    false,
                    format!("Your request for more AI usage was {word}."),
                    "requests",
                ));
            }
        }
        for h in self.answered_handovers(since).await? {
            let text = format!("An admin answered: {}", text_or(&h.values, "title"));
            out.push(alert(format!("handover-{}", h.id), false, text, HANDOVERS));
        }
        Ok(out)
    }

    /// What waits for owners and admins.
    async fn manager_alerts(&self) -> ApiResult<Vec<Alert>> {
        let mut out = Vec::new();
        let mut add = |key: &str, n: usize, warning: bool, text: String, section| {
            if n > 0 {
                out.push(alert(format!("{key}-{n}"), warning, text, section));
            }
        };
        let n = self
            .how_many("limit-requests", json!({ "status": "pending" }))
            .await?;
        add(
            "requests",
            n,
            false,
            format!(
                "{} more AI usage.",
                counted(n, "person asks for", "people ask for")
            ),
            "requests",
        );
        let n = self
            .how_many(HANDOVERS, json!({ "status": "open" }))
            .await?;
        add(
            "open",
            n,
            false,
            format!(
                "{} for an admin.",
                counted(n, "question waits", "questions wait")
            ),
            HANDOVERS,
        );
        let n = self.how_many("checks", json!({ "risk": "high" })).await?;
        add(
            "uploads",
            n,
            true,
            format!(
                "{} as high risk.",
                counted(n, "upload is marked", "uploads are marked")
            ),
            "checks",
        );
        let open = doc! { "org": &self.org, "review": "open", "rating": -1_i64 };
        let n = self
            .store::<Message>(MESSAGES)
            .count_documents(open)
            .await?;
        let n = usize::try_from(n).unwrap_or_default();
        add(
            "feedback",
            n,
            false,
            format!(
                "{} to look at.",
                counted(
                    n,
                    "answer somebody did not like",
                    "answers people did not like"
                )
            ),
            "assistant-feedback",
        );
        let day = doc! { "org": &self.org, "level": "serious", "violation": { "$ne": "" }, "at": { "$gte": now_ms() - DAY_MS } };
        let n = self.store::<Document>(AUDIT).count_documents(day).await?;
        let n = usize::try_from(n).unwrap_or_default();
        add(
            "violations",
            n,
            true,
            format!(
                "{} in the last day.",
                counted(
                    n,
                    "message was stopped by the guard",
                    "messages were stopped by the guard"
                )
            ),
            "assistant-log",
        );
        let calls = calls_in(
            &self.records,
            &self.org,
            now_ms() - FRESH,
            now_ms() + DAY_MS,
        )
        .await?;
        let models = stats::unpriced_models(&calls.iter().collect::<Vec<_>>());
        add(
            "unpriced",
            models.len(),
            false,
            format!(
                "No price is set for {}, so its cost is missing.",
                models.join(", ")
            ),
            "models",
        );
        Ok(out)
    }

    fn dismissal(&self, id: &str) -> String {
        format!("{}|{}|{id}", self.org, self.email)
    }

    /// Everything that waits for the person and was not put away.
    pub async fn alerts(&self) -> ApiResult<Value> {
        if !self.assistant().await?.features.alerts {
            return Ok(json!({ "items": [] }));
        }
        let mut all = self.own_alerts().await?;
        if self.manages {
            all.extend(self.manager_alerts().await?);
        }
        let ids: Vec<String> = all.iter().map(|a| self.dismissal(&a.id)).collect();
        let gone = self
            .store::<Document>(DISMISSED)
            .find(doc! { "_id": { "$in": ids } })
            .await?;
        let gone: HashSet<String> = read(gone)
            .await?
            .iter()
            .filter_map(|d| d.get_str("_id").ok().map(str::to_owned))
            .collect();
        all.retain(|a| !gone.contains(&self.dismissal(&a.id)));
        Ok(json!({ "items": all }))
    }

    pub async fn dismiss_alert(&self, id: &str) -> ApiResult<Value> {
        let key = self.dismissal(id.get(..120).unwrap_or(id));
        self.store::<Document>(DISMISSED)
            .update_one(
                doc! { "_id": key },
                doc! { "$set": { "expireAt": in_days(1) } },
            )
            .upsert(true)
            .await?;
        self.alerts().await
    }

    /// What the chat page starts with: the assistant as this person has it.
    pub async fn assistant_start(&self) -> ApiResult<Value> {
        let s = self.assistant().await?;
        let caps = self.caps(&s).await?;
        let tools: Vec<Value> = super::access::TOOLS
            .iter()
            .filter(|t| caps.refuses(t, &s, self.manages).is_none())
            .map(
                |t| json!({ "id": t.id, "label": t.label, "about": t.about, "changes": t.changes }),
            )
            .collect();
        Ok(json!({
            "name": s.name, "greeting": s.greeting, "features": s.features, "shut": caps.shut, "noChanges": caps.no_changes,
            "readTexts": s.read_texts, "keepDays": s.keep_days, "perDay": caps.per_day, "tools": tools,
            "waiting": self.waiting_actions().await?,
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_in_words() {
        assert_eq!(counted(1, "question", "questions"), "1 question");
        assert_eq!(counted(3, "question", "questions"), "3 questions");
        assert_eq!(alert("a", true, String::new(), "x").level, "warning");
    }
}
