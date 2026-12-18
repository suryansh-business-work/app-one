//! The Finance portal (finance.dashapp.cloud). The definition (`../portal.json`) holds the records; this crate adds
//! the routes that do the money work on them: the ledger's compensation and refunds, refunds against payments,
//! payment-release and withdrawal decisions, send money, payroll release, closing rentals, the startup dashboard,
//! the expense dashboard and the profit calculator, and the alerts its alert rules raise.

mod alerts;
mod bank;
mod dashboard;
mod money;
mod routes;
mod rules;
mod startup;
#[cfg(test)]
mod tests;

use portal_engine::events::Envelope;
use portal_engine::extension::{BoxFuture, Extension};
use portal_engine::records::Records;
use portal_engine::seal::Sealer;
use std::process::ExitCode;
use std::sync::Arc;

/// The Finance extension; `sealer` (`FINANCE_SEAL_KEY`) seals the account numbers money goes to (`bank.rs`).
pub struct Finance {
    pub sealer: Sealer,
}

impl Extension for Finance {
    fn init<'a>(&'a self, records: &'a Records) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            let moved = bank::migrate(records, &self.sealer)
                .await
                .map_err(|e| e.message)?;
            if moved > 0 {
                tracing::info!(moved, "sealed stored bank account numbers");
            }
            Ok(())
        })
    }

    /// Finance's own record events that may raise an alert (`alerts::EVENTS`).
    fn bindings(&self) -> Vec<String> {
        alerts::EVENTS.iter().map(|e| (*e).to_owned()).collect()
    }

    fn on_event<'a>(
        &'a self,
        records: &'a Records,
        ev: &'a Envelope,
    ) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            alerts::raise(records, ev)
                .await
                .map(|_| ())
                .map_err(|e| e.message)
        })
    }

    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        routes::router(self)
    }
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    if std::env::args().nth(1).as_deref() == Some("healthcheck") {
        return portal_engine::run_with(DEFINITION, None);
    }
    let sealer = match Sealer::from_env(bank::KEY_VAR) {
        Ok(s) => s,
        Err(e) => {
            eprintln!("{e}");
            return ExitCode::FAILURE;
        }
    };
    portal_engine::run_with(DEFINITION, Some(Arc::new(Finance { sealer })))
}
