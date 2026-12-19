//! The MCP tools for parcels. Booking one is not here: the portal that holds the order asks for it.

use crate::Integrations;
use crate::shipping::{self, Act};
use portal_engine::error::ApiError;
use portal_engine::mcp::schemars::JsonSchema;
use portal_engine::mcp::{McpTool, ToolCall};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::sync::Arc;

#[derive(Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
struct RateArgs {
    /// The courier connection's id, from `list_connections`.
    connection: String,
    /// The postcode it goes to.
    to_postcode: String,
    /// The postcode it starts from; empty for the connection's pickup address.
    #[serde(default)]
    from_postcode: String,
    weight_kg: f64,
    /// Length, width and height in centimetres; 10 each when left out.
    #[serde(default)]
    size_cm: Option<[f64; 3]>,
    /// What the courier collects at the door; left out when the parcel is paid.
    #[serde(default)]
    cod: Option<f64>,
}

#[derive(Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
struct ParcelArgs {
    /// The parcel's id, from the records of the module `shipments`.
    parcel: String,
}

pub fn tools(ext: &Arc<Integrations>) -> Vec<McpTool> {
    let e = ext.clone();
    let on = |name: &'static str, about: &'static str, todo: Act| {
        let ext = ext.clone();
        McpTool::write(name, about, move |call: ToolCall, a: ParcelArgs| {
            let (ext, todo) = (ext.clone(), todo.clone());
            async move { shipping::act_on(&ext, &call.state.records, &call.org, &a.parcel, todo).await }
        })
    };
    vec![
        McpTool::read(
            "get_shipping_rates",
            "What carriers ask for a parcel and how many days they take, from a courier connection. Nothing is booked.",
            move |call: ToolCall, a: RateArgs| {
                let ext = e.clone();
                async move {
                    let conn =
                        shipping::courier(&ext, &call.state, &call.org, &a.connection).await?;
                    let [length, width, height] = a.size_cm.unwrap_or([10.0; 3]);
                    let v: Map<String, Value> = [
                        ("toPostcode", json!(a.to_postcode)),
                        ("fromPostcode", json!(a.from_postcode)),
                        ("weightKg", json!(a.weight_kg)),
                        ("lengthCm", json!(length)),
                        ("widthCm", json!(width)),
                        ("heightCm", json!(height)),
                        ("cod", json!(a.cod)),
                    ]
                    .into_iter()
                    .map(|(k, v)| (k.to_owned(), v))
                    .collect();
                    shipping::rates(&ext, &call.state.records, &conn, &v)
                        .await
                        .map_err(ApiError::bad_request)
                }
            },
        ),
        on(
            "track_shipment",
            "Ask the courier where a booked parcel is now. The parcel's record and the portal that asked for it are \
             brought up to date. It happens every few hours anyway.",
            Act::Track,
        ),
        on(
            "get_shipping_label",
            "Ask the courier for the label of a booked parcel again.",
            Act::Label,
        ),
        on(
            "cancel_shipment",
            "Call a booked parcel back before the courier has it.",
            Act::Cancel,
        )
        .confirmed(),
    ]
}
