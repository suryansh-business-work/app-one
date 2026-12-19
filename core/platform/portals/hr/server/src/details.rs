//! What the employee record has no room for, one document per person (`_people_details`): position, team, grade and
//! shift (entries of `setup.rs`), how and where they work, and what they show of themselves (photo, bio, links).
//!
//! Own work days and the place decide which days cost leave and pay (`store::LeaveData`). Every change is told to the
//! Employee portal (`hr.people-details.updated`) and to whoever plans working hours (`hr.work-arrangements.updated`).

use crate::routes::desk_user;
use crate::rules::input::{Check, is_link};
use crate::rules::place::Place;
use crate::setup::{self, GRADE, Item, LEAVE_TERMS, POSITION, SHIFT, TEAM};
use crate::store::{self, Entry, changes, n, opt, refresh_balances, s};
use axum::Json;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, header};
use axum::response::{IntoResponse, Response};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use futures::TryStreamExt;
use mongodb::bson::doc;
use mongodb::{Collection, IndexModel};
use portal_engine::calendar::weekday_numbers;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::events::Envelope;
use portal_engine::files::sniff;
use portal_engine::http::AppState;
use portal_engine::records::{Actor, RecordView, Records};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

const STORE: &str = "_people_details";
/// Someone changed their own photo, bio or links on the Employee portal.
pub const ABOUT_CHANGED: &str = "employee.about-me.updated";
const PHOTO_MAX: usize = 100 * 1024;
const PHOTO_TYPES: [&str; 3] = ["image/png", "image/jpeg", "image/webp"];
const BIO_MAX: usize = 600;
const LINKS_MAX: usize = 8;
const WEEK: [&str; 7] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
struct Link {
    label: String,
    url: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Details {
    /// The employee record's id.
    #[serde(rename = "_id")]
    pub id: String,
    org_id: String,
    position: String,
    team: String,
    grade: String,
    shift: String,
    /// full or part
    work_time: String,
    /// office, remote or hybrid
    work_from: String,
    work_note: String,
    hours_per_day: Option<f64>,
    /// Own working days; empty: the organization's week.
    work_days: Vec<String>,
    pub country: String,
    region: String,
    city: String,
    bio: String,
    links: Vec<Link>,
    /// A small image as a data URL.
    photo: String,
    version: i64,
}

/// What a save may change: how they work, and what they show of themselves.
const WORK: [&str; 12] = [
    "position",
    "team",
    "grade",
    "shift",
    "workTime",
    "workFrom",
    "workNote",
    "hoursPerDay",
    "workDays",
    "country",
    "region",
    "city",
];
const ABOUT: [&str; 3] = ["bio", "links", "photo"];

const LABELS: [(&str, &str); 13] = [
    ("position", "Position"),
    ("team", "Team"),
    ("grade", "Grade"),
    ("shift", "Shift"),
    ("workTime", "Working time"),
    ("workFrom", "Works from"),
    ("workNote", "Note on where they work"),
    ("hoursPerDay", "Hours a day"),
    ("workDays", "Work days"),
    ("country", "Country"),
    ("region", "State or region"),
    ("city", "City"),
    ("bio", "Bio"),
];

impl Details {
    /// The entries of the setup lists this person has.
    pub fn entries(&self) -> impl Iterator<Item = &str> {
        self.slots()
            .into_iter()
            .map(|(_, id)| id)
            .filter(|id| !id.is_empty())
    }

    fn slots(&self) -> [(&'static str, &str); 4] {
        [
            (POSITION, &self.position),
            (TEAM, &self.team),
            (GRADE, &self.grade),
            (SHIFT, &self.shift),
        ]
    }

    pub fn place(&self, home: &str) -> Place {
        let own = !self.country.is_empty();
        Place {
            country: if own { &self.country } else { home }.to_owned(),
            region: self.region.clone(),
            city: self.city.clone(),
        }
    }

    /// The weekdays this person does not work, when they have days of their own.
    pub fn offs(&self) -> Option<Vec<u32>> {
        let works = weekday_numbers(&self.work_days);
        (!works.is_empty()).then(|| (0..7).filter(|d| !works.contains(d)).collect())
    }

    fn values(&self) -> Map<String, Value> {
        match serde_json::to_value(self) {
            Ok(Value::Object(v)) => v,
            _ => Map::new(),
        }
    }

    /// Their values with the names of the setup entries, without the photo itself.
    fn shown(&self, items: &[Item]) -> Map<String, Value> {
        let mut v = self.values();
        for key in ["_id", "orgId", "photo"] {
            v.remove(key);
        }
        for (key, id) in self.slots() {
            let name = items.iter().find(|i| i.id == id).map(|i| i.name.as_str());
            v.insert(key.into(), json!(name.unwrap_or_default()));
        }
        v
    }

    /// For the desk: the ids its forms need, the names beside them, and which photo it is.
    pub fn view(&self, items: &[Item]) -> Value {
        let mut v = self.values();
        for key in ["_id", "orgId", "photo"] {
            v.remove(key);
        }
        v.insert("photo".into(), self.photo_version());
        let names = self.shown(items);
        let names: Map<String, Value> = names
            .into_iter()
            .filter(|(k, _)| WORK[..4].contains(&k.as_str()))
            .collect();
        v.insert("names".into(), Value::Object(names));
        Value::Object(v)
    }

    /// None without a photo; changes with every save, so that a browser fetches a new one.
    pub fn photo_version(&self) -> Value {
        if self.photo.is_empty() {
            Value::Null
        } else {
            json!(self.version)
        }
    }

    pub fn team_name<'a>(&self, items: &'a [Item]) -> Option<&'a str> {
        items
            .iter()
            .find(|i| i.id == self.team)
            .map(|i| i.name.as_str())
    }
}

fn store_of(records: &Records) -> Collection<Details> {
    records.db.collection(STORE)
}

pub async fn ensure_indexes(records: &Records) -> Result<(), mongodb::error::Error> {
    let index = IndexModel::builder().keys(doc! { "orgId": 1 }).build();
    store_of(records).create_index(index).await.map(|_| ())
}

pub async fn all(records: &Records, org: &str) -> ApiResult<Vec<Details>> {
    let rows = store_of(records).find(doc! { "orgId": org }).await?;
    Ok(rows.try_collect().await?)
}

/// A person's details; empty ones until something is saved.
pub async fn of(records: &Records, org: &str, id: &str) -> ApiResult<Details> {
    let find = doc! { "_id": id, "orgId": org };
    let found = store_of(records).find_one(find).await?;
    Ok(found.unwrap_or_else(|| Details {
        id: id.to_owned(),
        org_id: org.to_owned(),
        ..Details::default()
    }))
}

fn photo_bytes(photo: &str) -> Option<(&'static str, Vec<u8>)> {
    let (_, data) = photo.strip_prefix("data:")?.split_once(";base64,")?;
    let bytes = STANDARD.decode(data).ok()?;
    let mime = sniff(&bytes, "").filter(|m| PHOTO_TYPES.contains(m))?;
    Some((mime, bytes))
}

fn check_about(c: &mut Check, d: &mut Details) {
    d.bio = d.bio.trim().to_owned();
    c.max("bio", &d.bio, BIO_MAX);
    if d.links.len() > LINKS_MAX {
        c.fail("links", format!("Keep at most {LINKS_MAX} links"));
    }
    for (i, l) in d.links.iter_mut().enumerate() {
        l.label = l.label.trim().to_owned();
        l.url = l.url.trim().to_owned();
        c.required(&format!("links.{i}.label"), &l.label, "A name", 40);
        if !is_link(&l.url) {
            c.fail(
                &format!("links.{i}.url"),
                "Enter a link starting with https://",
            );
        }
    }
    if !d.photo.is_empty() {
        match photo_bytes(&d.photo) {
            Some((_, bytes)) if bytes.len() <= PHOTO_MAX => {}
            Some(_) => c.fail("photo", "This photo is too large. Use a smaller one"),
            None => c.fail("photo", "Use a PNG, JPEG or WebP picture"),
        }
    }
}

fn check_work(records: &Records, items: &[Item], was: &Details, d: &mut Details, c: &mut Check) {
    for ((kind, id), (_, old)) in d.slots().into_iter().zip(was.slots()) {
        let offered = |i: &Item| i.kind == kind && i.id == id && (i.active || id == old);
        if !id.is_empty() && !items.iter().any(offered) {
            c.fail(kind, format!("Choose a {kind} from the list"));
        }
    }
    for (key, value, offered) in [
        ("workTime", &d.work_time, &["", "full", "part"][..]),
        (
            "workFrom",
            &d.work_from,
            &["", "office", "remote", "hybrid"][..],
        ),
    ] {
        c.one_of(key, value, offered, "Choose one from the list");
    }
    if d.hours_per_day.is_some_and(|h| !(0.25..=24.0).contains(&h)) {
        c.fail("hoursPerDay", "Use 0.25 to 24 hours");
    }
    if d.work_days.iter().any(|day| !WEEK.contains(&day.as_str())) {
        c.fail("workDays", "Choose days of the week");
    }
    // In the order of the week, each day once.
    let chosen = std::mem::take(&mut d.work_days);
    d.work_days = WEEK
        .iter()
        .filter(|w| chosen.iter().any(|x| x == *w))
        .map(|w| (*w).to_owned())
        .collect();
    let countries = records.choices(&d.org_id, "holidays", "countries");
    if !d.country.is_empty() {
        c.choice(
            "country",
            &d.country,
            &countries,
            "Choose a country from the list",
        );
    }
    for (key, value, max) in [
        ("workNote", &mut d.work_note, 300),
        ("region", &mut d.region, 80),
        ("city", &mut d.city, 80),
    ] {
        *value = value.trim().to_owned();
        c.max(key, value, max);
    }
}

/// Changes some of a person's details: the keys that `given` holds.
pub async fn change(
    records: &Records,
    org: &str,
    actor: &Actor,
    emp: &RecordView,
    given: &Map<String, Value>,
) -> ApiResult<Details> {
    let was = of(records, org, &emp.id).await?;
    if given
        .get("version")
        .and_then(Value::as_i64)
        .is_some_and(|v| v != was.version)
    {
        return Err(store::changed_under_you());
    }
    let mut merged = was.values();
    let keys: Vec<&str> = WORK
        .into_iter()
        .chain(ABOUT)
        .filter(|k| given.contains_key(*k))
        .collect();
    for key in &keys {
        let value = given.get(*key).cloned().unwrap_or(Value::Null);
        if value.is_null() && *key != "hoursPerDay" {
            merged.remove(*key);
        } else {
            merged.insert((*key).into(), value);
        }
    }
    let mut d: Details = serde_json::from_value(Value::Object(merged))
        .map_err(|_| ApiError::bad_request("These details could not be read."))?;
    let items = setup::all(records, org).await?;
    let mut c = Check::default();
    check_work(records, &items, &was, &mut d, &mut c);
    check_about(&mut c, &mut d);
    c.done()?;
    d.version += 1;
    let found = doc! { "_id": &d.id, "orgId": org, "version": was.version };
    let saved = if was.version == 0 {
        store_of(records).insert_one(&d).await.map(|_| true)
    } else {
        let put = store_of(records).replace_one(found, &d).await;
        put.map(|r| r.matched_count == 1)
    };
    match saved {
        Ok(true) => {}
        Err(e) if !store::duplicate(&e) => return Err(e.into()),
        _ => return Err(store::changed_under_you()),
    }
    let details = changes(&was.shown(&items), &d.shown(&items), &LABELS);
    let work = keys.iter().any(|k| WORK.contains(k));
    let entry = Entry {
        kind: if work {
            "job-changed"
        } else {
            "personal-updated"
        },
        summary: if work {
            "Work arrangement changed"
        } else {
            "Photo, bio or links changed"
        },
        effective: Some(&store::today(records, org).await),
        reason: None,
        note: None,
    };
    entry.write(records, org, &emp.id, &details, actor).await?;
    if work {
        refresh_balances(records, org, &emp.id, actor).await?;
    }
    announce(records, org, actor, emp, &d, &items).await?;
    Ok(d)
}

/// Tells the other portals how this person works and what they show.
async fn announce(
    records: &Records,
    org: &str,
    actor: &Actor,
    emp: &RecordView,
    d: &Details,
    items: &[Item],
) -> ApiResult<()> {
    let settings = store::settings(records, org, actor).await?;
    let at = d.place(s(&settings.values, "country"));
    let shift = items.iter().find(|i| i.id == d.shift);
    let office = items.iter().find(|i| {
        i.kind == setup::LOCATION && i.name.eq_ignore_ascii_case(s(&emp.values, "location"))
    });
    let not_offered: Vec<&str> = items
        .iter()
        .filter(|i| i.kind == LEAVE_TERMS && i.active && i.text("country") == at.country)
        .filter(|i| i.values.get("offered") == Some(&Value::Bool(false)))
        .map(|i| i.text("leaveType"))
        .collect();
    let (name, email) = (s(&emp.values, "name"), s(&emp.values, "email"));
    let mut v = d.shown(items);
    v.remove("version");
    v.insert("employee".into(), json!(email));
    v.insert("country".into(), json!(at.country));
    v.insert("photo".into(), json!(d.photo));
    v.insert("leaveNotOffered".into(), json!(not_offered));
    if let Some(i) = shift {
        v.insert("shiftStarts".into(), json!(i.text("starts")));
        v.insert("shiftEnds".into(), json!(i.text("ends")));
    }
    let about =
        json!({ "id": emp.id, "title": name, "source": null, "changed": ["details"], "values": v });
    store::tell(records, org, "hr.people-details.updated", about, actor).await?;
    let hours = d
        .hours_per_day
        .or_else(|| n(&settings.values, "hoursPerDay"));
    let arrangement = json!({
        "id": emp.id, "title": name, "source": null, "changed": ["targetMinutes", "days"],
        "values": {
            "employee": email,
            "targetMinutes": hours.map(|h| (h * 60.0).round()),
            "days": d.work_days,
            "workFrom": d.work_from,
            "workTime": d.work_time,
            "timeZone": office.and_then(|i| opt(&i.values, "timeZone")),
        },
    });
    store::tell(
        records,
        org,
        "hr.work-arrangements.updated",
        arrangement,
        actor,
    )
    .await
}

/// Someone was hired, or their office changed: the other portals learn how they work.
pub async fn tell_about(
    records: &Records,
    org: &str,
    actor: &Actor,
    emp: &RecordView,
) -> ApiResult<()> {
    let d = of(records, org, &emp.id).await?;
    let items = setup::all(records, org).await?;
    announce(records, org, actor, emp, &d, &items).await
}

/// The company's country or hours a day changed: everyone without their own.
pub async fn usual_changed(records: &Records, org: &str, actor: &Actor) -> ApiResult<()> {
    again(records, org, actor, |_, d| {
        d.country.is_empty() || d.hours_per_day.is_none()
    })
    .await
}

/// Tells again about everyone that `wanted` picks, and works out their leave balances.
async fn again(
    records: &Records,
    org: &str,
    actor: &Actor,
    wanted: impl Fn(&RecordView, &Details) -> bool,
) -> ApiResult<()> {
    let items = setup::all(records, org).await?;
    let known = all(records, org).await?;
    for emp in records.all(org, "employees", &Map::new()).await? {
        if s(&emp.values, "status") == "exited" {
            continue;
        }
        let nobody = Details {
            id: emp.id.clone(),
            ..Details::default()
        };
        let d = known.iter().find(|d| d.id == emp.id).unwrap_or(&nobody);
        if wanted(&emp, d) {
            refresh_balances(records, org, &emp.id, actor).await?;
            announce(records, org, actor, &emp, d, &items).await?;
        }
    }
    Ok(())
}

/// Leave terms changed for these countries: the people there get other balances.
pub async fn terms_changed(
    records: &Records,
    org: &str,
    actor: &Actor,
    countries: &[String],
) -> ApiResult<()> {
    let settings = store::settings(records, org, actor).await?;
    let home = s(&settings.values, "country");
    again(records, org, actor, |_, d| {
        countries.contains(&d.place(home).country)
    })
    .await
}

/// A team, position, grade, shift or office changed: the people who have it.
pub async fn entry_changed(
    records: &Records,
    org: &str,
    actor: &Actor,
    item: &Item,
) -> ApiResult<()> {
    again(records, org, actor, |emp, d| {
        let office = item.kind == setup::LOCATION
            && s(&emp.values, "location").eq_ignore_ascii_case(&item.name);
        office || d.entries().any(|id| id == item.id)
    })
    .await
}

/// The photo, bio or links that someone changed on the Employee portal.
pub async fn about_changed(records: &Records, ev: &Envelope, actor: &Actor) -> ApiResult<()> {
    let values = ev.data.get("values").and_then(Value::as_object);
    let Some(values) = values else { return Ok(()) };
    let Some(emp) = store::employee_by_email(records, &ev.org_id, s(values, "employee")).await?
    else {
        return Ok(());
    };
    let given = ABOUT
        .iter()
        .filter_map(|k| Some(((*k).to_owned(), values.get(*k)?.clone())))
        .collect();
    let by = Actor {
        email: ev.actor.clone(),
        hops: actor.hops,
    };
    match change(records, &ev.org_id, &by, &emp, &given).await {
        // What the Employee portal let through by mistake is not worth a dead letter.
        Err(e) if e.status.is_client_error() => {
            tracing::warn!(org = ev.org_id, why = %e.message, "details from the Employee portal refused");
            Ok(())
        }
        done => done.map(|_| ()),
    }
}

pub async fn read(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    desk_user(&st, &headers, &org).await?;
    let emp = store::employee(&st.records, &org, &id).await?;
    let d = of(&st.records, &org, &emp.id).await?;
    Ok(Json(d.view(&setup::all(&st.records, &org).await?)))
}

pub async fn save(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(given): Json<Map<String, Value>>,
) -> ApiResult<Json<Value>> {
    let actor = desk_user(&st, &headers, &org).await?;
    let emp = store::employee(&st.records, &org, &id).await?;
    let d = change(&st.records, &org, &actor, &emp, &given).await?;
    Ok(Json(d.view(&setup::all(&st.records, &org).await?)))
}

pub async fn photo(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Response> {
    desk_user(&st, &headers, &org).await?;
    let d = of(&st.records, &org, &id).await?;
    let (mime, bytes) =
        photo_bytes(&d.photo).ok_or_else(|| ApiError::not_found("There is no photo."))?;
    let headers = [
        (header::CONTENT_TYPE, mime),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        (header::CACHE_CONTROL, "private, max-age=3600"),
    ];
    Ok((headers, bytes).into_response())
}
