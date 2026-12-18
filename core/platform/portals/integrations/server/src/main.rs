//! The Integrations portal (integrations.dashapp.cloud): each organization's WhatsApp, SMS, calling, email, social
//! and maps providers. The engine runs records, sign-in and events; this crate adds connections and sending.

mod adapters;
mod ai;
#[cfg(test)]
mod ai_tests;
mod analytics;
mod chat;
mod code;
mod dispatch;
mod domains;
mod email;
mod http;
mod inbound;
#[cfg(test)]
mod inbound_tests;
mod lookups;
#[cfg(test)]
mod lookups_tests;
mod maps;
mod messaging;
#[cfg(test)]
mod mock_tests;
mod oauth;
mod providers;
mod requests;
mod routes;
mod storage;
mod store;
mod stores;
mod transfer;
mod vault;
mod voice;

use portal_engine::events::Envelope;
use portal_engine::extension::{BoxFuture, Extension};
use portal_engine::records::Records;
use std::process::ExitCode;
use std::sync::Arc;

#[derive(Clone)]
pub struct Integrations {
    pub vault: vault::Vault,
    pub ctx: http::Ctx,
    /// How many questions to models and lookups run at once; the rest wait their turn.
    pub asking: Arc<tokio::sync::Semaphore>,
}

/// Questions to models answered at the same time.
pub const ASKING: usize = 32;

impl Extension for Integrations {
    fn init<'a>(&'a self, records: &'a Records) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move { store::init(&records.db).await.map_err(|e| e.to_string()) })
    }

    /// Send requests from other portals. The super admin's answers to integration requests (`superadmin.#`) come
    /// to every portal already.
    fn bindings(&self) -> Vec<String> {
        dispatch::bindings()
    }

    fn on_event<'a>(
        &'a self,
        records: &'a Records,
        ev: &'a Envelope,
    ) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            if ev.kind == inbound::SNAPSHOT {
                return inbound::on_snapshot(self, records, ev).await;
            }
            if ev.kind == requests::ANSWER {
                return requests::answer(records, ev).await;
            }
            if dispatch::is_ai_request(ev) {
                // A model takes up to two minutes: answer on the side, so codes and messages are not held up.
                let (ext, records, ev) = (self.clone(), records.clone(), ev.clone());
                tokio::spawn(async move {
                    let _turn = ext.asking.clone().acquire_owned().await;
                    if let Err(e) = dispatch::answer(&ext, &records, &ev).await {
                        tracing::error!(org = %ev.org_id, request = %ev.id, error = %e, "answering an AI request failed");
                    }
                });
                return Ok(());
            }
            if dispatch::is_lookup(ev) {
                // On the side too: a mailbox's own server may keep an email check waiting for a minute.
                let (ext, records, ev) = (self.clone(), records.clone(), ev.clone());
                tokio::spawn(async move {
                    if let Err(e) = dispatch::look_up(&ext, &records, &ev).await {
                        tracing::error!(org = %ev.org_id, request = %ev.id, error = %e, "answering a lookup failed");
                    }
                });
                return Ok(());
            }
            dispatch::handle(self, records, ev).await
        })
    }

    /// Map previews: OpenStreetMap-style tiles and Google or Mapbox static images come from the provider.
    fn csp(&self) -> Option<&'static str> {
        Some(CSP)
    }

    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        routes::router(self.clone()).merge(inbound::routes(self))
    }

    /// Where WhatsApp providers post the messages people send.
    fn public_routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        inbound::public_routes(self)
    }
}

const CSP: &str = "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; \
connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'";

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    if std::env::args().nth(1).as_deref() == Some("healthcheck") {
        return portal_engine::run_with(DEFINITION, None);
    }
    let dev = std::env::var("PORTAL_DEV").is_ok_and(|v| v == "1" || v == "true");
    let key = match std::env::var("INTEGRATIONS_KEY") {
        Ok(k) => k,
        // Development only: a fixed key, so local data survives restarts. Refused with an https origin by the engine.
        Err(_) if dev => portal_engine::seal::DEV_KEY.to_owned(),
        Err(_) => {
            eprintln!("INTEGRATIONS_KEY is required (openssl rand -base64 32)");
            return ExitCode::FAILURE;
        }
    };
    let vault = match vault::Vault::from_base64(&key) {
        Ok(v) => v,
        Err(e) => {
            eprintln!("{e}");
            return ExitCode::FAILURE;
        }
    };
    let origin = std::env::var("PUBLIC_ORIGIN").unwrap_or_else(|_| {
        format!(
            "http://localhost:{}",
            std::env::var("PORT").unwrap_or_else(|_| "9116".into())
        )
    });
    voice::init(&origin, key.as_bytes());
    portal_engine::run_with(
        DEFINITION,
        Some(Arc::new(Integrations {
            vault,
            ctx: http::Ctx::new(),
            asking: Arc::new(tokio::sync::Semaphore::new(ASKING)),
        })),
    )
}
