//! Onboarding and exit checklists: templates with steps (who does it, how many days from the joining or last day),
//! and the checklist of one person made from them. HR ticks every step here; the employee and the manager tick theirs
//! on the Employee portal, which keeps a copy (`hr.checklists.*`). An exit checklist is done only when the person has
//! given back all equipment.

use crate::routes::care::held;
use crate::routes::desk_user;
use crate::rules::input::Check;
use crate::rules::now;
use crate::store::{self, conflict, duplicate, opt, s};
use axum::Json;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use futures::TryStreamExt;
use mongodb::bson::{self, doc};
use mongodb::error::Error;
use mongodb::options::IndexOptions;
use mongodb::{Collection, IndexModel};
use portal_engine::calendar::add_days;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::events::Envelope;
use portal_engine::http::AppState;
use portal_engine::records::{Actor, RecordView, Records};
use portal_engine::seal::token;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

const TEMPLATES: &str = "_checklist_templates";
const LISTS: &str = "_checklists";
/// Someone ticked a step on the Employee portal.
pub const TICKED: &str = "employee.checklists.updated";

pub const JOINING: &str = "joining";
pub const LEAVING: &str = "leaving";
const OWNERS: [&str; 4] = ["hr", "it", "manager", "employee"];
/// Whose steps the Employee portal may tick.
const THEIRS: [&str; 2] = ["manager", "employee"];
const STEPS_MAX: usize = 60;
const DAYS_MAX: i64 = 365;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct TemplateStep {
    pub label: String,
    pub owner: String,
    /// Days after (or, below zero, before) the joining or last working day.
    pub days: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Template {
    #[serde(rename = "_id")]
    id: String,
    org_id: String,
    name: String,
    purpose: String,
    /// Starts by itself when someone is hired or their exit is recorded.
    auto: bool,
    steps: Vec<TemplateStep>,
    removed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    key: String,
    label: String,
    owner: String,
    days: i64,
    due: String,
    done: bool,
    by: Option<String>,
    at: Option<String>,
    note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Checklist {
    #[serde(rename = "_id")]
    id: String,
    org_id: String,
    title: String,
    purpose: String,
    employee_id: String,
    employee: String,
    employee_name: String,
    base_date: String,
    status: String,
    steps: Vec<Step>,
    created_at: String,
    version: i64,
}

impl Checklist {
    fn done(&self) -> usize {
        self.steps.iter().filter(|x| x.done).count()
    }

    fn late(&self, today: &str) -> usize {
        self.steps
            .iter()
            .filter(|x| !x.done && x.due.as_str() < today)
            .count()
    }

    fn view(&self, today: &str) -> Value {
        json!({
            "id": self.id, "title": self.title, "purpose": self.purpose, "employeeId": self.employee_id,
            "employee": self.employee, "employeeName": self.employee_name, "baseDate": self.base_date,
            "status": self.status, "steps": self.steps, "createdAt": self.created_at,
            "done": self.done(), "total": self.steps.len(), "late": self.late(today),
        })
    }
}

fn templates(records: &Records) -> Collection<Template> {
    records.db.collection(TEMPLATES)
}

fn lists(records: &Records) -> Collection<Checklist> {
    records.db.collection(LISTS)
}

pub async fn ensure_indexes(records: &Records) -> Result<(), Error> {
    let one_open = IndexOptions::builder()
        .unique(true)
        .partial_filter_expression(doc! { "status": "open" })
        .build();
    lists(records)
        .create_indexes([
            IndexModel::builder()
                .keys(doc! { "orgId": 1, "employeeId": 1, "purpose": 1 })
                .options(one_open)
                .build(),
            IndexModel::builder()
                .keys(doc! { "orgId": 1, "createdAt": -1 })
                .build(),
        ])
        .await
        .map(|_| ())
}

/// The templates an organization starts with; a removed one does not come back.
fn starters(org: &str) -> [Template; 2] {
    let make = |purpose: &str, name: &str, steps: &[(&str, &str, i64)]| Template {
        id: format!("{org}.{purpose}"),
        org_id: org.to_owned(),
        name: name.to_owned(),
        purpose: purpose.to_owned(),
        auto: false,
        steps: steps
            .iter()
            .map(|(label, owner, days)| TemplateStep {
                label: (*label).to_owned(),
                owner: (*owner).to_owned(),
                days: *days,
            })
            .collect(),
        removed: false,
    };
    [
        make(
            JOINING,
            "New joiner",
            &[
                ("Send the contract and collect the signed copy", "hr", -7),
                ("Prepare the computer and accounts", "it", -2),
                ("Welcome the person and introduce the team", "manager", 0),
                (
                    "Fill in contact details and the emergency contact",
                    "employee",
                    2,
                ),
                ("Agree on the first goals", "manager", 14),
            ],
        ),
        make(
            LEAVING,
            "Leaver",
            &[
                ("Hand over open work", "employee", -7),
                ("Check the handover", "manager", -3),
                ("Return all equipment", "employee", 0),
                ("Close the accounts", "it", 0),
                ("Hold the exit interview", "hr", -2),
                ("Give the experience letter and other documents", "hr", 7),
                ("Pay the final settlement", "hr", 30),
            ],
        ),
    ]
}

async fn all_templates(records: &Records, org: &str) -> ApiResult<Vec<Template>> {
    for t in starters(org) {
        let mut row = bson::to_document(&t).map_err(|e| ApiError::internal(&e))?;
        row.remove("_id");
        let made = templates(records)
            .update_one(doc! { "_id": &t.id }, doc! { "$setOnInsert": row })
            .upsert(true)
            .await;
        match made {
            // Made by another request at the same moment.
            Err(e) if duplicate(&e) => {}
            other => {
                other?;
            }
        }
    }
    let rows = templates(records)
        .find(doc! { "orgId": org, "removed": false })
        .sort(doc! { "purpose": 1, "name": 1, "_id": 1 })
        .await?;
    Ok(rows.try_collect().await?)
}

fn template_view(t: &Template) -> Value {
    json!({ "id": t.id, "name": t.name, "purpose": t.purpose, "auto": t.auto, "steps": t.steps })
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
pub struct TemplateInput {
    pub name: String,
    pub purpose: String,
    pub auto: bool,
    pub steps: Vec<TemplateStep>,
}

fn check_template(t: &TemplateInput) -> Check {
    let mut c = Check::default();
    c.required("name", &t.name, "A name", 120);
    c.one_of(
        "purpose",
        &t.purpose,
        &[JOINING, LEAVING],
        "Choose joining or leaving",
    );
    if t.steps.is_empty() || t.steps.len() > STEPS_MAX {
        c.fail("steps", format!("Add 1 to {STEPS_MAX} steps"));
    }
    for (i, step) in t.steps.iter().enumerate() {
        c.required(&format!("steps.{i}.label"), &step.label, "What to do", 200);
        c.one_of(
            &format!("steps.{i}.owner"),
            &step.owner,
            &OWNERS,
            "Choose who does it",
        );
        if !(-DAYS_MAX..=DAYS_MAX).contains(&step.days) {
            c.fail(
                &format!("steps.{i}.days"),
                format!("Use a number from -{DAYS_MAX} to {DAYS_MAX}"),
            );
        }
    }
    c
}

/// Saves a template: a new one without `id`.
pub async fn save_template(
    records: &Records,
    org: &str,
    id: Option<&str>,
    input: &TemplateInput,
) -> ApiResult<Value> {
    check_template(input).done()?;
    let t = Template {
        id: id.map_or_else(|| token(12), str::to_owned),
        org_id: org.to_owned(),
        name: input.name.trim().to_owned(),
        purpose: input.purpose.clone(),
        auto: input.auto,
        steps: input
            .steps
            .iter()
            .map(|x| TemplateStep {
                label: x.label.trim().to_owned(),
                ..x.clone()
            })
            .collect(),
        removed: false,
    };
    if id.is_some() {
        let done = templates(records)
            .replace_one(doc! { "_id": &t.id, "orgId": org, "removed": false }, &t)
            .await?;
        if done.matched_count == 0 {
            return Err(ApiError::not_found("No such template."));
        }
    } else {
        templates(records).insert_one(&t).await?;
    }
    Ok(template_view(&t))
}

pub async fn drop_template(records: &Records, org: &str, id: &str) -> ApiResult<Value> {
    let done = templates(records)
        .update_one(
            doc! { "_id": id, "orgId": org, "removed": false },
            doc! { "$set": { "removed": true } },
        )
        .await?;
    if done.matched_count == 0 {
        return Err(ApiError::not_found("No such template."));
    }
    Ok(json!({ "ok": true }))
}

/// Tells the Employee portal (and whoever listens) how a checklist stands now.
async fn announce(records: &Records, list: &Checklist, what: &str, actor: &Actor) -> ApiResult<()> {
    let data = json!({
        "id": list.id, "title": list.title, "source": null, "changed": ["status", "items"],
        "values": {
            "title": list.title, "purpose": list.purpose, "employee": list.employee, "employeeName": list.employee_name,
            "baseDate": list.base_date, "status": list.status, "items": serde_json::to_string(&list.steps).unwrap_or_default(),
        },
    });
    let kind = format!("hr.checklists.{what}");
    store::tell(records, &list.org_id, &kind, data, actor).await
}

fn base_of(emp: &RecordView, purpose: &str) -> Option<String> {
    let key = if purpose == LEAVING {
        "exitDate"
    } else {
        "joinDate"
    };
    opt(&emp.values, key).map(str::to_owned)
}

/// Makes a person's checklist from a template.
async fn make(
    records: &Records,
    emp: &RecordView,
    t: &Template,
    actor: &Actor,
) -> ApiResult<Checklist> {
    let name = s(&emp.values, "name");
    let Some(base) = base_of(emp, &t.purpose) else {
        return Err(conflict(format!(
            "{name} has no last working day. Record the exit first"
        )));
    };
    let made = t.steps.iter().enumerate().map(|(i, x)| Step {
        key: format!("s{}", i + 1),
        label: x.label.clone(),
        owner: x.owner.clone(),
        days: x.days,
        due: add_days(&base, x.days),
        done: false,
        by: None,
        at: None,
        note: None,
    });
    let steps = made.collect();
    let list = Checklist {
        id: token(12),
        org_id: t.org_id.clone(),
        title: t.name.clone(),
        purpose: t.purpose.clone(),
        employee_id: emp.id.clone(),
        employee: s(&emp.values, "email").to_owned(),
        employee_name: name.to_owned(),
        base_date: base,
        status: "open".into(),
        steps,
        created_at: now(),
        version: 1,
    };
    if let Err(e) = lists(records).insert_one(&list).await {
        return Err(if duplicate(&e) {
            conflict(format!("{name} already has an open checklist for this"))
        } else {
            e.into()
        });
    }
    announce(records, &list, "created", actor).await?;
    Ok(list)
}

#[derive(Debug, Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
pub struct StartInput {
    pub employee_id: String,
    pub template_id: String,
}

pub async fn start_for(
    records: &Records,
    org: &str,
    actor: &Actor,
    input: &StartInput,
) -> ApiResult<Value> {
    let mut c = Check::default();
    c.required("employeeId", &input.employee_id, "An employee", 64);
    c.required("templateId", &input.template_id, "A template", 128);
    c.done()?;
    let emp = store::employee(records, org, &input.employee_id).await?;
    let t = all_templates(records, org)
        .await?
        .into_iter()
        .find(|t| t.id == input.template_id)
        .ok_or_else(|| ApiError::not_found("No such template."))?;
    let list = make(records, &emp, &t, actor).await?;
    Ok(list.view(&store::today(records, org).await))
}

async fn open_list(
    records: &Records,
    org: &str,
    emp: &str,
    purpose: &str,
) -> ApiResult<Option<Checklist>> {
    Ok(lists(records)
        .find_one(doc! { "orgId": org, "employeeId": emp, "purpose": purpose, "status": "open" })
        .await?)
}

/// After a hire or an exit is recorded: starts the checklist the organization wants started by itself, or moves the
/// days of the one that is open. The hire or exit stands when this fails.
pub async fn follow(records: &Records, org: &str, actor: &Actor, emp: &RecordView, purpose: &str) {
    if let Err(e) = try_follow(records, org, actor, emp, purpose).await {
        tracing::warn!(org, purpose, why = %e.message, "checklist not started");
    }
}

async fn try_follow(
    records: &Records,
    org: &str,
    actor: &Actor,
    emp: &RecordView,
    purpose: &str,
) -> ApiResult<()> {
    if let Some(mut list) = open_list(records, org, &emp.id, purpose).await? {
        let Some(base) = base_of(emp, purpose).filter(|b| *b != list.base_date) else {
            return Ok(());
        };
        for x in &mut list.steps {
            x.due = add_days(&base, x.days);
        }
        list.base_date = base;
        return put(records, &mut list, actor).await;
    }
    let wanted = all_templates(records, org)
        .await?
        .into_iter()
        .find(|t| t.purpose == purpose && t.auto);
    if let Some(t) = wanted {
        make(records, emp, &t, actor).await?;
    }
    Ok(())
}

/// A cancelled exit needs no exit checklist.
pub async fn exit_cancelled(records: &Records, org: &str, actor: &Actor, emp: &str) {
    let gone = async {
        match open_list(records, org, emp, LEAVING).await? {
            Some(list) => drop_list(records, org, actor, &list.id).await.map(|_| ()),
            None => Ok(()),
        }
    };
    if let Err(e) = gone.await {
        tracing::warn!(org, why = %e.message, "exit checklist not removed");
    }
}

/// Saves `list` over the version it was read at, and tells about it.
async fn put(records: &Records, list: &mut Checklist, actor: &Actor) -> ApiResult<()> {
    let read = list.version;
    list.version += 1;
    let done = lists(records)
        .replace_one(
            doc! { "_id": &list.id, "orgId": &list.org_id, "version": read },
            &*list,
        )
        .await;
    match done {
        Ok(r) if r.matched_count == 1 => announce(records, list, "updated", actor).await,
        Ok(_) => Err(store::changed_under_you()),
        Err(e) if duplicate(&e) => Err(conflict(format!(
            "{} has another open checklist for this",
            list.employee_name
        ))),
        Err(e) => Err(e.into()),
    }
}

async fn read_list(records: &Records, org: &str, id: &str) -> ApiResult<Checklist> {
    lists(records)
        .find_one(doc! { "_id": id, "orgId": org })
        .await?
        .ok_or_else(|| ApiError::not_found("No such checklist."))
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
pub struct TickInput {
    pub done: bool,
    pub note: Option<String>,
}

/// Ticks a step or takes the tick back. `theirs`: only the employee's and the manager's steps may change.
async fn tick(
    records: &Records,
    org: &str,
    actor: &Actor,
    (id, key): (&str, &str),
    input: &TickInput,
    theirs: bool,
) -> ApiResult<Checklist> {
    let mut list = read_list(records, org, id).await?;
    let missing = || ApiError::not_found("No such step.");
    let step = list
        .steps
        .iter_mut()
        .find(|x| x.key == key)
        .filter(|x| !theirs || THEIRS.contains(&x.owner.as_str()))
        .ok_or_else(missing)?;
    if step.done == input.done {
        return Ok(list);
    }
    let note = input.note.as_deref().map(str::trim);
    step.done = input.done;
    step.by = input.done.then(|| actor.email.clone());
    step.at = input.done.then(now);
    step.note = note
        .filter(|t| !t.is_empty() && input.done)
        .map(|t| t.chars().take(500).collect());
    let finished = list.steps.iter().all(|x| x.done);
    if finished && list.purpose == LEAVING {
        let has = held(records, org, &list.employee).await?;
        if !has.is_empty() {
            let names: Vec<&str> = has.iter().filter_map(|d| d["title"].as_str()).collect();
            return Err(conflict(format!(
                "{} still has: {}. Mark it as returned first",
                list.employee_name,
                names.join(", ")
            )));
        }
    }
    list.status = if finished { "done" } else { "open" }.into();
    put(records, &mut list, actor).await?;
    Ok(list)
}

pub async fn tick_step(
    records: &Records,
    org: &str,
    actor: &Actor,
    id: &str,
    key: &str,
    input: &TickInput,
) -> ApiResult<Value> {
    let mut c = Check::default();
    c.opt_max("note", input.note.as_ref(), 500);
    c.done()?;
    let list = tick(records, org, actor, (id, key), input, false).await?;
    detail(records, org, &list).await
}

/// A tick from the Employee portal. One that cannot stand (the last step while equipment is out) is answered with the
/// checklist as it is, so the copy there is right again.
pub async fn on_ticked(records: &Records, ev: &Envelope, actor: &Actor) -> ApiResult<()> {
    let changed = ev.data.get("changed").and_then(Value::as_array);
    if !changed.is_some_and(|c| c.iter().any(|k| k == "tickedAt")) {
        return Ok(());
    }
    let id = ev.data["source"]
        .as_str()
        .and_then(|x| x.strip_prefix("hr.checklists:"));
    let said: Option<Value> = ev.data["values"]["tick"]
        .as_str()
        .and_then(|t| serde_json::from_str(t).ok());
    let (Some(id), Some(said)) = (id, said) else {
        return Ok(());
    };
    let by = Actor {
        email: ev.actor.clone(),
        hops: actor.hops,
    };
    let input = TickInput {
        done: said["done"].as_bool().unwrap_or(false),
        note: said["note"].as_str().map(str::to_owned),
    };
    let key = said["key"].as_str().unwrap_or_default();
    let org = ev.org_id.as_str();
    match tick(records, org, &by, (id, key), &input, true).await {
        Err(e) if e.status == StatusCode::CONFLICT => {
            let list = read_list(records, org, id).await?;
            announce(records, &list, "updated", actor).await
        }
        Err(e) if e.status == StatusCode::NOT_FOUND => Ok(()),
        done => done.map(|_| ()),
    }
}

pub async fn drop_list(records: &Records, org: &str, actor: &Actor, id: &str) -> ApiResult<Value> {
    let list = read_list(records, org, id).await?;
    lists(records)
        .delete_one(doc! { "_id": id, "orgId": org })
        .await?;
    announce(records, &list, "deleted", actor).await?;
    Ok(json!({ "ok": true }))
}

/// A checklist with the equipment its person still has.
async fn detail(records: &Records, org: &str, list: &Checklist) -> ApiResult<Value> {
    let mut v = list.view(&store::today(records, org).await);
    v["held"] = json!(held(records, org, &list.employee).await?);
    Ok(v)
}

/// Every checklist, newest first (the open ones before the finished), and the templates.
pub async fn read_all(records: &Records, org: &str) -> ApiResult<Value> {
    let today = store::today(records, org).await;
    let rows: Vec<Checklist> = lists(records)
        .find(doc! { "orgId": org })
        .sort(doc! { "status": -1, "createdAt": -1, "_id": 1 })
        .limit(1000)
        .await?
        .try_collect()
        .await?;
    let templates = all_templates(records, org).await?;
    Ok(json!({
        "checklists": rows.iter().map(|l| l.view(&today)).collect::<Vec<_>>(),
        "templates": templates.iter().map(template_view).collect::<Vec<_>>(),
    }))
}

/// Open checklists and their late steps, for the desk.
pub async fn open_counts(records: &Records, org: &str, today: &str) -> ApiResult<(usize, usize)> {
    let open: Vec<Checklist> = lists(records)
        .find(doc! { "orgId": org, "status": "open" })
        .await?
        .try_collect()
        .await?;
    Ok((open.len(), open.iter().map(|l| l.late(today)).sum()))
}

/// How far someone's exit checklist is, the newest one; null without any.
pub async fn leaving_progress(records: &Records, org: &str, emp: &str) -> ApiResult<Value> {
    let newest = lists(records)
        .find_one(doc! { "orgId": org, "employeeId": emp, "purpose": LEAVING })
        .sort(doc! { "createdAt": -1 })
        .await?;
    Ok(newest.map_or(
        Value::Null,
        |l| json!({ "id": l.id, "done": l.done(), "total": l.steps.len() }),
    ))
}

pub async fn list(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    desk_user(&st, &headers, &org).await?;
    read_all(&st.records, &org).await.map(Json)
}

pub async fn read(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    desk_user(&st, &headers, &org).await?;
    let list = read_list(&st.records, &org, &id).await?;
    detail(&st.records, &org, &list).await.map(Json)
}

pub async fn start(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<StartInput>,
) -> ApiResult<Response> {
    let actor = desk_user(&st, &headers, &org).await?;
    let made = start_for(&st.records, &org, &actor, &input).await?;
    Ok((StatusCode::CREATED, Json(made)).into_response())
}

pub async fn put_step(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id, key)): Path<(String, String, String)>,
    Json(input): Json<TickInput>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    tick_step(&st.records, &org, &actor, &id, &key, &input)
        .await
        .map(Json)
}

pub async fn remove(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    drop_list(&st.records, &org, &actor, &id).await.map(Json)
}

pub async fn add_template(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(input): Json<TemplateInput>,
) -> ApiResult<Response> {
    desk_user(&st, &headers, &org).await?;
    let made = save_template(&st.records, &org, None, &input).await?;
    Ok((StatusCode::CREATED, Json(made)).into_response())
}

pub async fn put_template(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<TemplateInput>,
) -> ApiResult<Json<Value>> {
    desk_user(&st, &headers, &org).await?;
    save_template(&st.records, &org, Some(&id), &input)
        .await
        .map(Json)
}

pub async fn remove_template(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    desk_user(&st, &headers, &org).await?;
    drop_template(&st.records, &org, &id).await.map(Json)
}
