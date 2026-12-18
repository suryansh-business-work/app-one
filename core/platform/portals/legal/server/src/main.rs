//! The Legal portal (legal.dashapp.cloud). The definition (`../portal.json`) holds the records; this crate adds what
//! a plain record write cannot express: reference numbers, the versions every edit of a document or policy keeps,
//! templates with variables, signing by email with its evidence (and the lock that follows), PDFs, acceptances per
//! wording, the emails people get, the grievance and appeal decisions, reminders, and the public legal pages.

mod copies;
mod html;
mod intake;
mod mail;
mod pdf;
mod routes;
mod rules;
mod settings;
mod signing;
#[cfg(test)]
mod tests;
mod tools;
mod work;

use axum::Router;
use portal_engine::extension::Extension;
use portal_engine::http::AppState;
use portal_engine::links::PublicPage;
use portal_engine::mail::MailOutbox;
use portal_engine::mcp::McpTool;
use portal_engine::schedule::Schedule;
use std::process::ExitCode;
use std::sync::Arc;

pub struct Legal;

impl Extension for Legal {
    fn routes(self: Arc<Self>) -> Router<AppState> {
        routes::router(self)
    }

    fn public_routes(self: Arc<Self>) -> Router<AppState> {
        signing::public_router()
            .merge(copies::public_router())
            .merge(intake::router())
    }

    fn public_pages(self: Arc<Self>) -> Vec<PublicPage> {
        vec![signing::page(), copies::page()]
    }

    fn schedules(self: Arc<Self>) -> Vec<Schedule> {
        vec![work::schedule()]
    }

    fn mail_outbox(&self) -> Option<MailOutbox> {
        Some(mail::outbox())
    }

    fn mcp_tools(self: Arc<Self>) -> Vec<McpTool> {
        tools::tools()
    }
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    portal_engine::run_with(DEFINITION, Some(Arc::new(Legal)))
}
