//! An organization's rules for AI apps: on or off, read only, which portals, which tools, which apps, who, how often.

use crate::oauth::known_return;
use crate::store::{self, SAVED, coll, iso, settings_row};
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::routing::get;
use axum::{Json, Router};
use mongodb::bson::{DateTime, doc};
use portal_engine::catalog::catalog;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::{AppState, limited};
use portal_engine::mcp_access::{self, OrgSettings};
use portal_engine::records::Records;
use portal_engine::values::FieldErrors;
use serde_json::{Value, json};

/// Calls one person may make per hour in a portal: at least and at most.
const PER_HOUR: std::ops::RangeInclusive<u32> = 10..=20_000;
const MAX_LIST: usize = 100;

pub fn routes() -> Router<AppState> {
    Router::new().route("/o/{org}/mcp/settings", get(read).put(save))
}

/// The settings with who saved them last.
pub async fn shown(records: &Records, org: &str) -> ApiResult<Value> {
    let mut v = json!(mcp_access::settings(&records.db, org).await?);
    let saved = coll(&records.db, SAVED)
        .find_one(doc! { "_id": org })
        .await?
        .unwrap_or_default();
    v["savedBy"] = json!(saved.get_str("by").ok());
    v["savedAt"] = json!(saved.get_datetime("at").ok().map(|t| iso(*t)));
    Ok(v)
}

async fn read(
    State(state): State<AppState>,
    Path(org): Path<String>,
    headers: HeaderMap,
) -> ApiResult<Json<Value>> {
    state.org(&headers, &org).await?;
    Ok(Json(shown(&state.records, &org).await?))
}

/// The settings as they will be saved, or what is wrong with them.
fn check(mut s: OrgSettings) -> ApiResult<OrgSettings> {
    let mut errors = FieldErrors::new();
    let mut wrong = |field: &str, why: String| {
        errors.insert(field.into(), why);
    };
    if let Some(portals) = &mut s.portals {
        portals.sort();
        portals.dedup();
        if let Some(p) = portals.iter().find(|p| catalog().app(p).is_none()) {
            wrong("portals", format!("There is no portal {p}."));
        } else if portals.is_empty() {
            wrong(
                "portals",
                "Choose at least one portal, or turn AI apps off.".into(),
            );
        }
    }
    s.blocked_tools = tidy(&s.blocked_tools);
    if let Some(t) = s.blocked_tools.iter().find(|t| !tool_ok(t)) {
        wrong(
            "blockedTools",
            format!(
                "\"{t}\" is not a tool. Write crm.delete_record, or *.delete_record for every portal."
            ),
        );
    } else if s.blocked_tools.len() > MAX_LIST {
        wrong("blockedTools", format!("At most {MAX_LIST} tools."));
    }
    s.trusted_hosts = tidy(&s.trusted_hosts);
    if let Some(h) = s.trusted_hosts.iter().find(|h| !known_return(h)) {
        wrong(
            "trustedHosts",
            format!("\"{h}\" is not an address like claude.ai."),
        );
    } else if s.trusted_hosts.len() > MAX_LIST {
        wrong("trustedHosts", format!("At most {MAX_LIST} addresses."));
    }
    if !PER_HOUR.contains(&s.per_hour) {
        let (least, most) = (PER_HOUR.start(), PER_HOUR.end());
        wrong(
            "perHour",
            format!("Choose a number from {least} to {most}."),
        );
    }
    if errors.is_empty() {
        Ok(s)
    } else {
        Err(ApiError::invalid(errors))
    }
}

fn tidy(list: &[String]) -> Vec<String> {
    let mut out: Vec<String> = list
        .iter()
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty())
        .collect();
    out.sort();
    out.dedup();
    out
}

/// `crm.delete_record` or `*.delete_record`.
fn tool_ok(text: &str) -> bool {
    text.split_once('.').is_some_and(|(portal, tool)| {
        (portal == "*" || catalog().app(portal).is_some())
            && (1..=64).contains(&tool.len())
            && tool
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
    })
}

async fn stale(records: &Records, org: &str) -> ApiError {
    match shown(records, org).await {
        Ok(current) => ApiError::conflict(current),
        Err(e) => e,
    }
}

async fn save(
    State(state): State<AppState>,
    Path(org): Path<String>,
    headers: HeaderMap,
    Json(body): Json<OrgSettings>,
) -> ApiResult<Json<Value>> {
    let (user, access) = state.org(&headers, &org).await?;
    if limited(&user, &access) {
        return Err(ApiError::forbidden(format!(
            "Only owners and admins of {} change these rules.",
            access.name
        )));
    }
    let records = &state.records;
    let before = mcp_access::settings(&records.db, &org).await?;
    if before.version != body.version {
        return Err(stale(records, &org).await);
    }
    let mut next = check(body)?;
    next.version = before.version + 1;
    mcp_access::publish(records, json!({ "settings": [settings_row(&org, &next)] }))
        .await
        .map_err(|e| ApiError::internal(&e))?;
    // Two people saving at once: the first one's version counts.
    if mcp_access::settings(&records.db, &org).await? != next {
        return Err(stale(records, &org).await);
    }
    coll(&records.db, SAVED)
        .update_one(
            doc! { "_id": &org },
            doc! { "$set": { "by": &user.email, "at": DateTime::now() } },
        )
        .upsert(true)
        .await?;
    // For the Logs portal: what changed, as for a record.
    let (old, new) = (json!(before), json!(next));
    let changed: Vec<&String> = new
        .as_object()
        .into_iter()
        .flat_map(|n| n.keys())
        .filter(|k| *k != "version" && old[k.as_str()] != new[k.as_str()])
        .collect();
    let event =
        json!({ "id": org, "title": "Rules for AI apps", "changed": changed, "values": new });
    store::queue(records, "mcp.settings.updated", &org, &user.email, event)
        .await
        .map_err(|e| ApiError::internal(&e))?;
    Ok(Json(shown(records, &org).await?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rules_are_checked_and_tidied() {
        let ok = check(OrgSettings {
            portals: Some(vec!["hr".into(), "crm".into(), "hr".into()]),
            blocked_tools: vec![
                " *.Delete_record ".into(),
                "crm.move_lead".into(),
                String::new(),
            ],
            trusted_hosts: vec!["Claude.ai".into(), "localhost".into(), "cursor".into()],
            ..OrgSettings::default()
        })
        .unwrap();
        assert_eq!(ok.portals.unwrap(), ["crm", "hr"]);
        assert_eq!(ok.blocked_tools, ["*.delete_record", "crm.move_lead"]);
        assert_eq!(ok.trusted_hosts, ["claude.ai", "cursor", "localhost"]);

        let refused = |field: &str, change: &dyn Fn(&mut OrgSettings)| {
            let mut s = OrgSettings::default();
            change(&mut s);
            let (_, fields) = check(s).unwrap_err().extra.unwrap();
            assert!(
                fields.get(field).is_some() && fields.as_object().unwrap().len() == 1,
                "{field}: {fields}"
            );
        };
        let many = |x: &str| (0..101).map(|i| format!("{x}{i}")).collect::<Vec<_>>();
        refused("portals", &|s| s.portals = Some(vec!["nope".into()]));
        refused("portals", &|s| s.portals = Some(vec![]));
        for bad in ["delete_record", "nope.delete_record", "crm.delete record"] {
            refused("blockedTools", &|s| s.blocked_tools = vec![bad.into()]);
        }
        refused("blockedTools", &|s| s.blocked_tools = many("crm.t"));
        refused("trustedHosts", &|s| {
            s.trusted_hosts = vec!["https://claude.ai/".into()];
        });
        refused("trustedHosts", &|s| s.trusted_hosts = many("a.example"));
        refused("perHour", &|s| s.per_hour = 5);
        refused("perHour", &|s| s.per_hour = 20_001);
    }
}
