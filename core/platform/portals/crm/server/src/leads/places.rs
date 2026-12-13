//! City centres for placing leads on the map without a map link (precision `city`) and for "Nearby leads" around a
//! picked city. Duncit reads them from its admin location list; dashapp ships the main Indian cities.

use portal_engine::geo::{self, GeoPoint, Precision};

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

/// The centre of a known city (any case, common old names too).
pub fn city(name: &str) -> Option<(&'static str, f64, f64)> {
    let wanted = name.trim().to_lowercase();
    if wanted.is_empty() {
        return None;
    }
    let canonical = ALIASES
        .iter()
        .find(|(a, _)| *a == wanted)
        .map_or(wanted.clone(), |(_, c)| c.to_lowercase());
    CITIES
        .iter()
        .find(|(n, _, _)| n.to_lowercase() == canonical)
        .copied()
}

/// Where a lead sits: its map link (pin) when it has one, else its city's centre; None when neither is known.
pub fn point_for(map_link: &str, city_name: &str) -> Option<GeoPoint> {
    if let Some((lat, lng)) = geo::parse_map_link(map_link) {
        return GeoPoint::new(lat, lng, Precision::Pin).ok();
    }
    city(city_name).and_then(|(_, lat, lng)| GeoPoint::new(lat, lng, Precision::City).ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_cities_and_points() {
        assert_eq!(city(" pune ").map(|c| c.0), Some("Pune"));
        assert_eq!(city("Bangalore").map(|c| c.0), Some("Bengaluru"));
        assert!(city("Atlantis").is_none() && city("").is_none());
        let p = point_for("", "Mumbai").unwrap();
        assert_eq!(p.precision, Precision::City);
        let pin = point_for("https://www.google.com/maps/@18.5204,73.8567,15z", "Mumbai").unwrap();
        assert_eq!(pin.precision, Precision::Pin);
        assert!(point_for("", "").is_none());
    }
}
