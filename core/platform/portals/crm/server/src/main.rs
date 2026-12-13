//! The CRM portal (crm.dashapp.cloud). The definition (`../portal.json`) holds the records; this crate adds what
//! the generic pages cannot do: the lead pipeline with its configurable stages and stage history, custom lead
//! fields, the lead quality score (models with drafts and versions, evidence, automatic checks), the leads dashboard,
//! funnel and quality analytics, lead research, moving and importing leads, the email verifier, email-template
//! rendering and broadcasts.

mod analytics;
mod checks;
mod quality;
mod routes;
mod rules;
mod stages;
mod store;
#[cfg(test)]
mod tests;

use portal_engine::extension::{BoxFuture, Extension};
use portal_engine::records::Records;
use std::process::ExitCode;
use std::sync::Arc;

/// Where the email verifier asks whether a domain takes mail (DNS over HTTPS, JSON answers).
const DNS_URL: &str = "https://cloudflare-dns.com/dns-query";

pub struct Crm {
    pub http: reqwest::Client,
    /// DNS-over-HTTPS endpoint (`CRM_DNS_URL`); tests point it at a local mock.
    pub dns: String,
}

impl Crm {
    pub fn new(dns: impl Into<String>) -> Self {
        Self {
            http: reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(8))
                .redirect(reqwest::redirect::Policy::limited(5))
                .user_agent("dashapp-crm/1.0 (+https://dashapp.cloud)")
                .build()
                .unwrap_or_default(),
            dns: dns.into(),
        }
    }
}

impl Extension for Crm {
    fn init<'a>(&'a self, records: &'a Records) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            store::ensure_indexes(&records.db)
                .await
                .map_err(|e| e.to_string())
        })
    }

    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        routes::router(self)
    }
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    let dns = std::env::var("CRM_DNS_URL").unwrap_or_else(|_| DNS_URL.to_owned());
    portal_engine::run_with(DEFINITION, Some(Arc::new(Crm::new(dns))))
}
