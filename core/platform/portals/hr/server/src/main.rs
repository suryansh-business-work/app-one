//! The HR portal (hr.dashapp.cloud). The engine runs its records, sign-in, events and reactions (`../portal.json`);
//! this crate adds the HR desk: hiring, job and pay changes, exits and rehires with history, leave balances and
//! decisions, bank-detail changes and monthly payroll runs.

mod bank;
mod routes;
mod rules;
mod store;
#[cfg(test)]
mod tests;

use futures::FutureExt;
use mongodb::bson::{Bson, doc};
use portal_engine::events::Envelope;
use portal_engine::extension::{BoxFuture, Extension};
use portal_engine::records::{Actor, Records};
use portal_engine::seal::{BANK_TRANSIT_VAR, Sealer};
use std::process::ExitCode;
use std::sync::Arc;
use std::time::Duration;

/// The Employee portal's leave requests: their days change balances, which HR keeps on the employee record.
const LEAVE_EVENTS: [&str; 2] = [
    "employee.leave-requests.created",
    "employee.leave-requests.updated",
];

/// Who the background work acts as.
const SYSTEM: &str = "hr@events";

/// The HR extension; `sealer` seals bank account numbers (`bank.rs`), `transit` opens the ones that the Employee
/// portal sealed for HR (`BANK_TRANSIT_KEY`, in these two portals only).
pub struct Hr {
    pub sealer: Sealer,
    pub transit: Sealer,
}

impl Extension for Hr {
    fn init<'a>(&'a self, records: &'a Records) -> BoxFuture<'a, Result<(), String>> {
        let sweeping = records.clone();
        // Hourly: people whose last working day has passed leave (status exited, with a history entry).
        tokio::spawn(async move {
            let mut tick = tokio::time::interval(Duration::from_secs(3600));
            loop {
                tick.tick().await;
                if let Err(e) = sweep_all(&sweeping).await {
                    tracing::warn!(error = %e, "exit sweep failed");
                }
            }
        });
        async move {
            // Plain account numbers from before sealing: sealed before the API serves.
            let moved = bank::migrate(records, &self.sealer)
                .await
                .map_err(|e| e.message)?;
            if moved > 0 {
                tracing::info!(moved, "sealed stored bank account numbers");
            }
            Ok(())
        }
        .boxed()
    }

    fn bindings(&self) -> Vec<String> {
        LEAVE_EVENTS.iter().map(|e| (*e).to_owned()).collect()
    }

    fn on_event<'a>(
        &'a self,
        records: &'a Records,
        ev: &'a Envelope,
    ) -> BoxFuture<'a, Result<(), String>> {
        async move {
            if ev.kind == bank::CHANGE_EVENT {
                return bank::on_change(records, &self.sealer, &self.transit, ev)
                    .await
                    .map_err(|e| e.message);
            }
            if !LEAVE_EVENTS.contains(&ev.kind.as_str()) {
                return Ok(());
            }
            let email = ev
                .data
                .pointer("/values/employee")
                .and_then(|v| v.as_str())
                .unwrap_or_default();
            let actor = Actor {
                email: SYSTEM.into(),
                hops: ev.hops + 1,
            };
            match store::employee_by_email(records, &ev.org_id, email).await {
                Ok(Some(emp)) => store::refresh_balances(records, &ev.org_id, &emp.id, &actor)
                    .await
                    .map(|_| ())
                    .map_err(|e| e.message),
                Ok(None) => Ok(()),
                Err(e) => Err(e.message),
            }
        }
        .boxed()
    }

    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        routes::router(self)
    }
}

/// Closes due notices in every organization that has someone on notice.
async fn sweep_all(records: &Records) -> Result<(), String> {
    let orgs = records
        .coll("employees")
        .distinct(
            "orgId",
            doc! { "values.status": "on-notice", "deletedAt": Bson::Null },
        )
        .await
        .map_err(|e| e.to_string())?;
    let actor = Actor::person(SYSTEM);
    for org in orgs.iter().filter_map(Bson::as_str) {
        store::sweep_exits(records, org, &actor)
            .await
            .map_err(|e| e.message)?;
    }
    Ok(())
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    if std::env::args().nth(1).as_deref() == Some("healthcheck") {
        return portal_engine::run_with(DEFINITION, None);
    }
    let keys = Sealer::from_env(bank::KEY_VAR)
        .and_then(|sealer| Ok((sealer, Sealer::from_env(BANK_TRANSIT_VAR)?)));
    let (sealer, transit) = match keys {
        Ok(k) => k,
        Err(e) => {
            eprintln!("{e}");
            return ExitCode::FAILURE;
        }
    };
    portal_engine::run_with(DEFINITION, Some(Arc::new(Hr { sealer, transit })))
}
