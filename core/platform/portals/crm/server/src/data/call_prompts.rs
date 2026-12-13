//! AI call prompts ("Static content"): the `call-scripts` module. Its records are written through the engine's
//! module API and MCP tools, where `portal.json` patterns hold Duncit's lengths (name 2-80, description up to 200,
//! static content 10-5,000); this adds the list page (search across the content, active first) and the context an
//! AI call speaks from.

use super::table::{self, Allow, TableQuery};
use super::{flag, s};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::{RecordView, Records};
use serde_json::{Map, Value, json};

pub const PROMPTS: &str = "call-scripts";
pub const NOT_FOUND: &str = "Call prompt not found";

/// Duncit's `CALL_PROMPT_TABLE_CONFIG`; the default order is active first, then by name.
const ALLOW: Allow = Allow {
    search: &["name", "description", "script"],
    sort: &[
        "name",
        "language",
        "audience",
        "active",
        "createdAt",
        "updatedAt",
    ],
    filter: &["name", "active", "language", "audience", "createdAt"],
    default_sort: &[("active", true), ("name", false)],
};

/// One prompt as the list and the MCP tools show it.
pub fn row(r: &RecordView) -> Value {
    let v = &r.values;
    let language = s(v, "language");
    let audience = s(v, "audience");
    json!({
        "id": r.id,
        "version": r.version,
        "name": s(v, "name"),
        "description": s(v, "description"),
        "language": if language.is_empty() { "auto".into() } else { language },
        "audience": if audience.is_empty() { "any".into() } else { audience },
        "script": s(v, "script"),
        "active": flag(v, "active", true),
        "createdBy": r.created_by,
        "createdAt": r.created_at,
        "updatedAt": r.updated_at,
    })
}

async fn rows(records: &Records, org: &str) -> ApiResult<Vec<Value>> {
    Ok(records
        .all(org, PROMPTS, &Map::new())
        .await?
        .iter()
        .map(row)
        .collect())
}

/// `crmCallPromptsTable`: search name, description and content; filters; active first, then name.
pub async fn table(records: &Records, org: &str, q: &TableQuery) -> ApiResult<Value> {
    Ok(table::run(rows(records, org).await?, q, &ALLOW))
}

/// `crmCallPrompts`: every prompt matching the search (and `active` when given), active first, then by name.
pub async fn list(
    records: &Records,
    org: &str,
    search: Option<&str>,
    active: Option<bool>,
) -> ApiResult<Vec<Value>> {
    let mut q = TableQuery {
        search: search.unwrap_or_default().to_owned(),
        ..TableQuery::default()
    };
    if let Some(a) = active {
        q.filters.push(table::Filter {
            field: "active".into(),
            op: if a { "is_true" } else { "is_false" }.into(),
            ..table::Filter::default()
        });
    }
    Ok(table::select(rows(records, org).await?, &q, &ALLOW))
}

/// `resolveContext`: the content and language an AI call speaks from, for an active prompt only.
pub async fn context(records: &Records, org: &str, id: &str) -> ApiResult<Value> {
    let r = records
        .get(org, PROMPTS, id)
        .await?
        .filter(|r| r.deleted_at.is_none() && flag(&r.values, "active", true))
        .ok_or_else(|| ApiError::not_found(NOT_FOUND))?;
    let row = row(&r);
    Ok(
        json!({ "id": row["id"], "name": row["name"], "context": row["script"], "language": row["language"] }),
    )
}
