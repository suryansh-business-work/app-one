//! App stores and app builds: Apple App Store Connect (an ES256-signed token per request), Google Play (a service
//! account's RS256-signed assertion traded for an access token) and Expo EAS (an access token on its GraphQL API).
//! A test proves the credentials reach the team, app or account.

use crate::http::{Ctx, json_or_error};
use crate::oauth::value_str;
use crate::store::Conn;
use jsonwebtoken::{Algorithm, EncodingKey, Header, encode};
use serde_json::{Value, json};
use std::time::{SystemTime, UNIX_EPOCH};

#[cfg(test)]
pub fn supported(id: &str) -> bool {
    matches!(id, "app-store-connect" | "google-play" | "expo")
}

pub fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

/// A PEM key however it was pasted: a password field drops the line breaks, and a bare .p8 body has no markers.
/// Rebuilt with the body in 64-character lines.
pub fn pem(pasted: &str) -> String {
    let t = pasted.trim();
    let (label, body) = match t
        .strip_prefix("-----BEGIN ")
        .and_then(|r| r.split_once("-----"))
    {
        Some((label, rest)) => (
            label.to_owned(),
            rest.split("-----END").next().unwrap_or_default(),
        ),
        None => ("PRIVATE KEY".to_owned(), t),
    };
    let body: String = body.chars().filter(|c| !c.is_whitespace()).collect();
    let lines: Vec<&str> = body
        .as_bytes()
        .chunks(64)
        .map(|c| std::str::from_utf8(c).unwrap_or_default())
        .collect();
    format!(
        "-----BEGIN {label}-----\n{}\n-----END {label}-----\n",
        lines.join("\n")
    )
}

/// App Store Connect rejects tokens that live longer than 20 minutes; this one lives 10.
pub fn app_store_token(conn: &Conn, now: u64) -> Result<String, String> {
    let mut header = Header::new(Algorithm::ES256);
    header.kid = Some(conn.cfg("key_id"));
    header.typ = Some("JWT".into());
    let issuer = conn.cfg("issuer_id");
    // Team keys name their issuer; individual keys say `sub: user` instead.
    let claims = if issuer.is_empty() {
        json!({ "sub": "user", "iat": now, "exp": now + 600, "aud": "appstoreconnect-v1" })
    } else {
        json!({ "iss": issuer, "iat": now, "exp": now + 600, "aud": "appstoreconnect-v1" })
    };
    let key = EncodingKey::from_ec_pem(pem(&conn.secret("private_key")).as_bytes())
        .map_err(|_| "The private key is not the .p8 file's contents.".to_owned())?;
    encode(&header, &claims, &key).map_err(|e| format!("Could not sign the token: {e}"))
}

/// The service account's JSON key, checked.
pub fn service_account(conn: &Conn) -> Result<Value, String> {
    let v: Value = serde_json::from_str(conn.secret("service_account_json").trim())
        .map_err(|_| "Paste the whole service account JSON key.".to_owned())?;
    if v["type"] != "service_account"
        || !v["client_email"].is_string()
        || !v["private_key"].is_string()
    {
        return Err("This JSON is not a service account key.".into());
    }
    Ok(v)
}

/// The signed assertion a service account trades for an access token (RFC 7523).
pub fn google_assertion(account: &Value, scope: &str, now: u64) -> Result<String, String> {
    let mut header = Header::new(Algorithm::RS256);
    header.kid = account["private_key_id"].as_str().map(str::to_owned);
    let claims = json!({
        "iss": account["client_email"],
        "scope": scope,
        "aud": "https://oauth2.googleapis.com/token",
        "iat": now,
        "exp": now + 3600,
    });
    let key = EncodingKey::from_rsa_pem(value_str(&account["private_key"]).as_bytes())
        .map_err(|_| "The service account's private key is damaged.".to_owned())?;
    encode(&header, &claims, &key).map_err(|e| format!("Could not sign the assertion: {e}"))
}

/// An access token for one Google API, traded for the service account's assertion.
pub async fn google_token(ctx: &Ctx, account: &Value, scope: &str) -> Result<String, String> {
    let assertion = google_assertion(account, scope, unix_now())?;
    let v = json_or_error(
        ctx.http
            .post(ctx.url("https://oauth2.googleapis.com/token"))
            .form(&[
                ("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer"),
                ("assertion", assertion.as_str()),
            ])
            .send()
            .await
            .map_err(|e| e.to_string())?,
    )
    .await
    .map_err(|e| format!("Google sign-in: {e}"))?;
    Ok(value_str(&v["access_token"]))
}

pub async fn test(ctx: &Ctx, conn: &mut Conn) -> Result<String, String> {
    match conn.provider.id.as_str() {
        "app-store-connect" => {
            let token = app_store_token(conn, unix_now())?;
            let v = json_or_error(
                ctx.http
                    .get(ctx.url(
                        "https://api.appstoreconnect.apple.com/v1/apps?limit=1&fields[apps]=name,bundleId",
                    ))
                    .bearer_auth(token)
                    .send()
                    .await
                    .map_err(|e| e.to_string())?,
            )
            .await
            .map_err(|e| format!("App Store Connect: {e}"))?;
            let total = v["meta"]["paging"]["total"].as_u64().unwrap_or(0);
            let first = value_str(&v["data"][0]["attributes"]["name"]);
            Ok(if first.is_empty() {
                "The key works; the team has no apps yet.".into()
            } else {
                format!("The key works: {total} apps, {first} among them.")
            })
        }
        "google-play" => {
            let account = service_account(conn)?;
            let token = google_token(
                ctx,
                &account,
                "https://www.googleapis.com/auth/androidpublisher",
            )
            .await?;
            let package = conn.cfg("package_name");
            // Read-only: an edit would close one a release pipeline has open.
            json_or_error(
                ctx.http
                    .get(ctx.url(&format!(
                        "https://androidpublisher.googleapis.com/androidpublisher/v3/applications/{package}/reviews?maxResults=1"
                    )))
                    .bearer_auth(token)
                    .send()
                    .await
                    .map_err(|e| e.to_string())?,
            )
            .await
            .map_err(|e| {
                format!(
                    "Google Play: {e} (invite {} in Play Console > Users and permissions, with access to {package})",
                    value_str(&account["client_email"])
                )
            })?;
            conn.account
                .insert("name".into(), account["client_email"].clone());
            Ok(format!(
                "{} can reach {package}.",
                value_str(&account["client_email"])
            ))
        }
        "expo" => {
            let v = json_or_error(
                ctx.http
                    .post(ctx.url("https://api.expo.dev/graphql"))
                    .bearer_auth(conn.secret("access_token"))
                    .json(&json!({ "query": "{ meActor { __typename id displayName accounts { name } } }" }))
                    .send()
                    .await
                    .map_err(|e| e.to_string())?,
            )
            .await
            .map_err(|e| format!("Expo: {e}"))?;
            let me = &v["data"]["meActor"];
            if me.is_null() {
                return Err("Expo did not accept the access token.".into());
            }
            let accounts: Vec<String> = me["accounts"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|a| value_str(&a["name"]))
                .collect();
            let account = conn.cfg("account");
            if !account.is_empty() && !accounts.contains(&account) {
                return Err(format!(
                    "The token works but cannot reach the account {account} (it reaches {}).",
                    accounts.join(", ")
                ));
            }
            conn.account.insert("id".into(), me["id"].clone());
            conn.account
                .insert("name".into(), me["displayName"].clone());
            Ok(format!(
                "Signed in as {} ({}).",
                value_str(&me["displayName"]),
                value_str(&me["__typename"]).to_lowercase()
            ))
        }
        other => Err(format!("{other} is not an app store.")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rebuilds_pasted_keys() {
        let body = "A".repeat(70);
        let want = format!(
            "-----BEGIN PRIVATE KEY-----\n{}\n{}\n-----END PRIVATE KEY-----\n",
            &body[..64],
            &body[64..]
        );
        // Line breaks lost in a password field, kept, or no markers at all.
        assert_eq!(
            pem(&format!(
                "-----BEGIN PRIVATE KEY-----{body}-----END PRIVATE KEY-----"
            )),
            want
        );
        assert_eq!(
            pem(&format!(
                "  -----BEGIN PRIVATE KEY-----\r\n{}\r\n{}\r\n-----END PRIVATE KEY-----\r\n",
                &body[..40],
                &body[40..]
            )),
            want
        );
        assert_eq!(pem(&body), want);
        assert!(
            pem("-----BEGIN EC PRIVATE KEY-----\nAB\n-----END EC PRIVATE KEY-----")
                .starts_with("-----BEGIN EC PRIVATE KEY-----\nAB\n")
        );
        assert!(supported("expo") && !supported("testflight"));
    }
}
