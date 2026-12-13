//! Checks the server runs against real sources: whether a domain takes mail (DNS over HTTPS), whether a website
//! answers, and the automatic quality-score checks built on them.

use crate::Crm;
use crate::quality::{Config, Evidence, enabled_items};
use crate::rules::{self, Duplicate, text};
use serde_json::{Map, Value};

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

/// Whether the website answers with a page (any status below 400).
pub async fn website_reachable(crm: &Crm, url: &str) -> bool {
    let url = if url.starts_with("http://") || url.starts_with("https://") {
        url.to_owned()
    } else {
        format!("https://{url}")
    };
    match crm.http.get(&url).send().await {
        Ok(r) => r.status().as_u16() < 400,
        Err(_) => false,
    }
}

/// What the automatic checks found, by item key. `latest_email`: the newest email-verifier status of the lead's
/// email. `network`: whether to visit the website (left out of bulk imports).
pub struct CheckInput<'a> {
    pub values: &'a Map<String, Value>,
    pub duplicates: &'a [Duplicate],
    pub latest_email: Option<&'a str>,
}

/// The status each automatic item gets from what is known without the network (website: None, decided later).
pub fn offline_status(check: &str, input: &CheckInput) -> Option<Evidence> {
    let v = input.values;
    match check {
        "crm-uniqueness" => Some(if input.duplicates.is_empty() {
            Evidence::Verified
        } else {
            Evidence::Failed
        }),
        "has-phone" => Some(
            if text(v, "phone").is_some() || text(v, "whatsapp").is_some() {
                Evidence::Verified
            } else {
                Evidence::Failed
            },
        ),
        "has-social-profile" => Some(if text(v, "socialProfile").is_some() {
            Evidence::Verified
        } else {
            Evidence::Failed
        }),
        "email-deliverable" => Some(match (text(v, "email"), input.latest_email) {
            (None, _) => Evidence::Failed,
            (Some(_), Some("valid" | "risky")) => Evidence::Verified,
            (Some(_), Some("invalid")) => Evidence::Failed,
            (Some(_), _) => Evidence::Pending,
        }),
        "website-reachable" if text(v, "website").is_none() => Some(Evidence::Failed),
        _ => None,
    }
}

/// Runs every automatic check of the model's enabled items; answers item key → status.
pub async fn run(
    crm: Option<&Crm>,
    cfg: &Config,
    input: &CheckInput<'_>,
) -> Vec<(String, Evidence, String)> {
    let mut out = Vec::new();
    for item in enabled_items(cfg)
        .into_iter()
        .filter(|i| i.auto_check != "none")
    {
        let found = match offline_status(&item.auto_check, input) {
            Some(s) => Some(s),
            None if item.auto_check == "website-reachable" => {
                match (crm, text(input.values, "website")) {
                    (Some(c), Some(url)) => Some(if website_reachable(c, &url).await {
                        Evidence::Verified
                    } else {
                        Evidence::Failed
                    }),
                    _ => None,
                }
            }
            None => None,
        };
        if let Some(status) = found {
            let note = match (item.auto_check.as_str(), status) {
                ("crm-uniqueness", Evidence::Failed) => input
                    .duplicates
                    .first()
                    .map(rules::duplicate_message)
                    .unwrap_or_default(),
                ("crm-uniqueness", _) => "No other lead shares its phone, email or website.".into(),
                ("email-deliverable", Evidence::Pending) => {
                    "Check the email with the email verifier.".into()
                }
                ("website-reachable", Evidence::Verified) => "The website answered.".into(),
                ("website-reachable", Evidence::Failed) => {
                    "No website, or it did not answer.".into()
                }
                _ => String::new(),
            };
            out.push((item.key, status, note));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn offline_checks() {
        let v = json!({ "name": "A", "phone": "+91 98765 43210", "email": "a@b.co" })
            .as_object()
            .unwrap()
            .clone();
        let none = CheckInput {
            values: &v,
            duplicates: &[],
            latest_email: None,
        };
        assert_eq!(
            offline_status("crm-uniqueness", &none),
            Some(Evidence::Verified)
        );
        assert_eq!(offline_status("has-phone", &none), Some(Evidence::Verified));
        assert_eq!(
            offline_status("has-social-profile", &none),
            Some(Evidence::Failed)
        );
        assert_eq!(
            offline_status("email-deliverable", &none),
            Some(Evidence::Pending)
        );
        assert_eq!(
            offline_status("website-reachable", &none),
            Some(Evidence::Failed)
        );
        assert_eq!(offline_status("none", &none), None);
        let dup = [Duplicate {
            id: "x".into(),
            name: "B".into(),
            matched: "phone".into(),
            value: "9876543210".into(),
        }];
        let with = CheckInput {
            values: &v,
            duplicates: &dup,
            latest_email: Some("valid"),
        };
        assert_eq!(
            offline_status("crm-uniqueness", &with),
            Some(Evidence::Failed)
        );
        assert_eq!(
            offline_status("email-deliverable", &with),
            Some(Evidence::Verified)
        );
        let bad = CheckInput {
            values: &v,
            duplicates: &[],
            latest_email: Some("invalid"),
        };
        assert_eq!(
            offline_status("email-deliverable", &bad),
            Some(Evidence::Failed)
        );
    }
}
