//! The Employee portal (employee.dashapp.cloud): self-service for every employee. The definition (`../portal.json`)
//! holds the records, which HR's events keep filled; this crate adds the routes that act on the signed-in person's
//! own record across modules: asking for leave with the days counted, the team calendar, contact details, target
//! reports and bank-account changes.

mod routes;
mod rules;
#[cfg(test)]
mod tests;

use portal_engine::extension::Extension;
use std::process::ExitCode;
use std::sync::Arc;

pub struct Employee;

impl Extension for Employee {
    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        routes::router(self)
    }
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    portal_engine::run_with(DEFINITION, Some(Arc::new(Employee)))
}
