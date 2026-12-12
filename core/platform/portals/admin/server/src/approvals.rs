//! Deciding an approval request. A request is decided once; nobody approves their own (one they raised, or one about
//! them), because that would grant them what they asked for. Denying grants nothing, so a requester may withdraw
//! their own request by denying it.

use serde_json::{Map, Value};

pub const NOTES_MAX: usize = 2000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Decision {
    Approve,
    Deny,
}

impl Decision {
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "approve" | "approved" => Some(Self::Approve),
            "deny" | "denied" => Some(Self::Deny),
            _ => None,
        }
    }

    pub const fn status(self) -> &'static str {
        match self {
            Self::Approve => "approved",
            Self::Deny => "denied",
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum Refusal {
    /// 409: someone decided it already.
    AlreadyReviewed,
    /// 403: the reviewer raised it, or it is about them.
    OwnRequest,
    /// 422: the notes are too long.
    NotesTooLong,
}

impl Refusal {
    pub const fn message(&self) -> &'static str {
        match self {
            Self::AlreadyReviewed => "This request has already been reviewed",
            Self::OwnRequest => {
                "You cannot approve your own request. Another admin has to review it"
            }
            Self::NotesTooLong => "Keep the notes under 2000 characters",
        }
    }
}

fn text<'a>(values: &'a Map<String, Value>, key: &str) -> &'a str {
    values.get(key).and_then(Value::as_str).unwrap_or("").trim()
}

/// Is the request the reviewer's own (raised by them, or about them)? Emails compare without letter case.
pub fn is_own(values: &Map<String, Value>, reviewer: &str) -> bool {
    let me = reviewer.trim();
    !me.is_empty()
        && [text(values, "requestedBy"), text(values, "subjectEmail")]
            .iter()
            .any(|e| e.eq_ignore_ascii_case(me))
}

/// The values to write for `decision`, or why it is refused. `now` is an RFC 3339 instant.
pub fn decide(
    values: &Map<String, Value>,
    reviewer: &str,
    decision: Decision,
    notes: Option<&str>,
    now: &str,
) -> Result<Map<String, Value>, Refusal> {
    let status = text(values, "status");
    if !status.is_empty() && status != "pending" {
        return Err(Refusal::AlreadyReviewed);
    }
    if decision == Decision::Approve && is_own(values, reviewer) {
        return Err(Refusal::OwnRequest);
    }
    let notes = notes.map(str::trim).filter(|n| !n.is_empty());
    if notes.is_some_and(|n| n.chars().count() > NOTES_MAX) {
        return Err(Refusal::NotesTooLong);
    }
    let mut set = Map::new();
    set.insert("status".into(), Value::String(decision.status().into()));
    set.insert("reviewedBy".into(), Value::String(reviewer.trim().into()));
    set.insert("reviewedAt".into(), Value::String(now.into()));
    set.insert(
        "reviewNotes".into(),
        notes.map_or(Value::Null, |n| Value::String(n.into())),
    );
    Ok(set)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const NOW: &str = "2026-12-12T10:00:00Z";

    fn request(v: Value) -> Map<String, Value> {
        v.as_object().unwrap().clone()
    }

    #[test]
    fn approves_a_pending_request() {
        let r = request(
            json!({ "status": "pending", "requestedBy": "ravi@acme.com", "title": "Laptop" }),
        );
        let set = decide(&r, "asha@acme.com", Decision::Approve, None, NOW).unwrap();
        assert_eq!(set["status"], "approved");
        assert_eq!(set["reviewedBy"], "asha@acme.com");
        assert_eq!(set["reviewedAt"], NOW);
        assert_eq!(set["reviewNotes"], Value::Null);
    }

    #[test]
    fn denies_with_trimmed_notes() {
        let r = request(json!({ "status": "pending", "requestedBy": "ravi@acme.com" }));
        let set = decide(
            &r,
            "asha@acme.com",
            Decision::Deny,
            Some("  Over budget  "),
            NOW,
        )
        .unwrap();
        assert_eq!(set["status"], "denied");
        assert_eq!(set["reviewNotes"], "Over budget");
    }

    #[test]
    fn a_request_is_decided_once() {
        for status in ["approved", "denied"] {
            let r = request(json!({ "status": status }));
            assert_eq!(
                decide(&r, "asha@acme.com", Decision::Approve, None, NOW),
                Err(Refusal::AlreadyReviewed)
            );
            assert_eq!(
                decide(&r, "asha@acme.com", Decision::Deny, None, NOW),
                Err(Refusal::AlreadyReviewed)
            );
        }
        assert_eq!(
            Refusal::AlreadyReviewed.message(),
            "This request has already been reviewed"
        );
    }

    #[test]
    fn nobody_approves_their_own_request() {
        let raised = request(json!({ "status": "pending", "requestedBy": "Asha@Acme.com" }));
        let about = request(json!({ "status": "pending", "subjectEmail": "asha@acme.com" }));
        for r in [&raised, &about] {
            assert_eq!(
                decide(r, "asha@acme.com", Decision::Approve, None, NOW),
                Err(Refusal::OwnRequest)
            );
            // Denying your own request is a withdrawal: it grants nothing.
            assert!(decide(r, "asha@acme.com", Decision::Deny, Some("Withdrawn"), NOW).is_ok());
        }
        assert_eq!(
            Refusal::OwnRequest.message(),
            "You cannot approve your own request. Another admin has to review it"
        );
    }

    #[test]
    fn a_request_without_status_counts_as_pending() {
        let r = request(json!({ "title": "Old" }));
        assert!(decide(&r, "asha@acme.com", Decision::Approve, None, NOW).is_ok());
    }

    #[test]
    fn notes_have_a_limit() {
        let r = request(json!({ "status": "pending" }));
        let long = "x".repeat(NOTES_MAX + 1);
        assert_eq!(
            decide(&r, "asha@acme.com", Decision::Deny, Some(&long), NOW),
            Err(Refusal::NotesTooLong)
        );
    }

    #[test]
    fn parses_decisions() {
        assert_eq!(Decision::parse("approve"), Some(Decision::Approve));
        assert_eq!(Decision::parse("denied"), Some(Decision::Deny));
        assert_eq!(Decision::parse("maybe"), None);
    }
}
