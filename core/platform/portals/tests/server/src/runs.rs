//! Reading the automated runs: one run with its tests, the comparison with the run before it, flaky tests, the
//! history of one test and the trend. A run is a `test-runs` record; its tests are rows of `run_tests` and the rest of
//! its report (metrics, coverage by file, the parts it was sent in) is one row of `run_extra`. Both carry the run's
//! key, the part of the record's source after `ci:`.

use crate::coverage::round;
use crate::report::{FAILED, PASSED, SKIPPED};
use crate::util::{Values, Who, days_ago, float, int, iso, live, number, text};
use futures::TryStreamExt;
use mongodb::bson::{self, Bson, Document, doc};
use mongodb::options::IndexOptions;
use mongodb::{Collection, Database, IndexModel};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::{Actor, RecordView, Records};
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashMap};
use std::time::Duration;

pub const TESTS: &str = "run_tests";
pub const EXTRA: &str = "run_extra";
pub const LOCKS: &str = "run_locks";
pub const CHUNKS: &str = "ci_chunks";
/// Remembers which run was counted for which bug.
pub const SEEN: &str = "bug_runs";

/// Tests on one page of a run.
const PAGE: i64 = 50;
/// Rows of one list of a comparison.
const COMPARED: usize = 200;
/// Runs looked at for flaky tests.
const FLAKY_RUNS: i64 = 50;
/// Tests with a failure looked at for flakiness.
const FLAKY_TESTS: i64 = 500;

pub async fn ensure_indexes(db: &Database) -> Result<(), mongodb::error::Error> {
    let index = |keys: Document| IndexModel::builder().keys(keys).build();
    let expire = |key: &str, secs: u64| {
        IndexModel::builder()
            .keys(doc! { key: 1 })
            .options(
                IndexOptions::builder()
                    .expire_after(Duration::from_secs(secs))
                    .build(),
            )
            .build()
    };
    let c = |name: &str| -> Collection<Document> { db.collection(name) };
    c(TESTS)
        .create_indexes([
            index(doc! { "orgId": 1, "run": 1, "status": 1 }),
            index(doc! { "orgId": 1, "projectId": 1, "key": 1, "at": -1 }),
            index(doc! { "orgId": 1, "projectId": 1, "name": 1, "at": -1 }),
        ])
        .await?;
    c(LOCKS).create_index(expire("until", 60)).await?;
    c(CHUNKS).create_index(expire("at", 3600)).await?;
    c(SEEN).create_index(expire("at", 400 * 24 * 3600)).await?;
    c(crate::tokens::TOKENS)
        .create_index(index(doc! { "orgId": 1, "projectId": 1 }))
        .await?;
    c(crate::desk::COMMENTS)
        .create_index(index(doc! { "orgId": 1, "caseId": 1, "at": 1 }))
        .await?;
    c(crate::errors::ERRORS)
        .create_indexes([
            index(doc! { "orgId": 1, "app": 1, "lastSeenAt": -1 }),
            expire("lastSeenAt", 180 * 24 * 3600),
        ])
        .await?;
    c(crate::case_log::LOG)
        .create_index(index(doc! { "orgId": 1, "caseId": 1, "at": -1 }))
        .await?;
    crate::code::ensure_indexes(db).await?;
    db.collection::<Document>("bugs")
        .create_index(index(doc! { "orgId": 1, "values.testKey": 1 }))
        .await?;
    db.collection::<Document>("test-runs")
        .create_index(index(
            doc! { "orgId": 1, "values.project": 1, "createdAt": -1 },
        ))
        .await?;
    Ok(())
}

pub fn tests(records: &Records) -> Collection<Document> {
    records.db.collection(TESTS)
}

pub fn extra(records: &Records) -> Collection<Document> {
    records.db.collection(EXTRA)
}

/// What the rows of a run are filed under.
pub fn key(run: &RecordView) -> &str {
    run.source
        .as_deref()
        .and_then(|s| s.strip_prefix("ci:"))
        .unwrap_or("-")
}

/// A run as lists, comparisons and charts need it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Brief {
    pub id: String,
    pub title: String,
    pub project: String,
    pub kind: String,
    pub status: String,
    pub branch: String,
    pub commit: String,
    pub at: String,
    pub total: i64,
    pub failed: i64,
    pub pass_rate: Option<f64>,
    pub duration_ms: i64,
    pub line_coverage: Option<f64>,
    #[serde(skip)]
    pub key: String,
}

pub fn brief(r: &RecordView) -> Brief {
    let v = &r.values;
    Brief {
        id: r.id.clone(),
        title: text(v, "title").to_owned(),
        project: text(v, "project").to_owned(),
        kind: text(v, "kind").to_owned(),
        status: text(v, "status").to_owned(),
        branch: text(v, "branch").to_owned(),
        commit: text(v, "commit").to_owned(),
        at: r.created_at.clone(),
        total: int(v, "total"),
        failed: int(v, "failed"),
        pass_rate: float(v, "passRate"),
        duration_ms: int(v, "durationMs"),
        line_coverage: float(v, "lineCoverage"),
        key: key(r).to_owned(),
    }
}

/// Which runs to read; an empty part means any.
#[derive(Debug, Default, Clone)]
pub struct Pick {
    pub project: String,
    pub kind: String,
    pub branch: String,
}

impl Pick {
    fn filter(&self, org: &str) -> Document {
        let mut f = doc! { "orgId": org, "deletedAt": Bson::Null, "values.project": &self.project };
        if !self.kind.is_empty() {
            f.insert("values.kind", &self.kind);
        }
        if !self.branch.is_empty() {
            f.insert("values.branch", &self.branch);
        }
        f
    }
}

/// The newest runs of a pick, newest first.
pub async fn newest(
    records: &Records,
    org: &str,
    pick: &Pick,
    more: Document,
    limit: i64,
) -> ApiResult<Vec<RecordView>> {
    let mut filter = pick.filter(org);
    filter.extend(more);
    let docs: Vec<Document> = records
        .coll("test-runs")
        .find(filter)
        .sort(doc! { "createdAt": -1, "_id": 1 })
        .limit(limit)
        .await?
        .try_collect()
        .await?;
    Ok(docs.iter().map(RecordView::from_doc).collect())
}

/// The kinds and branches a project has runs of, for the filters of the pages.
pub async fn choices(records: &Records, org: &str, project: &str) -> ApiResult<Value> {
    let p = live(records, org, "projects", project).await?;
    let pick = Pick {
        project: project.to_owned(),
        ..Pick::default()
    };
    let names = |field: &'static str| {
        let filter = pick.filter(org);
        async move {
            let mut all: Vec<String> = records
                .coll("test-runs")
                .distinct(format!("values.{field}"), filter)
                .await?
                .iter()
                .filter_map(Bson::as_str)
                .filter(|s| !s.is_empty())
                .map(str::to_owned)
                .collect();
            all.sort();
            all.truncate(200);
            Ok::<_, ApiError>(all)
        }
    };
    Ok(
        json!({ "mainBranch": text(&p.values, "defaultBranch"), "branches": names("branch").await?, "kinds": names("kind").await? }),
    )
}

fn test_row(d: &Document) -> Value {
    let s = |k: &str| d.get_str(k).unwrap_or_default();
    let list = |k: &str| {
        d.get(k)
            .map_or(json!([]), |v| v.clone().into_relaxed_extjson())
    };
    json!({
        "steps": list("steps"), "links": list("links"),
        "key": s("key"), "name": s("name"), "suite": s("suite"), "file": s("file"), "status": s("status"),
        "durationMs": number(d.get("durationMs")), "message": s("message"), "details": s("details"),
        "flaky": d.get_bool("flaky").unwrap_or(false),
    })
}

/// One run: its record, figures, coverage by file and the run it is compared with.
pub async fn detail(records: &Records, org: &str, id: &str) -> ApiResult<Value> {
    let run = live(records, org, "test-runs", id).await?;
    let project = text(&run.values, "project").to_owned();
    let names = records
        .titles(org, "projects", std::slice::from_ref(&project))
        .await?;
    let more = extra(records)
        .find_one(doc! { "_id": key(&run), "orgId": org })
        .await?
        .unwrap_or_default();
    let previous = before(records, org, &run).await?;
    let get = |k: &str| {
        more.get(k)
            .map_or(Value::Null, |v| v.clone().into_relaxed_extjson())
    };
    Ok(json!({
        "run": run.json(),
        "projectName": names.get(&project).map(|(t, _)| t),
        "metrics": get("metrics"),
        "files": get("files"),
        "timelines": get("timelines"),
        "endpoints": get("endpoints"),
        "suites": suites(records, org, key(&run)).await?,
        "previous": previous.as_ref().map(brief),
    }))
}

/// The tests of a run by suite: how many, how many failed, how long; the failing and the biggest first.
async fn suites(records: &Records, org: &str, run: &str) -> ApiResult<Vec<Value>> {
    let count = |status: &str| doc! { "$sum": { "$cond": [{ "$eq": ["$status", status] }, 1, 0] } };
    let rows: Vec<Document> = tests(records)
        .aggregate([
            doc! { "$match": { "orgId": org, "run": run } },
            doc! { "$group": { "_id": "$suite", "total": { "$sum": 1 }, "failed": count(FAILED), "skipped": count(SKIPPED), "durationMs": { "$sum": "$durationMs" } } },
            doc! { "$sort": { "failed": -1, "total": -1, "_id": 1 } },
            doc! { "$limit": 500 },
        ])
        .await?
        .try_collect()
        .await?;
    Ok(rows
        .iter()
        .map(|d| {
            json!({ "suite": d.get_str("_id").unwrap_or_default(), "total": number(d.get("total")), "failed": number(d.get("failed")),
                "skipped": number(d.get("skipped")), "durationMs": number(d.get("durationMs")) })
        })
        .collect())
}

/// Which tests of a run to list.
#[derive(Debug, Default, Clone)]
pub struct TestQuery {
    /// failed, passed, skipped or flaky; empty for all.
    pub status: String,
    /// Words in the name, the suite or the message.
    pub q: String,
    pub suite: Option<String>,
    /// The slowest first; else the failed ones first, then by name.
    pub slowest: bool,
    pub page: u64,
}

/// A page of the tests of a run; a failing one says which bug it already has.
pub async fn page(records: &Records, org: &str, id: &str, q: &TestQuery) -> ApiResult<Value> {
    let run = live(records, org, "test-runs", id).await?;
    let mut filter = doc! { "orgId": org, "run": key(&run) };
    match q.status.as_str() {
        "" => {}
        "flaky" => {
            filter.insert("flaky", true);
        }
        s @ (FAILED | PASSED | SKIPPED) => {
            filter.insert("status", s);
        }
        _ => {
            return Err(ApiError::bad_request(
                "status is failed, passed, skipped or flaky.",
            ));
        }
    }
    if let Some(suite) = &q.suite {
        filter.insert("suite", suite);
    }
    let words = q.q.trim();
    if !words.is_empty() {
        let like = doc! { "$regex": escape(&words.chars().take(100).collect::<String>()), "$options": "i" };
        filter.insert(
            "$or",
            vec![
                doc! { "name": like.clone() },
                doc! { "suite": like.clone() },
                doc! { "message": like },
            ],
        );
    }
    let sort = if q.slowest {
        doc! { "durationMs": -1, "_id": 1 }
    } else {
        // "failed" sorts before "passed" and "skipped".
        doc! { "status": 1, "suite": 1, "name": 1, "_id": 1 }
    };
    let total = tests(records).count_documents(filter.clone()).await?;
    let at = q.page.clamp(1, 10_000) - 1;
    let docs: Vec<Document> = tests(records)
        .find(filter)
        .sort(sort)
        .skip(at * PAGE.unsigned_abs())
        .limit(PAGE)
        .await?
        .try_collect()
        .await?;
    let failing: Vec<&str> = docs
        .iter()
        .filter(|d| d.get_str("status") == Ok(FAILED))
        .filter_map(|d| d.get_str("key").ok())
        .collect();
    let bugs = crate::bugs::by_test(records, org, text(&run.values, "project"), &failing).await?;
    let items: Vec<Value> = docs
        .iter()
        .map(|d| {
            let mut row = test_row(d);
            row["bug"] = json!(d.get_str("key").ok().and_then(|k| bugs.get(k)));
            row
        })
        .collect();
    Ok(json!({ "items": items, "total": total, "page": at + 1, "pageSize": PAGE }))
}

/// A search text as a literal pattern.
fn escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        if !c.is_alphanumeric() && !c.is_whitespace() && c.is_ascii() {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

/// The run to compare with: the one before it on its branch, else the newest before it on the main branch.
pub async fn before(
    records: &Records,
    org: &str,
    run: &RecordView,
) -> ApiResult<Option<RecordView>> {
    let v = &run.values;
    let at =
        bson::DateTime::parse_rfc3339_str(&run.created_at).map_err(|e| ApiError::internal(&e))?;
    let earlier = doc! { "createdAt": { "$lt": at }, "_id": { "$ne": &run.id }, "values.total": { "$gt": 0 } };
    let mut pick = Pick {
        project: text(v, "project").to_owned(),
        kind: text(v, "kind").to_owned(),
        branch: text(v, "branch").to_owned(),
    };
    let found = newest(records, org, &pick, earlier.clone(), 1).await?;
    if let Some(r) = found.into_iter().next() {
        return Ok(Some(r));
    }
    let main = records
        .get(org, "projects", &pick.project)
        .await?
        .map(|p| text(&p.values, "defaultBranch").to_owned())
        .unwrap_or_default();
    if main.is_empty() || main == pick.branch {
        return Ok(None);
    }
    pick.branch = main;
    Ok(newest(records, org, &pick, earlier, 1)
        .await?
        .into_iter()
        .next())
}

/// One test of a run, as a comparison reads it.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Outcome {
    pub name: String,
    pub suite: String,
    pub status: String,
    pub duration_ms: i64,
    pub message: String,
}

pub async fn outcomes(
    records: &Records,
    org: &str,
    run: &str,
) -> ApiResult<BTreeMap<String, Outcome>> {
    let docs: Vec<Document> = tests(records)
        .find(doc! { "orgId": org, "run": run })
        .projection(
            doc! { "key": 1, "name": 1, "suite": 1, "status": 1, "durationMs": 1, "message": 1 },
        )
        .await?
        .try_collect()
        .await?;
    Ok(docs
        .iter()
        .map(|d| {
            let s = |k: &str| d.get_str(k).unwrap_or_default().to_owned();
            (
                s("key"),
                Outcome {
                    name: s("name"),
                    suite: s("suite"),
                    status: s("status"),
                    duration_ms: number(d.get("durationMs")),
                    message: s("message"),
                },
            )
        })
        .collect())
}

/// A list of a comparison: how many there are, and the first of them.
#[derive(Debug, Default, Serialize)]
pub struct Part {
    pub count: usize,
    pub items: Vec<Value>,
}

impl Part {
    fn add(&mut self, key: &str, now: &Outcome, was: Option<&Outcome>) {
        self.count += 1;
        if self.items.len() < COMPARED {
            self.items.push(json!({ "key": key, "name": now.name, "suite": now.suite, "message": now.message,
                "durationMs": now.duration_ms, "before": was.map(|w| json!({ "status": w.status, "durationMs": w.duration_ms })) }));
        }
    }
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diff {
    /// Fails now and did not before.
    pub new_failures: Part,
    pub still_failing: Part,
    /// Failed before and passes now.
    pub fixed: Part,
    pub added: Part,
    pub removed: Part,
    /// Takes at least half as long again, and a second more.
    pub slower: Part,
}

/// What changed from `base` to `head`.
pub fn diff(base: &BTreeMap<String, Outcome>, head: &BTreeMap<String, Outcome>) -> Diff {
    let mut out = Diff::default();
    let mut slower: Vec<(&String, &Outcome, &Outcome)> = Vec::new();
    for (key, now) in head {
        let was = base.get(key);
        let failed_before = was.is_some_and(|w| w.status == FAILED);
        if was.is_none() {
            out.added.add(key, now, None);
        }
        match (now.status.as_str(), failed_before) {
            (FAILED, true) => out.still_failing.add(key, now, was),
            (FAILED, false) => out.new_failures.add(key, now, was),
            (PASSED, true) => out.fixed.add(key, now, was),
            _ => {}
        }
        if let Some(w) = was
            && w.status == PASSED
            && now.status == PASSED
            && now.duration_ms - w.duration_ms >= 1000
            && now.duration_ms * 2 >= w.duration_ms * 3
        {
            slower.push((key, now, w));
        }
    }
    slower.sort_by_key(|(_, now, w)| w.duration_ms - now.duration_ms);
    for (key, now, w) in slower {
        out.slower.add(key, now, Some(w));
    }
    for (key, was) in base {
        if !head.contains_key(key) {
            out.removed.add(key, was, Some(was));
        }
    }
    out
}

/// A run beside another one: `with`, or by itself the run before it.
pub async fn compare(
    records: &Records,
    org: &str,
    id: &str,
    with: Option<&str>,
) -> ApiResult<Value> {
    let head = live(records, org, "test-runs", id).await?;
    let base = match with {
        Some(b) => {
            let b = live(records, org, "test-runs", b).await?;
            if text(&b.values, "project") != text(&head.values, "project")
                || text(&b.values, "kind") != text(&head.values, "kind")
            {
                return Err(ApiError::bad_request(
                    "Compare two runs of the same project and kind.",
                ));
            }
            Some(b)
        }
        None => before(records, org, &head).await?,
    };
    let Some(base) = base else {
        return Ok(json!({ "head": brief(&head), "base": null }));
    };
    let (b, h) = (
        outcomes(records, org, key(&base)).await?,
        outcomes(records, org, key(&head)).await?,
    );
    let delta = |k: &str| Some(round(float(&head.values, k)? - float(&base.values, k)?));
    let mut out = json!(diff(&b, &h));
    out["head"] = json!(brief(&head));
    out["base"] = json!(brief(&base));
    out["change"] = json!({ "total": delta("total"), "passRate": delta("passRate"), "durationMs": delta("durationMs"), "lineCoverage": delta("lineCoverage") });
    Ok(out)
}

/// One result of one test, oldest first in a history.
#[derive(Debug, Clone, PartialEq)]
pub struct Seen {
    /// The position of its run, 0 the oldest.
    pub order: usize,
    pub run: String,
    pub commit: String,
    pub status: String,
    pub flaky: bool,
}

/// Why a test counts as flaky, in numbers.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Flakiness {
    pub runs: usize,
    pub failed: usize,
    /// Passed only when it was tried again.
    pub retries: usize,
    /// Commits it both passed and failed on.
    pub mixed: usize,
    /// Times it went from passing to failing or back.
    pub flips: usize,
    /// Failures out of the runs it ran in, in percent.
    pub failure_rate: f64,
    pub last_status: String,
}

impl Flakiness {
    /// A test that broke once and was fixed goes there and back once: two flips on different commits. Three say it
    /// moves without anyone fixing it.
    pub fn is_flaky(&self) -> bool {
        self.retries > 0 || self.mixed > 0 || self.flips >= 3
    }

    fn rank(&self) -> usize {
        self.retries + self.mixed * 2 + self.flips
    }
}

/// How one test behaved, from its results oldest first.
pub fn flakiness(seen: &[Seen]) -> Flakiness {
    let ran: Vec<&Seen> = seen.iter().filter(|s| s.status != SKIPPED).collect();
    let mut by_commit: HashMap<&str, (bool, bool)> = HashMap::new();
    for s in ran.iter().filter(|s| !s.commit.is_empty()) {
        let e = by_commit.entry(&s.commit).or_default();
        if s.status == FAILED {
            e.1 = true;
        } else {
            e.0 = true;
        }
    }
    let failed = ran.iter().filter(|s| s.status == FAILED).count();
    #[allow(clippy::cast_precision_loss)]
    let failure_rate = if ran.is_empty() {
        0.0
    } else {
        round(failed as f64 * 100.0 / ran.len() as f64)
    };
    Flakiness {
        runs: ran.len(),
        failed,
        retries: ran.iter().filter(|s| s.flaky).count(),
        mixed: by_commit.values().filter(|(p, f)| *p && *f).count(),
        flips: ran
            .windows(2)
            .filter(|w| w[0].status != w[1].status)
            .count(),
        failure_rate,
        last_status: ran.last().map(|s| s.status.clone()).unwrap_or_default(),
    }
}

/// The tests that sometimes fail in the newest runs of a pick, the worst first.
pub async fn flaky(records: &Records, org: &str, pick: &Pick) -> ApiResult<Value> {
    live(records, org, "projects", &pick.project).await?;
    let mut runs = newest(
        records,
        org,
        pick,
        doc! { "values.total": { "$gt": 0 } },
        FLAKY_RUNS,
    )
    .await?;
    runs.reverse();
    let order: HashMap<&str, usize> = runs.iter().enumerate().map(|(i, r)| (key(r), i)).collect();
    let keys: Vec<&str> = runs.iter().map(key).collect();
    let suspects: Vec<Document> = tests(records)
        .aggregate([
            doc! { "$match": { "orgId": org, "run": { "$in": &keys }, "$or": [{ "status": FAILED }, { "flaky": true }] } },
            doc! { "$group": { "_id": "$key", "times": { "$sum": 1 } } },
            doc! { "$sort": { "times": -1, "_id": 1 } },
            doc! { "$limit": FLAKY_TESTS },
        ])
        .await?
        .try_collect()
        .await?;
    let suspects: Vec<&str> = suspects
        .iter()
        .filter_map(|d| d.get_str("_id").ok())
        .collect();
    let mut rows = tests(records)
        .find(doc! { "orgId": org, "projectId": &pick.project, "key": { "$in": &suspects }, "run": { "$in": &keys } })
        .projection(doc! { "key": 1, "name": 1, "suite": 1, "kind": 1, "run": 1, "commit": 1, "status": 1, "flaky": 1, "message": 1 })
        .await?;
    let mut by_test: HashMap<String, (Document, Vec<Seen>)> = HashMap::new();
    while let Some(d) = rows.try_next().await? {
        let s = |k: &str| d.get_str(k).unwrap_or_default().to_owned();
        let Some(order) = order.get(s("run").as_str()) else {
            continue;
        };
        let seen = Seen {
            order: *order,
            run: runs[*order].id.clone(),
            commit: s("commit"),
            status: s("status"),
            flaky: d.get_bool("flaky").unwrap_or(false),
        };
        let entry = by_test
            .entry(s("key"))
            .or_insert_with(|| (d.clone(), Vec::new()));
        if !s("message").is_empty() {
            entry.0 = d;
        }
        entry.1.push(seen);
    }
    let mut out: Vec<(usize, Value)> = by_test
        .into_iter()
        .filter_map(|(test, (d, mut seen))| {
            seen.sort_by_key(|s| s.order);
            let f = flakiness(&seen);
            f.is_flaky().then(|| {
                let recent: Vec<Value> = seen
                    .iter()
                    .rev()
                    .take(20)
                    .rev()
                    .map(|s| json!({ "run": s.run, "status": s.status, "flaky": s.flaky }))
                    .collect();
                let s = |k: &str| d.get_str(k).unwrap_or_default();
                let mut row = json!(f);
                row["key"] = json!(test);
                row["name"] = json!(s("name"));
                row["suite"] = json!(s("suite"));
                row["kind"] = json!(s("kind"));
                row["message"] = json!(s("message"));
                row["recent"] = json!(recent);
                (f.rank(), row)
            })
        })
        .collect();
    out.sort_by(|a, b| {
        b.0.cmp(&a.0)
            .then_with(|| a.1["name"].as_str().cmp(&b.1["name"].as_str()))
    });
    let items: Vec<Value> = out.into_iter().map(|(_, v)| v).collect();
    Ok(json!({ "runs": runs.len(), "items": items }))
}

/// The newest 50 results of one test, newest first.
pub async fn history(records: &Records, org: &str, project: &str, test: &str) -> ApiResult<Value> {
    let docs: Vec<Document> = tests(records)
        .find(doc! { "orgId": org, "projectId": project, "key": test })
        .sort(doc! { "at": -1 })
        .limit(50)
        .await?
        .try_collect()
        .await?;
    let Some(first) = docs.first() else {
        return Err(ApiError::not_found("No run has this test."));
    };
    let sources: Vec<String> = docs
        .iter()
        .filter_map(|d| d.get_str("run").ok())
        .map(|r| format!("ci:{r}"))
        .collect();
    let runs: Vec<Document> = records
        .coll("test-runs")
        .find(doc! { "orgId": org, "source": { "$in": &sources }, "deletedAt": Bson::Null })
        .await?
        .try_collect()
        .await?;
    let runs: HashMap<String, Brief> = runs
        .iter()
        .map(|d| {
            let b = brief(&RecordView::from_doc(d));
            (b.key.clone(), b)
        })
        .collect();
    let results: Vec<Value> = docs
        .iter()
        .filter_map(|d| {
            let run = runs.get(d.get_str("run").ok()?)?;
            let mut row = test_row(d);
            row["run"] = json!(run);
            row["at"] = json!(d.get_datetime("at").ok().map(|t| iso(*t)));
            Some(row)
        })
        .collect();
    let bugs = crate::bugs::by_test(records, org, project, &[test]).await?;
    let s = |k: &str| first.get_str(k).unwrap_or_default();
    Ok(
        json!({ "key": test, "name": s("name"), "suite": s("suite"), "file": s("file"), "results": results, "bug": bugs.get(test) }),
    )
}

/// The runs of the last `days`, oldest first (the newest 100 of them): pass rate, duration and coverage over time.
pub async fn trend(records: &Records, org: &str, pick: &Pick, days: i64) -> ApiResult<Vec<Brief>> {
    live(records, org, "projects", &pick.project).await?;
    let since = doc! { "createdAt": { "$gte": days_ago(days.clamp(1, 365)) } };
    let mut runs: Vec<Brief> = newest(records, org, pick, since, 100)
        .await?
        .iter()
        .map(brief)
        .collect();
    runs.reverse();
    Ok(runs)
}

/// Deletes a run with its tests and figures. Bugs it raised stay.
pub async fn remove(records: &Records, org: &str, id: &str, actor: &Actor) -> ApiResult<()> {
    let run = live(records, org, "test-runs", id).await?;
    records
        .set_deleted(org, "test-runs", id, true, None, actor)
        .await?;
    tests(records)
        .delete_many(doc! { "orgId": org, "run": key(&run) })
        .await?;
    extra(records)
        .delete_one(doc! { "_id": key(&run), "orgId": org })
        .await?;
    Ok(())
}

pub async fn remove_by(records: &Records, org: &str, who: &Who, id: &str) -> ApiResult<Value> {
    who.must_manage("delete a test run")?;
    remove(records, org, id, &who.actor()).await?;
    Ok(json!({ "deleted": true }))
}

/// Figures of a run as record values, from its stored tests.
pub async fn count(records: &Records, org: &str, run: &str) -> ApiResult<Values> {
    let rows: Vec<Document> = tests(records)
        .aggregate([
            doc! { "$match": { "orgId": org, "run": run } },
            doc! { "$group": { "_id": "$status", "n": { "$sum": 1 }, "flaky": { "$sum": { "$cond": ["$flaky", 1, 0] } } } },
        ])
        .await?
        .try_collect()
        .await?;
    let mut out = Values::new();
    let (mut total, mut flaky) = (0, 0);
    for status in [PASSED, FAILED, SKIPPED] {
        out.insert(status.to_owned(), json!(0));
    }
    for d in &rows {
        let n = number(d.get("n"));
        total += n;
        flaky += number(d.get("flaky"));
        out.insert(d.get_str("_id").unwrap_or_default().to_owned(), json!(n));
    }
    let checked = int(&out, PASSED) + int(&out, FAILED);
    #[allow(clippy::cast_precision_loss)]
    let rate = (checked > 0).then(|| round(int(&out, PASSED) as f64 * 100.0 / checked as f64));
    out.insert("total".into(), json!(total));
    out.insert("flaky".into(), json!(flaky));
    out.insert("passRate".into(), json!(rate));
    Ok(out)
}

/// The keys of the tests that failed in a run, by name.
pub async fn failures(records: &Records, org: &str, run: &str) -> ApiResult<Vec<Document>> {
    Ok(tests(records)
        .find(doc! { "orgId": org, "run": run, "status": FAILED })
        .sort(doc! { "suite": 1, "name": 1 })
        .limit(1000)
        .await?
        .try_collect()
        .await?)
}

/// The newest results of an automated test by its name (what a manual case names as its automation).
pub async fn by_name(
    records: &Records,
    org: &str,
    project: &str,
    name: &str,
) -> ApiResult<Option<Value>> {
    let found = tests(records)
        .find_one(doc! { "orgId": org, "projectId": project, "name": name })
        .sort(doc! { "at": -1 })
        .await?;
    Ok(found.map(|d| {
        let mut row = test_row(&d);
        row["at"] = json!(d.get_datetime("at").ok().map(|t| iso(*t)));
        row
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn o(name: &str, status: &str, ms: i64) -> (String, Outcome) {
        (
            name.to_owned(),
            Outcome {
                name: name.to_owned(),
                status: status.to_owned(),
                duration_ms: ms,
                ..Outcome::default()
            },
        )
    }

    #[test]
    fn a_comparison_sorts_every_change() {
        let base = BTreeMap::from([
            o("a", PASSED, 10),
            o("b", FAILED, 10),
            o("c", FAILED, 10),
            o("d", PASSED, 10),
            o("slow", PASSED, 2000),
            o("slower", PASSED, 100),
            o("steady", PASSED, 10_000),
        ]);
        let head = BTreeMap::from([
            o("a", FAILED, 10),
            o("b", FAILED, 10),
            o("c", PASSED, 10),
            o("new", FAILED, 10),
            o("slow", PASSED, 3000),
            o("slower", PASSED, 5000),
            o("steady", PASSED, 11_500),
        ]);
        let d = diff(&base, &head);
        let names = |p: &Part| {
            p.items
                .iter()
                .map(|i| i["name"].as_str().unwrap().to_owned())
                .collect::<Vec<_>>()
        };
        assert_eq!(names(&d.new_failures), ["a", "new"]);
        assert_eq!(names(&d.still_failing), ["b"]);
        assert_eq!(names(&d.fixed), ["c"]);
        assert_eq!(names(&d.added), ["new"]);
        assert_eq!(names(&d.removed), ["d"]);
        assert_eq!(names(&d.slower), ["slower", "slow"]);
        assert_eq!(d.slower.items[0]["before"]["durationMs"], 100);
    }

    fn seen(list: &[(&str, &str)]) -> Vec<Seen> {
        list.iter()
            .enumerate()
            .map(|(order, (commit, status))| Seen {
                order,
                run: String::new(),
                commit: (*commit).to_owned(),
                status: (*status).to_owned(),
                flaky: false,
            })
            .collect()
    }

    #[test]
    fn flaky_is_not_the_same_as_broken() {
        let broken = flakiness(&seen(&[("1", PASSED), ("2", FAILED), ("3", FAILED)]));
        assert!(!broken.is_flaky());
        assert_eq!(broken.last_status, FAILED);
        let fixed = flakiness(&seen(&[("1", PASSED), ("2", FAILED), ("3", PASSED)]));
        assert!(!fixed.is_flaky(), "broke once and was fixed");
        let mixed = flakiness(&seen(&[("1", PASSED), ("1", FAILED)]));
        assert!(mixed.is_flaky());
        assert_eq!(mixed.mixed, 1);
        let moving = flakiness(&seen(&[
            ("", PASSED),
            ("", FAILED),
            ("", SKIPPED),
            ("", PASSED),
            ("", FAILED),
        ]));
        assert_eq!((moving.flips, moving.runs, moving.mixed), (3, 4, 0));
        assert!(moving.is_flaky());
        assert!((moving.failure_rate - 50.0).abs() < 1e-9);
        let mut retried = seen(&[("1", PASSED)]);
        retried[0].flaky = true;
        assert!(flakiness(&retried).is_flaky());
        assert!(!flakiness(&[]).is_flaky());
    }

    #[test]
    fn a_search_is_text_not_a_pattern() {
        assert_eq!(escape("a.b (x) é"), "a\\.b \\(x\\) é");
    }
}
