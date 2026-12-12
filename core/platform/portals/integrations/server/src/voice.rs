//! Plivo and Vobiz fetch call instructions from an answer URL. Integrations serves it, signed and short-lived, so it
//! connects only the call it was made for.

use hmac::{Hmac, KeyInit, Mac};
use sha2::{Digest, Sha256};
use std::sync::OnceLock;

struct Signer {
    origin: String,
    key: Vec<u8>,
}

static SIGNER: OnceLock<Signer> = OnceLock::new();
const LIFETIME: i64 = 15 * 60;

pub fn init(origin: &str, secret: &[u8]) {
    let key = Sha256::new()
        .chain_update(b"dashapp-voice-answer")
        .chain_update(secret)
        .finalize()
        .to_vec();
    let _ = SIGNER.set(Signer {
        origin: origin.trim_end_matches('/').to_owned(),
        key,
    });
}

fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn sign(key: &[u8], from: &str, to: &str, exp: i64) -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(key).expect("any key length");
    mac.update(format!("{from}|{to}|{exp}").as_bytes());
    hex::encode(mac.finalize().into_bytes())
}

pub fn answer_url(from: &str, to: &str) -> Option<String> {
    let s = SIGNER.get()?;
    let exp = now() + LIFETIME;
    let q = url::form_urlencoded::Serializer::new(String::new())
        .append_pair("from", from)
        .append_pair("to", to)
        .append_pair("exp", &exp.to_string())
        .append_pair("sig", &sign(&s.key, from, to, exp))
        .finish();
    Some(format!("{}/api/voice/answer?{q}", s.origin))
}

/// The call XML for a valid, unexpired signature.
pub fn answer(from: &str, to: &str, exp: i64, sig: &str) -> Option<String> {
    let s = SIGNER.get()?;
    let expected = sign(&s.key, from, to, exp);
    let same: bool = subtle_eq(expected.as_bytes(), sig.as_bytes());
    if !same || exp < now() {
        return None;
    }
    let digits: String = to.chars().filter(char::is_ascii_digit).collect();
    let caller: String = from.chars().filter(char::is_ascii_digit).collect();
    Some(format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?><Response><Dial callerId=\"{caller}\"><Number>{digits}</Number></Dial></Response>"
    ))
}

fn subtle_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0_u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn signed_and_expiring() {
        init("https://integrations.dashapp.cloud/", b"k");
        let url = answer_url("911234567890", "+919876543210").unwrap();
        assert!(url.starts_with("https://integrations.dashapp.cloud/api/voice/answer?from=911234567890&to=%2B919876543210&exp="));
        let q: std::collections::HashMap<String, String> = url::Url::parse(&url)
            .unwrap()
            .query_pairs()
            .into_owned()
            .collect();
        let exp: i64 = q["exp"].parse().unwrap();
        let xml = answer(&q["from"], &q["to"], exp, &q["sig"]).unwrap();
        assert!(
            xml.contains("<Dial callerId=\"911234567890\"><Number>919876543210</Number></Dial>")
        );
        assert!(
            answer(&q["from"], "+919999999999", exp, &q["sig"]).is_none(),
            "another number"
        );
        assert!(
            answer(&q["from"], &q["to"], exp + 1, &q["sig"]).is_none(),
            "changed expiry"
        );
        let old = now() - 1;
        let s = SIGNER.get().unwrap();
        assert!(
            answer("1", "2", old, &sign(&s.key, "1", "2", old)).is_none(),
            "expired"
        );
    }
}
