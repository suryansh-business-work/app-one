//! The employee directory: search, filters, sorting and pages over everyone on record. Rows carry the job only,
//! never pay, bank, tax or home details.

use super::desk_user;
use crate::store::{opt, s};
use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::records::{RecordView, Records};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::cmp::Ordering;
use std::collections::{BTreeSet, HashMap};

pub const PAGE_SIZE: usize = 50;
const SORTS: [&str; 7] = [
    "name",
    "employeeCode",
    "jobTitle",
    "department",
    "employmentType",
    "joinDate",
    "status",
];
const SEARCHED: [&str; 5] = ["name", "employeeCode", "email", "jobTitle", "department"];

#[derive(Debug, Deserialize, Default, Clone)]
#[serde(rename_all = "camelCase", default)]
pub struct DirectoryQuery {
    pub q: String,
    pub status: String,
    pub department: String,
    #[serde(rename = "type")]
    pub employment_type: String,
    /// Only the people who report to this employee.
    pub manager: String,
    pub sort: String,
    pub dir: String,
    pub page: Option<usize>,
}

pub async fn list(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<DirectoryQuery>,
) -> ApiResult<Json<Value>> {
    desk_user(&st, &headers, &org).await?;
    find(&st.records, &org, &q).await.map(Json)
}

pub async fn find(records: &Records, org: &str, q: &DirectoryQuery) -> ApiResult<Value> {
    if !q.sort.is_empty() && !SORTS.contains(&q.sort.as_str()) {
        return Err(ApiError::bad_request(format!("Cannot sort by {}.", q.sort)));
    }
    let people = records.all(org, "employees", &Map::new()).await?;
    Ok(page_of(&people, q))
}

fn matches(p: &RecordView, q: &DirectoryQuery, words: &str) -> bool {
    let is = |key: &str, want: &str| want.is_empty() || s(&p.values, key) == want;
    is("status", &q.status)
        && is("department", &q.department)
        && is("employmentType", &q.employment_type)
        && is("manager", &q.manager)
        && (words.is_empty()
            || SEARCHED
                .iter()
                .any(|k| s(&p.values, k).to_lowercase().contains(words)))
}

/// Empty values come last either way; people with the same value stay in name order.
fn order(a: &RecordView, b: &RecordView, by: &str, down: bool) -> Ordering {
    let low = |r: &RecordView, key: &str| s(&r.values, key).to_lowercase();
    let (x, y) = (low(a, by), low(b, by));
    let values = match (x.is_empty(), y.is_empty()) {
        (true, false) => Ordering::Greater,
        (false, true) => Ordering::Less,
        _ if down => y.cmp(&x),
        _ => x.cmp(&y),
    };
    values.then_with(|| low(a, "name").cmp(&low(b, "name")))
}

/// One page of the people that match, with the departments in use for the filter.
fn page_of(people: &[RecordView], q: &DirectoryQuery) -> Value {
    let names: HashMap<&str, &str> = people
        .iter()
        .map(|p| (p.id.as_str(), s(&p.values, "name")))
        .collect();
    let words = q.q.trim().to_lowercase();
    let mut found: Vec<&RecordView> = people.iter().filter(|p| matches(p, q, &words)).collect();
    let by = if q.sort.is_empty() { "name" } else { &q.sort };
    found.sort_by(|a, b| order(a, b, by, q.dir == "desc"));
    let page = q.page.unwrap_or(1).max(1);
    let items: Vec<Value> = found
        .iter()
        .skip((page - 1).saturating_mul(PAGE_SIZE))
        .take(PAGE_SIZE)
        .map(|p| {
            let v = &p.values;
            let manager = opt(v, "manager")
                .and_then(|id| Some(json!({ "id": id, "name": names.get(id)? })));
            json!({
                "id": p.id, "name": s(v, "name"), "email": s(v, "email"), "employeeCode": opt(v, "employeeCode"),
                "jobTitle": opt(v, "jobTitle"), "department": opt(v, "department"), "location": opt(v, "location"),
                "employmentType": opt(v, "employmentType"), "status": s(v, "status"), "joinDate": opt(v, "joinDate"),
                "manager": manager,
            })
        })
        .collect();
    let departments: BTreeSet<&str> = people
        .iter()
        .filter_map(|p| opt(&p.values, "department"))
        .collect();
    json!({ "items": items, "total": found.len(), "page": page, "pageSize": PAGE_SIZE, "departments": departments })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::record;

    fn names(v: &Value) -> Vec<&str> {
        let items = v["items"].as_array().unwrap();
        items.iter().map(|r| r["name"].as_str().unwrap()).collect()
    }

    fn ask(change: impl Fn(&mut DirectoryQuery)) -> DirectoryQuery {
        let mut q = DirectoryQuery::default();
        change(&mut q);
        q
    }

    #[test]
    fn finds_sorts_and_pages_without_private_fields() {
        let mut people = vec![
            record(
                "a",
                "",
                json!({ "name": "Asha", "email": "asha@acme.com", "department": "Sales", "status": "active", "joinDate": "2024-02-01", "pan": "ABCDE1234F" }),
            ),
            record(
                "r",
                "",
                json!({ "name": "ravi", "email": "ravi@acme.com", "status": "active", "joinDate": "2023-02-01", "manager": "a", "employmentType": "contract" }),
            ),
            record(
                "m",
                "",
                json!({ "name": "Meera", "email": "meera@acme.com", "department": "Design", "status": "exited", "manager": "gone" }),
            ),
        ];
        let all = page_of(&people, &ask(|_| {}));
        assert_eq!(names(&all), ["Asha", "Meera", "ravi"]);
        assert_eq!(all["departments"], json!(["Design", "Sales"]));
        let manager = &all["items"][2]["manager"];
        assert_eq!(*manager, json!({ "id": "a", "name": "Asha" }));
        assert!(all["items"][1]["manager"].is_null());
        assert!(!all.to_string().contains("ABCDE"));
        let sorted = |dir: &str| {
            page_of(
                &people,
                &ask(|q| {
                    q.sort = "joinDate".into();
                    q.dir = dir.into();
                }),
            )
        };
        assert_eq!(names(&sorted("asc")), ["ravi", "Asha", "Meera"]);
        assert_eq!(names(&sorted("desc")), ["Asha", "ravi", "Meera"]);
        for (query, expected) in [
            (ask(|q| q.q = " MEERA@ ".into()), "Meera"),
            (ask(|q| q.department = "Sales".into()), "Asha"),
            (ask(|q| q.employment_type = "contract".into()), "ravi"),
            (ask(|q| q.manager = "a".into()), "ravi"),
            (ask(|q| q.status = "exited".into()), "Meera"),
        ] {
            assert_eq!(names(&page_of(&people, &query)), [expected]);
        }
        for i in 0..60 {
            let name = format!("Z {i:02}");
            people.push(record(
                &name,
                "",
                json!({ "name": name, "status": "active" }),
            ));
        }
        let second = page_of(&people, &ask(|q| q.page = Some(2)));
        assert_eq!(second["total"], 63);
        assert_eq!(names(&second).len(), 13);
    }
}
