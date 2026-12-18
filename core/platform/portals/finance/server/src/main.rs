//! The Finance portal (finance.dashapp.cloud). The definition (`../portal.json`) holds the records; this crate adds
//! the routes that do the money work on them: the ledger's compensation and refunds, refunds against payments,
//! payment-release and withdrawal decisions, send money, payroll release, closing rentals, the startup dashboard,
//! the expense dashboard and the profit calculator, and the alerts its alert rules raise. Invoices (`invoices.rs`) go
//! from draft to paid, with the PDF, the customer's link and reminders; every change is kept (`history.rs`).

mod alerts;
mod api;
mod bank;
mod billing;
mod dashboard;
mod documents;
mod history;
mod invoices;
mod locks;
mod money;
mod notices;
mod payments;
mod pdf;
mod routes;
mod rules;
mod startup;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_billing;
mod tools;

use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::extension::{BoxFuture, Draft, Extension};
use portal_engine::links::PublicPage;
use portal_engine::mcp::McpTool;
use portal_engine::records::Records;
use portal_engine::schedule::{self, Schedule};
use portal_engine::seal::Sealer;
use std::process::ExitCode;
use std::sync::Arc;
use std::time::Duration;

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
            history::ensure_indexes(records)
                .await
                .map_err(|e| e.message)?;
            let old = invoices::migrate(records).await.map_err(|e| e.message)?;
            if old > 0 {
                tracing::info!(old, "gave older invoices their lines and balances");
            }
            Ok(())
        })
    }

    /// Finance's own record events: each is kept in the change history, and some raise an alert (`alerts::EVENTS`).
    fn bindings(&self) -> Vec<String> {
        history::bindings().collect()
    }

    fn before_write<'a>(
        &'a self,
        records: &'a Records,
        draft: &'a mut Draft,
    ) -> BoxFuture<'a, ApiResult<()>> {
        Box::pin(async move {
            match draft.module.as_str() {
                "invoices" => invoices::before_write(records, draft).await,
                "payments" => payments::before_write(records, draft).await,
                _ => Ok(()),
            }
        })
    }

    fn schedules(self: Arc<Self>) -> Vec<Schedule> {
        vec![Schedule::every(
            "finance.invoices",
            Duration::from_secs(3600),
            |records| async move {
                for org in schedule::orgs(&records).await? {
                    // One organization's trouble does not hold up the others.
                    if let Err(e) = invoices::sweep(&records, &org).await {
                        tracing::warn!(org, error = %e.message, "invoice round failed");
                    }
                }
                Ok(())
            },
        )]
    }

    fn public_pages(self: Arc<Self>) -> Vec<PublicPage> {
        api::pages()
    }

    fn mcp_tools(self: Arc<Self>) -> Vec<McpTool> {
        tools::all(&self.sealer)
    }

    fn on_event<'a>(
        &'a self,
        records: &'a Records,
        ev: &'a Envelope,
    ) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            history::keep(records, ev).await.map_err(|e| e.message)?;
            alerts::raise(records, ev)
                .await
                .map(|_| ())
                .map_err(|e| e.message)
        })
    }

    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        routes::router(self).merge(api::router())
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
