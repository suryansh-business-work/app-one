//! The MCP tools for payment gateways. Money is moved in Finance (its tools `send_to_gateway` and `refund_payment`);
//! here a gateway is only asked.

use crate::routes::opened;
use crate::{Integrations, gateway, payments, store};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::mcp::schemars::JsonSchema;
use portal_engine::mcp::{McpTool, ToolCall};
use serde::Deserialize;
use serde_json::json;
use std::sync::Arc;

#[derive(Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
struct PaymentArgs {
    /// The gateway connection's id, from `list_connections`.
    connection: String,
    /// The gateway's own id of the payment, like "pay_…" or "pi_…".
    payment: String,
}

#[derive(Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
struct SettledArgs {
    /// The gateway connection's id, from `list_connections`.
    connection: String,
    /// How many days back, 1 to 90; 7 when left out.
    #[serde(default)]
    days: Option<i64>,
}

async fn open(ext: &Integrations, call: &ToolCall, id: &str) -> ApiResult<store::Conn> {
    let (_, conn) = opened(ext, &call.state, &call.org, id).await?;
    if gateway::of(&conn.provider.id).is_none() || conn.provider.slot() != "payments" {
        return Err(ApiError::bad_request(
            "This is not a payment gateway connection.",
        ));
    }
    Ok(conn)
}

pub fn tools(ext: &Arc<Integrations>) -> Vec<McpTool> {
    let (asking, reading) = (ext.clone(), ext.clone());
    vec![
        McpTool::read(
            "get_gateway_payment",
            "What a payment gateway says about one payment now: captured, authorised, failed or not finished, with its \
             fee and tax. `payment` is null when it does not know it. Amounts are in the smallest unit (paise, cents).",
            move |call: ToolCall, a: PaymentArgs| {
                let ext = asking.clone();
                async move {
                    let conn = open(&ext, &call, &a.connection).await?;
                    let found =
                        payments::look_at(&ext, &call.state.records, &conn, a.payment.trim()).await;
                    let found = found.map_err(ApiError::bad_request)?;
                    Ok(json!({ "payment": found }))
                }
            },
        ),
        McpTool::write(
            "read_gateway_settlements",
            "Reads now what a payment gateway paid to the bank in the last days and tells Finance what is new. It \
             happens every day anyway.",
            move |call: ToolCall, a: SettledArgs| {
                let ext = reading.clone();
                async move {
                    let conn = open(&ext, &call, &a.connection).await?;
                    let days = a.days.unwrap_or(7).clamp(1, 90);
                    let new =
                        payments::read_settlements(&ext, &call.state.records, &conn, days).await;
                    Ok(json!({ "new": new.map_err(ApiError::bad_request)? }))
                }
            },
        ),
    ]
}
