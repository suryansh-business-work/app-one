//! The Logs portal (logs.dashapp.cloud). The definition (`../portal.json`) holds the records and receives every event
//! (`subscribe: ["#"]`, `store: "audit"`); its reactions fill the message and payment logs from Integrations and
//! Finance. This crate adds the Monitoring page's figures and importing a telemetry logs file.

mod import;
mod monitor;
mod routes;
#[cfg(test)]
mod tests;

use portal_engine::extension::Extension;
use std::process::ExitCode;
use std::sync::Arc;

pub struct Logs;

impl Extension for Logs {
    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        routes::router(self)
    }
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    portal_engine::run_with(DEFINITION, Some(Arc::new(Logs)))
}
