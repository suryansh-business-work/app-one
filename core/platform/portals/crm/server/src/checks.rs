//! Whether a domain takes mail, asked over DNS-over-HTTPS.

use crate::Crm;
use serde_json::Value;

/// Whether `domain` has a mail server (an MX record): Some(true) or Some(false), None when DNS did not answer.
pub async fn has_mail_server(crm: &Crm, domain: &str) -> Option<bool> {
    if domain.is_empty() {
        return Some(false);
    }
    let res = crm
        .http
        .get(&crm.dns)
        .query(&[("name", domain), ("type", "MX")])
        .header("accept", "application/dns-json")
        .send()
        .await
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    let body: Value = res.json().await.ok()?;
    match body.get("Status").and_then(Value::as_i64) {
        // NXDOMAIN: the domain does not exist.
        Some(3) => Some(false),
        Some(0) => Some(
            body.get("Answer")
                .and_then(Value::as_array)
                .is_some_and(|a| {
                    a.iter()
                        .any(|r| r.get("type").and_then(Value::as_i64) == Some(15))
                }),
        ),
        _ => None,
    }
}
