//! Release confidence: one score from 0 to 100 for "can this project go out?", and the reasons. It reads the project's
//! main branch: the newest automated run of each kind, coverage, the newest manual run, open bugs, flaky tests and what
//! broke since the run before. A signal without data is left out and the others share its weight, and without any
//! test result there is no score: nothing tested is not "fine".

use crate::coverage::round;
use crate::runs::{self, Brief, Pick, brief};
use crate::settings::{self, Settings};
use crate::util::{Values, int, live, text};
use crate::{bugs, code, manual};
use futures::{StreamExt, TryStreamExt, stream};
use mongodb::bson::{Document, doc};
use portal_engine::error::ApiResult;
use portal_engine::records::{RecordView, Records};
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::HashMap;

/// Projects the overview shows.
const PROJECTS: usize = 50;

/// What was found, before it is scored.
#[derive(Debug, Default)]
pub struct Facts {
    /// The newest run of each kind on the main branch.
    pub runs: Vec<Brief>,
    /// The newest coverage on the main branch.
    pub coverage: Option<f64>,
    /// The newest manual run that has results: its name, pass rate, and failed and blocked cases.
    pub manual: Option<(String, f64, i64, i64)>,
    pub open_bugs: HashMap<String, i64>,
    pub flaky: usize,
    /// Tests that passed in the run before and fail now.
    pub broken: usize,
    /// The scanner whose newest report on the main branch did not pass its gate.
    pub failed_gate: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Signal {
    pub id: &'static str,
    /// 0 to 100; none when there is nothing to go by.
    pub score: Option<f64>,
    pub weight: u32,
    pub note: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Verdict {
    pub score: Option<f64>,
    /// high, medium, low or unknown.
    pub level: &'static str,
    /// High, with nothing in the way.
    pub ready: bool,
    pub signals: Vec<Signal>,
    /// What stands in the way of a release whatever the score.
    pub blockers: Vec<String>,
}

fn plural(n: i64, one: &str) -> String {
    if n == 1 {
        format!("1 {one}")
    } else {
        format!("{n} {one}s")
    }
}

#[allow(clippy::cast_precision_loss)]
fn off(per: f64, n: i64) -> f64 {
    (100.0 - per * n as f64).max(0.0)
}

pub fn judge(f: &Facts, s: &Settings) -> Verdict {
    let tested = !f.runs.is_empty() || f.manual.is_some();
    let rates: Vec<f64> = f
        .runs
        .iter()
        .map(|r| {
            r.pass_rate
                .unwrap_or(if r.status == "failed" { 0.0 } else { 100.0 })
        })
        .collect();
    #[allow(clippy::cast_precision_loss)]
    let automated =
        (!rates.is_empty()).then(|| round(rates.iter().sum::<f64>() / rates.len() as f64));
    let bug = |k: &str| f.open_bugs.get(k).copied().unwrap_or(0);
    let open: i64 = f.open_bugs.values().sum();
    #[allow(clippy::cast_precision_loss)]
    let bug_score = (100.0
        - 25.0 * bug("critical") as f64
        - 10.0 * bug("high") as f64
        - 4.0 * bug("medium") as f64
        - bug("low") as f64)
        .max(0.0);
    let flaky = i64::try_from(f.flaky).unwrap_or(i64::MAX);
    let broken = i64::try_from(f.broken).unwrap_or(i64::MAX);
    let automatic = automated.is_some();
    let signal = |id: &'static str, score: Option<f64>, note: String| Signal {
        id,
        score,
        weight: s.weights.of(id),
        note,
    };
    let signals = vec![
        signal(
            "automated",
            automated,
            if automatic {
                format!(
                    "{} of {} on the main branch.",
                    plural(
                        i64::try_from(f.runs.iter().filter(|r| r.status == "passed").count())
                            .unwrap_or(0),
                        "passing run"
                    ),
                    plural(i64::try_from(f.runs.len()).unwrap_or(0), "kind")
                )
            } else {
                "No automated run on the main branch yet.".into()
            },
        ),
        signal(
            "coverage",
            f.coverage,
            f.coverage.map_or_else(
                || "Your CI has not sent coverage.".into(),
                |c| format!("{c}% of the lines are covered."),
            ),
        ),
        signal(
            "manual",
            f.manual.as_ref().map(|m| m.1),
            f.manual.as_ref().map_or_else(
                || "No manual run has results yet.".into(),
                |m| format!("{}: {}% passed.", m.0, m.1),
            ),
        ),
        signal(
            "bugs",
            tested.then_some(bug_score),
            if open == 0 {
                "No open bugs.".into()
            } else {
                format!(
                    "{}: {} critical, {} high.",
                    plural(open, "open bug"),
                    bug("critical"),
                    bug("high")
                )
            },
        ),
        signal(
            "stability",
            automatic.then(|| off(5.0, flaky)),
            if flaky == 0 {
                "No flaky tests.".into()
            } else {
                format!("{}.", plural(flaky, "flaky test"))
            },
        ),
        signal(
            "regression",
            automatic.then(|| off(20.0, broken)),
            if broken == 0 {
                "Nothing new broke in the newest runs.".into()
            } else {
                format!("{} broke since the run before.", plural(broken, "test"))
            },
        ),
    ];
    let (mut sum, mut weights) = (0.0, 0.0);
    for x in &signals {
        if let Some(score) = x.score {
            sum += score * f64::from(x.weight);
            weights += f64::from(x.weight);
        }
    }
    let score = (tested && weights > 0.0).then(|| round(sum / weights));
    let level = match score {
        None => "unknown",
        Some(x) if x >= f64::from(s.high) => "high",
        Some(x) if x >= f64::from(s.medium) => "medium",
        Some(_) => "low",
    };
    let mut blockers: Vec<String> = f
        .runs
        .iter()
        .filter(|r| r.status == "failed")
        .map(|r| {
            if r.failed > 0 {
                format!("{}: {} failed.", r.title, plural(r.failed, "test"))
            } else {
                format!("{} failed.", r.title)
            }
        })
        .collect();
    if bug("critical") > 0 {
        blockers.push(format!("{} open.", plural(bug("critical"), "critical bug")));
    }
    if let Some(tool) = f.failed_gate.as_ref().filter(|_| s.code_gate) {
        blockers.push(format!("The quality gate of {tool} failed."));
    }
    if let Some((name, _, failed, blocked)) = &f.manual {
        if *failed > 0 {
            blockers.push(format!("{name}: {} failed.", plural(*failed, "case")));
        }
        if *blocked > 0 {
            blockers.push(format!("{name}: {} blocked.", plural(*blocked, "case")));
        }
    }
    if s.min_coverage > 0 {
        match f.coverage {
            None => blockers.push(format!(
                "Coverage must be {}%, and there is none yet.",
                s.min_coverage
            )),
            Some(c) if c < f64::from(s.min_coverage) => blockers.push(format!(
                "Coverage is {c}%, below the {}% a release needs.",
                s.min_coverage
            )),
            Some(_) => {}
        }
    }
    Verdict {
        score,
        level,
        ready: level == "high" && blockers.is_empty(),
        signals,
        blockers,
    }
}

/// The newest run of each kind that has a result, on a project's main branch.
async fn newest_per_kind(
    records: &Records,
    org: &str,
    project: &str,
    branch: &str,
) -> ApiResult<Vec<RecordView>> {
    let rows: Vec<Document> = records
        .coll("test-runs")
        .aggregate([
            doc! { "$match": { "orgId": org, "deletedAt": null, "values.project": project, "values.branch": branch, "values.status": { "$ne": "no-results" } } },
            doc! { "$sort": { "createdAt": -1 } },
            doc! { "$group": { "_id": "$values.kind", "run": { "$first": "$$ROOT" } } },
            doc! { "$sort": { "_id": 1 } },
        ])
        .await?
        .try_collect()
        .await?;
    Ok(rows
        .iter()
        .filter_map(|d| d.get_document("run").ok())
        .map(RecordView::from_doc)
        .collect())
}

async fn facts(records: &Records, org: &str, project: &RecordView) -> ApiResult<Facts> {
    let branch = text(&project.values, "defaultBranch");
    let latest = newest_per_kind(records, org, &project.id, branch).await?;
    let mut broken = 0;
    for run in &latest {
        if int(&run.values, "failed") == 0 {
            continue;
        }
        let Some(base) = runs::before(records, org, run).await? else {
            continue;
        };
        let (b, h) = (
            runs::outcomes(records, org, runs::key(&base)).await?,
            runs::outcomes(records, org, runs::key(run)).await?,
        );
        broken += runs::diff(&b, &h).new_failures.count;
    }
    let pick = Pick {
        project: project.id.clone(),
        branch: branch.to_owned(),
        ..Pick::default()
    };
    let covered = runs::newest(
        records,
        org,
        &pick,
        doc! { "values.lineCoverage": { "$ne": null } },
        1,
    )
    .await?;
    let flaky = if latest.is_empty() {
        0
    } else {
        runs::flaky(records, org, &pick).await?["items"]
            .as_array()
            .map_or(0, Vec::len)
    };
    let on = HashMap::from([(project.id.clone(), branch.to_owned())]);
    let scan = code::newest(records, org, &on).await?.remove(&project.id);
    Ok(Facts {
        failed_gate: scan
            .filter(|s| s["gate"] == "failed")
            .and_then(|s| s["tool"].as_str().map(str::to_owned)),
        runs: latest.iter().map(brief).collect(),
        coverage: covered.first().and_then(|r| brief(r).line_coverage),
        manual: manual::newest_result(records, org, &project.id).await?,
        open_bugs: bugs::open_by_severity(records, org, &project.id).await?,
        flaky,
        broken,
    })
}

async fn answer(
    records: &Records,
    org: &str,
    project: &RecordView,
    s: &Settings,
) -> ApiResult<Value> {
    let f = facts(records, org, project).await?;
    let mut out = json!(judge(&f, s));
    out["project"] = json!({ "id": project.id, "name": text(&project.values, "name"), "mainBranch": text(&project.values, "defaultBranch") });
    out["runs"] = json!(f.runs);
    out["coverage"] = json!(f.coverage);
    out["openBugs"] = json!(f.open_bugs);
    Ok(out)
}

pub async fn of_project(records: &Records, org: &str, id: &str) -> ApiResult<Value> {
    let project = live(records, org, "projects", id).await?;
    let s = settings::get(records, org).await?.settings;
    answer(records, org, &project, &s).await
}

/// Every project in use, by name.
pub async fn of_all(records: &Records, org: &str) -> ApiResult<Value> {
    let s = settings::get(records, org).await?.settings;
    let mut projects = records.all(org, "projects", &Values::new()).await?;
    projects.retain(|p| p.values.get("archived") != Some(&json!(true)));
    projects.sort_by_key(|p| text(&p.values, "name").to_lowercase());
    let more = projects.len().saturating_sub(PROJECTS);
    projects.truncate(PROJECTS);
    let items: Vec<Value> = stream::iter(projects)
        .map(|p| {
            let s = &s;
            async move { answer(records, org, &p, s).await }
        })
        .buffered(4)
        .try_collect()
        .await?;
    Ok(json!({ "items": items, "more": more, "high": s.high, "medium": s.medium }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(status: &str, rate: Option<f64>, failed: i64) -> Brief {
        Brief {
            id: "r".into(),
            title: "Unit tests on main".into(),
            project: "p".into(),
            kind: "unit".into(),
            status: status.into(),
            branch: "main".into(),
            commit: String::new(),
            at: String::new(),
            total: 10,
            failed,
            pass_rate: rate,
            duration_ms: 1,
            line_coverage: None,
            key: String::new(),
        }
    }

    fn score_of(v: &Verdict, id: &str) -> Option<f64> {
        v.signals.iter().find(|s| s.id == id).unwrap().score
    }

    #[test]
    fn nothing_tested_has_no_score() {
        let v = judge(&Facts::default(), &Settings::default());
        assert_eq!((v.score, v.level, v.ready), (None, "unknown", false));
        assert_eq!(score_of(&v, "bugs"), None);
    }

    #[test]
    fn all_good_is_ready() {
        let f = Facts {
            runs: vec![run("passed", Some(100.0), 0), run("passed", None, 0)],
            coverage: Some(100.0),
            manual: Some(("Release 2".into(), 100.0, 0, 0)),
            ..Facts::default()
        };
        let v = judge(&f, &Settings::default());
        assert_eq!((v.score, v.level, v.ready), (Some(100.0), "high", true));
        assert_eq!(
            v.signals[0].note,
            "2 passing runs of 2 kinds on the main branch."
        );
    }

    #[test]
    fn a_missing_signal_gives_its_weight_to_the_others() {
        let f = Facts {
            manual: Some(("R".into(), 50.0, 1, 2)),
            ..Facts::default()
        };
        // manual 50 × 20 and bugs 100 × 15.
        let v = judge(&f, &Settings::default());
        assert_eq!(v.score, Some(71.43));
        assert_eq!(v.level, "medium");
        assert_eq!(v.blockers, ["R: 1 case failed.", "R: 2 cases blocked."]);
    }

    #[test]
    fn what_stands_in_the_way_is_said() {
        let mut s = Settings {
            min_coverage: 80,
            ..Settings::default()
        };
        let mut f = Facts {
            runs: vec![run("failed", Some(50.0), 5), run("failed", None, 0)],
            coverage: Some(70.0),
            open_bugs: HashMap::from([
                ("critical".into(), 1),
                ("high".into(), 2),
                ("low".into(), 1),
            ]),
            flaky: 1,
            broken: 30,
            ..Facts::default()
        };
        let v = judge(&f, &s);
        assert_eq!(score_of(&v, "automated"), Some(25.0));
        assert_eq!(score_of(&v, "bugs"), Some(54.0));
        assert_eq!(score_of(&v, "stability"), Some(95.0));
        assert_eq!(score_of(&v, "regression"), Some(0.0));
        assert_eq!((v.level, v.ready), ("low", false));
        assert_eq!(
            v.blockers,
            [
                "Unit tests on main: 5 tests failed.",
                "Unit tests on main failed.",
                "1 critical bug open.",
                "Coverage is 70%, below the 80% a release needs."
            ]
        );
        f.coverage = None;
        assert!(
            judge(&f, &s)
                .blockers
                .iter()
                .any(|b| b.contains("none yet"))
        );
        s.min_coverage = 50;
        f.coverage = Some(50.0);
        assert_eq!(judge(&f, &s).blockers.len(), 3);
    }
}
