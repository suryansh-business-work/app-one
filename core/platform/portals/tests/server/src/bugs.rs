//! Bugs from failed tests. The same failing automated test is one bug for as long as that bug is open: every later
//! run it fails in is counted on it, and a bug marked fixed opens again. A failed case of a manual run raises one bug
//! too. Other portals hear of every bug as this portal's record event (`tests.bugs.created`).

use crate::report::FAILED;
use crate::runs::{self, SEEN};
use crate::steps::{self, BLOCKED};
use crate::util::{Values, Who, change, field, int, is_duplicate, live, must_be_staff, now, text};
use futures::TryStreamExt;
use mongodb::bson::{Bson, DateTime, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::events::Envelope;
use portal_engine::records::{Actor, RecordView, Records};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::HashMap;

/// Bugs one run may raise by itself: when more fails, it is rarely that many different bugs.
const MAX_AUTO: usize = 20;
/// A bug in one of these is settled, so a new failure is a new bug.
const SETTLED: &str = "closed";

fn short(b: &RecordView) -> Value {
    json!({ "id": b.id, "title": text(&b.values, "title"), "status": text(&b.values, "status"), "severity": text(&b.values, "severity") })
}

/// The bug of each failing test that has one, unless it is closed; the newest first wins.
async fn open_for(
    records: &Records,
    org: &str,
    project: &str,
    keys: &[&str],
) -> ApiResult<HashMap<String, RecordView>> {
    if keys.is_empty() {
        return Ok(HashMap::new());
    }
    let docs: Vec<Document> = records
        .coll("bugs")
        .find(
            doc! { "orgId": org, "deletedAt": Bson::Null, "values.project": project,
            "values.testKey": { "$in": keys }, "values.status": { "$ne": SETTLED } },
        )
        .sort(doc! { "createdAt": 1 })
        .await?
        .try_collect()
        .await?;
    Ok(docs
        .iter()
        .map(RecordView::from_doc)
        .map(|b| (text(&b.values, "testKey").to_owned(), b))
        .collect())
}

pub async fn by_test(
    records: &Records,
    org: &str,
    project: &str,
    keys: &[&str],
) -> ApiResult<HashMap<String, Value>> {
    Ok(open_for(records, org, project, keys)
        .await?
        .into_iter()
        .map(|(k, b)| (k, short(&b)))
        .collect())
}

/// What a person adds when they raise a bug; empty parts are filled from the failure.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct NewBug {
    /// The failing test, when the bug comes from an automated run.
    pub test: String,
    pub title: String,
    /// low, medium (default), high or critical.
    pub severity: String,
    pub assignee: String,
    pub description: String,
}

impl NewBug {
    fn severity(&self) -> &str {
        if self.severity.is_empty() {
            "medium"
        } else {
            &self.severity
        }
    }
}

fn cut(s: &str, max: usize) -> String {
    crate::report::clean(s, max)
}

fn set(v: &mut Values, key: &str, value: &str) {
    if !value.is_empty() {
        v.insert(key.to_owned(), json!(value));
    }
}

/// The values of a bug for a failing test of `run`.
fn from_test(run: &RecordView, test: &Document, input: &NewBug) -> Values {
    let s = |k: &str| test.get_str(k).unwrap_or_default();
    let mut v = Map::new();
    let title = if input.title.trim().is_empty() {
        format!("{} fails", s("name"))
    } else {
        input.title.trim().to_owned()
    };
    let mut about: Vec<String> = Vec::new();
    if !input.description.trim().is_empty() {
        about.push(input.description.trim().to_owned());
    }
    for (label, value) in [
        ("Test", s("name")),
        ("Suite", s("suite")),
        ("Branch", text(&run.values, "branch")),
        ("Message", s("message")),
    ] {
        if !value.is_empty() {
            about.push(format!("{label}: {value}"));
        }
    }
    if !s("details").is_empty() {
        about.push(cut(s("details"), 3000));
    }
    set(&mut v, "title", &cut(&title, 180));
    set(&mut v, "project", text(&run.values, "project"));
    set(&mut v, "status", "open");
    set(&mut v, "severity", input.severity());
    set(&mut v, "assignee", &input.assignee);
    set(&mut v, "build", text(&run.values, "commit"));
    set(&mut v, "description", &cut(&about.join("\n"), 4500));
    set(&mut v, "link", text(&run.values, "link"));
    set(&mut v, "found", "automated");
    set(&mut v, "testRun", &run.id);
    set(&mut v, "testName", &cut(s("name"), 180));
    set(&mut v, "testKey", s("key"));
    v.insert("occurrences".into(), json!(1));
    set(&mut v, "lastSeenAt", &now());
    v
}

/// Notes that `bug` was seen in this run; false when it already was.
async fn first_time(records: &Records, org: &str, bug: &str, run: &str) -> ApiResult<bool> {
    let row = doc! { "_id": format!("{bug}:{run}"), "orgId": org, "at": DateTime::now() };
    match records
        .db
        .collection::<Document>(SEEN)
        .insert_one(row)
        .await
    {
        Ok(_) => Ok(true),
        Err(e) if is_duplicate(&e) => Ok(false),
        Err(e) => Err(e.into()),
    }
}

/// Raises a bug for a failing test of a run, or answers the one it has: `(bug, created)`.
pub async fn raise_for_test(
    records: &Records,
    org: &str,
    who: &Who,
    run_id: &str,
    input: &NewBug,
) -> ApiResult<(RecordView, bool)> {
    let run = live(records, org, "test-runs", run_id).await?;
    must_be_staff(records, org, &input.assignee).await?;
    let test = runs::tests(records)
        .find_one(doc! { "orgId": org, "run": runs::key(&run), "key": &input.test })
        .await?
        .ok_or_else(|| ApiError::not_found("This run does not have that test."))?;
    if test.get_str("status") != Ok(FAILED) {
        return Err(ApiError::bad_request(
            "This test did not fail, so there is no bug to raise.",
        ));
    }
    let project = text(&run.values, "project").to_owned();
    if let Some(b) = open_for(records, org, &project, &[&input.test])
        .await?
        .remove(&input.test)
    {
        return Ok((b, false));
    }
    let bug = records
        .create(
            org,
            "bugs",
            &from_test(&run, &test, input),
            None,
            &who.actor(),
        )
        .await?;
    first_time(records, org, &bug.id, runs::key(&run)).await?;
    Ok((bug, true))
}

/// After a run on the main branch: counts it on the bugs of its failing tests, opens the fixed ones again and, when
/// the organization wants that, raises bugs for the rest. How many were raised.
pub async fn after_run(
    records: &Records,
    org: &str,
    run: &RecordView,
    raise: bool,
    actor: &Actor,
) -> ApiResult<usize> {
    let key = runs::key(run);
    let failing = runs::failures(records, org, key).await?;
    let keys: Vec<&str> = failing
        .iter()
        .filter_map(|d| d.get_str("key").ok())
        .collect();
    let known = open_for(records, org, text(&run.values, "project"), &keys).await?;
    for b in known.values() {
        if text(&b.values, "status") == "not-a-bug" || !first_time(records, org, &b.id, key).await?
        {
            continue;
        }
        change(records, org, "bugs", &b.id, actor, |v| {
            let seen = int(v, "occurrences").max(1) + 1;
            v.insert("occurrences".into(), json!(seen));
            v.insert("lastSeenAt".into(), json!(now()));
            if text(v, "status") == "fixed" {
                v.insert("status".into(), json!("open"));
            }
        })
        .await?;
    }
    if !raise {
        return Ok(0);
    }
    // A run sent in parts raises at most that many in all.
    let already = records
        .coll("bugs")
        .count_documents(doc! { "orgId": org, "values.testRun": &run.id })
        .await?;
    let room = MAX_AUTO.saturating_sub(usize::try_from(already).unwrap_or(MAX_AUTO));
    let mut raised = 0;
    for test in failing
        .iter()
        .filter(|d| !known.contains_key(d.get_str("key").unwrap_or_default()))
        .take(room)
    {
        let values = from_test(run, test, &NewBug::default());
        let bug = records.create(org, "bugs", &values, None, actor).await?;
        first_time(records, org, &bug.id, key).await?;
        raised += 1;
    }
    Ok(raised)
}

/// Another portal asks for a bug about an error of an app (Tech's "Create a bug").
pub const REQUESTED: &str = "tech.bug-requests.created";

/// The project an app's bugs belong to: the one of that name, made when there is none.
async fn project_for(records: &Records, org: &str, app: &str, by: &Actor) -> ApiResult<String> {
    let all = records.all(org, "projects", &Map::new()).await?;
    let named = |p: &&RecordView| text(&p.values, "name").eq_ignore_ascii_case(app);
    if let Some(p) = all.iter().find(named) {
        return Ok(p.id.clone());
    }
    let mut v = Map::new();
    set(&mut v, "name", app);
    set(
        &mut v,
        "description",
        "Made for the errors of this app that became bugs.",
    );
    Ok(records.create(org, "projects", &v, None, by).await?.id)
}

/// A requested bug; while the same error has one that is not closed, it is counted there instead.
pub async fn requested(records: &Records, ev: &Envelope) -> ApiResult<()> {
    let (org, Some(v)) = (ev.org_id.as_str(), ev.data["values"].as_object()) else {
        return Ok(());
    };
    let by = Actor::person(&ev.actor);
    let app = match text(v, "app").trim() {
        "" => "Apps".to_owned(),
        app => cut(app, 180),
    };
    let project = project_for(records, org, &app, &by).await?;
    let key = format!("error:{}", cut(text(v, "fingerprint"), 180));
    if let Some(b) = open_for(records, org, &project, &[&key])
        .await?
        .remove(&key)
    {
        if first_time(records, org, &b.id, &ev.id).await? {
            change(records, org, "bugs", &b.id, &by, |v| {
                let seen = int(v, "occurrences").max(1) + 1;
                v.insert("occurrences".into(), json!(seen));
                v.insert("lastSeenAt".into(), json!(now()));
            })
            .await?;
        }
        return Ok(());
    }
    let mut about = vec![text(v, "description").to_owned()];
    for (label, field) in [
        ("Page", "page"),
        ("Component", "component"),
        ("Environment", "environment"),
        ("Asked for by", "reportedBy"),
    ] {
        if !text(v, field).is_empty() {
            about.push(format!("{label}: {}", text(v, field)));
        }
    }
    let severity = match text(v, "severity") {
        s @ ("low" | "medium" | "high" | "critical") => s,
        _ => "medium",
    };
    let mut bug = Map::new();
    set(&mut bug, "title", &cut(text(v, "title"), 180));
    set(&mut bug, "project", &project);
    set(&mut bug, "status", "open");
    set(&mut bug, "severity", severity);
    set(&mut bug, "build", &cut(text(v, "release"), 180));
    set(&mut bug, "description", &cut(about.join("\n").trim(), 4500));
    set(&mut bug, "found", "automated");
    set(&mut bug, "testKey", &key);
    bug.insert("occurrences".into(), json!(1));
    set(&mut bug, "lastSeenAt", &now());
    let made = records.create(org, "bugs", &bug, None, &by).await?;
    first_time(records, org, &made.id, &ev.id).await?;
    Ok(())
}

fn result_source(id: &str) -> String {
    format!("case-result:{id}")
}

/// The bugs raised from these case results, by result.
pub async fn by_result(
    records: &Records,
    org: &str,
    results: &[RecordView],
) -> ApiResult<HashMap<String, Value>> {
    let sources: Vec<String> = results.iter().map(|r| result_source(&r.id)).collect();
    let docs: Vec<Document> = records
        .coll("bugs")
        .find(doc! { "orgId": org, "source": { "$in": sources }, "deletedAt": Bson::Null })
        .await?
        .try_collect()
        .await?;
    Ok(docs
        .iter()
        .map(RecordView::from_doc)
        .filter_map(|b| {
            let id = b.source.as_deref()?.strip_prefix("case-result:")?;
            Some((id.to_owned(), short(&b)))
        })
        .collect())
}

/// Raises a bug for a failed or blocked case of a manual run, or answers the one it has: `(bug, created)`.
pub async fn raise_for_result(
    records: &Records,
    org: &str,
    who: &Who,
    result_id: &str,
    input: &NewBug,
) -> ApiResult<(RecordView, bool)> {
    let result = live(records, org, "case-results", result_id).await?;
    let r = &result.values;
    if ![steps::FAILED, BLOCKED].contains(&text(r, "status")) {
        return Err(ApiError::bad_request(
            "This case did not fail, so there is no bug to raise.",
        ));
    }
    if let Some(b) = records
        .find_by_source(org, "bugs", &result_source(result_id))
        .await?
    {
        return Ok((b, false));
    }
    must_be_staff(records, org, &input.assignee).await?;
    let run = live(records, org, "manual-runs", text(r, "run")).await?;
    let mut v = Map::new();
    let title = if input.title.trim().is_empty() {
        format!("{} fails", text(r, "title"))
    } else {
        input.title.trim().to_owned()
    };
    let mut about: Vec<String> = Vec::new();
    for s in [input.description.trim(), text(r, "note").trim()] {
        if !s.is_empty() {
            about.push(s.to_owned());
        }
    }
    let list = steps::parse(text(r, "steps"));
    let marks = steps::parse_marks(text(r, "marks"), list.len());
    if !list.is_empty() {
        about.push("Steps:".into());
    }
    for (i, (s, m)) in list.iter().zip(&marks).enumerate() {
        let expected = if s.expected.is_empty() {
            String::new()
        } else {
            format!(" (expected: {})", s.expected)
        };
        let result = match (m.status.as_str(), m.note.as_str()) {
            ("", "") => String::new(),
            ("", note) => format!(" - {note}"),
            (status, "") => format!(" - {status}"),
            (status, note) => format!(" - {status}: {note}"),
        };
        about.push(format!("{}. {}{expected}{result}", i + 1, s.action));
    }
    set(&mut v, "title", &cut(&title, 180));
    set(&mut v, "project", text(&run.values, "project"));
    set(&mut v, "status", "open");
    set(&mut v, "severity", input.severity());
    set(&mut v, "assignee", &input.assignee);
    set(&mut v, "environment", text(&run.values, "environment"));
    set(&mut v, "build", text(&run.values, "build"));
    set(&mut v, "description", &cut(&about.join("\n"), 4500));
    set(&mut v, "found", "manual-run");
    set(&mut v, "case", text(r, "case"));
    v.insert("occurrences".into(), json!(1));
    set(&mut v, "lastSeenAt", &now());
    let bug = records
        .create(
            org,
            "bugs",
            &v,
            Some(result_source(result_id)),
            &who.actor(),
        )
        .await?;
    Ok((bug, true))
}

/// The open bugs of a project by severity.
pub async fn open_by_severity(
    records: &Records,
    org: &str,
    project: &str,
) -> ApiResult<HashMap<String, i64>> {
    let rows: Vec<Document> = records
        .coll("bugs")
        .aggregate([
            doc! { "$match": { "orgId": org, "deletedAt": Bson::Null, "values.project": project, "values.status": { "$in": ["open", "in-progress"] } } },
            doc! { "$group": { "_id": "$values.severity", "n": { "$sum": 1 } } },
        ])
        .await?
        .try_collect()
        .await?;
    Ok(rows
        .iter()
        .map(|d| {
            (
                d.get_str("_id").unwrap_or_default().to_owned(),
                crate::util::number(d.get("n")),
            )
        })
        .collect())
}

/// A bug people write by hand may not claim what the portal fills in; an edit keeps it as it was.
pub fn protect(values: &mut Values, current: Option<&Values>) {
    for key in [
        "found",
        "testRun",
        "testName",
        "testKey",
        "occurrences",
        "lastSeenAt",
    ] {
        match current.and_then(|c| c.get(key)) {
            Some(v) => {
                values.insert(key.to_owned(), v.clone());
            }
            None => {
                values.remove(key);
            }
        }
    }
    if current.is_none() {
        values.insert("found".into(), json!("person"));
        values.insert("occurrences".into(), json!(1));
        values.insert("lastSeenAt".into(), json!(now()));
    }
}

/// The severity a raised bug may have, said by name when it is wrong.
pub fn check_severity(records: &Records, org: &str, severity: &str) -> ApiResult<()> {
    if severity.is_empty()
        || records
            .choices(org, "bugs", "severity")
            .iter()
            .any(|(v, _)| v == severity)
    {
        Ok(())
    } else {
        Err(field("severity", "Choose low, medium, high or critical."))
    }
}
