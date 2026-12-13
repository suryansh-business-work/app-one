//! Per-person saved table views and dashboard layouts (README "Saved table views", "Dashboard layouts"). A view is
//! a table's own state (columns, filters, sort, page size) under a name; a layout is a board's arrangement. Both
//! belong to one person in one organization; the engine stores them as JSON it does not read.

use crate::error::{ApiError, ApiResult};
use crate::http::AppState;
use crate::values::FieldErrors;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::get;
use axum::{Json, Router};
use futures::TryStreamExt;
use mongodb::bson::{Bson, DateTime, Document, doc};
use mongodb::options::ReturnDocument;
use mongodb::{Collection, Database, IndexModel};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub const VIEWS: &str = "_views";
pub const LAYOUTS: &str = "_layouts";
pub const NAME_MAX: usize = 60;
pub const VIEWS_PER_TABLE: u64 = 50;
pub const STATE_MAX: usize = 16 * 1024;
pub const LAYOUT_MAX: usize = 64 * 1024;

/// A saved view.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub id: String,
    pub table: String,
    pub name: String,
    pub state: Value,
    pub is_default: bool,
    pub version: i64,
    pub created_at: String,
    pub updated_at: String,
}

fn iso(d: &Document, k: &str) -> Option<String> {
    d.get_datetime(k)
        .ok()
        .and_then(|t| t.try_to_rfc3339_string().ok())
}

impl View {
    fn from_doc(d: &Document) -> Self {
        Self {
            id: d.get_str("_id").unwrap_or_default().to_owned(),
            table: d.get_str("table").unwrap_or_default().to_owned(),
            name: d.get_str("name").unwrap_or_default().to_owned(),
            state: d
                .get_str("state")
                .ok()
                .and_then(|s| serde_json::from_str(s).ok())
                .unwrap_or(Value::Null),
            is_default: d.get_bool("isDefault").unwrap_or(false),
            version: d.get_i64("version").unwrap_or(1),
            created_at: iso(d, "createdAt").unwrap_or_default(),
            updated_at: iso(d, "updatedAt").unwrap_or_default(),
        }
    }
}

/// A table or board id: `a-z 0-9 . _ -`, 1 to 80 characters.
pub fn id_ok(id: &str) -> bool {
    (1..=80).contains(&id.len())
        && id
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || "._-".contains(c))
}

pub(crate) async fn ensure_indexes(db: &Database) -> Result<(), mongodb::error::Error> {
    db.collection::<Document>(VIEWS)
        .create_index(
            IndexModel::builder()
                .keys(doc! { "orgId": 1, "owner": 1, "table": 1, "nameKey": 1 })
                .build(),
        )
        .await?;
    Ok(())
}

fn views(db: &Database) -> Collection<Document> {
    db.collection(VIEWS)
}

fn name_error(msg: &str) -> ApiError {
    let mut f = FieldErrors::new();
    f.insert("name".into(), msg.into());
    ApiError::invalid(f)
}

fn state_text(state: &Value) -> ApiResult<String> {
    let text = state.to_string();
    if text.len() > STATE_MAX {
        return Err(ApiError::bad_request(
            "This view is too large to save (16 KB at most).",
        ));
    }
    Ok(text)
}

/// The person's views of a table: the default first, then by name.
pub async fn list(db: &Database, org: &str, owner: &str, table: &str) -> ApiResult<Vec<View>> {
    let rows: Vec<Document> = views(db)
        .find(doc! { "orgId": org, "owner": owner, "table": table })
        .sort(doc! { "isDefault": -1, "nameKey": 1 })
        .await?
        .try_collect()
        .await?;
    Ok(rows.iter().map(View::from_doc).collect())
}

/// Checks a name: not blank, at most 60 characters, not used by another of the person's views of the table.
async fn check_name(
    db: &Database,
    org: &str,
    owner: &str,
    table: &str,
    name: &str,
    except: Option<&str>,
) -> ApiResult<String> {
    let name = name.trim();
    if name.is_empty() {
        return Err(name_error("Name the view."));
    }
    if name.chars().count() > NAME_MAX {
        return Err(name_error("Use at most 60 characters."));
    }
    let mut filter =
        doc! { "orgId": org, "owner": owner, "table": table, "nameKey": name.to_lowercase() };
    if let Some(id) = except {
        filter.insert("_id", doc! { "$ne": id });
    }
    if views(db).count_documents(filter).await? > 0 {
        return Err(name_error("You already have a view with this name."));
    }
    Ok(name.to_owned())
}

/// Clears the default flag of the person's other views of the table.
async fn clear_default(
    db: &Database,
    org: &str,
    owner: &str,
    table: &str,
    except: &str,
) -> ApiResult<()> {
    views(db)
        .update_many(
            doc! { "orgId": org, "owner": owner, "table": table, "isDefault": true, "_id": { "$ne": except } },
            doc! { "$set": { "isDefault": false }, "$inc": { "version": 1_i64 } },
        )
        .await?;
    Ok(())
}

/// Saves a new view.
pub async fn create(
    db: &Database,
    org: &str,
    owner: &str,
    table: &str,
    name: &str,
    state: &Value,
    is_default: bool,
) -> ApiResult<View> {
    let name = check_name(db, org, owner, table, name, None).await?;
    let state = state_text(state)?;
    let count = views(db)
        .count_documents(doc! { "orgId": org, "owner": owner, "table": table })
        .await?;
    if count >= VIEWS_PER_TABLE {
        return Err(name_error(
            "You have 50 views of this table. Delete one first.",
        ));
    }
    let now = DateTime::now();
    let id = uuid::Uuid::new_v4().simple().to_string();
    let row = doc! {
        "_id": &id, "orgId": org, "owner": owner, "table": table, "name": &name, "nameKey": name.to_lowercase(),
        "state": state, "isDefault": is_default, "version": 1_i64, "createdAt": now, "updatedAt": now,
    };
    views(db).insert_one(&row).await?;
    if is_default {
        clear_default(db, org, owner, table, &id).await?;
    }
    Ok(View::from_doc(&row))
}

/// Changes a view; `version` is the one read (409 with the current view when stale).
#[allow(clippy::too_many_arguments)]
pub async fn update(
    db: &Database,
    org: &str,
    owner: &str,
    table: &str,
    id: &str,
    name: Option<&str>,
    state: Option<&Value>,
    is_default: Option<bool>,
    version: i64,
) -> ApiResult<View> {
    let key = doc! { "_id": id, "orgId": org, "owner": owner, "table": table };
    let current = views(db)
        .find_one(key.clone())
        .await?
        .ok_or_else(|| ApiError::not_found("This view does not exist."))?;
    let current = View::from_doc(&current);
    if current.version != version {
        return Err(ApiError::conflict(json!(current)));
    }
    let mut set = doc! { "updatedAt": DateTime::now() };
    if let Some(n) = name {
        let n = check_name(db, org, owner, table, n, Some(id)).await?;
        set.insert("nameKey", n.to_lowercase());
        set.insert("name", n);
    }
    if let Some(s) = state {
        set.insert("state", state_text(s)?);
    }
    if let Some(d) = is_default {
        set.insert("isDefault", d);
    }
    let mut filter = key;
    filter.insert("version", version);
    let saved = views(db)
        .find_one_and_update(filter, doc! { "$set": set, "$inc": { "version": 1_i64 } })
        .return_document(ReturnDocument::After)
        .await?;
    let Some(saved) = saved else {
        let now = views(db)
            .find_one(doc! { "_id": id })
            .await?
            .map_or(Value::Null, |d| json!(View::from_doc(&d)));
        return Err(ApiError::conflict(now));
    };
    if is_default == Some(true) {
        clear_default(db, org, owner, table, id).await?;
    }
    Ok(View::from_doc(&saved))
}

/// Deletes a view.
pub async fn delete(db: &Database, org: &str, owner: &str, table: &str, id: &str) -> ApiResult<()> {
    let res = views(db)
        .delete_one(doc! { "_id": id, "orgId": org, "owner": owner, "table": table })
        .await?;
    if res.deleted_count == 0 {
        return Err(ApiError::not_found("This view does not exist."));
    }
    Ok(())
}

/// The person's layout of a board: `(layout, updatedAt)`, `(null, None)` when never saved.
pub async fn layout(
    db: &Database,
    org: &str,
    owner: &str,
    board: &str,
) -> ApiResult<(Value, Option<String>)> {
    let d = db
        .collection::<Document>(LAYOUTS)
        .find_one(doc! { "_id": format!("{org}|{owner}|{board}") })
        .await?;
    Ok(d.map_or((Value::Null, None), |d| {
        (
            d.get_str("layout")
                .ok()
                .and_then(|l| serde_json::from_str(l).ok())
                .unwrap_or(Value::Null),
            iso(&d, "updatedAt"),
        )
    }))
}

/// Saves the person's layout of a board (any JSON, at most 64 KB).
pub async fn save_layout(
    db: &Database,
    org: &str,
    owner: &str,
    board: &str,
    layout: &Value,
) -> ApiResult<(Value, Option<String>)> {
    let text = layout.to_string();
    if text.len() > LAYOUT_MAX {
        return Err(ApiError::bad_request(
            "This layout is too large to save (64 KB at most).",
        ));
    }
    let now = DateTime::now();
    db.collection::<Document>(LAYOUTS)
        .update_one(
            doc! { "_id": format!("{org}|{owner}|{board}") },
            doc! { "$set": { "orgId": org, "owner": owner, "board": board, "layout": text, "updatedAt": now } },
        )
        .upsert(true)
        .await?;
    Ok((layout.clone(), now.try_to_rfc3339_string().ok()))
}

/// Back to the default layout.
pub async fn reset_layout(db: &Database, org: &str, owner: &str, board: &str) -> ApiResult<()> {
    db.collection::<Document>(LAYOUTS)
        .delete_one(doc! { "_id": format!("{org}|{owner}|{board}") })
        .await?;
    Ok(())
}

// HTTP routes

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/views/{table}", get(list_views).post(create_view))
        .route(
            "/o/{org}/views/{table}/{id}",
            axum::routing::put(update_view).delete(delete_view),
        )
        .route(
            "/o/{org}/layouts/{board}",
            get(read_layout).put(put_layout).delete(delete_layout),
        )
}

async fn person(s: &AppState, headers: &HeaderMap, org: &str, id: &str) -> ApiResult<String> {
    let (user, _) = s.org(headers, org).await?;
    if !id_ok(id) {
        return Err(ApiError::bad_request(
            "Use a-z, 0-9, dot, underscore and dash, at most 80 characters.",
        ));
    }
    Ok(user.email)
}

async fn list_views(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, table)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let owner = person(&s, &headers, &org, &table).await?;
    Ok(Json(
        json!({ "items": list(&s.records.db, &org, &owner, &table).await? }),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewView {
    name: String,
    #[serde(default)]
    state: Value,
    #[serde(default)]
    is_default: bool,
}

async fn create_view(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, table)): Path<(String, String)>,
    Json(b): Json<NewView>,
) -> ApiResult<(StatusCode, Json<View>)> {
    let owner = person(&s, &headers, &org, &table).await?;
    let v = create(
        &s.records.db,
        &org,
        &owner,
        &table,
        &b.name,
        &b.state,
        b.is_default,
    )
    .await?;
    Ok((StatusCode::CREATED, Json(v)))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ViewChange {
    name: Option<String>,
    state: Option<Value>,
    is_default: Option<bool>,
    version: i64,
}

async fn update_view(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, table, id)): Path<(String, String, String)>,
    Json(b): Json<ViewChange>,
) -> ApiResult<Json<View>> {
    let owner = person(&s, &headers, &org, &table).await?;
    Ok(Json(
        update(
            &s.records.db,
            &org,
            &owner,
            &table,
            &id,
            b.name.as_deref(),
            b.state.as_ref(),
            b.is_default,
            b.version,
        )
        .await?,
    ))
}

async fn delete_view(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, table, id)): Path<(String, String, String)>,
) -> ApiResult<StatusCode> {
    let owner = person(&s, &headers, &org, &table).await?;
    delete(&s.records.db, &org, &owner, &table, &id).await?;
    Ok(StatusCode::NO_CONTENT)
}

fn layout_json(board: &str, (layout, at): (Value, Option<String>)) -> Json<Value> {
    Json(
        json!({ "board": board, "layout": layout, "updatedAt": at.map_or(Bson::Null, Bson::String).into_relaxed_extjson() }),
    )
}

async fn read_layout(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, board)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let owner = person(&s, &headers, &org, &board).await?;
    Ok(layout_json(
        &board,
        layout(&s.records.db, &org, &owner, &board).await?,
    ))
}

#[derive(Deserialize)]
struct LayoutBody {
    layout: Value,
}

async fn put_layout(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, board)): Path<(String, String)>,
    Json(b): Json<LayoutBody>,
) -> ApiResult<Json<Value>> {
    let owner = person(&s, &headers, &org, &board).await?;
    Ok(layout_json(
        &board,
        save_layout(&s.records.db, &org, &owner, &board, &b.layout).await?,
    ))
}

async fn delete_layout(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, board)): Path<(String, String)>,
) -> ApiResult<StatusCode> {
    let owner = person(&s, &headers, &org, &board).await?;
    reset_layout(&s.records.db, &org, &owner, &board).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    #[test]
    fn checks_ids() {
        assert!(super::id_ok("crm-leads.v2_x"));
        assert!(!super::id_ok("CRM"));
        assert!(!super::id_ok(""));
        assert!(!super::id_ok("a/b"));
        assert!(!super::id_ok(&"a".repeat(81)));
    }
}
