//! The postal codes the shop delivers to, when it keeps such a list (`postcodesOnly`): how many days it takes, and
//! whether people there may pay on delivery. Typed, pasted from a file, or suggested by the AI and looked over first.

use crate::own::{self, Find, read};
use crate::util::{bad_field, clean, iso};
use futures::TryStreamExt;
use mongodb::bson::{DateTime, Document, doc};
use portal_engine::ai::AiAsk;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::Records;
use portal_engine::sheets;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeMap;

pub const COLL: &str = "_shop_postcodes";
pub const SYSTEM: &str = "ecomm.postcodes";
pub const ASK: &str = "ecomm.postcodes_request";
/// The most an organization keeps, and the most the AI suggests at once.
const MOST: u64 = 50_000;
const SUGGESTED: usize = 200;

/// A postal code as it is compared: `SW1A 1AA` and `sw1a-1aa` are the same.
pub fn plain(code: &str) -> String {
    code.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_uppercase)
        .collect()
}

/// A postal code with what holds there.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct Input {
    pub code: String,
    /// The part of the city.
    pub area: String,
    pub city: String,
    pub region: String,
    /// Days a delivery takes; 0 when nothing is promised.
    pub days: i64,
    /// People there may pay on delivery.
    pub cod: bool,
    /// The shop delivers there now.
    pub active: bool,
}

impl Default for Input {
    fn default() -> Self {
        Self {
            code: String::new(),
            area: String::new(),
            city: String::new(),
            region: String::new(),
            days: 0,
            cod: true,
            active: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Place {
    #[serde(rename = "_id")]
    id: String,
    org_id: String,
    /// As people write it; `plain` is what is compared.
    code: String,
    plain: String,
    area: String,
    city: String,
    region: String,
    pub days: i64,
    pub cod: bool,
    active: bool,
    updated_at: DateTime,
    updated_by: String,
}

impl Place {
    fn json(&self) -> Value {
        json!({
            "id": self.id, "code": self.code, "area": self.area, "city": self.city, "region": self.region,
            "days": self.days, "cod": self.cod, "active": self.active,
            "updatedAt": iso(self.updated_at), "updatedBy": self.updated_by,
        })
    }

    /// `Andheri, Mumbai`.
    pub fn name(&self) -> String {
        let parts = [self.area.as_str(), self.city.as_str()];
        let parts: Vec<&str> = parts.into_iter().filter(|p| !p.is_empty()).collect();
        parts.join(", ")
    }
}

/// The postal code as the list has it, when the shop delivers there now.
pub async fn served(records: &Records, org: &str, code: &str) -> ApiResult<Option<Place>> {
    let one = doc! { "orgId": org, "plain": plain(code), "active": true };
    let found = own::some(records, COLL, one, 1).await?;
    found.into_iter().next().map(read).transpose()
}

/// Checked, or the field and its problem.
fn fine(i: &Input) -> Result<Input, (&'static str, String)> {
    let text = |t: &str, k: &'static str| clean(t, 120, k).map_err(|e| (k, e.message));
    let code = i.code.trim().to_uppercase();
    let length = plain(&code).chars().count();
    if !(2..=12).contains(&length) || code.chars().count() > 16 {
        return Err((
            "code",
            "Enter a postal code of 2 to 12 letters and digits.".into(),
        ));
    }
    if !(0..=365).contains(&i.days) {
        return Err(("days", "Enter 0 to 365 days.".into()));
    }
    Ok(Input {
        code,
        area: text(&i.area, "area")?,
        city: text(&i.city, "city")?,
        region: text(&i.region, "region")?,
        ..i.clone()
    })
}

async fn put(records: &Records, org: &str, i: &Input, by: &str) -> ApiResult<bool> {
    let plain = plain(&i.code);
    let id = format!("{org}:{plain}");
    let set = doc! {
        "orgId": org, "code": &i.code, "plain": plain, "area": &i.area, "city": &i.city, "region": &i.region,
        "days": i.days, "cod": i.cod, "active": i.active, "updatedAt": DateTime::now(), "updatedBy": by,
    };
    let coll = records.db.collection::<Document>(COLL);
    let done = coll
        .update_one(doc! { "_id": id }, doc! { "$set": set })
        .upsert(true)
        .await?;
    Ok(done.upserted_id.is_some())
}

async fn room(records: &Records, org: &str, more: usize) -> ApiResult<()> {
    let coll = records.db.collection::<Document>(COLL);
    let there = coll.count_documents(doc! { "orgId": org }).await?;
    if there.saturating_add(more as u64) > MOST {
        return Err(bad_field("code", "The list is full: 50,000 postal codes."));
    }
    Ok(())
}

/// Adds or changes up to 1,000 postal codes; nothing is saved when one has a problem.
pub async fn save(records: &Records, org: &str, list: &[Input], by: &str) -> ApiResult<Value> {
    if list.is_empty() || list.len() > 1000 {
        return Err(ApiError::bad_request("Send 1 to 1,000 postal codes."));
    }
    let mut all = Vec::new();
    for (n, i) in list.iter().enumerate() {
        let checked = fine(i).map_err(|(k, m)| {
            let field = if list.len() == 1 {
                k.to_owned()
            } else {
                format!("list.{n}.{k}")
            };
            bad_field(&field, m)
        })?;
        all.push(checked);
    }
    room(records, org, all.len()).await?;
    let mut added = 0;
    for i in &all {
        added += i64::from(put(records, org, i, by).await?);
    }
    Ok(json!({ "added": added, "changed": all.len() as u64 - added.unsigned_abs() }))
}

/// Takes postal codes off the list. Answers how many were there.
pub async fn remove(records: &Records, org: &str, codes: &[String]) -> ApiResult<u64> {
    if codes.is_empty() || codes.len() > 1000 {
        return Err(ApiError::bad_request("Choose 1 to 1,000 postal codes."));
    }
    let codes: Vec<String> = codes.iter().map(|c| plain(c)).collect();
    let coll = records.db.collection::<Document>(COLL);
    let gone = doc! { "orgId": org, "plain": { "$in": codes } };
    Ok(coll.delete_many(gone).await?.deleted_count)
}

/// Reads `yes`, `1`, `no`…; blank is yes.
fn said_yes(text: &str) -> Option<bool> {
    match text.trim().to_lowercase().as_str() {
        "" | "yes" | "y" | "true" | "1" => Some(true),
        "no" | "n" | "false" | "0" => Some(false),
        _ => None,
    }
}

/// Reads a CSV text with a column Postal code and any of Area, City, State, Days, Pay on delivery, Active. Rows with a
/// problem are left out and said; the others are saved.
pub async fn import(records: &Records, org: &str, csv: &str, by: &str) -> ApiResult<Value> {
    let sheet = sheets::read(csv.as_bytes(), "postcodes.csv").map_err(|e| bad_field("csv", e))?;
    let column = |names: &[&str]| sheets::find_column(&sheet.headers, names);
    let names = [
        "Postal code",
        "PIN code",
        "Pincode",
        "PIN",
        "ZIP",
        "ZIP code",
        "Postcode",
        "Code",
    ];
    let Some(code) = column(&names) else {
        return Err(bad_field("csv", "The file needs a column Postal code."));
    };
    let at = [
        column(&["Area", "Locality"]),
        column(&["City", "Town", "District"]),
        column(&["State", "Region", "State or region"]),
        column(&["Days", "Delivery days"]),
        column(&["Pay on delivery", "COD", "Cash on delivery"]),
        column(&["Active"]),
    ];
    let mut problems: Vec<Value> = Vec::new();
    let mut good: BTreeMap<String, Input> = BTreeMap::new();
    for (n, row) in sheet.rows.iter().enumerate() {
        let cell = |at: Option<usize>| at.and_then(|i| row.get(i)).map_or("", |t| t.trim());
        let typed = cell(Some(code));
        let days = cell(at[3]);
        let days = if days.is_empty() {
            Some(0)
        } else {
            days.parse().ok()
        };
        let checked = match (days, said_yes(cell(at[4])), said_yes(cell(at[5]))) {
            (Some(days), Some(cod), Some(active)) => fine(&Input {
                code: typed.to_owned(),
                area: cell(at[0]).to_owned(),
                city: cell(at[1]).to_owned(),
                region: cell(at[2]).to_owned(),
                days,
                cod,
                active,
            })
            .map_err(|(_, m)| m),
            (None, ..) => Err("Enter 0 to 365 days.".to_owned()),
            _ => Err("Use yes or no.".to_owned()),
        };
        match checked {
            Ok(i) => drop(good.insert(plain(&i.code), i)),
            // As the person sees it in the file: the headers are row 1.
            Err(m) => problems.push(json!({ "row": n + 2, "code": typed, "problem": m })),
        }
    }
    room(records, org, good.len()).await?;
    let mut added = 0_i64;
    for i in good.values() {
        added += i64::from(put(records, org, i, by).await?);
    }
    Ok(
        json!({ "added": added, "changed": good.len() as u64 - added.unsigned_abs(), "problems": problems }),
    )
}

pub async fn list(records: &Records, org: &str, q: &Find) -> ApiResult<Value> {
    let mut filter = doc! { "orgId": org };
    match q.status(&["active", "off", "no-cod"])? {
        Some("active") => drop(filter.insert("active", true)),
        Some("off") => drop(filter.insert("active", false)),
        Some(_) => drop(filter.insert("cod", false)),
        None => (),
    }
    q.words(&mut filter, &["code", "plain", "area", "city", "region"]);
    let sort = doc! { "plain": 1, "_id": 1 };
    let (items, total) = q.of::<Place>(records, COLL, filter, sort).await?;
    let cities = records
        .db
        .collection::<Document>(COLL)
        .aggregate([
            doc! { "$match": { "orgId": org } },
            doc! { "$group": { "_id": "$city", "n": { "$sum": 1_i64 } } },
            doc! { "$sort": { "n": -1, "_id": 1 } },
            doc! { "$limit": 12 },
        ])
        .await?
        .try_collect::<Vec<Document>>()
        .await?;
    let only = crate::settings::Settings::of(records, org)
        .await?
        .page
        .postcodes_only;
    Ok(json!({
        "items": items.iter().map(Place::json).collect::<Vec<_>>(), "total": total, "only": only,
        "cities": cities.iter().map(|d| json!({ "city": d.get_str("_id").unwrap_or_default(), "count": own::whole(d, "n") })).collect::<Vec<_>>(),
    }))
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct Suggest {
    /// A city, district or area, with its country: `Pune, India`.
    pub place: String,
}

#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(default)]
struct Found {
    places: Vec<Spot>,
}
#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(default)]
struct Spot {
    code: String,
    area: String,
    city: String,
    region: String,
}

/// Asks the AI for the postal codes of a place. Nothing is saved: the AI can be wrong, so a person looks first.
pub async fn suggest(records: &Records, org: &str, i: &Suggest, by: &str) -> ApiResult<Value> {
    let place = clean(&i.place, 200, "place")?;
    if place.is_empty() {
        return Err(bad_field("place", "Name a city or an area."));
    }
    let ask = AiAsk::new(ASK)
        .system(SYSTEM)
        .var("place", place.as_str())
        .by(by);
    let found: Found = records.ai().ask_json(org, ask).await?;
    let mut good: BTreeMap<String, Input> = BTreeMap::new();
    for p in found.places.into_iter().take(SUGGESTED) {
        let i = Input {
            code: p.code,
            area: p.area,
            city: p.city,
            region: p.region,
            ..Input::default()
        };
        if let Ok(i) = fine(&i) {
            good.entry(plain(&i.code)).or_insert(i);
        }
    }
    if good.is_empty() {
        return Err(ApiError::new(
            axum::http::StatusCode::BAD_GATEWAY,
            "The AI found no postal codes. Name the city and the country.",
        ));
    }
    let known = doc! { "orgId": org, "plain": { "$in": good.keys().collect::<Vec<_>>() } };
    let coll = records.db.collection::<Document>(COLL);
    let known = coll.distinct("plain", known).await?;
    let items: Vec<Value> = good
        .iter()
        .map(|(plain, i)| {
            let mut v = json!(i);
            v["known"] = json!(known.iter().any(|k| k.as_str() == Some(plain)));
            v
        })
        .collect();
    Ok(json!({ "items": items }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_and_checks_codes() {
        assert_eq!(plain(" sw1a-1aa "), "SW1A1AA");
        let of = |code: &str, days| {
            fine(&Input {
                code: code.into(),
                days,
                ..Input::default()
            })
        };
        assert_eq!(of(" sw1a 1aa", 2).unwrap().code, "SW1A 1AA");
        assert_eq!(of("1", 0).unwrap_err().0, "code");
        assert_eq!(of("411001", 366).unwrap_err().0, "days");
        assert_eq!(
            (said_yes(""), said_yes("No"), said_yes("maybe")),
            (Some(true), Some(false), None)
        );
    }
}
