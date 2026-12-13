//! Finding leads by their quality: lead types, words, city, a score range, band, qualification, verification,
//! failed gates or not scored yet; sorted by score or newest; pages of at most 100, at most 50 pages.

use crate::quality::engine::{self, Record};
use crate::rules::text;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::{RecordView, Records};
use schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{Map, Value, json};

pub const MAX_PAGE_SIZE: usize = 100;
pub const MAX_PAGE: usize = 50;
pub const MAX_Q: usize = 100;

#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields, rename_all = "camelCase", default)]
pub struct Search {
    /// Lead types to include (empty: all).
    #[serde(alias = "lead_types")]
    pub lead_types: Vec<String>,
    /// Words in the name, company, city, email, phone or website (at most 100 characters).
    #[serde(alias = "search")]
    pub q: String,
    pub city: String,
    #[serde(alias = "min_score")]
    pub min_score: Option<f64>,
    #[serde(alias = "max_score")]
    pub max_score: Option<f64>,
    /// A band label or key, e.g. Excellent.
    pub classification: String,
    /// qualified, not-qualified or pending-verification.
    pub qualification: String,
    /// complete, in-progress or pending.
    pub verification: String,
    /// Only leads with (true) or without (false) a failed gate.
    #[serde(alias = "has_failed_gates")]
    pub has_failed_gates: Option<bool>,
    /// Only leads not scored yet.
    pub unscored: bool,
    /// score-desc (default), score-asc or newest.
    pub sort: String,
    /// From 1, at most 50.
    pub page: Option<usize>,
    /// At most 100 (default 25).
    #[serde(alias = "page_size")]
    pub page_size: Option<usize>,
}

fn lower(s: &str) -> String {
    s.trim().to_lowercase()
}

fn matches(s: &Search, l: &RecordView, rec: Option<&Record>) -> bool {
    let v = &l.values;
    if !s.lead_types.is_empty()
        && !s
            .lead_types
            .iter()
            .any(|t| Some(t.as_str()) == v.get("leadType").and_then(Value::as_str))
    {
        return false;
    }
    let q = lower(&s.q);
    if !q.is_empty() {
        let hay: String = [
            "name",
            "company",
            "city",
            "area",
            "email",
            "phone",
            "website",
            "socialProfile",
            "category",
        ]
        .iter()
        .filter_map(|k| text(v, k))
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase();
        if !q.split_whitespace().all(|w| hay.contains(w)) {
            return false;
        }
    }
    if !s.city.trim().is_empty() && text(v, "city").map(|c| lower(&c)) != Some(lower(&s.city)) {
        return false;
    }
    let scored = rec.is_some_and(Record::scored);
    if s.unscored {
        return !scored;
    }
    let result = rec.map(|r| &r.result);
    let score = result.and_then(|r| r.get("score")).and_then(Value::as_f64);
    if s.min_score.is_some_and(|m| score.is_none_or(|x| x < m))
        || s.max_score.is_some_and(|m| score.is_none_or(|x| x > m))
    {
        return false;
    }
    let field = |k: &str| {
        result
            .and_then(|r| r.get(k))
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_lowercase()
    };
    if !s.classification.trim().is_empty() {
        let c = lower(&s.classification);
        if field("classification") != c && field("classificationLabel") != c {
            return false;
        }
    }
    if !s.qualification.trim().is_empty() && field("qualification") != lower(&s.qualification) {
        return false;
    }
    if !s.verification.trim().is_empty() && field("verification") != lower(&s.verification) {
        return false;
    }
    if let Some(want) = s.has_failed_gates {
        let failed = result
            .and_then(|r| r.get("gates"))
            .and_then(Value::as_array)
            .is_some_and(|g| g.iter().any(|x| x["state"] == "failed"));
        if failed != want {
            return false;
        }
    }
    true
}

pub fn row(l: &RecordView, rec: Option<&Record>) -> Value {
    let r = rec.map(|r| r.result.clone()).unwrap_or(Value::Null);
    let failed = r
        .get("gates")
        .and_then(Value::as_array)
        .map_or(0, |g| g.iter().filter(|x| x["state"] == "failed").count());
    json!({
        "id": l.id,
        "name": text(&l.values, "name").unwrap_or_default(),
        "leadType": l.values.get("leadType"),
        "city": text(&l.values, "city"),
        "score": r.get("score"),
        "classification": r.get("classificationLabel"),
        "qualification": r.get("qualification"),
        "verification": r.get("verification"),
        "failedGates": failed,
        "pendingItems": r.get("pendingItems"),
        "scoredAt": rec.and_then(|x| x.scored_at.clone()),
        "createdAt": l.created_at,
    })
}

pub fn check(s: &Search) -> ApiResult<(usize, usize)> {
    if s.q.chars().count() > MAX_Q {
        return Err(ApiError::bad_request(format!(
            "Keep the search to {MAX_Q} characters."
        )));
    }
    let size = s.page_size.unwrap_or(25);
    if size == 0 || size > MAX_PAGE_SIZE {
        return Err(ApiError::bad_request(format!(
            "The page size is 1 to {MAX_PAGE_SIZE}."
        )));
    }
    let page = s.page.unwrap_or(1);
    if page == 0 || page > MAX_PAGE {
        return Err(ApiError::bad_request(format!(
            "The page is 1 to {MAX_PAGE}."
        )));
    }
    Ok((page, size))
}

pub async fn search(records: &Records, org: &str, s: &Search) -> ApiResult<Value> {
    let (page, size) = check(s)?;
    let recs = engine::summaries(&records.db, org).await?;
    let mut hits: Vec<RecordView> = records
        .all(org, "leads", &Map::new())
        .await?
        .into_iter()
        .filter(|l| l.deleted_at.is_none() && matches(s, l, recs.get(&l.id)))
        .collect();
    let score = |l: &RecordView| {
        recs.get(&l.id)
            .and_then(|r| r.result.get("score"))
            .and_then(Value::as_f64)
    };
    match s.sort.as_str() {
        "newest" => hits.sort_by(|a, b| b.created_at.cmp(&a.created_at)),
        "score-asc" | "SCORE_ASC" => hits.sort_by(|a, b| {
            score(a)
                .unwrap_or(f64::MAX)
                .total_cmp(&score(b).unwrap_or(f64::MAX))
        }),
        _ => hits.sort_by(|a, b| {
            score(b)
                .unwrap_or(-1.0)
                .total_cmp(&score(a).unwrap_or(-1.0))
        }),
    }
    let total = hits.len();
    let items: Vec<Value> = hits
        .iter()
        .skip((page - 1) * size)
        .take(size)
        .map(|l| row(l, recs.get(&l.id)))
        .collect();
    Ok(json!({ "items": items, "total": total, "page": page, "pageSize": size }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn limits_are_checked() {
        assert!(check(&Search::default()).is_ok());
        assert!(
            check(&Search {
                page_size: Some(101),
                ..Search::default()
            })
            .is_err()
        );
        assert!(
            check(&Search {
                page: Some(51),
                ..Search::default()
            })
            .is_err()
        );
        assert!(
            check(&Search {
                q: "x".repeat(101),
                ..Search::default()
            })
            .is_err()
        );
    }

    #[test]
    fn filters_read_the_stored_result() {
        let lead = RecordView {
            id: "l1".into(),
            values: json!({ "name": "Blue Cafe", "city": "Pune", "leadType": "business" })
                .as_object()
                .unwrap()
                .clone(),
            created_at: String::new(),
            updated_at: String::new(),
            created_by: String::new(),
            updated_by: String::new(),
            version: 1,
            deleted_at: None,
            source: None,
            refs: Map::new(),
        };
        let rec = Record {
            exists: true,
            result: json!({ "score": 64.0, "qualification": "qualified", "classificationLabel": "Good", "gates": [{ "state": "failed" }] }),
            ..Record::default()
        };
        let s = |f: fn(&mut Search)| {
            let mut s = Search::default();
            f(&mut s);
            s
        };
        assert!(matches(&s(|s| s.q = "blue".into()), &lead, Some(&rec)));
        assert!(!matches(&s(|s| s.q = "green".into()), &lead, Some(&rec)));
        assert!(matches(&s(|s| s.min_score = Some(60.0)), &lead, Some(&rec)));
        assert!(!matches(
            &s(|s| s.max_score = Some(50.0)),
            &lead,
            Some(&rec)
        ));
        assert!(matches(
            &s(|s| s.classification = "good".into()),
            &lead,
            Some(&rec)
        ));
        assert!(matches(
            &s(|s| s.has_failed_gates = Some(true)),
            &lead,
            Some(&rec)
        ));
        assert!(!matches(&s(|s| s.unscored = true), &lead, Some(&rec)));
        assert!(matches(&s(|s| s.unscored = true), &lead, None));
        assert!(!matches(
            &s(|s| s.lead_types = vec!["partner".into()]),
            &lead,
            Some(&rec)
        ));
    }
}
