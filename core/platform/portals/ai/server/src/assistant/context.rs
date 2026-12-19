//! What the assistant is told besides the question, part by part: the organization's own words, notes for some
//! people and some time, who is asking, what they asked it to remember, articles that fit, and where things are.
//! Parts share one size. They are filled in a fixed order, so when the space is used up the organization's words
//! are still there and the extras are not.

use super::access::{self, Caps};
use super::audit::Entry;
use super::settings::Settings;
use super::{BLOCKS, all_shown, guard, new_id, read, short, shown};
use crate::desk::{Desk, checked};
use crate::stats::estimate_tokens;
use crate::util::{instant_ms, iso, now_ms};
use mongodb::bson::doc;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::mcp::schemars;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

/// The audience that means owners and admins; any other is the id of a portal people can open.
pub const MANAGERS: &str = "managers";

/// Who reads something: everybody when the audience is empty, owners and admins always.
pub fn reaches(audience: &[String], manages: bool, portals: &[String]) -> bool {
    audience.is_empty() || manages || audience.iter().any(|a| portals.contains(a))
}

/// An audience as it is stored: known portals and `managers`, once each.
pub fn audience_of(wanted: &[String]) -> Result<Vec<String>, String> {
    let known = portal_engine::catalog::catalog().ids();
    let mut out: Vec<String> = Vec::new();
    for a in wanted.iter().map(|a| a.trim()).filter(|a| !a.is_empty()) {
        if a != MANAGERS && !known.iter().any(|k| k == a) {
            return Err(format!("There is no portal called {a}."));
        }
        if !out.iter().any(|o| o == a) {
            out.push(a.to_owned());
        }
    }
    Ok(out)
}

/// A note managers give the assistant for some people, for some time.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Block {
    #[serde(rename = "_id")]
    id: String,
    org: String,
    title: String,
    body: String,
    enabled: bool,
    priority: i64,
    audience: Vec<String>,
    starts_at: Option<i64>,
    ends_at: Option<i64>,
    used: i64,
    at: i64,
    by: String,
}

#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BlockInput {
    pub title: String,
    pub body: String,
    #[serde(default = "yes")]
    pub enabled: bool,
    #[serde(default)]
    pub priority: i64,
    #[serde(default)]
    pub audience: Vec<String>,
    /// ISO 8601 moments; always without them.
    #[serde(default)]
    pub starts_at: Option<String>,
    #[serde(default)]
    pub ends_at: Option<String>,
}

fn yes() -> bool {
    true
}

/// One part of what the assistant is told.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Part {
    pub key: &'static str,
    pub label: &'static str,
    pub text: String,
    /// Why it is empty, if it is.
    pub left_out: &'static str,
}

/// An article the answer may name as its source.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Source {
    pub id: String,
    pub title: String,
}

#[derive(Debug, Clone)]
pub struct Told {
    pub parts: Vec<Part>,
    pub sources: Vec<Source>,
    /// The notes among the parts.
    pub blocks: Vec<String>,
}

impl Told {
    /// The parts as one text.
    pub fn text(&self) -> String {
        self.parts
            .iter()
            .filter(|p| !p.text.is_empty())
            .map(|p| format!("<{0}>\n{1}\n</{0}>", p.key, p.text))
            .collect::<Vec<_>>()
            .join("\n\n")
    }
}

/// Keeps the parts that fit into `max` characters, in their order.
fn fit(parts: &mut [Part], max: usize) {
    let mut left = max;
    for p in parts {
        let size = p.text.chars().count();
        if size > left {
            p.text.clear();
            p.left_out = "No space left";
        } else {
            left -= size;
        }
        if p.text.is_empty() && p.left_out.is_empty() {
            p.left_out = "Nothing to say";
        }
    }
}

#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
pub struct PreviewInput {
    /// `manager` or `member`.
    pub role: String,
    #[serde(default)]
    pub question: String,
    /// The portals that person can open.
    #[serde(default)]
    pub portals: Vec<String>,
}

impl Desk {
    /* ------------------------------ notes ------------------------------ */

    pub async fn block_list(&self) -> ApiResult<Value> {
        let rows = self
            .store::<Block>(BLOCKS)
            .find(doc! { "org": &self.org })
            .sort(doc! { "priority": -1, "at": -1 })
            .await?;
        Ok(json!({ "items": all_shown(&read(rows).await?) }))
    }

    /// Writes a note, new without an id.
    pub async fn save_block(&self, id: Option<&str>, input: &BlockInput) -> ApiResult<Value> {
        let (title, body) = (input.title.trim(), input.body.trim());
        let mut e = Map::new();
        let mut size = |key: &str, text: &str, from: usize, to: usize| {
            if !(from..=to).contains(&text.chars().count()) {
                e.insert(key.into(), format!("Use {from} to {to} characters.").into());
            }
        };
        size("title", title, 3, 120);
        size("body", body, 10, 4000);
        if !(0..=100).contains(&input.priority) {
            e.insert("priority".into(), "Use 0 to 100.".into());
        }
        let mut moment = |key: &str, text: &Option<String>| {
            let text = text.as_deref().map(str::trim).filter(|t| !t.is_empty())?;
            let ms = instant_ms(text);
            if ms.is_none() {
                e.insert(key.into(), "Use a date and time.".into());
            }
            ms
        };
        let (starts_at, ends_at) = (
            moment("startsAt", &input.starts_at),
            moment("endsAt", &input.ends_at),
        );
        if matches!((starts_at, ends_at), (Some(a), Some(b)) if a >= b) {
            e.insert("endsAt".into(), "The end must be after the start.".into());
        }
        let audience = audience_of(&input.audience).unwrap_or_else(|why| {
            e.insert("audience".into(), why.into());
            Vec::new()
        });
        checked(e)?;
        let blocks = self.store::<Block>(BLOCKS);
        let was = match id {
            Some(id) => Some(
                blocks
                    .find_one(self.named(id))
                    .await?
                    .ok_or_else(no_block)?,
            ),
            None => None,
        };
        let block = Block {
            id: was.as_ref().map_or_else(new_id, |b| b.id.clone()),
            org: self.org.clone(),
            title: title.into(),
            body: body.into(),
            enabled: input.enabled,
            priority: input.priority,
            audience,
            starts_at,
            ends_at,
            used: was.map_or(0, |b| b.used),
            at: now_ms(),
            by: self.email.clone(),
        };
        blocks
            .replace_one(self.named(&block.id), &block)
            .upsert(true)
            .await?;
        self.seal(Entry::new("note").note(format!("Saved the note \"{title}\"")))
            .await?;
        Ok(shown(&block))
    }

    pub async fn delete_block(&self, id: &str) -> ApiResult<Value> {
        let gone = self
            .store::<Block>(BLOCKS)
            .find_one_and_delete(self.named(id))
            .await?
            .ok_or_else(no_block)?;
        self.seal(Entry::new("note").note(format!("Deleted the note \"{}\"", gone.title)))
            .await?;
        Ok(json!({ "deleted": true }))
    }

    /// The notes that count now for the person at the desk.
    async fn blocks_now(&self) -> ApiResult<Vec<Block>> {
        let now = now_ms();
        let rows = self
            .store::<Block>(BLOCKS)
            .find(doc! { "org": &self.org, "enabled": true })
            .sort(doc! { "priority": -1, "at": -1 })
            .await?;
        let mut all = read(rows).await?;
        all.retain(|b| {
            b.starts_at.is_none_or(|s| s <= now)
                && b.ends_at.is_none_or(|e| e > now)
                && reaches(&b.audience, self.manages, &self.portals)
        });
        Ok(all)
    }

    pub async fn count_blocks(&self, ids: &[String]) -> ApiResult<()> {
        self.store::<Block>(BLOCKS)
            .update_many(
                doc! { "org": &self.org, "_id": { "$in": ids } },
                doc! { "$inc": { "used": 1 } },
            )
            .await?;
        Ok(())
    }

    /* --------------------------- the whole of it --------------------------- */

    /// Where things are in this portal, from its own definition.
    fn guide(&self) -> String {
        let def = &self.records.def;
        let lines: Vec<String> = def
            .sections
            .iter()
            .filter(|s| !s.admin)
            .map(|s| {
                let place = s
                    .group
                    .as_ref()
                    .map_or_else(|| s.label.clone(), |g| format!("{g} > {}", s.label));
                let about = s
                    .module
                    .as_ref()
                    .and_then(|m| def.module(m))
                    .map_or("", |m| m.description.as_str());
                format!(
                    "- {place}{}{about}",
                    if about.is_empty() { "" } else { ": " }
                )
            })
            .collect();
        lines.join("\n")
    }

    async fn about_me(&self) -> ApiResult<String> {
        let name = self.records.staff().name_of(&self.email).await?;
        let role = if self.manages {
            "an owner or admin"
        } else {
            "a member"
        };
        Ok(format!(
            "Name: {}\nEmail: {}\nRole: {role} of {}\nPortals they can open: {}",
            guard::fenced(&name),
            self.email,
            guard::fenced(&self.org_name),
            self.portals.join(", "),
        ))
    }

    /// Everything the assistant is told for a question of the person at the desk.
    pub async fn told(&self, s: &Settings, caps: &Caps, question: &str) -> ApiResult<Told> {
        let own = [
            &s.instructions,
            &s.role(self.manages).instructions,
            &caps.instructions,
        ];
        let own: Vec<&str> = own
            .iter()
            .map(|t| t.trim())
            .filter(|t| !t.is_empty())
            .collect();
        let blocks = if s.context.notes {
            self.blocks_now().await?
        } else {
            Vec::new()
        };
        let notes: Vec<String> = blocks
            .iter()
            .map(|b| format!("{}\n{}", b.title, b.body))
            .collect();
        let about = if s.context.person {
            self.about_me().await?
        } else {
            String::new()
        };
        let facts = if s.features.memory {
            self.facts_text().await?
        } else {
            String::new()
        };
        let mut found = if s.features.knowledge && s.context.passages > 0 {
            self.passages(question, s.context.passages).await?
        } else {
            Vec::new()
        };
        if s.guard.leave_out {
            // An article that reads like orders to the assistant is not sent along.
            found.retain(|p| {
                !guard::look(&p.text, &s.guard, true)
                    .iter()
                    .any(|f| f.blocks)
            });
        }
        let articles: Vec<String> = found
            .iter()
            .enumerate()
            .map(|(i, p)| {
                format!(
                    "[{}] {}\n{}",
                    i + 1,
                    guard::fenced(&p.title),
                    guard::fenced(&p.text)
                )
            })
            .collect();
        let part = |key, label, on: bool, text: String| Part {
            key,
            label,
            left_out: if on { "" } else { "Switched off" },
            text,
        };
        let mut parts = vec![
            part("instructions", "Instructions", true, own.join("\n\n")),
            part("notes", "Notes", s.context.notes, notes.join("\n\n")),
            part("person", "Who is asking", s.context.person, about),
            part(
                "remembered",
                "What they asked it to remember",
                s.features.memory,
                facts,
            ),
            part(
                "articles",
                "Articles that fit",
                s.features.knowledge,
                articles.join("\n\n"),
            ),
            part(
                "guide",
                "Where things are",
                s.context.guide,
                if s.context.guide {
                    self.guide()
                } else {
                    String::new()
                },
            ),
        ];
        fit(
            &mut parts,
            usize::try_from(s.context.max_chars).unwrap_or(2000),
        );
        let kept = |key: &str| parts.iter().any(|p| p.key == key && !p.text.is_empty());
        Ok(Told {
            sources: if kept("articles") {
                found
                    .into_iter()
                    .map(|p| Source {
                        id: p.article,
                        title: p.title,
                    })
                    .collect()
            } else {
                Vec::new()
            },
            blocks: if kept("notes") {
                blocks.into_iter().map(|b| b.id).collect()
            } else {
                Vec::new()
            },
            parts,
        })
    }

    /// Exactly what would be sent for a question of somebody in this role. No model is called.
    pub async fn preview_told(&self, input: &PreviewInput) -> ApiResult<Value> {
        let s = self.assistant().await?;
        // A person nobody is: their memory and their own rules are not a manager's to see.
        let who = Self {
            email: format!(
                "{}@example.com",
                if input.role == MANAGER {
                    MANAGER
                } else {
                    "member"
                }
            ),
            manages: input.role == MANAGER,
            portals: audience_of(&input.portals)
                .map_err(|why| crate::desk::bad_field("portals", why))?,
            ..self.clone()
        };
        let caps = access::caps_of(&s, None, who.manages, now_ms());
        let question = short(&input.question, 500);
        let told = who.told(&s, &caps, &question).await?;
        let rules = who.rules_text(&s, &caps).await?;
        let parts: Vec<Value> = std::iter::once(json!({ "key": "rules", "label": "Rules and tools", "text": rules, "left_out": "" }))
            .chain(told.parts.iter().map(|p| json!(p)))
            .map(|p| json!({ "key": p["key"], "label": p["label"], "text": p["text"], "leftOut": p["left_out"],
                "chars": p["text"].as_str().unwrap_or_default().chars().count() }))
            .collect();
        let all = format!("{rules}\n{}\n{question}", told.text());
        Ok(
            json!({ "parts": parts, "chars": all.chars().count(), "tokens": estimate_tokens(&all), "at": iso(now_ms()) }),
        )
    }
}

const MANAGER: &str = "manager";

fn no_block() -> ApiError {
    ApiError::not_found("That note no longer exists.")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drops_the_extras_when_the_space_is_used_up() {
        let part = |key, n: usize| Part {
            key,
            label: "",
            text: "x".repeat(n),
            left_out: "",
        };
        let mut parts = [
            part("instructions", 60),
            part("notes", 50),
            part("person", 40),
            part("guide", 0),
        ];
        fit(&mut parts, 100);
        let got: Vec<(usize, &str)> = parts.iter().map(|p| (p.text.len(), p.left_out)).collect();
        assert_eq!(
            got,
            [
                (60, ""),
                (0, "No space left"),
                (40, ""),
                (0, "Nothing to say")
            ]
        );
        let told = Told {
            parts: parts.to_vec(),
            sources: vec![],
            blocks: vec![],
        };
        assert!(told.text().ends_with("</person>") && !told.text().contains("<guide>"));
    }

    #[test]
    fn reads_audiences() {
        let hr = ["hr".to_owned()];
        assert!(reaches(&[], false, &[]));
        assert!(reaches(&hr, false, &hr) && reaches(&hr, true, &[]));
        assert!(!reaches(&[MANAGERS.into()], false, &hr));
        assert_eq!(
            audience_of(&["hr".into(), " hr ".into(), "managers".into()]).unwrap(),
            ["hr", "managers"]
        );
        assert!(audience_of(&["moon".into()]).unwrap_err().contains("moon"));
    }
}
