//! The AI email writer ("Seed MJML with AI", "Create / update with AI") and its two prompts, which CRM managers
//! edit under Email templates › Settings › Prompt injection. Duncit's `crmEmailAi.ts` and `writeEmailMjml`.

use super::mjml;
use super::service::{self, STATIC};
use portal_engine::ai::{AiAsk, PromptDef, PromptEdit};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use serde::Deserialize;
use serde_json::Value;

pub const SYSTEM: &str = "crm.email_mjml";
pub const USER: &str = "crm.email_mjml.user";
/// The only prompts this page edits.
pub const KEYS: [&str; 2] = [SYSTEM, USER];
/// The longest MJML handed to the model.
pub const MJML_PROMPT_CAP: usize = 12_000;
/// The longest prompt text the settings page takes.
pub const PROMPT_MAX: usize = 8_000;
/// The longest instruction.
pub const INSTRUCTION_MAX: usize = 2_000;

const SYSTEM_TEXT: &str = "You write the body of a CRM outreach email in MJML: one person at the organization writing to a lead.
Return strict JSON only with shape { \"mjml\": string }.
The MJML must have an <mjml> root, an <mj-head> and an <mj-body>. Start from the existing MJML and keep its <mj-head> unchanged apart from <mj-title> and <mj-preview>.
Layout: keep the single 600px card. The body has exactly one <mj-wrapper>; every block inside it is an <mj-section css-class=\"gutter\"> with one <mj-column>, using the same side padding as the existing sections. Open with a heading section, then short paragraphs, at most one primary <mj-button css-class=\"cta\" align=\"left\">, and an optional closing note.
Spacing: 28px above the heading section, 16px to 24px between sections, never stacked empty sections or <mj-spacer> chains.
Typography: one heading per email in <h1>, written inside an <mj-text>; paragraphs of two to four sentences; never set font-family or font-size on elements, the head already does.
Colour: use only the hex colours already present in the existing MJML. Never introduce a new colour, gradient or background image; the CRM theme is applied to those exact colours when the email is sent.
Images: only use image URLs listed under \"Brand images\". Give each <mj-image> an alt text, width at most 536px, padding=\"0\" and border-radius matching the panels. Never invent an image URL.
Never add a logo, header, footer, unsubscribe line or copyright: every CRM email is sent inside a header and footer of its own.
Keep every placeholder in double braces from the existing MJML that still fits, and use the lead variables listed under Audience for names and details. Keep the whole MJML under 9,000 characters. Do not return markdown, emoji or icon characters.";

const USER_TEXT: &str = "Instruction: {{instruction}}\n\nAudience: {{audience}}\n\nBrand images:\n{{brand_images}}\n\nExisting MJML:\n{{current_mjml}}";

pub fn prompts() -> Vec<PromptDef> {
    vec![
        PromptDef::system(SYSTEM, "CRM email writer (MJML)", SYSTEM_TEXT).describe(
            "Writes and reworks CRM outreach templates. Edit it under Email templates › Settings › Prompt injection.",
        ),
        PromptDef::user(USER, "CRM email writer: instruction", USER_TEXT)
            .describe("Carries what was asked for, who the email is for, the brand images and the template being edited.")
            .require(&["instruction"]),
    ]
}

/// Who a template is for, as the model reads it.
fn audience_text(audience: &str) -> String {
    if audience == STATIC {
        return "Any CRM lead (a static email: no lead-specific variables).".into();
    }
    let vars: Vec<String> = service::LEAD_VARS
        .iter()
        .map(|v| format!("{{{{ {} }}}}", v.key))
        .collect();
    format!(
        "CRM leads. Lead variables you may use: {}.",
        vars.join(", ")
    )
}

#[derive(Deserialize, schemars::JsonSchema)]
struct Answer {
    mjml: String,
}

/// Writes or reworks a template's MJML. `current` empty: from the starter.
pub async fn write(
    state: &AppState,
    org: &str,
    instruction: &str,
    current: Option<&str>,
    audience: &str,
    by: &str,
) -> ApiResult<String> {
    let instruction = instruction.trim();
    if instruction.is_empty() {
        return Err(service::invalid_one("prompt", "Prompt is required."));
    }
    if instruction.chars().count() > INSTRUCTION_MAX {
        return Err(service::invalid_one(
            "prompt",
            format!("Keep the prompt under {INSTRUCTION_MAX} characters."),
        ));
    }
    let ctx = service::context(state, org).await?;
    let current = current
        .map(str::trim)
        .filter(|c| !c.is_empty())
        .map_or_else(mjml::starter, str::to_owned);
    let answer: Answer = state
        .records
        .ai()
        .ask_json(
            org,
            AiAsk::new(USER)
                .system(SYSTEM)
                .var("instruction", instruction)
                .var("audience", audience_text(audience))
                .var("brand_images", ctx.brand_images.clone())
                .var(
                    "current_mjml",
                    current.chars().take(MJML_PROMPT_CAP).collect::<String>(),
                )
                .by(by),
        )
        .await?;
    let out = answer.mjml.trim().to_owned();
    if !out.to_ascii_lowercase().contains("<mjml") {
        return Err(ApiError::new(
            axum::http::StatusCode::BAD_GATEWAY,
            "The AI did not return valid MJML. Try again.",
        ));
    }
    Ok(out)
}

/// The two prompts, as the organization has them.
pub async fn list(state: &AppState, org: &str) -> ApiResult<Vec<Value>> {
    let all = state.records.ai().prompts(org).await?;
    Ok(KEYS
        .iter()
        .filter_map(|k| all.iter().find(|p| p["key"] == *k).cloned())
        .map(|mut p| {
            p["maxLength"] = PROMPT_MAX.into();
            p
        })
        .collect())
}

fn only_ours(key: &str) -> ApiResult<()> {
    if KEYS.contains(&key) {
        Ok(())
    } else {
        Err(ApiError::forbidden(
            "Only the CRM email prompts can be edited here.",
        ))
    }
}

pub async fn save(
    state: &AppState,
    org: &str,
    key: &str,
    content: &str,
    version: i64,
    by: &str,
) -> ApiResult<Value> {
    only_ours(key)?;
    if content.chars().count() > PROMPT_MAX {
        return Err(service::invalid_one(
            "content",
            format!("Use at most {PROMPT_MAX} characters."),
        ));
    }
    let mut p = state
        .records
        .ai()
        .save_prompt(
            org,
            key,
            &PromptEdit {
                content,
                model: None,
                enabled: None,
                version,
            },
            by,
        )
        .await?;
    p["maxLength"] = PROMPT_MAX.into();
    Ok(p)
}

pub async fn reset(state: &AppState, org: &str, key: &str) -> ApiResult<Value> {
    only_ours(key)?;
    let mut p = state.records.ai().reset_prompt(org, key).await?;
    p["maxLength"] = PROMPT_MAX.into();
    Ok(p)
}
