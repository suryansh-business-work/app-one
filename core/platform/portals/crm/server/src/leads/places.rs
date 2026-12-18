//! Where leads sit on the map (Duncit `leadGeo.place`): a lead's own map-link pin, else its area's centre, else its
//! city's, read from the organization's location list (Duncit's admin Location list: cities, each with its areas).
//! Until an admin edits the list, one that works in rupees has the main Indian cities (no areas). Also the centre of a "Nearby leads"
//! search around a picked city and area.

use portal_engine::geo::{self, GeoPoint, Precision};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Leads placed in one go (Duncit `PLACE_BATCH`): the nearby search places this many not-yet-placed leads first, and
/// the "Locate leads" job works through every lead this many at a time.
pub const PLACE_BATCH: usize = 1000;
/// The most cities a location list holds, and areas a city holds.
pub const MAX_CITIES: usize = 500;
pub const MAX_AREAS: usize = 300;
const NAME_MAX: usize = 80;

/// An area (neighbourhood, locality) of a city, with its centre.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, schemars::JsonSchema)]
pub struct Area {
    pub name: String,
    pub lat: f64,
    pub lng: f64,
}

/// A city of the location list, with its centre and areas.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, schemars::JsonSchema)]
pub struct Location {
    pub name: String,
    pub lat: f64,
    pub lng: f64,
    #[serde(default)]
    pub areas: Vec<Area>,
}

/// The list an organization starts with: the main Indian cities, no areas.
pub fn defaults() -> Vec<Location> {
    CITIES
        .iter()
        .map(|(name, lat, lng)| Location {
            name: (*name).to_owned(),
            lat: *lat,
            lng: *lng,
            areas: Vec::new(),
        })
        .collect()
}

fn canonical(name: &str) -> String {
    let wanted = name.trim().to_lowercase();
    ALIASES
        .iter()
        .find(|(a, _)| *a == wanted)
        .map_or(wanted, |(_, c)| c.to_lowercase())
}

/// The city of the list with this name (any case, common old names too).
pub fn find_city<'a>(list: &'a [Location], name: &str) -> Option<&'a Location> {
    if name.trim().is_empty() {
        return None;
    }
    let wanted = canonical(name);
    list.iter().find(|l| canonical(&l.name) == wanted)
}

/// Duncit `cityAreaPoint`: the centre of a city, or of one of its areas when an area is named and known.
pub fn city_area_point(list: &[Location], city: &str, area: Option<&str>) -> Option<(f64, f64)> {
    let c = find_city(list, city)?;
    if let Some(a) = area.map(str::trim).filter(|a| !a.is_empty()) {
        return c
            .areas
            .iter()
            .find(|x| x.name.trim().eq_ignore_ascii_case(a))
            .map(|x| (x.lat, x.lng));
    }
    Some((c.lat, c.lng))
}

/// Where a lead is (Duncit `leadPlace`): its map-link pin, else its area's centre, else its city's. An area that
/// is not on the list, or sits on the city's own point, is reported as the city, so the table never claims more
/// precision than it has.
pub fn place_of(list: &[Location], map_link: &str, city: &str, area: &str) -> Option<GeoPoint> {
    if let Some((lat, lng)) = geo::parse_map_link(map_link) {
        return GeoPoint::new(lat, lng, Precision::Pin).ok();
    }
    let centre = city_area_point(list, city, None);
    if !area.trim().is_empty()
        && let Some(p) = city_area_point(list, city, Some(area))
        && Some(p) != centre
    {
        return GeoPoint::new(p.0, p.1, Precision::Area).ok();
    }
    centre.and_then(|(lat, lng)| GeoPoint::new(lat, lng, Precision::City).ok())
}

/// The fingerprint of what places a lead: when it changes the lead is placed again.
pub fn place_key(map_link: &str, city: &str, area: &str) -> String {
    format!(
        "{}|{}|{}",
        map_link.trim(),
        city.trim().to_lowercase(),
        area.trim().to_lowercase()
    )
}

fn point_ok(lat: f64, lng: f64) -> bool {
    lat.is_finite()
        && lng.is_finite()
        && (-90.0..=90.0).contains(&lat)
        && (-180.0..=180.0).contains(&lng)
}

/// Checks and tidies a location list: names required (at most 80 characters) and unique, points on the map.
/// Errors are keyed `cities.<i>.name`, `cities.<i>.areas.<j>.lat`, ….
pub fn validate(list: &[Location]) -> Result<Vec<Location>, BTreeMap<String, String>> {
    let mut errors = BTreeMap::new();
    if list.len() > MAX_CITIES {
        errors.insert(
            "cities".into(),
            format!("Keep the list to {MAX_CITIES} cities"),
        );
    }
    let mut seen = Vec::new();
    let mut out = Vec::with_capacity(list.len());
    for (i, c) in list.iter().enumerate() {
        let name = c.name.split_whitespace().collect::<Vec<_>>().join(" ");
        if name.is_empty() {
            errors.insert(format!("cities.{i}.name"), "City name is required".into());
        } else if name.chars().count() > NAME_MAX {
            errors.insert(format!("cities.{i}.name"), "City name is too long".into());
        } else if seen.contains(&canonical(&name)) {
            errors.insert(
                format!("cities.{i}.name"),
                "This city is already on the list".into(),
            );
        }
        seen.push(canonical(&name));
        if !point_ok(c.lat, c.lng) {
            errors.insert(
                format!("cities.{i}.lat"),
                "Enter a latitude from -90 to 90 and a longitude from -180 to 180".into(),
            );
        }
        if c.areas.len() > MAX_AREAS {
            errors.insert(
                format!("cities.{i}.areas"),
                format!("Keep a city to {MAX_AREAS} areas"),
            );
        }
        let mut area_names: Vec<String> = Vec::new();
        let mut areas = Vec::with_capacity(c.areas.len());
        for (j, a) in c.areas.iter().enumerate() {
            let an = a.name.split_whitespace().collect::<Vec<_>>().join(" ");
            let key = format!("cities.{i}.areas.{j}");
            if an.is_empty() {
                errors.insert(format!("{key}.name"), "Area name is required".into());
            } else if an.chars().count() > NAME_MAX {
                errors.insert(format!("{key}.name"), "Area name is too long".into());
            } else if area_names.contains(&an.to_lowercase()) {
                errors.insert(
                    format!("{key}.name"),
                    "This area is already in the city".into(),
                );
            }
            area_names.push(an.to_lowercase());
            if !point_ok(a.lat, a.lng) {
                errors.insert(
                    format!("{key}.lat"),
                    "Enter a latitude from -90 to 90 and a longitude from -180 to 180".into(),
                );
            }
            areas.push(Area {
                name: an,
                lat: a.lat,
                lng: a.lng,
            });
        }
        out.push(Location {
            name,
            lat: c.lat,
            lng: c.lng,
            areas,
        });
    }
    if errors.is_empty() {
        Ok(out)
    } else {
        Err(errors)
    }
}

/// `(name, lat, lng)`.
pub const CITIES: [(&str, f64, f64); 40] = [
    ("Agra", 27.1767, 78.0081),
    ("Ahmedabad", 23.0225, 72.5714),
    ("Amritsar", 31.634, 74.8723),
    ("Bengaluru", 12.9716, 77.5946),
    ("Bhopal", 23.2599, 77.4126),
    ("Bhubaneswar", 20.2961, 85.8245),
    ("Chandigarh", 30.7333, 76.7794),
    ("Chennai", 13.0827, 80.2707),
    ("Coimbatore", 11.0168, 76.9558),
    ("Dehradun", 30.3165, 78.0322),
    ("Delhi", 28.6139, 77.209),
    ("Goa", 15.2993, 74.124),
    ("Gurugram", 28.4595, 77.0266),
    ("Guwahati", 26.1445, 91.7362),
    ("Hyderabad", 17.385, 78.4867),
    ("Indore", 22.7196, 75.8577),
    ("Jaipur", 26.9124, 75.7873),
    ("Jodhpur", 26.2389, 73.0243),
    ("Kanpur", 26.4499, 80.3319),
    ("Kochi", 9.9312, 76.2673),
    ("Kolkata", 22.5726, 88.3639),
    ("Kozhikode", 11.2588, 75.7804),
    ("Lucknow", 26.8467, 80.9462),
    ("Ludhiana", 30.901, 75.8573),
    ("Madurai", 9.9252, 78.1198),
    ("Mangaluru", 12.9141, 74.856),
    ("Mumbai", 19.076, 72.8777),
    ("Mysuru", 12.2958, 76.6394),
    ("Nagpur", 21.1458, 79.0882),
    ("Nashik", 19.9975, 73.7898),
    ("Noida", 28.5355, 77.391),
    ("Patna", 25.5941, 85.1376),
    ("Pune", 18.5204, 73.8567),
    ("Raipur", 21.2514, 81.6296),
    ("Ranchi", 23.3441, 85.3096),
    ("Surat", 21.1702, 72.8311),
    ("Thiruvananthapuram", 8.5241, 76.9366),
    ("Vadodara", 22.3072, 73.1812),
    ("Varanasi", 25.3176, 82.9739),
    ("Visakhapatnam", 17.6868, 83.2185),
];

const ALIASES: [(&str, &str); 8] = [
    ("bangalore", "Bengaluru"),
    ("bombay", "Mumbai"),
    ("new delhi", "Delhi"),
    ("gurgaon", "Gurugram"),
    ("calcutta", "Kolkata"),
    ("madras", "Chennai"),
    ("mysore", "Mysuru"),
    ("trivandrum", "Thiruvananthapuram"),
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn places_by_pin_then_area_then_city() {
        let mut list = defaults();
        let lucknow = list.iter_mut().find(|c| c.name == "Lucknow").unwrap();
        lucknow.areas.push(Area {
            name: "Gomti Nagar".into(),
            lat: 26.85,
            lng: 81.0,
        });
        lucknow.areas.push(Area {
            name: "Centre".into(),
            lat: 26.8467,
            lng: 80.9462,
        });
        let pin = place_of(
            &list,
            "https://www.google.com/maps/@18.5204,73.8567,15z",
            "Lucknow",
            "Gomti Nagar",
        )
        .unwrap();
        assert_eq!(pin.precision, Precision::Pin);
        let area = place_of(&list, "", "lucknow", "gomti nagar").unwrap();
        assert_eq!((area.precision, area.lat), (Precision::Area, 26.85));
        // An unknown area, or one on the city's own point, falls back to the city.
        assert_eq!(
            place_of(&list, "", "Lucknow", "Nowhere").unwrap().precision,
            Precision::City
        );
        assert_eq!(
            place_of(&list, "", "Lucknow", "Centre").unwrap().precision,
            Precision::City
        );
        assert!(place_of(&list, "", "Atlantis", "").is_none());
        assert_eq!(
            city_area_point(&list, "Bangalore", None),
            Some((12.9716, 77.5946))
        );
        assert_ne!(place_key("", "Pune", ""), place_key("", "Pune", "Baner"));
    }

    #[test]
    fn location_lists_are_checked() {
        let bad = vec![
            Location {
                name: " ".into(),
                lat: 1.0,
                lng: 1.0,
                areas: vec![],
            },
            Location {
                name: "Pune".into(),
                lat: 100.0,
                lng: 1.0,
                areas: vec![
                    Area {
                        name: "Baner".into(),
                        lat: 1.0,
                        lng: 1.0,
                    },
                    Area {
                        name: "baner".into(),
                        lat: 1.0,
                        lng: 1.0,
                    },
                ],
            },
            Location {
                name: "pune".into(),
                lat: 1.0,
                lng: 1.0,
                areas: vec![],
            },
        ];
        let e = validate(&bad).unwrap_err();
        assert_eq!(e["cities.0.name"], "City name is required");
        assert!(e.contains_key("cities.1.lat"));
        assert_eq!(
            e["cities.1.areas.1.name"],
            "This area is already in the city"
        );
        assert_eq!(e["cities.2.name"], "This city is already on the list");
        let ok = validate(&[Location {
            name: "  New   Town ".into(),
            lat: 1.0,
            lng: 2.0,
            areas: vec![],
        }])
        .unwrap();
        assert_eq!(ok[0].name, "New Town");
    }
}
