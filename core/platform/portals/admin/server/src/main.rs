//! The Admin portal (admin.dashapp.cloud). The definition (`../portal.json`) holds the records; this crate adds what
//! a module page cannot do on its own: the people of the organization with their profiles, access and history, the
//! roles' permission matrix, deciding approval requests, the settings records (branding, app settings) with their
//! rules, the category tree's levels and cascade delete, and email validation (DNS and SMTP checks, kept as a log).

mod access;
mod approvals;
mod categories;
mod email;
mod people;
mod people_routes;
mod rbac;
mod routes;
mod settings;
#[cfg(test)]
mod tests;
mod tools;

use portal_engine::extension::{BoxFuture, Extension};
use portal_engine::mcp::McpTool;
use portal_engine::records::Records;
use portal_engine::setup;
use std::process::ExitCode;
use std::sync::Arc;

pub struct Admin {
    /// Answers for DNS and SMTP; tests swap in a fake.
    pub verifier: Arc<dyn email::Verifier>,
}

impl Extension for Admin {
    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        routes::router(self)
    }

    /// A portal that starts asks what it missed: Admin answers with the organizations' currencies.
    fn bindings(&self) -> Vec<String> {
        vec![setup::SNAPSHOT_REQUEST.to_owned()]
    }

    fn on_event<'a>(
        &'a self,
        records: &'a Records,
        ev: &'a portal_engine::events::Envelope,
    ) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            if ev.kind == setup::SNAPSHOT_REQUEST {
                setup::send_settings(records).await?;
            }
            people::on_event(records, ev).await
        })
    }

    fn mcp_tools(self: Arc<Self>) -> Vec<McpTool> {
        tools::tools(&self)
    }
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    portal_engine::run_with(
        DEFINITION,
        Some(Arc::new(Admin {
            verifier: Arc::new(email::Network),
        })),
    )
}
