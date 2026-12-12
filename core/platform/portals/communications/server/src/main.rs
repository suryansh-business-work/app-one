//! The Communications portal (communications.dashapp.cloud). The definition (`../portal.json`) holds the records:
//! messages, templates and fragments, mail preferences, mailboxes, Slack, OTP logs and calls. This crate adds the
//! routes that work across them: rendering and sending email templates through their fragment, the email
//! dashboard and template usage from the message log, mail preferences (who may switch what off, who is opted out
//! now), OTP analytics and the calls dashboard. Sending itself stays with Integrations: a message saved as
//! `queued` is what it sends.

mod routes;
mod rules;
#[cfg(test)]
mod tests;

use portal_engine::extension::Extension;
use std::process::ExitCode;
use std::sync::Arc;

pub struct Communications;

impl Extension for Communications {
    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        routes::router(self)
    }
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    portal_engine::run_with(DEFINITION, Some(Arc::new(Communications)))
}
