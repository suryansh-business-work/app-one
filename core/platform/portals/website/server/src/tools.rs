//! MCP tools of Website: what the design, versions and site screens do, through the same functions. The records
//! themselves (a page's settings, posts, submissions, subscribers) have the engine's generic tools. Writes need a
//! reason; what visitors notice at once or what overwrites work also needs `confirm: true`.

use crate::routes::{self, DraftBody, can_manage, design_module};
use crate::{preview, seo, usage};
use portal_engine::mcp::{McpTool, ToolCall, schemars};
use serde::Deserialize;
use serde_json::json;

macro_rules! args {
    ($name:ident { $($(#[$field_doc:meta])* $field:ident: $kind:ty,)* }) => {
        #[derive(Deserialize, schemars::JsonSchema)]
        #[schemars(crate = "portal_engine::mcp::schemars")]
        #[serde(deny_unknown_fields, rename_all = "camelCase")]
        struct $name { $($(#[$field_doc])* $field: $kind,)* }
    };
}

args!(NoArgs {});
args!(SiteArgs {
    /// The site's record id.
    site: String,
});
args!(DesignArgs {
    /// pages or fragments (components).
    kind: String,
    /// The page's or component's record id.
    id: String,
});
args!(SaveArgs {
    /// pages or fragments (components).
    kind: String,
    id: String,
    /// The whole body of the page or component. `<cms-fragment data-key="offer"></cms-fragment>` places a component.
    html: String,
    #[serde(default)]
    css: String,
    /// Only owners and admins may change it; leave it out to keep the script.
    #[serde(default)]
    js: Option<String>,
    /// The `updatedAt` that get_design answered: a save after someone else's is refused.
    #[serde(default)]
    base_updated_at: Option<String>,
});
args!(RestoreArgs {
    /// pages or fragments (components).
    kind: String,
    id: String,
    /// One of the versions get_design lists.
    version: i64,
    /// Also put it live at once.
    #[serde(default)]
    publish: bool,
});
args!(PreviewArgs {
    /// pages or fragments (components).
    kind: String,
    id: String,
    /// A published version; leave it out for the draft.
    #[serde(default)]
    version: Option<i64>,
    /// How long the link works, 1 to 720. A day when left out.
    #[serde(default)]
    hours: Option<i64>,
});
args!(LinkArgs {
    /// The link's id, from list_preview_links.
    id: String,
});
args!(DuplicateArgs {
    /// The page to copy.
    page: String,
    title: String,
    /// The copy's address on the site, like /about-us.
    path: String,
});
args!(ReorderArgs {
    /// The menu links of one site and area, in the order they should show.
    ids: Vec<String>,
});

fn manages(call: &ToolCall) -> bool {
    call.person
        .as_ref()
        .is_none_or(|p| can_manage(&p.user, &p.access))
}

#[allow(clippy::too_many_lines)]
pub fn all() -> Vec<McpTool> {
    vec![
        McpTool::read(
            "website_overview",
            "Every site with how many pages (and published ones), components, entries and menu links it has.",
            |call: ToolCall, _: NoArgs| async move {
                routes::overview(&call.state.records, &call.org).await
            },
        )
        .for_members(),
        McpTool::read(
            "site_search_engines",
            "What search engines get about a site: its sitemap's addresses, the pages left out and why, and robots.txt.",
            |call: ToolCall, a: SiteArgs| async move {
                seo::overview(&call.state.records, &call.org, &a.site).await
            },
        )
        .for_members(),
        McpTool::read(
            "list_component_uses",
            "Where each component of a site is used: as header or footer, on pages, in other components.",
            |call: ToolCall, a: SiteArgs| async move {
                let records = &call.state.records;
                routes::live(records, &call.org, "sites", &a.site, "Site not found").await?;
                let uses = usage::of_site(records, &call.org, &a.site).await?;
                Ok(json!({ "uses": uses }))
            },
        )
        .for_members(),
        McpTool::read(
            "get_design",
            "A page's or component's draft, its live copy, its versions and the components that can be placed on it.",
            |call: ToolCall, a: DesignArgs| async move {
                let module = design_module(&a.kind)?;
                let manages = manages(&call);
                routes::design(&call.state.records, &call.org, module, &a.id, manages).await
            },
        )
        .for_members(),
        McpTool::write(
            "save_design",
            "Replaces a page's or component's draft with this HTML and CSS. Visitors see nothing until it is published. A design made of blocks becomes one HTML block.",
            |call: ToolCall, a: SaveArgs| async move {
                let module = design_module(&a.kind)?;
                let manages = manages(&call);
                let body = DraftBody {
                    blocks: String::new(),
                    html: a.html,
                    css: a.css,
                    js: a.js,
                    base_updated_at: a.base_updated_at,
                };
                let by = &call.actor.email;
                routes::keep_draft(
                    &call.state.records,
                    &call.org,
                    module,
                    &a.id,
                    body,
                    manages,
                    by,
                )
                .await
            },
        )
        .confirmed()
        .for_members(),
        McpTool::write(
            "publish_design",
            "Puts a page's or component's draft live. The copy it replaces stays as a version.",
            |call: ToolCall, a: DesignArgs| async move {
                let module = design_module(&a.kind)?;
                let by = &call.actor.email;
                routes::publish_design(&call.state.records, &call.org, module, &a.id, by).await
            },
        )
        .confirmed()
        .for_members(),
        McpTool::write(
            "unpublish_design",
            "Takes a page or component off the live site. Its draft and versions stay.",
            |call: ToolCall, a: DesignArgs| async move {
                let module = design_module(&a.kind)?;
                let by = &call.actor.email;
                routes::unpublish_design(&call.state.records, &call.org, module, &a.id, by).await
            },
        )
        .confirmed()
        .for_members(),
        McpTool::write(
            "restore_design_version",
            "Brings a published version back into the draft, and live at once with publish: true.",
            |call: ToolCall, a: RestoreArgs| async move {
                let module = design_module(&a.kind)?;
                routes::restore_design(
                    &call.state.records,
                    &call.org,
                    module,
                    &a.id,
                    a.version,
                    a.publish,
                    &call.actor.email,
                )
                .await
            },
        )
        .confirmed()
        .for_members(),
        McpTool::write(
            "create_preview_link",
            "Makes a link that shows a draft or an earlier version to anyone who has it, until it expires. The address is in this answer only.",
            |call: ToolCall, a: PreviewArgs| async move {
                let module = design_module(&a.kind)?;
                let asked = preview::NewPreview {
                    version: a.version,
                    hours: a.hours,
                };
                let by = &call.actor.email;
                preview::create(&call.state.records, &call.org, module, &a.id, &asked, by).await
            },
        )
        .for_members(),
        McpTool::read(
            "list_preview_links",
            "The preview links of a page or component that still work.",
            |call: ToolCall, a: DesignArgs| async move {
                let module = design_module(&a.kind)?;
                preview::list(&call.state.records, &call.org, module, &a.id).await
            },
        )
        .for_members(),
        McpTool::write(
            "revoke_preview_link",
            "Stops a preview link now.",
            |call: ToolCall, a: LinkArgs| async move {
                preview::stop(&call.state.records, &call.org, &a.id).await
            },
        )
        .for_members(),
        McpTool::write(
            "duplicate_page",
            "Copies a page with its design to a new address, as a draft.",
            |call: ToolCall, a: DuplicateArgs| async move {
                let by = &call.actor.email;
                let records = &call.state.records;
                let made =
                    routes::copy_page(records, &call.org, &a.page, &a.title, &a.path, by).await?;
                Ok(json!({ "page": made }))
            },
        )
        .for_members(),
        McpTool::write(
            "reorder_navigation",
            "Puts menu links in this order.",
            |call: ToolCall, a: ReorderArgs| async move {
                let by = &call.actor.email;
                let changed =
                    routes::order_links(&call.state.records, &call.org, &a.ids, by).await?;
                Ok(json!({ "changed": changed }))
            },
        )
        .for_members(),
    ]
}
