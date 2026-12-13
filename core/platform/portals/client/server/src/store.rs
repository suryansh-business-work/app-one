//! Who is asking and the record steps every route shares. Every write goes through the engine's `Records`, so
//! versions, events (`client.<module>.*`) and audit fields stay the engine's.

use axum::http::{HeaderMap, StatusCode};
use mongodb::bson::{Document, doc};
use mongodb::options::ReturnDocument;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::{AppState, limited};
use portal_engine::records::{Actor, ListQuery, Outcome, RecordView, Records};
use portal_engine::values::FieldErrors;
use serde_json::{Map, Value};

pub type Values = Map<String, Value>;

/// The signed-in person in one organization.
#[derive(Debug, Clone)]
pub struct Viewer {
    pub email: String,
    pub name: String,
    /// A platform admin: the DashApp team that runs the client's projects, bills and support.
    pub staff: bool,
    /// An owner or admin of the organization (or staff): may pay invoices.
    pub manager: bool,
}

impl Viewer {
    pub fn require_staff(&self) -> ApiResult<()> {
        if self.staff {
            Ok(())
        } else {
            Err(ApiError::forbidden("Only the DashApp team can do this."))
        }
    }

    pub fn require_manager(&self) -> ApiResult<()> {
        if self.manager {
            Ok(())
        } else {
            Err(ApiError::forbidden(
                "Only the organization's owners and admins can do this.",
            ))
        }
    }

    /// `client` or `team`: which side of a conversation the person writes on.
    pub fn side(&self) -> &'static str {
        if self.staff { "team" } else { "client" }
    }
}

pub async fn viewer(state: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<Viewer> {
    let (user, access) = state.org(headers, org).await?;
    let manager = !limited(&user, &access);
    Ok(Viewer {
        email: user.email,
        name: user.name,
        staff: user.admin,
        manager,
    })
}

pub fn field_error(key: &str, message: impl Into<String>) -> ApiError {
    let mut e = FieldErrors::new();
    e.insert(key.into(), message.into());
    ApiError::invalid(e)
}

pub fn refuse(message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, message)
}

/// A live (not deleted) record, or 404.
pub async fn live(records: &Records, org: &str, module: &str, id: &str) -> ApiResult<RecordView> {
    let singular = records.module(module)?.singular.clone();
    records
        .get(org, module, id)
        .await?
        .filter(|r| r.deleted_at.is_none())
        .ok_or_else(|| ApiError::not_found(format!("{singular} not found.")))
}

pub async fn create(
    records: &Records,
    org: &str,
    module: &str,
    values: Values,
    email: &str,
) -> ApiResult<RecordView> {
    records
        .create(org, module, &values, None, &Actor::person(email))
        .await
}

/// `current` with `set` merged in, saved at its version.
pub async fn save(
    records: &Records,
    org: &str,
    module: &str,
    current: &RecordView,
    set: Values,
    email: &str,
) -> ApiResult<RecordView> {
    let mut values = current.values.clone();
    values.extend(set);
    match records
        .update(
            org,
            module,
            &current.id,
            &values,
            current.version,
            &Actor::person(email),
        )
        .await?
    {
        Outcome::Done(v) => Ok(v),
        Outcome::Conflict(_) => Err(ApiError::new(
            StatusCode::CONFLICT,
            "This was changed a moment ago. Reload it and try again.",
        )),
        Outcome::NotFound => Err(ApiError::not_found("That record no longer exists.")),
    }
}

/// Every live record of a module whose values equal `matching`.
pub async fn all(
    records: &Records,
    org: &str,
    module: &str,
    matching: &[(&str, Value)],
) -> ApiResult<Vec<RecordView>> {
    let m: Values = matching
        .iter()
        .map(|(k, v)| ((*k).to_owned(), v.clone()))
        .collect();
    records.all(org, module, &m).await
}

/// One page of a module, newest first unless `sort` says otherwise.
pub async fn page(
    records: &Records,
    org: &str,
    module: &str,
    q: Option<String>,
    filters: Vec<(String, String)>,
    page: u64,
) -> ApiResult<(Vec<RecordView>, u64)> {
    let query = ListQuery {
        q: q.filter(|s| !s.trim().is_empty()),
        page: page.max(1),
        page_size: PAGE_SIZE,
        filters: filters.into_iter().filter(|(_, v)| !v.is_empty()).collect(),
        ..ListQuery::default()
    };
    records.list(org, module, &query).await
}

pub const PAGE_SIZE: i64 = 25;

/// The next number of a per-organization sequence (`ticket`, `invoice`), from 1.
pub async fn next_number(records: &Records, org: &str, sequence: &str) -> ApiResult<i64> {
    let d: Option<Document> = records
        .db
        .collection::<Document>("_client_counters")
        .find_one_and_update(
            doc! { "_id": format!("{sequence}:{org}") },
            doc! { "$inc": { "seq": 1_i64 } },
        )
        .upsert(true)
        .return_document(ReturnDocument::After)
        .await?;
    Ok(d.and_then(|d| d.get_i64("seq").ok()).unwrap_or(1))
}

/// The id of a ref value (`"p1"`), if set.
pub fn ref_id(v: &Values, key: &str) -> Option<String> {
    v.get(key).and_then(Value::as_str).map(str::to_owned)
}

/// A string from a request body, trimmed; empty is none.
pub fn body_text(body: &Value, key: &str) -> Option<String> {
    body.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

/// A number from a request body, accepting `"1500"` as typed in a text field.
pub fn body_number(body: &Value, key: &str) -> Option<f64> {
    match body.get(key)? {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => s.trim().replace(',', "").parse().ok(),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn body_values_are_trimmed_and_numbers_read_from_text() {
        let b = json!({ "a": "  x ", "e": " ", "n": 12.5, "s": "1,500", "bad": "x", "t": true });
        assert_eq!(body_text(&b, "a").as_deref(), Some("x"));
        assert_eq!(body_text(&b, "e"), None);
        assert_eq!(body_text(&b, "n"), None);
        assert_eq!(body_number(&b, "n"), Some(12.5));
        assert_eq!(body_number(&b, "s"), Some(1500.0));
        assert_eq!(body_number(&b, "bad"), None);
        assert_eq!(body_number(&b, "t"), None);
        assert_eq!(body_number(&b, "missing"), None);
        let v = json!({ "project": "p1", "n": 1 });
        assert_eq!(
            ref_id(v.as_object().unwrap(), "project").as_deref(),
            Some("p1")
        );
        assert_eq!(ref_id(v.as_object().unwrap(), "n"), None);
    }

    #[test]
    fn sides_and_permissions() {
        let staff = Viewer {
            email: "a@dashapp.cloud".into(),
            name: "A".into(),
            staff: true,
            manager: true,
        };
        let member = Viewer {
            email: "b@acme.com".into(),
            name: "B".into(),
            staff: false,
            manager: false,
        };
        assert_eq!(staff.side(), "team");
        assert_eq!(member.side(), "client");
        assert!(staff.require_staff().is_ok());
        assert!(staff.require_manager().is_ok());
        assert_eq!(
            member.require_staff().unwrap_err().status,
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            member.require_manager().unwrap_err().status,
            StatusCode::FORBIDDEN
        );
        assert_eq!(refuse("x").status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(
            field_error("a", "b").status,
            StatusCode::UNPROCESSABLE_ENTITY
        );
    }
}
