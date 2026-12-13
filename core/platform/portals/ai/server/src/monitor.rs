//! Upload monitoring: reading the model's verdict on an uploaded image, what happens to the upload because of it,
//! and the notice people see about it.

use serde::Serialize;
use serde_json::{Map, Value};

pub const SUMMARY_MAX: usize = 1000;
pub const CHIP_MAX: usize = 80;
pub const TITLE_MAX: usize = 160;
pub const INTRO_MAX: usize = 1000;
pub const POINTS_MAX: usize = 12;
pub const POINT_MAX: usize = 300;
pub const FOOTNOTE_MAX: usize = 500;
pub const DISMISS_MAX: usize = 60;
pub const IMAGE_PROMPT_MIN: usize = 20;
pub const IMAGE_PROMPT_MAX: usize = 20_000;

/// What the check does to an upload at each risk: low risk goes through, medium and high risk wait for a person.
pub fn action_for(risk: &str) -> &'static str {
    match risk {
        "low" => "allowed",
        "medium" | "high" => "flagged",
        _ => "none",
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Verdict {
    pub risk: String,
    pub summary: String,
}

/// The model's answer, which must be JSON `{ "risk": "low" | "medium" | "high", "summary": "…" }`, possibly wrapped
/// in a code fence. Anything else is not a verdict: the check fails rather than guessing a risk.
pub fn parse_verdict(content: &str) -> Option<Verdict> {
    let t = content.trim();
    let t = t
        .strip_prefix("```json")
        .or_else(|| t.strip_prefix("```"))
        .and_then(|r| r.strip_suffix("```"))
        .unwrap_or(t)
        .trim();
    let v: Value = serde_json::from_str(t).ok()?;
    let risk = v.get("risk")?.as_str()?.trim().to_lowercase();
    if !["low", "medium", "high"].contains(&risk.as_str()) {
        return None;
    }
    let summary: String = v
        .get("summary")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .trim()
        .chars()
        .take(SUMMARY_MAX)
        .collect();
    Some(Verdict { risk, summary })
}

fn too_long(e: &mut Map<String, Value>, v: &Map<String, Value>, key: &str, max: usize) {
    let n = v
        .get(key)
        .and_then(Value::as_str)
        .map_or(0, |s| s.trim().chars().count());
    if n > max {
        e.insert(key.into(), format!("Use {max} characters at most.").into());
    }
}

/// The field errors of the monitoring notice and image prompt; empty when they may be saved.
pub fn check_settings(v: &Map<String, Value>) -> Map<String, Value> {
    let mut e = Map::new();
    too_long(&mut e, v, "chipLabel", CHIP_MAX);
    too_long(&mut e, v, "dialogTitle", TITLE_MAX);
    too_long(&mut e, v, "dialogIntro", INTRO_MAX);
    too_long(&mut e, v, "dialogFootnote", FOOTNOTE_MAX);
    too_long(&mut e, v, "dismissLabel", DISMISS_MAX);
    if let Some(points) = v.get("dialogPoints").and_then(Value::as_str) {
        let lines: Vec<&str> = points
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .collect();
        if lines.len() > POINTS_MAX {
            e.insert(
                "dialogPoints".into(),
                format!("Use {POINTS_MAX} points at most.").into(),
            );
        } else if lines.iter().any(|l| l.chars().count() > POINT_MAX) {
            e.insert(
                "dialogPoints".into(),
                format!("Keep each point to {POINT_MAX} characters.").into(),
            );
        }
    }
    if let Some(prompt) = v.get("imagePromptText").and_then(Value::as_str) {
        let n = prompt.trim().chars().count();
        if n == 0 {
            e.insert(
                "imagePromptText".into(),
                "Write the prompt the image check uses.".into(),
            );
        } else if n < IMAGE_PROMPT_MIN {
            e.insert(
                "imagePromptText".into(),
                format!("Use at least {IMAGE_PROMPT_MIN} characters.").into(),
            );
        } else if n > IMAGE_PROMPT_MAX {
            e.insert(
                "imagePromptText".into(),
                format!("Use {IMAGE_PROMPT_MAX} characters at most.").into(),
            );
        }
    }
    e
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn lets_low_risk_through_and_holds_the_rest_for_a_person() {
        assert_eq!(action_for("low"), "allowed");
        assert_eq!(action_for("medium"), "flagged");
        assert_eq!(action_for("high"), "flagged");
        assert_eq!(action_for("pending"), "none");
    }

    #[test]
    fn reads_only_a_strict_verdict() {
        assert_eq!(
            parse_verdict(r#"{"risk":"HIGH","summary":" a weapon "}"#),
            Some(Verdict {
                risk: "high".into(),
                summary: "a weapon".into()
            })
        );
        assert_eq!(
            parse_verdict("```json\n{\"risk\":\"low\"}\n```")
                .unwrap()
                .summary,
            ""
        );
        assert_eq!(parse_verdict(r#"{"risk":"unknown"}"#), None);
        assert_eq!(parse_verdict("looks fine to me"), None);
        let long = json!({ "risk": "low", "summary": "x".repeat(2000) }).to_string();
        assert_eq!(
            parse_verdict(&long).unwrap().summary.chars().count(),
            SUMMARY_MAX
        );
    }

    #[test]
    fn holds_the_notice_to_its_lengths() {
        let v = |x: Value| x.as_object().unwrap().clone();
        assert!(check_settings(&v(json!({ "chipLabel": "AI checks uploads", "imagePromptText": "Rate the risk of this image as low, medium or high." }))).is_empty());
        let e = check_settings(&v(
            json!({ "chipLabel": "x".repeat(81), "dismissLabel": "y".repeat(61), "imagePromptText": "short" }),
        ));
        assert_eq!(e["chipLabel"], "Use 80 characters at most.");
        assert_eq!(e["dismissLabel"], "Use 60 characters at most.");
        assert_eq!(e["imagePromptText"], "Use at least 20 characters.");
        let points = (0..13)
            .map(|i| format!("point {i}"))
            .collect::<Vec<_>>()
            .join("\n");
        assert_eq!(
            check_settings(&v(json!({ "dialogPoints": points })))["dialogPoints"],
            "Use 12 points at most."
        );
        assert_eq!(
            check_settings(&v(json!({ "imagePromptText": " " })))["imagePromptText"],
            "Write the prompt the image check uses."
        );
    }
}
