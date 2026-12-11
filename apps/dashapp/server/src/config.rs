//! Typed configuration read once at startup. A missing or invalid required value stops the server.

use std::net::SocketAddr;
use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AppEnv {
    Staging,
    Production,
}

#[derive(Debug, Clone)]
pub struct Config {
    pub app_env: AppEnv,
    pub bind_addr: SocketAddr,
    pub mongodb_uri: String,
    pub mongodb_db_name: String,
    pub mcp_token: String,
    pub public_host: String,
    /// Wait between MongoDB connection attempts at startup.
    pub startup_retry: Duration,
}

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum ConfigError {
    #[error("{0} is required")]
    Missing(&'static str),
    #[error("{0} is invalid: {1}")]
    Invalid(&'static str, String),
}

impl Config {
    /// Reads configuration from the process environment.
    pub fn from_env() -> Result<Self, ConfigError> {
        Self::from_lookup(|key| std::env::var(key).ok())
    }

    /// Reads configuration through `lookup`, so tests can pass values without touching the environment.
    pub fn from_lookup(lookup: impl Fn(&str) -> Option<String>) -> Result<Self, ConfigError> {
        let get = |key: &'static str| {
            lookup(key)
                .map(|v| v.trim().to_owned())
                .filter(|v| !v.is_empty())
        };
        let required = |key: &'static str| get(key).ok_or(ConfigError::Missing(key));

        let app_env = match required("APP_ENV")?.as_str() {
            "staging" => AppEnv::Staging,
            "production" => AppEnv::Production,
            other => {
                return Err(ConfigError::Invalid(
                    "APP_ENV",
                    format!("expected staging or production, got {other}"),
                ));
            }
        };
        let bind_addr = get("BIND_ADDR")
            .unwrap_or_else(|| "0.0.0.0:8080".to_owned())
            .parse()
            .map_err(|e| ConfigError::Invalid("BIND_ADDR", format!("{e}")))?;
        let mongodb_uri = required("MONGODB_URI")?;
        if !mongodb_uri.starts_with("mongodb://") && !mongodb_uri.starts_with("mongodb+srv://") {
            return Err(ConfigError::Invalid(
                "MONGODB_URI",
                "must start with mongodb:// or mongodb+srv://".into(),
            ));
        }
        let mcp_token = required("MCP_TOKEN")?;
        if mcp_token.len() < 32 {
            return Err(ConfigError::Invalid(
                "MCP_TOKEN",
                "must be at least 32 characters".into(),
            ));
        }
        Ok(Self {
            app_env,
            bind_addr,
            mongodb_uri,
            mongodb_db_name: get("MONGODB_DB_NAME").unwrap_or_else(|| "dashapp".to_owned()),
            mcp_token,
            public_host: get("PUBLIC_HOST").unwrap_or_else(|| "dashapp.cloud".to_owned()),
            startup_retry: Duration::from_secs(3),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn lookup(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
            .collect();
        move |k| map.get(k).cloned()
    }

    const TOKEN: &str = "0123456789abcdef0123456789abcdef";

    #[test]
    fn reads_valid_config_with_defaults() {
        let cfg = Config::from_lookup(lookup(&[
            ("APP_ENV", "production"),
            ("MONGODB_URI", "mongodb://mongo:27017/?replicaSet=rs0"),
            ("MCP_TOKEN", TOKEN),
        ]))
        .unwrap();
        assert_eq!(cfg.app_env, AppEnv::Production);
        assert_eq!(cfg.bind_addr.port(), 8080);
        assert_eq!(cfg.mongodb_db_name, "dashapp");
        assert_eq!(cfg.public_host, "dashapp.cloud");
    }

    #[test]
    fn rejects_missing_and_invalid_values() {
        assert_eq!(
            Config::from_lookup(lookup(&[])).unwrap_err(),
            ConfigError::Missing("APP_ENV")
        );
        assert!(matches!(
            Config::from_lookup(lookup(&[("APP_ENV", "dev")])).unwrap_err(),
            ConfigError::Invalid("APP_ENV", _)
        ));
        assert!(matches!(
            Config::from_lookup(lookup(&[("APP_ENV", "staging"), ("BIND_ADDR", "nope")]))
                .unwrap_err(),
            ConfigError::Invalid("BIND_ADDR", _)
        ));
        assert!(matches!(
            Config::from_lookup(lookup(&[
                ("APP_ENV", "staging"),
                ("MONGODB_URI", "postgres://x")
            ]))
            .unwrap_err(),
            ConfigError::Invalid("MONGODB_URI", _)
        ));
        assert!(matches!(
            Config::from_lookup(lookup(&[
                ("APP_ENV", "staging"),
                ("MONGODB_URI", "mongodb://m"),
                ("MCP_TOKEN", "short")
            ]))
            .unwrap_err(),
            ConfigError::Invalid("MCP_TOKEN", _)
        ));
    }
}
