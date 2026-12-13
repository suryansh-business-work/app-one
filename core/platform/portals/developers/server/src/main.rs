//! The Developers portal (developers.dashapp.cloud). The definition (`../portal.json`) holds the records; this crate
//! adds API keys (made, rotated and revoked here, shown once, stored only as a hash), the key check
//! `GET /api/v1/whoami` that writes the request log, and the request log's figures.

mod keys;
mod routes;
mod stats;
#[cfg(test)]
mod tests;

use portal_engine::extension::{BoxFuture, Extension};
use portal_engine::records::Records;
use std::process::ExitCode;
use std::sync::Arc;

pub struct Developers;

impl Extension for Developers {
    fn init<'a>(&'a self, records: &'a Records) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            use mongodb::IndexModel;
            use mongodb::bson::doc;
            records
                .db
                .collection::<mongodb::bson::Document>(routes::HASHES)
                .create_index(
                    IndexModel::builder()
                        .keys(doc! { "org": 1, "key": 1 })
                        .build(),
                )
                .await
                .map(|_| ())
                .map_err(|e| e.to_string())
        })
    }

    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        routes::router(self)
    }
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    portal_engine::run_with(DEFINITION, Some(Arc::new(Developers)))
}
