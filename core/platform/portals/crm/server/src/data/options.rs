//! Managed option lists: org-defined picklists (`option-lists`) and their entries (`option-list-values`), each with
//! a place in the list and an active switch, that lead select fields read their options from. Written only
//! here: a list is addressed by its key, a name is unique within its list, and "Other" always ends the names a lead
//! form offers.

use super::table::{self, Allow, TableQuery};
use super::{clash, flag, int, invalid_one, live, s, slugify};
use crate::leads::choices;
use crate::store;
use mongodb::bson::doc;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::{Actor, RecordView, Records};
use serde::Deserialize;
use serde_json::{Map, Value, json};

pub const LISTS: &str = "option-lists";
pub const VALUES: &str = "option-list-values";
pub const LIST_NOT_FOUND: &str = "List not found";
pub const NOT_FOUND: &str = "Option not found";
pub const NAME_REQUIRED: &str = "Name is required";
pub const DUPLICATE: &str = "An option with that name already exists in this list";
pub const LIST_DUPLICATE: &str = "A list with that key already exists";
pub const ORDER_INVALID: &str = "Use a whole number from 0 up.";
/// Always the last name a lead form offers.
pub const OTHER: &str = "Other";
pub const NAME_MAX: usize = 120;
pub const KEY_MAX: usize = 40;

/// Lists the lead form itself reads. They are there from the start, hold these entries until someone changes them, and
/// cannot be deleted.
struct BuiltIn {
    key: &'static str,
    name: &'static str,
    item_name: &'static str,
    description: &'static str,
    starter: &'static [&'static str],
}

pub const CATEGORIES: &str = "lead-categories";
pub const COLLABORATIONS: &str = "collaboration-types";
pub const COMMUNITY_TYPES: &str = "community-types";
pub const FREQUENCIES: &str = "meetup-frequencies";

const BUILT_IN: [BuiltIn; 4] = [
    BuiltIn {
        key: CATEGORIES,
        name: "Lead categories",
        item_name: "category",
        description: "The Category every lead is put in.",
        starter: &[],
    },
    BuiltIn {
        key: COLLABORATIONS,
        name: "Collaboration types",
        item_name: "collaboration type",
        description: "How a creator works with you (Reach and collaboration on the lead form).",
        starter: &[
            "Paid Post",
            "Barter",
            "Event Appearance",
            "Affiliate",
            "Ambassador",
            "Content Creation",
            "Hosting",
            "Open to Discuss",
        ],
    },
    BuiltIn {
        key: COMMUNITY_TYPES,
        name: "Community types",
        item_name: "community type",
        description: "What kind of community a lead is (Community on the lead form).",
        starter: &[
            "Sports / Fitness",
            "Running Club",
            "Book Club",
            "Hobby Group",
            "Professional / Networking",
            "Parents",
            "Pet Owners",
            "Students / Alumni",
            "Residents / Society",
            "Faith / Culture",
        ],
    },
    BuiltIn {
        key: FREQUENCIES,
        name: "Meetup frequencies",
        item_name: "frequency",
        description: "How often a community meets (Community on the lead form).",
        starter: &["One-time", "Weekly", "Monthly", "Frequently"],
    },
];

fn built_in(key: &str) -> Option<&'static BuiltIn> {
    BUILT_IN.iter().find(|b| b.key == key)
}

/// Makes the built-in lists the organization does not have yet. The mark makes one of two calls at once do it.
async fn ensure_built_in(records: &Records, org: &str, have: &[RecordView]) -> ApiResult<bool> {
    let mut made = false;
    for b in &BUILT_IN {
        if have.iter().any(|r| s(&r.values, "key") == b.key) {
            continue;
        }
        let mark = format!("{org}:option-list:{}", b.key);
        let first = store::coll(&records.db, store::SETTINGS)
            .insert_one(
                doc! { "_id": mark, "org": org, "kind": "option-list", "at": store::now_ms() },
            )
            .await
            .is_ok();
        if !first {
            continue;
        }
        let input = NewList {
            name: b.name.into(),
            key: b.key.into(),
            item_name: b.item_name.into(),
            description: b.description.into(),
            starter: b.starter.iter().map(|n| (*n).to_owned()).collect(),
        };
        create_list(records, org, &input, "system").await?;
        made = true;
    }
    Ok(made)
}

/// The keys of the lists there are, the built-in ones included.
pub async fn keys(records: &Records, org: &str) -> ApiResult<Vec<String>> {
    let mut out: Vec<String> = records
        .all(org, LISTS, &Map::new())
        .await?
        .iter()
        .map(|r| s(&r.values, "key"))
        .collect();
    for b in &BUILT_IN {
        if !out.iter().any(|k| k == b.key) {
            out.push(b.key.to_owned());
        }
    }
    Ok(out)
}

/// A new list.
#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct NewList {
    /// What the list is called, e.g. "Amenities".
    pub name: String,
    /// Its key (lowercase letters, digits and dashes); made from the name when left out. Cannot change later.
    pub key: String,
    /// One entry, for "Add <item>", e.g. "amenity"; defaults to "option".
    pub item_name: String,
    pub description: String,
    /// Starter entries, saved in this order only while the list is empty.
    pub starter: Vec<String>,
}

#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct ListChange {
    pub name: Option<String>,
    pub item_name: Option<String>,
    pub description: Option<String>,
}

/// One entry, new or changed (`managedOption` input).
#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct OptionInput {
    pub name: Option<String>,
    /// Its place in the list (a whole number from 0); a new entry without one goes after the last.
    pub sort_order: Option<i64>,
    pub active: Option<bool>,
}

pub fn list_row(r: &RecordView) -> Value {
    let v = &r.values;
    let item = s(v, "itemName");
    json!({
        "id": r.id,
        "version": r.version,
        "key": s(v, "key"),
        "name": s(v, "name"),
        "itemName": if item.is_empty() { "option".into() } else { item },
        "description": s(v, "description"),
        "builtIn": built_in(&s(v, "key")).is_some(),
        "createdAt": r.created_at,
        "updatedAt": r.updated_at,
    })
}

pub fn option_row(r: &RecordView) -> Value {
    let v = &r.values;
    json!({
        "id": r.id,
        "version": r.version,
        "list": s(v, "list"),
        "name": s(v, "name"),
        "sortOrder": int(v, "sortOrder"),
        "active": flag(v, "active", true),
        "createdAt": r.created_at,
        "updatedAt": r.updated_at,
    })
}

/// `crmSortManagedOptions`: by place, then name.
pub fn sort_options(rows: &mut [Value]) {
    rows.sort_by(|a, b| {
        a["sortOrder"]
            .as_i64()
            .cmp(&b["sortOrder"].as_i64())
            .then_with(|| {
                a["name"]
                    .as_str()
                    .unwrap_or_default()
                    .to_lowercase()
                    .cmp(&b["name"].as_str().unwrap_or_default().to_lowercase())
            })
    });
}

/// `crmNextManagedOrder`: after the last one (0 for an empty list).
pub fn next_order(rows: &[Value]) -> i64 {
    rows.iter()
        .filter_map(|r| r["sortOrder"].as_i64())
        .max()
        .map_or(0, |m| m + 1)
}

/// `activeNames`: the active names in order, with "Other" always last.
pub fn active_names(rows: &[Value]) -> Vec<String> {
    let mut rows: Vec<Value> = rows
        .iter()
        .filter(|r| r["active"] != json!(false))
        .cloned()
        .collect();
    sort_options(&mut rows);
    let mut names: Vec<String> = rows
        .iter()
        .filter_map(|r| r["name"].as_str().map(str::to_owned))
        .filter(|n| n != OTHER)
        .collect();
    names.push(OTHER.into());
    names
}

fn text(value: &str, field: &str, max: usize) -> ApiResult<String> {
    let t = value.trim().to_owned();
    if t.chars().count() > max {
        return Err(invalid_one(field, format!("Use at most {max} characters.")));
    }
    Ok(t)
}

// ---- Lists ----

/// Every list with how many entries it has (and how many are active), by name.
pub async fn lists(records: &Records, org: &str) -> ApiResult<Vec<Value>> {
    let mut all = records.all(org, LISTS, &Map::new()).await?;
    if ensure_built_in(records, org, &all).await? {
        all = records.all(org, LISTS, &Map::new()).await?;
    }
    let values = records.all(org, VALUES, &Map::new()).await?;
    let mut out: Vec<Value> = all
        .iter()
        .map(|r| {
            let mut row = list_row(r);
            let key = s(&r.values, "key");
            let mine: Vec<&RecordView> = values
                .iter()
                .filter(|v| s(&v.values, "list") == key)
                .collect();
            row["count"] = json!(mine.len());
            row["activeCount"] = json!(
                mine.iter()
                    .filter(|v| flag(&v.values, "active", true))
                    .count()
            );
            row
        })
        .collect();
    out.sort_by_key(|r| r["name"].as_str().unwrap_or_default().to_lowercase());
    Ok(out)
}

async fn find(records: &Records, org: &str, key: &str) -> ApiResult<Option<RecordView>> {
    let mut m = Map::new();
    m.insert("key".into(), json!(key));
    Ok(records.all(org, LISTS, &m).await?.into_iter().next())
}

/// The list with this key, or 404. A built-in one is made when it is first asked for.
pub async fn list(records: &Records, org: &str, key: &str) -> ApiResult<RecordView> {
    let mut found = find(records, org, key).await?;
    if found.is_none() && built_in(key).is_some() {
        let all = records.all(org, LISTS, &Map::new()).await?;
        ensure_built_in(records, org, &all).await?;
        found = find(records, org, key).await?;
    }
    found.ok_or_else(|| ApiError::not_found(LIST_NOT_FOUND))
}

pub async fn create_list(
    records: &Records,
    org: &str,
    input: &NewList,
    by: &str,
) -> ApiResult<Value> {
    let name = text(&input.name, "name", NAME_MAX)?;
    if name.is_empty() {
        return Err(invalid_one("name", NAME_REQUIRED));
    }
    let key = if input.key.trim().is_empty() {
        slugify(&name)
    } else {
        input.key.trim().to_lowercase()
    };
    let key: String = key
        .chars()
        .take(KEY_MAX)
        .collect::<String>()
        .trim_matches('-')
        .to_owned();
    let ok = !key.is_empty()
        && key
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    if !ok {
        return Err(invalid_one(
            "key",
            "Use lowercase letters, digits and dashes for the key.",
        ));
    }
    if find(records, org, &key).await?.is_some() {
        return Err(clash(LIST_DUPLICATE));
    }
    let item = text(&input.item_name, "itemName", 60)?;
    let mut values = Map::new();
    values.insert("name".into(), json!(name));
    values.insert("key".into(), json!(key));
    values.insert(
        "itemName".into(),
        json!(if item.is_empty() {
            "option".into()
        } else {
            item
        }),
    );
    values.insert(
        "description".into(),
        json!(text(&input.description, "description", 500)?),
    );
    let r = records
        .create(org, LISTS, &values, None, &Actor::person(by))
        .await?;
    seed(records, org, &key, &input.starter, by).await?;
    Ok(list_row(&r))
}

pub async fn update_list(
    records: &Records,
    org: &str,
    key: &str,
    change: &ListChange,
    by: &str,
) -> ApiResult<Value> {
    let current = list(records, org, key).await?;
    let mut values = current.values.clone();
    if let Some(n) = &change.name {
        let n = text(n, "name", NAME_MAX)?;
        if n.is_empty() {
            return Err(invalid_one("name", NAME_REQUIRED));
        }
        values.insert("name".into(), json!(n));
    }
    if let Some(i) = &change.item_name {
        let i = text(i, "itemName", 60)?;
        values.insert(
            "itemName".into(),
            json!(if i.is_empty() { "option".into() } else { i }),
        );
    }
    if let Some(d) = &change.description {
        values.insert("description".into(), json!(text(d, "description", 500)?));
    }
    let r = super::save(records, org, LISTS, &current, values, by, LIST_NOT_FOUND).await?;
    Ok(list_row(&r))
}

/// Deletes a list and its entries. Leads keep the values they hold. A list the lead form or a dynamic field reads
/// stays.
pub async fn delete_list(records: &Records, org: &str, key: &str, by: &str) -> ApiResult<usize> {
    let current = list(records, org, key).await?;
    if built_in(key).is_some() {
        return Err(clash(
            "The lead form reads this list. Switch off the entries you do not need instead.",
        ));
    }
    let used = crate::leads::settings::fields_on_list(records, org, key).await?;
    if !used.is_empty() {
        return Err(clash(&format!(
            "These dynamic fields take their choices from this list: {}. Change them first.",
            used.join(", ")
        )));
    }
    let entries = entries(records, org, key).await?;
    for e in &entries {
        super::remove(records, org, VALUES, &e.id, by, NOT_FOUND).await?;
    }
    super::remove(records, org, LISTS, &current.id, by, LIST_NOT_FOUND).await?;
    Ok(entries.len())
}

// ---- Entries ----

async fn entries(records: &Records, org: &str, key: &str) -> ApiResult<Vec<RecordView>> {
    let mut m = Map::new();
    m.insert("list".into(), json!(key));
    records.all(org, VALUES, &m).await
}

/// `list(group, includeInactive)`: a list's entries in order.
pub async fn values(
    records: &Records,
    org: &str,
    key: &str,
    include_inactive: bool,
) -> ApiResult<Vec<Value>> {
    list(records, org, key).await?;
    let mut rows: Vec<Value> = entries(records, org, key)
        .await?
        .iter()
        .map(option_row)
        .filter(|r| include_inactive || r["active"] != json!(false))
        .collect();
    sort_options(&mut rows);
    Ok(rows)
}

/// Every entry in order, the switched-off ones too, with how many leads have each.
pub async fn values_in_use(records: &Records, org: &str, key: &str) -> ApiResult<Vec<Value>> {
    let mut rows = values(records, org, key, true).await?;
    let used = choices::on_list_counts(records, org, key).await?;
    for r in &mut rows {
        let n = r["name"].as_str().and_then(|n| used.get(n)).copied();
        r["leads"] = json!(n.unwrap_or_default());
    }
    Ok(rows)
}

/// The table's columns.
const ALLOW: Allow = Allow {
    search: &["name"],
    sort: &["name", "sortOrder", "active", "createdAt", "updatedAt"],
    filter: &["active", "createdAt"],
    default_sort: &[("sortOrder", false), ("name", false)],
};

/// `crmManagedOptionsTable`: scoped to the list first, so a filter can never reach another list's entries.
pub async fn table(records: &Records, org: &str, key: &str, q: &TableQuery) -> ApiResult<Value> {
    list(records, org, key).await?;
    let rows: Vec<Value> = entries(records, org, key)
        .await?
        .iter()
        .map(option_row)
        .collect();
    Ok(table::run(rows, q, &ALLOW))
}

/// `activeNames`: what a lead form offers ("Other" last). A built-in list nobody opened yet offers its starter
/// entries, an unknown one just "Other".
pub async fn names(records: &Records, org: &str, key: &str) -> ApiResult<Vec<String>> {
    if let Some(b) = built_in(key)
        && find(records, org, key).await?.is_none()
    {
        let starter = b.starter.iter().map(|n| (*n).to_owned());
        return Ok(starter.chain([OTHER.to_owned()]).collect());
    }
    let rows: Vec<Value> = entries(records, org, key)
        .await?
        .iter()
        .map(option_row)
        .collect();
    Ok(active_names(&rows))
}

fn order_of(o: Option<i64>) -> ApiResult<Option<i64>> {
    match o {
        Some(n) if n < 0 => Err(invalid_one("sortOrder", ORDER_INVALID)),
        other => Ok(other),
    }
}

async fn taken(
    records: &Records,
    org: &str,
    key: &str,
    name: &str,
    except: Option<&str>,
) -> ApiResult<bool> {
    Ok(entries(records, org, key)
        .await?
        .iter()
        .any(|r| Some(r.id.as_str()) != except && s(&r.values, "name").eq_ignore_ascii_case(name)))
}

pub async fn create_value(
    records: &Records,
    org: &str,
    key: &str,
    input: &OptionInput,
    by: &str,
) -> ApiResult<Value> {
    list(records, org, key).await?;
    let name = text(input.name.as_deref().unwrap_or_default(), "name", NAME_MAX)?;
    if name.is_empty() {
        return Err(invalid_one("name", NAME_REQUIRED));
    }
    let order = order_of(input.sort_order)?;
    if taken(records, org, key, &name, None).await? {
        return Err(clash(DUPLICATE));
    }
    let order = match order {
        Some(o) => o,
        None => next_order(&values(records, org, key, true).await?),
    };
    let mut values = Map::new();
    values.insert("list".into(), json!(key));
    values.insert("name".into(), json!(name));
    values.insert("sortOrder".into(), json!(order));
    values.insert("active".into(), json!(input.active.unwrap_or(true)));
    let r = records
        .create(org, VALUES, &values, None, &Actor::person(by))
        .await?;
    Ok(option_row(&r))
}

async fn entry(records: &Records, org: &str, key: &str, id: &str) -> ApiResult<RecordView> {
    let r = live(records, org, VALUES, id, NOT_FOUND).await?;
    if s(&r.values, "list") != key {
        return Err(ApiError::not_found(NOT_FOUND));
    }
    Ok(r)
}

pub async fn update_value(
    records: &Records,
    org: &str,
    key: &str,
    id: &str,
    input: &OptionInput,
    by: &str,
) -> ApiResult<Value> {
    let current = entry(records, org, key, id).await?;
    let mut values = current.values.clone();
    if let Some(n) = &input.name {
        let name = text(n, "name", NAME_MAX)?;
        if name.is_empty() {
            return Err(invalid_one("name", NAME_REQUIRED));
        }
        if name != s(&values, "name") && taken(records, org, key, &name, Some(id)).await? {
            return Err(clash(DUPLICATE));
        }
        values.insert("name".into(), json!(name));
    }
    if let Some(o) = order_of(input.sort_order)? {
        values.insert("sortOrder".into(), json!(o));
    }
    if let Some(a) = input.active {
        values.insert("active".into(), json!(a));
    }
    let r = super::save(records, org, VALUES, &current, values, by, NOT_FOUND).await?;
    let mut row = option_row(&r);
    let (was, name) = (s(&current.values, "name"), s(&r.values, "name"));
    if was != name {
        let job = choices::move_entry(records, org, key, &was, &name, by).await?;
        if !job.is_null() {
            row["job"] = job;
        }
    }
    Ok(row)
}

/// Deletes an entry. Leads that have it need another entry of the list (`move_to`, its name), which they get in the
/// background: answers that job, or null when no lead had it.
pub async fn delete_value(
    records: &Records,
    org: &str,
    key: &str,
    id: &str,
    move_to: Option<&str>,
    by: &str,
) -> ApiResult<Value> {
    let current = entry(records, org, key, id).await?;
    let name = s(&current.values, "name");
    let used = choices::on_list_counts(records, org, key)
        .await?
        .remove(&name)
        .unwrap_or_default();
    let mut job = Value::Null;
    if used > 0 {
        let Some(to) = move_to.map(str::trim).filter(|t| !t.is_empty()) else {
            let mut e = clash(&format!(
                "{} Say which entry they get instead, or switch it off.",
                choices::in_use(used, &name)
            ));
            e.extra = Some(("leads", json!(used)));
            return Err(e);
        };
        let known = to == OTHER || taken(records, org, key, to, Some(id)).await?;
        if !known || to == name {
            return Err(invalid_one(
                "moveTo",
                "Pick another entry of this list for its leads.",
            ));
        }
        job = choices::move_entry(records, org, key, &name, to, by).await?;
    }
    super::remove(records, org, VALUES, id, by, NOT_FOUND).await?;
    Ok(job)
}

/// `seedDefaults`: fills a list from a starter list only while it is empty. Answers how many were added.
pub async fn seed_list(
    records: &Records,
    org: &str,
    key: &str,
    names: &[String],
    by: &str,
) -> ApiResult<usize> {
    list(records, org, key).await?;
    seed(records, org, key, names, by).await
}

async fn seed(
    records: &Records,
    org: &str,
    key: &str,
    names: &[String],
    by: &str,
) -> ApiResult<usize> {
    if !entries(records, org, key).await?.is_empty() {
        return Ok(0);
    }
    let mut added: Vec<String> = Vec::new();
    for n in names {
        let n = text(n, "starter", NAME_MAX)?;
        if n.is_empty() || n == OTHER || added.iter().any(|a| a.eq_ignore_ascii_case(&n)) {
            continue;
        }
        let mut values = Map::new();
        values.insert("list".into(), json!(key));
        values.insert("name".into(), json!(n));
        values.insert("sortOrder".into(), json!(added.len()));
        values.insert("active".into(), json!(true));
        records
            .create(org, VALUES, &values, None, &Actor::person(by))
            .await?;
        added.push(n);
    }
    Ok(added.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn orders_names_and_puts_other_last() {
        let mut rows = vec![
            json!({ "name": "Stage", "sortOrder": 2, "active": true }),
            json!({ "name": "Other", "sortOrder": 0, "active": true }),
            json!({ "name": "ac", "sortOrder": 1, "active": true }),
            json!({ "name": "Parking", "sortOrder": 1, "active": false }),
            json!({ "name": "Bar", "sortOrder": 1, "active": true }),
        ];
        assert_eq!(active_names(&rows), ["ac", "Bar", "Stage", "Other"]);
        sort_options(&mut rows);
        let order: Vec<&str> = rows.iter().map(|r| r["name"].as_str().unwrap()).collect();
        assert_eq!(order, ["Other", "ac", "Bar", "Parking", "Stage"]);
        assert_eq!(next_order(&rows), 3);
        assert_eq!(next_order(&[]), 0);
        assert_eq!(active_names(&[]), ["Other"]);
    }
}
