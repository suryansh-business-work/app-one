//! More map providers: MapTiler, HERE and TomTom. Each draws raster tiles in the same Leaflet view as OpenStreetMap,
//! with the provider's required credit line. The map key reaches the browser, so restrict it to your domains in the
//! provider's console. Google Maps, Leaflet and Mapbox live in `adapters.rs`.

use crate::http::{Ctx, json_or_error};
use crate::oauth::value_str;
use crate::store::Conn;
use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, utf8_percent_encode};
use serde_json::{Value, json};

pub fn supported(id: &str) -> bool {
    matches!(id, "maptiler" | "here" | "tomtom")
}

fn style(conn: &Conn, default: &str) -> String {
    let s = conn.cfg("style");
    if s.is_empty() { default.to_owned() } else { s }
}

/// Everything but RFC 3986 unreserved characters, so style names like streets-v4 stay readable.
const UNRESERVED: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'.')
    .remove(b'_')
    .remove(b'~');

fn enc(s: &str) -> String {
    utf8_percent_encode(s, UNRESERVED).to_string()
}

/// The Leaflet tile template and credit line for a provider, or None for providers drawn elsewhere.
pub fn tiles(id: &str, key: &str, style: &str, year: &str) -> Option<(String, String)> {
    let (key, style) = (enc(key), enc(style));
    Some(match id {
        "maptiler" => (
            format!("https://api.maptiler.com/maps/{style}/256/{{z}}/{{x}}/{{y}}.png?key={key}"),
            "© MapTiler © OpenStreetMap contributors".to_owned(),
        ),
        "here" => (
            format!(
                "https://maps.hereapi.com/v3/base/mc/{{z}}/{{x}}/{{y}}/png?size=256&style={style}&apiKey={key}"
            ),
            format!("© {year} HERE"),
        ),
        "tomtom" => (
            format!(
                "https://api.tomtom.com/maps/orbis/display/raster/tile/{{z}}/{{x}}/{{y}}?apiVersion=2&key={key}&style={style}&tileSize=256"
            ),
            "© TomTom © OpenStreetMap contributors".to_owned(),
        ),
        _ => return None,
    })
}

fn default_style(id: &str) -> &'static str {
    match id {
        "here" => "explore.day",
        "tomtom" => "street-light",
        _ => "streets-v4",
    }
}

/// What the browser needs to draw the map.
pub fn browser_config(conn: &Conn) -> Option<Value> {
    let id = conn.provider.id.as_str();
    let year: String = mongodb::bson::DateTime::now()
        .try_to_rfc3339_string()
        .unwrap_or_default()
        .chars()
        .take(4)
        .collect();
    let (url, credit) = tiles(
        id,
        &conn.cfg("api_key"),
        &style(conn, default_style(id)),
        &year,
    )?;
    Some(json!({ "kind": "leaflet", "tileUrl": url, "attribution": credit }))
}

/// Geocode one well-known place with the key: proof that it works for this server.
pub async fn test(ctx: &Ctx, conn: &mut Conn) -> Result<String, String> {
    let key = conn.cfg("api_key");
    let id = conn.provider.id.as_str();
    let (who, req) = match id {
        "maptiler" => (
            "MapTiler",
            ctx.http
                .get(ctx.url("https://api.maptiler.com/geocoding/New%20Delhi.json"))
                .query(&[("key", key.as_str()), ("limit", "1")]),
        ),
        "here" => (
            "HERE",
            ctx.http
                .get(ctx.url("https://geocode.search.hereapi.com/v1/geocode"))
                .query(&[("q", "New Delhi"), ("limit", "1"), ("apiKey", key.as_str())]),
        ),
        "tomtom" => (
            "TomTom",
            ctx.http
                .get(ctx.url("https://api.tomtom.com/maps/orbis/places/geocode"))
                .query(&[("query", "New Delhi"), ("maxResults", "1")])
                .header("TomTom-Api-Key", key.as_str())
                .header("TomTom-Api-Version", "2"),
        ),
        other => return Err(format!("{other} is not a map provider here.")),
    };
    let body = json_or_error(
        req.header("Referer", "https://integrations.dashapp.cloud/")
            .send()
            .await
            .map_err(|e| e.to_string())?,
    )
    .await
    .map_err(|e| {
        if e.starts_with("401") || e.starts_with("403") {
            format!(
                "{who} refused the key ({e}). Check it is active and that its allowed domains include \
                 *.dashapp.cloud."
            )
        } else {
            format!("{who}: {e}")
        }
    })?;
    let place = [
        &body["features"][0]["place_name"],
        &body["items"][0]["title"],
        &body["results"][0]["address"]["freeformAddress"],
        &body["features"][0]["properties"]["address"]["formattedAddress"],
    ]
    .into_iter()
    .map(value_str)
    .find(|s| !s.is_empty());
    conn.account.insert("name".into(), json!(who));
    Ok(match place {
        Some(p) => format!("The key works: address search found {p}."),
        None => "The key works.".to_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_tile_templates_with_credit() {
        let (url, credit) = tiles("maptiler", "k&1", "streets-v4", "2026").unwrap();
        assert_eq!(
            url,
            "https://api.maptiler.com/maps/streets-v4/256/{z}/{x}/{y}.png?key=k%261"
        );
        assert!(credit.contains("MapTiler") && credit.contains("OpenStreetMap"));
        let (url, credit) = tiles("here", "abc", "explore.day", "2026").unwrap();
        assert!(url.starts_with("https://maps.hereapi.com/v3/base/mc/{z}/{x}/{y}/png?"));
        assert!(url.ends_with("&apiKey=abc"));
        assert_eq!(credit, "© 2026 HERE");
        let (url, _) = tiles("tomtom", "abc", "street-dark", "2026").unwrap();
        assert!(url.contains("apiVersion=2") && url.contains("style=street-dark"));
        assert!(tiles("leaflet", "", "", "").is_none());
        assert_eq!(default_style("here"), "explore.day");
        assert!(supported("tomtom") && !supported("mapbox"));
    }
}
