//! What a recheck would change, without saving anything and without calling out: the lead's stored score against
//! the score its evidence and the database checks give now, with the published model or the draft.

use crate::quality::engine::{self, Facts};
use crate::quality::model::{self, Model, Models};
use crate::quality::{self, Config, Score};
use crate::store;
use axum::http::StatusCode;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::{RecordView, Records};
use serde_json::{Map, Value, json};
use std::collections::HashMap;

pub const LIMIT: usize = 100;
pub const MAX_LIMIT: usize = 300;
pub const TOP: usize = 20;

fn refuse(message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, message)
}

/// The draft of one model.
async fn draft(records: &Records, org: &str, scope: Option<&str>) -> ApiResult<Option<Model>> {
    Ok(model::draft(&records.db, org, scope).await?.map(|d| Model {
        config: store::config_of(&d),
        version: d.get_i64("version").unwrap_or(0),
        key: model::key(scope),
    }))
}

fn no_draft() -> ApiError {
    refuse("There is no draft scoring model to preview.")
}

/// The model to preview a lead of this type with: the published one, or the draft that would score it (its type's
/// own, else the shared one when the type has no model of its own).
async fn model_for(
    records: &Records,
    org: &str,
    lead_type: &str,
    use_draft: bool,
) -> ApiResult<Model> {
    let published = model::current(&records.db, org, lead_type).await?;
    if !use_draft {
        return Ok(published);
    }
    if let Some(d) = draft(records, org, Some(lead_type)).await? {
        return Ok(d);
    }
    if published.key != model::ONE {
        return Err(no_draft());
    }
    draft(records, org, None).await?.ok_or_else(no_draft)
}

fn status_of(score: &Score, key: &str) -> Option<(Value, f64)> {
    score
        .criteria
        .iter()
        .flat_map(|c| c.items.iter())
        .find(|i| i.key == key)
        .map(|i| (json!(i.status), i.earned))
}

/// The items whose status or points differ between two scores.
pub fn changes_between(before: &Score, after: &Score) -> Vec<Value> {
    let mut keys: Vec<(String, String)> = Vec::new();
    for s in [after, before] {
        for c in &s.criteria {
            for i in &c.items {
                if !keys.iter().any(|(k, _)| *k == i.key) {
                    keys.push((i.key.clone(), format!("{} › {}", c.name, i.name)));
                }
            }
        }
    }
    keys.into_iter()
        .filter_map(|(key, name)| {
            let b = status_of(before, &key);
            let a = status_of(after, &key);
            (b != a).then(|| {
                json!({
                    "key": key, "name": name,
                    "before": b.as_ref().map(|x| x.0.clone()), "after": a.as_ref().map(|x| x.0.clone()),
                    "earnedBefore": b.map(|x| x.1), "earnedAfter": a.map(|x| x.1),
                })
            })
        })
        .collect()
}

/// One lead: its score before and after, the delta and the items that change.
pub fn one(
    lead: &RecordView,
    cfg: &Config,
    stored: &engine::Record,
    facts: &Facts,
) -> ApiResult<Value> {
    let before = if stored.scored() {
        serde_json::from_value::<Value>(stored.result.clone()).ok()
    } else {
        None
    };
    let mut items = stored.items.clone();
    let found = engine::database_checks(cfg, &lead.values, facts);
    engine::merge(&mut items, &found, 0);
    let after = quality::score_lead(cfg, &engine::statuses_of(&items)).map_err(refuse)?;
    // The stored result is a `Score` as JSON; read it back through the same model for an item-by-item comparison.
    let before_score = quality::score_lead(cfg, &engine::statuses_of(&stored.items)).ok();
    let before_value = before.unwrap_or_else(|| json!(null));
    let before_number = before_value.get("score").and_then(Value::as_f64);
    let changes = before_score
        .as_ref()
        .map(|b| changes_between(b, &after))
        .unwrap_or_default();
    Ok(json!({
        "leadId": lead.id,
        "name": crate::rules::text(&lead.values, "name").unwrap_or_default(),
        "before": before_number,
        "after": after.score,
        "delta": before_number.map(|b| ((after.score - b) * 100.0).round() / 100.0),
        "qualificationBefore": before_value.get("qualification"),
        "qualificationAfter": after.qualification,
        "classificationBefore": before_value.get("classificationLabel"),
        "classificationAfter": after.classification_label,
        "changes": changes,
        "result": after,
    }))
}

/// One lead, read from the store.
pub async fn lead(
    records: &Records,
    org: &str,
    lead: &RecordView,
    use_draft: bool,
) -> ApiResult<Value> {
    let m = model_for(records, org, &engine::lead_type(lead), use_draft).await?;
    let stored = engine::load(&records.db, org, &lead.id).await?;
    let facts = engine::facts(records, org, lead).await?;
    let mut v = one(lead, &m.config, &stored, &facts)?;
    v["model"] = json!({ "version": m.version, "draft": use_draft, "own": m.key != model::ONE });
    v["saved"] = json!(false);
    Ok(v)
}

/// Many leads (newest first, `limit` 1-300, default 100): how many go up, down or stay, who newly qualifies or
/// stops qualifying, the averages before and after, and the 20 biggest changes. Each lead by its own type's published
/// model; with `use_draft` the draft of `scope`'s model, over the leads that model covers.
pub async fn bulk(
    records: &Records,
    org: &str,
    scope: Option<&str>,
    limit: Option<usize>,
    use_draft: bool,
) -> ApiResult<Value> {
    let limit = limit.unwrap_or(LIMIT).clamp(1, MAX_LIMIT);
    let models = Models::load(&records.db, org).await?;
    let drafted = if use_draft {
        Some(draft(records, org, scope).await?.ok_or_else(no_draft)?)
    } else {
        None
    };
    let version = drafted
        .as_ref()
        .unwrap_or_else(|| scope.map_or(&models.shared, |t| models.of(t)))
        .version;
    let narrowed = use_draft || scope.is_some();
    let mut all: Vec<RecordView> = records
        .all(org, "leads", &Map::new())
        .await?
        .into_iter()
        .filter(|r| r.deleted_at.is_none())
        .collect();
    all.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    let covered: Vec<&RecordView> = all
        .iter()
        .filter(|l| !narrowed || models.covers(scope, &engine::lead_type(l)))
        .collect();
    let emails: HashMap<String, String> = engine::email_statuses(records, org).await?;
    let stored = engine::summaries(&records.db, org).await?;
    let (mut higher, mut lower, mut same, mut newly, mut no_longer) = (0, 0, 0, 0, 0);
    let (mut sum_before, mut sum_after, mut n_before) = (0.0, 0.0, 0);
    let mut rows = Vec::new();
    let checked: Vec<&RecordView> = covered.iter().copied().take(limit).collect();
    for l in &checked {
        let rec = stored.get(&l.id).cloned().unwrap_or_default();
        let facts = engine::facts_with(l, &all, &emails);
        let m = drafted
            .as_ref()
            .unwrap_or_else(|| models.of(&engine::lead_type(l)));
        let v = one(l, &m.config, &rec, &facts)?;
        let after = v["after"].as_f64().unwrap_or(0.0);
        sum_after += after;
        let before = v["before"].as_f64();
        if let Some(b) = before {
            sum_before += b;
            n_before += 1;
        }
        match before.map(|b| after - b) {
            Some(d) if d > 0.0 => higher += 1,
            Some(d) if d < 0.0 => lower += 1,
            _ => same += 1,
        }
        let was = v["qualificationBefore"] == "qualified";
        let is = v["qualificationAfter"] == "qualified";
        if is && !was {
            newly += 1;
        }
        if was && !is {
            no_longer += 1;
        }
        rows.push(v);
    }
    rows.sort_by(|a, b| {
        let d = |v: &Value| v["delta"].as_f64().unwrap_or(0.0).abs();
        d(b).total_cmp(&d(a))
    });
    let top: Vec<Value> = rows
        .into_iter()
        .filter(|v| {
            v["delta"].as_f64().is_some_and(|d| d != 0.0)
                || !v["changes"].as_array().is_none_or(Vec::is_empty)
        })
        .take(TOP)
        .map(|mut v| {
            v.as_object_mut().map(|o| o.remove("result"));
            v
        })
        .collect();
    let avg = |s: f64, n: usize| {
        #[allow(clippy::cast_precision_loss)]
        let a = (n > 0).then(|| ((s / n as f64) * 100.0).round() / 100.0);
        a
    };
    Ok(json!({
        "checked": checked.len(),
        "total": covered.len(),
        "limit": limit,
        "higher": higher,
        "lower": lower,
        "unchanged": same,
        "newlyQualified": newly,
        "noLongerQualified": no_longer,
        "averageBefore": avg(sum_before, n_before),
        "averageAfter": avg(sum_after, checked.len()),
        "top": top,
        "model": { "leadType": scope, "version": version, "draft": use_draft },
        "saved": false,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::quality::{Evidence, Statuses, default_config};

    #[test]
    fn changes_list_items_that_moved() {
        let cfg = default_config();
        let before = quality::score_lead(&cfg, &Statuses::new()).unwrap();
        let mut s = Statuses::new();
        s.insert("contact.phone".into(), Evidence::Verified);
        let after = quality::score_lead(&cfg, &s).unwrap();
        let c = changes_between(&before, &after);
        assert_eq!(c.len(), 1);
        assert_eq!(c[0]["key"], "contact.phone");
        assert_eq!(c[0]["before"], "pending");
        assert_eq!(c[0]["after"], "verified");
        assert!(changes_between(&after, &after).is_empty());
    }
}
