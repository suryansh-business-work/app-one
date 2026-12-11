//! Startup, HTTP routing and shutdown.

use crate::config::{Config, ConfigError};
use crate::graphql::{self, ApiSchema, ClientIp, Services};
use crate::leads::LeadRepo;
use crate::{mcp, security};
use async_graphql_axum::{GraphQLRequest, GraphQLResponse};
use axum::extract::{Request, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures::FutureExt;
use mongodb::bson::doc;
use mongodb::{Client, Database};
use std::future::Future;
use std::sync::Arc;
use std::time::Duration;
use tower_http::limit::RequestBodyLimitLayer;
use tower_http::trace::TraceLayer;

/// Largest request body the API accepts.
pub const BODY_LIMIT: usize = 64 * 1024;

#[derive(Debug, thiserror::Error)]
pub enum StartError {
    #[error("invalid configuration: {0}")]
    Config(#[from] ConfigError),
    #[error("cannot use MONGODB_URI: {0}")]
    Mongo(mongodb::error::Error),
    #[error("cannot listen: {0}")]
    Io(#[from] std::io::Error),
}

#[derive(Clone)]
struct AppState {
    schema: ApiSchema,
    services: Arc<Services>,
    mcp_token: Arc<str>,
}

/// JSON logs; the level comes from `RUST_LOG` (default `info`).
pub fn init_tracing() {
    let filter =
        tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into());
    let _ = tracing_subscriber::fmt()
        .json()
        .with_env_filter(filter)
        .try_init();
}

/// Reads the configuration from the environment and runs until SIGTERM or SIGINT.
pub async fn run_from_env() -> Result<(), StartError> {
    run(Config::from_env()?, shutdown_signal()).await
}

/// Connects to MongoDB (retrying until it is ready or `shutdown` resolves), then serves until `shutdown` resolves.
pub async fn run(
    cfg: Config,
    shutdown: impl Future<Output = ()> + Send + 'static,
) -> Result<(), StartError> {
    let shutdown = shutdown.boxed().shared();
    let client = Client::with_uri_str(&cfg.mongodb_uri)
        .await
        .map_err(StartError::Mongo)?;
    let db = client.database(&cfg.mongodb_db_name);
    let mut attempt = 0_u32;
    while let Err(e) = LeadRepo::ensure_schema(&db).await {
        attempt += 1;
        tracing::warn!(error = %e, attempt, "MongoDB not ready, retrying");
        tokio::select! {
            () = tokio::time::sleep(cfg.startup_retry) => {}
            () = shutdown.clone() => {
                tracing::info!("shutdown requested before MongoDB was ready");
                return Ok(());
            }
        }
    }

    let services = services(&db);
    let app = router(services, &cfg);
    let listener = tokio::net::TcpListener::bind(cfg.bind_addr).await?;
    tracing::info!(addr = %listener.local_addr()?, env = ?cfg.app_env, "dashapp-server listening");
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown)
        .await?;
    tracing::info!("dashapp-server stopped");
    Ok(())
}

/// Shared services for a database: lead storage and the contact-form limit (5 per IP per 10 minutes).
pub fn services(db: &Database) -> Arc<Services> {
    Arc::new(Services {
        leads: LeadRepo::new(db),
        db: db.clone(),
        contact_limiter: security::RateLimiter::new(5, Duration::from_secs(600)),
    })
}

/// All routes: `/health`, `/api/graphql` and the token-protected `/mcp`.
pub fn router(services: Arc<Services>, cfg: &Config) -> Router {
    let state = AppState {
        schema: graphql::build_schema(services.clone(), cfg.app_env),
        services: services.clone(),
        mcp_token: cfg.mcp_token.clone().into(),
    };
    let mcp_routes = Router::new()
        .nest_service(
            "/mcp",
            mcp::service(services.clone(), services.db.clone(), &cfg.public_host),
        )
        .layer(middleware::from_fn_with_state(
            state.clone(),
            require_mcp_token,
        ));
    Router::new()
        .route("/health", get(health))
        .route("/api/graphql", post(graphql_handler))
        .with_state(state)
        .merge(mcp_routes)
        .layer(RequestBodyLimitLayer::new(BODY_LIMIT))
        .layer(TraceLayer::new_for_http())
}

/// Resolves on SIGTERM (Docker stop) or SIGINT (Ctrl+C).
pub async fn shutdown_signal() {
    #[cfg(unix)]
    {
        let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
            .expect("installing the SIGTERM handler at startup");
        tokio::select! {
            _ = tokio::signal::ctrl_c() => tracing::info!("SIGINT received"),
            _ = term.recv() => tracing::info!("SIGTERM received"),
        }
    }
    #[cfg(not(unix))]
    {
        let _ = tokio::signal::ctrl_c().await;
    }
}

async fn health(State(state): State<AppState>) -> impl IntoResponse {
    let db = state
        .services
        .db
        .run_command(doc! { "ping": 1 })
        .await
        .is_ok();
    let code = if db {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    };
    (
        code,
        Json(serde_json::json!({ "status": if db { "ok" } else { "degraded" }, "database": db })),
    )
}

async fn graphql_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    req: GraphQLRequest,
) -> GraphQLResponse {
    let ip = security::client_ip(&headers);
    state
        .schema
        .execute(req.into_inner().data(ClientIp(ip)))
        .await
        .into()
}

/// Every MCP request needs `Authorization: Bearer <MCP_TOKEN>`.
async fn require_mcp_token(State(state): State<AppState>, req: Request, next: Next) -> Response {
    let auth = req
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok());
    if security::token_matches(&state.mcp_token, auth) {
        return next.run(req).await;
    }
    tracing::warn!(ip = %security::client_ip(req.headers()), "MCP request with a missing or wrong token");
    (
        StatusCode::UNAUTHORIZED,
        [(header::WWW_AUTHENTICATE, "Bearer")],
        "unauthorized",
    )
        .into_response()
}
