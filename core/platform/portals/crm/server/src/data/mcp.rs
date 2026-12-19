//! MCP tools of the CRM data catalogues, next to the engine's generic record tools (which already list, read,
//! create, update and delete `call-scripts`, with the length rules, and read `services-offered`, `option-lists`
//! and `option-list-values`).

use super::call_prompts;
use super::options::{self, ListChange, NewList, OptionInput};
use super::services::{self, NewServices, ServiceChange, ServiceFilter};
use portal_engine::mcp::{McpTool, ToolCall};
use serde::Deserialize;
use serde_json::json;

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct PromptListArgs {
    /// Matched against the name, description and static content.
    #[serde(default)]
    search: Option<String>,
    /// Only active (true) or inactive (false) prompts.
    #[serde(default)]
    active: Option<bool>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct PromptIdArgs {
    /// The call prompt's id (a `call-scripts` record).
    prompt_id: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct ServiceUpdateArgs {
    /// The service's id.
    service_id: String,
    /// The fields to change.
    changes: ServiceChange,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct ServiceIdArgs {
    service_id: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct TitlesArgs {
    /// A lead type (`leads.leadType` value), e.g. "business".
    lead_type: String,
    /// Only titles of this group.
    #[serde(default)]
    group: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct NoArgs {}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct ListKeyArgs {
    /// The list's key, e.g. "amenities" (from list_option_lists).
    list: String,
    /// Also the switched-off entries.
    #[serde(default)]
    include_inactive: bool,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct UpdateListArgs {
    list: String,
    changes: ListChange,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct DeleteListArgs {
    list: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct SaveValueArgs {
    /// The list's key.
    list: String,
    /// The entry to change; omit to add a new one.
    #[serde(default)]
    value_id: Option<String>,
    /// The name, place and active switch (a new entry needs a name).
    value: OptionInput,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct ValueIdArgs {
    list: String,
    value_id: String,
    /// The entry (by name) that the leads with the deleted one get instead; needed when leads have it.
    #[serde(default)]
    move_to: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct SeedArgs {
    list: String,
    /// Starter names, saved in this order only while the list is empty.
    names: Vec<String>,
}

pub fn tools() -> Vec<McpTool> {
    vec![
        McpTool::read(
            "list_call_prompts",
            "The CRM's AI call prompts (static content): name, description, language, lead type, the content and whether it is active; active ones first, then by name.",
            |call: ToolCall, a: PromptListArgs| async move {
                let items = call_prompts::list(&call.state.records, &call.org, a.search.as_deref(), a.active).await?;
                Ok(json!({ "items": items }))
            },
        ),
        McpTool::read(
            "get_call_prompt_context",
            "The static content and language an AI call speaks from, for an active call prompt (404 for an inactive or missing one).",
            |call: ToolCall, a: PromptIdArgs| async move {
                call_prompts::context(&call.state.records, &call.org, &a.prompt_id).await
            },
        ),
        McpTool::read(
            "list_services_offered",
            "The services offered catalogue, by group, sub-group, active and lead type, with a title search; in catalogue order (sort order, then title). Also answers the groups in use and the lead types.",
            |call: ToolCall, a: ServiceFilter| async move {
                let items = services::list(&call.state.records, &call.org, &a).await?;
                let mut out = services::groups(&call.state.records, &call.org).await?;
                out["items"] = json!(items);
                Ok(out)
            },
        ),
        McpTool::read(
            "list_service_titles_for_lead_type",
            "The active service titles a lead form of one lead type offers (optionally of one group), in catalogue order.",
            |call: ToolCall, a: TitlesArgs| async move {
                services::check_lead_type(&call.state.records, &call.org, &a.lead_type)?;
                let titles = services::titles_for(&call.state.records, &call.org, &a.lead_type, a.group).await?;
                Ok(json!({ "titles": titles }))
            },
        ),
        McpTool::write(
            "create_services_offered",
            "Adds one or many service titles under one group (and optional sub-group) for the lead types picked (every type when omitted). Titles already in that group are skipped, repeats are dropped.",
            |call: ToolCall, a: NewServices| async move {
                services::create_many(&call.state.records, &call.org, &a, &call.actor.email).await
            },
        ),
        McpTool::write(
            "update_service_offered",
            "Changes a service's title (refused when the group already has it), active switch, sort order or lead types (at least one). The group stays.",
            |call: ToolCall, a: ServiceUpdateArgs| async move {
                services::update(&call.state.records, &call.org, &a.service_id, &a.changes, &call.actor.email).await
            },
        ),
        McpTool::write(
            "delete_service_offered",
            "Deletes a service from the catalogue; lead forms stop offering it, leads keep what they hold. Ask the user first.",
            |call: ToolCall, a: ServiceIdArgs| async move {
                services::remove(&call.state.records, &call.org, &a.service_id, &call.actor.email).await?;
                Ok(json!({ "deleted": a.service_id }))
            },
        )
        .confirmed(),
        McpTool::read(
            "list_option_lists",
            "The organization's managed option lists (picklists lead select fields read), with how many entries each has.",
            |call: ToolCall, _a: NoArgs| async move {
                Ok(json!({ "items": options::lists(&call.state.records, &call.org).await? }))
            },
        ),
        McpTool::read(
            "list_option_list_values",
            "One option list's entries in order (place, then name), and the names a lead form offers (active ones, \"Other\" last). With include_inactive also the switched-off ones, and how many leads have each (leads).",
            |call: ToolCall, a: ListKeyArgs| async move {
                let r = &call.state.records;
                let items = if a.include_inactive {
                    options::values_in_use(r, &call.org, &a.list).await?
                } else {
                    options::values(r, &call.org, &a.list, false).await?
                };
                let names = options::names(r, &call.org, &a.list).await?;
                Ok(json!({ "items": items, "names": names }))
            },
        ),
        McpTool::write(
            "create_option_list",
            "Creates a managed option list (name, optional key, the word for one entry, description), filled from starter names.",
            |call: ToolCall, a: NewList| async move {
                options::create_list(&call.state.records, &call.org, &a, &call.actor.email).await
            },
        ),
        McpTool::write(
            "update_option_list",
            "Renames an option list or changes its entry word or description; the key stays.",
            |call: ToolCall, a: UpdateListArgs| async move {
                options::update_list(&call.state.records, &call.org, &a.list, &a.changes, &call.actor.email).await
            },
        ),
        McpTool::write(
            "delete_option_list",
            "Deletes an option list and its entries; leads keep the values they hold. Ask the user first.",
            |call: ToolCall, a: DeleteListArgs| async move {
                let n = options::delete_list(&call.state.records, &call.org, &a.list, &call.actor.email).await?;
                Ok(json!({ "deleted": a.list, "entries": n }))
            },
        )
        .confirmed(),
        McpTool::write(
            "save_option_list_value",
            "Adds an entry to an option list (with value_id omitted) or changes one: name (unique in the list), place (whole number from 0) and active switch. A new name is also written on the leads that have the entry, in the background (job).",
            |call: ToolCall, a: SaveValueArgs| async move {
                let r = &call.state.records;
                match &a.value_id {
                    Some(id) => options::update_value(r, &call.org, &a.list, id, &a.value, &call.actor.email).await,
                    None => options::create_value(r, &call.org, &a.list, &a.value, &call.actor.email).await,
                }
            },
        ),
        McpTool::write(
            "seed_option_list",
            "Fills an empty option list from starter names (does nothing when it has entries).",
            |call: ToolCall, a: SeedArgs| async move {
                let added = options::seed_list(&call.state.records, &call.org, &a.list, &a.names, &call.actor.email).await?;
                Ok(json!({ "added": added }))
            },
        ),
        McpTool::write(
            "delete_option_list_value",
            "Deletes an entry of an option list. When leads have it (leads in list_option_list_values), move_to must name the entry they get instead; switching it off keeps it on them. Ask the user first.",
            |call: ToolCall, a: ValueIdArgs| async move {
                let to = a.move_to.as_deref();
                let job = options::delete_value(&call.state.records, &call.org, &a.list, &a.value_id, to, &call.actor.email).await?;
                Ok(json!({ "deleted": a.value_id, "job": job }))
            },
        )
        .confirmed(),
    ]
}
