//! A portal that needs more than its definition (the integrations portal) adds an [`Extension`]: extra API routes,
//! extra event bindings and its own handling of events. Everything else (sign-in, tenancy, records, outbox, MCP) stays
//! the engine's.

use crate::events::Envelope;
use crate::http::AppState;
use crate::records::Records;
use axum::Router;
use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;

pub type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

pub trait Extension: Send + Sync + 'static {
    /// Runs once MongoDB is ready (indexes, migrations).
    fn init<'a>(&'a self, _records: &'a Records) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async { Ok(()) })
    }

    /// More routing keys for this portal's queue.
    fn bindings(&self) -> Vec<String> {
        Vec::new()
    }

    /// Every event, after tenancy and reactions. An error sends the event to the dead-letter queue.
    fn on_event<'a>(
        &'a self,
        _records: &'a Records,
        _ev: &'a Envelope,
    ) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async { Ok(()) })
    }

    /// A Content-Security-Policy that replaces the engine's strict default, for pages that load outside images or scripts.
    fn csp(&self) -> Option<&'static str> {
        None
    }

    /// Routes under `/api`, behind the same write guard (x-portal-request header, own origin) as the engine's.
    fn routes(self: Arc<Self>) -> Router<AppState> {
        Router::new()
    }

    /// Public write routes under `/api` that browsers on other sites call directly (an analytics snippet, a pop-up
    /// "seen"): they skip the write guard and answer CORS for any origin, without credentials (preflight included).
    /// So they must never act on the session cookie: they authenticate with a key the caller sends, or take only
    /// anonymous input, rate limited with `AppState::limiter`. Paths must not overlap `routes`.
    fn public_routes(self: Arc<Self>) -> Router<AppState> {
        Router::new()
    }
}
