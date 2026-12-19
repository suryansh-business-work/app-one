//! What a code scanner such as SonarQube found, as the CI sends it (`POST /ci/quality`): the gate, the counts and the
//! worst findings. The scanner's address and token stay in the CI; this portal never calls it.
//!
//! ```json
//! { "tool": "SonarQube", "gate": "OK", "bugs": 0, "vulnerabilities": 1, "hotspots": 2, "smells": 40,
//!   "duplicationPercent": 1.2, "coveragePercent": 88, "lines": 52000, "debtMinutes": 240,
//!   "issues": [{ "type": "bug", "severity": "major", "message": "…", "rule": "ts:S1", "file": "src/a.ts", "line": 3, "link": "https://…" }] }
//! ```

use crate::intake::About;
use crate::report::{clean, clean_line};
use crate::util::{days_ago, iso, live};
use futures::TryStreamExt;
use mongodb::bson::{Bson, DateTime, Document, doc};
use mongodb::{Collection, Database, IndexModel};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::Records;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;

const REPORTS: &str = "code_reports";
const MAX_ISSUES: usize = 200;
/// Reports one chart shows.
const CHARTED: i64 = 100;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct Issue {
    /// bug, vulnerability, hotspot, smell or the scanner's own word.
    #[serde(rename = "type")]
    pub kind: String,
    pub severity: String,
    pub message: String,
    pub rule: String,
    pub file: String,
    pub line: Option<u32>,
    pub link: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct Findings {
    #[serde(alias = "kind")]
    pub tool: String,
    /// Passed or failed in any of the words scanners use; left out when there is no gate.
    pub gate: String,
    pub bugs: Option<u32>,
    pub vulnerabilities: Option<u32>,
    pub hotspots: Option<u32>,
    pub smells: Option<u32>,
    pub duplication_percent: Option<f64>,
    pub coverage_percent: Option<f64>,
    pub lines: Option<u32>,
    /// The time the scanner thinks fixing every smell takes.
    pub debt_minutes: Option<u32>,
    pub issues: Vec<Issue>,
}

impl Findings {
    fn check(mut self) -> Result<Self, String> {
        self.tool = match clean_line(&self.tool, 60) {
            t if t.is_empty() || t.eq_ignore_ascii_case("sonar") => "SonarQube".into(),
            t => t,
        };
        self.gate = match self.gate.trim().to_ascii_lowercase().as_str() {
            "ok" | "passed" | "pass" | "success" => "passed",
            "error" | "failed" | "fail" | "failure" => "failed",
            "" | "none" => "",
            other => {
                return Err(format!(
                    "\"{}\" is not a gate. Use passed or failed.",
                    clean_line(other, 40)
                ));
            }
        }
        .into();
        for (name, v) in [
            ("duplicationPercent", self.duplication_percent),
            ("coveragePercent", self.coverage_percent),
        ] {
            if v.is_some_and(|v| !(0.0..=100.0).contains(&v)) {
                return Err(format!("{name} is a percentage from 0 to 100."));
            }
        }
        let counted = [
            self.bugs,
            self.vulnerabilities,
            self.hotspots,
            self.smells,
            self.lines,
        ];
        if self.gate.is_empty() && counted.iter().all(Option::is_none) {
            return Err("Send the gate, the counts or both.".into());
        }
        if self.issues.len() > MAX_ISSUES {
            return Err(format!(
                "Send at most {MAX_ISSUES} issues, the worst first."
            ));
        }
        for (i, x) in self.issues.iter_mut().enumerate() {
            x.kind = clean_line(&x.kind, 40)
                .to_ascii_lowercase()
                .replace('_', " ");
            x.severity = clean_line(&x.severity, 40).to_ascii_lowercase();
            x.message = clean(&x.message, 500);
            x.rule = clean_line(&x.rule, 120);
            x.file = clean_line(&x.file, 300);
            x.link = clean_line(&x.link, 2000);
            if x.message.is_empty() {
                return Err(format!("Issue {} has no message.", i + 1));
            }
            let web = x.link.starts_with("https://") || x.link.starts_with("http://");
            if !x.link.is_empty() && !web {
                return Err(format!(
                    "The link of issue {} does not start with https://.",
                    i + 1
                ));
            }
        }
        Ok(self)
    }
}

pub fn read(bytes: &[u8]) -> Result<Findings, String> {
    serde_json::from_slice::<Findings>(bytes)
        .map_err(|e| format!("This JSON is not a code report: {e}"))?
        .check()
}

pub async fn ensure_indexes(db: &Database) -> Result<(), mongodb::error::Error> {
    let by = IndexModel::builder()
        .keys(doc! { "orgId": 1, "projectId": 1, "at": -1 })
        .build();
    db.collection::<Document>(REPORTS).create_index(by).await?;
    Ok(())
}

fn reports(records: &Records) -> Collection<Document> {
    records.db.collection(REPORTS)
}

/// Keeps a report; one for the same run and tool takes the place of the one there. Whether it is new.
pub async fn store(
    records: &Records,
    (org, project): (&str, &str),
    key: &str,
    about: &About,
    f: &Findings,
) -> ApiResult<bool> {
    let id = format!("{key}:{}", f.tool.to_lowercase());
    let report = mongodb::bson::to_bson(f).map_err(|e| ApiError::internal(&e))?;
    let set = doc! { "$set": { "branch": &about.branch, "commit": &about.commit, "link": &about.link, "report": report },
    "$setOnInsert": { "orgId": org, "projectId": project, "at": DateTime::now() } };
    let done = reports(records)
        .update_one(doc! { "_id": id }, set)
        .upsert(true)
        .await?;
    Ok(done.upserted_id.is_some())
}

fn shown(d: &Document) -> Value {
    let s = |k: &str| d.get_str(k).unwrap_or_default();
    let mut v = d
        .get("report")
        .map_or(json!({}), |r| r.clone().into_relaxed_extjson());
    v["id"] = json!(s("_id"));
    v["project"] = json!(s("projectId"));
    v["branch"] = json!(s("branch"));
    v["commit"] = json!(s("commit"));
    v["link"] = json!(s("link"));
    v["at"] = json!(d.get_datetime("at").ok().map(|t| iso(*t)));
    v
}

/// The newest report of every tool of a project with its findings, and the counts of the ones before it.
pub async fn of_project(
    records: &Records,
    org: &str,
    project: &str,
    branch: &str,
) -> ApiResult<Value> {
    live(records, org, "projects", project).await?;
    let mine = doc! { "orgId": org, "projectId": project };
    let mut filter = mine.clone();
    if !branch.is_empty() {
        filter.insert("branch", branch);
    }
    let rows: Vec<Document> = reports(records)
        .find(filter)
        .sort(doc! { "at": -1, "_id": 1 })
        .limit(CHARTED)
        .await?
        .try_collect()
        .await?;
    let mut newest: Vec<Value> = Vec::new();
    let mut history: Vec<Value> = Vec::new();
    for d in &rows {
        let mut v = shown(d);
        if !newest.iter().any(|n| n["tool"] == v["tool"]) {
            newest.push(v.clone());
        }
        v["issues"] = json!([]);
        history.push(v);
    }
    history.reverse();
    let branches = reports(records).distinct("branch", mine).await?;
    let mut branches: Vec<&str> = branches
        .iter()
        .filter_map(Bson::as_str)
        .filter(|b| !b.is_empty())
        .collect();
    branches.sort_unstable();
    Ok(json!({ "newest": newest, "history": history, "branches": branches }))
}

/// The newest report of each project on `branch_of` it, without findings, by project.
pub async fn newest(
    records: &Records,
    org: &str,
    branch_of: &HashMap<String, String>,
) -> ApiResult<HashMap<String, Value>> {
    let any: Vec<Document> = branch_of
        .iter()
        .map(|(project, branch)| doc! { "projectId": project, "branch": branch })
        .collect();
    if any.is_empty() {
        return Ok(HashMap::new());
    }
    let rows: Vec<Document> = reports(records)
        .aggregate([
            doc! { "$match": { "orgId": org, "$or": any } },
            doc! { "$sort": { "at": -1 } },
            doc! { "$group": { "_id": "$projectId", "row": { "$first": "$$ROOT" } } },
        ])
        .await?
        .try_collect()
        .await?;
    Ok(rows
        .iter()
        .filter_map(|d| d.get_document("row").ok())
        .map(|d| {
            let mut v = shown(d);
            v["issues"] = json!([]);
            (d.get_str("projectId").unwrap_or_default().to_owned(), v)
        })
        .collect())
}

/// Deletes the reports older than `days`, but never the newest one of a project and tool.
pub async fn clean_up(records: &Records, org: &str, days: i64) -> ApiResult<()> {
    let newest: Vec<Document> = reports(records)
        .aggregate([
            doc! { "$match": { "orgId": org } },
            doc! { "$sort": { "at": -1 } },
            doc! { "$group": { "_id": { "project": "$projectId", "tool": "$report.tool" }, "id": { "$first": "$_id" } } },
        ])
        .await?
        .try_collect()
        .await?;
    let keep: Vec<&str> = newest.iter().filter_map(|d| d.get_str("id").ok()).collect();
    reports(records)
        .delete_many(
            doc! { "orgId": org, "at": { "$lt": days_ago(days) }, "_id": { "$nin": keep } },
        )
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_report_is_read_in_the_words_of_the_scanner() {
        let f = read(br#"{"kind":"sonar","gate":"OK","bugs":1,"issues":[{"type":"CODE_SMELL","severity":"MAJOR","message":" x "}]}"#).unwrap();
        assert_eq!(
            (f.tool.as_str(), f.gate.as_str(), f.bugs),
            ("SonarQube", "passed", Some(1))
        );
        assert_eq!(
            (f.issues[0].kind.as_str(), f.issues[0].severity.as_str()),
            ("code smell", "major")
        );
        let other = read(br#"{"tool":"Lint","gate":"NONE","smells":0}"#).unwrap();
        assert_eq!((other.tool.as_str(), other.gate.as_str()), ("Lint", ""));
    }

    #[test]
    fn a_wrong_report_says_why() {
        let many =
            json!({ "gate": "failed", "issues": vec![json!({ "message": "x" }); MAX_ISSUES + 1] });
        for (text, part) in [
            ("{", "not a code report"),
            ("{}", "gate, the counts"),
            (r#"{"gate":"maybe"}"#, "passed or failed"),
            (
                r#"{"gate":"ok","duplicationPercent":120}"#,
                "duplicationPercent",
            ),
            (r#"{"gate":"ok","issues":[{"rule":"x"}]}"#, "no message"),
            (
                r#"{"gate":"ok","issues":[{"message":"x","link":"javascript:1"}]}"#,
                "https://",
            ),
            (&many.to_string(), "at most 200"),
        ] {
            let e = read(text.as_bytes()).unwrap_err();
            assert!(e.contains(part), "{text}: {e}");
        }
    }
}
