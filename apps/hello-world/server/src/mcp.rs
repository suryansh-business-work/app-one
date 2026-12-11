//! MCP tools, served over Streamable HTTP at `/mcp`. The bearer-token check runs before this module
//! (see `require_mcp_token` in app.rs). Every tool call is recorded in the `mcp_audit` collection.

use crate::{audit, graphql, greeting};
use mongodb::Database;
use rmcp::handler::server::router::tool::ToolRouter;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::model::{CallToolResult, ContentBlock, Implementation, ServerCapabilities, ServerConfig};
use rmcp::transport::streamable_http_server::session::local::LocalSessionManager;
use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService};
use rmcp::{ErrorData as McpError, ServerHandler, tool, tool_handler, tool_router};
use schemars::JsonSchema;
use serde::Deserialize;

#[derive(Clone)]
pub struct HelloMcp {
    db: Database,
    tool_router: ToolRouter<Self>,
}

#[derive(Debug, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct GreetArgs {
    /// Who to greet. Empty or missing greets the world. At most 50 characters.
    pub name: Option<String>,
}

fn json(value: &serde_json::Value) -> CallToolResult {
    CallToolResult::success(vec![ContentBlock::text(value.to_string())])
}

#[tool_router]
impl HelloMcp {
    pub fn new(db: Database) -> Self {
        Self {
            db,
            tool_router: Self::tool_router(),
        }
    }

    #[tool(description = "Greet someone by name, exactly as the app does. Changes nothing.")]
    async fn greet(
        &self,
        Parameters(args): Parameters<GreetArgs>,
    ) -> Result<CallToolResult, McpError> {
        match greeting::greet(args.name.as_deref()) {
            Ok(message) => {
                audit::record(&self.db, "greet", "ok").await;
                Ok(json(&serde_json::json!({ "message": message })))
            }
            Err(e) => {
                audit::record(&self.db, "greet", "invalid").await;
                Err(McpError::invalid_params(
                    format!("name: {}", e.message),
                    None,
                ))
            }
        }
    }

    #[tool(description = "Check that the Hello World API and its MongoDB database are up.")]
    async fn get_health(&self) -> Result<CallToolResult, McpError> {
        let up = graphql::database_up(&self.db).await;
        audit::record(&self.db, "get_health", "ok").await;
        Ok(json(
            &serde_json::json!({ "status": if up { "ok" } else { "degraded" }, "database": up }),
        ))
    }
}

#[tool_handler(router = self.tool_router)]
impl ServerHandler for HelloMcp {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(Implementation::new(
                "hello-world",
                env!("CARGO_PKG_VERSION"),
            ))
            .with_instructions(
                "Hello World tools. greet builds the same greeting the app shows; get_health checks the API and \
                 its database. Neither changes any data.",
            )
    }
}

/// The Streamable HTTP service mounted at `/mcp`.
pub fn service(
    db: Database,
    public_host: &str,
) -> StreamableHttpService<HelloMcp, LocalSessionManager> {
    StreamableHttpService::new(
        move || Ok(HelloMcp::new(db.clone())),
        LocalSessionManager::default().into(),
        // Host-header check against DNS rebinding: only the public host (through Nginx) and local calls.
        StreamableHttpServerConfig::default().with_allowed_hosts([
            public_host.to_owned(),
            "localhost".to_owned(),
            "127.0.0.1".to_owned(),
        ]),
    )
}
