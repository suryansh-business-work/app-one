//! The Logs portal (logs.dashapp.cloud). The definition (`../portal.json`) holds the records and receives every event
//! (`subscribe: ["#"]`, `store: "audit"`); its reactions fill the message and payment logs from Integrations and
//! Finance. This crate adds what happens to logs: apps send them with a key, people search and delete them, old ones are
//! cleaned up, alert rules watch them, and the Monitoring page counts them.

mod alerts;
mod figures;
mod find;
mod import;
mod intake;
mod mcp;
mod monitor;
mod routes;
#[cfg(test)]
mod service_tests;
mod settings;
#[cfg(test)]
mod tests;

use axum::Router;
use portal_engine::error::ApiResult;
use portal_engine::extension::{BoxFuture, Draft, Extension};
use portal_engine::http::AppState;
use portal_engine::mcp::McpTool;
use portal_engine::records::Records;
use portal_engine::schedule::Schedule;
use std::process::ExitCode;
use std::sync::Arc;
use std::time::Duration;

pub struct Logs;

impl Extension for Logs {
    /// Indexes, and account numbers the log kept in full before the portals sealed them: only the last four digits stay.
    fn init<'a>(&'a self, records: &'a Records) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            intake::ensure_indexes(records)
                .await
                .map_err(|e| e.to_string())?;
            portal_engine::events::mask_audit(&records.db)
                .await
                .map(|_| ())
                .map_err(|e| e.to_string())
        })
    }

    fn before_write<'a>(
        &'a self,
        _records: &'a Records,
        draft: &'a mut Draft,
    ) -> BoxFuture<'a, ApiResult<()>> {
        Box::pin(async move { alerts::before_write(draft) })
    }

    fn routes(self: Arc<Self>) -> Router<AppState> {
        routes::router()
    }

    fn public_routes(self: Arc<Self>) -> Router<AppState> {
        intake::public_router()
    }

    fn mcp_tools(self: Arc<Self>) -> Vec<McpTool> {
        mcp::tools()
    }

    fn schedules(self: Arc<Self>) -> Vec<Schedule> {
        let (minute, day) = (Duration::from_secs(60), Duration::from_secs(86_400));
        vec![
            Schedule::every("logs.alerts", minute, alerts::check_all),
            Schedule::every("logs.clean-up", day, settings::clean_up),
        ]
    }
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    portal_engine::run_with(DEFINITION, Some(Arc::new(Logs)))
}
