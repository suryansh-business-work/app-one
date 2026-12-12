//! The Tech portal (tech.dashapp.cloud): engineering issues, releases and incidents, and the technical records an
//! organization runs on (feature flags, domains and DNS, certificates, rate limits, account deletions, environment
//! keys, backups, runtime errors, sign-in verifications, package updates). The definition (`../portal.json`) holds
//! the records; this crate adds the calculations and workflows on top: flag targeting and rollout, staging/production
//! DNS comparison, certificate and domain expiry, the rate-limit tester and simulator, deletion scheduling, the backup
//! schedule, runtime health, package grading, settings and the personal table API token.

mod clock;
mod deletions;
mod dns;
mod flags;
mod packages;
mod ratelimit;
mod routes;
mod runtime;
mod schedule;
mod settings;
mod store;
#[cfg(test)]
mod tests;

use portal_engine::extension::{BoxFuture, Extension};
use portal_engine::records::Records;
use std::process::ExitCode;
use std::sync::Arc;

pub struct Tech;

impl Extension for Tech {
    fn init<'a>(&'a self, records: &'a Records) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(store::ensure_indexes(&records.db))
    }

    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        routes::router(self)
    }
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    portal_engine::run_with(DEFINITION, Some(Arc::new(Tech)))
}
