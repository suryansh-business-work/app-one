//! The Logs portal (logs.dashapp.cloud). The definition (`../portal.json`) holds the records and receives every event
//! (`subscribe: ["#"]`, `store: "audit"`); its reactions fill the message and payment logs from Integrations and
//! Finance. This crate adds the Monitoring page's figures and importing a telemetry logs file.

mod import;
mod monitor;
mod routes;
#[cfg(test)]
mod tests;

use portal_engine::extension::{BoxFuture, Extension};
use portal_engine::records::Records;
use std::process::ExitCode;
use std::sync::Arc;

pub struct Logs;

impl Extension for Logs {
    /// Account numbers the log kept in full before the portals sealed them: only the last four digits stay.
    fn init<'a>(&'a self, records: &'a Records) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            portal_engine::events::mask_audit(&records.db)
                .await
                .map(|_| ())
                .map_err(|e| e.to_string())
        })
    }

    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        routes::router(self)
    }
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    portal_engine::run_with(DEFINITION, Some(Arc::new(Logs)))
}
