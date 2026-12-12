#![forbid(unsafe_code)]
//! Hello World API: a greeting over GraphQL and MCP, MongoDB for the MCP audit log, Postal for email.
//! `main.rs` only calls [`app::run_from_env`]; everything else lives here so tests can reach it.

pub mod app;
pub mod audit;
pub mod config;
pub mod email;
pub mod graphql;
pub mod greeting;
pub mod mcp;
pub mod security;
