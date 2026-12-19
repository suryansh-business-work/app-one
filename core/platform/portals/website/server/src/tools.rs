//! MCP tools of Website: what the design, versions and site screens do, through the same functions. The records
//! themselves (a page's settings, posts, submissions, subscribers) have the engine's generic tools. Writes need a
//! reason; what visitors notice at once or what overwrites work also needs `confirm: true`.

use crate::routes::{self, DraftBody, can_manage, design_module};
use crate::{careers, domains, fonts, links, live, preview, seo, serve, settings, uploads, usage};
use portal_engine::mcp::{McpTool, ToolCall, schemars};
use serde::Deserialize;
use serde_json::{Map, Value, json};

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
    /// `<cms-live data-kind="posts" data-options="{&quot;count&quot;:3}"></cms-live>` fills itself when the page is
    /// served; list_live_blocks names the kinds and their options.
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
args!(RenderArgs {
    /// The site's record id.
    site: String,
    /// The address on the site, like / or /blog/our-launch.
    path: String,
    /// Which page of a collection's list, from 1.
    #[serde(default)]
    page: Option<usize>,
    /// Only the items of this category, on a collection's list.
    #[serde(default)]
    category: Option<String>,
});
args!(OffersArgs {
    /// The site's record id; only the offers of every site when left out.
    #[serde(default)]
    site: Option<String>,
});
args!(FontArgs {
    /// The font's id, from list_fonts.
    id: String,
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

args!(StatusArgs {
    /// The application's record id.
    application: String,
    /// new, shortlisted, rejected or hired.
    status: String,
    /// Also email the applicant.
    #[serde(default)]
    tell_applicant: bool,
    /// Your own words for that email; the standard text of the status when left out.
    #[serde(default)]
    message: String,
});
args!(JobArgs {
    /// The job post's record id.
    job: String,
});
args!(TotalsArgs {
    /// One job post's record id; every job when left out.
    #[serde(default)]
    job: Option<String>,
});
args!(SaveJobArgs {
    /// The job post to change; a new one is made when left out.
    #[serde(default)]
    job: Option<String>,
    /// The fields to set, by key, as get_record shows them (title, department, summary, description, employmentType, workMode, location, ...).
    values: Map<String, Value>,
    /// The address of the post's picture; an empty text takes it off.
    #[serde(default)]
    image_url: Option<String>,
});
args!(SubmissionArgs {
    /// The submission's record id.
    submission: String,
});
args!(FormSettingsArgs {
    /// Who is told by email about a new message.
    #[serde(default)]
    alert_emails: Option<Vec<String>>,
    /// Answer every message by email.
    #[serde(default)]
    auto_reply: Option<bool>,
    #[serde(default)]
    reply_subject: Option<String>,
    /// {name} becomes the visitor's name.
    #[serde(default)]
    reply_text: Option<String>,
    /// Welcome new newsletter subscribers by email.
    #[serde(default)]
    welcome: Option<bool>,
    #[serde(default)]
    welcome_subject: Option<String>,
    #[serde(default)]
    welcome_text: Option<String>,
    /// Visitors can attach files.
    #[serde(default)]
    allow_files: Option<bool>,
    /// Ask a small sum before a form is sent.
    #[serde(default)]
    ask_question: Option<bool>,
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
        McpTool::write(
            "save_job",
            "Makes a job post, or changes the fields you name of one. A published post is on the careers page at once.",
            |call: ToolCall, a: SaveJobArgs| async move {
                let records = &call.state.records;
                let org = &call.org;
                let mut values = match &a.job {
                    None => Map::new(),
                    Some(id) => {
                        routes::live(records, org, "jobs", id, "Job not found").await?.values
                    }
                };
                values.extend(a.values);
                let (id, image) = (a.job.as_deref(), a.image_url.as_deref());
                let by = &call.actor.email;
                careers::save(records, org, id, &values, None, image, by).await
            },
        )
        .confirmed()
        .for_members(),
        McpTool::write(
            "delete_job",
            "Deletes a job post. The applications it got stay.",
            |call: ToolCall, a: JobArgs| async move {
                let by = &call.actor.email;
                careers::delete(&call.state.records, &call.org, &a.job, None, by).await?;
                Ok(json!({ "ok": true }))
            },
        )
        .confirmed()
        .for_members(),
        McpTool::read(
            "job_stats",
            "A job post's views and applications: all of them, by status, and day by day for the last 30 days.",
            |call: ToolCall, a: JobArgs| async move {
                careers::stats(&call.state.records, &call.org, &a.job).await
            },
        )
        .for_members(),
        McpTool::read(
            "application_totals",
            "How many people applied and where their applications stand, for one job or all of them.",
            |call: ToolCall, a: TotalsArgs| async move {
                careers::totals(&call.state.records, &call.org, a.job.as_deref()).await
            },
        )
        .for_members(),
        McpTool::write(
            "set_application_status",
            "Moves a job application to new, shortlisted, rejected or hired, and emails the applicant when asked to.",
            |call: ToolCall, a: StatusArgs| async move {
                let tell = a.tell_applicant.then_some(a.message.as_str());
                let records = &call.state.records;
                let (id, by) = (&a.application, &call.actor.email);
                let moved =
                    careers::move_to(records, &call.org, id, &a.status, tell, by).await?;
                Ok(routes::view(&moved))
            },
        )
        .confirmed()
        .for_members(),
        McpTool::read(
            "get_form_settings",
            "What the website's forms take and which emails they send.",
            |call: ToolCall, _: NoArgs| async move {
                settings::read(&call.state.records, &call.org).await
            },
        )
        .for_members(),
        McpTool::write(
            "save_form_settings",
            "Changes the form settings you name: alerts, auto reply, newsletter welcome, files and the small sum. The rest stays.",
            |call: ToolCall, a: FormSettingsArgs| async move {
                let given = json!({
                    "alertEmails": a.alert_emails, "autoReply": a.auto_reply, "replySubject": a.reply_subject,
                    "replyText": a.reply_text, "welcome": a.welcome, "welcomeSubject": a.welcome_subject,
                    "welcomeText": a.welcome_text, "allowFiles": a.allow_files, "askQuestion": a.ask_question,
                });
                let mut set = given.as_object().cloned().unwrap_or_default();
                set.retain(|_, v| !v.is_null());
                let by = &call.actor.email;
                settings::save(&call.state.records, &call.org, &set, None, by).await
            },
        )
        .confirmed()
        .for_members(),
        McpTool::read(
            "render_page",
            "What visitors get at an address of a site now: the ready HTML, CSS and search words of a page, a collection's list or one of its items.",
            |call: ToolCall, a: RenderArgs| async move {
                let records = &call.state.records;
                let site = routes::live(records, &call.org, "sites", &a.site, "Site not found").await?;
                let key = site.values.get("key").and_then(Value::as_str).unwrap_or_default();
                let address = serve::Address {
                    path: a.path,
                    page: a.page.unwrap_or(1),
                    category: a.category.unwrap_or_default(),
                };
                Ok(serve::at(records, &call.org, key, &address).await?.json())
            },
        )
        .for_members(),
        McpTool::read(
            "list_live_blocks",
            "The blocks of a design that fill themselves when the page is served (latest posts, open jobs, offers, videos, forms, and the parts of a collection's own pages) with their options.",
            |_: ToolCall, _: NoArgs| async move { Ok(live::catalogue()) },
        )
        .for_members(),
        McpTool::read(
            "site_settings_history",
            "What a site's settings (name, domains, search words, collections) were before each change, newest first. Bring one back by saving its values with update_record.",
            |call: ToolCall, a: SiteArgs| async move {
                routes::earlier_settings(&call.state.records, &call.org, &a.site).await
            },
        )
        .for_members(),
        McpTool::read(
            "list_site_domains",
            "A site's own domains: the DNS records to set for each, where it points now and whether the site answers there (state works).",
            |call: ToolCall, a: SiteArgs| async move {
                domains::overview(&call.state.records, &call.org, &a.site).await
            },
        )
        .for_members(),
        McpTool::write(
            "check_site_domains",
            "Looks the domains of a site up in DNS now and puts the site on those that are proven.",
            |call: ToolCall, a: SiteArgs| async move {
                domains::check_now(&call.state.records, &call.org, &a.site).await
            },
        ),
        McpTool::read(
            "list_submission_links",
            "What became of a form submission: the support ticket and the CRM lead made from it.",
            |call: ToolCall, a: SubmissionArgs| async move {
                links::of(&call.state.records, &call.org, &a.submission).await
            },
        )
        .for_members(),
        McpTool::read(
            "running_offers",
            "The offers visitors see now, in their order.",
            |call: ToolCall, a: OffersArgs| async move {
                let records = &call.state.records;
                let site = match &a.site {
                    Some(id) => {
                        Some(routes::live(records, &call.org, "sites", id, "Site not found").await?)
                    }
                    None => None,
                };
                let list = live::running(records, &call.org, site.as_ref()).await?;
                let offers: Vec<Value> = list.iter().map(live::public_offer).collect();
                Ok(json!({ "offers": offers }))
            },
        )
        .for_members(),
        McpTool::read(
            "list_fonts",
            "The organization's own font files, for a site's design system.",
            |call: ToolCall, _: NoArgs| async move {
                fonts::all(&call.state.records, &call.org).await
            },
        )
        .for_members(),
        McpTool::write(
            "delete_font",
            "Deletes a font file. Sites that still use it show their fallback font.",
            |call: ToolCall, a: FontArgs| async move {
                fonts::delete(&call.state.records, &call.org, &a.id).await
            },
        )
        .confirmed(),
        McpTool::read(
            "list_held_files",
            "Files a visitor sent that were held back because they are not an image, a PDF or a plain office file. Owners and admins download them in the portal.",
            |call: ToolCall, a: SubmissionArgs| async move {
                uploads::held_of(&call.state.records, &call.org, &a.submission).await
            },
        )
        .for_members(),
    ]
}
