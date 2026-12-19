//! The lists a company is set up with: departments and their positions, teams, grades, shifts, work locations, leave
//! terms by country, and what an employment type means for payroll. One store (`_setup`) and one set of routes serve
//! them all; [`LISTS`] says what an entry of each list holds.
//!
//! Departments and locations are names on the employee record and in HR's settings. Names that are only there become
//! entries the first time the lists are read; a changed entry is written back to the settings and the employees.

use crate::details;
use crate::routes::desk_user;
use crate::rules::input::{Check, is_clock};
use crate::rules::{to_paise, to_rupees};
use crate::store::{self, conflict, duplicate, opt, s};
use axum::Json;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use futures::TryStreamExt;
use mongodb::bson::doc;
use mongodb::error::Error;
use mongodb::options::IndexOptions;
use mongodb::{Collection, IndexModel};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::records::{Actor, RecordView, Records};
use portal_engine::seal::token;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::collections::HashMap;

const STORE: &str = "_setup";
pub const DEPARTMENT: &str = "department";
pub const POSITION: &str = "position";
pub const TEAM: &str = "team";
pub const GRADE: &str = "grade";
pub const SHIFT: &str = "shift";
pub const LOCATION: &str = "location";
pub const LEAVE_TERMS: &str = "leave-terms";
pub const EMPLOYMENT: &str = "employment-type";
const NAME_MAX: usize = 80;
const AMOUNT_MAX: f64 = 1_000_000_000.0;

/// What a value of an entry is.
enum Holds {
    Text(usize),
    Amount,
    Whole(f64, f64),
    Days,
    Clock,
    Flag(bool),
    /// An entry of another list.
    Entry(&'static str),
    Person,
    /// One of the organization's own choices: module and field.
    Choice(&'static str, &'static str),
    Zone,
}
use Holds::{Amount, Choice, Clock, Days, Entry, Flag, Person, Text, Whole, Zone};

struct Field {
    key: &'static str,
    label: &'static str,
    holds: Holds,
    needed: bool,
}

const fn may(key: &'static str, label: &'static str, holds: Holds) -> Field {
    Field {
        key,
        label,
        holds,
        needed: false,
    }
}

const fn must(key: &'static str, label: &'static str, holds: Holds) -> Field {
    Field {
        key,
        label,
        holds,
        needed: true,
    }
}

const COUNTRY: Holds = Choice("holidays", "countries");
const KIND_OF_WORK: Holds = Choice("employees", "employmentType");

/// Each list: its kind, how one entry is called, and what it holds besides a name.
const LISTS: [(&str, &str, &[Field]); 8] = [
    (
        DEPARTMENT,
        "department",
        &[
            may("code", "Code", Text(20)),
            may("head", "Head", Person),
            may("description", "Description", Text(500)),
        ],
    ),
    (
        POSITION,
        "position",
        &[
            must("department", "Department", Entry(DEPARTMENT)),
            may("code", "Code", Text(20)),
            may("grade", "Grade", Entry(GRADE)),
            may("employmentType", "Employment type", KIND_OF_WORK),
            may("headcount", "Seats", Whole(0.0, 10_000.0)),
            may("minPay", "Lowest pay", Amount),
            may("maxPay", "Highest pay", Amount),
            may("description", "Description", Text(500)),
        ],
    ),
    (
        TEAM,
        "team",
        &[
            may("department", "Department", Entry(DEPARTMENT)),
            may("lead", "Lead", Person),
            may("description", "Description", Text(500)),
        ],
    ),
    (
        GRADE,
        "grade",
        &[
            may("code", "Code", Text(20)),
            may("level", "Level", Whole(0.0, 100.0)),
            may("minPay", "Lowest pay", Amount),
            may("maxPay", "Highest pay", Amount),
        ],
    ),
    (
        SHIFT,
        "shift",
        &[
            may("code", "Code", Text(20)),
            must("starts", "Start", Clock),
            must("ends", "End", Clock),
            may("breakMinutes", "Break (minutes)", Whole(0.0, 480.0)),
            may(
                "graceMinutes",
                "Late by at most (minutes)",
                Whole(0.0, 240.0),
            ),
        ],
    ),
    (
        LOCATION,
        "location",
        &[
            may("code", "Code", Text(20)),
            may("address", "Address", Text(500)),
            may("city", "City", Text(80)),
            may("region", "State or region", Text(80)),
            may("country", "Country", COUNTRY),
            may("timeZone", "Time zone", Zone),
        ],
    ),
    (
        LEAVE_TERMS,
        "leave term",
        &[
            must("leaveType", "Leave type", Choice("leave-types", "code")),
            must("country", "Country", COUNTRY),
            may("offered", "Offered", Flag(true)),
            must("annualQuota", "Days a year", Days),
            must("carryForwardMax", "Carry over at most", Days),
        ],
    ),
    (
        EMPLOYMENT,
        "employment type",
        &[
            may("code", "Code", Text(20)),
            may("payrollEligible", "Paid in payroll", Flag(true)),
            may("description", "Description", Text(500)),
        ],
    ),
];

fn list_of(kind: &str) -> ApiResult<(&'static str, &'static str, &'static [Field])> {
    LISTS
        .into_iter()
        .find(|l| l.0 == kind)
        .ok_or_else(|| ApiError::not_found("No such list."))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    #[serde(rename = "_id")]
    pub id: String,
    org_id: String,
    pub kind: String,
    pub name: String,
    /// The name in lower case: one entry per name and list.
    key: String,
    pub values: Map<String, Value>,
    pub active: bool,
    removed: bool,
    version: i64,
}

impl Item {
    fn view(&self, people: usize) -> Value {
        json!({
            "id": self.id, "name": self.name, "values": self.values, "active": self.active,
            "version": self.version, "people": people,
        })
    }

    pub fn text(&self, key: &str) -> &str {
        s(&self.values, key)
    }
}

fn store_of(records: &Records) -> Collection<Item> {
    records.db.collection(STORE)
}

pub async fn ensure_indexes(records: &Records) -> Result<(), Error> {
    let one_name = IndexOptions::builder()
        .unique(true)
        .partial_filter_expression(doc! { "removed": false })
        .build();
    let index = IndexModel::builder()
        .keys(doc! { "orgId": 1, "kind": 1, "key": 1 })
        .options(one_name)
        .build();
    store_of(records).create_index(index).await.map(|_| ())
}

/// Every entry of every list, by name.
pub async fn all(records: &Records, org: &str) -> ApiResult<Vec<Item>> {
    let rows = store_of(records)
        .find(doc! { "orgId": org, "removed": false })
        .sort(doc! { "key": 1 })
        .await?;
    Ok(rows.try_collect().await?)
}

fn new_item(org: &str, kind: &str, name: &str) -> Item {
    Item {
        id: token(12),
        org_id: org.to_owned(),
        kind: kind.to_owned(),
        name: name.trim().to_owned(),
        key: name.trim().to_lowercase(),
        values: Map::new(),
        active: true,
        removed: false,
        version: 1,
    }
}

/// The employee field and the setting that hold the names of a list.
const NAMED: [(&str, &str, &str); 2] = [
    (DEPARTMENT, "department", "departments"),
    (LOCATION, "location", "locations"),
];

/// Names that only HR's settings or an employee record know become entries.
async fn adopt_names(
    records: &Records,
    org: &str,
    settings: &RecordView,
    people: &[RecordView],
    items: &mut Vec<Item>,
) -> ApiResult<()> {
    let mut made = 0;
    for (kind, field, setting) in NAMED {
        let listed = settings.values.get(setting).and_then(Value::as_array);
        let listed = listed.into_iter().flatten().filter_map(Value::as_str);
        let on_record = people
            .iter()
            .filter(|p| s(&p.values, "status") != "exited")
            .filter_map(|p| opt(&p.values, field));
        for name in listed.chain(on_record) {
            let item = new_item(org, kind, name);
            if item.key.is_empty() || items.iter().any(|i| i.kind == kind && i.key == item.key) {
                continue;
            }
            match store_of(records).insert_one(&item).await {
                // Made by another request at the same moment.
                Err(e) if duplicate(&e) => {}
                other => {
                    other?;
                }
            }
            items.push(item);
            made += 1;
        }
    }
    if made > 0 {
        *items = all(records, org).await?;
    }
    Ok(())
}

/// The employment types of the organization's own list, each with what is set for it here.
fn employment(records: &Records, org: &str, items: &[Item]) -> Vec<Item> {
    records
        .choices(org, "employees", "employmentType")
        .into_iter()
        .map(|(value, label)| {
            let kept = items
                .iter()
                .find(|i| i.kind == EMPLOYMENT && i.key == value.to_lowercase());
            let mut item = kept
                .cloned()
                .unwrap_or_else(|| new_item(org, EMPLOYMENT, &value));
            if kept.is_none() {
                item.values
                    .insert("payrollEligible".into(), Value::Bool(true));
            }
            item.id = value;
            item.name = label;
            item
        })
        .collect()
}

/// Is someone of this employment type paid in payroll runs? Yes, unless the switch is off.
pub fn is_paid(items: &[Item], employment_type: &str) -> bool {
    !items.iter().any(|i| {
        i.kind == EMPLOYMENT
            && i.key.eq_ignore_ascii_case(employment_type)
            && i.values.get("payrollEligible") == Some(&Value::Bool(false))
    })
}

/// How many people use each entry, by id.
async fn in_use(
    records: &Records,
    org: &str,
    people: &[RecordView],
    items: &[Item],
) -> ApiResult<HashMap<String, usize>> {
    let working: Vec<&RecordView> = people
        .iter()
        .filter(|p| s(&p.values, "status") != "exited")
        .collect();
    let mut used: HashMap<String, usize> = HashMap::new();
    for item in items {
        let field = match item.kind.as_str() {
            DEPARTMENT => "department",
            LOCATION => "location",
            EMPLOYMENT => "employmentType",
            _ => continue,
        };
        let named = if item.kind == EMPLOYMENT {
            &item.id
        } else {
            &item.name
        };
        let of = working
            .iter()
            .filter(|p| s(&p.values, field).eq_ignore_ascii_case(named))
            .count();
        used.insert(item.id.clone(), of);
    }
    for d in details::all(records, org).await? {
        if working.iter().any(|p| p.id == d.id) {
            for id in d.entries() {
                *used.entry(id.to_owned()).or_default() += 1;
            }
        }
    }
    Ok(used)
}

/// Everything the company is set up with: each list with how many people use an entry, and the choices its forms need.
pub async fn read_all(records: &Records, org: &str, actor: &Actor) -> ApiResult<Value> {
    let settings = store::settings(records, org, actor).await?;
    let people = records.all(org, "employees", &Map::new()).await?;
    let mut items = all(records, org).await?;
    adopt_names(records, org, &settings, &people, &mut items).await?;
    let types = employment(records, org, &items);
    items.retain(|i| i.kind != EMPLOYMENT);
    items.extend(types);
    let used = in_use(records, org, &people, &items).await?;
    let mut lists = Map::new();
    for (kind, ..) in LISTS {
        let rows: Vec<Value> = items
            .iter()
            .filter(|i| i.kind == kind)
            .map(|i| i.view(used.get(&i.id).copied().unwrap_or(0)))
            .collect();
        lists.insert(kind.into(), Value::Array(rows));
    }
    let choices = |module: &str, field: &str| -> Vec<Value> {
        records
            .choices(org, module, field)
            .into_iter()
            .map(|(value, label)| json!({ "value": value, "label": label }))
            .collect()
    };
    Ok(json!({
        "lists": lists,
        "countries": choices("holidays", "countries"),
        "leaveTypes": choices("leave-types", "code"),
    }))
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
pub struct SetupInput {
    pub name: String,
    pub active: Option<bool>,
    pub values: Map<String, Value>,
    /// The version that was read, when an entry changes.
    pub version: Option<i64>,
}

/// What the values of an entry are checked against.
struct Against<'a> {
    records: &'a Records,
    org: &'a str,
    items: &'a [Item],
}

impl Against<'_> {
    /// `raw` as it is kept, or why it cannot be.
    async fn keep(&self, f: &Field, raw: &Value) -> Result<Value, String> {
        let text = raw.as_str().map(str::trim).unwrap_or_default();
        let number = || raw.as_f64().ok_or_else(|| "Enter a number".to_owned());
        let listed = || "Choose one from the list".to_owned();
        match f.holds {
            Text(max) if text.chars().count() > max => {
                Err(format!("Must be at most {max} characters"))
            }
            Text(_) => Ok(json!(text)),
            Amount => match number()? {
                n if (0.0..=AMOUNT_MAX).contains(&n) => Ok(json!(to_rupees(to_paise(n)))),
                _ => Err("Enter an amount from 0".into()),
            },
            Whole(min, max) => match number()? {
                n if n.fract() == 0.0 && (min..=max).contains(&n) => Ok(json!(n)),
                _ => Err(format!("Use a whole number from {min} to {max}")),
            },
            Days => match number()? {
                n if (n * 2.0).fract() == 0.0 && (0.0..=365.0).contains(&n) => Ok(json!(n)),
                _ => Err("Use 0 to 365 days, in half days".into()),
            },
            Clock if is_clock(text) => Ok(json!(text)),
            Clock => Err("Use a time such as 09:30".into()),
            Flag(_) => Ok(json!(raw.as_bool().unwrap_or(false))),
            Entry(kind) => self
                .items
                .iter()
                .find(|i| i.kind == kind && i.id == text)
                .map(|i| json!(i.id))
                .ok_or_else(listed),
            Person => match self.records.get(self.org, "employees", text).await {
                Ok(Some(p)) if p.deleted_at.is_none() && s(&p.values, "status") != "exited" => {
                    Ok(json!(p.id))
                }
                _ => Err("Choose someone who works here".into()),
            },
            Choice(module, field) => self
                .records
                .choices(self.org, module, field)
                .into_iter()
                .find(|(value, _)| value == text)
                .map(|(value, _)| json!(value))
                .ok_or_else(listed),
            Zone if store::is_zone(self.records, self.org, text).await => Ok(json!(text)),
            Zone => Err("Use a time zone such as Europe/Paris".into()),
        }
    }

    async fn values(
        &self,
        fields: &[Field],
        given: &Map<String, Value>,
        c: &mut Check,
    ) -> Map<String, Value> {
        let mut out = Map::new();
        for f in fields {
            let raw = given
                .get(f.key)
                .filter(|v| !v.is_null() && v.as_str().is_none_or(|t| !t.trim().is_empty()));
            let kept = match (raw, &f.holds) {
                (Some(raw), _) => self.keep(f, raw).await,
                (None, Flag(usual)) => Ok(json!(usual)),
                (None, _) if f.needed => Err(format!("{} is required", f.label)),
                (None, _) => Ok(Value::Null),
            };
            match kept {
                Ok(v) => {
                    out.insert(f.key.into(), v);
                }
                Err(message) => c.fail(f.key, message),
            }
        }
        let pay = |key: &str| out.get(key).and_then(Value::as_f64);
        if let (Some(low), Some(high)) = (pay("minPay"), pay("maxPay"))
            && high < low
        {
            c.fail("maxPay", "The highest pay is below the lowest");
        }
        if opt(&out, "starts").is_some() && opt(&out, "starts") == opt(&out, "ends") {
            c.fail("ends", "A shift cannot end when it starts");
        }
        out
    }
}

/// Saves an entry: a new one without `id`.
pub async fn save_item(
    records: &Records,
    org: &str,
    actor: &Actor,
    (kind, id): (&str, Option<&str>),
    input: &SetupInput,
) -> ApiResult<Value> {
    let (kind, one, fields) = list_of(kind)?;
    // HR's settings exist from here on (the time zone check reads them), and every name is an entry.
    read_all(records, org, actor).await?;
    let mut items = all(records, org).await?;
    let types = employment(records, org, &items);
    if kind == EMPLOYMENT {
        items = types;
    }
    let missing = || ApiError::not_found(format!("No such {one}."));
    let before = match id {
        Some(id) => Some(
            items
                .iter()
                .find(|i| i.kind == kind && i.id == id)
                .cloned()
                .ok_or_else(missing)?,
        ),
        None if kind == EMPLOYMENT => {
            return Err(conflict(
                "Add an employment type on the Lists page first, then set it up here",
            ));
        }
        None => None,
    };
    let mut c = Check::default();
    let against = Against {
        records,
        org,
        items: &items,
    };
    let values = against.values(fields, &input.values, &mut c).await;
    let name = match kind {
        EMPLOYMENT => id.unwrap_or_default().to_owned(),
        LEAVE_TERMS => format!("{} {}", s(&values, "country"), s(&values, "leaveType")),
        _ => {
            c.required("name", &input.name, "A name", NAME_MAX);
            input.name.trim().to_owned()
        }
    };
    c.done()?;
    let read = before.as_ref().map(|b| b.version);
    if input.version.is_some() && input.version != read {
        return Err(store::changed_under_you());
    }
    let mut item = new_item(org, kind, &name);
    item.values = values;
    item.active = input.active.unwrap_or(true);
    item.version = read.unwrap_or(0) + 1;
    write(records, &mut item, before.as_ref(), one).await?;
    followed(records, org, actor, &item, before.as_ref()).await?;
    if kind == EMPLOYMENT {
        item.id = name;
    }
    Ok(item.view(0))
}

async fn write(
    records: &Records,
    item: &mut Item,
    before: Option<&Item>,
    one: &str,
) -> ApiResult<()> {
    let named = if item.kind == LEAVE_TERMS {
        (
            "country",
            "This leave type already has terms for this country".to_owned(),
        )
    } else {
        ("name", format!("There is already a {one} with this name"))
    };
    let done = if item.kind == EMPLOYMENT {
        item.id = format!("{}.{EMPLOYMENT}.{}", item.org_id, item.key);
        let find = doc! { "_id": &item.id };
        let store = store_of(records);
        let put = store.replace_one(find, &*item).upsert(true).await;
        put.map(|_| true)
    } else if let Some(b) = before {
        item.id.clone_from(&b.id);
        let find = doc! { "_id": &b.id, "orgId": &b.org_id, "version": b.version };
        let put = store_of(records).replace_one(find, &*item).await;
        put.map(|r| r.matched_count == 1)
    } else {
        store_of(records).insert_one(&*item).await.map(|_| true)
    };
    match done {
        Ok(true) => Ok(()),
        Ok(false) => Err(store::changed_under_you()),
        Err(e) if duplicate(&e) => {
            let mut c = Check::default();
            c.fail(named.0, named.1);
            c.done()
        }
        Err(e) => Err(e.into()),
    }
}

/// What follows a changed entry: the names in HR's settings and on the employee records, and leave balances.
async fn followed(
    records: &Records,
    org: &str,
    actor: &Actor,
    item: &Item,
    before: Option<&Item>,
) -> ApiResult<()> {
    if let Some((kind, field, setting)) = NAMED.into_iter().find(|n| n.0 == item.kind) {
        if let Some(old) = before.filter(|b| b.name != item.name) {
            for p in records.all(org, "employees", &Map::new()).await? {
                if s(&p.values, field).eq_ignore_ascii_case(&old.name) {
                    let patch = Map::from_iter([(field.to_owned(), json!(item.name))]);
                    store::save(records, org, "employees", &p, patch, actor).await?;
                }
            }
        }
        let names: Vec<String> = all(records, org)
            .await?
            .into_iter()
            .filter(|i| i.kind == kind && i.active)
            .map(|i| i.name)
            .collect();
        let settings = store::settings(records, org, actor).await?;
        let patch = Map::from_iter([(setting.to_owned(), json!(names))]);
        store::save(records, org, "settings", &settings, patch, actor).await?;
    }
    match item.kind.as_str() {
        LEAVE_TERMS => {
            let mut countries = vec![item.text("country").to_owned()];
            countries.extend(before.map(|b| b.text("country").to_owned()));
            details::terms_changed(records, org, actor, &countries).await
        }
        SHIFT | TEAM | POSITION | GRADE | LOCATION => {
            details::entry_changed(records, org, actor, item).await
        }
        _ => Ok(()),
    }
}

pub async fn drop_item(
    records: &Records,
    org: &str,
    actor: &Actor,
    (kind, id): (&str, &str),
) -> ApiResult<Value> {
    let (kind, one, _) = list_of(kind)?;
    let people = records.all(org, "employees", &Map::new()).await?;
    let items = all(records, org).await?;
    let item = items
        .iter()
        .find(|i| i.kind == kind && i.id == id && kind != EMPLOYMENT)
        .ok_or_else(|| ApiError::not_found(format!("No such {one}.")))?;
    let used = in_use(records, org, &people, &items).await?;
    let count = used.get(id).copied().unwrap_or(0);
    let held = items
        .iter()
        .filter(|i| i.kind != kind && ["department", "grade"].iter().any(|k| i.text(k) == id))
        .count();
    if count + held > 0 {
        let by = match (count, held) {
            (0, 1) => "a position or team uses it".to_owned(),
            (0, h) => format!("{h} positions or teams use it"),
            (1, _) => "1 person has it".to_owned(),
            (n, _) => format!("{n} people have it"),
        };
        return Err(conflict(format!(
            "{} stays because {by}. Switch it off instead, or move them first",
            item.name
        )));
    }
    store_of(records)
        .update_one(
            doc! { "_id": id, "orgId": org },
            doc! { "$set": { "removed": true }, "$inc": { "version": 1 } },
        )
        .await?;
    let mut gone = item.clone();
    gone.active = false;
    followed(records, org, actor, &gone, None).await?;
    Ok(json!({ "ok": true }))
}

pub async fn list(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    read_all(&st.records, &org, &actor).await.map(Json)
}

pub async fn add(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, kind)): Path<(String, String)>,
    Json(input): Json<SetupInput>,
) -> ApiResult<Response> {
    let actor = desk_user(&st, &headers, &org).await?;
    let made = save_item(&st.records, &org, &actor, (&kind, None), &input).await?;
    Ok((StatusCode::CREATED, Json(made)).into_response())
}

pub async fn change(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, kind, id)): Path<(String, String, String)>,
    Json(input): Json<SetupInput>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    save_item(&st.records, &org, &actor, (&kind, Some(&id)), &input)
        .await
        .map(Json)
}

pub async fn remove(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, kind, id)): Path<(String, String, String)>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    drop_item(&st.records, &org, &actor, (&kind, &id))
        .await
        .map(Json)
}
