//! The Tests portal (tests.dashapp.cloud). The definition (`../portal.json`) holds the records people keep (projects,
//! suites, cases, plans, bugs) and the ones this crate writes (test runs, manual runs and their results). This crate
//! adds the intake any CI sends results to (`intake`), what is read from the runs (`runs`: failures, comparison, flaky
//! tests, trends), release confidence (`confidence`), and running cases by hand (`manual`). It never runs a test,
//! executes anything it is sent or opens a link it is given.

mod bugs;
mod case_log;
mod code;
mod confidence;
mod coverage;
mod desk;
mod errors;
mod intake;
mod junit;
mod load;
mod manual;
mod mcp;
mod overview;
mod report;
mod routes;
mod runs;
mod scenarios;
mod settings;
mod steps;
#[cfg(test)]
mod story_tests;
#[cfg(test)]
mod tests;
mod tokens;
mod util;
mod xml;

use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::extension::{BoxFuture, Draft, Extension};
use portal_engine::mcp::McpTool;
use portal_engine::records::Records;
use portal_engine::schedule::Schedule;
use std::process::ExitCode;
use std::sync::Arc;
use std::time::Duration;

pub struct Tests;

impl Extension for Tests {
    fn init<'a>(&'a self, records: &'a Records) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            runs::ensure_indexes(&records.db)
                .await
                .map_err(|e| e.to_string())
        })
    }

    fn before_write<'a>(
        &'a self,
        records: &'a Records,
        draft: &'a mut Draft,
    ) -> BoxFuture<'a, ApiResult<()>> {
        Box::pin(desk::before_write(records, draft))
    }

    fn on_event<'a>(
        &'a self,
        records: &'a Records,
        ev: &'a Envelope,
    ) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            let done = async {
                case_log::on_event(records, ev).await?;
                errors::on_event(records, ev).await
            };
            done.await.map_err(|e| format!("{e:?}"))
        })
    }

    fn bindings(&self) -> Vec<String> {
        let mut all = errors::bindings();
        all.push(case_log::HEARD.into());
        all
    }

    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        routes::router()
    }

    fn public_routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        intake::router()
    }

    fn schedules(self: Arc<Self>) -> Vec<Schedule> {
        vec![Schedule::every(
            "tests.cleanup",
            Duration::from_secs(6 * 3600),
            |records| async move { settings::cleanup(&records).await },
        )]
    }

    fn mcp_tools(self: Arc<Self>) -> Vec<McpTool> {
        mcp::tools()
    }
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    portal_engine::run_with(DEFINITION, Some(Arc::new(Tests)))
}
