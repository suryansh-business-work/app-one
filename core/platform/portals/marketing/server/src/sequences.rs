//! Outreach sequences: the steps, their checks, quiet hours, the daily limit and when the next step is due.

use crate::util::{DAY_MS, hour_of};
use serde::{Deserialize, Serialize};

pub const MAX_STEPS: usize = 20;
pub const MAX_WAIT_DAYS: i64 = 60;
pub const MAX_SUBJECT: usize = 150;
pub const MAX_BODY: usize = 4000;
pub const MAX_PARAMS: usize = 10;
pub const MAX_PARAM: usize = 200;
pub const MAX_DAILY_LIMIT: i64 = 500;
pub const MAX_ENROLL: usize = 1000;
pub const MAX_NOTE: usize = 500;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wait_days: Option<i64>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub subject: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub body: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub template: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub params: Vec<String>,
}

impl Step {
    /// Every step but a wait reaches the contact.
    pub fn reaches(&self) -> bool {
        self.kind != "wait"
    }
}

/// The steps of a sequence, checked. Messages say which step is wrong ("Step 2: write the email.").
pub fn parse_steps(raw: &str) -> Result<Vec<Step>, String> {
    let steps: Vec<Step> =
        serde_json::from_str(raw).map_err(|_| "The steps could not be read.".to_owned())?;
    check_steps(&steps)?;
    Ok(steps)
}

pub fn check_steps(steps: &[Step]) -> Result<(), String> {
    if steps.is_empty() || steps.len() > MAX_STEPS {
        return Err("A sequence has 1 to 20 steps.".into());
    }
    for (i, s) in steps.iter().enumerate() {
        let n = i + 1;
        let long = |t: &str| t.chars().count() > MAX_BODY;
        match s.kind.as_str() {
            "wait" => {
                if !s
                    .wait_days
                    .is_some_and(|d| (1..=MAX_WAIT_DAYS).contains(&d))
                {
                    return Err(format!("Step {n}: wait 1 to 60 days."));
                }
            }
            "email" => {
                let subject = s.subject.trim();
                if subject.is_empty() || subject.chars().count() > MAX_SUBJECT {
                    return Err(format!(
                        "Step {n}: give the email a subject of 1-150 characters."
                    ));
                }
                if s.body.trim().is_empty() {
                    return Err(format!("Step {n}: write the email."));
                }
                if long(&s.body) {
                    return Err(format!("Step {n}: keep the text under 4000 characters."));
                }
            }
            "task" => {
                if s.body.trim().is_empty() {
                    return Err(format!("Step {n}: write the DM to send."));
                }
                if long(&s.body) {
                    return Err(format!("Step {n}: keep the text under 4000 characters."));
                }
            }
            "whatsapp" => {
                if s.template.trim().is_empty() {
                    return Err(format!("Step {n}: pick the WhatsApp template."));
                }
                if s.params.len() > MAX_PARAMS
                    || s.params
                        .iter()
                        .any(|p| p.trim().is_empty() || p.chars().count() > MAX_PARAM)
                {
                    return Err(format!(
                        "Step {n}: fill every template value (at most 10, 200 characters each)."
                    ));
                }
            }
            _ => return Err(format!("Step {n}: that kind of step does not exist.")),
        }
    }
    if !steps.iter().any(Step::reaches) {
        return Err("A sequence needs at least one step that reaches the contact.".into());
    }
    if steps.last().is_some_and(|s| !s.reaches()) {
        return Err("A sequence cannot end with a wait.".into());
    }
    Ok(())
}

/// The other settings of a sequence.
pub fn check_settings(
    daily_limit: Option<i64>,
    quiet_start: Option<i64>,
    quiet_end: Option<i64>,
) -> Result<(), String> {
    if !daily_limit.is_some_and(|d| (1..=MAX_DAILY_LIMIT).contains(&d)) {
        return Err("The daily limit is a whole number from 1 to 500.".into());
    }
    if !quiet_start.is_some_and(|h| (0..=23).contains(&h)) {
        return Err("Quiet hours start must be an hour from 0 to 23.".into());
    }
    if !quiet_end.is_some_and(|h| (0..=23).contains(&h)) {
        return Err("Quiet hours end must be an hour from 0 to 23.".into());
    }
    Ok(())
}

/// Nothing is sent during quiet hours (read on the sequence's clock). Equal hours mean no quiet window; a window
/// that wraps midnight (21 to 9) is quiet from 21:00 until 09:00.
pub fn in_quiet_hours(now: i64, start: u32, end: u32, offset_minutes: i64) -> bool {
    let h = hour_of(now, offset_minutes);
    if start == end {
        false
    } else if start < end {
        (start..end).contains(&h)
    } else {
        h >= start || h < end
    }
}

/// The next step that reaches the contact from `from` on, and the days of the waits skipped to get there.
pub fn next_reaching_step(steps: &[Step], from: usize) -> Option<(usize, i64)> {
    let mut days = 0;
    for (i, s) in steps.iter().enumerate().skip(from) {
        if s.reaches() {
            return Some((i, days));
        }
        days += s.wait_days.unwrap_or(0);
    }
    None
}

/// When a step `days` of waiting away is due: plain days from now, no rounding.
pub fn due_after(now: i64, days: i64) -> i64 {
    now + days * DAY_MS
}

/// `{name}` and `{company}` (which falls back to the name) filled in.
pub fn fill(text: &str, name: &str, company: Option<&str>) -> String {
    let company = company.filter(|c| !c.trim().is_empty()).unwrap_or(name);
    text.replace("{name}", name).replace("{company}", company)
}

/// Sends left today.
pub fn left_today(daily_limit: i64, sent_today: i64) -> i64 {
    (daily_limit - sent_today).max(0)
}

/// Contact stages a sequence never takes or stops at.
pub fn finished_stage(stage: &str) -> bool {
    matches!(stage, "converted" | "lost")
}

pub fn replied_stage(stage: &str) -> bool {
    matches!(stage, "replied" | "qualified")
}

/// Pause, resume and remove rules: the status an enrollment moves to, or why it cannot.
pub fn transition(status: &str, action: &str) -> Result<&'static str, &'static str> {
    match (action, status) {
        ("pause", "active") => Ok("paused"),
        ("pause", _) => Err("Only an active enrollment can be paused."),
        ("resume", "paused" | "failed") => Ok("active"),
        ("resume", _) => Err("Only a paused or failed enrollment can be resumed."),
        _ => Err("That is not something an enrollment can do."),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::parse_instant;

    fn step(kind: &str) -> Step {
        Step {
            kind: kind.into(),
            wait_days: None,
            subject: "Hi".into(),
            body: "Hello {name}".into(),
            template: "welcome".into(),
            params: vec![],
        }
    }

    fn wait(days: i64) -> Step {
        Step {
            kind: "wait".into(),
            wait_days: Some(days),
            subject: String::new(),
            body: String::new(),
            template: String::new(),
            params: vec![],
        }
    }

    #[test]
    fn quiet_hours_on_the_sequence_clock() {
        let at = |s: &str| parse_instant(s).unwrap();
        assert!(in_quiet_hours(at("2026-11-02T17:30:00Z"), 21, 9, 330));
        assert!(!in_quiet_hours(at("2026-11-02T06:30:00Z"), 21, 9, 330));
        assert!(in_quiet_hours(at("2026-11-02T08:30:00Z"), 13, 15, 330));
        assert!(!in_quiet_hours(at("2026-11-02T08:30:00Z"), 5, 5, 330));
        assert!(in_quiet_hours(at("2026-11-02T22:00:00Z"), 21, 9, 0));
    }

    #[test]
    fn next_step_skips_waits_and_adds_their_days() {
        let steps = vec![step("email"), wait(3), step("task")];
        assert_eq!(next_reaching_step(&steps, 0), Some((0, 0)));
        assert_eq!(next_reaching_step(&steps, 1), Some((2, 3)));
        assert_eq!(next_reaching_step(&steps, 3), None);
        let lead = vec![wait(2), step("email")];
        assert_eq!(next_reaching_step(&lead, 0), Some((1, 2)));
        assert_eq!(due_after(0, 2), 2 * DAY_MS);
    }

    #[test]
    fn checks_steps() {
        assert!(check_steps(&[step("email"), wait(3), step("task")]).is_ok());
        assert_eq!(
            check_steps(&[step("email"), wait(2)]).unwrap_err(),
            "A sequence cannot end with a wait."
        );
        assert_eq!(
            check_steps(&[wait(2)]).unwrap_err(),
            "A sequence needs at least one step that reaches the contact."
        );
        assert_eq!(
            check_steps(&[]).unwrap_err(),
            "A sequence has 1 to 20 steps."
        );
        let mut no_subject = step("email");
        no_subject.subject = " ".into();
        assert_eq!(
            check_steps(&[no_subject]).unwrap_err(),
            "Step 1: give the email a subject of 1-150 characters."
        );
        assert_eq!(
            check_steps(&[step("email"), wait(61), step("email")]).unwrap_err(),
            "Step 2: wait 1 to 60 days."
        );
        let mut wa = step("whatsapp");
        wa.params = vec![String::new()];
        assert!(
            check_steps(&[wa])
                .unwrap_err()
                .contains("fill every template value")
        );
        assert!(
            check_steps(&[step("fax")])
                .unwrap_err()
                .contains("does not exist")
        );
        assert_eq!(
            check_settings(Some(0), Some(21), Some(9)).unwrap_err(),
            "The daily limit is a whole number from 1 to 500."
        );
        assert!(check_settings(Some(50), Some(21), Some(9)).is_ok());
        assert!(check_settings(Some(50), Some(24), Some(9)).is_err());
        assert!(parse_steps("not json").is_err());
        assert_eq!(
            parse_steps(r#"[{"kind":"email","subject":"Hi","body":"Yo"}]"#)
                .unwrap()
                .len(),
            1
        );
    }

    #[test]
    fn fills_variables_and_limits() {
        assert_eq!(
            fill("Hi {name} at {company}", "Asha", Some("Acme")),
            "Hi Asha at Acme"
        );
        assert_eq!(fill("{company}", "Asha", None), "Asha");
        assert_eq!(left_today(1, 1), 0);
        assert_eq!(left_today(50, 3), 47);
        assert_eq!(transition("active", "pause"), Ok("paused"));
        assert!(transition("done", "pause").is_err());
        assert_eq!(transition("failed", "resume"), Ok("active"));
        assert_eq!(
            transition("active", "resume").unwrap_err(),
            "Only a paused or failed enrollment can be resumed."
        );
    }
}
