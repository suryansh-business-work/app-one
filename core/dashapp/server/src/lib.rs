#![forbid(unsafe_code)]
//! DashApp API: GraphQL for the website, MCP for operators, MongoDB for storage.
//! `main.rs` only calls [`app::run_from_env`]; everything else lives here so tests can reach it.

pub mod app;
pub mod config;
pub mod derived;
pub mod graphql;
pub mod leads;
pub mod mcp;
pub mod security;
