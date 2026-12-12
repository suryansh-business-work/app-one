//! The Marketing portal (marketing.dashapp.cloud). Most of it is its definition, `../portal.json`; this crate adds
//! what records alone cannot do: short-link redirects and click statistics, audience lists, outreach sequences,
//! coupons, the publishing calendar and approvals, the social inbox, mail preferences, app pop-ups, analytics and the
//! scheduled jobs behind them.

mod analytics;
mod api_audiences;
mod api_coupons;
mod api_insights;
mod api_links;
mod api_outreach;
mod api_preferences;
mod api_public;
mod api_social;
mod audiences;
mod common;
mod coupons;
mod jobs;
mod links;
mod rules;
mod sequences;
#[cfg(test)]
mod tests;
mod util;

use common::{
    CLICKS, MEMBERS, POPUP_SEEN, PREFERENCE_EVENTS, REDEMPTIONS, RUNS, SNAPSHOTS, STAGE_MOVES,
};
use mongodb::IndexModel;
use mongodb::bson::{Document, doc};
use portal_engine::events::Envelope;
use portal_engine::extension::{BoxFuture, Extension};
use portal_engine::records::Records;
use serde_json::Value;
use std::process::ExitCode;
use std::sync::Arc;

pub struct Marketing {
    /// Where the portal is served, for links in emails. None in tests: the jobs do not start.
    pub origin: Option<String>,
}

pub async fn ensure_indexes(db: &mongodb::Database) -> Result<(), mongodb::error::Error> {
    let index = |keys: Document| IndexModel::builder().keys(keys).build();
    let plan: [(&str, Vec<Document>); 9] = [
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
        vec!["marketing.contacts.#".into()]
    }

    fn on_event<'a>(
        &'a self,
        records: &'a Records,
        ev: &'a Envelope,
    ) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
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
            .merge(api_outreach::router())
            .merge(api_coupons::router())
            .merge(api_social::router())
            .merge(api_insights::router())
            .merge(api_preferences::router())
            .merge(api_public::router())
    }

    fn public_routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        api_public::public_router()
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
