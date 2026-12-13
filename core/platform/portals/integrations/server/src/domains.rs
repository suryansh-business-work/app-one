//! Domain control: Cloudflare, Hostinger, GoDaddy and DigitalOcean. A test proves the token and lists the domains it
//! reaches, so a token that can sign in but sees no zone is caught before anything relies on it.

use crate::http::{Ctx, json_or_error};
use crate::oauth::value_str;
use crate::store::Conn;
use serde_json::{Value, json};

#[cfg(test)]
pub fn supported(id: &str) -> bool {
    matches!(id, "cloudflare" | "hostinger" | "godaddy" | "digitalocean")
}

async fn call(req: reqwest::RequestBuilder) -> Result<Value, String> {
    json_or_error(req.send().await.map_err(|e| e.to_string())?).await
}

/// "a.com, b.com and 3 more", or a note that nothing is reachable.
pub fn listed(names: &[String]) -> String {
    match names.len() {
        0 => "no domains yet".into(),
        1..=3 => names.join(", "),
        n => format!("{} and {} more", names[..3].join(", "), n - 3),
    }
}

fn plural(n: usize, one: &str) -> String {
    if n == 1 {
        format!("1 {one}")
    } else {
        format!("{n} {one}s")
    }
}

pub async fn test(ctx: &Ctx, conn: &mut Conn) -> Result<String, String> {
    let (id, name, line) = match conn.provider.id.as_str() {
        "cloudflare" => cloudflare(ctx, conn).await?,
        "hostinger" => {
            let list = call(
                ctx.http
                    .get(ctx.url("https://developers.hostinger.com/api/domains/v1/portfolio"))
                    .bearer_auth(conn.secret("api_token")),
            )
            .await
            .map_err(|e| format!("Hostinger: {e}"))?;
            let names: Vec<String> = list
                .as_array()
                .into_iter()
                .flatten()
                .filter(|d| d["status"] == "active" && d["domain"].is_string())
                .map(|d| value_str(&d["domain"]))
                .collect();
            (
                String::new(),
                "Hostinger".to_owned(),
                format!(
                    "The token works: {} ({}).",
                    plural(names.len(), "active domain"),
                    listed(&names)
                ),
            )
        }
        "godaddy" => {
            let host = if conn.cfg("environment") == "ote" {
                "https://api.ote-godaddy.com"
            } else {
                "https://api.godaddy.com"
            };
            let secret = conn.secret("api_secret");
            let req = ctx
                .http
                .get(ctx.url(&format!("{host}/v1/domains?limit=100&statuses=ACTIVE")));
            // A personal access token is a bearer token; the older key and secret pair signs with sso-key.
            let req = if secret.is_empty() {
                req.bearer_auth(conn.secret("api_key"))
            } else {
                req.header(
                    "Authorization",
                    format!("sso-key {}:{secret}", conn.secret("api_key")),
                )
            };
            let list = call(req).await.map_err(|e| {
                if e.starts_with("403") {
                    format!(
                        "GoDaddy: {e}. GoDaddy opens its API only to accounts holding at least one domain, and a \
                         personal access token needs the domains.domain:read scope."
                    )
                } else {
                    format!("GoDaddy: {e}")
                }
            })?;
            let names: Vec<String> = list
                .as_array()
                .into_iter()
                .flatten()
                .map(|d| value_str(&d["domain"]))
                .collect();
            (
                String::new(),
                "GoDaddy".to_owned(),
                format!(
                    "The credentials work: {}{} ({}).",
                    plural(names.len(), "active domain"),
                    if names.len() == 100 { " or more" } else { "" },
                    listed(&names)
                ),
            )
        }
        "digitalocean" => {
            let body = call(
                ctx.http
                    .get(ctx.url("https://api.digitalocean.com/v2/domains?per_page=200"))
                    .bearer_auth(conn.secret("token")),
            )
            .await
            .map_err(|e| {
                if e.starts_with("403") {
                    format!("DigitalOcean: {e}. The token needs the domain read scope.")
                } else {
                    format!("DigitalOcean: {e}")
                }
            })?;
            let names: Vec<String> = body["domains"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|d| value_str(&d["name"]))
                .collect();
            let total = body["meta"]["total"]
                .as_u64()
                .map_or(names.len(), |n| n as usize);
            (
                String::new(),
                "DigitalOcean".to_owned(),
                format!(
                    "The token works: {} ({}).",
                    plural(total, "domain"),
                    listed(&names)
                ),
            )
        }
        other => return Err(format!("{other} is not a DNS provider.")),
    };
    if !id.is_empty() {
        conn.account.insert("id".into(), json!(id));
    }
    conn.account.insert("name".into(), json!(name));
    Ok(line)
}

/// Cloudflare: verify the token (user or account owned), then list the zones it can see.
async fn cloudflare(ctx: &Ctx, conn: &Conn) -> Result<(String, String, String), String> {
    let token = conn.secret("api_token");
    let account = conn.cfg("account_id");
    let verify = if account.is_empty() {
        "https://api.cloudflare.com/client/v4/user/tokens/verify".to_owned()
    } else {
        format!("https://api.cloudflare.com/client/v4/accounts/{account}/tokens/verify")
    };
    let v = call(ctx.http.get(ctx.url(&verify)).bearer_auth(&token))
        .await
        .map_err(|e| format!("Cloudflare: {e}"))?;
    let status = value_str(&v["result"]["status"]);
    if v["success"] != true || status != "active" {
        return Err(format!(
            "Cloudflare: the token is {}.",
            if status.is_empty() {
                "not valid"
            } else {
                status.as_str()
            }
        ));
    }
    let mut zones = ctx
        .http
        .get(ctx.url("https://api.cloudflare.com/client/v4/zones"))
        .query(&[("per_page", "50")])
        .bearer_auth(&token);
    if !account.is_empty() {
        zones = zones.query(&[("account.id", account.as_str())]);
    }
    let z = call(zones).await.map_err(|e| {
        format!("Cloudflare: the token is active but cannot list zones ({e}). Give it Zone: Read and DNS: Edit.")
    })?;
    let list = z["result"].as_array().cloned().unwrap_or_default();
    let names: Vec<String> = list.iter().map(|d| value_str(&d["name"])).collect();
    let total = z["result_info"]["total_count"]
        .as_u64()
        .map_or(names.len(), |n| n as usize);
    let owner = list
        .first()
        .map(|d| value_str(&d["account"]["name"]))
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| "Cloudflare".to_owned());
    Ok((
        value_str(&v["result"]["id"]),
        owner,
        format!(
            "The token is active: {} ({}).",
            plural(total, "zone"),
            listed(&names)
        ),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_domains_briefly() {
        let n = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(listed(&[]), "no domains yet");
        assert_eq!(listed(&n(&["a.com", "b.in"])), "a.com, b.in");
        assert_eq!(
            listed(&n(&["a.com", "b.in", "c.io", "d.dev", "e.app"])),
            "a.com, b.in, c.io and 2 more"
        );
        assert_eq!(plural(1, "zone"), "1 zone");
        assert_eq!(plural(3, "zone"), "3 zones");
        assert!(supported("godaddy") && !supported("namecheap"));
    }
}
