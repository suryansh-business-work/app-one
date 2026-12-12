//! The Admin portal (admin.dashapp.cloud). The definition (`../portal.json`) holds the records; this crate adds what
//! a module page cannot do on its own: the roles' permission matrix, deciding approval requests, the settings records
//! (branding, app settings, upload settings) with their rules, the category tree's levels and cascade delete, and
//! email validation (DNS and SMTP checks, kept as a log).

mod approvals;
mod categories;
mod email;
mod rbac;
mod routes;
mod settings;
#[cfg(test)]
mod tests;

use portal_engine::extension::Extension;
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
