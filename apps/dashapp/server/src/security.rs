//! Request-level protections: client IP from the proxy, a per-IP rate limiter and constant-time bearer-token checks.

use axum::http::HeaderMap;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use subtle::ConstantTimeEq;

/// The client address Nginx forwards. The API is reachable only through Nginx on the private Docker network,
/// so `X-Real-IP` is trusted; without it every request shares one bucket.
pub fn client_ip(headers: &HeaderMap) -> String {
    headers
        .get("x-real-ip")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|v| !v.is_empty() && v.len() <= 45)
        .unwrap_or("unknown")
        .to_owned()
}

/// Sliding-window limiter: at most `max` hits per key within `window`.
pub struct RateLimiter {
    max: usize,
    window: Duration,
    hits: Mutex<HashMap<String, Vec<Instant>>>,
}

impl RateLimiter {
    pub fn new(max: usize, window: Duration) -> Self {
        Self {
            max,
            window,
            hits: Mutex::new(HashMap::new()),
        }
    }

    /// Records a hit. Returns `Err(seconds)` until the oldest hit leaves the window when the key is over the limit.
    pub fn check(&self, key: &str, now: Instant) -> Result<(), u64> {
        let mut hits = self
            .hits
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if hits.len() > 10_000 {
            hits.retain(|_, v| {
                v.last()
                    .is_some_and(|t| now.duration_since(*t) < self.window)
            });
        }
        let entry = hits.entry(key.to_owned()).or_default();
        entry.retain(|t| now.duration_since(*t) < self.window);
        if entry.len() >= self.max {
            let wait = self.window.saturating_sub(now.duration_since(entry[0]));
            return Err(wait.as_secs().max(1));
        }
        entry.push(now);
        Ok(())
    }
}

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
    use axum::http::HeaderValue;

    #[test]
    fn reads_real_ip_or_falls_back() {
        let mut h = HeaderMap::new();
        assert_eq!(client_ip(&h), "unknown");
        h.insert("x-real-ip", HeaderValue::from_static(" 203.0.113.9 "));
        assert_eq!(client_ip(&h), "203.0.113.9");
    }

    #[test]
    fn limits_per_key_and_recovers() {
        let rl = RateLimiter::new(2, Duration::from_secs(60));
        let t0 = Instant::now();
        assert!(rl.check("a", t0).is_ok());
        assert!(rl.check("a", t0).is_ok());
        assert_eq!(rl.check("a", t0), Err(60));
        assert!(rl.check("b", t0).is_ok());
        assert!(rl.check("a", t0 + Duration::from_secs(61)).is_ok());
    }

    #[test]
    fn checks_bearer_tokens() {
        assert!(token_matches("secret-token", Some("Bearer secret-token")));
        assert!(!token_matches("secret-token", Some("Bearer wrong")));
        assert!(!token_matches("secret-token", Some("secret-token")));
        assert!(!token_matches("secret-token", None));
    }
}
