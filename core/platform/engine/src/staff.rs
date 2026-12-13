//! The staff directory (README "Staff directory"): the organization's members who may open this portal, with the
//! name each last signed in with, for pickers (assignee, @mention) and for checking that an email is a colleague.
//! Names come from sign-ins (`/api/session` remembers them in `_people`); someone who never signed in here shows
//! their email.
//!
//! ```ignore
//! if !records.staff().is_staff(&org, &assignee).await? { return Err(ApiError::bad_request("Pick a colleague.")); }
//! let people = records.staff().search(&org, Some("asha"), &[], 20).await?;
//! ```

use crate::auth::User;
use crate::error::ApiResult;
use crate::http::AppState;
use crate::records::Records;
use crate::tenancy::MEMBERS;
use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use futures::TryStreamExt;
use mongodb::bson::{DateTime, Document, doc};
use mongodb::error::{ErrorKind, WriteFailure};
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::HashMap;

pub const PEOPLE: &str = "_people";
/// A person's sign-in is remembered at most this often.
const REFRESH_MS: i64 = 3_600_000;

/// One colleague.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Staff {
    pub email: String,
    pub name: String,
    /// `owner`, `admin` or `member`.
    pub role: String,
}

/// The directory: `records.staff()`.
pub struct StaffDirectory<'a> {
    records: &'a Records,
}

impl Records {
    /// The organization's members who may open this portal.
    pub fn staff(&self) -> StaffDirectory<'_> {
        StaffDirectory { records: self }
    }
}

/// Remembers the name `user` signed in with (at most once an hour, and whenever it changes).
pub async fn remember(records: &Records, user: &User) {
    let stale = DateTime::from_millis(DateTime::now().timestamp_millis() - REFRESH_MS);
    let res = records
        .db
        .collection::<Document>(PEOPLE)
        .update_one(
            doc! { "_id": &user.email, "$or": [{ "name": { "$ne": &user.name } }, { "seenAt": { "$lt": stale } }] },
            doc! { "$set": { "name": &user.name, "seenAt": DateTime::now() } },
        )
        .upsert(true)
        .await;
    match res {
        // Already remembered recently with this name.
        Err(e) if matches!(&*e.kind, ErrorKind::Write(WriteFailure::WriteError(w)) if w.code == 11000) =>
            {}
        Err(e) => tracing::warn!(error = %e, "remembering a sign-in failed"),
        Ok(_) => {}
    }
}

fn roles_with_portal(portal: &str) -> Document {
    doc! { "$or": [{ "role": { "$in": ["owner", "admin"] } }, { "portals": portal }] }
}

impl StaffDirectory<'_> {
    /// Members of `org` who may open this portal: matching `q` (name or email, any part, any case) when given,
    /// limited to `emails` when not empty; sorted by name, at most `limit` (1 to 50).
    pub async fn search(
        &self,
        org: &str,
        q: Option<&str>,
        emails: &[String],
        limit: usize,
    ) -> ApiResult<Vec<Staff>> {
        let mut filter = roles_with_portal(&self.records.def.id);
        filter.insert("org", org);
        if !emails.is_empty() {
            let wanted: Vec<String> = emails
                .iter()
                .take(100)
                .map(|e| e.trim().to_lowercase())
                .collect();
            filter.insert("email", doc! { "$in": wanted });
        }
        let members: Vec<Document> = self
            .records
            .db
            .collection::<Document>(MEMBERS)
            .find(filter)
            .projection(doc! { "email": 1, "role": 1 })
            .limit(5000)
            .await?
            .try_collect()
            .await?;
        let addresses: Vec<&str> = members
            .iter()
            .filter_map(|m| m.get_str("email").ok())
            .collect();
        let names: HashMap<String, String> = self
            .records
            .db
            .collection::<Document>(PEOPLE)
            .find(doc! { "_id": { "$in": &addresses } })
            .await?
            .try_collect::<Vec<Document>>()
            .await?
            .iter()
            .filter_map(|p| {
                let name = p.get_str("name").ok().filter(|n| !n.trim().is_empty())?;
                Some((p.get_str("_id").ok()?.to_owned(), name.to_owned()))
            })
            .collect();
        let needle = q.map(|q| q.trim().to_lowercase()).filter(|q| !q.is_empty());
        let mut out: Vec<Staff> = members
            .iter()
            .filter_map(|m| {
                let email = m.get_str("email").ok()?.to_owned();
                let name = names.get(&email).cloned().unwrap_or_else(|| email.clone());
                Some(Staff {
                    role: m.get_str("role").unwrap_or("member").to_owned(),
                    email,
                    name,
                })
            })
            .filter(|s| {
                needle.as_ref().is_none_or(|n| {
                    s.email.to_lowercase().contains(n) || s.name.to_lowercase().contains(n)
                })
            })
            .collect();
        out.sort_by(|a, b| {
            a.name
                .to_lowercase()
                .cmp(&b.name.to_lowercase())
                .then(a.email.cmp(&b.email))
        });
        out.truncate(limit.clamp(1, if emails.is_empty() { 50 } else { 100 }));
        Ok(out)
    }

    /// The colleague with this email, if they may open this portal in `org`.
    pub async fn get(&self, org: &str, email: &str) -> ApiResult<Option<Staff>> {
        Ok(self
            .search(org, None, &[email.to_owned()], 1)
            .await?
            .into_iter()
            .next())
    }

    /// Is `email` a colleague who may open this portal in `org`?
    pub async fn is_staff(&self, org: &str, email: &str) -> ApiResult<bool> {
        Ok(self.get(org, email).await?.is_some())
    }

    /// The name `email` last signed in with, else the email.
    pub async fn name_of(&self, email: &str) -> ApiResult<String> {
        let p = self
            .records
            .db
            .collection::<Document>(PEOPLE)
            .find_one(doc! { "_id": email })
            .await?;
        Ok(p.and_then(|p| p.get_str("name").ok().map(str::to_owned))
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| email.to_owned()))
    }
}

/// `GET /api/o/:org/staff?q=&emails=&limit=20` (any member).
pub(crate) async fn list(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<HashMap<String, String>>,
) -> ApiResult<Json<Value>> {
    s.org(&headers, &org).await?;
    let emails: Vec<String> = q
        .get("emails")
        .map(|e| {
            e.split(',')
                .map(str::trim)
                .filter(|e| !e.is_empty())
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default();
    let limit = q
        .get("limit")
        .and_then(|l| l.parse().ok())
        .unwrap_or(if emails.is_empty() { 20 } else { 50 });
    let items = s
        .records
        .staff()
        .search(&org, q.get("q").map(String::as_str), &emails, limit)
        .await?;
    Ok(Json(json!({ "items": items })))
}
