//! Translating with AI, through the organization's own model (`records.ai()`): a background job works through the texts
//! of one language in batches. Every answer is held to the same rules as a person's, the glossary included, and waits
//! for a person to approve it.

use crate::Localization;
use crate::check;
use crate::languages::{self, Settings};
use crate::store::{self, Change, MISSING, OUTDATED, Query, Term};
use futures::TryStreamExt;
use mongodb::bson::{Document, doc};
use portal_engine::ai::{AiAsk, PromptDef};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::i18n::SOURCE;
use portal_engine::jobs::{Job, JobCtx, NewJob, Step};
use portal_engine::records::Records;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::sync::Arc;

pub const JOB: &str = "translate";
/// Texts per question.
const BATCH: usize = 25;
const RULES: &str = "translate-rules";
const ASK: &str = "translate-texts";

pub fn prompts() -> Vec<PromptDef> {
    vec![
        PromptDef::system(
            RULES,
            "Translation rules",
            "You translate the texts of business software (menus, buttons, labels, messages) from English. \
             Write what people in that field really say on a screen: short, natural and polite, never word by word. \
             Keep every name in curly brackets exactly as it is written, with its brackets; you may move it in the \
             sentence. Never add HTML, quotation marks or explanations. Keep product names, web addresses and codes. \
             A text with \"one\" counts something: answer its plural forms in \"forms\", with the keys zero, one, two, \
             few, many and other that the language has; \"other\" is always needed and keeps the count. \
             Every other text is answered in \"text\".",
        )
        .describe("What the AI keeps to when it translates the screens."),
        PromptDef::user(
            ASK,
            "Translate texts",
            "Translate these texts into {{language}}.\n\nGlossary:\n{{glossary}}\n\nTexts (n: its number, text: the \
             English text, one: how it reads for one, where: where it stands on the screen):\n{{texts}}\n\nAnswer every \
             number once.",
        )
        .describe("The question for one batch of texts.")
        .require(&["language", "glossary", "texts"]),
    ]
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
struct Answer {
    translations: Vec<Answered>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
struct Answered {
    /// The number of the text.
    n: usize,
    /// The translation.
    #[serde(default)]
    text: Option<String>,
    /// The plural forms of a text that counts something: one, few, many, other.
    #[serde(default)]
    forms: Option<BTreeMap<String, String>>,
}

impl Answered {
    fn value(self) -> Value {
        match (self.forms, self.text) {
            (Some(forms), _) if !forms.is_empty() => json!(forms),
            (_, text) => json!(text.unwrap_or_default()),
        }
    }
}

/// What to translate.
#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase", default)]
pub struct Order {
    /// The language's code.
    pub language: String,
    /// Only texts of this portal.
    pub portal: String,
    /// Only these texts (their ids), also when they have a translation already.
    pub ids: Vec<String>,
    /// Also the ones whose English wording changed since they were translated.
    pub outdated: bool,
}

/// The texts of an order that are still to do, by id.
async fn open(
    ext: &Localization,
    records: &Records,
    org: &str,
    order: &Order,
) -> ApiResult<Vec<Found>> {
    let settings = languages::load(records, org).await?;
    let catalog = ext.catalog.get(records, org).await?;
    let query = Query {
        language: order.language.clone(),
        portal: order.portal.clone(),
        ..Query::default()
    };
    let (all, _, wording) = store::search(records, org, &catalog, &settings, &query).await?;
    let mut out: Vec<Found> = all
        .into_iter()
        .filter(|f| {
            if order.ids.is_empty() {
                f.state == MISSING || (order.outdated && f.state == OUTDATED)
            } else {
                order.ids.contains(&f.entry.id)
            }
        })
        .map(|f| Found {
            said: wording.of(&f.entry).to_owned(),
            entry: f.entry,
        })
        .collect();
    out.sort_by(|a, b| a.entry.id.cmp(&b.entry.id));
    Ok(out)
}

struct Found {
    entry: Arc<crate::catalog::Entry>,
    said: String,
}

/// Starts translating. There is one job per language at a time.
pub async fn start(
    ext: &Localization,
    records: &Records,
    org: &str,
    by: &str,
    order: &Order,
) -> ApiResult<Job> {
    if order.language == SOURCE {
        return Err(ApiError::bad_request("English is what is translated from."));
    }
    if order.ids.len() > store::BULK_MAX {
        return Err(ApiError::bad_request(format!(
            "Choose at most {} texts.",
            store::BULK_MAX
        )));
    }
    let settings = languages::load(records, org).await?;
    let language = settings
        .language(&order.language)
        .ok_or_else(|| ApiError::not_found("Add this language first."))?;
    if running(records, org, &order.language).await? {
        return Err(ApiError::bad_request(format!(
            "{} is being translated already.",
            language.name
        )));
    }
    let todo = open(ext, records, org, order).await?.len();
    if todo == 0 {
        return Err(ApiError::bad_request(
            "There is nothing left to translate here.",
        ));
    }
    let job = NewJob::new(JOB, &format!("Translate into {}", language.name), by)
        .params(json!({ "language": order.language, "portal": order.portal, "ids": order.ids, "outdated": order.outdated }))
        .url(&format!("/texts?lang={}&state=review", order.language))
        .total(todo as u64);
    records.jobs().start(org, job).await
}

async fn running(records: &Records, org: &str, language: &str) -> ApiResult<bool> {
    let rows: Vec<Document> = records
        .db
        .collection::<Document>(portal_engine::jobs::JOBS)
        .find(doc! { "orgId": org, "kind": JOB, "status": portal_engine::jobs::RUNNING })
        .projection(doc! { "params": 1 })
        .await?
        .try_collect()
        .await?;
    let of = |r: &Document| {
        serde_json::from_str::<Order>(r.get_str("params").ok()?)
            .ok()
            .map(|o| o.language)
    };
    Ok(rows.iter().any(|r| of(r).as_deref() == Some(language)))
}

fn glossary(terms: &[Term], batch: &[Found]) -> String {
    let lines: Vec<String> = terms
        .iter()
        .filter(|t| batch.iter().any(|f| check::contains(&f.said, &t.term)))
        .map(|t| {
            if t.keep {
                format!("- {}: never translate it", t.term)
            } else {
                format!("- {}: {}", t.term, t.translation)
            }
        })
        .collect();
    if lines.is_empty() {
        "(none)".into()
    } else {
        lines.join("\n")
    }
}

/// The job: one batch per step, in the order of the ids.
pub async fn step(ext: Arc<Localization>, ctx: JobCtx) -> Result<Step, String> {
    let order: Order = serde_json::from_value(ctx.params.clone()).map_err(|e| e.to_string())?;
    let after = ctx.cursor.as_ref().and_then(Value::as_str).unwrap_or("");
    let said = |e: ApiError| e.message;
    let mut todo = open(&ext, &ctx.records, &ctx.org, &order)
        .await
        .map_err(said)?;
    todo.retain(|f| f.entry.id.as_str() > after);
    todo.truncate(BATCH);
    let Some(last) = todo.last().map(|f| f.entry.id.clone()) else {
        return Ok(Step::done());
    };
    let settings = languages::load(&ctx.records, &ctx.org)
        .await
        .map_err(said)?;
    let language = settings
        .language(&order.language)
        .ok_or("This language was removed.")?;
    let terms = store::terms(&ctx.records, &ctx.org, &order.language)
        .await
        .map_err(said)?;
    let texts: Vec<Value> = todo
        .iter()
        .enumerate()
        .map(|(i, f)| {
            let place = f.entry.places.first();
            let mut row = json!({ "n": i + 1, "text": f.said, "where": place.map(|p| format!("{} {}", p.kind, p.place)) });
            if let Some(one) = &f.entry.one {
                row["one"] = json!(one);
            }
            row
        })
        .collect();
    let ask = AiAsk::new(ASK)
        .system(RULES)
        .by(&ctx.started_by)
        .var(
            "language",
            format!(
                "{} ({}, {})",
                language.name, language.native_name, language.code
            ),
        )
        .var("glossary", glossary(&terms, &todo))
        .var("texts", serde_json::to_string(&texts).unwrap_or_default());
    let answer: Answer = ctx
        .records
        .ai()
        .ask_json(&ctx.org, ask)
        .await
        .map_err(said)?;
    let mut given: BTreeMap<usize, Value> = answer
        .translations
        .into_iter()
        .map(|a| (a.n, a.value()))
        .collect();
    let wording = store::Wording::load(&ctx.records, &ctx.org)
        .await
        .map_err(said)?;
    let mut step = Step::more(json!(last));
    for (i, f) in todo.iter().enumerate() {
        let outcome = save(&ctx, &order, &wording, &terms, f, given.remove(&(i + 1))).await;
        step = match outcome {
            Ok(()) => step.succeeded(1),
            Err(why) => step.failure(f.said.chars().take(80).collect::<String>(), why),
        };
    }
    Ok(step)
}

async fn save(
    ctx: &JobCtx,
    order: &Order,
    wording: &store::Wording,
    terms: &[Term],
    f: &Found,
    value: Option<Value>,
) -> Result<(), String> {
    let value = value.ok_or("The AI left this one out.")?;
    let keeps: Vec<Term> = terms.iter().filter(|t| t.keep).cloned().collect();
    if let Some(broken) = store::warnings(&keeps, &f.said, &value).into_iter().next() {
        return Err(broken);
    }
    let change = Change {
        locale: &order.language,
        entry: &f.entry,
        place: "",
        value,
        origin: "ai",
        approve: false,
        version: None,
    };
    store::save(&ctx.records, &ctx.org, &ctx.started_by, wording, change)
        .await
        .map(|_| ())
        .map_err(|e| store::why(&e))
}

/// The schedule: translates new texts by themselves where an organization wants that. Each set of missing texts is
/// tried once, so a text the AI cannot do is not asked for again and again.
pub async fn due(ext: &Localization, records: &Records) -> Result<(), String> {
    let rows: Vec<Document> = languages::coll(records)
        .find(doc! { "autoTranslate": true })
        .await
        .map_err(|e| e.to_string())?
        .try_collect()
        .await
        .map_err(|e| e.to_string())?;
    for row in rows {
        let org = row.get_str("_id").unwrap_or_default().to_owned();
        let tried = row.get_document("tried").cloned().unwrap_or_default();
        let settings = languages::read(row).map_err(|e| e.message)?;
        if let Err(e) = translate_new(ext, records, &org, &settings, &tried).await {
            tracing::warn!(org, error = %e.message, "translating new texts failed");
        }
    }
    Ok(())
}

async fn translate_new(
    ext: &Localization,
    records: &Records,
    org: &str,
    settings: &Settings,
    tried: &Document,
) -> ApiResult<()> {
    for language in settings.targets() {
        let order = Order {
            language: language.code.clone(),
            ..Order::default()
        };
        let ids = open(ext, records, org, &order)
            .await?
            .iter()
            .fold(String::new(), |all, f| all + &f.entry.id);
        let mark = crate::catalog::id_of(&ids);
        if ids.is_empty()
            || tried.get_str(&language.code) == Ok(mark.as_str())
            || running(records, org, &language.code).await?
        {
            continue;
        }
        let set = doc! { format!("tried.{}", language.code): &mark };
        languages::coll(records)
            .update_one(doc! { "_id": org }, doc! { "$set": set })
            .await?;
        start(ext, records, org, &settings.updated_by, &order).await?;
    }
    Ok(())
}
