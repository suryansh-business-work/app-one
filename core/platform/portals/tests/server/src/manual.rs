//! Running test cases by hand. A manual run takes its cases from a plan, a choice, the whole project, or what failed in
//! an earlier run, and copies their steps, so a case edited later does not change what was tested. People mark every
//! step, the marks make the result, and the run's figures follow. A finished run is closed for changes until somebody
//! opens it again.

use crate::steps::{
    self, BLOCKED, FAILED, IN_PROGRESS, Mark, PASSED, SKIPPED, Tally, UNTESTED, tally,
};
use crate::util::{Values, Who, change, done, field, int, list, live, must_be_staff, now, text};
use crate::{bugs, coverage};
use futures::{StreamExt, TryStreamExt, stream};
use mongodb::bson::{Bson, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::{RecordView, Records};
use portal_engine::values::is_email;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;

const RUNS: &str = "manual-runs";
const RESULTS: &str = "case-results";
/// Cases in one run.
pub const MAX_CASES: usize = 300;

/// A new manual run. The cases come from the first of these that is given: `cases`, `failedOf`, `plan`; else every
/// case of the project that is not retired.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct NewRun {
    pub name: String,
    pub project: String,
    pub plan: String,
    pub cases: Vec<String>,
    /// An earlier manual run: its failed and blocked cases again.
    pub failed_of: String,
    pub environment: String,
    pub build: String,
    pub due_date: String,
    pub notes: String,
    /// Who runs every case; empty keeps each case's own assignee.
    pub assignee: String,
}

/// Whether a case belongs in a plan.
fn fits(plan: &Values, case: &Values) -> bool {
    let one_of = |key: &str, value: &str| {
        let wanted = list(plan, key);
        wanted.is_empty() || wanted.iter().any(|w| w == value)
    };
    let suite = text(plan, "suite");
    let tags = list(plan, "tags");
    let own = list(case, "tags");
    (suite.is_empty() || suite == text(case, "suite"))
        && one_of("caseTypes", text(case, "caseType"))
        && one_of("priorities", text(case, "priority"))
        && one_of("stages", text(case, "stage"))
        && (tags.is_empty()
            || tags
                .iter()
                .any(|t| own.iter().any(|o| o.eq_ignore_ascii_case(t))))
}

fn rank(priority: &str) -> usize {
    ["critical", "high", "medium", "low"]
        .iter()
        .position(|p| *p == priority)
        .unwrap_or(4)
}

/// The cases a new run takes, the most important first within each suite.
async fn pick(records: &Records, org: &str, new: &NewRun) -> ApiResult<Vec<RecordView>> {
    let of_project = Map::from_iter([("project".to_owned(), json!(new.project))]);
    let mut cases = records.all(org, "cases", &of_project).await?;
    cases.retain(|c| c.values.get("retired") != Some(&json!(true)));
    if !new.cases.is_empty() {
        let all = cases.len();
        cases.retain(|c| new.cases.contains(&c.id));
        if cases.is_empty() && all > 0 {
            return Err(field(
                "cases",
                "These cases are retired, deleted or of another project.",
            ));
        }
    } else if !new.failed_of.is_empty() {
        let earlier = live(records, org, RUNS, &new.failed_of).await?;
        let again: Vec<String> = results(records, org, &earlier.id)
            .await?
            .iter()
            .filter(|r| [FAILED, BLOCKED].contains(&text(&r.values, "status")))
            .map(|r| text(&r.values, "case").to_owned())
            .collect();
        cases.retain(|c| again.contains(&c.id));
    } else if !new.plan.is_empty() {
        let plan = live(records, org, "plans", &new.plan).await?;
        if text(&plan.values, "project") != new.project {
            return Err(field("plan", "This plan is of another project."));
        }
        cases.retain(|c| fits(&plan.values, &c.values));
    }
    if cases.is_empty() {
        return Err(field(
            "cases",
            "No test case matches, so there is nothing to run.",
        ));
    }
    if cases.len() > MAX_CASES {
        return Err(field(
            "cases",
            format!(
                "{} cases match. One run takes at most {MAX_CASES}: use a plan for a part of them.",
                cases.len()
            ),
        ));
    }
    cases.sort_by(|a, b| {
        let (a, b) = (&a.values, &b.values);
        text(a, "suite")
            .cmp(text(b, "suite"))
            .then(rank(text(a, "priority")).cmp(&rank(text(b, "priority"))))
            .then(text(a, "title").cmp(text(b, "title")))
    });
    Ok(cases)
}

fn put(v: &mut Values, key: &str, value: &str) {
    if !value.is_empty() {
        v.insert(key.to_owned(), json!(value));
    }
}

/// Starts a run; answers it as [`detail`] does.
pub async fn start(records: &Records, org: &str, who: &Who, new: &NewRun) -> ApiResult<Value> {
    if new.name.trim().is_empty() {
        return Err(field("name", "Give the run a name."));
    }
    live(records, org, "projects", &new.project)
        .await
        .map_err(|_| field("project", "Choose a project."))?;
    must_be_staff(records, org, &new.assignee).await?;
    let cases = pick(records, org, new).await?;
    let suites: Vec<String> = cases
        .iter()
        .map(|c| text(&c.values, "suite").to_owned())
        .filter(|s| !s.is_empty())
        .collect();
    let suites = records.titles(org, "suites", &suites).await?;
    let left = vec![UNTESTED; cases.len()];
    let mut v = Map::new();
    for (key, value) in [
        ("name", &new.name),
        ("project", &new.project),
        ("plan", &new.plan),
        ("environment", &new.environment),
        ("build", &new.build),
        ("dueDate", &new.due_date),
        ("notes", &new.notes),
    ] {
        put(&mut v, key, value.trim());
    }
    v.insert("status".into(), json!("open"));
    count_into(&mut v, &tally(left.into_iter()));
    let run = records.create(org, RUNS, &v, None, &who.actor()).await?;
    let rows: Vec<Values> = cases
        .iter()
        .enumerate()
        .map(|(i, c)| {
            let c_v = &c.values;
            let mut v = Map::new();
            put(&mut v, "title", text(c_v, "title"));
            put(&mut v, "run", &run.id);
            put(&mut v, "case", &c.id);
            v.insert("position".into(), json!(i + 1));
            let suite = suites
                .get(text(c_v, "suite"))
                .map_or("", |(name, _)| name.as_str());
            put(&mut v, "suite", suite);
            put(&mut v, "priority", text(c_v, "priority"));
            put(&mut v, "status", UNTESTED);
            let by = if new.assignee.is_empty() {
                text(c_v, "assignee")
            } else {
                &new.assignee
            };
            put(&mut v, "assignee", by);
            put(&mut v, "preconditions", text(c_v, "preconditions"));
            put(&mut v, "steps", text(c_v, "steps"));
            v
        })
        .collect();
    let actor = who.actor();
    let made: ApiResult<Vec<RecordView>> = stream::iter(rows)
        .map(|v| {
            let actor = &actor;
            async move { records.create(org, RESULTS, &v, None, actor).await }
        })
        .buffered(8)
        .try_collect()
        .await;
    if let Err(e) = made {
        // A case deleted in this very moment: leave no half run behind.
        remove_all(records, org, &run.id, who).await?;
        return Err(e);
    }
    detail(records, org, &run.id).await
}

/// The results of a run, in order.
async fn results(records: &Records, org: &str, run: &str) -> ApiResult<Vec<RecordView>> {
    let docs: Vec<Document> = records
        .coll(RESULTS)
        .find(doc! { "orgId": org, "deletedAt": Bson::Null, "values.run": run })
        .sort(doc! { "values.position": 1 })
        .await?
        .try_collect()
        .await?;
    Ok(docs.iter().map(RecordView::from_doc).collect())
}

fn count_into(v: &mut Values, t: &Tally) {
    for (k, n) in t.values() {
        v.insert(k.to_owned(), n);
    }
}

/// Who did it, for an email field; an AI client has no address and is named only in the history of the record.
fn person(who: &Who) -> Value {
    if is_email(&who.email) {
        json!(who.email)
    } else {
        Value::Null
    }
}

/// Brings the figures of a run up to date with its results.
async fn recount(records: &Records, org: &str, run: &str, who: &Who) -> ApiResult<RecordView> {
    let rows = results(records, org, run).await?;
    let t = tally(rows.iter().map(|r| text(&r.values, "status")));
    change(records, org, RUNS, run, &who.actor(), |v| count_into(v, &t)).await
}

/// A result as the pages show it: the record with its steps and marks side by side.
fn row(r: &RecordView, bug: Option<&Value>) -> Value {
    let list = steps::parse(text(&r.values, "steps"));
    let marks = steps::parse_marks(text(&r.values, "marks"), list.len());
    let mut out = r.json();
    out["stepList"] = json!(
        list.iter()
            .zip(&marks)
            .map(|(s, m)| json!({ "action": s.action, "expected": s.expected, "status": m.status, "note": m.note }))
            .collect::<Vec<_>>()
    );
    out["bug"] = json!(bug);
    out
}

/// Results by suite, by priority and by who ran them.
fn report(rows: &[RecordView]) -> Value {
    let by = |key: &str, none: &str| -> Vec<Value> {
        let mut groups: BTreeMap<String, Vec<&str>> = BTreeMap::new();
        for r in rows {
            let name = text(&r.values, key);
            let name = match name {
                "" if key == "executedBy" && text(&r.values, "status") != UNTESTED => {
                    "An AI client"
                }
                "" => none,
                name => name,
            };
            groups
                .entry(name.to_owned())
                .or_default()
                .push(text(&r.values, "status"));
        }
        let mut out: Vec<(String, Tally)> = groups
            .into_iter()
            .map(|(name, s)| (name, tally(s.into_iter())))
            .collect();
        if key == "priority" {
            out.sort_by_key(|(name, _)| rank(name));
        }
        out.iter()
            .map(|(name, t)| {
                let mut v = json!(t);
                v["name"] = json!(name);
                v["passRate"] = json!(t.pass_rate());
                v
            })
            .collect()
    };
    let all = tally(rows.iter().map(|r| text(&r.values, "status")));
    json!({
        "passRate": all.pass_rate(),
        "bySuite": by("suite", "No suite"),
        "byPriority": by("priority", "No priority"),
        "byPerson": by("executedBy", "Not run"),
    })
}

/// A run with every result and its report.
pub async fn detail(records: &Records, org: &str, id: &str) -> ApiResult<Value> {
    let mut run = live(records, org, RUNS, id).await?;
    let def = records.def_for(org);
    if let Some(m) = def.module(RUNS) {
        records
            .with_refs(org, m, std::slice::from_mut(&mut run))
            .await?;
    }
    let rows = results(records, org, id).await?;
    let bugs = bugs::by_result(records, org, &rows).await?;
    Ok(json!({
        "run": run.json(),
        "results": rows.iter().map(|r| row(r, bugs.get(&r.id))).collect::<Vec<_>>(),
        "report": report(&rows),
    }))
}

/// What a person changes on an open run.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EditRun {
    pub name: String,
    #[serde(default)]
    pub environment: String,
    #[serde(default)]
    pub build: String,
    #[serde(default)]
    pub due_date: String,
    #[serde(default)]
    pub notes: String,
    pub version: i64,
}

async fn open_run(records: &Records, org: &str, id: &str) -> ApiResult<RecordView> {
    let run = live(records, org, RUNS, id).await?;
    if text(&run.values, "status") == "finished" {
        return Err(ApiError::bad_request(
            "This run is finished. Open it again to change it.",
        ));
    }
    Ok(run)
}

pub async fn edit(
    records: &Records,
    org: &str,
    who: &Who,
    id: &str,
    input: &EditRun,
) -> ApiResult<Value> {
    let run = open_run(records, org, id).await?;
    who.must_own(&run, "change this run")?;
    let mut v = run.values.clone();
    for (key, value) in [
        ("name", &input.name),
        ("environment", &input.environment),
        ("build", &input.build),
        ("dueDate", &input.due_date),
        ("notes", &input.notes),
    ] {
        v.insert(key.to_owned(), json!(value.trim()));
    }
    done(
        records
            .update(org, RUNS, id, &v, input.version, &who.actor())
            .await?,
    )?;
    detail(records, org, id).await
}

/// What happened when somebody ran a case; a part left out stays as it is.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct Executed {
    /// One mark per step, in order.
    pub marks: Option<Vec<Mark>>,
    /// The result; left out, the marks make it.
    pub status: Option<String>,
    pub note: Option<String>,
    /// Files uploaded to this portal.
    pub evidence: Option<Value>,
    /// The version the person saw; left out, the newest.
    pub version: Option<i64>,
}

pub async fn record(
    records: &Records,
    org: &str,
    who: &Who,
    id: &str,
    input: &Executed,
) -> ApiResult<Value> {
    let current = live(records, org, RESULTS, id).await?;
    let run = open_run(records, org, text(&current.values, "run")).await?;
    let mut v = current.values.clone();
    let steps = steps::parse(text(&v, "steps")).len();
    let marks = match &input.marks {
        Some(m) => {
            let kept = steps::marks_text(m, steps).map_err(|e| field("marks", e))?;
            v.insert("marks".into(), json!(kept));
            steps::parse_marks(&kept, steps)
        }
        None => steps::parse_marks(text(&v, "marks"), steps),
    };
    let status = match input.status.as_deref() {
        Some(s) if [UNTESTED, IN_PROGRESS, PASSED, FAILED, BLOCKED, SKIPPED].contains(&s) => {
            s.to_owned()
        }
        Some(_) => {
            return Err(field(
                "status",
                "Use passed, failed, blocked, skipped, in-progress or untested.",
            ));
        }
        None if input.marks.is_some() => steps::result_of(&marks).to_owned(),
        None => text(&v, "status").to_owned(),
    };
    let bad_step = marks
        .iter()
        .any(|m| m.status == FAILED || m.status == BLOCKED);
    if status == PASSED && bad_step {
        return Err(field(
            "status",
            "A step failed or is blocked, so the case did not pass.",
        ));
    }
    if let Some(note) = &input.note {
        v.insert("note".into(), json!(note.trim()));
    }
    let said = !text(&v, "note").is_empty()
        || marks
            .iter()
            .any(|m| [FAILED, BLOCKED].contains(&m.status.as_str()) && !m.note.is_empty());
    if [FAILED, BLOCKED].contains(&status.as_str()) && !said {
        return Err(field("note", "Say what went wrong, here or on the step."));
    }
    if let Some(files) = &input.evidence {
        v.insert("evidence".into(), files.clone());
    }
    if status == UNTESTED {
        v.insert("executedBy".into(), Value::Null);
        v.insert("executedAt".into(), Value::Null);
    } else {
        v.insert("executedBy".into(), person(who));
        v.insert("executedAt".into(), json!(now()));
    }
    v.insert("status".into(), json!(status));
    let saved = done(
        records
            .update(
                org,
                RESULTS,
                id,
                &v,
                input.version.unwrap_or(current.version),
                &who.actor(),
            )
            .await?,
    )?;
    let run = recount(records, org, &run.id, who).await?;
    let bugs = bugs::by_result(records, org, std::slice::from_ref(&saved)).await?;
    Ok(json!({ "result": row(&saved, bugs.get(&saved.id)), "run": run.json() }))
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Assign {
    /// The results to give; empty for every case nobody has run yet.
    #[serde(default)]
    pub results: Vec<String>,
    /// A colleague's email, or "" for nobody.
    pub assignee: String,
}

pub async fn assign(
    records: &Records,
    org: &str,
    who: &Who,
    run: &str,
    input: &Assign,
) -> ApiResult<Value> {
    open_run(records, org, run).await?;
    must_be_staff(records, org, &input.assignee).await?;
    let rows = results(records, org, run).await?;
    for r in rows.iter().filter(|r| {
        if input.results.is_empty() {
            text(&r.values, "status") == UNTESTED
        } else {
            input.results.contains(&r.id)
        }
    }) {
        change(records, org, RESULTS, &r.id, &who.actor(), |v| {
            let to = if input.assignee.is_empty() {
                Value::Null
            } else {
                json!(input.assignee)
            };
            v.insert("assignee".into(), to);
        })
        .await?;
    }
    detail(records, org, run).await
}

/// Finishes a run, or opens it again. Cases nobody ran stay "not run" in its report.
pub async fn finish(
    records: &Records,
    org: &str,
    who: &Who,
    id: &str,
    finished: bool,
) -> ApiResult<Value> {
    let run = live(records, org, RUNS, id).await?;
    who.must_own(
        &run,
        if finished {
            "finish this run"
        } else {
            "open this run again"
        },
    )?;
    recount(records, org, id, who).await?;
    change(records, org, RUNS, id, &who.actor(), |v| {
        if finished && text(v, "status") != "finished" {
            v.insert("status".into(), json!("finished"));
            v.insert("finishedAt".into(), json!(now()));
            v.insert("finishedBy".into(), person(who));
        } else if !finished {
            v.insert("status".into(), json!("open"));
            v.insert("finishedAt".into(), Value::Null);
            v.insert("finishedBy".into(), Value::Null);
        }
    })
    .await?;
    detail(records, org, id).await
}

async fn remove_all(records: &Records, org: &str, run: &str, who: &Who) -> ApiResult<()> {
    let actor = who.actor();
    for r in results(records, org, run).await? {
        records
            .set_deleted(org, RESULTS, &r.id, true, None, &actor)
            .await?;
    }
    records
        .set_deleted(org, RUNS, run, true, None, &actor)
        .await?;
    Ok(())
}

/// Deletes a run with its results. Bugs raised from it stay.
pub async fn remove(records: &Records, org: &str, who: &Who, id: &str) -> ApiResult<Value> {
    let run = live(records, org, RUNS, id).await?;
    who.must_own(&run, "delete this run")?;
    remove_all(records, org, id, who).await?;
    Ok(json!({ "deleted": true }))
}

/// The newest manual run of a project that says something: its name, pass rate among the cases that were run, and the
/// failed and blocked ones.
pub async fn newest_result(
    records: &Records,
    org: &str,
    project: &str,
) -> ApiResult<Option<(String, f64, i64, i64)>> {
    let found = records
        .coll(RUNS)
        .find_one(doc! { "orgId": org, "deletedAt": Bson::Null, "values.project": project,
            "$or": [{ "values.passed": { "$gt": 0 } }, { "values.failed": { "$gt": 0 } }, { "values.blocked": { "$gt": 0 } }] })
        .sort(doc! { "createdAt": -1 })
        .await?;
    Ok(found.map(|d| {
        let r = RecordView::from_doc(&d);
        let v = &r.values;
        let (passed, failed, blocked) = (int(v, "passed"), int(v, "failed"), int(v, "blocked"));
        #[allow(clippy::cast_precision_loss)]
        let rate = passed as f64 * 100.0 / (passed + failed + blocked) as f64;
        (
            text(v, "name").to_owned(),
            coverage::round(rate),
            failed,
            blocked,
        )
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(json: Value) -> Values {
        json.as_object().unwrap().clone()
    }

    #[test]
    fn a_plan_takes_the_cases_that_match_every_part() {
        let case = v(
            json!({ "suite": "s1", "caseType": "smoke", "priority": "high", "stage": "ready", "tags": ["Login"] }),
        );
        for (plan, fit) in [
            (json!({}), true),
            (json!({ "suite": "s1" }), true),
            (json!({ "suite": "s2" }), false),
            (json!({ "caseTypes": ["smoke", "regression"] }), true),
            (json!({ "priorities": ["low"] }), false),
            (json!({ "stages": ["ready"], "tags": ["login", "x"] }), true),
            (json!({ "tags": ["x"] }), false),
        ] {
            assert_eq!(fits(&v(plan.clone()), &case), fit, "{plan}");
        }
        assert!(rank("critical") < rank("low") && rank("low") < rank(""));
    }
}
