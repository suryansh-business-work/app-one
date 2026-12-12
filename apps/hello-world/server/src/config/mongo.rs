//! MongoDB integration: `MONGODB_URI` (required) and `MONGODB_DB_NAME` (default `hello_world`).

use super::{ConfigError, Env};

#[derive(Debug, Clone)]
pub struct MongoConfig {
    pub uri: String,
    pub db_name: String,
}

impl MongoConfig {
    pub(crate) fn from_env<F: Fn(&str) -> Option<String>>(
        env: &Env<F>,
    ) -> Result<Self, ConfigError> {
        let uri = env.required("MONGODB_URI")?;
        if !uri.starts_with("mongodb://") && !uri.starts_with("mongodb+srv://") {
            return Err(ConfigError::Invalid(
                "MONGODB_URI",
                "must start with mongodb:// or mongodb+srv://".into(),
            ));
        }
        Ok(Self {
            uri,
            db_name: env
                .get("MONGODB_DB_NAME")
                .unwrap_or_else(|| "hello_world".to_owned()),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::tests::lookup;

    #[test]
    fn reads_uri_and_database_name() {
        let cfg = MongoConfig::from_env(&Env(lookup(&[
            ("MONGODB_URI", "mongodb+srv://cluster.example.com"),
            ("MONGODB_DB_NAME", "hello_staging"),
        ])))
        .unwrap();
        assert_eq!(cfg.db_name, "hello_staging");
    }

    #[test]
    fn rejects_missing_or_foreign_uris() {
        assert_eq!(
            MongoConfig::from_env(&Env(lookup(&[]))).unwrap_err(),
            ConfigError::Missing("MONGODB_URI")
        );
        assert!(matches!(
            MongoConfig::from_env(&Env(lookup(&[("MONGODB_URI", "postgres://x")]))).unwrap_err(),
            ConfigError::Invalid("MONGODB_URI", _)
        ));
    }
}
