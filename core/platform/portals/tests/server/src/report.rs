//! What one upload from CI says, whatever its format: the tests, and for a run without single tests (a load test) its
//! own figures. Also the portal's own JSON shape:
//!
//! ```json
//! { "tests": [{ "name": "adds to the basket", "suite": "basket.spec.ts", "status": "failed", "durationMs": 120,
//!               "message": "expected 2, got 1", "details": "at basket.spec.ts:14",
//!               "steps": [{ "name": "Open the basket", "status": "passed" }], "links": [{ "label": "Video", "url": "https://…" }] }],
//!   "metrics": { "p95Ms": 320, "errorRatePercent": 0.4 }, "status": "passed", "startedAt": "2026-01-31T10:00:00Z" }
//! ```
//!
//! A load test adds `timeline` and `endpoints` (`load`).

use crate::load::{self, Endpoint, Timeline};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap};

/// Tests in one upload.
pub const MAX_TESTS: usize = 10_000;
pub const MAX_NAME: usize = 300;
pub const MAX_MESSAGE: usize = 1_000;
pub const MAX_DETAILS: usize = 8_000;
pub const MAX_METRICS: usize = 30;
const MAX_STEPS: usize = 100;
const MAX_LINKS: usize = 10;

pub const PASSED: &str = "passed";
pub const FAILED: &str = "failed";
pub const SKIPPED: &str = "skipped";

#[derive(Debug, Clone, Default, PartialEq)]
pub struct TestCase {
    /// How the same test is recognised in every run of its kind ([`key_of`]); filled by [`Report::finish`].
    pub key: String,
    pub name: String,
    pub suite: String,
    pub file: String,
    pub status: &'static str,
    pub duration_ms: i64,
    pub message: String,
    pub details: String,
    /// It failed first and passed when it was tried again.
    pub flaky: bool,
    pub steps: Vec<Step>,
    pub links: Vec<Link>,
}

/// One thing a test does, in the words of its writer.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Step {
    pub name: String,
    #[serde(default)]
    pub status: String,
}

/// Where the CI keeps more of a test: its video, a screenshot of the failure, a trace.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Link {
    #[serde(default)]
    pub label: String,
    pub url: String,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Report {
    pub tests: Vec<TestCase>,
    pub started_at: Option<String>,
    pub duration_ms: Option<i64>,
    pub metrics: BTreeMap<String, f64>,
    pub timeline: Option<Timeline>,
    pub endpoints: Vec<Endpoint>,
    /// What the sender says about the whole run, for a run without single tests.
    pub status: Option<&'static str>,
}

/// Text for a page: no colour codes or control characters, at most `max` characters.
pub fn clean(text: &str, max: usize) -> String {
    let mut out = String::new();
    let mut chars = text.trim().chars().peekable();
    let mut count = 0;
    while let Some(c) = chars.next() {
        if c == '\u{1b}' {
            // ESC [ … letter: a terminal colour or cursor move.
            if chars.peek() == Some(&'[') {
                chars.next();
                for c in chars.by_ref() {
                    if c.is_ascii_alphabetic() {
                        break;
                    }
                }
            }
            continue;
        }
        if c.is_control() && c != '\n' && c != '\t' {
            continue;
        }
        if count == max {
            out.push('…');
            break;
        }
        out.push(c);
        count += 1;
    }
    out
}

/// One line of cleaned text.
pub fn clean_line(text: &str, max: usize) -> String {
    clean(&text.split_whitespace().collect::<Vec<_>>().join(" "), max)
}

/// The stable code of a test of `kind`.
pub fn key_of(kind: &str, suite: &str, name: &str) -> String {
    let mut h = Sha256::new();
    for part in [kind, suite, name] {
        h.update(part.as_bytes());
        h.update([0]);
    }
    hex::encode(h.finalize())[..24].to_owned()
}

impl Report {
    /// Checks the size and gives every test its key. A test that appears twice in one report (a table of examples
    /// with one name) counts twice, the second as "name (2)": a failure is never hidden behind a pass.
    pub fn finish(mut self, kind: &str) -> Result<Self, String> {
        if self.tests.len() > MAX_TESTS {
            return Err(format!(
                "This report has {} tests. Send at most {MAX_TESTS} in one part; split it with part=.",
                self.tests.len()
            ));
        }
        let mut seen: HashMap<(String, String), usize> = HashMap::new();
        for t in &mut self.tests {
            let n = seen.entry((t.suite.clone(), t.name.clone())).or_insert(0);
            *n += 1;
            if *n > 1 {
                t.name = format!("{} ({n})", t.name);
            }
            t.key = key_of(kind, &t.suite, &t.name);
        }
        Ok(self)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct JsonTest {
    name: String,
    #[serde(default)]
    suite: String,
    #[serde(default)]
    file: String,
    status: String,
    #[serde(default)]
    duration_ms: f64,
    #[serde(default)]
    message: String,
    #[serde(default)]
    details: String,
    #[serde(default)]
    flaky: bool,
    #[serde(default)]
    steps: Vec<Step>,
    #[serde(default)]
    links: Vec<Link>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct JsonReport {
    #[serde(default)]
    tests: Vec<JsonTest>,
    #[serde(default)]
    metrics: BTreeMap<String, f64>,
    #[serde(default)]
    timeline: Option<Timeline>,
    #[serde(default)]
    endpoints: Vec<Endpoint>,
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    started_at: Option<String>,
    #[serde(default)]
    duration_ms: Option<f64>,
}

/// A duration in whole milliseconds; a negative or impossible one is 0.
#[allow(clippy::cast_possible_truncation)]
pub fn ms(v: f64) -> i64 {
    if v.is_finite() && v > 0.0 {
        v.min(1e12).round() as i64
    } else {
        0
    }
}

fn status_of(s: &str) -> Option<&'static str> {
    match s.trim().to_ascii_lowercase().as_str() {
        "passed" | "pass" | "ok" | "success" => Some(PASSED),
        "failed" | "fail" | "error" | "broken" | "timedout" | "timed-out" => Some(FAILED),
        "skipped" | "skip" | "pending" | "todo" | "disabled" => Some(SKIPPED),
        _ => None,
    }
}

fn steps_of(test: &str, steps: Vec<Step>) -> Result<Vec<Step>, String> {
    if steps.len() > MAX_STEPS {
        return Err(format!("\"{test}\" has more than {MAX_STEPS} steps."));
    }
    steps
        .into_iter()
        .map(|s| {
            let status = match s.status.as_str() {
                "" => "",
                said => status_of(said).ok_or_else(|| {
                    format!(
                        "A step of \"{test}\" has a status that is not passed, failed or skipped."
                    )
                })?,
            };
            Ok(Step {
                name: clean_line(&s.name, MAX_NAME),
                status: status.to_owned(),
            })
        })
        .filter(|s| !matches!(s, Ok(s) if s.name.is_empty()))
        .collect()
}

fn links_of(test: &str, links: Vec<Link>) -> Result<Vec<Link>, String> {
    if links.len() > MAX_LINKS {
        return Err(format!("\"{test}\" has more than {MAX_LINKS} links."));
    }
    links
        .into_iter()
        .map(|l| {
            let url = clean_line(&l.url, 2000);
            if !(url.starts_with("https://") || url.starts_with("http://")) {
                return Err(format!(
                    "A link of \"{test}\" does not start with https://."
                ));
            }
            let label = match clean_line(&l.label, 60) {
                empty if empty.is_empty() => "Open".to_owned(),
                label => label,
            };
            Ok(Link { label, url })
        })
        .collect()
}

/// The figures of a run, under names the database can keep.
fn metrics_of(raw: BTreeMap<String, f64>) -> Result<BTreeMap<String, f64>, String> {
    if raw.len() > MAX_METRICS {
        return Err(format!("Send at most {MAX_METRICS} metrics."));
    }
    raw.into_iter()
        .map(|(name, v)| {
            let name = clean_line(&name, 60);
            // MongoDB keys hold no dots or dollar signs.
            if name.is_empty() || name.contains(['.', '$']) {
                return Err("A metric needs a name without dots, such as p95Ms.".into());
            }
            Ok((name, v))
        })
        .collect()
}

pub fn from_json(text: &str) -> Result<Report, String> {
    let raw: JsonReport =
        serde_json::from_str(text).map_err(|e| format!("This JSON is not a test report: {e}"))?;
    let measured = raw.timeline.is_some() || !raw.endpoints.is_empty();
    if raw.tests.is_empty() && raw.metrics.is_empty() && !measured {
        return Err("Send tests, metrics or both.".into());
    }
    let metrics = metrics_of(raw.metrics)?;
    let timeline = raw.timeline.map(Timeline::check).transpose()?;
    let endpoints = load::check_endpoints(raw.endpoints)?;
    let status = match raw.status.as_deref() {
        None => None,
        Some(s) => Some(
            status_of(s)
                .filter(|s| *s != SKIPPED)
                .ok_or("The run's status is passed or failed.")?,
        ),
    };
    let mut tests = Vec::with_capacity(raw.tests.len());
    for (i, t) in raw.tests.into_iter().enumerate() {
        let name = clean_line(&t.name, MAX_NAME);
        if name.is_empty() {
            return Err(format!("Test {} has no name.", i + 1));
        }
        let status = status_of(&t.status).ok_or_else(|| {
            format!(
                "\"{name}\" has the status \"{}\". Use passed, failed or skipped.",
                clean_line(&t.status, 40)
            )
        })?;
        tests.push(TestCase {
            key: String::new(),
            suite: clean_line(&t.suite, MAX_NAME),
            file: clean_line(&t.file, MAX_NAME),
            status,
            duration_ms: ms(t.duration_ms),
            message: if status == PASSED && !t.flaky {
                String::new()
            } else {
                clean(&t.message, MAX_MESSAGE)
            },
            details: if status == FAILED {
                clean(&t.details, MAX_DETAILS)
            } else {
                String::new()
            },
            flaky: t.flaky && status == PASSED,
            steps: steps_of(&name, t.steps)?,
            links: links_of(&name, t.links)?,
            name,
        });
    }
    Ok(Report {
        tests,
        started_at: raw.started_at,
        duration_ms: raw.duration_ms.map(ms),
        metrics,
        timeline,
        endpoints,
        status,
    })
}

/// A report in any format this portal reads.
pub fn read(bytes: &[u8]) -> Result<Report, String> {
    let text = std::str::from_utf8(bytes).map_err(|_| "The report is not UTF-8 text.")?;
    let text = text.trim_start_matches('\u{feff}').trim_start();
    match text.chars().next() {
        Some('<') => crate::junit::parse(text),
        Some('{') => from_json(text),
        None => Err("The report is empty.".into()),
        Some(_) => Err("Send JUnit XML or the JSON shape.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_loses_colours_and_control_characters_and_is_cut() {
        assert_eq!(
            clean("\u{1b}[31mred\u{1b}[0m\u{0}\r\n  ok\u{1b}x", 50),
            "red\n  okx"
        );
        assert_eq!(clean("abcdef", 3), "abc…");
        assert_eq!(clean("abc", 3), "abc");
        assert_eq!(clean_line(" a\n  b ", 9), "a b");
    }

    #[test]
    fn a_key_depends_on_kind_suite_and_name() {
        let k = key_of("unit", "a", "b");
        assert_eq!(k.len(), 24);
        assert_eq!(k, key_of("unit", "a", "b"));
        assert_ne!(k, key_of("e2e", "a", "b"));
        assert_ne!(key_of("unit", "ab", "c"), key_of("unit", "a", "bc"));
    }

    #[test]
    fn a_name_used_twice_counts_twice() {
        let t = |status| TestCase {
            name: "adds".into(),
            suite: "s".into(),
            status,
            ..TestCase::default()
        };
        let r = Report {
            tests: vec![t(PASSED), t(FAILED), t(PASSED)],
            ..Report::default()
        }
        .finish("unit")
        .unwrap();
        let names: Vec<&str> = r.tests.iter().map(|t| t.name.as_str()).collect();
        assert_eq!(names, ["adds", "adds (2)", "adds (3)"]);
        assert_ne!(r.tests[0].key, r.tests[1].key);
        let many = Report {
            tests: vec![t(PASSED); MAX_TESTS + 1],
            ..Report::default()
        };
        assert!(many.finish("unit").unwrap_err().contains("at most 10000"));
    }

    #[test]
    fn reads_the_json_shape() {
        let r = read(
            br#" {"tests":[
                {"name":"a","status":"PASS","durationMs":12.4,"message":"kept only when it says something"},
                {"name":"b","suite":"s","file":"f.ts","status":"error","message":"boom","details":"at f.ts:1","flaky":true},
                {"name":"c","status":"skipped","message":"later"},
                {"name":"d","status":"ok","flaky":true,"message":"first try"}
            ],"metrics":{"p95Ms":320},"status":"failed","startedAt":"2026-01-01T00:00:00Z","durationMs":-5}"#,
        )
        .unwrap();
        let t = &r.tests;
        assert_eq!(t.len(), 4);
        assert_eq!(
            (t[0].status, t[0].duration_ms, t[0].message.as_str()),
            (PASSED, 12, "")
        );
        assert_eq!(
            (t[1].status, t[1].details.as_str(), t[1].flaky),
            (FAILED, "at f.ts:1", false)
        );
        assert_eq!(t[2].message, "later");
        assert!(t[3].flaky);
        assert!((r.metrics["p95Ms"] - 320.0).abs() < 1e-9);
        assert_eq!((r.status, r.duration_ms), (Some(FAILED), Some(0)));
    }

    #[test]
    fn a_test_brings_its_steps_and_links() {
        let r = read(br#"{"tests":[{"name":"pays","status":"failed","steps":[{"name":"Open","status":"ok"},{"name":" "},{"name":"Pay","status":"failed"}],
            "links":[{"label":"Video","url":"https://ci.example/v.webm"},{"url":"https://ci.example/t"}]}],
            "timeline":{"seconds":[0,5],"series":{"users":[1,2]}},"endpoints":[{"name":"GET /a","count":2,"errors":1,"p95Ms":9}]}"#)
        .unwrap();
        let t = &r.tests[0];
        let steps: Vec<_> = t
            .steps
            .iter()
            .map(|s| (s.name.as_str(), s.status.as_str()))
            .collect();
        assert_eq!(steps, [("Open", PASSED), ("Pay", FAILED)]);
        let links: Vec<_> = t.links.iter().map(|l| l.label.as_str()).collect();
        assert_eq!(links, ["Video", "Open"]);
        assert!(r.timeline.is_some() && r.endpoints.len() == 1);
        let step = serde_json::json!({ "name": "x" });
        let link = serde_json::json!({ "url": "https://ci.example" });
        for (field, one, n) in [
            ("steps", step, MAX_STEPS + 1),
            ("links", link, MAX_LINKS + 1),
        ] {
            let mut t = serde_json::json!({ "name": "a", "status": "ok" });
            t[field] = serde_json::json!(vec![one; n]);
            let e = from_json(&serde_json::json!({ "tests": [t] }).to_string()).unwrap_err();
            assert!(e.contains("more than"), "{e}");
        }
    }

    #[test]
    fn bad_json_says_why() {
        for (text, part) in [
            ("", "empty"),
            ("hello", "JUnit XML or"),
            ("{", "not a test report"),
            ("{}", "Send tests"),
            (
                r#"{"tests":[{"name":" ","status":"passed"}]}"#,
                "Test 1 has no name",
            ),
            (
                r#"{"tests":[{"name":"a","status":"maybe"}]}"#,
                "passed, failed or skipped",
            ),
            (
                r#"{"metrics":{"a":1},"status":"skipped"}"#,
                "passed or failed",
            ),
            (r#"{"metrics":{"a.b":1}}"#, "without dots"),
            (
                r#"{"tests":[{"name":"a","status":"ok","steps":[{"name":"x","status":"odd"}]}]}"#,
                "A step of",
            ),
            (
                r#"{"tests":[{"name":"a","status":"ok","links":[{"url":"file:///x"}]}]}"#,
                "https://",
            ),
            (r#"{"tests":[],"extra":1}"#, "unknown field"),
        ] {
            let e = read(text.as_bytes()).unwrap_err();
            assert!(e.contains(part), "{text}: {e}");
        }
        let many: BTreeMap<String, f64> =
            (0..=MAX_METRICS).map(|i| (format!("m{i}"), 1.0)).collect();
        let text = serde_json::json!({ "metrics": many }).to_string();
        assert!(from_json(&text).unwrap_err().contains("at most 30"));
        assert!(read(&[0xff, 0xfe, 0x00]).unwrap_err().contains("UTF-8"));
    }
}
