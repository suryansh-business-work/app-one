//! The Localization portal (localization.dashapp.cloud): the languages of every portal. Portals tell which English
//! texts they show (`catalog`); people and AI translate them (`store`, `translate`), the organization's own words
//! included; the approved ones go back to the portals by event (`publish`), which serve them to their web apps
//! (`engine/src/i18n.rs`). The glossary and the list of releases are records of the definition, `../portal.json`.

mod catalog;
mod check;
mod languages;
mod mcp;
mod publish;
mod routes;
mod store;
#[cfg(test)]
mod tests;
mod translate;

use portal_engine::ai::PromptDef;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::events::{Envelope, OUTBOX};
use portal_engine::extension::{BoxFuture, Draft, Extension, WriteKind};
use portal_engine::http::AppState;
use portal_engine::i18n::{REQUEST_EVENT, SCREEN_TEXTS_SUFFIX};
use portal_engine::jobs::JobKind;
use portal_engine::mcp::McpTool;
use portal_engine::records::Records;
use portal_engine::schedule::Schedule;
use portal_engine::values::FieldErrors;
use serde_json::json;
use std::process::ExitCode;
use std::sync::Arc;
use std::time::Duration;

const SNAPSHOT: &str = "platform.snapshot.requested";
const LISTS_SUFFIX: &str = ".option-lists.updated";

#[derive(Default)]
pub struct Localization {
    pub catalog: catalog::Cache,
}

impl Extension for Localization {
    fn init<'a>(&'a self, records: &'a Records) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            store::ensure_indexes(records)
                .await
                .map_err(|e| e.to_string())?;
            if !records.events {
                return Ok(());
            }
            // Portals tell their texts when they start; this asks the ones that were there first.
            let ask = Envelope::new(
                REQUEST_EVENT,
                "localization",
                "",
                "",
                0,
                json!({ "title": "Texts of the screens" }),
            );
            records
                .db
                .collection(OUTBOX)
                .insert_one(ask.outbox_doc())
                .await
                .map(|_| ())
                .map_err(|e| e.to_string())
        })
    }

    fn bindings(&self) -> Vec<String> {
        vec![
            format!("*{SCREEN_TEXTS_SUFFIX}"),
            format!("*{LISTS_SUFFIX}"),
            SNAPSHOT.into(),
        ]
    }

    fn on_event<'a>(
        &'a self,
        records: &'a Records,
        ev: &'a Envelope,
    ) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            match ev.kind.as_str() {
                SNAPSHOT => publish::answer(records, &ev.source)
                    .await
                    .map_err(|e| e.message),
                k if k.ends_with(SCREEN_TEXTS_SUFFIX) => {
                    if catalog::told(records, ev).await? {
                        // A translation may have waited for its text to come back.
                        languages::mark_all(records).await.map_err(|e| e.message)?;
                    }
                    Ok(())
                }
                k if k.ends_with(LISTS_SUFFIX) => catalog::list_told(records, ev).await,
                _ => Ok(()),
            }
        })
    }

    /// A glossary word that is translated needs the language and the translation.
    fn before_write<'a>(
        &'a self,
        _records: &'a Records,
        draft: &'a mut Draft,
    ) -> BoxFuture<'a, ApiResult<()>> {
        Box::pin(async move {
            let saves = matches!(draft.kind, WriteKind::Create | WriteKind::Update);
            if draft.module != "glossary" || !saves || draft.text("rule") == "keep" {
                return Ok(());
            }
            let mut errors = FieldErrors::new();
            for (key, why) in [
                ("language", "Say for which language."),
                ("translation", "Write how it is translated."),
            ] {
                if draft.text(key).trim().is_empty() {
                    errors.insert(key.into(), why.into());
                }
            }
            if errors.is_empty() {
                Ok(())
            } else {
                Err(ApiError::invalid(errors))
            }
        })
    }

    fn routes(self: Arc<Self>) -> axum::Router<AppState> {
        routes::router(self)
    }

    fn mcp_tools(self: Arc<Self>) -> Vec<McpTool> {
        mcp::tools(&self)
    }

    fn jobs(self: Arc<Self>) -> Vec<JobKind> {
        vec![
            JobKind::new(translate::JOB, move |ctx| {
                translate::step(self.clone(), ctx)
            })
            .shared(),
        ]
    }

    fn schedules(self: Arc<Self>) -> Vec<Schedule> {
        let other = self.clone();
        vec![
            Schedule::every(
                "publish-approved",
                Duration::from_secs(30),
                move |records| {
                    let ext = self.clone();
                    async move { publish::due(&ext, &records).await }
                },
            ),
            Schedule::every("translate-new", Duration::from_secs(300), move |records| {
                let ext = other.clone();
                async move { translate::due(&ext, &records).await }
            }),
        ]
    }

    fn ai_prompts(&self) -> Vec<PromptDef> {
        translate::prompts()
    }
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    portal_engine::run_with(DEFINITION, Some(Arc::new(Localization::default())))
}
