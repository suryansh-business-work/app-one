//! The services offered catalogue (`services-offered`): service titles filed under an organization's own group and
//! optional sub-group (Duncit's Super › Category › Sub pod taxonomy), each shown on the lead forms of the lead types
//! it applies to. Written only here (the module is `"writes": "extension"`): titles are slugged, de-duplicated within
//! their group and sub-group, and at least one lead type stays on.

use super::table::{self, Allow, TableQuery};
use super::{clash, flag, int, invalid_one, lead_types, live, s, slugify};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::{Actor, RecordView, Records};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, BTreeSet};

pub const SERVICES: &str = "services-offered";
pub const NOT_FOUND: &str = "Service not found";
pub const NO_GROUP: &str = "Group is required";
pub const NO_TITLES: &str = "Add at least one service title";
pub const NO_TITLE: &str = "Title is required";
pub const NO_TARGET: &str = "Pick at least one lead type";
pub const DUPLICATE: &str = "A service with that title already exists in this category";
/// The longest title, group or sub-group.
pub const TEXT_MAX: usize = 120;

/// What `create_services_offered` takes: many titles under one group and sub-group.
#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct NewServices {
    /// The group the titles are filed under (required), e.g. "Events".
    pub group: String,
    /// An optional sub-group within the group, e.g. "Corporate".
    pub sub_group: String,
    /// The service titles; blanks and repeats (by slug) are dropped, titles already in the group are skipped.
    pub titles: Vec<String>,
    /// The lead types whose lead forms offer these titles (`leads.leadType` values); omitted = every type.
    pub applies_to: Option<Vec<String>>,
}

/// What `update_service_offered` changes; the group and sub-group stay.
#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct ServiceChange {
    pub title: Option<String>,
    pub active: Option<bool>,
    pub sort_order: Option<i64>,
    /// The lead types it applies to; at least one.
    pub applies_to: Option<Vec<String>>,
}

/// Filters of `list_services_offered` and the lead forms' picker.
#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct ServiceFilter {
    pub group: Option<String>,
    pub sub_group: Option<String>,
    pub active: Option<bool>,
    /// Only services a lead of this type is offered.
    pub lead_type: Option<String>,
    /// Matched against the title.
    pub search: Option<String>,
}

fn applies_to(v: &Map<String, Value>) -> Vec<String> {
    v.get("appliesTo")
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(|x| x.as_str().map(str::to_owned))
                .collect()
        })
        .unwrap_or_default()
}

/// One service as the list, the dialogs and the MCP tools show it: `for_<type>` is one flag per lead type (the
/// hidden "For <type>" columns sort and filter those).
pub fn row(records: &Records, r: &RecordView) -> Value {
    let v = &r.values;
    let on = applies_to(v);
    let mut out = json!({
        "id": r.id,
        "version": r.version,
        "title": s(v, "title"),
        "slug": s(v, "slug"),
        "group": s(v, "group"),
        "subGroup": s(v, "subGroup"),
        "appliesTo": on,
        "active": flag(v, "active", true),
        "sortOrder": int(v, "sortOrder"),
        "createdAt": r.created_at,
        "updatedAt": r.updated_at,
    });
    for (t, _) in lead_types(records) {
        out[format!("for_{t}")] = json!(on.contains(&t));
    }
    out
}

/// The lead types picked, in the leads' own order, or a field error.
fn targets(records: &Records, picked: Option<&Vec<String>>) -> ApiResult<Vec<String>> {
    let types = lead_types(records);
    let Some(picked) = picked else {
        return Ok(types.into_iter().map(|(v, _)| v).collect());
    };
    if let Some(bad) = picked.iter().find(|p| !types.iter().any(|(v, _)| v == *p)) {
        return Err(invalid_one(
            "appliesTo",
            format!("Unknown lead type \"{bad}\""),
        ));
    }
    let on: Vec<String> = types
        .into_iter()
        .map(|(v, _)| v)
        .filter(|v| picked.contains(v))
        .collect();
    if on.is_empty() {
        return Err(invalid_one("appliesTo", NO_TARGET));
    }
    Ok(on)
}

fn clean(text: &str, field: &str, label: &str) -> ApiResult<String> {
    let t = text.trim().to_owned();
    if t.chars().count() > TEXT_MAX {
        return Err(invalid_one(
            field,
            format!("Keep the {label} under {TEXT_MAX} characters"),
        ));
    }
    Ok(t)
}

async fn all(records: &Records, org: &str) -> ApiResult<Vec<RecordView>> {
    records.all(org, SERVICES, &Map::new()).await
}

fn same_slot(r: &RecordView, group: &str, sub_group: &str) -> bool {
    s(&r.values, "group").to_lowercase() == group.to_lowercase()
        && s(&r.values, "subGroup").to_lowercase() == sub_group.to_lowercase()
}

/// `createMany`: adds one or many titles under one group and sub-group. Titles already in that slot are skipped
/// quietly (adding again does nothing) and the batch is de-duplicated by slug. Answers the services made and how many
/// titles were skipped.
pub async fn create_many(
    records: &Records,
    org: &str,
    input: &NewServices,
    by: &str,
) -> ApiResult<Value> {
    let group = clean(&input.group, "group", "group")?;
    if group.is_empty() {
        return Err(invalid_one("group", NO_GROUP));
    }
    let sub_group = clean(&input.sub_group, "subGroup", "sub-group")?;
    let mut titles: Vec<String> = Vec::new();
    for t in &input.titles {
        let t = clean(t, "titles", "title")?;
        if !t.is_empty() && !titles.contains(&t) {
            titles.push(t);
        }
    }
    if titles.is_empty() {
        return Err(invalid_one("titles", NO_TITLES));
    }
    let on = targets(records, input.applies_to.as_ref())?;
    let existing = all(records, org).await?;
    // A group's spelling is kept from its first service, so "events" files under "Events".
    let group = existing
        .iter()
        .map(|r| s(&r.values, "group"))
        .find(|g| g.to_lowercase() == group.to_lowercase())
        .unwrap_or(group);
    let sub_group = existing
        .iter()
        .filter(|r| s(&r.values, "group") == group)
        .map(|r| s(&r.values, "subGroup"))
        .find(|g| g.to_lowercase() == sub_group.to_lowercase())
        .unwrap_or(sub_group);
    let mut have: BTreeSet<String> = existing
        .iter()
        .filter(|r| same_slot(r, &group, &sub_group))
        .map(|r| s(&r.values, "slug"))
        .collect();
    let mut order = existing
        .iter()
        .filter(|r| same_slot(r, &group, &sub_group))
        .map(|r| int(&r.values, "sortOrder"))
        .max()
        .map_or(0, |m| m + 1);
    let mut created = Vec::new();
    let mut skipped = 0;
    for title in titles {
        let slug = slugify(&title);
        if slug.is_empty() || !have.insert(slug.clone()) {
            skipped += 1;
            continue;
        }
        let mut values = Map::new();
        values.insert("title".into(), json!(title));
        values.insert("slug".into(), json!(slug));
        values.insert("group".into(), json!(group));
        values.insert("subGroup".into(), json!(sub_group));
        values.insert("appliesTo".into(), json!(on));
        values.insert("active".into(), json!(true));
        values.insert("sortOrder".into(), json!(order));
        order += 1;
        let r = records
            .create(org, SERVICES, &values, None, &Actor::person(by))
            .await?;
        created.push(row(records, &r));
    }
    Ok(json!({ "created": created, "skipped": skipped }))
}

/// `update`: a re-title checks for a duplicate slug in the same slot; the lead types keep at least one on.
pub async fn update(
    records: &Records,
    org: &str,
    id: &str,
    change: &ServiceChange,
    by: &str,
) -> ApiResult<Value> {
    let current = live(records, org, SERVICES, id, NOT_FOUND).await?;
    let mut values = current.values.clone();
    if let Some(t) = &change.title {
        let title = clean(t, "title", "title")?;
        let slug = slugify(&title);
        if slug.is_empty() {
            return Err(invalid_one("title", NO_TITLE));
        }
        if slug != s(&values, "slug") {
            let group = s(&values, "group");
            let sub_group = s(&values, "subGroup");
            let dupe = all(records, org).await?.iter().any(|r| {
                r.id != current.id
                    && same_slot(r, &group, &sub_group)
                    && s(&r.values, "slug") == slug
            });
            if dupe {
                return Err(clash(DUPLICATE));
            }
        }
        values.insert("title".into(), json!(title));
        values.insert("slug".into(), json!(slug));
    }
    if let Some(a) = change.active {
        values.insert("active".into(), json!(a));
    }
    if let Some(o) = change.sort_order {
        if o < 0 {
            return Err(invalid_one("sortOrder", "Use a whole number from 0 up."));
        }
        values.insert("sortOrder".into(), json!(o));
    }
    if let Some(a) = &change.applies_to {
        values.insert("appliesTo".into(), json!(targets(records, Some(a))?));
    }
    let r = super::save(records, org, SERVICES, &current, values, by, NOT_FOUND).await?;
    Ok(row(records, &r))
}

pub async fn remove(records: &Records, org: &str, id: &str, by: &str) -> ApiResult<()> {
    super::remove(records, org, SERVICES, id, by, NOT_FOUND).await
}

/// Duncit's `SERVICE_OFFERED_TABLE_CONFIG` (with group and sub-group for the category names).
fn allow(types: &[String]) -> Allow<'static> {
    let mut sort = vec!["title", "sortOrder", "active", "createdAt", "updatedAt"];
    let mut filter = vec![
        "title",
        "group",
        "subGroup",
        "active",
        "sortOrder",
        "createdAt",
    ];
    for t in types {
        let key: &'static str = Box::leak(format!("for_{t}").into_boxed_str());
        sort.push(key);
        filter.push(key);
    }
    Allow {
        search: &["title", "slug"],
        sort: Box::leak(sort.into_boxed_slice()),
        filter: Box::leak(filter.into_boxed_slice()),
        default_sort: &[("sortOrder", false), ("title", false)],
    }
}

/// The allowlist, built once per portal (the lead types come from the definition, which never changes).
fn allowed(records: &Records) -> &'static Allow<'static> {
    static ALLOW: std::sync::OnceLock<Allow<'static>> = std::sync::OnceLock::new();
    ALLOW.get_or_init(|| {
        let types: Vec<String> = lead_types(records).into_iter().map(|(v, _)| v).collect();
        allow(&types)
    })
}

async fn rows(records: &Records, org: &str) -> ApiResult<Vec<Value>> {
    Ok(all(records, org)
        .await?
        .iter()
        .map(|r| row(records, r))
        .collect())
}

/// `crmServicesOfferedTable`: search title or slug; filters; sort order, then title.
pub async fn table(records: &Records, org: &str, q: &TableQuery) -> ApiResult<Value> {
    Ok(table::run(rows(records, org).await?, q, allowed(records)))
}

/// `list`: by group, sub-group, active and lead type, with a title search; sort order, then title.
pub async fn list(records: &Records, org: &str, f: &ServiceFilter) -> ApiResult<Vec<Value>> {
    let mut q = TableQuery::default();
    let mut eq = |field: &str, value: &Option<String>| {
        if let Some(v) = value.as_ref().filter(|v| !v.trim().is_empty()) {
            q.filters.push(table::Filter {
                field: field.into(),
                op: "eq".into(),
                value: Some(v.trim().to_owned()),
                values: None,
            });
        }
    };
    eq("group", &f.group);
    eq("subGroup", &f.sub_group);
    if let Some(a) = f.active {
        q.filters.push(table::Filter {
            field: "active".into(),
            op: if a { "is_true" } else { "is_false" }.into(),
            ..table::Filter::default()
        });
    }
    if let Some(t) = f.lead_type.as_ref().filter(|t| !t.is_empty()) {
        q.filters.push(table::Filter {
            field: format!("for_{t}"),
            op: "is_true".into(),
            ..table::Filter::default()
        });
    }
    let search = f.search.clone().unwrap_or_default().trim().to_lowercase();
    let picked = table::select(rows(records, org).await?, &q, allowed(records));
    Ok(picked
        .into_iter()
        .filter(|r| search.is_empty() || table::text(r, "title").contains(&search))
        .collect())
}

/// The active titles a lead form of `lead_type` offers (optionally in one group), in catalogue order.
pub async fn titles_for(
    records: &Records,
    org: &str,
    lead_type: &str,
    group: Option<String>,
) -> ApiResult<Vec<String>> {
    let f = ServiceFilter {
        group,
        active: Some(true),
        lead_type: Some(lead_type.to_owned()),
        ..ServiceFilter::default()
    };
    let mut seen = BTreeSet::new();
    Ok(list(records, org, &f)
        .await?
        .iter()
        .filter_map(|r| r["title"].as_str().map(str::to_owned))
        .filter(|t| seen.insert(t.to_lowercase()))
        .collect())
}

/// The groups and their sub-groups in use (for the add dialog's pickers), and the lead types.
pub async fn groups(records: &Records, org: &str) -> ApiResult<Value> {
    let mut map: BTreeMap<String, (String, BTreeSet<String>)> = BTreeMap::new();
    for r in all(records, org).await? {
        let g = s(&r.values, "group");
        if g.is_empty() {
            continue;
        }
        let e = map
            .entry(g.to_lowercase())
            .or_insert_with(|| (g.clone(), BTreeSet::new()));
        let sub = s(&r.values, "subGroup");
        if !sub.is_empty() {
            e.1.insert(sub);
        }
    }
    let groups: Vec<Value> = map
        .into_values()
        .map(|(name, subs)| json!({ "group": name, "subGroups": subs }))
        .collect();
    let types: Vec<Value> = lead_types(records)
        .into_iter()
        .map(|(value, label)| json!({ "value": value, "label": label }))
        .collect();
    Ok(json!({ "groups": groups, "leadTypes": types }))
}

/// A 404 for a lead type the leads do not have.
pub fn check_lead_type(records: &Records, t: &str) -> ApiResult<()> {
    if lead_types(records).iter().any(|(v, _)| v == t) {
        Ok(())
    } else {
        Err(ApiError::not_found(format!("Unknown lead type \"{t}\"")))
    }
}
