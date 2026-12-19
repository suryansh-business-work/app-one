//! The Analytics portal (analytics.dashapp.cloud). Goals, reports, revenue, provider costs, test runs, alerts and mail
//! subscribers are records of its definition, `../portal.json`. This extension adds what records cannot do: an
//! ingestion API for an organization's own apps and websites, the product views computed from those events, the
//! business dashboards, dashboards people build themselves from what every portal tells, insights, and the hourly
//! alert checks and scheduled mails.

mod access;
mod activity;
mod alerts;
mod audit;
mod boards;
mod business;
mod dashboards;
mod erase;
mod explain;
mod explorer;
mod formula;
mod google;
mod habits;
mod health;
mod heatmap;
mod history;
mod ingest;
mod insights;
mod intake;
mod kept;
mod known;
mod letter;
mod live;
mod mails;
mod mcp;
mod mcp_boards;
mod mcp_data;
mod mcp_plan;
mod mcp_targets;
mod metrics;
mod notes;
mod paths;
mod period;
mod plan;
mod planner;
mod predictions;
mod product;
mod reports;
mod routes;
mod rules;
mod settings;
mod store;
mod target_reminders;
mod targets;
mod team_targets;
mod templates;
#[cfg(test)]
mod tests;
mod traffic;
mod visit;
mod worktime;
mod zones;

use portal_engine::ai::PromptDef;
use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::extension::{BoxFuture, Draft, Extension, WriteKind};
use portal_engine::http::AppState;
use portal_engine::mcp::McpTool;
use portal_engine::records::Records;
use portal_engine::schedule::{self, Schedule};
use std::process::ExitCode;
use std::sync::Arc;
use std::time::Duration;

/// How often the scheduler looks for due alerts and mails, and how long it waits after start.
const TICK: Duration = Duration::from_secs(5 * 60);
const FIRST_TICK: Duration = Duration::from_secs(60);

pub struct Analytics {
    /// The portal's public origin, for the link in a mail.
    origin: String,
    /// Off in tests, which drive alerts and mails by hand.
    scheduler: bool,
}

impl Analytics {
    pub fn new(origin: String, scheduler: bool) -> Self {
        Self { origin, scheduler }
    }
}

/// How often old events are looked for.
const SWEEP: Duration = Duration::from_secs(6 * 60 * 60);

/// Deletes what each organization no longer keeps. One that fails does not stop the others.
async fn sweep(records: &Records) -> Result<(), String> {
    for org in schedule::orgs(records).await? {
        match settings::sweep(&records.db, &org, store::now()).await {
            Ok((0, 0)) => {}
            Ok((events, sessions)) => {
                tracing::info!(org, events, sessions, "old tracking data deleted");
            }
            Err(e) => tracing::error!(error = %e, org, "deleting old tracking data failed"),
        }
        if let Err(e) = health::sweep(&records.db, &org, store::now()).await {
            tracing::error!(error = %e, org, "deleting old tracking counts failed");
        }
    }
    Ok(())
}

/// One pass of the scheduler: every due alert, then every due mail and target reminder.
pub async fn tick(records: &Records, origin: &str) -> (usize, usize) {
    let now = store::now();
    let origin = origin.trim_end_matches('/').to_owned();
    let link = |org: &str| format!("{origin}/o/{org}");
    let checked = alerts::check_due(records, now, link).await;
    let sent = mails::run_due(records, now, link).await;
    let reminded = target_reminders::run_due(records, now, link).await;
    (checked, sent + reminded)
}

impl Extension for Analytics {
    fn init<'a>(&'a self, records: &'a Records) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            store::ensure_indexes(&records.db)
                .await
                .map_err(|e| e.to_string())?;
            if self.scheduler {
                let records = records.clone();
                let origin = self.origin.clone();
                tokio::spawn(async move {
                    tokio::time::sleep(FIRST_TICK).await;
                    let mut every = tokio::time::interval(TICK);
                    loop {
                        every.tick().await;
                        let (checked, sent) = tick(&records, &origin).await;
                        if checked + sent > 0 {
                            tracing::info!(checked, sent, "analytics scheduler");
                        }
                    }
                });
            }
            Ok(())
        })
    }

    fn on_event<'a>(
        &'a self,
        records: &'a Records,
        ev: &'a Envelope,
    ) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            if ev.kind == "superadmin.org.deleted"
                && let Some(slug) = ev.data.get("slug").and_then(serde_json::Value::as_str)
            {
                store::close_org(&records.db, slug)
                    .await
                    .map_err(|e| e.to_string())?;
            }
            worktime::hear(&records.db, ev)
                .await
                .map_err(|e| e.to_string())?;
            activity::count(records, ev).await
        })
    }

    /// What the other portals are made of: which of their records can be counted, and by what.
    fn definitions(&self) -> bool {
        true
    }

    fn ai_prompts(&self) -> Vec<PromptDef> {
        explain::prompts()
    }

    fn before_write<'a>(
        &'a self,
        records: &'a Records,
        draft: &'a mut Draft,
    ) -> BoxFuture<'a, ApiResult<()>> {
        Box::pin(async move {
            let saved = matches!(draft.kind, WriteKind::Create | WriteKind::Update);
            if draft.module == "alerts" && saved {
                dashboards::check_alert(records, draft).await?;
                alerts::check_channel(draft)?;
            }
            if draft.module == "sources" && saved {
                google::check_source(draft)?;
            }
            Ok(())
        })
    }

    fn schedules(self: Arc<Self>) -> Vec<Schedule> {
        vec![
            Schedule::every("analytics.sweep", SWEEP, |records| async move {
                sweep(&records).await
            })
            .lease(Duration::from_secs(30 * 60)),
        ]
    }

    fn mcp_tools(self: Arc<Self>) -> Vec<McpTool> {
        mcp::tools()
    }

    fn routes(self: Arc<Self>) -> axum::Router<AppState> {
        routes::router()
    }

    fn public_routes(self: Arc<Self>) -> axum::Router<AppState> {
        routes::public_router()
    }
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    if std::env::args().nth(1).as_deref() == Some("healthcheck") {
        return portal_engine::run_with(DEFINITION, None);
    }
    let origin = std::env::var("PUBLIC_ORIGIN").unwrap_or_default();
    portal_engine::run_with(DEFINITION, Some(Arc::new(Analytics::new(origin, true))))
}
