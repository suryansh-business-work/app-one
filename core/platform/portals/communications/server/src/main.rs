//! The Communications portal (communications.dashapp.cloud). The definition (`../portal.json`) holds the records:
//! messages, templates and fragments, mail preferences, mailboxes, Slack, OTP logs and calls. This crate adds the
//! routes that work across them: rendering and sending email templates through their fragment, the email
//! dashboard and template usage from the message log, mail preferences (who may switch what off, who is opted out
//! now), OTP analytics and the calls dashboard. Sending itself stays with Integrations: a message saved as
//! `queued` is what it sends, so every message obeys the mail preferences on its way to `queued`.

mod routes;
mod rules;
#[cfg(test)]
mod tests;

use portal_engine::error::ApiResult;
use portal_engine::extension::{BoxFuture, Draft, Extension, WriteKind};
use portal_engine::records::Records;
use serde_json::{Value, json};
use std::process::ExitCode;
use std::sync::Arc;

pub struct Communications;

impl Extension for Communications {
    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        routes::router(self)
    }

    /// Whoever queues a message (a person, another portal's campaign, a retry), the people who switched its kind off
    /// do not get it: they are taken out, and a message nobody is left for is logged as skipped with the reason.
    fn before_write<'a>(
        &'a self,
        records: &'a Records,
        draft: &'a mut Draft,
    ) -> BoxFuture<'a, ApiResult<()>> {
        Box::pin(async move {
            if draft.module != "messages"
                || !matches!(draft.kind, WriteKind::Create | WriteKind::Update)
                || draft.text("status") != "queued"
            {
                return Ok(());
            }
            let (channel, category) = (
                draft.text("channel").to_owned(),
                draft.text("category").to_owned(),
            );
            if !rules::is_optional_category(&category)
                || !matches!(channel.as_str(), "email" | "whatsapp")
            {
                return Ok(());
            }
            let changes = routes::changes(records, &draft.org).await?;
            match rules::still_wanted(&changes, &channel, draft.text("recipient"), &category) {
                None => {}
                Some(kept) if kept.is_empty() => {
                    draft.values.insert("status".into(), json!("skipped"));
                    draft.values.insert(
                        "error".into(),
                        Value::String(rules::opted_out_reason(&channel, &category)),
                    );
                }
                Some(kept) => {
                    draft
                        .values
                        .insert("recipient".into(), Value::String(kept.join(", ")));
                }
            }
            Ok(())
        })
    }
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    portal_engine::run_with(DEFINITION, Some(Arc::new(Communications)))
}
