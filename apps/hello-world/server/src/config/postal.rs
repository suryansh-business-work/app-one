//! Postal integration (email): `POSTAL_API_URL` and `POSTAL_API_KEY`, both required.

use super::{ConfigError, Env};

#[derive(Clone)]
pub struct PostalConfig {
    /// Base URL of the Postal server, without a trailing slash.
    pub api_url: String,
    pub api_key: String,
}

impl std::fmt::Debug for PostalConfig {
    // Never print the key.
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("PostalConfig")
            .field("api_url", &self.api_url)
            .field("api_key", &"<redacted>")
            .finish()
    }
}

impl PostalConfig {
    pub(crate) fn from_env<F: Fn(&str) -> Option<String>>(
        env: &Env<F>,
    ) -> Result<Self, ConfigError> {
        let api_url = env.required("POSTAL_API_URL")?;
        if !api_url.starts_with("https://") && !api_url.starts_with("http://") {
            return Err(ConfigError::Invalid(
                "POSTAL_API_URL",
                "must start with https:// or http://".into(),
            ));
        }
        Ok(Self {
            api_url: api_url.trim_end_matches('/').to_owned(),
            api_key: env.required("POSTAL_API_KEY")?,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::tests::lookup;

    #[test]
    fn reads_url_and_key_and_hides_the_key() {
        let cfg = PostalConfig::from_env(&Env(lookup(&[
            ("POSTAL_API_URL", "https://postal.example.com/"),
            ("POSTAL_API_KEY", "secret-key"),
        ])))
        .unwrap();
        assert_eq!(cfg.api_url, "https://postal.example.com");
        let printed = format!("{cfg:?}");
        assert!(printed.contains("<redacted>") && !printed.contains("secret-key"));
    }

    #[test]
    fn rejects_missing_or_invalid_values() {
        assert_eq!(
            PostalConfig::from_env(&Env(lookup(&[]))).unwrap_err(),
            ConfigError::Missing("POSTAL_API_URL")
        );
        assert!(matches!(
            PostalConfig::from_env(&Env(lookup(&[("POSTAL_API_URL", "ftp://x")]))).unwrap_err(),
            ConfigError::Invalid("POSTAL_API_URL", _)
        ));
        assert_eq!(
            PostalConfig::from_env(&Env(lookup(&[("POSTAL_API_URL", "https://p")]))).unwrap_err(),
            ConfigError::Missing("POSTAL_API_KEY")
        );
    }
}
