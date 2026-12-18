//! The Website portal (website.dashapp.cloud). The definition (`../portal.json`) holds the records: sites, pages,
//! components, collection entries, the blog, newsroom and solutions, job posts and applications, navigation,
//! subscribers and form submissions. This crate adds what records cannot do: the designer's drafts, publishing and
//! versions, preview links, each site's design system and code, what search engines get, scheduled posts going live,
//! careers rules (a job's standing, applying, counts), the website's pictures, and the public API the organization's
//! live site reads and posts to.

mod content;
mod guards;
mod images;
mod preview;
mod public;
mod routes;
mod rules;
mod seo;
mod store;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_sites;
mod tools;
mod usage;

use axum::Router;
use axum::routing::get;
use portal_engine::error::ApiResult;
use portal_engine::extension::{BoxFuture, Draft, Extension};
use portal_engine::http::AppState;
use portal_engine::mcp::McpTool;
use portal_engine::records::Records;
use portal_engine::schedule::Schedule;
use std::process::ExitCode;
use std::sync::Arc;
use std::time::Duration;

pub struct Website;

impl Extension for Website {
    fn init<'a>(&'a self, records: &'a Records) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            store::ensure_indexes(&records.db)
                .await
                .map_err(|e| e.to_string())
        })
    }

    fn before_write<'a>(
        &'a self,
        records: &'a Records,
        draft: &'a mut Draft,
    ) -> BoxFuture<'a, ApiResult<()>> {
        Box::pin(guards::check(records, draft))
    }

    fn schedules(self: Arc<Self>) -> Vec<Schedule> {
        vec![Schedule::every(
            "website.publish-due",
            Duration::from_secs(60),
            |records| async move { content::publish_due(&records).await },
        )]
    }

    fn mcp_tools(self: Arc<Self>) -> Vec<McpTool> {
        tools::all()
    }

    /// Designs and previews show images from anywhere on https (a page's pictures live on the site's own CDN).
    fn csp(&self) -> Option<&'static str> {
        Some(CSP)
    }

    fn routes(self: Arc<Self>) -> Router<AppState> {
        routes::router(self)
    }

    /// The live site's API: visitors' browsers call it from the organization's own domain (CORS, no write guard).
    fn public_routes(self: Arc<Self>) -> Router<AppState> {
        public::router(self)
    }

    /// The pictures of the organization's websites, for its live sites to show.
    fn root_routes(self: Arc<Self>) -> Router<AppState> {
        Router::new().route("/media/{org}/{id}", get(images::show))
    }
}

const CSP: &str = "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; \
connect-src 'self'; frame-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'";

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    portal_engine::run_with(DEFINITION, Some(Arc::new(Website)))
}
