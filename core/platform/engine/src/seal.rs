//! Secrets at rest: AES-256-GCM with a random 96-bit nonce per value, stored as `nonce ‖ ciphertext ‖ tag`. The
//! associated data binds a sealed value to where it belongs (organization, module, record), so a value copied to
//! another record or organization does not open. Integrations seals provider keys with it, HR bank account numbers.

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::Engine;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use rand::RngExt;
use serde_json::{Map, Value};

const NONCE: usize = 12;

/// A fixed key for `PORTAL_DEV=1` only, so local data survives restarts (the engine refuses dev mode on https).
pub const DEV_KEY: &str = "ZGV2LW9ubHktaW50ZWdyYXRpb25zLWtleS0wMDAwMDA=";

#[derive(Clone)]
pub struct Sealer(Aes256Gcm);

impl std::fmt::Debug for Sealer {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Sealer(..)")
    }
}

impl Sealer {
    /// A key of 32 random bytes in base64 (`openssl rand -base64 32`); `name` is the variable named in errors.
    pub fn from_base64(key: &str, name: &str) -> Result<Self, String> {
        let bytes = STANDARD
            .decode(key.trim())
            .map_err(|_| format!("{name} is not base64"))?;
        if bytes.len() != 32 {
            return Err(format!("{name} must be 32 bytes (openssl rand -base64 32)"));
        }
        Ok(Self(
            Aes256Gcm::new_from_slice(&bytes).map_err(|e| e.to_string())?,
        ))
    }

    /// The key in the environment variable `var`; with `PORTAL_DEV=1` and no key, [`DEV_KEY`].
    pub fn from_env(var: &str) -> Result<Self, String> {
        let dev = std::env::var("PORTAL_DEV").is_ok_and(|v| v == "1" || v == "true");
        match std::env::var(var) {
            Ok(k) => Self::from_base64(&k, var),
            Err(_) if dev => Self::from_base64(DEV_KEY, var),
            Err(_) => Err(format!("{var} is required (openssl rand -base64 32)")),
        }
    }

    pub fn seal_bytes(&self, plain: &[u8], aad: &str) -> Result<Vec<u8>, String> {
        let mut nonce = [0_u8; NONCE];
        rand::rng().fill(&mut nonce);
        let ct = self
            .0
            .encrypt(
                &Nonce::from(nonce),
                Payload {
                    msg: plain,
                    aad: aad.as_bytes(),
                },
            )
            .map_err(|_| "could not encrypt the value")?;
        let mut out = nonce.to_vec();
        out.extend(ct);
        Ok(out)
    }

    pub fn open_bytes(&self, sealed: &[u8], aad: &str) -> Result<Vec<u8>, String> {
        if sealed.len() <= NONCE {
            return Err("the sealed value is damaged".into());
        }
        let (nonce, ct) = sealed.split_at(NONCE);
        let nonce: [u8; NONCE] = nonce.try_into().map_err(|_| "bad nonce")?;
        self.0
            .decrypt(
                &Nonce::from(nonce),
                Payload {
                    msg: ct,
                    aad: aad.as_bytes(),
                },
            )
            .map_err(|_| "the sealed value cannot be opened (wrong key or moved data)".into())
    }

    /// Seals a short text for a record or event field: URL-safe base64 of the sealed bytes.
    pub fn seal_text(&self, plain: &str, aad: &str) -> Result<String, String> {
        Ok(URL_SAFE_NO_PAD.encode(self.seal_bytes(plain.as_bytes(), aad)?))
    }

    /// Opens a text sealed with [`Sealer::seal_text`] under the same `aad`.
    pub fn open_text(&self, sealed: &str, aad: &str) -> Result<String, String> {
        let bytes = URL_SAFE_NO_PAD
            .decode(sealed.trim())
            .map_err(|_| "the sealed value is damaged")?;
        String::from_utf8(self.open_bytes(&bytes, aad)?)
            .map_err(|_| "the sealed value is damaged".into())
    }

    /// Seals a JSON object.
    pub fn seal(&self, values: &Map<String, Value>, aad: &str) -> Result<Vec<u8>, String> {
        let plain = serde_json::to_vec(values).map_err(|e| e.to_string())?;
        self.seal_bytes(&plain, aad)
    }

    /// Opens a JSON object sealed with [`Sealer::seal`] under the same `aad`.
    pub fn open(&self, sealed: &[u8], aad: &str) -> Result<Map<String, Value>, String> {
        let plain = self.open_bytes(sealed, aad)?;
        serde_json::from_slice(&plain).map_err(|e| e.to_string())
    }
}

/// A random URL-safe token of `bytes` random bytes (OAuth state, PKCE verifier).
pub fn token(bytes: usize) -> String {
    let mut b = vec![0_u8; bytes];
    rand::rng().fill(&mut b[..]);
    URL_SAFE_NO_PAD.encode(b)
}

/// Only the last four characters of a secret, the rest dots: `•••• 9012`.
pub fn mask(value: &str) -> String {
    let chars: Vec<char> = value.trim().chars().collect();
    let tail: String = chars[chars.len().saturating_sub(4)..].iter().collect();
    format!("•••• {tail}")
}

/// The environment variable of the key the Employee portal seals a bank change's account number with and the HR
/// portal opens it with, so the number crosses the event bus as ciphertext.
pub const BANK_TRANSIT_VAR: &str = "BANK_TRANSIT_KEY";

/// What a bank change's account number is bound to on its way from Employee to HR.
pub fn bank_transit_place(org: &str, employee: &str) -> String {
    format!("{org}|bank-change|{employee}")
}

/// Only digits: a full account number, not a masked one.
pub fn is_plain_number(value: &str) -> bool {
    !value.is_empty() && value.bytes().all(|b| b.is_ascii_digit())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn sealer() -> Sealer {
        Sealer::from_base64(&STANDARD.encode([7_u8; 32]), "TEST_KEY").unwrap()
    }

    #[test]
    fn seals_and_opens_bound_to_their_place() {
        let s = sealer();
        let m = json!({ "accountNumber": "123456789012" })
            .as_object()
            .unwrap()
            .clone();
        let sealed = s.seal(&m, "acme|employees|e1").unwrap();
        assert_eq!(s.open(&sealed, "acme|employees|e1").unwrap(), m);
        assert!(
            s.open(&sealed, "acme|employees|e2").is_err(),
            "another record"
        );
        assert!(
            s.open(&sealed, "globex|employees|e1").is_err(),
            "another org"
        );
        let mut bad = sealed.clone();
        *bad.last_mut().unwrap() ^= 1;
        assert!(s.open(&bad, "acme|employees|e1").is_err(), "tampered");
        assert!(s.open_bytes(&[1, 2, 3], "x").is_err(), "too short");
        assert_ne!(
            s.seal_bytes(b"x", "a").unwrap(),
            s.seal_bytes(b"x", "a").unwrap(),
            "a fresh nonce every time"
        );
        let text = s.seal_text("123456789012", "acme|bank").unwrap();
        assert!(!text.contains("123456789012"));
        assert_eq!(s.open_text(&text, "acme|bank").unwrap(), "123456789012");
        assert!(s.open_text(&text, "globex|bank").is_err(), "another org");
        assert!(s.open_text("not base64!", "acme|bank").is_err());
        assert!(is_plain_number("123456789012"));
        assert!(!is_plain_number("•••• 9012"));
        assert!(!is_plain_number(""));
        assert!(!String::from_utf8_lossy(&sealed).contains("123456789012"));
        let other = Sealer::from_base64(&STANDARD.encode([8_u8; 32]), "K").unwrap();
        assert!(
            other.open(&sealed, "acme|employees|e1").is_err(),
            "wrong key"
        );
    }

    #[test]
    fn keys_must_be_32_bytes_of_base64() {
        let err = Sealer::from_base64(&STANDARD.encode([1_u8; 16]), "HR_SEAL_KEY").unwrap_err();
        assert!(err.contains("HR_SEAL_KEY must be 32 bytes"), "{err}");
        assert!(Sealer::from_base64("not base64!", "K").is_err());
        assert!(Sealer::from_base64(DEV_KEY, "K").is_ok());
    }

    #[test]
    fn masks_and_tokens() {
        assert_eq!(mask("123456789012"), "•••• 9012");
        assert_eq!(mask("12"), "•••• 12");
        assert_eq!(token(32).len(), 43);
        assert_ne!(token(16), token(16));
    }
}
