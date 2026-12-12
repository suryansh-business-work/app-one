//! Provider credentials are encrypted at rest with the engine's AES-256-GCM sealer (`portal_engine::seal`). The
//! associated data binds a ciphertext to its organization and connection, so a copied secret does not decrypt
//! anywhere else.

use portal_engine::seal::Sealer;
use serde_json::{Map, Value};

pub use portal_engine::seal::token;

#[derive(Clone)]
pub struct Vault(Sealer);

impl Vault {
    /// `INTEGRATIONS_KEY`: 32 random bytes, base64.
    pub fn from_base64(key: &str) -> Result<Self, String> {
        Sealer::from_base64(key, "INTEGRATIONS_KEY").map(Self)
    }

    pub fn seal(&self, secrets: &Map<String, Value>, aad: &str) -> Result<Vec<u8>, String> {
        self.0
            .seal(secrets, aad)
            .map_err(|_| "could not encrypt the credentials".into())
    }

    pub fn open(&self, sealed: &[u8], aad: &str) -> Result<Map<String, Value>, String> {
        self.0.open(sealed, aad).map_err(|_| {
            "stored credentials cannot be decrypted (wrong key, moved or damaged data)".into()
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::Engine;
    use base64::engine::general_purpose::STANDARD;
    use serde_json::json;

    fn vault() -> Vault {
        Vault::from_base64(&STANDARD.encode([7_u8; 32])).unwrap()
    }

    #[test]
    fn round_trip_and_binding() {
        let v = vault();
        let s = json!({ "auth_token": "abc" }).as_object().unwrap().clone();
        let sealed = v.seal(&s, "acme|c1|twilio").unwrap();
        assert_eq!(v.open(&sealed, "acme|c1|twilio").unwrap(), s);
        assert!(v.open(&sealed, "globex|c1|twilio").is_err());
        let mut bad = sealed.clone();
        *bad.last_mut().unwrap() ^= 1;
        assert!(v.open(&bad, "acme|c1|twilio").is_err());
        assert_ne!(v.seal(&s, "x").unwrap(), v.seal(&s, "x").unwrap());
    }

    #[test]
    fn key_must_be_32_bytes() {
        assert!(Vault::from_base64(&STANDARD.encode([1_u8; 16])).is_err());
        assert!(Vault::from_base64("not base64!").is_err());
        assert_eq!(token(32).len(), 43);
    }
}
