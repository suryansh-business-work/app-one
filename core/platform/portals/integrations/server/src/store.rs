//! Connections: one provider account an organization connected. Secret fields and OAuth tokens are sealed by the
//! [`Vault`]; everything else is readable by the organization's members.

use crate::providers::{self, AuthKind, Provider};
use crate::vault::Vault;
use mongodb::bson::{self, Binary, Bson, DateTime, Document, doc, spec::BinarySubtype};
use mongodb::options::IndexOptions;
use mongodb::{Collection, Database, IndexModel};
use serde_json::{Map, Value, json};

pub const COLL: &str = "connections";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    Connected,
    NeedsAuthorization,
    Error,
}

impl Status {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Connected => "connected",
            Self::NeedsAuthorization => "needs-authorization",
            Self::Error => "error",
        }
    }
}

/// A connection with its secrets opened, for adapters.
#[derive(Debug, Clone)]
pub struct Conn {
    pub id: String,
    pub org: String,
    pub provider: &'static Provider,
    pub name: String,
    pub config: Map<String, Value>,
    pub secrets: Map<String, Value>,
    /// The connected account (email, page, channel), set after authorization or a test.
    pub account: Map<String, Value>,
}

impl Conn {
    pub fn account(&self, key: &str) -> String {
        self.account
            .get(key)
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned()
    }

    /// A setting: the stored value, else the field's default, else "".
    pub fn cfg(&self, key: &str) -> String {
        self.config
            .get(key)
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .or_else(|| self.provider.field(key).and_then(|f| f.default.clone()))
            .unwrap_or_default()
    }

    pub fn secret(&self, key: &str) -> String {
        self.secrets
            .get(key)
            .map(|v| match v {
                Value::String(s) => s.clone(),
                other => other.to_string(),
            })
            .unwrap_or_default()
    }

    pub fn aad(org: &str, id: &str, provider: &str) -> String {
        format!("{org}|{id}|{provider}")
    }
}

pub fn coll(db: &Database) -> Collection<Document> {
    db.collection(COLL)
}

pub async fn ensure_indexes(db: &Database) -> mongodb::error::Result<()> {
    coll(db)
        .create_index(
            IndexModel::builder()
                .keys(doc! { "org": 1, "provider": 1 })
                .build(),
        )
        .await?;
    coll(db)
        .create_index(
            IndexModel::builder()
                .keys(doc! { "oauth.state": 1 })
                .options(IndexOptions::builder().sparse(true).build())
                .build(),
        )
        .await?;
    Ok(())
}

pub fn binary(bytes: Vec<u8>) -> Bson {
    Bson::Binary(Binary {
        subtype: BinarySubtype::Generic,
        bytes,
    })
}

pub fn sealed_bytes(d: &Document, key: &str) -> Option<Vec<u8>> {
    match d.get(key) {
        Some(Bson::Binary(b)) => Some(b.bytes.clone()),
        _ => None,
    }
}

/// Opens a stored connection.
pub fn open(vault: &Vault, d: &Document) -> Result<Conn, String> {
    let id = d.get_str("_id").map_err(|e| e.to_string())?.to_owned();
    let org = d.get_str("org").map_err(|e| e.to_string())?.to_owned();
    let pid = d.get_str("provider").map_err(|e| e.to_string())?;
    let provider = providers::provider(pid).ok_or_else(|| format!("unknown provider {pid}"))?;
    let secrets = match sealed_bytes(d, "secret") {
        Some(b) => vault.open(&b, &Conn::aad(&org, &id, pid))?,
        None => Map::new(),
    };
    let config = d
        .get_document("config")
        .ok()
        .and_then(|c| bson::from_document::<Map<String, Value>>(c.clone()).ok())
        .unwrap_or_default();
    Ok(Conn {
        id,
        org,
        provider,
        name: d.get_str("name").unwrap_or_default().to_owned(),
        config,
        secrets,
        account: d
            .get_document("account")
            .ok()
            .and_then(|c| bson::from_document::<Map<String, Value>>(c.clone()).ok())
            .unwrap_or_default(),
    })
}

/// What the web app sees: never a secret, only which secret fields are set.
pub fn view(vault: &Vault, d: &Document) -> Value {
    let opened = open(vault, d).ok();
    let secret_keys: Vec<String> = opened
        .as_ref()
        .map(|c| {
            c.provider
                .fields
                .iter()
                .filter(|f| f.secret && !c.secret(&f.key).is_empty())
                .map(|f| f.key.clone())
                .collect()
        })
        .unwrap_or_default();
    let date = |k: &str| d.get_datetime(k).ok().map(|t| t.timestamp_millis());
    let json_of = |k: &str| {
        d.get_document(k)
            .ok()
            .map(|x| bson::from_document::<Value>(x.clone()).unwrap_or(Value::Null))
            .unwrap_or(Value::Null)
    };
    json!({
        "id": d.get_str("_id").unwrap_or_default(),
        "provider": d.get_str("provider").unwrap_or_default(),
        "name": d.get_str("name").unwrap_or_default(),
        "config": json_of("config"),
        "secretKeys": secret_keys,
        "portals": d.get_array("portals").map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_owned)).collect::<Vec<_>>()).unwrap_or_default(),
        "isDefault": d.get_bool("isDefault").unwrap_or(false),
        "status": d.get_str("status").unwrap_or("error"),
        "statusMessage": d.get_str("statusMessage").ok(),
        "account": json_of("account"),
        "tokenExpiresAt": date("tokenExpiresAt"),
        "lastTest": json_of("lastTest"),
        "createdBy": d.get_str("createdBy").unwrap_or_default(),
        "createdAt": date("createdAt"),
        "updatedAt": date("updatedAt"),
        "version": d.get_i64("version").unwrap_or(1),
        "readable": opened.is_some(),
    })
}

/// Splits submitted values into settings and secrets and checks them against the provider's fields.
type Fields = Map<String, Value>;

/// `previous` keeps secrets that were not sent again (the form never shows them).
pub fn split(
    provider: &Provider,
    input: &Map<String, Value>,
    previous: Option<&Conn>,
) -> Result<(Fields, Fields), Fields> {
    let mut config = Map::new();
    let mut secrets = previous.map(|c| c.secrets.clone()).unwrap_or_default();
    let mut errors = Map::new();
    for f in &provider.fields {
        let raw = match input.get(&f.key) {
            Some(Value::String(s)) => s.trim().to_owned(),
            Some(Value::Number(n)) => n.to_string(),
            _ => String::new(),
        };
        if f.secret {
            if !raw.is_empty() {
                secrets.insert(f.key.clone(), Value::String(raw));
            }
            if f.required && secrets.get(&f.key).is_none_or(|v| v.as_str() == Some("")) {
                errors.insert(f.key.clone(), json!(format!("{} is required.", f.label)));
            }
            continue;
        }
        if raw.is_empty() {
            if f.required && f.default.is_none() {
                errors.insert(f.key.clone(), json!(format!("{} is required.", f.label)));
            }
            continue;
        }
        if !f.options.is_empty() && !f.options.contains(&raw) {
            errors.insert(
                f.key.clone(),
                json!(format!("Choose one of: {}.", f.options.join(", "))),
            );
            continue;
        }
        if f.kind.as_deref() == Some("number") && raw.parse::<u32>().is_err() {
            errors.insert(f.key.clone(), json!("Enter a whole number."));
            continue;
        }
        if f.kind.as_deref() == Some("url")
            && !(raw.starts_with("https://") || raw.starts_with("http://"))
        {
            errors.insert(f.key.clone(), json!("Enter a URL starting with https://."));
            continue;
        }
        if let Some(p) = &f.pattern
            && !regex_lite_match(p, &raw)
        {
            errors.insert(
                f.key.clone(),
                json!(format!("{} does not look right.", f.label)),
            );
            continue;
        }
        config.insert(f.key.clone(), Value::String(raw));
    }
    if errors.is_empty() {
        Ok((config, secrets))
    } else {
        Err(errors)
    }
}

/// The only patterns in providers.json are prefixes like `^pk\.`.
fn regex_lite_match(pattern: &str, value: &str) -> bool {
    match pattern.strip_prefix('^') {
        Some(prefix) => value.starts_with(&prefix.replace('\\', "")),
        None => value.contains(pattern),
    }
}

/// The status a connection starts in.
pub fn initial_status(provider: &Provider, secrets: &Map<String, Value>) -> Status {
    if provider.auth == AuthKind::Oauth && !secrets.contains_key("access_token") {
        Status::NeedsAuthorization
    } else {
        Status::Connected
    }
}

pub fn now() -> DateTime {
    DateTime::now()
}

/// Persists secrets and account details changed by a token refresh or an authorization.
pub async fn save_secrets(db: &Database, vault: &Vault, conn: &Conn) -> mongodb::error::Result<()> {
    let sealed = vault
        .seal(
            &conn.secrets,
            &Conn::aad(&conn.org, &conn.id, &conn.provider.id),
        )
        .map_err(mongodb::error::Error::custom)?;
    let expires = conn
        .secrets
        .get("expires_at")
        .and_then(Value::as_i64)
        .map(|s| Bson::DateTime(DateTime::from_millis(s * 1000)))
        .unwrap_or(Bson::Null);
    let account = bson::to_document(&conn.account).unwrap_or_default();
    coll(db)
        .update_one(
            doc! { "_id": &conn.id, "org": &conn.org },
            doc! { "$set": { "secret": binary(sealed), "account": account, "tokenExpiresAt": expires, "updatedAt": now() }, "$inc": { "version": 1 } },
        )
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(v: Value) -> Map<String, Value> {
        v.as_object().unwrap().clone()
    }

    #[test]
    fn split_checks_fields_and_keeps_secrets() {
        let smtp = providers::provider("smtp").unwrap();
        let err = split(
            smtp,
            &input(json!({ "port": "abc", "security": "ssl" })),
            None,
        )
        .unwrap_err();
        assert!(
            err.contains_key("host")
                && err.contains_key("port")
                && err.contains_key("security")
                && err.contains_key("from_email")
        );
        let (cfg, sec) = split(
            smtp,
            &input(json!({ "host": "smtp.x.com", "from_email": "a@x.com", "password": "pw" })),
            None,
        )
        .unwrap();
        assert_eq!(cfg["host"], "smtp.x.com");
        assert!(!cfg.contains_key("password"));
        assert_eq!(sec["password"], "pw");

        let resend = providers::provider("resend").unwrap();
        assert!(
            split(resend, &input(json!({ "from_email": "a@x.com" })), None)
                .unwrap_err()
                .contains_key("api_key")
        );
        let prev = Conn {
            id: "c".into(),
            org: "o".into(),
            provider: resend,
            name: "n".into(),
            config: Map::new(),
            secrets: input(json!({ "api_key": "re_1" })),
            account: Map::new(),
        };
        let (_, sec) = split(
            resend,
            &input(json!({ "from_email": "a@x.com", "api_key": "" })),
            Some(&prev),
        )
        .unwrap();
        assert_eq!(
            sec["api_key"], "re_1",
            "an empty secret keeps the stored one"
        );

        let mapbox = providers::provider("mapbox").unwrap();
        assert!(split(mapbox, &input(json!({ "public_token": "sk.secret" })), None).is_err());
        assert!(split(mapbox, &input(json!({ "public_token": "pk.abc" })), None).is_ok());
    }

    #[test]
    fn oauth_starts_unauthorized() {
        let gmail = providers::provider("gmail").unwrap();
        assert_eq!(
            initial_status(gmail, &Map::new()),
            Status::NeedsAuthorization
        );
        let smtp = providers::provider("smtp").unwrap();
        assert_eq!(initial_status(smtp, &Map::new()), Status::Connected);
    }
}
