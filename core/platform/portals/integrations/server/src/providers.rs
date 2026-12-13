//! The provider registry, `../providers.json`: the same file drives the web app's connect forms.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::sync::OnceLock;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Category {
    Whatsapp,
    Sms,
    Voice,
    Email,
    Social,
    Maps,
    /// Team chat: posting to Slack channels.
    Chat,
}

impl Category {
    /// The value a requesting portal uses (`channel` of a message, `network` of a post).
    pub fn label(self) -> &'static str {
        match self {
            Self::Whatsapp => "WhatsApp",
            Self::Sms => "SMS",
            Self::Voice => "calling",
            Self::Email => "email",
            Self::Social => "social",
            Self::Maps => "maps",
            Self::Chat => "Slack",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AuthKind {
    Key,
    Oauth,
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TokenAuth {
    /// client_id and client_secret in the form body.
    Post,
    /// HTTP Basic client_id:client_secret.
    Basic,
    /// Facebook: a GET with the parameters in the query.
    Get,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct OAuth {
    pub authorize: String,
    pub token: String,
    pub scopes: Vec<String>,
    pub params: BTreeMap<String, String>,
    pub pkce: bool,
    pub token_auth: TokenAuth,
    pub scope_separator: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
// Every field is parsed so a typo in providers.json fails the tests; the web app is what reads the display ones.
#[allow(dead_code)]
pub struct Field {
    pub key: String,
    pub label: String,
    pub secret: bool,
    pub required: bool,
    #[serde(default)]
    pub help: Option<String>,
    #[serde(default, rename = "type")]
    pub kind: Option<String>,
    #[serde(default)]
    pub options: Vec<String>,
    #[serde(default)]
    pub default: Option<String>,
    #[serde(default)]
    pub placeholder: Option<String>,
    #[serde(default)]
    pub pattern: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
#[allow(dead_code)]
pub struct Provider {
    pub id: String,
    pub name: String,
    pub category: Category,
    pub color: String,
    pub icon: Option<String>,
    #[serde(default)]
    pub monogram: Option<String>,
    pub auth: AuthKind,
    pub summary: String,
    pub docs: String,
    #[serde(default)]
    pub oauth: Option<OAuth>,
    pub fields: Vec<Field>,
    pub setup: Vec<String>,
}

impl Provider {
    pub fn field(&self, key: &str) -> Option<&Field> {
        self.fields.iter().find(|f| f.key == key)
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
#[allow(dead_code)]
pub struct Registry {
    pub redirect_path: String,
    pub categories: Vec<Value>,
    pub providers: Vec<Provider>,
}

pub const SOURCE: &str = include_str!("../../providers.json");

pub fn registry() -> &'static Registry {
    static R: OnceLock<Registry> = OnceLock::new();
    R.get_or_init(|| {
        serde_json::from_str(SOURCE).expect("providers.json is valid (checked by tests)")
    })
}

pub fn provider(id: &str) -> Option<&'static Provider> {
    registry().providers.iter().find(|p| p.id == id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn registry_is_consistent() {
        let r: Registry = serde_json::from_str(SOURCE).unwrap();
        let mut ids = HashSet::new();
        for p in &r.providers {
            assert!(ids.insert(p.id.as_str()), "duplicate provider {}", p.id);
            assert!(p.docs.starts_with("https://"), "{} docs", p.id);
            assert_eq!(
                p.oauth.is_some(),
                p.auth == AuthKind::Oauth,
                "{} oauth block",
                p.id
            );
            if p.auth == AuthKind::Oauth {
                assert!(
                    p.field("client_id").is_some_and(|f| !f.secret),
                    "{} client_id",
                    p.id
                );
                assert!(
                    p.field("client_secret").is_some_and(|f| f.secret),
                    "{} client_secret",
                    p.id
                );
            }
            if p.auth == AuthKind::None {
                assert!(
                    p.fields.iter().all(|f| !f.required),
                    "{} needs nothing",
                    p.id
                );
            }
            let mut keys = HashSet::new();
            for f in &p.fields {
                assert!(
                    keys.insert(f.key.as_str()),
                    "{} duplicate field {}",
                    p.id,
                    f.key
                );
                assert_eq!(
                    f.kind.as_deref() == Some("select"),
                    !f.options.is_empty(),
                    "{}.{}",
                    p.id,
                    f.key
                );
            }
            assert!(crate::adapters::supported(p), "{} has no adapter", p.id);
        }
    }
}
