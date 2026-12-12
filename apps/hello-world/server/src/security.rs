//! Constant-time bearer-token check for MCP.

use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

/// Compares a presented bearer token with the expected one in constant time (over fixed-length hashes).
pub fn token_matches(expected: &str, authorization: Option<&str>) -> bool {
    let Some(presented) = authorization.and_then(|h| h.strip_prefix("Bearer ")) else {
        return false;
    };
    let a = Sha256::digest(expected.as_bytes());
    let b = Sha256::digest(presented.trim().as_bytes());
    a.ct_eq(&b).into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_bearer_tokens() {
        assert!(token_matches("secret-token", Some("Bearer secret-token")));
        assert!(!token_matches("secret-token", Some("Bearer wrong")));
        assert!(!token_matches("secret-token", Some("secret-token")));
        assert!(!token_matches("secret-token", None));
    }
}
