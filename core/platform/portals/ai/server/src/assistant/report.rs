//! How the assistant does over the last days: how much it is asked, how often it can answer, what is missing, and what
//! it costs. Numbers only, no words of people.

use super::knowledge::Article;
use super::turn::{THINKING, Used};
use super::{ARTICLES, MESSAGES, read};
use crate::calls::calls_in;
use crate::desk::{DAY_MS, Desk};
use crate::stats::{self, Call};
use crate::util::{day_of, round1};
use mongodb::bson::doc;
use portal_engine::error::ApiResult;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashSet};

/// How an answer can end, in the order the report shows it.
pub const OUTCOMES: [&str; 7] = [
    "answered",
    "unsure",
    "unresolved",
    "off-topic",
    "blocked",
    "failed",
    "stopped",
];
/// More questions than this in one window are not read; the newest count.
const READ_MAX: i64 = 100_000;

/// The parts of a message that are counted.
#[derive(Debug, Default, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Counted {
    chat: String,
    person: String,
    status: String,
    asked_at: i64,
    took_ms: i64,
    tokens: i64,
    rating: i64,
    tools: Vec<Used>,
    sources: Vec<super::context::Source>,
}

/// The share of a whole, in percent with one decimal.
#[allow(clippy::cast_precision_loss)]
fn share(part: usize, whole: usize) -> f64 {
    if whole == 0 {
        0.0
    } else {
        round1(part as f64 * 100.0 / whole as f64)
    }
}

/// The most frequent first: `(key, how often, how often it failed)`.
fn ranked<'a>(items: impl Iterator<Item = (&'a str, bool)>, top: usize) -> Vec<Value> {
    let mut sums: BTreeMap<&str, (u64, u64)> = BTreeMap::new();
    for (key, failed) in items {
        let sum = sums.entry(key).or_default();
        sum.0 += 1;
        sum.1 += u64::from(failed);
    }
    let mut rows: Vec<(&str, (u64, u64))> = sums.into_iter().collect();
    rows.sort_by(|a, b| b.1.0.cmp(&a.1.0).then(a.0.cmp(b.0)));
    rows.into_iter()
        .take(top)
        .map(|(key, (n, failed))| json!({ "key": key, "count": n, "failed": failed }))
        .collect()
}

impl Desk {
    pub async fn assistant_report(&self, days: Option<f64>) -> ApiResult<Value> {
        let w = self.window(days).await?;
        let rows = self
            .store::<Counted>(MESSAGES)
            .find(doc! { "org": &self.org, "askedAt": { "$gte": w.since }, "status": { "$ne": THINKING } })
            .projection(doc! { "question": 0, "answer": 0, "comment": 0, "remembered": 0 })
            .sort(doc! { "askedAt": -1 })
            .limit(READ_MAX)
            .await?;
        let all = read(rows).await?;
        let with = |status: &str| all.iter().filter(|m| m.status == status).count();
        // What was asked of the assistant and not stopped before or while it was answering.
        let tried = all.len() - with("blocked") - with("stopped");
        let offset = w.settings.utc_offset_minutes;
        let mut on: BTreeMap<String, (u64, u64)> = BTreeMap::new();
        for m in &all {
            let day = on.entry(day_of(m.asked_at, offset)).or_default();
            day.0 += 1;
            day.1 += u64::from(m.status == "answered");
        }
        let daily: Vec<Value> = stats::day_keys(w.since, w.now, offset)
            .into_iter()
            .map(|date| {
                let (asked, good) = on.get(&date).copied().unwrap_or_default();
                json!({ "date": date, "questions": asked, "answered": good })
            })
            .collect();
        let timed: Vec<i64> = all.iter().map(|m| m.took_ms).filter(|t| *t > 0).collect();
        let people: HashSet<&str> = all.iter().map(|m| m.person.as_str()).collect();
        let chats: HashSet<&str> = all.iter().map(|m| m.chat.as_str()).collect();
        let unused = self
            .store::<Article>(ARTICLES)
            .count_documents(doc! { "org": &self.org, "status": "published", "used": 0_i64 })
            .await?;
        Ok(json!({
            "rangeDays": w.days,
            "totals": {
                "questions": all.len(), "people": people.len(), "chats": chats.len(),
                "answeredShare": share(with("answered"), tried),
                "missing": with("unresolved") + with("unsure"),
                "blocked": with("blocked"),
                "tokens": all.iter().map(|m| m.tokens).sum::<i64>(),
                "averageMs": timed.iter().sum::<i64>() / i64::try_from(timed.len()).unwrap_or(1).max(1),
                "liked": all.iter().filter(|m| m.rating > 0).count(),
                "disliked": all.iter().filter(|m| m.rating < 0).count(),
                "unusedArticles": unused,
            },
            "outcomes": OUTCOMES.map(|o| json!({ "key": o, "count": with(o) })),
            "daily": daily,
            "byPerson": ranked(all.iter().map(|m| (m.person.as_str(), m.status == "failed")), 10),
            "byTool": ranked(all.iter().flat_map(|m| &m.tools).map(|t| (t.label.as_str(), !t.ok)), 15),
            "byArticle": ranked(all.iter().flat_map(|m| &m.sources).map(|s| (s.title.as_str(), false)), 10),
        }))
    }

    /// What the assistant's AI calls cost, from the call log.
    pub async fn assistant_cost(&self, days: Option<f64>) -> ApiResult<Value> {
        let w = self.window(days).await?;
        let calls = calls_in(&self.records, &self.org, w.since, w.now + DAY_MS).await?;
        let of: Vec<&Call> = calls
            .iter()
            .filter(|c| c.task.starts_with("assistant."))
            .collect();
        let all: Vec<&Call> = calls.iter().collect();
        Ok(json!({
            "rangeDays": w.days,
            "totals": stats::totals(&of),
            "everything": stats::totals(&all),
            "daily": w.daily(&of),
            "byModel": stats::group_by(&of, 10, |c| c.model.clone()),
            "byPerson": stats::group_by(&of, 20, |c| c.person.clone()),
            "byStep": stats::group_by(&of, 5, |c| c.task.clone()),
            "unpricedModels": stats::unpriced_models(&of),
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranks_and_shares() {
        let got = ranked(
            [("a", false), ("b", true), ("b", false), ("c", false)].into_iter(),
            2,
        );
        assert_eq!(
            got,
            [
                json!({ "key": "b", "count": 2, "failed": 1 }),
                json!({ "key": "a", "count": 1, "failed": 0 })
            ]
        );
        assert!((share(1, 3) - 33.3).abs() < 1e-9 && share(1, 0).abs() < 1e-9);
    }
}
