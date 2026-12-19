//! Attendance people mark themselves before the app records, when the organization asks for it (DEVICE_API.md,
//! "Attendance"). The record other portals hear of has the person, the day, the time and the mark; the note and the
//! place stay here, for the person and those who manage their time.

use crate::consent::{self, Consents};
use crate::pair::Caller;
use crate::refusal::{Answer, invalid, refuse};
use crate::settings::{self, Settings, choices};
use crate::store::{MARKS, coll, int, key, now, text};
use crate::sync::line;
use crate::{hours, places};
use mongodb::bson::doc;
use portal_engine::error::ApiResult;
use portal_engine::records::Records;
use serde::Deserialize;
use serde_json::{Value, json};

const NOTE: usize = 500;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MarkInput {
    status: String,
    #[serde(default)]
    note: String,
    #[serde(default)]
    place: Option<places::Spot>,
}

/// What somebody marked for a day, or nothing.
pub async fn of_day(records: &Records, org: &str, email: &str, day: &str) -> ApiResult<Value> {
    let found = coll(&records.db, MARKS)
        .find_one(doc! { "_id": key(org, email, day) })
        .await?;
    Ok(found.map_or(Value::Null, |d| {
        let status = text(&d, "status");
        let named = records.choices(org, "attendance", "status");
        let label = named.into_iter().find(|(v, _)| *v == status);
        json!({
            "at": int(&d, "at"), "status": status, "label": label.map_or(status.clone(), |(_, l)| l), "note": text(&d, "note"),
        })
    }))
}

async fn state(records: &Records, c: &Caller, s: &Settings) -> ApiResult<Value> {
    let today = hours::today(records, &c.org, &c.grant).await?;
    let day = today["day"].as_str().unwrap_or_default();
    Ok(json!({
        "asked": s.asks_attendance(), "day": day, "marked": today["present"], "mark": of_day(records, &c.org, c.email(), day).await?,
        "statuses": choices(&records.offered(&c.org, "attendance", "status")), "place": s.location.enabled,
    }))
}

/// `GET /api/device/attendance`
pub async fn read(records: &Records, c: &Caller) -> Answer<Value> {
    let (s, _) = settings::read(records, &c.org).await?;
    Ok(state(records, c, &s).await?)
}

/// What is wrong with a mark.
fn check(records: &Records, c: &Caller, s: &Settings, input: &MarkInput) -> Answer<()> {
    let offered = records.offered(&c.org, "attendance", "status");
    if !offered.iter().any(|(v, _)| *v == input.status) {
        return Err(invalid("status", "Choose one of the marks."));
    }
    if input.note.chars().count() > NOTE {
        return Err(invalid("note", "Use at most 500 characters."));
    }
    if input.place.is_some() && !s.location.enabled {
        let why = "Places are switched off in this organization.";
        return Err(refuse(403, "off", why));
    }
    Ok(())
}

/// `POST /api/device/attendance`: today. A second call changes the mark and keeps the time of the first.
pub async fn mark(records: &Records, c: &Caller, input: MarkInput) -> Answer<Value> {
    let (s, _) = settings::read(records, &c.org).await?;
    if !s.asks_attendance() {
        let why = "This organization does not ask people to mark their attendance.";
        return Err(refuse(403, "off", why));
    }
    let version = consent::current(records, &c.org).await?.version;
    let consents = Consents::load(records, &c.org, c.email()).await?;
    if consents.accepted(&version).is_none() {
        let why = "Read and accept what is recorded first.";
        return Err(refuse(403, "consent", why));
    }
    let today = hours::today(records, &c.org, &c.grant).await?;
    if s.keeps_free(&today) {
        return Err(refuse(403, "day-off", "Today is free for you."));
    }
    check(records, c, &s, &input)?;
    let (day, at) = (today["day"].as_str().unwrap_or_default(), now());
    if let Some(spot) = &input.place {
        places::pin(records, c, spot, day, at).await?;
    }
    let first = doc! { "org": &c.org, "email": c.email(), "day": day, "at": at };
    let set = doc! { "status": &input.status, "note": line(&input.note, NOTE), "device": &c.id };
    coll(&records.db, MARKS)
        .update_one(
            doc! { "_id": key(&c.org, c.email(), day) },
            doc! { "$setOnInsert": first, "$set": set },
        )
        .upsert(true)
        .await?;
    hours::attend(records, &c.org, c.email(), day, at, Some(&input.status)).await?;
    Ok(state(records, c, &s).await?)
}
