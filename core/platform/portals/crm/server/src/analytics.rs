//! Lead quality analytics, from the scores stored on leads and their evidence: nothing estimated. Pure.

use crate::rules::LeadFacts;
use crate::stages::Stage;
use serde_json::{Value, json};
use std::collections::BTreeMap;

const BUCKETS: [&str; 5] = ["0-19", "20-39", "40-59", "60-79", "80-100"];
const TOP: usize = 10;
const TREND_WEEKS: i64 = 12;

#[allow(clippy::cast_precision_loss)]
fn round2(sum: f64, n: usize) -> Option<f64> {
    (n > 0).then(|| ((sum / n as f64) * 100.0).round() / 100.0)
}

/// The Monday of the week `day` is in.
fn week_of(day: &str) -> String {
    let back = portal_engine::calendar::weekday(day).map_or(0, |w| (i64::from(w) + 6) % 7);
    portal_engine::calendar::add_days(day, -back)
}

/// `leads`: the leads to report on (with their quality band label); `results`: each lead's stored score result
/// (lead id → result), `research`: the status of every research candidate; `today`: YYYY-MM-DD.
#[allow(clippy::too_many_lines)]
pub fn quality(
    leads: &[(LeadFacts, String)],
    results: &BTreeMap<String, Value>,
    stages: &[Stage],
    types: &[(String, String)],
    research: &[String],
    today: &str,
) -> Value {
    let won = |l: &LeadFacts| {
        stages
            .iter()
            .any(|s| s.key == l.stage && s.outcome == "won")
    };
    let by_type: Vec<Value> = types
        .iter()
        .map(|(value, label)| {
            let mine: Vec<&(LeadFacts, String)> = leads.iter().filter(|(l, _)| &l.lead_type == value).collect();
            let scores: Vec<f64> = mine.iter().filter_map(|(l, _)| l.score).collect();
            let mut dist = [0_usize; 5];
            for s in &scores {
                #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
                let i = ((s / 20.0).floor() as usize).min(4);
                dist[i] += 1;
            }
            let mut classes: BTreeMap<String, usize> = BTreeMap::new();
            for (l, band) in &mine {
                if l.score.is_some() {
                    *classes.entry(band.clone()).or_default() += 1;
                }
            }
            json!({
                "leadType": value, "label": label, "total": mine.len(), "scored": scores.len(),
                "averageScore": round2(scores.iter().sum(), scores.len()),
                "qualified": mine.iter().filter(|(l, _)| l.qualification == "qualified").count(),
                "notQualified": mine.iter().filter(|(l, _)| l.qualification == "not-qualified").count(),
                "pendingVerification": mine.iter().filter(|(l, _)| l.qualification == "pending-verification").count(),
                "distribution": BUCKETS.iter().zip(dist).map(|(k, c)| json!({ "key": k, "count": c })).collect::<Vec<_>>(),
                "classifications": classes.into_iter().map(|(k, c)| json!({ "label": k, "count": c })).collect::<Vec<_>>(),
            })
        })
        .collect();

    let scored: Vec<&(LeadFacts, String)> =
        leads.iter().filter(|(l, _)| l.score.is_some()).collect();
    let mut top: Vec<&&(LeadFacts, String)> = scored.iter().collect();
    top.sort_by(|a, b| {
        b.0.score
            .unwrap_or(0.0)
            .total_cmp(&a.0.score.unwrap_or(0.0))
            .then_with(|| a.0.id.cmp(&b.0.id))
    });
    let top_leads: Vec<Value> = top
        .iter()
        .take(TOP)
        .map(|(l, band)| json!({ "id": l.id, "name": l.name, "city": l.city, "leadType": l.lead_type, "score": l.score, "classification": band, "qualification": l.qualification }))
        .collect();

    let mut cities: BTreeMap<String, (String, usize, f64, usize)> = BTreeMap::new();
    for (l, _) in scored.iter().filter(|(l, _)| !l.city.is_empty()) {
        let c = cities
            .entry(l.city.to_lowercase())
            .or_insert_with(|| (l.city.clone(), 0, 0.0, 0));
        c.1 += 1;
        c.2 += l.score.unwrap_or(0.0);
        c.3 += usize::from(l.qualification == "qualified");
    }
    let mut city_rows: Vec<(String, usize, f64, usize)> = cities.into_values().collect();
    city_rows.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));

    let since = portal_engine::calendar::add_days(&week_of(today), -7 * (TREND_WEEKS - 1));
    let mut weeks: BTreeMap<String, (usize, f64)> = BTreeMap::new();
    for (l, _) in scored
        .iter()
        .filter(|(l, _)| l.created_day.as_str() >= since.as_str())
    {
        let w = weeks.entry(week_of(&l.created_day)).or_default();
        w.0 += 1;
        w.1 += l.score.unwrap_or(0.0);
    }

    let mut conversion: BTreeMap<String, (usize, usize)> = BTreeMap::new();
    for (l, band) in &scored {
        let c = conversion.entry(band.clone()).or_default();
        c.0 += 1;
        c.1 += usize::from(won(l));
    }

    let mut missing: BTreeMap<String, usize> = BTreeMap::new();
    let mut duplicates = 0;
    for (l, _) in leads {
        let Some(result) = results.get(&l.id) else {
            continue;
        };
        let criteria = result
            .get("criteria")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        for c in &criteria {
            if matches!(
                c.get("status").and_then(Value::as_str),
                Some("pending" | "partial")
            ) {
                *missing
                    .entry(
                        c.get("name")
                            .and_then(Value::as_str)
                            .unwrap_or_default()
                            .to_owned(),
                    )
                    .or_default() += 1;
            }
        }
        let dup = criteria
            .iter()
            .flat_map(|c| {
                c.get("items")
                    .and_then(Value::as_array)
                    .cloned()
                    .unwrap_or_default()
            })
            .any(|i| {
                i.get("autoCheck").and_then(Value::as_str) == Some("crm-uniqueness")
                    && i.get("status").and_then(Value::as_str) == Some("failed")
            });
        duplicates += usize::from(dup);
    }
    let mut missing_rows: Vec<(String, usize)> = missing.into_iter().collect();
    missing_rows.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));

    let mut queue: BTreeMap<&str, usize> = BTreeMap::new();
    for s in research {
        *queue.entry(s.as_str()).or_default() += 1;
    }
    let all_scores: Vec<f64> = scored.iter().filter_map(|(l, _)| l.score).collect();

    json!({
        "totals": {
            "total": leads.len(), "scored": scored.len(),
            "averageScore": round2(all_scores.iter().sum(), all_scores.len()),
            "qualified": leads.iter().filter(|(l, _)| l.qualification == "qualified").count(),
            "notQualified": leads.iter().filter(|(l, _)| l.qualification == "not-qualified").count(),
            "pendingVerification": leads.iter().filter(|(l, _)| l.qualification == "pending-verification").count(),
        },
        "byType": by_type,
        "topLeads": top_leads,
        "cities": city_rows.into_iter().take(TOP).map(|(c, n, sum, q)| json!({ "city": c, "leads": n, "averageScore": round2(sum, n), "qualified": q })).collect::<Vec<_>>(),
        "trend": weeks.into_iter().map(|(w, (n, sum))| json!({ "week": w, "leads": n, "averageScore": round2(sum, n) })).collect::<Vec<_>>(),
        "conversion": conversion.into_iter().map(|(label, (n, w))| json!({ "label": label, "leads": n, "won": w, "conversionRate": round2(w as f64 * 100.0, n) })).collect::<Vec<_>>(),
        "missingEvidence": missing_rows.into_iter().take(TOP).map(|(c, n)| json!({ "criterion": c, "leads": n })).collect::<Vec<_>>(),
        "duplicateLeads": duplicates,
        "researchQueue": queue.into_iter().map(|(k, c)| json!({ "status": k, "count": c })).collect::<Vec<_>>(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lead(
        id: &str,
        score: Option<f64>,
        qualification: &str,
        city: &str,
        stage: &str,
        created: &str,
    ) -> LeadFacts {
        LeadFacts {
            id: id.into(),
            name: id.to_uppercase(),
            lead_type: "business".into(),
            stage: stage.into(),
            city: city.into(),
            score,
            qualification: qualification.into(),
            created_day: created.into(),
            ..LeadFacts::default()
        }
    }

    #[test]
    fn weeks_start_on_monday() {
        assert_eq!(week_of("2026-12-12"), "2026-12-07");
        assert_eq!(week_of("2026-12-07"), "2026-12-07");
    }

    #[test]
    fn adds_up_scores_bands_cities_and_evidence() {
        let leads = vec![
            (
                lead(
                    "a",
                    Some(85.0),
                    "qualified",
                    "Pune",
                    "converted",
                    "2026-12-10",
                ),
                "Excellent".to_owned(),
            ),
            (
                lead(
                    "b",
                    Some(30.0),
                    "not-qualified",
                    "pune",
                    "new",
                    "2026-12-01",
                ),
                "Low".to_owned(),
            ),
            (
                lead("c", None, "", "Delhi", "new", "2026-12-01"),
                String::new(),
            ),
        ];
        let results: BTreeMap<String, Value> = [
            ("b".to_owned(), json!({ "criteria": [{ "name": "Contact", "status": "partial", "items": [{ "autoCheck": "crm-uniqueness", "status": "failed" }] }] })),
        ]
        .into_iter()
        .collect();
        let a = quality(
            &leads,
            &results,
            &crate::stages::defaults(),
            &[("business".into(), "Business".into())],
            &["new".into(), "new".into(), "added".into()],
            "2026-12-12",
        );
        assert_eq!(
            a["totals"],
            json!({ "total": 3, "scored": 2, "averageScore": 57.5, "qualified": 1, "notQualified": 1, "pendingVerification": 0 })
        );
        assert_eq!(a["byType"][0]["distribution"][4]["count"], 1);
        assert_eq!(a["byType"][0]["distribution"][1]["count"], 1);
        assert_eq!(a["topLeads"][0]["id"], "a");
        assert_eq!(
            a["cities"],
            json!([{ "city": "Pune", "leads": 2, "averageScore": 57.5, "qualified": 1 }])
        );
        assert_eq!(
            a["conversion"],
            json!([{ "label": "Excellent", "leads": 1, "won": 1, "conversionRate": 100.0 }, { "label": "Low", "leads": 1, "won": 0, "conversionRate": 0.0 }])
        );
        assert_eq!(
            a["missingEvidence"],
            json!([{ "criterion": "Contact", "leads": 1 }])
        );
        assert_eq!(a["duplicateLeads"], 1);
        assert_eq!(
            a["researchQueue"],
            json!([{ "status": "added", "count": 1 }, { "status": "new", "count": 2 }])
        );
        assert_eq!(
            a["trend"],
            json!([{ "week": "2026-11-30", "leads": 1, "averageScore": 30.0 }, { "week": "2026-12-07", "leads": 1, "averageScore": 85.0 }])
        );
    }
}
