//! Where the business serves people: the zones of a location with their PIN codes, whether a place is live yet, and
//! the answer to "do you serve this PIN code?" (for the pages, the MCP tools and, without signing in, a website).

use crate::people::Caller;
use crate::routes::{answer, invalid, live, member, one, save, str_of, today};
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use portal_engine::ai::{AiAsk, PromptDef};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::extension::{Draft, WriteKind};
use portal_engine::http::AppState;
use portal_engine::mcp::schemars;
use portal_engine::ratelimit::{Limit, client_ip};
use portal_engine::records::{RecordView, Records};
use portal_engine::values::FieldErrors;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashSet};

pub const MODULE: &str = "locations";
const ZONES_MAX: usize = 200;
const PINS_MAX: usize = 200;
const TARGET_MAX: f64 = 1_000_000.0;
const SYSTEM: &str = "admin.zones.system";
const ASK: &str = "admin.zones.suggest";
/// "Do you serve this PIN code?" from one address and for one organization, per minute.
const LOOKUPS: Limit = Limit::per_minute(60, 6000);

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/admin/locations/{id}/zones", put(put_zones))
        .route("/o/{org}/admin/suggest-zones", post(suggest_zones))
        .route("/o/{org}/admin/service-area", get(look_up))
}

pub fn public_router() -> Router<AppState> {
    Router::new().route("/p/{org}/service-area", get(public_look_up))
}

/// One zone of a place: its name and the PIN codes in it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
pub struct Zone {
    /// The neighbourhood's name.
    pub name: String,
    /// Its PIN (postal) codes.
    #[serde(default)]
    pub pins: Vec<String>,
}

/// A PIN code as it is kept and compared: capitals, without spaces and dashes. `None` when it is none: a code has a
/// digit, and no word in it.
fn pin_key(raw: &str) -> Option<String> {
    let pin: String = raw
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .collect::<String>()
        .to_uppercase();
    let word = pin
        .split(|c: char| c.is_ascii_digit())
        .any(|letters| letters.len() > 3);
    let ok = (3..=12).contains(&pin.len()) && pin.chars().all(|c| c.is_ascii_alphanumeric());
    (ok && !word && pin.chars().any(|c| c.is_ascii_digit())).then_some(pin)
}

/// The zones with trimmed names and clean PIN codes, or what is wrong, by row (`zones.1.pins`).
pub fn clean(zones: &[Zone]) -> Result<Vec<Zone>, FieldErrors> {
    let mut errors = FieldErrors::new();
    if zones.len() > ZONES_MAX {
        errors.insert("zones".into(), format!("Use at most {ZONES_MAX} zones."));
        return Err(errors);
    }
    let mut names = HashSet::new();
    let mut taken: BTreeMap<String, usize> = BTreeMap::new();
    let mut out: Vec<Zone> = Vec::new();
    for (i, zone) in zones.iter().enumerate() {
        let name = zone.name.trim();
        if name.is_empty() || name.chars().count() > 80 {
            let m = "Name the zone, in at most 80 characters.";
            errors.insert(format!("zones.{i}.name"), m.into());
        } else if !names.insert(name.to_lowercase()) {
            let m = "Another zone has this name.";
            errors.insert(format!("zones.{i}.name"), m.into());
        }
        let mut pins = Vec::new();
        for raw in zone.pins.iter().filter(|p| !p.trim().is_empty()) {
            let problem = match pin_key(raw) {
                None => format!("\"{}\" is not a PIN code.", raw.trim()),
                Some(pin) => match taken.get(&pin) {
                    Some(row) if *row == i => continue,
                    Some(row) => format!("{pin} is in the zone {} already.", out[*row].name),
                    None => {
                        taken.insert(pin.clone(), i);
                        pins.push(pin);
                        continue;
                    }
                },
            };
            errors.insert(format!("zones.{i}.pins"), problem);
        }
        if pins.len() > PINS_MAX {
            let m = format!("Use at most {PINS_MAX} PIN codes in a zone.");
            errors.insert(format!("zones.{i}.pins"), m);
        }
        out.push(Zone {
            name: name.to_owned(),
            pins,
        });
    }
    if errors.is_empty() {
        Ok(out)
    } else {
        Err(errors)
    }
}

/// The zones a location keeps; none when the text cannot be read.
fn zones_of(values: &Map<String, Value>) -> Vec<Zone> {
    serde_json::from_str(str_of(values, "zones")).unwrap_or_default()
}

fn text_of(zones: &[Zone]) -> Value {
    if zones.is_empty() {
        Value::Null
    } else {
        json!(serde_json::to_string(zones).unwrap_or_default())
    }
}

/// Holds a location written through the generic API to the same rules: readable zones (left out, they stay as they
/// are), a whole launch target, and a live place whose launch date has come.
pub fn before_write(draft: &mut Draft) -> ApiResult<()> {
    if !matches!(draft.kind, WriteKind::Create | WriteKind::Update) {
        return Ok(());
    }
    if !draft.values.contains_key("zones") {
        let kept = draft.current.as_ref().and_then(|c| c.values.get("zones"));
        if let Some(zones) = kept.cloned() {
            draft.values.insert("zones".into(), zones);
        }
    }
    let raw = draft.text("zones").trim().to_owned();
    if !raw.is_empty() {
        let how = r#"Write the zones like [{"name": "Centre", "pins": ["560001"]}]."#;
        let zones: Vec<Zone> = serde_json::from_str(&raw).map_err(|_| one("zones", how))?;
        let zones = clean(&zones).map_err(|e| {
            let problems: Vec<String> = e.into_values().collect();
            one("zones", &problems.join(" "))
        })?;
        draft.values.insert("zones".into(), text_of(&zones));
    }
    let target = draft.values.get("launchTarget").and_then(Value::as_f64);
    if target.is_some_and(|t| t.fract() != 0.0 || !(1.0..=TARGET_MAX).contains(&t)) {
        return Err(one(
            "launchTarget",
            "Enter a whole number from 1 to 1000000.",
        ));
    }
    let live_now = ["", "live"].contains(&draft.text("launchStatus"));
    if live_now && draft.text("launchDate") > today().as_str() {
        return Err(one(
            "launchDate",
            "A live place started already. Choose an earlier day, or set the launch to coming soon.",
        ));
    }
    Ok(())
}

/// Saves the zones of a location instead of the ones it has.
pub async fn save_zones(
    records: &Records,
    org: &str,
    who: &Caller,
    id: &str,
    zones: &[Zone],
    version: Option<i64>,
) -> ApiResult<RecordView> {
    who.must_manage()?;
    let zones = clean(zones).map_err(invalid)?;
    let current = live(records, org, MODULE, id).await?;
    let set = Map::from_iter([("zones".to_owned(), text_of(&zones))]);
    let version = version.unwrap_or(current.version);
    save(records, org, MODULE, &current, set, version, &who.email).await
}

/// The active places that cover a PIN code, with the zone and how far their launch is. `public` leaves out places
/// that are only planned or closed, and the records' ids.
pub async fn covering(records: &Records, org: &str, pin: &str, public: bool) -> ApiResult<Value> {
    let pin = pin_key(pin).ok_or_else(|| one("pin", "Enter a PIN code like 560001."))?;
    let active = Map::from_iter([("active".to_owned(), json!(true))]);
    let mut places = Vec::new();
    for l in records.all(org, MODULE, &active).await? {
        let v = &l.values;
        let status = match str_of(v, "launchStatus") {
            "" => "live",
            s => s,
        };
        if public && ["planned", "closed"].contains(&status) {
            continue;
        }
        let zone = zones_of(v).into_iter().find(|z| z.pins.contains(&pin));
        if zone.is_none() && pin_key(str_of(v, "postalCode")).as_deref() != Some(pin.as_str()) {
            continue;
        }
        let mut place = json!({ "name": v.get("name"), "city": v.get("city"), "zone": zone.map(|z| z.name),
            "status": status, "launchDate": v.get("launchDate"), "note": v.get("launchNote") });
        if !public {
            place["id"] = json!(l.id);
        }
        places.push(place);
    }
    let served = places.iter().any(|p| p["status"] == "live");
    Ok(json!({ "pin": pin, "served": served, "places": places }))
}

// ---- AI ----

pub fn prompts() -> Vec<PromptDef> {
    vec![
        PromptDef::system(
            SYSTEM,
            "Service zones: rules",
            "You know the postal geography of cities. You list real neighbourhoods with their real postal codes. Leave \
             out any code you are not sure about; never invent one.",
        ),
        PromptDef::user(
            ASK,
            "Service zones: a city's zones",
            "List up to 40 well-known neighbourhoods of {{city}}, {{state}}, {{country}} with the postal (PIN) codes of \
             each. Use each postal code once, in the neighbourhood it belongs to most.",
        )
        .describe("Fills the zones of a location on the Service areas page. A person checks them before saving.")
        .require(&["city"]),
    ]
}

#[derive(Deserialize, schemars::JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
struct Suggested {
    zones: Vec<Zone>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct Place {
    pub city: String,
    pub state: String,
    pub country: String,
}

/// The zones of an AI answer that can be used: codes that are none, and repeats of a name or a code, are left out.
fn usable(zones: Vec<Zone>) -> Vec<Zone> {
    let mut names = HashSet::new();
    let mut taken = HashSet::new();
    zones
        .into_iter()
        .map(|z| Zone {
            name: z.name.trim().chars().take(80).collect(),
            pins: z.pins.iter().filter_map(|p| pin_key(p)).collect(),
        })
        .filter(|z| !z.name.is_empty() && names.insert(z.name.to_lowercase()))
        .map(|mut z| {
            z.pins.retain(|p| taken.insert(p.clone()));
            z.pins.truncate(PINS_MAX);
            z
        })
        .filter(|z| !z.pins.is_empty())
        .take(ZONES_MAX)
        .collect()
}

/// Zones the AI knows for a city, to check and save by hand: nothing is stored.
pub async fn suggest(
    records: &Records,
    org: &str,
    who: &Caller,
    place: &Place,
) -> ApiResult<Value> {
    who.must_manage()?;
    let texts = [
        ("city", place.city.trim()),
        ("state", place.state.trim()),
        ("country", place.country.trim()),
    ];
    if let Some((key, _)) = texts.iter().find(|(_, t)| t.chars().count() > 80) {
        return Err(one(key, "Use at most 80 characters."));
    }
    if texts[0].1.is_empty() {
        return Err(one("city", "Say which city."));
    }
    let mut ask = AiAsk::new(ASK).system(SYSTEM).by(&who.email);
    for (key, text) in texts {
        ask = ask.var(key, text);
    }
    let answer: Suggested = records.ai().ask_json(org, ask).await?;
    let zones = usable(answer.zones);
    if zones.is_empty() {
        return Err(ApiError::new(
            StatusCode::BAD_GATEWAY,
            "The AI knew no zones for this city. Add them by hand.",
        ));
    }
    Ok(json!({ "zones": zones }))
}

// ---- Routes ----

#[derive(Deserialize)]
struct ZonesInput {
    zones: Vec<Zone>,
    version: i64,
}

async fn put_zones(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<ZonesInput>,
) -> ApiResult<Json<Value>> {
    let who = Caller::signed_in(&state, &headers, &org).await?;
    let records = &state.records;
    let version = Some(input.version);
    let view = save_zones(records, &org, &who, &id, &input.zones, version).await?;
    Ok(Json(answer(records, &org, MODULE, view).await?))
}

async fn suggest_zones(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(place): Json<Place>,
) -> ApiResult<Json<Value>> {
    let who = Caller::signed_in(&state, &headers, &org).await?;
    Ok(Json(suggest(&state.records, &org, &who, &place).await?))
}

#[derive(Deserialize)]
struct PinQuery {
    #[serde(default)]
    pin: String,
}

async fn look_up(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<PinQuery>,
) -> ApiResult<Json<Value>> {
    member(&state, &headers, &org).await?;
    Ok(Json(covering(&state.records, &org, &q.pin, false).await?))
}

async fn public_look_up(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<PinQuery>,
) -> ApiResult<Json<Value>> {
    let ip = client_ip(&headers);
    state
        .limiter
        .check("admin-service-area", ip.as_deref(), &org, LOOKUPS)?;
    Ok(Json(covering(&state.records, &org, &q.pin, true).await?))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn zone(name: &str, pins: &[&str]) -> Zone {
        Zone {
            name: name.into(),
            pins: pins.iter().map(|p| (*p).to_owned()).collect(),
        }
    }

    #[test]
    fn keeps_clean_zones() {
        let got = clean(&[
            zone(" Centre ", &["560 001", "560001", "", "sw1a-1aa"]),
            zone("North", &[]),
        ]);
        let want = vec![zone("Centre", &["560001", "SW1A1AA"]), zone("North", &[])];
        assert_eq!(got.unwrap(), want);
    }

    #[test]
    fn says_which_row_is_wrong() {
        let e = clean(&[
            zone("Centre", &["560001"]),
            zone("centre", &["560001"]),
            zone("", &["nowhere"]),
        ])
        .unwrap_err();
        assert_eq!(e["zones.1.name"], "Another zone has this name.");
        assert_eq!(e["zones.1.pins"], "560001 is in the zone Centre already.");
        assert!(e["zones.2.name"].starts_with("Name the zone"));
        assert_eq!(e["zones.2.pins"], "\"nowhere\" is not a PIN code.");
        let many: Vec<Zone> = (0..=ZONES_MAX)
            .map(|i| zone(&format!("z{i}"), &[]))
            .collect();
        assert!(clean(&many).unwrap_err().contains_key("zones"));
        let full = Zone {
            name: "Full".into(),
            pins: (0..=PINS_MAX).map(|i| (1000 + i).to_string()).collect(),
        };
        assert!(clean(&[full]).unwrap_err().contains_key("zones.0.pins"));
    }

    #[test]
    fn takes_what_it_can_use_from_an_ai_answer() {
        let got = usable(vec![
            zone("Centre", &["560001", "about 560002"]),
            zone("centre", &["560003"]),
            zone("North", &["560001", "560004"]),
            zone("Nowhere", &["none"]),
            zone("", &["560005"]),
        ]);
        assert_eq!(
            got,
            vec![zone("Centre", &["560001"]), zone("North", &["560004"])]
        );
        assert!(clean(&got).is_ok());
    }
}
