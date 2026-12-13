//! The AI portal (ai.dashapp.cloud). The definition (`../portal.json`) holds the records: AI features, the prompt
//! library, automation flows and their runs, usage limits and requests, upload checks and the log of every model
//! call. This crate adds what records alone cannot do: the usage dashboards, the limit checks a call goes through
//! before it runs, answering requests for more, the flow checks and test runs, and filing upload verdicts.

mod flows;
mod limits;
mod monitor;
mod prompts;
mod routes;
mod stats;
#[cfg(test)]
mod tests;
mod util;

use portal_engine::extension::Extension;
use std::process::ExitCode;
use std::sync::Arc;

pub struct Ai;

impl Extension for Ai {
    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        routes::router(self)
    }
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    portal_engine::run_with(DEFINITION, Some(Arc::new(Ai)))
}
