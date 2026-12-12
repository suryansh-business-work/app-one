//! A small in-memory rate limiter for routes anyone may call (public website forms, analytics ingest, pop-up views):
//! a fixed window per client IP and per organization. It lives in the portal's memory only, so the counts restart
//! with the container and are per container (one container per portal today). It holds at most `cap` keys: when
//! full it first drops finished windows; if it is still full, a new IP is not tracked (its organization's limit
//! still applies), so a flood of addresses cannot grow memory or lock out everyone else.

use crate::error::ApiError;
use axum::http::{HeaderMap, StatusCode};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// How many requests one key may make per window.
#[derive(Debug, Clone, Copy)]
pub struct Limit {
    pub per_ip: u32,
    pub per_org: u32,
    pub window: Duration,
}

impl Limit {
    pub const fn per_minute(per_ip: u32, per_org: u32) -> Self {
        Self {
            per_ip,
            per_org,
            window: Duration::from_secs(60),
        }
    }
}

/// Fixed-window counters, keyed `<scope>|ip|<address>` and `<scope>|org|<slug>`.
pub struct RateLimiter {
    cap: usize,
    windows: Mutex<HashMap<String, (Instant, u32)>>,
}

impl Default for RateLimiter {
    fn default() -> Self {
        Self::new(DEFAULT_CAP)
    }
}

/// The most keys a limiter holds by default (about 100 bytes each).
pub const DEFAULT_CAP: usize = 50_000;

impl RateLimiter {
    pub fn new(cap: usize) -> Self {
        Self {
            cap: cap.max(2),
            windows: Mutex::new(HashMap::new()),
        }
    }

    /// Counts one request of `scope` from `ip` for `org`; 429 once either limit is used up in this window.
    pub fn check(
        &self,
        scope: &str,
        ip: Option<&str>,
        org: &str,
        limit: Limit,
    ) -> Result<(), ApiError> {
        self.check_at(scope, ip, org, limit, Instant::now())
    }

    fn check_at(
        &self,
        scope: &str,
        ip: Option<&str>,
        org: &str,
        limit: Limit,
        now: Instant,
    ) -> Result<(), ApiError> {
        let mut map = self
            .windows
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let org_ok = Self::hit(
            &mut map,
            self.cap,
            format!("{scope}|org|{org}"),
            limit.per_org,
            limit.window,
            now,
            true,
        );
        let ip_ok = ip.is_none_or(|ip| {
            Self::hit(
                &mut map,
                self.cap,
                format!("{scope}|ip|{ip}"),
                limit.per_ip,
                limit.window,
                now,
                false,
            )
        });
        if org_ok && ip_ok {
            Ok(())
        } else {
            Err(ApiError::new(
                StatusCode::TOO_MANY_REQUESTS,
                "Too many requests. Wait a minute and try again.",
            ))
        }
    }

    /// Counts one request for `key`; false when it is over `max`. `must_track` keys are added even when full.
    fn hit(
        map: &mut HashMap<String, (Instant, u32)>,
        cap: usize,
        key: String,
        max: u32,
        window: Duration,
        now: Instant,
        must_track: bool,
    ) -> bool {
        if !map.contains_key(&key) && map.len() >= cap {
            map.retain(|_, (start, _)| now.duration_since(*start) < window);
            if map.len() >= cap && !must_track {
                return true;
            }
        }
        let entry = map.entry(key).or_insert((now, 0));
        if now.duration_since(entry.0) >= window {
            *entry = (now, 0);
        }
        entry.1 = entry.1.saturating_add(1);
        entry.1 <= max
    }

    #[cfg(test)]
    fn len(&self) -> usize {
        self.windows.lock().unwrap().len()
    }
}

/// The client's address as the reverse proxy saw it: `X-Real-IP` (nginx sets it to `$remote_addr`), else the first
/// `X-Forwarded-For` hop. None when neither is sent (a direct call in development or tests).
pub fn client_ip(headers: &HeaderMap) -> Option<String> {
    let header = |name: &str| {
        headers
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(str::trim)
            .filter(|v| !v.is_empty() && v.len() <= 64)
    };
    header("x-real-ip")
        .or_else(|| {
            header("x-forwarded-for")
                .and_then(|v| v.split(',').next())
                .map(str::trim)
        })
        .map(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;

    const LIMIT: Limit = Limit {
        per_ip: 3,
        per_org: 5,
        window: Duration::from_secs(60),
    };

    #[test]
    fn limits_each_ip_and_each_organization_per_window() {
        let rl = RateLimiter::new(100);
        let t0 = Instant::now();
        for _ in 0..3 {
            assert!(
                rl.check_at("apply", Some("1.1.1.1"), "acme", LIMIT, t0)
                    .is_ok()
            );
        }
        let err = rl
            .check_at("apply", Some("1.1.1.1"), "acme", LIMIT, t0)
            .unwrap_err();
        assert_eq!(err.status, StatusCode::TOO_MANY_REQUESTS);
        // Another address still gets in until the organization's limit (5, the refused request included).
        assert!(
            rl.check_at("apply", Some("2.2.2.2"), "acme", LIMIT, t0)
                .is_ok()
        );
        assert!(
            rl.check_at("apply", Some("3.3.3.3"), "acme", LIMIT, t0)
                .is_err()
        );
        // Another organization and another scope count apart.
        assert!(
            rl.check_at("apply", Some("2.2.2.2"), "globex", LIMIT, t0)
                .is_ok()
        );
        assert!(
            rl.check_at("contact", Some("1.1.1.1"), "acme", LIMIT, t0)
                .is_ok()
        );
        // A new window starts over.
        let later = t0 + Duration::from_secs(61);
        assert!(
            rl.check_at("apply", Some("1.1.1.1"), "acme", LIMIT, later)
                .is_ok()
        );
    }

    #[test]
    fn stays_within_its_cap() {
        let rl = RateLimiter::new(10);
        let t0 = Instant::now();
        let wide = Limit::per_minute(5, 1000);
        for i in 0..100 {
            assert!(
                rl.check_at("s", Some(&format!("10.0.0.{i}")), "acme", wide, t0)
                    .is_ok()
            );
        }
        assert!(rl.len() <= 10, "{}", rl.len());
        // Finished windows make room again.
        let later = t0 + Duration::from_secs(120);
        for _ in 0..5 {
            assert!(
                rl.check_at("s", Some("10.9.9.9"), "acme", wide, later)
                    .is_ok()
            );
        }
        assert!(
            rl.check_at("s", Some("10.9.9.9"), "acme", wide, later)
                .is_err()
        );
    }

    #[test]
    fn reads_the_client_address_from_the_proxy() {
        let mut h = HeaderMap::new();
        assert_eq!(client_ip(&h), None);
        h.insert("x-forwarded-for", "9.9.9.9, 10.0.0.1".parse().unwrap());
        assert_eq!(client_ip(&h).as_deref(), Some("9.9.9.9"));
        h.insert("x-real-ip", "8.8.8.8".parse().unwrap());
        assert_eq!(client_ip(&h).as_deref(), Some("8.8.8.8"));
    }
}
