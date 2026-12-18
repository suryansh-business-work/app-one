//! MCP tools for the same things people do in the portal.

use crate::Localization;
use crate::languages::{self, Choice, OrgLanguage};
use crate::publish;
use crate::routes::{self, RenameInput, ReviewInput, SaveInput, Who};
use crate::store::{self, Query};
use crate::translate::{self, Order};
use portal_engine::error::ApiError;
use portal_engine::mcp::{McpTool, ToolCall};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct Nothing {}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct TextArgs {
    /// The text's id (see list_texts).
    text: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct SaveArgs {
    /// The text's id (see list_texts).
    text: String,
    /// The language's code; en for the organization's own wording of the English text.
    language: String,
    #[serde(flatten)]
    save: SaveInput,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct LanguageArg {
    /// hi, fr, pt-BR
    code: String,
    /// Its English name; only needed for a language the portal does not know.
    #[serde(default)]
    name: String,
    /// Its own name.
    #[serde(default)]
    native_name: String,
    /// Written from right to left.
    #[serde(default)]
    rtl: bool,
    /// People can choose it.
    on: bool,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct LanguagesArgs {
    /// Every language the organization has, English (en) too: one that is left out is removed.
    languages: Vec<LanguageArg>,
    /// The code people get who chose none.
    default: String,
    /// Approved texts reach the portals by themselves; as it is now when left out.
    auto_publish: Option<bool>,
    /// New texts are translated by AI by themselves; as it is now when left out.
    auto_translate: Option<bool>,
    /// The portals to translate (ids); empty: all; as it is now when left out.
    portals: Option<Vec<String>>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
struct PublishArgs {
    /// What changed, for the list of releases.
    #[serde(default)]
    note: String,
}

fn who(call: &ToolCall) -> Who {
    Who {
        email: call.actor.email.clone(),
        manages: call.person.as_ref().is_none_or(|p| p.manages()),
    }
}

pub fn tools(ext: &Arc<Localization>) -> Vec<McpTool> {
    let with = || ext.clone();
    let (a, b, c, d, e) = (with(), with(), with(), with(), with());
    let (f, g, h, i, j) = (with(), with(), with(), with(), with());
    vec![
        McpTool::read(
            "list_languages",
            "The languages of the organization: which are on, the default, how many people read in each, and how many \
             texts are approved, waiting for review, outdated or missing, in all and per portal.",
            move |t: ToolCall, _: Nothing| {
                let ext = a.clone();
                async move { routes::overview(&ext, &t.state.records, &t.org).await }
            },
        )
        .for_members(),
        McpTool::write(
            "save_languages",
            "Sets the organization's languages, the default, and what happens by itself. Read list_languages first and \
             send the whole list. Everyone in the organization sees the change.",
            move |t: ToolCall, args: LanguagesArgs| {
                let ext = b.clone();
                async move { save_languages(&ext, &t, args).await }
            },
        )
        .confirmed(),
        McpTool::read(
            "list_texts",
            "Texts of the portals with their translation into one language, 25 a page: filter by portal, state (missing, \
             review, approved, outdated), kind or words.",
            move |t: ToolCall, query: Query| {
                let ext = c.clone();
                async move {
                    let records = &t.state.records;
                    let settings = languages::load(records, &t.org).await?;
                    let catalog = ext.catalog.get(records, &t.org).await?;
                    store::page(records, &t.org, &catalog, &settings, &query).await
                }
            },
        )
        .for_members(),
        McpTool::read(
            "get_text",
            "One text: where it stands, its translation into every language, the glossary's words in it, the names in \
             curly brackets a translation has to keep, and its history.",
            move |t: ToolCall, args: TextArgs| {
                let ext = d.clone();
                async move {
                    let records = &t.state.records;
                    let settings = languages::load(records, &t.org).await?;
                    let catalog = ext.catalog.get(records, &t.org).await?;
                    let mut one = store::one(records, &t.org, &catalog, &settings, &args.text).await?;
                    one["history"] = json!(store::history_of(records, &t.org, &args.text, None).await?);
                    Ok(one)
                }
            },
        )
        .for_members(),
        McpTool::write(
            "save_translation",
            "Saves the translation of one text, or the organization's own wording of it (language en). It waits for \
             review unless approve is true (owners and admins).",
            move |t: ToolCall, args: SaveArgs| {
                let ext = e.clone();
                async move {
                    let who = who(&t);
                    routes::save_text(&ext, &t.state.records, &t.org, &who, &args.text, &args.language, args.save).await
                }
            },
        )
        .for_members(),
        McpTool::write(
            "review_translations",
            "Approves translations that wait for review, so that people see them, or sends them back. Show the user the \
             translations first (list_texts with state review).",
            move |t: ToolCall, input: ReviewInput| {
                let ext = f.clone();
                async move {
                    let changed = routes::review_texts(&ext, &t.state.records, &t.org, &t.actor.email, &input).await?;
                    Ok(json!({ "changed": changed }))
                }
            },
        )
        .confirmed(),
        McpTool::write(
            "translate_texts",
            "Translates the missing texts of one language with the organization's AI, in the background. The results \
             wait for review. Answers the job (see get_job_status).",
            move |t: ToolCall, order: Order| {
                let ext = g.clone();
                async move { translate::start(&ext, &t.state.records, &t.org, &t.actor.email, &order).await }
            },
        )
        .for_members(),
        McpTool::read(
            "preview_rename",
            "Every text that would change when the organization uses another word (Lead becomes Enquiry), as it reads now \
             and then.",
            move |t: ToolCall, input: RenameInput| {
                let ext = h.clone();
                async move { routes::preview_rename(&ext, &t.state.records, &t.org, &input).await }
            },
        )
        .for_members(),
        McpTool::write(
            "rename_word",
            "Uses another word in the English texts of every portal for this organization, with its plural. Show the user \
             preview_rename first. Translations of those texts become outdated.",
            move |t: ToolCall, input: RenameInput| {
                let ext = i.clone();
                async move {
                    let changed = routes::apply_rename(&ext, &t.state.records, &t.org, &t.actor.email, &input).await?;
                    Ok(json!({ "changed": changed }))
                }
            },
        )
        .confirmed(),
        McpTool::write(
            "publish_translations",
            "Sends everything approved to the portals now.",
            move |t: ToolCall, args: PublishArgs| {
                let ext = j.clone();
                async move { publish::publish(&ext, &t.state.records, &t.org, &t.actor.email, &args.note, false).await }
            },
        )
        .confirmed(),
    ]
}

async fn save_languages(
    ext: &Localization,
    t: &ToolCall,
    args: LanguagesArgs,
) -> Result<Value, ApiError> {
    let records = &t.state.records;
    let now = languages::load(records, &t.org).await?;
    let known = languages::known();
    let all = args
        .languages
        .into_iter()
        .map(|l| {
            let found = now
                .language(&l.code)
                .or_else(|| known.iter().find(|k| k.code == l.code));
            let mut language = found.cloned().unwrap_or(portal_engine::i18n::Language {
                code: l.code,
                name: String::new(),
                native_name: String::new(),
                rtl: l.rtl,
            });
            if !l.name.is_empty() {
                language.name = l.name;
            }
            if !l.native_name.is_empty() {
                language.native_name = l.native_name;
            }
            OrgLanguage { language, on: l.on }
        })
        .collect();
    let choice = Choice {
        languages: all,
        default: args.default,
        auto_publish: args.auto_publish.unwrap_or(now.choice.auto_publish),
        auto_translate: args.auto_translate.unwrap_or(now.choice.auto_translate),
        portals: args.portals.unwrap_or(now.choice.portals),
    };
    routes::change_languages(ext, records, &t.org, &t.actor.email, choice, now.version).await
}
