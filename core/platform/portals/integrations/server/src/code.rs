//! Code hosting: GitHub, GitLab and Bitbucket. A test proves the token and names the account and what it reaches.

use crate::http::{Ctx, json_or_error};
use crate::oauth::value_str;
use crate::store::Conn;
use serde_json::{Value, json};

#[cfg(test)]
pub fn supported(id: &str) -> bool {
    matches!(id, "github" | "gitlab" | "bitbucket")
}

async fn call(req: reqwest::RequestBuilder) -> Result<Value, String> {
    json_or_error(req.send().await.map_err(|e| e.to_string())?).await
}

pub async fn test(ctx: &Ctx, conn: &mut Conn) -> Result<String, String> {
    let (id, name, line) = match conn.provider.id.as_str() {
        "github" => {
            let gh = |url: &str| {
                ctx.http
                    .get(ctx.url(url))
                    .bearer_auth(conn.secret("token"))
                    .header("accept", "application/vnd.github+json")
                    .header("x-github-api-version", "2026-03-10")
            };
            let me = call(gh("https://api.github.com/user"))
                .await
                .map_err(|e| format!("GitHub: {e}"))?;
            let login = value_str(&me["login"]);
            let owner = conn.cfg("owner");
            let line = if owner.is_empty() {
                format!("Signed in as {login}.")
            } else {
                // The organization or user the connection works in must be visible to the token.
                let org = call(gh(&format!("https://api.github.com/users/{owner}")))
                    .await
                    .map_err(|e| format!("GitHub: {owner}: {e}"))?;
                format!(
                    "Signed in as {login}; working in {} ({} public repositories).",
                    value_str(&org["login"]),
                    value_str(&org["public_repos"])
                )
            };
            (value_str(&me["id"]), login, line)
        }
        "gitlab" => {
            let base = conn.cfg("base_url");
            let me = call(
                ctx.http
                    .get(ctx.url(&format!("{}/api/v4/user", base.trim_end_matches('/'))))
                    .header("PRIVATE-TOKEN", conn.secret("token")),
            )
            .await
            .map_err(|e| format!("GitLab: {e}"))?;
            let user = value_str(&me["username"]);
            (
                value_str(&me["id"]),
                user.clone(),
                format!("Signed in to {base} as {user}."),
            )
        }
        "bitbucket" => {
            // Atlassian API tokens sign in with the account email; workspace and repository access tokens are
            // bearer tokens.
            let email = conn.cfg("email");
            let req = ctx.http.get(ctx.url(&format!(
                "https://api.bitbucket.org/2.0/workspaces/{}",
                conn.cfg("workspace")
            )));
            let req = if email.is_empty() {
                req.bearer_auth(conn.secret("token"))
            } else {
                req.basic_auth(email, Some(conn.secret("token")))
            };
            let ws = call(req).await.map_err(|e| format!("Bitbucket: {e}"))?;
            let name = value_str(&ws["name"]);
            (
                value_str(&ws["uuid"]),
                name.clone(),
                format!("Connected to the workspace {name}."),
            )
        }
        other => return Err(format!("{other} is not a code host.")),
    };
    conn.account.insert("id".into(), json!(id));
    conn.account.insert("name".into(), json!(name));
    Ok(line)
}
