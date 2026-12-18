//! MCP tools of Admin: what its pages do, through the same functions, so the same rules hold. The caller has the say
//! of their own role in the organization ([`Caller::of_tool`]); every write keeps its reason, and what is hard to
//! undo, or opens a door to someone, also needs `confirm: true`.

use crate::Admin;
use crate::people::{self, Ask, Caller, ProfileInput};
use crate::rbac;
use crate::routes::{self, str_of};
use portal_engine::error::ApiResult;
use portal_engine::mcp::{McpTool, ToolCall, schemars};
use portal_engine::records::RecordView;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::sync::Arc;

macro_rules! args {
    ($name:ident { $($(#[$field_doc:meta])* $field:ident: $kind:ty,)* }) => {
        #[derive(Deserialize, schemars::JsonSchema)]
        #[schemars(crate = "portal_engine::mcp::schemars")]
        #[serde(deny_unknown_fields, rename_all = "camelCase")]
        struct $name { $($(#[$field_doc])* $field: $kind,)* }
    };
}

args!(NoArgs {});
args!(ListArgs {
    /// Words in the name, email, job title or phone.
    #[serde(default)]
    q: String,
    /// active, invited, suspended or left; left out, everyone.
    #[serde(default)]
    status: String,
    /// true: only people with missing, wrong or repeated details.
    #[serde(default)]
    with_issues: bool,
});
args!(PersonArgs {
    /// The person's email.
    email: String,
});
args!(AccessArgs {
    /// invite (someone new), access (another role or other portals), suspend (locked out, can be restored), restore,
    /// or remove.
    action: String,
    /// The person's email.
    email: String,
    /// For invite and access: owner, admin or member. Only an owner makes or changes an owner.
    #[serde(default)]
    role: String,
    /// For the role member: the ids of every portal they may open (ids like crm, hr, finance).
    #[serde(default)]
    portals: Vec<String>,
    /// For invite: the person's name.
    #[serde(default)]
    name: String,
    /// For invite: keys of custom roles they get when they join.
    #[serde(default)]
    roles: Vec<String>,
});
args!(IdArgs {
    /// The record's id.
    id: String,
});
args!(ProfileArgs {
    /// The person's email.
    email: String,
    /// Only what changes: name, phone, whatsapp, dateOfBirth, city, address, bio, jobTitle, department and location
    /// (record ids), manager (an email), joinedOn.
    values: Map<String, Value>,
});
args!(MemberRolesArgs {
    /// The person's email.
    email: String,
    /// The keys of every custom role they hold from now on; an empty list takes all away.
    roles: Vec<String>,
});
args!(RoleArgs {
    /// The role to change; left out, a new one is made.
    #[serde(default)]
    id: Option<String>,
    /// name, key (new roles only), description, status (active or archived).
    values: Map<String, Value>,
});
args!(PermissionArgs {
    /// The role's id.
    id: String,
    /// Portal id to level (view, edit or manage), for every portal the role opens; the others are closed to it.
    permissions: Map<String, Value>,
});
args!(DecideArgs {
    /// The request's id.
    id: String,
    /// approve or deny. Approving a request for portals also asks for that access.
    decision: String,
});
args!(ValuesArgs {
    /// Only the values that change; list_records on the module shows the fields.
    values: Map<String, Value>,
});
args!(CategoryArgs {
    /// The category to change; left out, a new one is made.
    #[serde(default)]
    id: Option<String>,
    /// name, description, icon, sortOrder, active; for a new one also level (super, category or sub) and parent.
    values: Map<String, Value>,
});

fn why(call: &ToolCall) -> &str {
    call.reason.as_deref().unwrap_or_default()
}

fn record(view: &RecordView) -> Value {
    json!({ "id": view.id, "version": view.version, "values": view.values })
}

async fn list(call: ToolCall, a: ListArgs) -> ApiResult<Value> {
    let who = Caller::of_tool(&call).await?;
    let mut out = people::list(&call.state.records, &call.org, &who).await?;
    let q = a.q.trim().to_lowercase();
    if let Some(items) = out["items"].as_array_mut() {
        items.retain(|p| {
            let has = |k: &str| {
                p[k].as_str()
                    .is_some_and(|s| s.to_lowercase().contains(q.as_str()))
            };
            (q.is_empty() || ["name", "email", "jobTitle", "phone"].into_iter().any(has))
                && (a.status.is_empty() || p["status"] == a.status.as_str())
                && (!a.with_issues || p["issues"].as_array().is_some_and(|i| !i.is_empty()))
        });
    }
    Ok(out)
}

/// One person, without what the profile marks private.
async fn get(call: ToolCall, a: PersonArgs) -> ApiResult<Value> {
    let who = Caller::of_tool(&call).await?;
    let records = &call.state.records;
    let mut out = people::detail(records, &call.org, &who, &a.email).await?;
    let shared = out["profile"]["values"]
        .as_object()
        .map(|v| records.shareable(people::PROFILES, v));
    if let Some(values) = shared {
        out["profile"]["values"] = Value::Object(values);
    }
    Ok(out)
}

async fn change_access(call: ToolCall, a: AccessArgs) -> ApiResult<Value> {
    let who = Caller::of_tool(&call).await?;
    let input = Ask {
        action: a.action,
        email: a.email,
        name: a.name,
        role: a.role,
        portals: a.portals,
        roles: a.roles,
        reason: why(&call).to_owned(),
    };
    let asked = people::ask(&call.state.records, &call.org, &who, &input, None).await?;
    let mut out = record(&asked);
    out["note"] = json!("Asked. It takes effect once DashApp applied it; get_member shows when.");
    Ok(out)
}

async fn save_profile(call: ToolCall, a: ProfileArgs) -> ApiResult<Value> {
    let who = Caller::of_tool(&call).await?;
    who.must_manage()?;
    let input = ProfileInput {
        values: a.values,
        version: None,
        reason: why(&call).to_owned(),
    };
    let records = &call.state.records;
    let saved = people::save_profile(records, &call.org, &who, &a.email, input).await?;
    Ok(json!({ "email": a.email, "values": records.shareable(people::PROFILES, &saved.values) }))
}

async fn list_roles(call: ToolCall, _: NoArgs) -> ApiResult<Value> {
    let roles = call
        .state
        .records
        .all(&call.org, "roles", &Map::new())
        .await?;
    let items: Vec<Value> = roles
        .iter()
        .map(|r| {
            json!({ "id": r.id, "name": r.values.get("name"), "key": r.values.get("key"),
                "status": r.values.get("status"), "description": r.values.get("description"),
                "permissions": rbac::parse(r.values.get("permissions")) })
        })
        .collect();
    Ok(json!({ "items": items }))
}

async fn save_role(call: ToolCall, a: RoleArgs) -> ApiResult<Value> {
    let who = Caller::of_tool(&call).await?;
    who.must_manage()?;
    let (records, by) = (&call.state.records, who.email.as_str());
    let saved = match &a.id {
        Some(id) => routes::edit_role(records, &call.org, by, id, &a.values, None).await?,
        None => routes::add_role(records, &call.org, by, &a.values).await?,
    };
    Ok(record(&saved))
}

async fn decide(call: ToolCall, a: DecideArgs) -> ApiResult<Value> {
    let who = Caller::of_tool(&call).await?;
    let records = &call.state.records;
    let notes = Some(why(&call));
    let decided = routes::settle(records, &call.org, &who, &a.id, &a.decision, notes, None).await?;
    Ok(record(&decided))
}

async fn settings(call: ToolCall, _: NoArgs) -> ApiResult<Value> {
    let records = &call.state.records;
    let mut out = json!({});
    for (name, module) in [("branding", "branding"), ("app", "app-settings")] {
        let r = routes::settings_record(records, &call.org, module, "key", "default").await?;
        out[name] = json!(r.map(|r| r.values));
    }
    Ok(out)
}

async fn save_category(call: ToolCall, a: CategoryArgs) -> ApiResult<Value> {
    let who = Caller::of_tool(&call).await?;
    who.must_manage()?;
    let (records, by) = (&call.state.records, who.email.as_str());
    let saved = match &a.id {
        Some(id) => routes::edit_category(records, &call.org, by, id, a.values, None).await?,
        None => routes::add_category(records, &call.org, by, a.values).await?,
    };
    Ok(record(&saved))
}

pub fn tools(ext: &Arc<Admin>) -> Vec<McpTool> {
    let verifier = ext.clone();
    vec![
        McpTool::read(
            "list_members",
            "The organization's people with role, portals, status, contact details and what is missing or repeated in them.",
            list,
        ),
        McpTool::read(
            "get_member",
            "One person: profile, role, portals, custom roles and what those open, and changes of access asked for them.",
            get,
        ),
        McpTool::read(
            "get_member_history",
            "Every change of one person's details, roles and access: old and new values, who and why.",
            |call: ToolCall, a: PersonArgs| async move {
                let who = Caller::of_tool(&call).await?;
                people::history(&call.state.records, &call.org, &who, &a.email).await
            },
        ),
        McpTool::write(
            "change_member_access",
            "Ask to invite someone, change a member's role or portals, suspend, restore or remove them. Nobody changes \
             their own access, only an owner changes or makes an owner, and the last owner stays. DashApp applies it.",
            change_access,
        )
        .confirmed(),
        McpTool::write(
            "cancel_member_change",
            "Take back a change of access that still waits (its id is in get_member under waiting).",
            |call: ToolCall, a: IdArgs| async move {
                let who = Caller::of_tool(&call).await?;
                let records = &call.state.records;
                let done = people::cancel(records, &call.org, &who, &a.id, why(&call)).await?;
                Ok(record(&done))
            },
        ),
        McpTool::write(
            "save_member_profile",
            "Change a person's contact and work details. Their history keeps the old and new values.",
            save_profile,
        ),
        McpTool::write(
            "set_member_roles",
            "Set the custom roles a member holds. Nobody changes their own.",
            |call: ToolCall, a: MemberRolesArgs| async move {
                let who = Caller::of_tool(&call).await?;
                let records = &call.state.records;
                let saved =
                    people::save_roles(records, &call.org, &who, &a.email, &a.roles, why(&call))
                        .await?;
                Ok(json!({ "email": a.email, "roles": saved.values.get("roles") }))
            },
        ),
        McpTool::read(
            "list_roles",
            "The organization's custom roles and what each may do in every portal.",
            list_roles,
        ),
        McpTool::write(
            "save_role",
            "Make a custom role or change its name, description or status. set_role_permissions says what it opens.",
            save_role,
        ),
        McpTool::write(
            "set_role_permissions",
            "Set what a custom role may do in every portal. It replaces the role's whole list.",
            |call: ToolCall, a: PermissionArgs| async move {
                let who = Caller::of_tool(&call).await?;
                who.must_manage()?;
                let records = &call.state.records;
                let saved = routes::set_permissions(
                    records,
                    &call.org,
                    &who.email,
                    &a.id,
                    &a.permissions,
                    None,
                )
                .await?;
                Ok(json!({ "id": saved.id, "permissions": rbac::parse(saved.values.get("permissions")) }))
            },
        ),
        McpTool::write(
            "delete_role",
            "Delete a custom role. System roles stay.",
            |call: ToolCall, a: IdArgs| async move {
                let who = Caller::of_tool(&call).await?;
                who.must_manage()?;
                let records = &call.state.records;
                routes::remove_role(records, &call.org, &who.email, &a.id, None).await?;
                Ok(json!({ "deleted": a.id }))
            },
        )
        .confirmed(),
        McpTool::write(
            "decide_approval",
            "Approve or deny a pending request; the reason is kept as the review notes. Nobody approves their own.",
            decide,
        )
        .confirmed(),
        McpTool::read(
            "get_organization_settings",
            "The organization's branding and app settings (formats, time zone, currency, minimum age).",
            settings,
        ),
        McpTool::write(
            "save_branding",
            "Change the organization's brand: appName, tagline, colours, font, support contacts and legal links.",
            |call: ToolCall, a: ValuesArgs| async move {
                let who = Caller::of_tool(&call).await?;
                who.must_manage()?;
                let records = &call.state.records;
                routes::save_branding(records, &call.org, &who.email, a.values, None)
                    .await
                    .map(|r| record(&r))
            },
        ),
        McpTool::write(
            "save_app_settings",
            "Change dateFormat, timeFormat, timeZone, currency, weekStart, minSignupAge and header features.",
            |call: ToolCall, a: ValuesArgs| async move {
                let who = Caller::of_tool(&call).await?;
                who.must_manage()?;
                let records = &call.state.records;
                routes::save_app(records, &call.org, &who.email, a.values, None)
                    .await
                    .map(|r| record(&r))
            },
        ),
        McpTool::write(
            "save_category",
            "Make or change a category of the three-level catalogue.",
            save_category,
        ),
        McpTool::write(
            "delete_category",
            "Delete a category and everything under it.",
            |call: ToolCall, a: IdArgs| async move {
                let who = Caller::of_tool(&call).await?;
                who.must_manage()?;
                let records = &call.state.records;
                let n = routes::remove_category(records, &call.org, &who.email, &a.id, None).await?;
                Ok(json!({ "deleted": n }))
            },
        )
        .confirmed(),
        McpTool::write(
            "check_email",
            "Check that an email address is well formed and takes mail. The result is kept in the log.",
            move |call: ToolCall, a: PersonArgs| {
                let ext = verifier.clone();
                async move {
                    let who = Caller::of_tool(&call).await?;
                    who.must_manage()?;
                    let records = &call.state.records;
                    let out =
                        routes::new_check(&ext, records, &call.org, &who.email, &a.email, None)
                            .await?;
                    Ok(json!({ "email": str_of(out["record"]["values"].as_object().unwrap_or(&Map::new()), "email"),
                        "verdict": out["record"]["values"]["verdict"], "checks": out["checks"] }))
                }
            },
        ),
    ]
}
