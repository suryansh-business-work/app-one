//! Where somebody was while they tracked: only when the organization switched it on and the person said yes to a text
//! that says so (DEVICE_API.md, "Locations"). Looking at somebody else's places is written down like a screenshot.

use crate::consent::{self, Consents};
use crate::pair::Caller;
use crate::people::{Grant, Viewer};
use crate::refusal::{Answer, invalid, refuse, take};
use crate::store::{LOCATIONS, all, coll, float, insert_once, int, key, text};
use crate::{settings, shots, sync, zone};
use mongodb::bson::{Document, doc};
use portal_engine::error::ApiResult;
use portal_engine::records::Records;
use serde::Deserialize;
use serde_json::{Value, json};

const MOST: usize = 100;
const MOST_SHOWN: i64 = 5000;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PlacesInput {
    client_now: i64,
    items: Vec<PlaceInput>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PlaceInput {
    id: String,
    at: i64,
    latitude: f64,
    longitude: f64,
    #[serde(default)]
    accuracy: f64,
}

/// A place without a time.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Spot {
    latitude: f64,
    longitude: f64,
    #[serde(default)]
    accuracy: f64,
}

impl Spot {
    fn possible(&self) -> bool {
        self.latitude.abs() <= 90.0 && self.longitude.abs() <= 180.0 && self.accuracy >= 0.0
    }

    fn row(&self, c: &Caller, id: &str, day: &str, at: i64, kind: &str) -> Document {
        doc! {
            "_id": key(&c.org, c.email(), id), "org": &c.org, "email": c.email(), "device": &c.id, "at": at, "day": day,
            "latitude": self.latitude, "longitude": self.longitude, "accuracy": self.accuracy.round(), "kind": kind,
        }
    }
}

/// The place somebody added to the attendance they marked; the latest one counts.
pub async fn pin(records: &Records, c: &Caller, spot: &Spot, day: &str, at: i64) -> Answer<()> {
    if !spot.possible() {
        return Err(invalid("place", "This is not a place on earth."));
    }
    let row = spot.row(c, &format!("attendance-{day}"), day, at, "attendance");
    coll(&records.db, LOCATIONS)
        .replace_one(doc! { "_id": text(&row, "_id") }, row)
        .upsert(true)
        .await?;
    Ok(())
}

async fn keep(
    records: &Records,
    c: &Caller,
    consents: &Consents,
    p: &PlaceInput,
    at: i64,
) -> Answer<Value> {
    let spot = Spot {
        latitude: p.latitude,
        longitude: p.longitude,
        accuracy: p.accuracy,
    };
    if !sync::is_uuid(&p.id) || !spot.possible() {
        return Ok(sync::result(
            &p.id,
            Err(("invalid", "This is not a place on earth.")),
        ));
    }
    if let Err(why) = sync::allowed(consents, at) {
        return Ok(sync::result(&p.id, Err(why)));
    }
    let day = zone::local(&records.db, c.zone(), at).await?.day;
    let row = spot.row(c, &p.id, &day, at, "track");
    let new = insert_once(&records.db, LOCATIONS, row).await?;
    Ok(sync::result(
        &p.id,
        Ok(if new { "stored" } else { "duplicate" }),
    ))
}

/// `POST /api/device/locations`
pub async fn add(records: &Records, c: &Caller, body: Value) -> Answer<Value> {
    let (s, _) = settings::read(records, &c.org).await?;
    if !s.location.enabled {
        return Err(refuse(
            403,
            "off",
            "Places are switched off in this organization.",
        ));
    }
    let input: PlacesInput = take(body)?;
    if input.items.len() > MOST {
        return Err(refuse(413, "too-large", "Send at most 100 places at once."));
    }
    consent::current(records, &c.org).await?;
    let consents = Consents::load(records, &c.org, c.email()).await?;
    let by = sync::shift(input.client_now);
    let mut items = Vec::new();
    for p in &input.items {
        items.push(keep(records, c, &consents, p, p.at.saturating_add(by)).await?);
    }
    Ok(json!({ "items": items }))
}

/// The places of some days, oldest first.
pub async fn between(
    records: &Records,
    org: &str,
    email: &str,
    from: &str,
    to: &str,
) -> ApiResult<Vec<Value>> {
    let rows = all(
        &records.db,
        LOCATIONS,
        doc! { "org": org, "email": email, "day": { "$gte": from, "$lte": to } },
        doc! { "at": 1 },
        MOST_SHOWN,
    )
    .await?;
    let row = |d: &Document| {
        json!({
            "id": text(d, "_id").rsplit('|').next(), "day": text(d, "day"), "at": int(d, "at"), "latitude": float(d, "latitude"),
            "longitude": float(d, "longitude"), "accuracy": float(d, "accuracy"), "kind": text(d, "kind"),
        })
    };
    Ok(rows.iter().map(row).collect())
}

/// The same for a viewer, with a note of every day they looked at for the person to see.
pub async fn seen(
    records: &Records,
    v: &Viewer,
    g: &Grant,
    from: &str,
    to: &str,
) -> ApiResult<Vec<Value>> {
    let found = between(records, &v.org, &g.email, from, to).await?;
    let mut days: Vec<&str> = found.iter().filter_map(|p| p["day"].as_str()).collect();
    days.dedup();
    for day in days {
        shots::looked(records, v, g, "places", day, 0).await?;
    }
    Ok(found)
}
