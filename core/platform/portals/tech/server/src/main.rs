//! The Tech portal (tech.dashapp.cloud): engineering issues, releases and incidents, and the technical records an
//! organization runs on (feature flags, domains and DNS, certificates, rate limits, account deletions, environment
//! keys, backups, runtime errors, sign-in verifications, package updates). The definition (`../portal.json`) holds
//! the records; this crate adds the calculations and workflows on top: flag targeting and rollout, staging/production
//! DNS comparison, certificate and domain expiry, the rate-limit tester and simulator, deletion scheduling, the backup
//! schedule, runtime health, package grading, settings, the personal table API token, and the server's keys for
//! platform admins (Secrets), and the Razorpay account clients pay with (Payments).

mod clock;
mod deletions;
mod dns;
mod flags;
mod packages;
mod payments;
mod ratelimit;
mod routes;
mod runtime;
mod schedule;
mod secrets;
mod settings;
mod store;
#[cfg(test)]
mod tests;

use portal_engine::extension::{BoxFuture, Extension};
use portal_engine::records::Records;
use std::process::ExitCode;
use std::sync::Arc;

/// `secrets`: the server's keys file (`TECH_SECRETS_FILE`), when the deployment mounts one.
#[derive(Default)]
pub struct Tech {
    pub secrets: secrets::SecretsFile,
    /// `PAYMENTS_KEY`: seals the Razorpay secrets for the Client portal.
    pub payments: payments::Payments,
}

impl Extension for Tech {
    fn init<'a>(&'a self, records: &'a Records) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(store::ensure_indexes(&records.db))
    }

    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        let secrets = self.secrets.clone();
        let payments = self.payments.clone();
        routes::router(self)
            .merge(secrets::router(secrets))
            .merge(payments::router(payments))
    }
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    let tech = Tech {
        secrets: secrets::SecretsFile(std::env::var_os("TECH_SECRETS_FILE").map(Into::into)),
        payments: payments::Payments::from_env(),
    };
    portal_engine::run_with(DEFINITION, Some(Arc::new(tech)))
}
