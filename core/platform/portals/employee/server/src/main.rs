//! The Employee portal (employee.dashapp.cloud): self-service for every employee. The definition (`../portal.json`)
//! holds the records, which HR's events keep filled; this crate adds the routes that act on the signed-in person's
//! own record across modules: asking for leave with the days counted, the team calendar, contact details, target
//! reports and bank-account changes.

mod routes;
mod rules;
#[cfg(test)]
mod tests;

use axum::http::StatusCode;
use futures::{FutureExt, TryStreamExt};
use mongodb::bson::{Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::extension::{BoxFuture, Draft, Extension, Via, WriteKind};
use portal_engine::records::Records;
use portal_engine::seal::{self, Sealer};
use std::process::ExitCode;
use std::sync::Arc;

pub struct Employee {
    /// `BANK_TRANSIT_KEY`, shared with the HR portal only: seals a new account number for HR's vault.
    pub transit: Sealer,
}

/// Masks full account numbers left in bank changes by earlier versions; HR's vault already holds them.
async fn mask_old_numbers(records: &Records) -> Result<usize, mongodb::error::Error> {
    let changes = records.coll("bank-changes");
    let old: Vec<Document> = changes
        .find(doc! { "values.accountNumber": { "$regex": "^[0-9]+$" } })
        .await?
        .try_collect()
        .await?;
    for d in &old {
        let number = d
            .get_document("values")
            .and_then(|v| v.get_str("accountNumber"))
            .unwrap_or_default();
        changes
            .update_one(
                doc! { "_id": d.get_str("_id").unwrap_or_default() },
                doc! { "$set": { "values.accountNumber": seal::mask(number) } },
            )
            .await?;
    }
    Ok(old.len())
}

/// An expense claim is the employee's only until Finance decides: nobody sets its status here (Finance's event
/// does), and a decided claim stays as it was decided.
fn check_claim(draft: &Draft) -> ApiResult<()> {
    if draft.module != "expense-claims" || draft.via == Via::Reaction {
        return Ok(());
    }
    let locked = draft.current.is_some() && draft.was("status") != "submitted";
    if locked {
        return Err(ApiError::new(
            StatusCode::CONFLICT,
            "Finance has already decided this claim, so it cannot change. Send a new claim instead.",
        ));
    }
    let writes = matches!(draft.kind, WriteKind::Create | WriteKind::Update);
    if writes && !matches!(draft.text("status"), "" | "submitted") {
        return Err(ApiError::forbidden(
            "Only Finance decides an expense claim, on the Finance portal.",
        ));
    }
    Ok(())
}

impl Extension for Employee {
    fn before_write<'a>(
        &'a self,
        _records: &'a Records,
        draft: &'a mut Draft,
    ) -> BoxFuture<'a, ApiResult<()>> {
        async move { check_claim(draft) }.boxed()
    }

    fn init<'a>(&'a self, records: &'a Records) -> BoxFuture<'a, Result<(), String>> {
        async move {
            let masked = mask_old_numbers(records).await.map_err(|e| e.to_string())?;
            if masked > 0 {
                tracing::info!(masked, "masked stored bank account numbers");
            }
            Ok(())
        }
        .boxed()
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
    let transit = match Sealer::from_env(seal::BANK_TRANSIT_VAR) {
        Ok(s) => s,
        Err(e) => {
            eprintln!("{e}");
            return ExitCode::FAILURE;
        }
    };
    portal_engine::run_with(DEFINITION, Some(Arc::new(Employee { transit })))
}
