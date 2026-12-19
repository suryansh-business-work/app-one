//! What an organization decides about quality: how much each signal counts in the release confidence, where "high" and
//! "medium" begin, the coverage a release needs, whether a failing test on the main branch becomes a bug by itself,
//! and how long test runs are kept.

use crate::runs;
use crate::util::{Who, days_ago, field, is_duplicate, iso};
use futures::TryStreamExt;
use mongodb::Collection;
use mongodb::bson::{Bson, DateTime, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::mcp::schemars;
use portal_engine::records::{Actor, Records};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::BTreeMap;

const SETTINGS: &str = "tests_settings";
/// Runs one clean-up removes per organization; the rest wait for the next one.
const CLEAN_BATCH: i64 = 300;

/// Columns with a limit, and the most cards one may ask for.
const MAX_COLUMNS: usize = 50;
const MAX_CARDS: u32 = 1000;

fn error_bugs() -> u32 {
    5
}

fn yes() -> bool {
    true
}

/// How much each signal counts. Only their proportions matter; a signal without data is left out.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, schemars::JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
pub struct Weights {
    /// The pass rate of the newest automated runs.
    pub automated: u32,
    /// Line coverage.
    pub coverage: u32,
    /// The newest manual run.
    pub manual: u32,
    /// Open bugs, by severity.
    pub bugs: u32,
    /// Tests that sometimes fail.
    pub stability: u32,
    /// Tests that passed before and fail now.
    pub regression: u32,
}

impl Weights {
    pub fn of(&self, signal: &str) -> u32 {
        match signal {
            "automated" => self.automated,
            "coverage" => self.coverage,
            "manual" => self.manual,
            "bugs" => self.bugs,
            "stability" => self.stability,
            "regression" => self.regression,
            _ => 0,
        }
    }

    fn sum(&self) -> u32 {
        [
            self.automated,
            self.coverage,
            self.manual,
            self.bugs,
            self.stability,
            self.regression,
        ]
        .iter()
        .map(|w| (*w).min(100))
        .sum()
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, schemars::JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Settings {
    pub weights: Weights,
    /// Confidence is high from this score.
    pub high: u32,
    /// Confidence is medium from this score, low below it.
    pub medium: u32,
    /// Line coverage a release needs, in percent; 0 asks for none.
    pub min_coverage: u32,
    /// Raise a bug by itself when a test fails on the project's main branch.
    pub auto_bugs: bool,
    /// An error of an app that Logs tells of becomes a bug by itself once it was seen this often; 0 for never.
    #[serde(default = "error_bugs")]
    pub error_bugs: u32,
    /// A failed gate of the code scanner stands in the way of a release.
    #[serde(default = "yes")]
    pub code_gate: bool,
    /// How many cards a column of the test case board should hold, by the column's value; none is no limit.
    #[serde(default)]
    pub column_limits: BTreeMap<String, u32>,
    /// Days a test run from CI is kept; 0 keeps them for ever.
    pub keep_days: u32,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            weights: Weights {
                automated: 35,
                coverage: 15,
                manual: 20,
                bugs: 15,
                stability: 5,
                regression: 10,
            },
            high: 85,
            medium: 60,
            min_coverage: 0,
            auto_bugs: false,
            error_bugs: error_bugs(),
            code_gate: yes(),
            column_limits: BTreeMap::new(),
            keep_days: 180,
        }
    }
}

impl Settings {
    fn check(&self) -> ApiResult<()> {
        let w = &self.weights;
        let all = [
            w.automated,
            w.coverage,
            w.manual,
            w.bugs,
            w.stability,
            w.regression,
        ];
        if all.iter().any(|w| *w > 100) {
            return Err(field("weights", "Use weights from 0 to 100."));
        }
        if w.sum() == 0 {
            return Err(field("weights", "Give at least one signal a weight."));
        }
        if self.high > 100 || self.medium == 0 || self.medium >= self.high {
            return Err(field(
                "high",
                "High must be above medium, and both between 1 and 100.",
            ));
        }
        if self.min_coverage > 100 {
            return Err(field("minCoverage", "Use a percentage from 0 to 100."));
        }
        if self.error_bugs > 1_000_000 {
            return Err(field("errorBugs", "Use a number up to 1,000,000, or 0."));
        }
        let limits = &self.column_limits;
        if limits.len() > MAX_COLUMNS || limits.values().any(|n| !(1..=MAX_CARDS).contains(n)) {
            return Err(field(
                "columnLimits",
                format!("A column holds 1 to {MAX_CARDS} cards. Leave it out for no limit."),
            ));
        }
        if self.keep_days != 0 && !(7..=3650).contains(&self.keep_days) {
            return Err(field(
                "keepDays",
                "Keep runs for 7 to 3650 days, or 0 for ever.",
            ));
        }
        Ok(())
    }
}

/// The settings with the version a save must carry (0: never saved) and who saved them last.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    pub settings: Settings,
    pub version: i64,
    pub updated_by: Option<String>,
    pub updated_at: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Save {
    pub settings: Settings,
    pub version: i64,
}

fn coll(records: &Records) -> Collection<Document> {
    records.db.collection(SETTINGS)
}

pub async fn get(records: &Records, org: &str) -> ApiResult<Saved> {
    let Some(d) = coll(records).find_one(doc! { "_id": org }).await? else {
        return Ok(Saved {
            settings: Settings::default(),
            version: 0,
            updated_by: None,
            updated_at: None,
        });
    };
    Ok(Saved {
        settings: d
            .get_str("settings")
            .ok()
            .and_then(|s| serde_json::from_str(s).ok())
            .unwrap_or_default(),
        version: d.get_i64("version").unwrap_or(0),
        updated_by: d.get_str("updatedBy").ok().map(str::to_owned),
        updated_at: d.get_datetime("updatedAt").ok().map(|t| iso(*t)),
    })
}

pub async fn save(records: &Records, org: &str, who: &Who, input: &Save) -> ApiResult<Saved> {
    who.must_manage("change these settings")?;
    input.settings.check()?;
    let json = serde_json::to_string(&input.settings).map_err(|e| ApiError::internal(&e))?;
    let saved = coll(records)
        .update_one(
            doc! { "_id": org, "version": input.version },
            doc! { "$set": { "settings": json, "version": input.version + 1, "updatedBy": &who.email, "updatedAt": DateTime::now() } },
        )
        .upsert(input.version == 0)
        .await;
    match saved {
        Ok(r) if r.matched_count > 0 || r.upserted_id.is_some() => get(records, org).await,
        Err(e) if !is_duplicate(&e) => Err(e.into()),
        // Someone else saved meanwhile.
        _ => Err(ApiError::conflict(json!(get(records, org).await?))),
    }
}

/// Deletes the test runs older than each organization keeps them, with their tests.
pub async fn cleanup(records: &Records) -> Result<(), String> {
    for org in portal_engine::schedule::orgs(records).await? {
        if let Err(e) = clean_org(records, &org).await {
            tracing::warn!(org, error = %e.message, "old test runs were not cleaned up");
        }
    }
    Ok(())
}

async fn clean_org(records: &Records, org: &str) -> ApiResult<()> {
    let keep = get(records, org).await?.settings.keep_days;
    if keep == 0 {
        return Ok(());
    }
    let old: Vec<Document> = records
        .coll("test-runs")
        .find(doc! { "orgId": org, "deletedAt": Bson::Null, "createdAt": { "$lt": days_ago(i64::from(keep)) } })
        .sort(doc! { "createdAt": 1 })
        .projection(doc! { "_id": 1 })
        .limit(CLEAN_BATCH)
        .await?
        .try_collect()
        .await?;
    for d in &old {
        runs::remove(
            records,
            org,
            d.get_str("_id").unwrap_or_default(),
            &Actor::person("cleanup@tests"),
        )
        .await?;
    }
    crate::code::clean_up(records, org, i64::from(keep)).await?;
    if !old.is_empty() {
        tracing::info!(org, runs = old.len(), "old test runs were deleted");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_sensible_settings_are_saved() {
        assert!(Settings::default().check().is_ok());
        let bad = |edit: fn(&mut Settings)| {
            let mut s = Settings::default();
            edit(&mut s);
            s.check().unwrap_err().extra.unwrap().1
        };
        assert!(bad(|s| s.weights.manual = 101)["weights"].is_string());
        let none = bad(|s| {
            s.weights = Weights {
                automated: 0,
                coverage: 0,
                manual: 0,
                bugs: 0,
                stability: 0,
                regression: 0,
            };
        });
        assert!(none["weights"].as_str().unwrap().contains("at least one"));
        assert!(bad(|s| s.medium = 85)["high"].is_string());
        assert!(bad(|s| s.medium = 0)["high"].is_string());
        assert!(bad(|s| s.high = 101)["high"].is_string());
        assert!(bad(|s| s.min_coverage = 101)["minCoverage"].is_string());
        assert!(bad(|s| s.keep_days = 3)["keepDays"].is_string());
        assert!(bad(|s| s.error_bugs = 2_000_000)["errorBugs"].is_string());
        assert!(
            bad(|s| s.column_limits = BTreeMap::from([("ready".into(), 0)]))["columnLimits"]
                .is_string()
        );
        assert_eq!(Settings::default().weights.of("other"), 0);
    }

    #[test]
    fn settings_saved_before_a_new_one_existed_still_count() {
        let mut old = json!(Settings::default());
        for new in ["errorBugs", "codeGate", "columnLimits"] {
            old.as_object_mut().unwrap().remove(new);
        }
        old["high"] = json!(90);
        let s: Settings = serde_json::from_value(old).unwrap();
        assert_eq!((s.high, s.error_bugs, s.code_gate), (90, 5, true));
    }
}
