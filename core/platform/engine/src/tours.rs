//! Guided tours (README "Guided tours"). `portal.json` lists a portal's own (`"tours"`), and every portal has the same
//! short one through its frame (`start`, `ui/src/tours`). Which ones somebody took or put away is kept per person, not
//! per browser; whoever took the short one in one portal is not asked again in the next.

use crate::auth::User;
use crate::error::{ApiError, ApiResult};
use crate::events::Envelope;
use crate::http::AppState;
use crate::records::Records;
use crate::values::stamp;
use axum::Router;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::put;
use mongodb::bson::{DateTime, Document, doc};
use serde_json::{Value, json};

const TOURS: &str = "_tours";
/// The tour every portal has.
pub const START: &str = "start";
pub(crate) const SEEN: &str = "*.tours-seen.updated";

/// The ids of the tours `user` took or put away.
pub(crate) async fn seen(records: &Records, user: &User) -> ApiResult<Value> {
    let rows = records.db.collection::<Document>(TOURS);
    let id = doc! { "_id": user.email.to_lowercase() };
    let row = rows.find_one(id).await?;
    let done = row.as_ref().and_then(|r| r.get_document("done").ok());
    Ok(json!(
        done.map(|d| d.keys().collect::<Vec<_>>())
            .unwrap_or_default()
    ))
}

async fn keep(records: &Records, email: &str, tour: &str) -> Result<(), mongodb::error::Error> {
    let rows = records.db.collection::<Document>(TOURS);
    // The id is one of a definition's (lowercase letters, digits and dashes).
    let set = doc! { "$set": { format!("done.{tour}"): DateTime::now() } };
    let done = rows.update_one(doc! { "_id": email.to_lowercase() }, set);
    done.upsert(true).await.map(|_| ())
}

pub(crate) async fn on_event(records: &Records, ev: &Envelope) -> Result<(), String> {
    if !ev.kind.ends_with(&SEEN[1..]) || ev.source == records.def.id {
        return Ok(());
    }
    let Some(email) = ev.data["email"].as_str() else {
        return Ok(());
    };
    keep(records, email, START).await.map_err(|e| e.to_string())
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new().route("/tours/{id}", put(done))
}

/// `PUT /api/tours/:id`: the signed-in person took this tour or put it away.
async fn done(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> ApiResult<StatusCode> {
    let user = s.user(&headers)?;
    let records = &s.records;
    if id != START && !records.def.tours.iter().any(|t| t.id == id) {
        return Err(ApiError::not_found("This tour does not exist."));
    }
    keep(records, &user.email, &id).await?;
    if id == START && records.events {
        let me = &records.def.id;
        let kind = format!("{me}{}", &SEEN[1..]);
        let at = stamp(DateTime::now());
        let data = json!({ "title": user.email, "email": user.email, "at": at });
        // Without an organization: it is about the person.
        let ev = Envelope::new(&kind, me, "", &user.email, 0, data);
        crate::i18n::queue(records, &ev).await?;
    }
    Ok(StatusCode::NO_CONTENT)
}
