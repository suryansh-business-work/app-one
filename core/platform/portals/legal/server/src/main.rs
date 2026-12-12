//! The Legal portal (legal.dashapp.cloud). The definition (`../portal.json`) holds the records; this crate adds the
//! routes a plain record write cannot express: reference numbers, the versions every edit of a document or policy
//! keeps, signing (and the lock that follows), acceptances per wording, change notices, and the grievance and
//! appeal decisions.

mod routes;
mod rules;
#[cfg(test)]
mod tests;

use portal_engine::extension::Extension;
use std::process::ExitCode;
use std::sync::Arc;

pub struct Legal;

impl Extension for Legal {
    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        routes::router(self)
    }
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    portal_engine::run_with(DEFINITION, Some(Arc::new(Legal)))
}
