//! Where someone works, and which holidays are kept there.

use serde_json::{Map, Value};

/// The country (a code of the organization's list), state or region, and city; "" is not set.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Place {
    pub country: String,
    pub region: String,
    pub city: String,
}

/// A holiday's day and the places that keep it.
#[derive(Debug, Clone, Default)]
pub struct Holiday {
    pub date: String,
    countries: Vec<String>,
    except: Vec<String>,
    regions: Vec<String>,
    cities: Vec<String>,
}

impl Holiday {
    pub fn from(v: &Map<String, Value>) -> Self {
        let list = |key: &str| -> Vec<String> {
            let all = v.get(key).and_then(Value::as_array);
            let names = all.into_iter().flatten().filter_map(Value::as_str);
            names.map(|n| n.trim().to_lowercase()).collect()
        };
        Self {
            date: v
                .get("date")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned(),
            countries: list("countries"),
            except: list("exceptCountries"),
            regions: list("regions"),
            cities: list("cities"),
        }
    }

    /// A holiday without countries is the whole company's, except in the countries left out. One with countries is
    /// kept there: everywhere, or only in the regions and cities it names.
    pub fn kept_at(&self, at: &Place) -> bool {
        let named = |list: &[String], name: &str| {
            !name.is_empty() && list.iter().any(|x| *x == name.trim().to_lowercase())
        };
        let country = self.countries.is_empty() || named(&self.countries, &at.country);
        let local = self.regions.is_empty() && self.cities.is_empty()
            || named(&self.regions, &at.region)
            || named(&self.cities, &at.city);
        country && local && !named(&self.except, &at.country)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn at(country: &str, region: &str, city: &str) -> Place {
        Place {
            country: country.into(),
            region: region.into(),
            city: city.into(),
        }
    }

    fn kept(values: Value, place: &Place) -> bool {
        Holiday::from(values.as_object().unwrap()).kept_at(place)
    }

    #[test]
    fn a_holiday_is_kept_where_it_says() {
        let pune = at("in", "Maharashtra", "Pune");
        let nowhere = Place::default();
        let all = json!({ "date": "2026-01-01" });
        assert!(kept(all.clone(), &pune) && kept(all, &nowhere));
        let not_there = json!({ "exceptCountries": ["in"] });
        assert!(!kept(not_there.clone(), &pune) && kept(not_there, &at("de", "", "")));
        let country = json!({ "countries": ["in", "np"] });
        assert!(kept(country.clone(), &pune));
        assert!(!kept(country.clone(), &at("de", "", "")) && !kept(country, &nowhere));
        let local =
            json!({ "countries": ["in"], "regions": ["maharashtra "], "cities": ["Jaipur"] });
        assert!(kept(local.clone(), &pune));
        assert!(kept(local.clone(), &at("in", "", "jaipur")));
        assert!(!kept(local, &at("in", "Kerala", "Kochi")));
    }
}
