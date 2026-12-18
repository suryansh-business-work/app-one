//! JUnit XML, the report nearly every test tool can write (Jest, Vitest, Playwright, pytest, Maven, Gradle, Go, .NET,
//! cargo-nextest, PHPUnit, …). Each tool bends the format a little, so this takes what they share: `testcase` elements,
//! `failure`, `error` and `skipped` inside them, and the retry elements of Surefire and Playwright.

use crate::report::{
    FAILED, MAX_DETAILS, MAX_MESSAGE, MAX_NAME, PASSED, Report, SKIPPED, TestCase, clean,
    clean_line, ms,
};
use crate::xml::{Event, Reader};

fn attr<'a>(attrs: &'a [(String, String)], name: &str) -> &'a str {
    attrs
        .iter()
        .find(|(k, _)| k == name)
        .map_or("", |(_, v)| v.as_str())
}

/// "1,234.5" seconds (some tools group thousands) as milliseconds.
fn seconds(text: &str) -> i64 {
    ms(text.replace(',', "").trim().parse::<f64>().unwrap_or(0.0) * 1000.0)
}

/// The problem element being read: its message, and the text inside it.
struct Problem {
    element: String,
    message: String,
    text: String,
}

#[derive(Default)]
struct Open {
    case: TestCase,
    failures: Vec<(String, String)>,
    retried: Option<String>,
    skipped: Option<String>,
}

impl Open {
    fn new(attrs: &[(String, String)], suite: &str) -> Self {
        let class = clean_line(attr(attrs, "classname"), MAX_NAME);
        let name = clean_line(attr(attrs, "name"), MAX_NAME);
        Self {
            case: TestCase {
                name: if name.is_empty() {
                    "(no name)".into()
                } else {
                    name
                },
                suite: if class.is_empty() {
                    suite.to_owned()
                } else {
                    class
                },
                file: clean_line(attr(attrs, "file"), MAX_NAME),
                status: PASSED,
                duration_ms: seconds(attr(attrs, "time")),
                ..TestCase::default()
            },
            ..Self::default()
        }
    }

    fn add(&mut self, p: Problem) {
        // Without a message of its own, the first line says what happened.
        let message = if p.message.trim().is_empty() {
            p.text.trim().lines().next().unwrap_or_default().to_owned()
        } else {
            p.message
        };
        match p.element.as_str() {
            "failure" | "error" => self.failures.push((message, p.text)),
            "skipped" => self.skipped = Some(message),
            // Tried again: the case itself says how it ended (rerun… stands beside a failure).
            _ => {
                self.retried.get_or_insert(message);
            }
        }
    }

    fn close(self) -> TestCase {
        let mut t = self.case;
        if let Some((message, _)) = self.failures.first() {
            t.status = FAILED;
            t.message = clean(message, MAX_MESSAGE);
            let details: Vec<&str> = self.failures.iter().map(|(_, d)| d.trim()).collect();
            t.details = clean(&details.join("\n\n"), MAX_DETAILS);
        } else if let Some(why) = self.skipped {
            t.status = SKIPPED;
            t.message = clean(&why, MAX_MESSAGE);
        } else if let Some(why) = self.retried {
            t.flaky = true;
            t.message = clean(&why, MAX_MESSAGE);
        }
        t
    }
}

const PROBLEMS: [&str; 7] = [
    "failure",
    "error",
    "skipped",
    "flakyFailure",
    "flakyError",
    "rerunFailure",
    "rerunError",
];

pub fn parse(text: &str) -> Result<Report, String> {
    let mut reader = Reader::new(text);
    let mut report = Report::default();
    let mut suites: Vec<String> = Vec::new();
    let mut case: Option<Open> = None;
    let mut problem: Option<Problem> = None;
    let mut seen_suite = false;
    while let Some(event) = reader.next()? {
        match event {
            Event::Start { name, attrs } if name == "testsuites" || name == "testsuite" => {
                if !seen_suite && !attr(&attrs, "time").is_empty() {
                    report.duration_ms = Some(seconds(attr(&attrs, "time")));
                }
                seen_suite = true;
                let at = attr(&attrs, "timestamp");
                if report.started_at.is_none() && !at.is_empty() {
                    report.started_at = Some(at.to_owned());
                }
                suites.push(clean_line(attr(&attrs, "name"), MAX_NAME));
            }
            Event::Start { name, attrs } if name == "testcase" && case.is_none() => {
                case = Some(Open::new(&attrs, suites.last().map_or("", String::as_str)));
            }
            Event::Start { name, attrs }
                if case.is_some() && problem.is_none() && PROBLEMS.contains(&name.as_str()) =>
            {
                let message = match attr(&attrs, "message") {
                    "" => attr(&attrs, "type"),
                    m => m,
                };
                problem = Some(Problem {
                    element: name,
                    message: message.to_owned(),
                    text: String::new(),
                });
            }
            Event::Start { .. } => {}
            Event::Text(t) => {
                if let Some(p) = &mut problem {
                    p.text.push_str(&t);
                }
            }
            Event::End { name } => {
                if problem.as_ref().is_some_and(|p| p.element == name) {
                    if let (Some(p), Some(open)) = (problem.take(), &mut case) {
                        open.add(p);
                    }
                } else if name == "testcase" {
                    report.tests.extend(case.take().map(Open::close));
                } else if name == "testsuite" || name == "testsuites" {
                    suites.pop();
                }
            }
        }
    }
    if !seen_suite {
        return Err("This XML is not a JUnit report: it has no testsuite.".into());
    }
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;

    const REPORT: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="vitest tests" tests="6" failures="2" time="1.5">
  <testsuite name="src/basket.test.ts" timestamp="2026-12-01T10:00:00.000Z" time="1.2">
    <properties><property name="a" value="b"/></properties>
    <testcase classname="src/basket.test.ts" name="basket &gt; adds" time="0.1204"/>
    <testcase classname="src/basket.test.ts" name="basket &gt; pays" time="1,000.5">
      <failure message="expected 2 to be 1" type="AssertionError">AssertionError: expected 2 to be 1
 at src/basket.test.ts:14:5</failure>
    </testcase>
    <testcase name="later" time="bad"><skipped/></testcase>
  </testsuite>
  <testsuite name="slow">
    <testcase name="retries"><flakyFailure message="timeout">x</flakyFailure><system-out>noise</system-out></testcase>
    <testcase name="breaks" file="a.py"><error><![CDATA[ValueError: no
trace]]></error><rerunFailure message="again"/></testcase>
    <testcase/>
  </testsuite>
</testsuites>"#;

    #[test]
    fn reads_what_the_tools_share() {
        let r = parse(REPORT).unwrap();
        assert_eq!(r.started_at.as_deref(), Some("2026-12-01T10:00:00.000Z"));
        assert_eq!(r.duration_ms, Some(1500));
        let t = &r.tests;
        assert_eq!(t.len(), 6);
        assert_eq!(
            (t[0].name.as_str(), t[0].status, t[0].duration_ms),
            ("basket > adds", PASSED, 120)
        );
        assert_eq!((t[1].status, t[1].duration_ms), (FAILED, 1_000_500));
        assert_eq!(t[1].message, "expected 2 to be 1");
        assert!(t[1].details.contains("basket.test.ts:14:5"));
        assert_eq!(
            (t[2].status, t[2].suite.as_str()),
            (SKIPPED, "src/basket.test.ts")
        );
        assert_eq!(
            (t[3].status, t[3].flaky, t[3].message.as_str()),
            (PASSED, true, "timeout")
        );
        assert_eq!(
            (t[4].status, t[4].message.as_str(), t[4].file.as_str()),
            (FAILED, "ValueError: no", "a.py")
        );
        assert_eq!(
            (t[5].name.as_str(), t[5].suite.as_str()),
            ("(no name)", "slow")
        );
    }

    #[test]
    fn a_single_testsuite_is_a_report_and_other_xml_is_not() {
        let r = parse(r#"<testsuite name="s" time="2"><testcase name="a"><failure type="T"/><failure message="two"/></testcase></testsuite>"#).unwrap();
        assert_eq!(r.duration_ms, Some(2000));
        assert_eq!(r.tests[0].message, "T");
        assert!(parse("<testsuite/>").unwrap().tests.is_empty());
        assert!(
            parse("<html><body/></html>")
                .unwrap_err()
                .contains("no testsuite")
        );
        assert!(parse("<!DOCTYPE x><testsuite/>").is_err());
    }
}
