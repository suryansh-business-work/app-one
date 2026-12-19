//! The Finance portal (finance.dashapp.cloud). The definition (`../portal.json`) holds the records; this crate adds
//! the routes that do the money work on them: the ledger's compensation and refunds, refunds against payments,
//! payment-release and withdrawal decisions, send money, payroll release, closing rentals, the startup dashboard,
//! the expense dashboard and the profit calculator, and the alerts its alert rules raise. Invoices (`invoices.rs`) go
//! from draft to paid, with the PDF, the customer's link and reminders; every change is kept (`history.rs`).

mod access;
mod accounts;
mod alerts;
mod api;
mod bank;
mod billing;
mod dashboard;
mod documents;
mod history;
mod intake;
mod invoices;
mod ledger;
mod locks;
mod metrics;
mod money;
mod money_api;
mod month;
mod notices;
mod orders;
mod payees;
mod payments;
mod pdf;
mod reconcile;
mod releases;
mod report;
mod routes;
mod rules;
mod salaries;
mod startup;
mod steps;
mod tax;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_billing;
#[cfg(test)]
mod tests_desk;
#[cfg(test)]
mod tests_money;
mod tools;

use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::extension::{BoxFuture, Draft, Extension, Via, WriteKind};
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
            let own = metrics::migrate(records).await.map_err(|e| e.message)?;
            if own > 0 {
                tracing::info!(own, "moved figures entered by hand to their own list");
            }
            Ok(())
        })
    }

    /// Finance's own record events: each is kept in the change history, and some raise an alert (`alerts::EVENTS`).
    /// Also the money customers pay in other portals (`intake.rs`) and HR's salary lines (`salaries.rs`).
    fn bindings(&self) -> Vec<String> {
        history::bindings()
            .chain(intake::EVENTS.iter().map(|e| (*e).to_owned()))
            .chain([salaries::EVENTS.to_owned()])
            .collect()
    }

    fn before_write<'a>(
        &'a self,
        records: &'a Records,
        draft: &'a mut Draft,
    ) -> BoxFuture<'a, ApiResult<()>> {
        Box::pin(async move {
            if matches!(draft.via, Via::Api | Via::Workflow) {
                access::may_write(records, &draft.org, &draft.actor).await?;
            }
            match draft.module.as_str() {
                "invoices" => invoices::before_write(records, draft).await?,
                "payments" => payments::before_write(records, draft).await?,
                "expense-options" if draft.kind == WriteKind::Delete => {
                    let (kind, key) = (draft.was("kind"), draft.was("key"));
                    let used = ledger::used(records, &draft.org, kind, key).await?;
                    if used > 0 {
                        return Err(routes::refuse(format!(
                            "Used by {used} expense{}. Switch it off instead of deleting it.",
                            if used == 1 { "" } else { "s" }
                        )));
                    }
                }
                _ => {}
            }
            if matches!(draft.kind, WriteKind::Create | WriteKind::Update) {
                let before = draft.current.as_ref().map(|c| &c.values);
                draft.values = rules::stamped(&draft.module, draft.values.clone(), before);
            }
            Ok(())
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
                    if let Err(e) = alerts::stuck_refunds(&records, &org).await {
                        tracing::warn!(org, error = %e.message, "refund round failed");
                    }
                    if let Err(e) = orders::stuck(&records, &org).await {
                        tracing::warn!(org, error = %e.message, "order refund round failed");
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
            if ev.source == "hr" {
                return salaries::take(records, ev).await.map_err(|e| e.message);
            }
            if ev.source != records.def.id {
                return intake::take(records, ev).await.map_err(|e| e.message);
            }
            history::keep(records, ev).await.map_err(|e| e.message)?;
            steps::keep(records, ev).await.map_err(|e| e.message)?;
            salaries::on_run(records, ev).await.map_err(|e| e.message)?;
            alerts::raise(records, ev)
                .await
                .map(|_| ())
                .map_err(|e| e.message)
        })
    }

    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        routes::router(self)
            .merge(api::router())
            .merge(money_api::router())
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
