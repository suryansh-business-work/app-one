//! Who may do what with the tracking data. Owners and admins may do everything. A member looks at reports, and at
//! single people while the organization allows it; beyond that they need a grant: a right, for a reason, that ends by
//! itself.

use crate::audit;
use crate::period::{DAY_MS, iso, parse_instant};
use crate::routes::can_manage;
use crate::store::{self, ms, s};
use crate::{history, settings};
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::routing::{get, post};
use axum::{Json, Router};
use futures::TryStreamExt;
use mongodb::Database;
use mongodb::bson::{Bson, DateTime, Document, doc};
use portal_engine::auth::User;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::records::Records;
use portal_engine::tenancy::{self, OrgAccess};
use portal_engine::values::FieldErrors;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub const GRANTS: &str = "_data_grants";
/// A grant ends within this many days; it can be given again.
pub const GRANT_DAYS: i64 = 90;
const SHOWN: i64 = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Right {
    /// Look at single people, their visits and events.
    People,
    /// Download events, visits and dashboards.
    Export,
    /// Change the tracking settings and rules.
    Settings,
    /// Delete somebody's tracking data.
    Delete,
}

const RIGHTS: [(&str, Right); 4] = [
    ("people", Right::People),
    ("export", Right::Export),
    ("settings", Right::Settings),
    ("delete", Right::Delete),
];

impl Right {
    fn key(self) -> &'static str {
        RIGHTS
            .iter()
            .find(|(_, r)| *r == self)
            .map_or("", |(k, _)| k)
    }
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/analytics/grants", get(list).post(give))
        .route("/o/{org}/analytics/grants/{id}/end", post(end))
        .route("/o/{org}/analytics/my-rights", get(mine))
}

async fn granted(
    db: &Database,
    org: &str,
    email: &str,
) -> Result<Vec<String>, mongodb::error::Error> {
    let rows: Vec<Document> = store::coll(db, GRANTS)
        .find(doc! { "orgId": org, "email": email.to_lowercase(), "endedAt": Bson::Null, "endsAt": { "$gt": DateTime::now() } })
        .await?
        .try_collect()
        .await?;
    Ok(rows
        .iter()
        .filter_map(|d| d.get_array("rights").ok())
        .flatten()
        .filter_map(|r| r.as_str().map(str::to_owned))
        .collect())
}

/// What this person may do with the tracking data, beyond looking at reports.
async fn rights_of(
    db: &Database,
    org: &str,
    user: &User,
    access: &OrgAccess,
) -> ApiResult<Vec<&'static str>> {
    if can_manage(user, access) {
        return Ok(RIGHTS.iter().map(|(k, _)| *k).collect());
    }
    let held = granted(db, org, &user.email).await?;
    let open = settings::load(db, org).await?.members_see_people;
    Ok(RIGHTS
        .iter()
        .filter(|(k, r)| held.iter().any(|h| h == k) || (open && *r == Right::People))
        .map(|(k, _)| *k)
        .collect())
}

/// The caller, when they hold the right; else a refusal that says what they may not do and how to get it.
pub async fn holder(
    state: &AppState,
    headers: &HeaderMap,
    org: &str,
    right: Right,
    what: &str,
) -> ApiResult<User> {
    let (user, access) = state.org(headers, org).await?;
    let held = rights_of(&state.records.db, org, &user, &access).await?;
    if held.contains(&right.key()) {
        return Ok(user);
    }
    Err(ApiError::forbidden(format!(
        "You need access to this: {what}. An owner or admin can give it to you for some days under Tracking setup."
    )))
}

pub async fn people(db: &Database, org: &str, user: &User, access: &OrgAccess) -> ApiResult<bool> {
    Ok(rights_of(db, org, user, access)
        .await?
        .contains(&Right::People.key()))
}

async fn mine(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let (user, access) = state.org(&headers, &org).await?;
    let db = &state.records.db;
    Ok(Json(json!({
        "rights": rights_of(db, &org, &user, &access).await?,
        "manages": can_manage(&user, &access),
    })))
}

/// Why somebody opens one person's data.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct Why {
    reason: String,
}

/// The reason, when the organization asks for one; a refusal while it is missing.
pub async fn asked_why(db: &Database, org: &str, why: &Why) -> ApiResult<Option<String>> {
    if !settings::load(db, org).await?.reason_to_open_people {
        return Ok(None);
    }
    Ok(Some(history::reason_of(&why.reason)?.to_owned()))
}

/// Every grant, the ones that hold first, and the members one can be given to.
pub async fn grants_of(db: &Database, org: &str) -> ApiResult<Value> {
    let now = store::now();
    let rows: Vec<Document> = store::coll(db, GRANTS)
        .find(doc! { "orgId": org })
        .sort(doc! { "at": -1 })
        .limit(SHOWN)
        .await?
        .try_collect()
        .await?;
    let mut list: Vec<(bool, Value)> = rows
        .iter()
        .map(|d| {
            let ended = d.get_datetime("endedAt").ok().map(|t| t.timestamp_millis());
            let holds = ended.is_none() && ms(d, "endsAt") > now;
            let row = json!({
                "id": s(d, "_id"), "email": s(d, "email"), "reason": s(d, "reason"), "holds": holds,
                "rights": d.get_array("rights").map(|a| a.iter().filter_map(Bson::as_str).collect::<Vec<_>>()).unwrap_or_default(),
                "by": s(d, "by"), "at": iso(ms(d, "at")), "endsAt": iso(ms(d, "endsAt")),
                "endedAt": ended.map(iso), "endedBy": d.get_str("endedBy").ok(),
            });
            (holds, row)
        })
        .collect();
    list.sort_by_key(|(holds, _)| !holds);
    let members: Vec<String> = tenancy::members(db, org)
        .await?
        .into_iter()
        .filter(|m| m.role == "member")
        .map(|m| m.email)
        .collect();
    Ok(
        json!({ "grants": list.into_iter().map(|(_, g)| g).collect::<Vec<_>>(), "members": members }),
    )
}

async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    crate::routes::manager(&state, &headers, &org, "see who has access").await?;
    Ok(Json(grants_of(&state.records.db, &org).await?))
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Grant {
    pub email: String,
    pub rights: Vec<String>,
    pub reason: String,
    pub ends_at: String,
}

impl Grant {
    /// The grant tidied, and when it ends.
    fn checked(mut self, members: &[String], now: i64) -> Result<(Self, i64), FieldErrors> {
        let mut e = FieldErrors::new();
        self.email = self.email.trim().to_lowercase();
        if !members.contains(&self.email) {
            e.insert(
                "email".into(),
                "Choose a member of the organization. Owners and admins need no grant.".into(),
            );
        }
        let known = |r: &String| RIGHTS.iter().any(|(k, _)| k == r);
        self.rights.sort();
        self.rights.dedup();
        if self.rights.is_empty() || !self.rights.iter().all(known) {
            e.insert("rights".into(), "Choose what they may do.".into());
        }
        match history::reason_of(&self.reason).map(str::to_owned) {
            Ok(reason) => self.reason = reason,
            Err(_) => {
                e.insert("reason".into(), "Say why, in 3 to 300 characters.".into());
            }
        }
        let ends = parse_instant(&self.ends_at).unwrap_or_default();
        if ends <= now || ends > now + GRANT_DAYS * DAY_MS {
            e.insert(
                "endsAt".into(),
                format!("Choose an end within the next {GRANT_DAYS} days."),
            );
        }
        if e.is_empty() {
            Ok((self, ends))
        } else {
            Err(e)
        }
    }
}

pub async fn add(records: &Records, org: &str, by: &str, g: Grant) -> ApiResult<Value> {
    let db = &records.db;
    let members: Vec<String> = tenancy::members(db, org)
        .await?
        .into_iter()
        .filter(|m| m.role == "member")
        .map(|m| m.email)
        .collect();
    let (g, ends) = g
        .checked(&members, store::now())
        .map_err(ApiError::invalid)?;
    let id = store::uuid_like();
    store::coll(db, GRANTS)
        .insert_one(doc! {
            "_id": &id, "orgId": org, "email": &g.email, "rights": &g.rights, "reason": &g.reason,
            "by": by, "at": DateTime::now(), "endsAt": DateTime::from_millis(ends), "endedAt": Bson::Null,
        })
        .await?;
    let told =
        json!({ "email": g.email, "rights": g.rights, "reason": g.reason, "endsAt": iso(ends) });
    let about = (id.as_str(), g.email.as_str());
    audit::publish(records, org, by, "data-grants.given", about, told.clone()).await;
    Ok(json!({ "id": id, "grant": told }))
}

/// Ends a grant that holds, before its time.
pub async fn end_one(records: &Records, org: &str, by: &str, id: &str) -> ApiResult<Value> {
    let found = store::coll(&records.db, GRANTS)
        .find_one_and_update(
            doc! { "_id": id, "orgId": org, "endedAt": Bson::Null, "endsAt": { "$gt": DateTime::now() } },
            doc! { "$set": { "endedAt": DateTime::now(), "endedBy": by } },
        )
        .await?
        .ok_or_else(|| ApiError::not_found("This access has ended already."))?;
    let email = s(&found, "email");
    let told = json!({ "email": email });
    audit::publish(records, org, by, "data-grants.ended", (id, &email), told).await;
    Ok(json!({ "ended": true }))
}

async fn give(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<Grant>,
) -> ApiResult<Json<Value>> {
    let user = crate::routes::manager(&state, &headers, &org, "give access").await?;
    Ok(Json(add(&state.records, &org, &user.email, b).await?))
}

async fn end(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let user = crate::routes::manager(&state, &headers, &org, "end access").await?;
    Ok(Json(end_one(&state.records, &org, &user.email, &id).await?))
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_797_076_800_000;

    #[test]
    fn a_grant_is_for_a_member_a_reason_and_some_days() {
        let members = ["max@acme.com".to_owned()];
        let ok = Grant {
            email: " Max@acme.com ".into(),
            rights: vec!["people".into(), "export".into(), "people".into()],
            reason: " Looks into the drop ".into(),
            ends_at: iso(NOW + DAY_MS),
        };
        let (g, ends) = ok.checked(&members, NOW).unwrap();
        assert_eq!(
            (g.email.as_str(), g.reason.as_str()),
            ("max@acme.com", "Looks into the drop")
        );
        assert_eq!(
            (g.rights, ends),
            (vec!["export".to_owned(), "people".into()], NOW + DAY_MS)
        );
        let bad = Grant {
            email: "olga@acme.com".into(),
            rights: vec!["fly".into()],
            reason: "x".into(),
            ends_at: iso(NOW + 91 * DAY_MS),
        };
        let e = bad.checked(&members, NOW).unwrap_err();
        assert_eq!(
            e.into_keys().collect::<Vec<_>>(),
            ["email", "endsAt", "reason", "rights"]
        );
        assert!(Grant::default().checked(&members, NOW).is_err());
    }
}
