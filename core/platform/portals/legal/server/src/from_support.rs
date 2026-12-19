//! Grievances that reach the team as a support ticket. A ticket whose category is `grievance`, from the start or
//! because an agent moved it there, opens one here, so it gets its number, the officer and the deadline. One ticket
//! opens one grievance. A ticket without an email stays with Support: nobody could be told how it ended.

use crate::routes;
use crate::rules::{self, GrievanceInput, text};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::events::Envelope;
use portal_engine::records::Records;
use serde_json::{Map, Value, json};

/// A new ticket gets its number a moment after it is made, so both are read.
pub const EVENTS: [&str; 2] = ["support.tickets.created", "support.tickets.updated"];
const BY: &str = "legal@events";

fn cut(s: String, most: usize) -> String {
    s.chars().take(most).collect()
}

/// The grievance a ticket is, and how it was raised; None when the ticket is none (yet).
fn read(v: &Map<String, Value>) -> Option<(String, GrievanceInput, &'static str)> {
    let get = |k: &str| text(v, k).unwrap_or_default();
    let (no, email) = (get("ticketNo"), get("email").trim().to_lowercase());
    if get("category") != "grievance" || no.is_empty() || !rules::is_grievance_email(&email) {
        return None;
    }
    let or = |a: String, b: &str| if a.trim().is_empty() { b.to_owned() } else { a };
    let subject = cut(get("subject"), 200);
    let via = match &*get("channel") {
        "email" => "email",
        "web-form" | "chat" => "website",
        "app" => "app",
        _ => "portal",
    };
    let input = GrievanceInput {
        name: Some(cut(or(get("customer"), &email), 120)),
        email: Some(email),
        phone: Some(get("phone")).filter(|p| rules::grievance_phone_ok(p)),
        address: None,
        support_ticket_ref: Some(no.clone()),
        description: Some(cut(or(get("description"), &subject), 5000)),
        subject: Some(subject),
        // Support asked for what it needed: a missing phone number does not stop a grievance here.
        raised_via: Some("email".into()),
    };
    Some((no, input, via))
}

pub async fn take(records: &Records, ev: &Envelope) -> ApiResult<()> {
    let Some((no, input, via)) = ev.data["values"].as_object().and_then(read) else {
        return Ok(());
    };
    let org = &ev.org_id;
    let same = Map::from_iter([("supportTicketRef".to_owned(), json!(no))]);
    if !records.all(org, "grievances", &same).await?.is_empty() {
        return Ok(());
    }
    let mut values = rules::check_grievance(&input).map_err(ApiError::invalid)?;
    values.insert("raisedVia".into(), json!(via));
    routes::open_grievance(records, org, BY, values).await?;
    Ok(())
}
