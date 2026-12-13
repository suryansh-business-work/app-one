//! Map points on records and "near me" search (README "Near search"). A located module's records may carry one
//! point, stored next to the record's values (`geo`, GeoJSON, with a 2dsphere index) together with how exact it is
//! (`pin`, `area`, `city`). Setting a point is not a change of the record's values: no version, no event.
//!
//! ```ignore
//! fn geo_modules(&self) -> Vec<String> { vec!["leads".into()] }
//! if let Some((lat, lng)) = geo::parse_map_link(&maps_url) {
//!     records.geo().set(&org, "leads", &id, Some(GeoPoint::new(lat, lng, Precision::Pin)?)).await?;
//! }
//! ```

use crate::def::PortalDef;
use crate::error::{ApiError, ApiResult};
use crate::http::{AppState, list_query};
use crate::records::{ListQuery, RecordView, Records};
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::get;
use axum::{Json, Router};
use futures::TryStreamExt;
use mongodb::IndexModel;
use mongodb::bson::{Bson, Document, doc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;

/// Mean Earth radius in kilometres.
const EARTH_KM: f64 = 6371.0088;
pub const MIN_RADIUS_KM: f64 = 0.5;
pub const MAX_RADIUS_KM: f64 = 50.0;

/// How exact a point is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Precision {
    /// The exact place (a map pin).
    Pin,
    /// A neighbourhood or locality.
    Area,
    /// Only the city.
    City,
}

impl Precision {
    fn as_str(self) -> &'static str {
        match self {
            Self::Pin => "pin",
            Self::Area => "area",
            Self::City => "city",
        }
    }

    fn parse(s: &str) -> Option<Self> {
        match s {
            "pin" => Some(Self::Pin),
            "area" => Some(Self::Area),
            "city" => Some(Self::City),
            _ => None,
        }
    }
}

/// A point on the map.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct GeoPoint {
    pub lat: f64,
    pub lng: f64,
    pub precision: Precision,
}

impl GeoPoint {
    /// A point; an error for coordinates off the map (or both zero, which is almost always a missing value).
    pub fn new(lat: f64, lng: f64, precision: Precision) -> ApiResult<Self> {
        if !lat.is_finite()
            || !lng.is_finite()
            || !(-90.0..=90.0).contains(&lat)
            || !(-180.0..=180.0).contains(&lng)
            || (lat == 0.0 && lng == 0.0)
        {
            return Err(ApiError::bad_request(
                "Use a latitude from -90 to 90 and a longitude from -180 to 180.",
            ));
        }
        Ok(Self {
            lat,
            lng,
            precision,
        })
    }

    fn bson(self) -> Document {
        doc! { "type": "Point", "coordinates": [self.lng, self.lat] }
    }

    fn from_doc(d: &Document) -> Option<Self> {
        let geo = d.get_document("geo").ok()?;
        let c = geo.get_array("coordinates").ok()?;
        let (lng, lat) = (c.first()?.as_f64()?, c.get(1)?.as_f64()?);
        Some(Self {
            lat,
            lng,
            precision: d
                .get_str("geoPrecision")
                .ok()
                .and_then(Precision::parse)
                .unwrap_or(Precision::Pin),
        })
    }
}

/// Distance on the Earth's surface between two points, in kilometres (haversine).
pub fn distance_km(a: (f64, f64), b: (f64, f64)) -> f64 {
    let (lat1, lat2) = (a.0.to_radians(), b.0.to_radians());
    let dlat = (b.0 - a.0).to_radians();
    let dlng = (b.1 - a.1).to_radians();
    let h = (dlat / 2.0).sin().powi(2) + lat1.cos() * lat2.cos() * (dlng / 2.0).sin().powi(2);
    2.0 * EARTH_KM * h.sqrt().asin()
}

/// The coordinates in a Google Maps (or similar) link: `@lat,lng`, `!3dlat!4dlng`, `q=`, `ll=`, `query=` or
/// `destination=` with `lat,lng`. `None` when it holds none.
pub fn parse_map_link(url: &str) -> Option<(f64, f64)> {
    let pair = |s: &str| -> Option<(f64, f64)> {
        let s = s.replace("%2C", ",").replace("%2c", ",");
        let mut it = s.split(',');
        let lat: f64 = it.next()?.trim().parse().ok()?;
        let lng: f64 = it.next()?.trim().parse().ok()?;
        GeoPoint::new(lat, lng, Precision::Pin)
            .ok()
            .map(|p| (p.lat, p.lng))
    };
    // A place's own pin beats the map's centre (`@`).
    if let Some(i) = url.find("!3d") {
        let rest = &url[i + 3..];
        if let Some(j) = rest.find("!4d") {
            let lat = &rest[..j];
            let lng: String = rest[j + 3..]
                .chars()
                .take_while(|c| c.is_ascii_digit() || *c == '.' || *c == '-')
                .collect();
            if let Some(p) = pair(&format!("{lat},{lng}")) {
                return Some(p);
            }
        }
    }
    if let Some(i) = url.find('@') {
        let rest: String = url[i + 1..]
            .chars()
            .take_while(|c| c.is_ascii_digit() || ".,-".contains(*c))
            .collect();
        if let Some(p) = pair(&rest) {
            return Some(p);
        }
    }
    let query = url.split_once('?').map_or("", |(_, q)| q);
    for part in query.split('&') {
        if let Some((k, v)) = part.split_once('=')
            && ["q", "ll", "query", "destination", "center"].contains(&k)
            && let Some(p) = pair(v)
        {
            return Some(p);
        }
    }
    None
}

/// Checks the located modules at startup.
pub(crate) fn check(def: &PortalDef, modules: &[String]) -> Result<(), String> {
    for m in modules {
        if def.module(m).is_none() {
            return Err(format!("geo: no module {m}"));
        }
    }
    Ok(())
}

pub(crate) async fn ensure_indexes(records: &Records) -> Result<(), mongodb::error::Error> {
    for m in &records.hooks.geo {
        records
            .coll(m)
            .create_index(
                IndexModel::builder()
                    .keys(doc! { "geo": "2dsphere", "orgId": 1 })
                    .build(),
            )
            .await?;
    }
    Ok(())
}

/// A near search.
#[derive(Debug, Clone)]
pub struct NearQuery {
    pub lat: f64,
    pub lng: f64,
    /// 0.5 to 50.
    pub radius_km: f64,
    /// Search, filters, owner, page and page size as for the list.
    pub list: ListQuery,
}

/// One record found near a point.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Near {
    #[serde(flatten)]
    pub record: RecordView,
    pub distance_km: f64,
    pub geo: GeoPoint,
}

/// Map points of a portal's records: `records.geo()`.
pub struct Geo<'a> {
    records: &'a Records,
}

impl Records {
    /// Map points of located modules (`Extension::geo_modules`).
    pub fn geo(&self) -> Geo<'_> {
        Geo { records: self }
    }
}

impl Geo<'_> {
    fn located(&self, module: &str) -> ApiResult<()> {
        self.records.module(module)?;
        if self.records.hooks.located(module) {
            Ok(())
        } else {
            Err(ApiError::not_found("This module has no map points."))
        }
    }

    /// Puts (or with `None` removes) a record's point. False when the record does not exist.
    pub async fn set(
        &self,
        org: &str,
        module: &str,
        id: &str,
        point: Option<GeoPoint>,
    ) -> ApiResult<bool> {
        self.located(module)?;
        let update = match point {
            Some(p) => {
                doc! { "$set": { "geo": p.bson(), "geoPrecision": p.precision.as_str() } }
            }
            None => doc! { "$unset": { "geo": "", "geoPrecision": "" } },
        };
        let res = self
            .records
            .coll(module)
            .update_one(doc! { "_id": id, "orgId": org }, update)
            .await?;
        Ok(res.matched_count > 0)
    }

    /// A record's point.
    pub async fn get(&self, org: &str, module: &str, id: &str) -> ApiResult<Option<GeoPoint>> {
        self.located(module)?;
        let d = self
            .records
            .coll(module)
            .find_one(doc! { "_id": id, "orgId": org })
            .projection(doc! { "geo": 1, "geoPrecision": 1 })
            .await?;
        Ok(d.as_ref().and_then(GeoPoint::from_doc))
    }

    /// Records within `q.radius_km` of the point, nearest first: `(items, total, unlocated)`; `unlocated` counts
    /// the records matching the same search that have no point.
    pub async fn near(
        &self,
        org: &str,
        module_id: &str,
        q: &NearQuery,
    ) -> ApiResult<(Vec<Near>, u64, u64)> {
        self.located(module_id)?;
        let module = self.records.module(module_id)?;
        let center = GeoPoint::new(q.lat, q.lng, Precision::Pin)?;
        if !(MIN_RADIUS_KM..=MAX_RADIUS_KM).contains(&q.radius_km) {
            return Err(ApiError::bad_request("radiusKm must be from 0.5 to 50."));
        }
        let filter = Records::list_filter(module, org, &q.list)?;
        let page = q.list.page.clamp(1, 10_000);
        let size = q.list.page_size.clamp(1, 100);
        #[allow(clippy::cast_possible_wrap)]
        let skip = ((page - 1) as i64) * size;
        let pipeline = vec![
            doc! { "$geoNear": {
                "near": center.bson(),
                "distanceField": "_distance",
                "maxDistance": q.radius_km * 1000.0,
                "spherical": true,
                "key": "geo",
                "query": filter.clone(),
            } },
            doc! { "$facet": {
                "items": [{ "$skip": skip }, { "$limit": size }],
                "total": [{ "$count": "n" }],
            } },
        ];
        let out: Vec<Document> = self
            .records
            .coll(module_id)
            .aggregate(pipeline)
            .await?
            .try_collect()
            .await?;
        let facet = out.into_iter().next().unwrap_or_default();
        let rows: Vec<Document> = facet
            .get_array("items")
            .map(|a| a.iter().filter_map(|b| b.as_document().cloned()).collect())
            .unwrap_or_default();
        #[allow(clippy::cast_sign_loss)]
        let total = facet
            .get_array("total")
            .ok()
            .and_then(|a| a.first())
            .and_then(Bson::as_document)
            .and_then(|d| {
                d.get_i32("n")
                    .ok()
                    .map(i64::from)
                    .or_else(|| d.get_i64("n").ok())
            })
            .unwrap_or(0) as u64;
        let mut views: Vec<RecordView> = rows.iter().map(RecordView::from_doc).collect();
        self.records.with_refs(org, module, &mut views).await?;
        let items = rows
            .iter()
            .zip(views)
            .filter_map(|(d, record)| {
                Some(Near {
                    distance_km: (d.get_f64("_distance").unwrap_or(0.0) / 10.0).round() / 100.0,
                    geo: GeoPoint::from_doc(d)?,
                    record,
                })
            })
            .collect();
        let mut missing = filter;
        missing.insert("geo", Bson::Null);
        let unlocated = self
            .records
            .coll(module_id)
            .count_documents(missing)
            .await?;
        Ok((items, total, unlocated))
    }
}

// HTTP routes

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/m/{module}/near", get(near))
        .route(
            "/o/{org}/m/{module}/{id}/geo",
            get(read_point).put(put_point).delete(delete_point),
        )
}

fn number(q: &HashMap<String, String>, key: &str) -> ApiResult<f64> {
    q.get(key)
        .and_then(|v| v.parse::<f64>().ok())
        .ok_or_else(|| ApiError::bad_request(format!("{key} must be a number.")))
}

async fn near(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, module)): Path<(String, String)>,
    Query(q): Query<HashMap<String, String>>,
) -> ApiResult<Json<Value>> {
    let (_, _, owner) = s.scoped(&headers, &org, &module).await?;
    let mut list = list_query(&q)?;
    list.owner = owner;
    let query = NearQuery {
        lat: number(&q, "lat")?,
        lng: number(&q, "lng")?,
        radius_km: q
            .get("radiusKm")
            .map_or(Ok(5.0), |_| number(&q, "radiusKm"))?,
        list,
    };
    let (items, total, unlocated) = s.records.geo().near(&org, &module, &query).await?;
    Ok(Json(json!({
        "items": items, "total": total, "page": query.list.page.clamp(1, 10_000),
        "pageSize": query.list.page_size, "unlocated": unlocated,
    })))
}

/// The record, if the viewer may see it (404 otherwise).
async fn seen(
    s: &AppState,
    headers: &HeaderMap,
    org: &str,
    module: &str,
    id: &str,
) -> ApiResult<()> {
    let (_, _, owner) = s.scoped(headers, org, module).await?;
    let m = s.records.module(module)?;
    s.records
        .get(org, module, id)
        .await?
        .filter(|r| r.deleted_at.is_none() && Records::owns(m, owner.as_deref(), r))
        .map(|_| ())
        .ok_or_else(|| ApiError::not_found("This record does not exist."))
}

async fn read_point(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, module, id)): Path<(String, String, String)>,
) -> ApiResult<Json<Value>> {
    seen(&s, &headers, &org, &module, &id).await?;
    Ok(Json(
        json!({ "geo": s.records.geo().get(&org, &module, &id).await? }),
    ))
}

#[derive(Deserialize)]
struct PointBody {
    lat: f64,
    lng: f64,
    #[serde(default = "pin")]
    precision: Precision,
}

fn pin() -> Precision {
    Precision::Pin
}

async fn put_point(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, module, id)): Path<(String, String, String)>,
    Json(b): Json<PointBody>,
) -> ApiResult<Json<Value>> {
    seen(&s, &headers, &org, &module, &id).await?;
    let p = GeoPoint::new(b.lat, b.lng, b.precision)?;
    s.records.geo().set(&org, &module, &id, Some(p)).await?;
    Ok(Json(json!({ "geo": p })))
}

async fn delete_point(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, module, id)): Path<(String, String, String)>,
) -> ApiResult<StatusCode> {
    seen(&s, &headers, &org, &module, &id).await?;
    s.records.geo().set(&org, &module, &id, None).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn measures_distances() {
        // Lucknow (Hazratganj) to Lucknow airport: about 13 km.
        let d = distance_km((26.8500, 80.9462), (26.7606, 80.8893));
        assert!((d - 11.4).abs() < 1.0, "{d}");
        assert!(distance_km((10.0, 10.0), (10.0, 10.0)).abs() < 1e-9);
    }

    #[test]
    fn reads_map_links() {
        assert_eq!(
            parse_map_link(
                "https://www.google.com/maps/place/Cafe/@26.8467,80.9462,17z/data=!3d26.8470!4d80.9470"
            ),
            Some((26.847, 80.947))
        );
        assert_eq!(
            parse_map_link("https://www.google.com/maps/@26.8467,80.9462,15z"),
            Some((26.8467, 80.9462))
        );
        assert_eq!(
            parse_map_link("https://maps.google.com/?q=26.85%2C80.95"),
            Some((26.85, 80.95))
        );
        assert_eq!(
            parse_map_link("https://www.google.com/maps/search/?api=1&query=26.8,80.9"),
            Some((26.8, 80.9))
        );
        assert_eq!(parse_map_link("https://maps.app.goo.gl/abc"), None);
        assert_eq!(parse_map_link("https://x.io/?q=cafe"), None);
    }

    #[test]
    fn checks_points() {
        assert!(GeoPoint::new(91.0, 0.5, Precision::Pin).is_err());
        assert!(GeoPoint::new(0.0, 0.0, Precision::Pin).is_err());
        assert!(GeoPoint::new(f64::NAN, 1.0, Precision::Pin).is_err());
        let p = GeoPoint::new(26.8, 80.9, Precision::City).unwrap();
        let mut d = Document::new();
        d.insert("geo", p.bson());
        d.insert("geoPrecision", "city");
        assert_eq!(GeoPoint::from_doc(&d), Some(p));
    }
}
