//! The Website portal (website.dashapp.cloud). The definition (`../portal.json`) holds the records: sites, pages,
//! components, collection entries, the blog, newsroom and solutions, job posts and applications, navigation,
//! subscribers and form submissions. This crate adds what records cannot do: the designer's drafts, publishing and
//! versions, each site's design system and code, careers rules (a job's standing, applying, counts), and the public
//! API the organization's live site reads and posts to.

mod public;
mod routes;
mod rules;
mod store;
#[cfg(test)]
mod tests;

use portal_engine::extension::{BoxFuture, Extension};
use portal_engine::records::Records;
use std::process::ExitCode;
use std::sync::Arc;

pub struct Website;

impl Extension for Website {
    fn init<'a>(&'a self, records: &'a Records) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            store::ensure_indexes(&records.db)
                .await
                .map_err(|e| e.to_string())
        })
    }

    /// Designs and previews show images from anywhere on https (a page's pictures live on the site's own CDN).
    fn csp(&self) -> Option<&'static str> {
        Some(CSP)
    }

    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        routes::router(self)
    }

    /// The live site's API: visitors' browsers call it from the organization's own domain (CORS, no write guard).
    fn public_routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        public::router(self)
    }
}

const CSP: &str = "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; \
connect-src 'self'; frame-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'";

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    portal_engine::run_with(DEFINITION, Some(Arc::new(Website)))
}
