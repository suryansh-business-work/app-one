//! Provider credentials are encrypted at rest with AES-256-GCM. The associated data binds a ciphertext to its
//! organization and connection, so a copied secret does not decrypt anywhere else.

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use rand::RngExt;
use serde_json::{Map, Value};

const NONCE: usize = 12;

#[derive(Clone)]
pub struct Vault(Aes256Gcm);

impl Vault {
    /// `INTEGRATIONS_KEY`: 32 random bytes, base64.
    pub fn from_base64(key: &str) -> Result<Self, String> {
        let bytes = STANDARD
            .decode(key.trim())
            .map_err(|_| "INTEGRATIONS_KEY is not base64")?;
        if bytes.len() != 32 {
            return Err("INTEGRATIONS_KEY must be 32 bytes (openssl rand -base64 32)".into());
        }
        Ok(Self(
            Aes256Gcm::new_from_slice(&bytes).map_err(|e| e.to_string())?,
        ))
    }

    pub fn seal(&self, secrets: &Map<String, Value>, aad: &str) -> Result<Vec<u8>, String> {
        let mut nonce = [0_u8; NONCE];
        rand::rng().fill(&mut nonce);
        let plain = serde_json::to_vec(secrets).map_err(|e| e.to_string())?;
        let ct = self
            .0
            .encrypt(
                &Nonce::from(nonce),
                Payload {
                    msg: &plain,
                    aad: aad.as_bytes(),
                },
            )
            .map_err(|_| "could not encrypt the credentials")?;
        let mut out = nonce.to_vec();
        out.extend(ct);
        Ok(out)
    }

    pub fn open(&self, sealed: &[u8], aad: &str) -> Result<Map<String, Value>, String> {
        if sealed.len() <= NONCE {
            return Err("stored credentials are damaged".into());
        }
        let (nonce, ct) = sealed.split_at(NONCE);
        let nonce: [u8; NONCE] = nonce.try_into().map_err(|_| "bad nonce")?;
        let plain = self
            .0
            .decrypt(
                &Nonce::from(nonce),
                Payload {
                    msg: ct,
                    aad: aad.as_bytes(),
                },
            )
            .map_err(|_| "stored credentials cannot be decrypted (wrong key or moved data)")?;
        serde_json::from_slice(&plain).map_err(|e| e.to_string())
    }
}

/// Random URL-safe token (OAuth state, PKCE verifier).
pub fn token(bytes: usize) -> String {
    let mut b = vec![0_u8; bytes];
    rand::rng().fill(&mut b[..]);
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(b)
}

#[cfg(test)]
mod tests {
    use super::*;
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
