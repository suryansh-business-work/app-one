//! MCP tools for email templates and their settings, next to the engine's generic record tools (which already read
//! and write every template field: mjml, variables, images, attachments).

use super::service::{self, NewAsset, TemplateInput};
use super::theme::Theme;
use super::{ai, mjml, videos};
use portal_engine::mcp::{McpTool, ToolCall};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct RenderArgs {
    /// A template's id: renders its MJML with its declared defaults (and lead samples).
    #[serde(default)]
    template_id: Option<String>,
    /// MJML to render instead of a saved template's.
    #[serde(default)]
    mjml: Option<String>,
    /// Values for the placeholders, e.g. { "first_name": "Asha" }.
    #[serde(default)]
    vars: BTreeMap<String, String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct NoArgs {}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct IdArgs {
    /// The template's id.
    template_id: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct UpdateArgs {
    /// The template's id.
    template_id: String,
    /// The version read (from get_email_template); omit to change the latest.
    #[serde(default)]
    expected_version: Option<i64>,
    /// The fields to change.
    changes: TemplateInput,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct TestArgs {
    template_id: String,
    /// Who gets the test.
    to: String,
    /// Values for the placeholders; the template's defaults fill the rest.
    #[serde(default)]
    vars: BTreeMap<String, String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct GenerateArgs {
    /// What the email should say, e.g. "A warm first-touch email inviting the lead to a demo".
    prompt: String,
    /// The MJML to rework; omit to write from the starter.
    #[serde(default)]
    current_mjml: Option<String>,
    /// `any` (lead emails) or `static`.
    #[serde(default)]
    audience: Option<String>,
    /// Also save the result on this template.
    #[serde(default)]
    template_id: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct ImageArgs {
    template_id: String,
    /// The id of a PNG, JPG or GIF uploaded to the organization's files.
    file_id: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct ThemeArgs {
    /// Any theme fields: primaryColor, accentColor, headingColor, textColor, mutedColor, backgroundColor, cardColor,
    /// panelColor, borderColor, dark… colours (hex), bodyFont, headingFont (inter, poppins, montserrat, lato,
    /// playfair, helvetica, georgia), baseFontSize 13-18, contentPadding 16-48, buttonRadius 0-28, panelRadius 0-28,
    /// colorMode AUTO or LIGHT.
    theme: Map<String, Value>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct PreviewThemeArgs {
    /// Theme fields to try (unsaved); omit for the saved theme.
    #[serde(default)]
    theme: Option<Map<String, Value>>,
    /// MJML to preview; omit for the starter.
    #[serde(default)]
    mjml: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct AssetsArgs {
    /// The images to add (at most 100 in the library).
    items: Vec<NewAsset>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct AssetArgs {
    asset_id: String,
    #[serde(default)]
    name: Option<String>,
    /// Move it to `logo`, `banner` or `image`.
    #[serde(default)]
    kind: Option<String>,
    /// Replace the image with this uploaded PNG, JPG or GIF file id; the asset id stays.
    #[serde(default)]
    file_id: Option<String>,
    #[serde(default)]
    width: Option<i64>,
    #[serde(default)]
    height: Option<i64>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct VideoArgs {
    /// The template's id.
    template_id: String,
    /// The video's id (from get_email_template's videos).
    video_id: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct AssetIdArgs {
    asset_id: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct LogoArgs {
    /// A logo of the brand library; omit (null) to use the organization's logo.
    #[serde(default)]
    asset_id: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct PromptArgs {
    /// `crm.email_mjml` (instructions) or `crm.email_mjml.user` (request format).
    key: String,
    /// The new text, at most 8,000 characters; the request format must keep {{instruction}}.
    content: String,
    /// The prompt's version read from list_email_ai_prompts.
    expected_version: i64,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct PromptKeyArgs {
    key: String,
}

fn who(call: &ToolCall) -> String {
    call.actor.email.clone()
}

pub fn tools() -> Vec<McpTool> {
    vec![
        McpTool::read(
            "get_email_template",
            "One CRM email template with its MJML, declared variables (with defaults), image library, attachments (images, sent as files) and videos (sent as links), and the lead variables it may use.",
            |call: ToolCall, a: IdArgs| async move {
                let r = service::template(&call.state, &call.org, &a.template_id).await?;
                let mut v = service::template_view(&call.state, &call.org, &r);
                v["videos"] = json!(videos::list(&call.state, &call.org, &a.template_id).await?);
                Ok(v)
            },
        ),
        McpTool::read(
            "list_email_template_videos",
            "The videos attached to a CRM email template (name, type, size and the public link every email of it carries).",
            |call: ToolCall, a: IdArgs| async move {
                service::template(&call.state, &call.org, &a.template_id).await?;
                Ok(json!(videos::list(&call.state, &call.org, &a.template_id).await?))
            },
        ),
        McpTool::write(
            "remove_email_template_video",
            "Takes a video off a CRM email template and deletes it; links in emails already sent stop working. Ask the user first.",
            |call: ToolCall, a: VideoArgs| async move {
                videos::remove(&call.state, &call.org, &a.template_id, &a.video_id).await?;
                Ok(json!({ "removed": a.video_id }))
            },
        )
        .confirmed(),
        McpTool::read(
            "render_email_template",
            "Renders a CRM email template (or given MJML) as it is sent: header, footer and theme applied, placeholders filled. Answers the HTML, MJML problems and the placeholders found.",
            |call: ToolCall, a: RenderArgs| async move {
                let ctx = service::context(&call.state, &call.org).await?;
                let (source, mut vars) = match (&a.mjml, &a.template_id) {
                    (Some(m), _) => (m.clone(), service::sample_values("any", &[])),
                    (None, Some(id)) => {
                        let r = service::template(&call.state, &call.org, id).await?;
                        let audience = r.values.get("audience").and_then(Value::as_str).unwrap_or("any").to_owned();
                        (service::mjml_of(&r.values), service::sample_values(&audience, &service::variables_of(&r.values)))
                    }
                    (None, None) => (mjml::starter(), service::sample_values("any", &[])),
                };
                vars.extend(a.vars);
                Ok(json!(service::render(&ctx, &source, &vars)))
            },
        ),
        McpTool::read(
            "get_email_starter_mjml",
            "The MJML a new CRM email template starts from, and the lead variables templates may use.",
            |_call: ToolCall, _a: NoArgs| async move {
                Ok(json!({ "mjml": mjml::starter(), "leadVariables": service::available("any") }))
            },
        ),
        McpTool::write(
            "create_email_template",
            "Creates a CRM email template. Needs name and subject; the slug comes from the name when left out; without mjml it starts from the starter.",
            |call: ToolCall, a: TemplateInput| async move {
                let r = service::create_template(&call.state, &call.org, &a, &who(&call)).await?;
                Ok(service::template_view(&call.state, &call.org, &r))
            },
        ),
        McpTool::write(
            "update_email_template",
            "Changes a CRM email template (any of name, slug, audience, subject, description, active, mjml, variables, attachments) and refreshes the body broadcasts send.",
            |call: ToolCall, a: UpdateArgs| async move {
                let r = service::update_template(&call.state, &call.org, &a.template_id, &a.changes, a.expected_version, &who(&call)).await?;
                Ok(service::template_view(&call.state, &call.org, &r))
            },
        ),
        McpTool::write(
            "send_test_email",
            "Queues a test of a CRM email template to one address, rendered with the given values (the template's defaults fill the rest), with its attachments.",
            |call: ToolCall, a: TestArgs| async move {
                service::send_test(&call.state, &call.org, &a.template_id, &a.to, &a.vars, &who(&call)).await
            },
        ),
        McpTool::write(
            "generate_email_mjml",
            "Writes or reworks a CRM email's MJML with AI from a prompt. With template_id the result is saved on that template.",
            |call: ToolCall, a: GenerateArgs| async move {
                let by = who(&call);
                let audience = a.audience.clone().unwrap_or_else(|| "any".into());
                let mut current = a.current_mjml.clone();
                if current.is_none()
                    && let Some(id) = &a.template_id
                {
                    let r = service::template(&call.state, &call.org, id).await?;
                    current = Some(service::mjml_of(&r.values));
                }
                let out = ai::write(&call.state, &call.org, &a.prompt, current.as_deref(), &audience, &by).await?;
                if let Some(id) = &a.template_id {
                    let input = TemplateInput { mjml: Some(out.clone()), ..TemplateInput::default() };
                    service::update_template(&call.state, &call.org, id, &input, None, &by).await?;
                }
                Ok(json!({ "mjml": out, "savedOn": a.template_id }))
            },
        ),
        McpTool::write(
            "add_email_template_image",
            "Adds an uploaded PNG, JPG or GIF to a template's image library (up to 10), giving it a public link for <mj-image>.",
            |call: ToolCall, a: ImageArgs| async move {
                let r = service::add_image(&call.state, &call.org, &a.template_id, &a.file_id, &who(&call)).await?;
                Ok(service::template_view(&call.state, &call.org, &r)["images"].clone())
            },
        ),
        McpTool::write(
            "remove_email_template_image",
            "Removes an image from a template's image library (emails already sent keep showing it only while another template or the brand library holds it).",
            |call: ToolCall, a: ImageArgs| async move {
                let r = service::remove_image(&call.state, &call.org, &a.template_id, &a.file_id, &who(&call)).await?;
                Ok(service::template_view(&call.state, &call.org, &r)["images"].clone())
            },
        ),
        McpTool::read(
            "get_email_settings",
            "The CRM email settings: the theme (with its defaults), the brand library (logos, banners, images), the email logo, fonts and ranges.",
            |call: ToolCall, _a: NoArgs| async move { service::settings_view(&call.state, &call.org).await },
        ),
        McpTool::read(
            "preview_email_theme",
            "Renders the starter (or given MJML) with a theme, saved or not, to check it before saving.",
            |call: ToolCall, a: PreviewThemeArgs| async move {
                let mut ctx = service::context(&call.state, &call.org).await?;
                if let Some(t) = &a.theme {
                    ctx.theme = Theme::validate(&ctx.theme, t).map_err(service::invalid)?;
                }
                let source = a.mjml.filter(|m| !m.trim().is_empty()).unwrap_or_else(mjml::starter);
                Ok(json!(service::render(&ctx, &source, &service::sample_values("any", &[]))))
            },
        ),
        McpTool::read(
            "list_email_ai_prompts",
            "The two prompts of the CRM's AI email writer as the organization has them (text, default, version).",
            |call: ToolCall, _a: NoArgs| async move { Ok(json!(ai::list(&call.state, &call.org).await?)) },
        ),
        McpTool::write(
            "update_email_theme",
            "Changes the CRM email theme (any subset of fields); every template, preview and send uses it at once.",
            |call: ToolCall, a: ThemeArgs| async move {
                let base = service::settings(&call.state, &call.org).await?.theme;
                let theme = Theme::validate(&base, &a.theme).map_err(service::invalid)?;
                service::save_theme(&call.state, &call.org, &theme, &who(&call)).await?;
                Ok(json!({ "theme": theme }))
            },
        ),
        McpTool::write(
            "reset_email_theme",
            "Puts the CRM email theme back to the defaults. Ask the user first.",
            |call: ToolCall, _a: NoArgs| async move {
                service::reset_theme(&call.state, &call.org, &who(&call)).await?;
                Ok(json!({ "theme": Theme::default() }))
            },
        )
        .confirmed(),
        McpTool::write(
            "add_email_brand_assets",
            "Adds logos, banners or images to the CRM email brand library: uploaded PNG/JPG/GIF files (fileId) or https links (url).",
            |call: ToolCall, a: AssetsArgs| async move {
                let added = service::add_assets(&call.state, &call.org, &a.items, &who(&call)).await?;
                Ok(json!(added.iter().map(|r| service::asset_view(&call.state, &call.org, r, None)).collect::<Vec<_>>()))
            },
        ),
        McpTool::write(
            "update_email_brand_asset",
            "Renames a brand library image, moves it to another shelf (logo, banner, image) or replaces its file.",
            |call: ToolCall, a: AssetArgs| async move {
                let edit = service::AssetEdit { name: a.name, kind: a.kind, file_id: a.file_id, width: a.width, height: a.height };
                let r = service::update_asset(&call.state, &call.org, &a.asset_id, &edit, &who(&call)).await?;
                Ok(service::asset_view(&call.state, &call.org, &r, None))
            },
        ),
        McpTool::write(
            "remove_email_brand_asset",
            "Removes an image from the brand library; templates that show it lose it. Ask the user first.",
            |call: ToolCall, a: AssetIdArgs| async move {
                service::remove_asset(&call.state, &call.org, &a.asset_id, &who(&call)).await?;
                Ok(json!({ "removed": a.asset_id }))
            },
        )
        .confirmed(),
        McpTool::write(
            "set_email_logo",
            "Picks the logo every CRM email shows: one of the brand library's logos, or none for the organization's logo.",
            |call: ToolCall, a: LogoArgs| async move {
                service::set_logo(&call.state, &call.org, a.asset_id.as_deref(), &who(&call)).await?;
                Ok(json!({ "emailLogo": a.asset_id }))
            },
        ),
        McpTool::write(
            "update_email_ai_prompt",
            "Changes one of the CRM email writer's two prompts (crm.email_mjml or crm.email_mjml.user).",
            |call: ToolCall, a: PromptArgs| async move {
                ai::save(&call.state, &call.org, &a.key, &a.content, a.expected_version, &who(&call)).await
            },
        ),
        McpTool::write(
            "reset_email_ai_prompt",
            "Puts one of the CRM email writer's prompts back to its default text. Ask the user first.",
            |call: ToolCall, a: PromptKeyArgs| async move { ai::reset(&call.state, &call.org, &a.key).await },
        )
        .confirmed(),
    ]
}
