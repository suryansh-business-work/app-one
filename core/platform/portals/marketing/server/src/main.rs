//! The Marketing portal (marketing.dashapp.cloud). Most of it is its definition, `../portal.json`; this crate adds
//! what records alone cannot do: short-link redirects and click statistics, audience lists, outreach sequences,
//! coupons, sending campaigns, the publishing calendar and approvals, the social inbox, mail preferences, app pop-ups, analytics and the
//! scheduled jobs behind them.

mod ai_studio;
mod analytics;
mod api_audiences;
mod api_campaigns;
mod api_coupons;
mod api_insights;
mod api_links;
mod api_outreach;
mod api_planner;
mod api_preferences;
mod api_public;
mod api_social;
mod audiences;
mod campaign_engine;
mod campaigns;
mod common;
mod coupons;
mod engagement;
mod followups;
mod jobs;
mod links;
mod mcp;
mod mcp_planner;
mod planner;
mod push;
mod rules;
mod sequences;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_campaigns;
#[cfg(test)]
mod tests_engagement;
#[cfg(test)]
mod tests_planner;
mod util;

use common::{
    CLICKS, MEMBERS, POPUP_SEEN, PREFERENCE_EVENTS, REDEMPTIONS, RUNS, SNAPSHOTS, STAGE_MOVES,
};
use mongodb::IndexModel;
use mongodb::bson::{Document, doc};
use portal_engine::ai::PromptDef;
use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::extension::{BoxFuture, Draft, Extension};
use portal_engine::mcp::McpTool;
use portal_engine::records::Records;
use portal_engine::schedule::Schedule;
use serde_json::Value;
use std::process::ExitCode;
use std::sync::Arc;
use std::time::Duration;

pub struct Marketing {
    /// Where the portal is served, for links in emails. None in tests: the jobs do not start.
    pub origin: Option<String>,
}

pub async fn ensure_indexes(db: &mongodb::Database) -> Result<(), mongodb::error::Error> {
    let index = |keys: Document| IndexModel::builder().keys(keys).build();
    let plan: [(&str, Vec<Document>); 16] = [
        (
            CLICKS,
            vec![
                doc! { "orgId": 1, "link": 1, "at": -1 },
                doc! { "orgId": 1, "at": 1 },
            ],
        ),
        (RUNS, vec![doc! { "orgId": 1, "startedAt": -1 }]),
        (
            STAGE_MOVES,
            vec![doc! { "orgId": 1, "contact": 1, "at": -1 }],
        ),
        (
            api_outreach::SENDS,
            vec![doc! { "orgId": 1, "sequence": 1, "at": -1 }],
        ),
        (PREFERENCE_EVENTS, vec![doc! { "orgId": 1, "at": -1 }]),
        (
            REDEMPTIONS,
            vec![doc! { "orgId": 1, "coupon": 1, "email": 1 }],
        ),
        (MEMBERS, vec![doc! { "orgId": 1 }]),
        (SNAPSHOTS, vec![doc! { "orgId": 1, "account": 1, "day": 1 }]),
        (POPUP_SEEN, vec![doc! { "orgId": 1, "visitor": 1 }]),
        (
            campaign_engine::EVENTS,
            vec![
                doc! { "orgId": 1, "campaign": 1, "at": 1 },
                doc! { "orgId": 1, "recipient": 1, "at": 1 },
                doc! { "orgId": 1, "at": 1 },
            ],
        ),
        (
            campaign_engine::RECIPIENTS,
            vec![
                doc! { "orgId": 1, "values.campaign": 1, "values.status": 1, "createdAt": 1 },
                doc! { "orgId": 1, "values.queuedAt": 1 },
            ],
        ),
        (
            followups::FOLLOWUPS,
            vec![
                doc! { "orgId": 1, "status": 1 },
                doc! { "orgId": 1, "campaign": 1 },
            ],
        ),
        (ai_studio::CHECKS, vec![doc! { "orgId": 1, "post": 1 }]),
        (ai_studio::ANALYSES, vec![doc! { "orgId": 1, "post": 1 }]),
        (
            engagement::DEVICES,
            vec![doc! { "orgId": 1, "values.key": 1 }],
        ),
        (
            engagement::INBOX,
            vec![doc! { "orgId": 1, "values.person": 1, "createdAt": -1 }],
        ),
    ];
    for (coll, keys) in plan {
        db.collection::<Document>(coll)
            .create_indexes(keys.into_iter().map(index))
            .await?;
    }
    Ok(())
}

/// Notes a contact's stage change for the funnel and time in stage: the stage it left, the one it reached, and how
/// many hours it spent in the first.
pub async fn note_stage(records: &Records, ev: &Envelope) -> Result<(), String> {
    let action = ev.kind.rsplit('.').next().unwrap_or_default();
    let data = &ev.data;
    let changed = data["changed"]
        .as_array()
        .is_some_and(|c| c.iter().any(|k| k == "stage"));
    if !(action == "created" || action == "updated" && changed) {
        return Ok(());
    }
    let (Some(id), Some(stage)) = (data["id"].as_str(), data["values"]["stage"].as_str()) else {
        return Ok(());
    };
    let coll = records.db.collection::<Document>(STAGE_MOVES);
    let now = util::parse_instant(&ev.occurred_at).unwrap_or_else(util::now_ms);
    let mut move_doc = doc! { "orgId": &ev.org_id, "contact": id, "to": stage, "at": now };
    if action == "updated" {
        let last = coll
            .find_one(doc! { "orgId": &ev.org_id, "contact": id })
            .sort(doc! { "at": -1 })
            .await
            .map_err(|e| e.to_string())?;
        let (from, since) = match &last {
            Some(l) => (
                l.get_str("to").unwrap_or("new").to_owned(),
                l.get_i64("at").ok(),
            ),
            None => {
                let created = records
                    .get(&ev.org_id, "contacts", id)
                    .await
                    .map_err(|e| e.message)?
                    .and_then(|c| util::parse_instant(&c.created_at));
                ("new".to_owned(), created)
            }
        };
        if from == stage {
            return Ok(());
        }
        move_doc.insert("from", from);
        if let Some(s) = since {
            move_doc.insert("hours", rules::hours_between(s, now));
        }
    }
    coll.insert_one(move_doc).await.map_err(|e| e.to_string())?;
    Ok(())
}

impl Extension for Marketing {
    fn init<'a>(&'a self, records: &'a Records) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            ensure_indexes(&records.db)
                .await
                .map_err(|e| e.to_string())?;
            if let Some(origin) = &self.origin {
                tokio::spawn(jobs::run_forever(records.clone(), origin.clone()));
            }
            Ok(())
        })
    }

    fn bindings(&self) -> Vec<String> {
        vec![
            "marketing.contacts.#".into(),
            "communications.messages.created".into(),
            "communications.messages.updated".into(),
            push::EXPIRED.into(),
            push::SNAPSHOT.into(),
        ]
    }

    fn before_write<'a>(
        &'a self,
        records: &'a Records,
        draft: &'a mut Draft,
    ) -> BoxFuture<'a, ApiResult<()>> {
        Box::pin(async move {
            campaign_engine::guard(draft)?;
            api_planner::check_write(records, draft).await
        })
    }

    fn ai_prompts(&self) -> Vec<PromptDef> {
        ai_studio::prompts()
    }

    fn mcp_tools(self: Arc<Self>) -> Vec<McpTool> {
        let mut tools = mcp::tools();
        tools.extend(mcp_planner::tools());
        tools
    }

    /// Campaigns move every half minute (their rate is per minute), push notifications every minute.
    fn schedules(self: Arc<Self>) -> Vec<Schedule> {
        let origin = self
            .origin
            .clone()
            .unwrap_or_else(|| "https://marketing.example.com".into());
        vec![
            Schedule::every(
                "marketing.campaigns",
                Duration::from_secs(30),
                move |records: Records| {
                    let origin = origin.clone();
                    async move {
                        campaign_engine::tick(&records, &origin, util::now_ms())
                            .await
                            .map_err(|e| e.message)
                    }
                },
            ),
            Schedule::every(
                "marketing.engagement",
                Duration::from_secs(60),
                |records: Records| async move {
                    engagement::tick(&records, util::now_ms())
                        .await
                        .map_err(|e| e.message)
                },
            ),
        ]
    }

    fn on_event<'a>(
        &'a self,
        records: &'a Records,
        ev: &'a Envelope,
    ) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            if ev.kind == push::EXPIRED {
                return push::on_expired(records, ev).await.map_err(|e| e.message);
            }
            if ev.kind == push::SNAPSHOT {
                return push::on_snapshot(records, ev).await.map_err(|e| e.message);
            }
            if ev.kind.starts_with("communications.messages.") {
                campaign_engine::on_message(records, ev)
                    .await
                    .map_err(|e| e.message)?;
            }
            if ev.kind.starts_with("marketing.contacts.")
                && ev.data.get("values").is_some_and(Value::is_object)
            {
                note_stage(records, ev).await?;
            }
            Ok(())
        })
    }

    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        axum::Router::new()
            .merge(api_links::router())
            .merge(api_audiences::router())
            .merge(api_campaigns::router())
            .merge(engagement::router())
            .merge(push::router())
            .merge(followups::router())
            .merge(api_planner::router())
            .merge(ai_studio::router())
            .merge(api_outreach::router())
            .merge(api_coupons::router())
            .merge(api_social::router())
            .merge(api_insights::router())
            .merge(api_preferences::router())
            .merge(api_public::router())
    }

    fn public_routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        api_public::public_router().merge(engagement::public_router())
    }
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    let origin = std::env::var("PUBLIC_ORIGIN").unwrap_or_else(|_| {
        format!(
            "http://localhost:{}",
            std::env::var("PORT").unwrap_or_else(|_| "9106".into())
        )
    });
    portal_engine::run_with(
        DEFINITION,
        Some(Arc::new(Marketing {
            origin: Some(origin),
        })),
    )
}
