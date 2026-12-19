//! What the AI is asked: to write product texts, and to list the postal codes of a place ([`postcodes`]). It only
//! suggests: nothing is saved until a person does.

use crate::postcodes;
use crate::products::{Content, Detail, MISSING, MODULE};
use crate::tx;
use crate::util::{clean, s};
use portal_engine::ai::{AiAsk, PromptDef};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::Records;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::Value;

const SYSTEM: &str = "ecomm.product_writer";
const ASK: &str = "ecomm.product_writer_request";

pub fn prompts() -> Vec<PromptDef> {
    vec![
        PromptDef::system(
            SYSTEM,
            "Product writer",
            "You write product pages for an online shop. Use only the facts you are given: never invent materials, sizes, certificates, prices or promises. Plain, friendly, short sentences, no markdown.\nAnswer with strict JSON: shortDescription (at most 200 characters), description (two to four short paragraphs), highlights (3 to 6 short points), specifications (name and value, only known facts), questions (name is the question, value the answer, at most 4), howToUse, care, seoTitle (at most 60 characters), seoDescription (at most 155 characters). Leave a text empty when the facts do not cover it.",
        )
        .describe("How the AI writes the texts of a product's page."),
        PromptDef::user(
            ASK,
            "Product writer: request",
            "Product: {{name}}\nBrand: {{brand}}\nCategory: {{category}}\nOptions: {{options}}\nTags: {{tags}}\nTexts now:\n{{texts}}\nWhat the shop says about it and what is wanted:\n{{notes}}",
        )
        .describe("Carries what is known about the product and what the person asked for.")
        .require(&["name"]),
        PromptDef::system(
            postcodes::SYSTEM,
            "Postal codes of a place",
            "You list postal codes for a shop that says where it delivers. Use only codes you are sure of, in the country that is named or meant; leave out what you would have to guess.\nAnswer with strict JSON: places, a list of at most 200 items with code, area (the part of the city it covers), city and region (the state).",
        )
        .describe("How the AI fills in postal codes the shop delivers to."),
        PromptDef::user(
            postcodes::ASK,
            "Postal codes of a place: request",
            "List the postal codes of: {{place}}",
        )
        .describe("Carries the place the person named.")
        .require(&["place"]),
    ]
}

/// What the AI suggests for a product's page.
#[derive(Debug, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", default)]
pub struct Texts {
    pub short_description: String,
    pub description: String,
    pub seo_title: String,
    pub seo_description: String,
    #[serde(flatten)]
    pub content: Content,
}

fn cut(t: &str, max: usize) -> String {
    t.trim().chars().take(max).collect()
}

/// Suggests texts for a product from what the shop knows about it and `notes`.
pub async fn describe(
    records: &Records,
    org: &str,
    id: &str,
    notes: &str,
    by: &str,
) -> ApiResult<Texts> {
    let notes = clean(notes, 2000, "notes")?;
    let p = tx::read(records, org, MODULE, id, MISSING).await?;
    let d: Detail = p.detail()?;
    let mut record = [p.view.clone()];
    records
        .with_refs(org, records.module(MODULE)?, &mut record)
        .await?;
    let title = |k: &str| {
        record[0]
            .refs
            .get(k)
            .and_then(|r| r["title"].as_str())
            .unwrap_or("not given")
            .to_owned()
    };
    let options: Vec<String> = d
        .options
        .iter()
        .map(|o| format!("{}: {}", o.name, o.values.join(", ")))
        .collect();
    let tags: Vec<&str> = p.values()["tags"]
        .as_array()
        .map(|t| t.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default();
    let texts = [
        s(p.values(), "shortDescription").to_owned(),
        s(p.values(), "description").to_owned(),
        serde_json::to_string(&d.content).unwrap_or_default(),
    ]
    .join("\n");
    let ask = AiAsk::new(ASK)
        .system(SYSTEM)
        .var("name", s(p.values(), "name"))
        .var("brand", title("brand").as_str())
        .var("category", title("category").as_str())
        .var("options", options.join("; ").as_str())
        .var("tags", tags.join(", ").as_str())
        .var("texts", texts.as_str())
        .var("notes", notes.as_str())
        .by(by);
    let t: Texts = records.ai().ask_json(org, ask).await?;
    if t.description.trim().is_empty() {
        return Err(ApiError::new(
            axum::http::StatusCode::BAD_GATEWAY,
            "The AI did not answer with usable texts. Try again, or say more about the product.",
        ));
    }
    let mut content = t.content;
    content.highlights.truncate(12);
    content.specifications.truncate(40);
    content.questions.truncate(40);
    Ok(Texts {
        short_description: cut(&t.short_description, 500),
        description: cut(&t.description, 9000),
        seo_title: cut(&t.seo_title, 120),
        seo_description: cut(&t.seo_description, 400),
        content,
    })
}
