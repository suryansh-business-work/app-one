//! The Ecomm portal (ecomm.dashapp.cloud): the online shop of an organization. The definition (`../portal.json`) holds
//! the records; categories, brands, tax rates and shipping rates are edited through the engine's API with the rules of
//! [`guard`]. Products, stock, orders, returns, customers, reviews and points change only through this crate's own
//! routes and tools, in transactions: what an order costs is worked out here in whole minor units, and two orders
//! cannot sell the same last piece.

mod ai;
mod customers;
mod dashboard;
mod guard;
mod links;
mod mcp;
mod money;
mod orders;
mod pricing;
mod products;
mod returns;
mod reviews;
mod routes;
mod settings;
mod stock;
#[cfg(test)]
mod tests;
mod tx;
mod util;

use mongodb::IndexModel;
use mongodb::bson::{Bson, Document, doc};
use mongodb::options::IndexOptions;
use portal_engine::ai::PromptDef;
use portal_engine::error::ApiResult;
use portal_engine::extension::{BoxFuture, Draft, Extension};
use portal_engine::mcp::McpTool;
use portal_engine::records::Records;
use std::process::ExitCode;
use std::sync::Arc;

pub struct Ecomm;

/// What no two live records of an organization may share, also when they are written at the same moment.
async fn indexes(records: &Records) -> Result<(), mongodb::error::Error> {
    let unique = |key: &str, only: Document| {
        IndexModel::builder()
            .keys(doc! { "orgId": 1, key: 1 })
            .options(
                IndexOptions::builder()
                    .name(format!("one_{}", key.replace('.', "_")))
                    .unique(true)
                    .partial_filter_expression(only)
                    .build(),
            )
            .build()
    };
    for (module, key) in [
        ("products", "detail.variants.sku"),
        ("products", "values.slug"),
        ("orders", "values.number"),
        ("orders", "values.reference"),
        ("returns", "values.number"),
        ("customers", "values.email"),
    ] {
        let only = doc! { "deletedAt": Bson::Null, key: { "$type": "string" } };
        records.coll(module).create_index(unique(key, only)).await?;
    }
    for (module, key) in [
        ("orders", "detail.lines.product"),
        ("payments", "values.order"),
        ("customers", "values.phone"),
    ] {
        let index = IndexModel::builder()
            .keys(doc! { "orgId": 1, key: 1 })
            .build();
        records.coll(module).create_index(index).await?;
    }
    Ok(())
}

impl Extension for Ecomm {
    fn init<'a>(&'a self, records: &'a Records) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move { indexes(records).await.map_err(|e| e.to_string()) })
    }

    fn before_write<'a>(
        &'a self,
        records: &'a Records,
        draft: &'a mut Draft,
    ) -> BoxFuture<'a, ApiResult<()>> {
        Box::pin(guard::check(records, draft))
    }

    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        routes::router()
    }

    fn mcp_tools(self: Arc<Self>) -> Vec<McpTool> {
        mcp::tools()
    }

    fn ai_prompts(&self) -> Vec<PromptDef> {
        ai::prompts()
    }
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    portal_engine::run_with(DEFINITION, Some(Arc::new(Ecomm)))
}
