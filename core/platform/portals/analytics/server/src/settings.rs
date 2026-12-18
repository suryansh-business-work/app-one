//! How an organization tracks: on or off, what part of its visitors, what is left out, which events count as goals,
//! the time zone its days are cut in and how long events are kept. One document per organization; without one,
//! everything is taken, kept, and read in the viewer's own time zone.

use crate::audit;
use crate::boards::{PURCHASE, SIGN_UP};
use crate::health::Left;
use crate::ingest::{StoredEvent, is_event_name};
use crate::period::DAY_MS;
use crate::store::{self, EVENTS, SESSIONS};
use mongodb::Database;
use mongodb::bson::{DateTime, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::Records;
use portal_engine::values::FieldErrors;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

pub const SETTINGS: &str = "_tracking_settings";
const MAX_LIST: usize = 50;
const MAX_GOALS: usize = 10;
pub const MIN_KEEP_DAYS: i64 = 30;
pub const MAX_KEEP_DAYS: i64 = 1095;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Settings {
    /// Off: events are answered but not stored, until it is switched on again.
    pub collecting: bool,
    /// The part of the visitors that is tracked, 1 to 100.
    pub sample_percent: i64,
    /// Event names that are never stored.
    pub excluded_events: Vec<String>,
    /// Pages that are never stored: a path and everything under it.
    pub excluded_paths: Vec<String>,
    /// The events that count as a goal in the visitor reports.
    pub goal_events: Vec<String>,
    /// Minutes east of UTC every report is cut at; None reads each report in its viewer's own time zone.
    pub utc_offset_minutes: Option<i64>,
    /// Days events and sessions are kept; None keeps them.
    pub retention_days: Option<i64>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            collecting: true,
            sample_percent: 100,
            excluded_events: Vec::new(),
            excluded_paths: Vec::new(),
            goal_events: vec![SIGN_UP.into(), PURCHASE.into()],
            utc_offset_minutes: None,
            retention_days: None,
        }
    }
}

impl Settings {
    /// Trims the lists and checks every value.
    pub fn checked(mut self) -> Result<Self, FieldErrors> {
        let mut e = FieldErrors::new();
        for list in [
            &mut self.excluded_events,
            &mut self.excluded_paths,
            &mut self.goal_events,
        ] {
            let mut out: Vec<String> = Vec::new();
            for v in list.iter().map(|v| v.trim().to_owned()) {
                if !v.is_empty() && !out.contains(&v) {
                    out.push(v);
                }
            }
            *list = out;
        }
        if !(1..=100).contains(&self.sample_percent) {
            e.insert("samplePercent".into(), "Use 1 to 100 percent.".into());
        }
        for (key, list, most) in [
            ("excludedEvents", &self.excluded_events, MAX_LIST),
            ("goalEvents", &self.goal_events, MAX_GOALS),
        ] {
            if let Some(bad) = list.iter().find(|n| !is_event_name(n)) {
                e.insert(
                    key.into(),
                    format!("\"{bad}\" is not an event name: use snake_case, like sign_up."),
                );
            } else if list.len() > most {
                e.insert(key.into(), format!("Name at most {most} events."));
            }
        }
        if let Some(bad) = self
            .excluded_paths
            .iter()
            .find(|p| !p.starts_with('/') || p.chars().count() > 200)
        {
            e.insert(
                "excludedPaths".into(),
                format!("\"{bad}\" is not a path: start it with /, like /admin."),
            );
        } else if self.excluded_paths.len() > MAX_LIST {
            e.insert(
                "excludedPaths".into(),
                format!("Name at most {MAX_LIST} paths."),
            );
        }
        if self
            .utc_offset_minutes
            .is_some_and(|o| !(-720..=840).contains(&o))
        {
            e.insert("utcOffsetMinutes".into(), "Choose a time zone.".into());
        }
        if self
            .retention_days
            .is_some_and(|d| !(MIN_KEEP_DAYS..=MAX_KEEP_DAYS).contains(&d))
        {
            e.insert(
                "retentionDays".into(),
                format!("Keep events for {MIN_KEEP_DAYS} to {MAX_KEEP_DAYS} days."),
            );
        }
        if e.is_empty() { Ok(self) } else { Err(e) }
    }

    /// Why an event is not stored: its name or page is left out, or its visitor is not in the sample. None stores it.
    pub fn leaves(&self, org: &str, ev: &StoredEvent) -> Option<Left> {
        let under = |p: &String| {
            ev.path
                .strip_prefix(p.trim_end_matches('/'))
                .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
        };
        if self.excluded_events.contains(&ev.event_name)
            || (!ev.path.is_empty() && self.excluded_paths.iter().any(under))
        {
            return Some(Left::Excluded);
        }
        (!in_sample(org, &ev.device_id, self.sample_percent)).then_some(Left::Sampled)
    }
}

/// Whether a visitor is in the sample: always the same answer for one device, so a tracked visit is complete.
pub fn in_sample(org: &str, device: &str, percent: i64) -> bool {
    let h = Sha256::digest(format!("{org}|{device}").as_bytes());
    i64::from(u16::from_be_bytes([h[0], h[1]])) * 100 < percent * 65_536
}

pub async fn load(db: &Database, org: &str) -> Result<Settings, mongodb::error::Error> {
    let d = store::coll(db, SETTINGS)
        .find_one(doc! { "_id": org })
        .await?;
    Ok(d.as_ref().map(of_doc).unwrap_or_default())
}

/// The offset of reports made without a browser: the organization's, else the one its mails are sent at.
pub async fn offset_for(db: &Database, org: &str) -> Result<i64, mongodb::error::Error> {
    match load(db, org).await?.utc_offset_minutes {
        Some(o) => Ok(o),
        None => Ok(crate::mails::schedule_of(db, org).await?.offset),
    }
}

fn of_doc(d: &Document) -> Settings {
    d.get_document("values")
        .ok()
        .and_then(|v| mongodb::bson::from_document(v.clone()).ok())
        .unwrap_or_default()
}

pub async fn save(records: &Records, org: &str, by: &str, s: Settings) -> ApiResult<Settings> {
    let db = &records.db;
    let s = s.checked().map_err(ApiError::invalid)?;
    let values = mongodb::bson::to_document(&s).map_err(|e| ApiError::internal(&e))?;
    store::coll(db, SETTINGS)
        .update_one(
            doc! { "_id": org },
            doc! { "$set": { "values": values, "updatedBy": by, "updatedAt": DateTime::now() } },
        )
        .upsert(true)
        .await?;
    let told = serde_json::to_value(&s).unwrap_or_default();
    let about = ("tracking", "Tracking settings");
    audit::publish(records, org, by, "tracking-settings.updated", about, told).await;
    Ok(s)
}

/// Deletes the events and sessions older than `org` keeps them; how many events and sessions went.
pub async fn sweep(
    db: &Database,
    org: &str,
    now: i64,
) -> Result<(u64, u64), mongodb::error::Error> {
    let Some(days) = load(db, org).await?.retention_days else {
        return Ok((0, 0));
    };
    let cutoff = DateTime::from_millis(now - days * DAY_MS);
    let events = store::coll(db, EVENTS)
        .delete_many(doc! { "orgId": org, "occurredAt": { "$lt": cutoff } })
        .await?
        .deleted_count;
    let sessions = store::coll(db, SESSIONS)
        .delete_many(doc! { "orgId": org, "startedAt": { "$lt": cutoff } })
        .await?
        .deleted_count;
    Ok((events, sessions))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_and_tidies_settings() {
        let s = Settings {
            excluded_events: vec![" scroll ".into(), "scroll".into(), "".into()],
            excluded_paths: vec!["/admin".into()],
            utc_offset_minutes: Some(330),
            retention_days: Some(365),
            ..Settings::default()
        }
        .checked()
        .unwrap();
        assert_eq!(s.excluded_events, ["scroll"]);
        let bad = Settings {
            sample_percent: 0,
            excluded_events: vec!["Bad Name".into()],
            excluded_paths: vec!["admin".into()],
            goal_events: (0..11).map(|i| format!("goal_{i}")).collect(),
            utc_offset_minutes: Some(2000),
            retention_days: Some(3),
            ..Settings::default()
        }
        .checked()
        .unwrap_err();
        assert_eq!(bad.len(), 6);
        assert_eq!(bad["goalEvents"], "Name at most 10 events.");
        let many = Settings {
            excluded_paths: (0..51).map(|i| format!("/{i}")).collect(),
            ..Settings::default()
        };
        assert_eq!(
            many.checked().unwrap_err()["excludedPaths"],
            "Name at most 50 paths."
        );
    }

    #[test]
    fn samples_whole_visitors() {
        let taken = (0..10_000)
            .filter(|i| in_sample("acme", &format!("dev-{i}"), 25))
            .count();
        assert!((2_200..2_800).contains(&taken), "{taken}");
        assert!(in_sample("acme", "any", 100));
    }
}
