//! Lead quality analytics: per lead type and for all of them, from the scores the quality records hold. Nothing is
//! estimated; a figure without data is null, never 0.

use crate::quality::engine::{self, Record};
use crate::rules::text;
use crate::stages::Stage;
use crate::store;
use portal_engine::calendar;
use portal_engine::error::ApiResult;
use portal_engine::records::{RecordView, Records};
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;

pub const BUCKETS: [(&str, f64, f64); 5] = [
    ("0-19", 0.0, 20.0),
    ("20-39", 20.0, 40.0),
    ("40-59", 40.0, 60.0),
    ("60-79", 60.0, 80.0),
    ("80-100", 80.0, 100.0001),
];
const TOP: usize = 10;
const WEEKS: i64 = 12;

/// One lead as the analytics read it.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Lead {
    pub id: String,
    pub name: String,
    pub lead_type: String,
    pub city: String,
    pub created_day: String,
    pub stage: String,
    pub score: Option<f64>,
    pub label: String,
    pub qualification: String,
    pub failed_gates: usize,
    pub pending_items: usize,
    pub origin: String,
    /// Criteria still pending or partly verified.
    pub open_criteria: Vec<String>,
    pub duplicate: bool,
}

impl Lead {
    pub fn of(l: &RecordView, rec: Option<&Record>) -> Self {
        let r = rec.filter(|r| r.scored()).map(|r| &r.result);
        let num = |k: &str| {
            r.and_then(|x| x.get(k))
                .and_then(Value::as_u64)
                .unwrap_or(0)
        };
        let s = |k: &str| {
            r.and_then(|x| x.get(k))
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned()
        };
        let criteria = r
            .and_then(|x| x.get("criteria"))
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        #[allow(clippy::cast_possible_truncation)]
        Self {
            id: l.id.clone(),
            name: text(&l.values, "name").unwrap_or_default(),
            lead_type: text(&l.values, "leadType").unwrap_or_default(),
            city: text(&l.values, "city").unwrap_or_default(),
            created_day: l.created_at.chars().take(10).collect(),
            stage: text(&l.values, "pipelineStage").unwrap_or_default(),
            score: r.and_then(|x| x.get("score")).and_then(Value::as_f64),
            label: s("classificationLabel"),
            qualification: s("qualification"),
            failed_gates: r
                .and_then(|x| x.get("gates"))
                .and_then(Value::as_array)
                .map_or(0, |g| g.iter().filter(|x| x["state"] == "failed").count()),
            pending_items: num("pendingItems") as usize,
            origin: rec.map_or_else(|| "manual".to_owned(), |x| x.origin.clone()),
            open_criteria: criteria
                .iter()
                .filter(|c| matches!(c["status"].as_str(), Some("pending" | "partial")))
                .filter_map(|c| c["name"].as_str().map(str::to_owned))
                .collect(),
            duplicate: criteria.iter().any(|c| {
                c["items"].as_array().is_some_and(|items| {
                    items
                        .iter()
                        .any(|i| i["autoCheck"] == "crm-uniqueness" && i["status"] == "failed")
                })
            }),
        }
    }
}

#[allow(clippy::cast_precision_loss)]
fn avg(sum: f64, n: usize) -> Option<f64> {
    (n > 0).then(|| ((sum / n as f64) * 100.0).round() / 100.0)
}

#[allow(clippy::cast_precision_loss)]
fn pct(part: usize, of: usize) -> Option<f64> {
    (of > 0).then(|| ((part as f64 / of as f64) * 10_000.0).round() / 100.0)
}

fn week_of(day: &str) -> String {
    let back = calendar::weekday(day).map_or(0, |w| (i64::from(w) + 6) % 7);
    calendar::add_days(day, -back)
}

/// Totals, qualification, gates, bands and the score distribution of some leads.
pub fn overview(leads: &[&Lead]) -> Value {
    let scored: Vec<&&Lead> = leads.iter().filter(|l| l.score.is_some()).collect();
    let sum: f64 = scored.iter().filter_map(|l| l.score).sum();
    let q = |s: &str| scored.iter().filter(|l| l.qualification == s).count();
    let mut bands: BTreeMap<String, usize> = BTreeMap::new();
    for l in &scored {
        let label = if l.label.is_empty() {
            "Unclassified".to_owned()
        } else {
            l.label.clone()
        };
        *bands.entry(label).or_default() += 1;
    }
    let distribution: Vec<Value> = BUCKETS
        .iter()
        .map(|(key, lo, hi)| {
            json!({ "key": key, "count": scored.iter().filter(|l| l.score.is_some_and(|s| s >= *lo && s < *hi)).count() })
        })
        .collect();
    json!({
        "total": leads.len(),
        "scored": scored.len(),
        "averageScore": avg(sum, scored.len()),
        "qualified": q("qualified"),
        "notQualified": q("not-qualified"),
        "pendingVerification": q("pending-verification"),
        "failedGateLeads": scored.iter().filter(|l| l.failed_gates > 0).count(),
        "pendingItems": scored.iter().map(|l| l.pending_items).sum::<usize>(),
        "qualifiedRate": pct(q("qualified"), scored.len()),
        "distribution": distribution,
        "classifications": bands.into_iter().map(|(label, count)| json!({ "label": label, "count": count })).collect::<Vec<_>>(),
    })
}

/// Every figure of the page. `kind`: one lead type, or all; `research`: each candidate's (status, score).
pub fn build(
    leads: &[Lead],
    types: &[(String, String)],
    kind: Option<&str>,
    stages: &[Stage],
    research: &[(String, Option<f64>)],
    today: &str,
    generated_at: &str,
) -> Value {
    let label_of = |t: &str| {
        types
            .iter()
            .find(|(v, _)| v == t)
            .map_or_else(|| t.to_owned(), |(_, l)| l.clone())
    };
    let mine: Vec<&Lead> = leads
        .iter()
        .filter(|l| kind.is_none_or(|k| l.lead_type == k))
        .collect();
    let mut by_type = Vec::new();
    for (value, label) in types {
        if kind.is_some_and(|k| k != value) {
            continue;
        }
        let of: Vec<&Lead> = mine
            .iter()
            .copied()
            .filter(|l| l.lead_type == *value)
            .collect();
        let mut o = overview(&of);
        o["leadType"] = json!(value);
        o["label"] = json!(label);
        by_type.push(o);
    }
    let scored: Vec<&Lead> = mine.iter().copied().filter(|l| l.score.is_some()).collect();

    let mut top: Vec<&Lead> = scored.clone();
    top.sort_by(|a, b| {
        b.score
            .unwrap_or(0.0)
            .total_cmp(&a.score.unwrap_or(0.0))
            .then_with(|| a.name.cmp(&b.name))
    });
    let top_leads: Vec<Value> = top
        .iter()
        .take(TOP)
        .map(|l| {
            json!({ "id": l.id, "name": l.name, "leadType": l.lead_type, "leadTypeLabel": label_of(&l.lead_type), "city": l.city,
                    "score": l.score, "classification": l.label, "qualification": l.qualification })
        })
        .collect();

    let mut cities: BTreeMap<String, (String, usize, f64, usize)> = BTreeMap::new();
    for l in scored.iter().filter(|l| !l.city.is_empty()) {
        let c = cities
            .entry(l.city.to_lowercase())
            .or_insert_with(|| (l.city.clone(), 0, 0.0, 0));
        c.1 += 1;
        c.2 += l.score.unwrap_or(0.0);
        c.3 += usize::from(l.qualification == "qualified");
    }
    let mut city_rows: Vec<_> = cities.into_values().collect();
    city_rows.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    let cities: Vec<Value> = city_rows
        .into_iter()
        .take(TOP)
        .map(|(city, n, sum, q)| json!({ "city": city, "leads": n, "averageScore": avg(sum, n), "qualified": q, "qualifiedRate": pct(q, n) }))
        .collect();

    let since = calendar::add_days(&week_of(today), -7 * (WEEKS - 1));
    let mut weeks: BTreeMap<String, (usize, f64)> = BTreeMap::new();
    for l in scored
        .iter()
        .filter(|l| l.created_day.as_str() >= since.as_str() && l.created_day.as_str() <= today)
    {
        let w = weeks.entry(week_of(&l.created_day)).or_default();
        w.0 += 1;
        w.1 += l.score.unwrap_or(0.0);
    }
    let trend: Vec<Value> = weeks
        .into_iter()
        .map(|(week, (n, sum))| json!({ "week": week, "leads": n, "averageScore": avg(sum, n) }))
        .collect();

    let won = |l: &Lead| {
        stages
            .iter()
            .any(|s| s.key == l.stage && s.outcome == "won")
    };
    let mut conversion: BTreeMap<String, (usize, usize)> = BTreeMap::new();
    for l in &scored {
        let c = conversion
            .entry(if l.label.is_empty() {
                "Unclassified".into()
            } else {
                l.label.clone()
            })
            .or_default();
        c.0 += 1;
        c.1 += usize::from(won(l));
    }
    let conversion: Vec<Value> = conversion
        .into_iter()
        .map(|(label, (n, w))| {
            let rate = pct(w, n);
            json!({ "label": label, "leads": n, "won": w, "ratePct": rate, "conversionRate": rate.map(|r| r / 100.0) })
        })
        .collect();

    let mut origins = Vec::new();
    for origin in ["research", "manual"] {
        let of: Vec<&&Lead> = scored.iter().filter(|l| l.origin == origin).collect();
        let n = of.len();
        let q = of.iter().filter(|l| l.qualification == "qualified").count();
        let sum: f64 = of.iter().filter_map(|l| l.score).sum();
        origins.push(json!({ "origin": origin, "leads": n, "averageScore": avg(sum, n), "qualified": q, "qualifiedRate": pct(q, n) }));
    }

    let mut missing: BTreeMap<(String, String), usize> = BTreeMap::new();
    for l in &scored {
        for c in &l.open_criteria {
            *missing.entry((c.clone(), l.lead_type.clone())).or_default() += 1;
        }
    }
    let mut missing: Vec<_> = missing.into_iter().collect();
    missing.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    let missing: Vec<Value> = missing
        .into_iter()
        .take(TOP)
        .map(|((criterion, t), n)| json!({ "criterion": criterion, "leadType": t, "leadTypeLabel": label_of(&t), "leads": n }))
        .collect();

    let mut queue: BTreeMap<String, (usize, f64, usize)> = BTreeMap::new();
    for (status, score) in research {
        let q = queue.entry(status.clone()).or_default();
        q.0 += 1;
        if let Some(s) = score {
            q.1 += s;
            q.2 += 1;
        }
    }
    let research_queue: Vec<Value> = ["new", "added", "rejected", "duplicate"]
        .iter()
        .map(|s| {
            let (n, sum, k) = queue.get(*s).copied().unwrap_or_default();
            json!({ "status": s, "count": n, "averageScore": avg(sum, k) })
        })
        .collect();

    let all = overview(&mine);
    json!({
        "generatedAt": generated_at,
        "leadType": kind,
        "totals": all,
        "byType": by_type,
        "distribution": all["distribution"],
        "classifications": all["classifications"],
        "topLeads": top_leads,
        "cities": cities,
        "trend": trend,
        "conversion": conversion,
        "origins": origins,
        "missingEvidence": missing,
        "duplicateLeads": scored.iter().filter(|l| l.duplicate).count(),
        "researchQueue": research_queue,
        "empty": scored.is_empty() && research.is_empty(),
    })
}

fn lead_types(records: &Records) -> Vec<(String, String)> {
    records
        .def
        .module("leads")
        .and_then(|m| m.field("leadType"))
        .map(|f| {
            f.options
                .iter()
                .map(|o| (o.value.clone(), o.label.clone()))
                .collect()
        })
        .unwrap_or_default()
}

pub async fn load(records: &Records, org: &str, kind: Option<&str>) -> ApiResult<Value> {
    let recs = engine::summaries(&records.db, org).await?;
    let leads: Vec<Lead> = records
        .all(org, "leads", &Map::new())
        .await?
        .iter()
        .filter(|l| l.deleted_at.is_none())
        .map(|l| Lead::of(l, recs.get(&l.id)))
        .collect();
    let (stages, _) = store::stages_of(&records.db, org).await?;
    let research: Vec<(String, Option<f64>)> = records
        .all(org, "lead-research", &Map::new())
        .await?
        .iter()
        .filter(|r| r.deleted_at.is_none())
        .filter(|r| {
            kind.is_none_or(|k| {
                r.values
                    .get("leadType")
                    .and_then(Value::as_str)
                    .is_none_or(|t| t == k)
            })
        })
        .map(|r| {
            (
                text(&r.values, "status").unwrap_or_else(|| "new".into()),
                r.values.get("score").and_then(Value::as_f64),
            )
        })
        .collect();
    let now = store::now_iso();
    Ok(build(
        &leads,
        &lead_types(records),
        kind.filter(|k| !k.is_empty()),
        &stages,
        &research,
        &now[..10],
        &now,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lead(id: &str, t: &str, score: Option<f64>, q: &str, day: &str) -> Lead {
        Lead {
            id: id.into(),
            name: id.into(),
            lead_type: t.into(),
            city: "Pune".into(),
            created_day: day.into(),
            score,
            label: if score.unwrap_or(0.0) >= 60.0 {
                "Good".into()
            } else {
                "Low".into()
            },
            qualification: q.into(),
            origin: "manual".into(),
            ..Lead::default()
        }
    }

    #[test]
    fn figures_add_up() {
        let mut a = lead("a", "business", Some(85.0), "qualified", "2026-12-08");
        a.stage = "converted".into();
        a.origin = "research".into();
        let mut b = lead("b", "business", Some(30.0), "not-qualified", "2026-12-01");
        b.failed_gates = 1;
        b.pending_items = 3;
        b.open_criteria = vec!["Contact".into()];
        b.duplicate = true;
        let c = lead("c", "partner", None, "", "2026-12-08");
        let old = lead(
            "d",
            "partner",
            Some(50.0),
            "pending-verification",
            "2025-01-01",
        );
        let types = vec![
            ("business".to_owned(), "Business".to_owned()),
            ("partner".to_owned(), "Partner".to_owned()),
        ];
        let stages = crate::stages::defaults();
        let research = vec![
            ("new".to_owned(), Some(40.0)),
            ("new".to_owned(), Some(60.0)),
            ("added".to_owned(), None),
        ];
        let v = build(
            &[a, b, c, old],
            &types,
            None,
            &stages,
            &research,
            "2026-12-12",
            "2026-12-12T00:00:00Z",
        );
        assert_eq!(v["totals"]["total"], 4);
        assert_eq!(v["totals"]["scored"], 3);
        assert_eq!(v["totals"]["failedGateLeads"], 1);
        assert_eq!(v["totals"]["pendingItems"], 3);
        assert_eq!(v["distribution"][1]["count"], 1);
        assert_eq!(v["distribution"][4]["count"], 1);
        assert_eq!(v["topLeads"][0]["id"], "a");
        assert_eq!(v["byType"].as_array().unwrap().len(), 2);
        assert_eq!(v["byType"][1]["scored"], 1);
        // The year-old lead is outside the 12 weeks.
        assert_eq!(v["trend"].as_array().unwrap().len(), 2);
        assert_eq!(v["origins"][0]["leads"], 1);
        assert_eq!(v["missingEvidence"][0]["criterion"], "Contact");
        assert_eq!(v["duplicateLeads"], 1);
        assert_eq!(v["researchQueue"][0]["count"], 2);
        assert_eq!(v["researchQueue"][0]["averageScore"], 50.0);
        assert_eq!(v["researchQueue"][1]["averageScore"], Value::Null);
        assert_eq!(v["generatedAt"], "2026-12-12T00:00:00Z");
        let good = v["conversion"]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["label"] == "Good")
            .unwrap()
            .clone();
        assert_eq!(good["leads"], 1);
        let partner = build(
            &[lead(
                "x",
                "partner",
                Some(10.0),
                "not-qualified",
                "2026-12-08",
            )],
            &types,
            Some("partner"),
            &stages,
            &[],
            "2026-12-12",
            "t",
        );
        assert_eq!(partner["byType"].as_array().unwrap().len(), 1);
        assert_eq!(partner["empty"], false);
        let none = build(&[], &types, None, &stages, &[], "2026-12-12", "t");
        assert_eq!(none["empty"], true);
        assert_eq!(none["totals"]["averageScore"], Value::Null);
    }
}
