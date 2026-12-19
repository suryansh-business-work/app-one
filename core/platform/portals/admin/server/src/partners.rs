//! The people of a partner company: who they are, what they do there, and whether they may sign in here. They are kept
//! with the partner; opening a portal to one of them is an invitation like any other (Members).

use crate::people::Caller;
use crate::routes::{answer, invalid, live, save};
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::{Json, Router, routing::put};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::extension::{Draft, WriteKind};
use portal_engine::http::AppState;
use portal_engine::mcp::schemars;
use portal_engine::records::{RecordView, Records};
use portal_engine::values::{FieldErrors, is_email};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::collections::HashSet;

pub const MODULE: &str = "partners";
const PEOPLE: &str = "people";
const PEOPLE_MAX: usize = 100;

pub fn router() -> Router<AppState> {
    Router::new().route("/o/{org}/admin/partners/{id}/people", put(put_people))
}

/// Someone who works for a partner.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(default)]
pub struct Contact {
    pub name: String,
    pub email: String,
    pub phone: String,
    /// What they do there.
    pub role: String,
}

/// The people with trimmed details, or what is wrong, by row (`people.1.email`).
pub fn clean(people: &[Contact]) -> Result<Vec<Contact>, FieldErrors> {
    let mut errors = FieldErrors::new();
    if people.len() > PEOPLE_MAX {
        let m = format!("Use at most {PEOPLE_MAX} people.");
        errors.insert(PEOPLE.into(), m);
        return Err(errors);
    }
    let mut emails = HashSet::new();
    let mut out = Vec::new();
    for (i, p) in people.iter().enumerate() {
        let c = Contact {
            name: p.name.trim().to_owned(),
            email: p.email.trim().to_lowercase(),
            phone: p.phone.trim().to_owned(),
            role: p.role.trim().to_owned(),
        };
        let mut wrong = |key: &str, m: &str| {
            errors.insert(format!("{PEOPLE}.{i}.{key}"), m.to_owned());
        };
        if c.name.is_empty() || c.name.chars().count() > 120 {
            wrong("name", "Enter a name, in at most 120 characters.");
        }
        if c.role.chars().count() > 120 {
            wrong("role", "Use at most 120 characters.");
        }
        if c.phone.chars().count() > 30 {
            wrong("phone", "Use at most 30 characters.");
        }
        if !c.email.is_empty() && !is_email(&c.email) {
            wrong("email", "Enter an email address like name@example.com.");
        } else if !c.email.is_empty() && !emails.insert(c.email.clone()) {
            wrong("email", "This person is in the list already.");
        }
        out.push(c);
    }
    if errors.is_empty() {
        Ok(out)
    } else {
        Err(errors)
    }
}

fn text_of(people: &[Contact]) -> Value {
    if people.is_empty() {
        Value::Null
    } else {
        json!(serde_json::to_string(people).unwrap_or_default())
    }
}

/// The generic pages and tools leave the people as they are: only their own form and tool change them.
pub fn before_write(draft: &mut Draft) {
    if matches!(draft.kind, WriteKind::Create | WriteKind::Update) {
        let kept = draft.was(PEOPLE).to_owned();
        draft.values.insert(PEOPLE.into(), json!(kept));
    }
}

/// Saves everyone who works for a partner.
pub async fn save_people(
    records: &Records,
    org: &str,
    who: &Caller,
    id: &str,
    people: &[Contact],
    version: Option<i64>,
) -> ApiResult<RecordView> {
    who.must_manage()?;
    let partner = live(records, org, MODULE, id).await?;
    let list = clean(people).map_err(invalid)?;
    let set = Map::from_iter([(PEOPLE.to_owned(), text_of(&list))]);
    let version = version.unwrap_or(partner.version);
    save(records, org, MODULE, &partner, set, version, &who.email).await
}

#[derive(Deserialize)]
struct PeopleInput {
    people: Vec<Contact>,
    version: i64,
}

async fn put_people(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<PeopleInput>,
) -> Result<Json<Value>, ApiError> {
    let who = Caller::signed_in(&state, &headers, &org).await?;
    let records = &state.records;
    let saved = save_people(records, &org, &who, &id, &input.people, Some(input.version)).await?;
    Ok(Json(answer(records, &org, MODULE, saved).await?))
}
