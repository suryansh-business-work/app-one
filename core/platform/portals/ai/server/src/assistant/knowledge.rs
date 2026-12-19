//! The organization's articles: what the assistant answers from. Managers write them, for everybody, for managers or
//! for people of some portals. Only published articles reach an answer, and only the ones the asking person may read.

use super::audit::Entry;
use super::context::{MANAGERS, audience_of};
use super::{ARTICLE_VERSIONS, ARTICLES, all_shown, guard, new_id, read, short, shown};
use crate::calls::{contains, page_of};
use crate::desk::{Desk, checked, clash, pick};
use crate::util::now_ms;
use mongodb::bson::{Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::mcp::schemars;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::collections::HashMap;

const DRAFT: &str = "draft";
const PUBLISHED: &str = "published";
pub const ARCHIVED: &str = "archived";
/// Versions kept of one article.
const VERSIONS: i64 = 20;
const PASSAGE: usize = 1200;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Article {
    #[serde(rename = "_id")]
    pub id: String,
    pub org: String,
    pub title: String,
    pub body: String,
    pub topic: String,
    pub tags: Vec<String>,
    pub status: String,
    /// Empty: everybody. Else `managers` or portal ids.
    pub audience: Vec<String>,
    /// How often an answer used it.
    pub used: i64,
    pub version: i64,
    pub created_at: i64,
    pub updated_at: i64,
    pub by: String,
}

/// An article as it was before a change.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Version {
    #[serde(rename = "_id")]
    id: String,
    org: String,
    article: String,
    version: i64,
    title: String,
    body: String,
    by: String,
    at: i64,
}

#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct ArticleInput {
    pub title: String,
    pub body: String,
    pub topic: String,
    pub tags: Vec<String>,
    /// `draft`, `published` or `archived`; a draft without it.
    pub status: String,
    pub audience: Vec<String>,
    /// The version that was read, when an article is changed.
    pub version: i64,
}

/// The part of an article that fits a question.
pub struct Passage {
    pub article: String,
    pub title: String,
    pub text: String,
}

/// The paragraphs with the most words of the question, in their order, up to `max` characters.
fn best_part(body: &str, question: &str, max: usize) -> String {
    if body.chars().count() <= max {
        return body.to_owned();
    }
    let asked = guard::words(question);
    let parts: Vec<&str> = body
        .split("\n\n")
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .collect();
    let mut ranked: Vec<(usize, usize)> = parts
        .iter()
        .enumerate()
        .map(|(i, p)| {
            (
                guard::words(p)
                    .iter()
                    .filter(|w| w.chars().count() > 2 && asked.contains(w))
                    .count(),
                i,
            )
        })
        .collect();
    ranked.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    let mut left = max;
    let mut kept: Vec<usize> = Vec::new();
    for (_, i) in ranked {
        let size = parts[i].chars().count();
        if size <= left {
            left -= size;
            kept.push(i);
        }
    }
    if kept.is_empty() {
        return short(body, max);
    }
    kept.sort_unstable();
    kept.into_iter()
        .map(|i| parts[i])
        .collect::<Vec<_>>()
        .join("\n\n")
}

impl Desk {
    /// Published articles the person at the desk may read.
    fn readable(&self) -> Document {
        let mut filter = doc! { "org": &self.org, "status": PUBLISHED };
        if !self.manages {
            let portals: Vec<&String> = self.portals.iter().filter(|p| *p != MANAGERS).collect();
            filter.insert(
                "$or",
                vec![
                    doc! { "audience": { "$size": 0 } },
                    doc! { "audience": { "$in": portals } },
                ],
            );
        }
        filter
    }

    /// The readable articles that fit `words` best; looked for word by word, or else as one piece of text.
    async fn fitting(&self, words: &str, max: i64) -> ApiResult<Vec<Article>> {
        let asked = guard::words(words).join(" ");
        if asked.is_empty() {
            return Ok(Vec::new());
        }
        let articles = self.store::<Article>(ARTICLES);
        let mut filter = self.readable();
        filter.insert("$text", doc! { "$search": &asked });
        let found = articles
            .find(filter)
            .sort(doc! { "score": { "$meta": "textScore" } })
            .limit(max)
            .await?;
        let found = read(found).await?;
        if !found.is_empty() {
            return Ok(found);
        }
        // A part of a word, or a script the index cannot split.
        let mut filter = self.readable();
        let like = contains(words.trim());
        filter.insert(
            "$and",
            vec![doc! { "$or": [{ "title": like.clone() }, { "body": like }] }],
        );
        read(
            articles
                .find(filter)
                .sort(doc! { "updatedAt": -1 })
                .limit(max)
                .await?,
        )
        .await
    }

    /// The passages that go along with a question.
    pub async fn passages(&self, question: &str, max: i64) -> ApiResult<Vec<Passage>> {
        let found = self.fitting(question, max).await?;
        Ok(found
            .into_iter()
            .map(|a| Passage {
                text: best_part(&a.body, question, PASSAGE),
                article: a.id,
                title: a.title,
            })
            .collect())
    }

    /// The search members use themselves: titles and the part that fits.
    pub async fn search_articles(&self, words: &str) -> ApiResult<Value> {
        let items: Vec<Value> = self
            .fitting(words, 10)
            .await?
            .iter()
            .map(|a| json!({ "id": a.id, "title": a.title, "topic": a.topic, "text": best_part(&a.body, words, 400) }))
            .collect();
        Ok(json!({ "items": items }))
    }

    /// A published article the person may read.
    pub async fn readable_article(&self, id: &str) -> ApiResult<Article> {
        let mut filter = self.readable();
        filter.insert("_id", id);
        self.store::<Article>(ARTICLES)
            .find_one(filter)
            .await?
            .ok_or_else(gone)
    }

    pub async fn count_articles(&self, ids: &[String]) -> ApiResult<()> {
        self.store::<Article>(ARTICLES)
            .update_many(
                doc! { "org": &self.org, "_id": { "$in": ids } },
                doc! { "$inc": { "used": 1_i64 } },
            )
            .await?;
        Ok(())
    }

    /* ------------------------------ managers ------------------------------ */

    pub async fn article(&self, id: &str) -> ApiResult<Article> {
        self.store::<Article>(ARTICLES)
            .find_one(self.named(id))
            .await?
            .ok_or_else(gone)
    }

    pub async fn article_list(&self, q: &HashMap<String, String>) -> ApiResult<Value> {
        let articles = self.store::<Article>(ARTICLES);
        let mut counts = Map::new();
        for status in [PUBLISHED, DRAFT, ARCHIVED] {
            let n = articles
                .count_documents(doc! { "org": &self.org, "status": status })
                .await?;
            counts.insert(status.into(), n.into());
        }
        let mut filter = doc! { "org": &self.org };
        match pick(q, "status") {
            Some(status) => filter.insert("status", status),
            None => filter.insert("status", doc! { "$ne": ARCHIVED }),
        };
        if let Some(words) = pick(q, "q") {
            let any: Vec<Document> = ["title", "body", "topic", "tags"]
                .iter()
                .map(|k| doc! { *k: contains(words) })
                .collect();
            filter.insert("$or", any);
        }
        let (page, size) = page_of(q);
        let total = articles.count_documents(filter.clone()).await?;
        let found = articles
            .find(filter)
            .sort(doc! { "updatedAt": -1, "_id": 1 })
            .skip(page.saturating_mul(size.unsigned_abs()))
            .limit(size)
            .await?;
        let mut items = all_shown(&read(found).await?);
        for item in &mut items {
            item["body"] = short(item["body"].as_str().unwrap_or_default(), 200).into();
        }
        Ok(
            json!({ "items": items, "total": total, "page": page, "pageSize": size, "counts": counts }),
        )
    }

    /// One article with its earlier versions.
    pub async fn article_detail(&self, id: &str) -> ApiResult<Value> {
        let article = self.article(id).await?;
        let versions = self
            .store::<Version>(ARTICLE_VERSIONS)
            .find(doc! { "org": &self.org, "article": id })
            .sort(doc! { "version": -1 })
            .limit(VERSIONS)
            .await?;
        Ok(json!({ "article": shown(&article), "versions": all_shown(&read(versions).await?) }))
    }

    /// Writes an article, new without an id. The text it had stays as a version.
    pub async fn save_article(&self, id: Option<&str>, input: &ArticleInput) -> ApiResult<Article> {
        let (title, body) = (input.title.trim(), input.body.trim());
        let mut e = Map::new();
        for (key, text, from, to) in [
            ("title", title, 3, 200),
            ("body", body, 10, 20_000),
            ("topic", input.topic.trim(), 0, 80),
        ] {
            if !(from..=to).contains(&text.chars().count()) {
                e.insert(key.into(), format!("Use {from} to {to} characters.").into());
            }
        }
        let tags: Vec<String> = input
            .tags
            .iter()
            .map(|t| short(t, 40))
            .filter(|t| !t.is_empty())
            .collect();
        if tags.len() > 20 {
            e.insert("tags".into(), "Use at most 20 tags.".into());
        }
        let status = if input.status.is_empty() {
            DRAFT
        } else {
            input.status.as_str()
        };
        if ![DRAFT, PUBLISHED, ARCHIVED].contains(&status) {
            e.insert("status".into(), "Pick draft, published or archived.".into());
        }
        let audience = audience_of(&input.audience).unwrap_or_else(|why| {
            e.insert("audience".into(), why.into());
            Vec::new()
        });
        checked(e)?;
        let was = match id {
            Some(id) => Some(self.article(id).await?),
            None => None,
        };
        let now = now_ms();
        let article = Article {
            id: was.as_ref().map_or_else(new_id, |a| a.id.clone()),
            org: self.org.clone(),
            title: title.into(),
            body: body.into(),
            topic: input.topic.trim().into(),
            tags,
            status: status.into(),
            audience,
            used: was.as_ref().map_or(0, |a| a.used),
            version: was.as_ref().map_or(1, |a| a.version + 1),
            created_at: was.as_ref().map_or(now, |a| a.created_at),
            updated_at: now,
            by: self.email.clone(),
        };
        let articles = self.store::<Article>(ARTICLES);
        if let Some(was) = &was {
            let mut same = self.named(&was.id);
            same.insert("version", input.version);
            if articles.replace_one(same, &article).await?.matched_count == 0 {
                return Err(clash(
                    "Somebody else changed this article a moment ago. Reload it and try again.",
                ));
            }
            if was.title != article.title || was.body != article.body {
                self.keep_article_version(was).await?;
            }
        } else {
            articles.insert_one(&article).await?;
        }
        self.seal(Entry::new("article").note(format!("Saved \"{title}\" ({status})")))
            .await?;
        Ok(article)
    }

    async fn keep_article_version(&self, a: &Article) -> ApiResult<()> {
        let versions = self.store::<Version>(ARTICLE_VERSIONS);
        let version = Version {
            id: format!("{}|{}", a.id, a.version),
            org: self.org.clone(),
            article: a.id.clone(),
            version: a.version,
            title: a.title.clone(),
            body: a.body.clone(),
            by: a.by.clone(),
            at: a.updated_at,
        };
        versions.insert_one(version).await?;
        versions
            .delete_many(doc! { "article": &a.id, "version": { "$lte": a.version - VERSIONS } })
            .await?;
        Ok(())
    }

    /// Puts the title and text of an earlier version back, as a new version.
    pub async fn restore_article(&self, id: &str, version: i64) -> ApiResult<Article> {
        let now = self.article(id).await?;
        let old = self
            .store::<Version>(ARTICLE_VERSIONS)
            .find_one(doc! { "org": &self.org, "article": id, "version": version })
            .await?
            .ok_or_else(|| ApiError::not_found("That version no longer exists."))?;
        let input = ArticleInput {
            title: old.title,
            body: old.body,
            topic: now.topic,
            tags: now.tags,
            status: now.status,
            audience: now.audience,
            version: now.version,
        };
        self.save_article(Some(id), &input).await
    }

    /// Only an archived article can be deleted, with its versions.
    pub async fn delete_article(&self, id: &str) -> ApiResult<Value> {
        let article = self.article(id).await?;
        if article.status != ARCHIVED {
            return Err(clash("Archive the article before you delete it."));
        }
        self.store::<Article>(ARTICLES)
            .delete_one(self.named(id))
            .await?;
        self.store::<Version>(ARTICLE_VERSIONS)
            .delete_many(doc! { "org": &self.org, "article": id })
            .await?;
        self.seal(Entry::new("article").note(format!("Deleted \"{}\"", article.title)))
            .await?;
        Ok(json!({ "deleted": true }))
    }
}

fn gone() -> ApiError {
    ApiError::not_found("That article no longer exists.")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_the_paragraphs_that_fit() {
        let filler = "Nothing to see in this part at all. ".repeat(20);
        let body = format!(
            "{filler}\n\nRefunds take five days.\n\n{filler}\n\nAsk finance about refunds."
        );
        let got = best_part(&body, "How long do refunds take?", 100);
        assert_eq!(got, "Refunds take five days.\n\nAsk finance about refunds.");
        assert_eq!(best_part("Short.", "x", 100), "Short.");
        assert_eq!(best_part(&"y".repeat(300), "x", 100).len(), 100);
    }
}
