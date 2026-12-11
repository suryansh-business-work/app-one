//! Typed configuration read once at startup. A missing or invalid required value stops the server.
//! One module per integration: [`mongo`] and [`postal`].

pub mod mongo;
pub mod postal;

use std::net::SocketAddr;
use std::time::Duration;

pub use mongo::MongoConfig;
pub use postal::PostalConfig;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AppEnv {
    Staging,
    Production,
}

#[derive(Debug, Clone)]
pub struct Config {
    pub app_env: AppEnv,
    pub bind_addr: SocketAddr,
    pub mongo: MongoConfig,
    pub postal: PostalConfig,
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

/// Reads trimmed, non-empty values through a lookup function.
pub(crate) struct Env<F: Fn(&str) -> Option<String>>(pub(crate) F);

impl<F: Fn(&str) -> Option<String>> Env<F> {
    pub(crate) fn get(&self, key: &'static str) -> Option<String> {
        (self.0)(key)
            .map(|v| v.trim().to_owned())
            .filter(|v| !v.is_empty())
    }

    pub(crate) fn required(&self, key: &'static str) -> Result<String, ConfigError> {
        self.get(key).ok_or(ConfigError::Missing(key))
    }
}

impl Config {
    /// Reads configuration from the process environment.
    pub fn from_env() -> Result<Self, ConfigError> {
        Self::from_lookup(|key| std::env::var(key).ok())
    }

    /// Reads configuration through `lookup`, so tests can pass values without touching the environment.
    pub fn from_lookup(lookup: impl Fn(&str) -> Option<String>) -> Result<Self, ConfigError> {
        let env = Env(lookup);
        let app_env = match env.required("APP_ENV")?.as_str() {
            "staging" => AppEnv::Staging,
            "production" => AppEnv::Production,
            other => {
                return Err(ConfigError::Invalid(
                    "APP_ENV",
                    format!("expected staging or production, got {other}"),
                ));
            }
        };
        let bind_addr = env
            .get("BIND_ADDR")
            .unwrap_or_else(|| "0.0.0.0:8080".to_owned())
            .parse()
            .map_err(|e| ConfigError::Invalid("BIND_ADDR", format!("{e}")))?;
        let mongo = MongoConfig::from_env(&env)?;
        let postal = PostalConfig::from_env(&env)?;
        let mcp_token = env.required("MCP_TOKEN")?;
        if mcp_token.len() < 32 {
            return Err(ConfigError::Invalid(
                "MCP_TOKEN",
                "must be at least 32 characters".into(),
            ));
        }
        Ok(Self {
            app_env,
            bind_addr,
            mongo,
            postal,
            mcp_token,
            public_host: env
                .get("PUBLIC_HOST")
                .unwrap_or_else(|| "localhost".to_owned()),
            startup_retry: Duration::from_secs(3),
        })
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::collections::HashMap;

    pub(crate) fn lookup(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> + use<> {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
            .collect();
        move |k| map.get(k).cloned()
    }

    const TOKEN: &str = "0123456789abcdef0123456789abcdef";

    fn valid() -> Vec<(&'static str, &'static str)> {
        vec![
            ("APP_ENV", "production"),
            ("MONGODB_URI", "mongodb://mongo:27017/?replicaSet=rs0"),
            ("POSTAL_API_URL", "https://postal.example.com"),
            ("POSTAL_API_KEY", "key"),
            ("MCP_TOKEN", TOKEN),
        ]
    }

    #[test]
    fn reads_valid_config_with_defaults() {
        let cfg = Config::from_lookup(lookup(&valid())).unwrap();
        assert_eq!(cfg.app_env, AppEnv::Production);
        assert_eq!(cfg.bind_addr.port(), 8080);
        assert_eq!(cfg.mongo.db_name, "hello_world");
        assert_eq!(cfg.public_host, "localhost");
        let mut staging = valid();
        staging[0] = ("APP_ENV", "staging");
        staging.push(("PUBLIC_HOST", "hello.example.com"));
        let cfg = Config::from_lookup(lookup(&staging)).unwrap();
        assert_eq!(cfg.app_env, AppEnv::Staging);
        assert_eq!(cfg.public_host, "hello.example.com");
    }

    #[test]
    fn reads_from_the_process_environment() {
        // The test process has no APP_ENV, so the first required value is reported.
        assert_eq!(
            Config::from_env().unwrap_err(),
            ConfigError::Missing("APP_ENV")
        );
    }

    #[test]
    fn rejects_missing_and_invalid_values() {
        let with = |extra: &[(&'static str, &'static str)]| {
            let mut pairs = valid();
            for (k, v) in extra {
                pairs.retain(|(key, _)| key != k);
                pairs.push((k, v));
            }
            Config::from_lookup(lookup(&pairs)).unwrap_err()
        };
        assert_eq!(
            Config::from_lookup(lookup(&[])).unwrap_err(),
            ConfigError::Missing("APP_ENV")
        );
        assert!(matches!(
            with(&[("APP_ENV", "dev")]),
            ConfigError::Invalid("APP_ENV", _)
        ));
        assert!(matches!(
            with(&[("BIND_ADDR", "nope")]),
            ConfigError::Invalid("BIND_ADDR", _)
        ));
        assert!(matches!(
            with(&[("MCP_TOKEN", "short")]),
            ConfigError::Invalid("MCP_TOKEN", _)
        ));
        assert_eq!(
            with(&[("MCP_TOKEN", " ")]),
            ConfigError::Missing("MCP_TOKEN")
        );
    }
}
