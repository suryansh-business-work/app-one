//! "Your recent activity" on the CRM home (Duncit `myActivity.service.ts`): the calls the signed-in person placed and to
//! how many different people, the lead stages they moved, and the manual logs they added, edited and deleted, with a
//! zero-filled trend (a day per row up to 62 days, else a month). A person only ever reads their own.
//!
//! Route: `GET /api/o/{org}/crm/my-activity?from=&to=&utcOffset=` (any member; both days included).

use crate::leads::comms::COMMS;
use crate::leads::insights::{day_start_ms, iso, local_day};
use crate::leads::notes::{ACTIVITY, NOTE_CREATED, NOTE_DELETED, NOTE_UPDATED};
use crate::store::{self, HISTORY};
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::routing::get;
use axum::{Json, Router};
use futures::TryStreamExt;
use mongodb::IndexModel;
use mongodb::bson::{DateTime, Document, doc};
use portal_engine::calendar;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::records::Records;
use portal_engine::values::{FieldErrors, is_date};
use schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashSet};

/// The longest period one request may ask for (two years, a leap day included).
pub const MAX_DAYS: i64 = 731;
/// Up to this many days the trend has a row per day; a longer period has a row per month.
pub const DAY_ROWS: i64 = 62;

#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct ActivityQuery {
    /// The first day (YYYY-MM-DD), included.
    pub from: String,
    /// The last day (YYYY-MM-DD), included.
    pub to: String,
    /// Minutes the person's clock is ahead of UTC (330 for India); the engine's default when left out.
    pub utc_offset: Option<i32>,
}

pub fn router() -> Router<AppState> {
    Router::new().route("/o/{org}/crm/my-activity", get(route))
}

pub async fn ensure_indexes(db: &mongodb::Database) -> Result<(), mongodb::error::Error> {
    for (name, keys) in [
        (COMMS, doc! { "org": 1, "createdBy": 1, "createdAt": 1 }),
        (ACTIVITY, doc! { "org": 1, "createdBy": 1, "createdAt": 1 }),
        (HISTORY, doc! { "org": 1, "by": 1, "at": 1 }),
    ] {
        store::coll(db, name)
            .create_index(IndexModel::builder().keys(keys).build())
            .await?;
    }
    Ok(())
}

struct Period {
    from: String,
    to: String,
    offset: i32,
    daily: bool,
    start: i64,
    /// The instant after the last day.
    end: i64,
}

fn period(q: &ActivityQuery) -> ApiResult<Period> {
    let mut e = FieldErrors::new();
    for (k, v) in [("from", q.from.trim()), ("to", q.to.trim())] {
        if !is_date(v) {
            e.insert(k.into(), format!("{k} must be a day written yyyy-MM-dd."));
        }
    }
    let offset = q.utc_offset.unwrap_or(portal_engine::ai::DEFAULT_OFFSET);
    if !(-720..=840).contains(&offset) {
        e.insert(
            "utcOffset".into(),
            "utcOffset must be between -720 and 840 minutes.".into(),
        );
    }
    let start = day_start_ms(q.from.trim(), offset);
    let end = day_start_ms(q.to.trim(), offset).map(|t| t + crate::stages::DAY_MS);
    let (Some(start), Some(end), true) = (start, end, e.is_empty()) else {
        return Err(ApiError::invalid(e));
    };
    let days = (end - start) / crate::stages::DAY_MS;
    if days < 1 {
        e.insert("from".into(), "from must be on or before to.".into());
    } else if days > MAX_DAYS {
        e.insert("from".into(), format!("Pick at most {MAX_DAYS} days."));
    }
    if !e.is_empty() {
        return Err(ApiError::invalid(e));
    }
    Ok(Period {
        from: q.from.trim().to_owned(),
        to: q.to.trim().to_owned(),
        offset,
        daily: days <= DAY_ROWS,
        start,
        end,
    })
}

impl Period {
    /// The row an instant counts in: its local day, or the first day of its month.
    fn row_of(&self, ms: i64) -> String {
        self.row(&local_day(ms, self.offset))
    }

    fn row(&self, day: &str) -> String {
        if self.daily {
            day.to_owned()
        } else {
            format!("{}-01", &day[..7])
        }
    }

    /// Every row of the period, oldest first, all at zero: calls, stage changes, manual logs.
    fn empty_rows(&self) -> BTreeMap<String, [u64; 3]> {
        let mut rows = BTreeMap::new();
        let mut day = self.from.clone();
        while day <= self.to {
            rows.insert(self.row(&day), [0; 3]);
            day = calendar::add_days(&day, 1);
        }
        rows
    }
}

async fn find(
    records: &Records,
    name: &str,
    filter: Document,
    fields: Document,
) -> ApiResult<Vec<Document>> {
    Ok(store::coll(&records.db, name)
        .find(filter)
        .projection(fields)
        .await?
        .try_collect()
        .await?)
}

fn at(d: &Document) -> i64 {
    d.get_datetime("createdAt")
        .map_or(0, |t| t.timestamp_millis())
}

/// What `email` did in the period.
pub async fn mine(
    records: &Records,
    org: &str,
    email: &str,
    q: &ActivityQuery,
) -> ApiResult<Value> {
    let p = period(q)?;
    let within =
        doc! { "$gte": DateTime::from_millis(p.start), "$lt": DateTime::from_millis(p.end) };
    let calls = find(
        records,
        COMMS,
        doc! { "org": org, "createdBy": email, "type": "CALL", "direction": "OUTBOUND", "createdAt": within.clone() },
        doc! { "contactValue": 1, "createdAt": 1 },
    )
    .await?;
    let moves = find(
        records,
        HISTORY,
        // A new lead's first stage is not a change.
        doc! { "org": org, "by": email, "from": { "$ne": "" }, "at": { "$gte": p.start, "$lt": p.end } },
        doc! { "at": 1 },
    )
    .await?;
    let logs = find(
        records,
        ACTIVITY,
        doc! { "org": org, "createdBy": email, "type": { "$in": [NOTE_CREATED, NOTE_UPDATED, NOTE_DELETED] }, "createdAt": within },
        doc! { "type": 1, "createdAt": 1 },
    )
    .await?;

    let mut rows = p.empty_rows();
    let mut bump = |ms: i64, column: usize| {
        if let Some(r) = rows.get_mut(&p.row_of(ms)) {
            r[column] += 1;
        }
    };
    let mut people: HashSet<&str> = HashSet::new();
    for d in &calls {
        bump(at(d), 0);
        if let Some(to) = d.get_str("contactValue").ok().filter(|v| !v.is_empty()) {
            people.insert(to);
        }
    }
    for d in &moves {
        bump(d.get_i64("at").unwrap_or_default(), 1);
    }
    for d in &logs {
        bump(at(d), 2);
    }
    let count = |kind: &str| {
        logs.iter()
            .filter(|d| d.get_str("type") == Ok(kind))
            .count()
    };
    let trend: Vec<Value> = rows
        .iter()
        .map(|(period, [calls, moves, logs])| {
            json!({ "period": period, "calls": calls, "statusChanges": moves, "manualLogs": logs })
        })
        .collect();
    Ok(json!({
        "from": p.from, "to": p.to, "bucket": if p.daily { "DAY" } else { "MONTH" },
        "calls": calls.len(), "peopleCalled": people.len(), "statusChanges": moves.len(),
        "manualLogs": logs.len(), "manualLogsAdded": count(NOTE_CREATED), "manualLogsEdited": count(NOTE_UPDATED),
        "manualLogsDeleted": count(NOTE_DELETED),
        "trend": trend, "generatedAt": iso(store::now_ms()),
    }))
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct Params {
    from: String,
    to: String,
    utc_offset: Option<i32>,
}

async fn route(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(p): Query<Params>,
) -> ApiResult<Json<Value>> {
    let (user, _) = state.org(&headers, &org).await?;
    let q = ActivityQuery {
        from: p.from,
        to: p.to,
        utc_offset: p.utc_offset,
    };
    Ok(Json(mine(&state.records, &org, &user.email, &q).await?))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn q(from: &str, to: &str) -> ActivityQuery {
        ActivityQuery {
            from: from.into(),
            to: to.into(),
            utc_offset: Some(330),
        }
    }

    #[test]
    fn a_period_needs_both_days_in_order_and_at_most_two_years() {
        for (from, to) in [
            ("", "2026-12-18"),
            ("2026-12-18", "18/12/2026"),
            ("2026-12-19", "2026-12-18"),
            ("2024-01-01", "2026-12-18"),
        ] {
            assert!(period(&q(from, to)).is_err(), "{from} {to}");
        }
        let far = ActivityQuery {
            utc_offset: Some(900),
            ..q("2026-12-18", "2026-12-18")
        };
        assert!(period(&far).is_err());
        assert!(period(&q("2024-01-01", "2025-12-31")).is_ok());
    }

    #[test]
    fn rows_are_days_up_to_62_and_months_after() {
        let p = period(&q("2026-12-01", "2026-12-18")).unwrap();
        assert_eq!(p.empty_rows().len(), 18);
        // 20:00 UTC on the 17th is already the 18th in India.
        assert_eq!(p.row_of(store::ms_of("2026-12-17T20:00:00Z")), "2026-12-18");
        let p = period(&q("2026-01-01", "2026-03-03")).unwrap();
        assert!(p.daily);
        let p = period(&q("2026-01-15", "2026-12-18")).unwrap();
        let rows: Vec<String> = p.empty_rows().into_keys().collect();
        assert_eq!(rows.len(), 12);
        assert_eq!(rows[0], "2026-01-01");
        assert_eq!(p.row_of(store::ms_of("2026-11-30T20:00:00Z")), "2026-12-01");
    }
}
