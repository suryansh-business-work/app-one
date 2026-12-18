//! Lead discovery (Duncit `leadResearch.discovery.ts`, `leadResearch.discoveryStep.ts`, `leadResearch.ai.ts`): a
//! background job that plans up to 6 searches (the AI prompt `crm.lead_research.plan`, else the typed words), runs
//! each against each source (the maps search and the social-profile search, both through Serper), reads up to 8
//! results, optionally asks the AI for evidence quotes (kept only when they appear word for word), and saves the
//! results as DISCOVERY candidates, until the target of qualifying candidates is reached or the searches run out.

use super::candidate::{self, Input, Source};
use super::service::{self, SaveOpts, type_label};
use crate::Crm;
use crate::quality::engine::Decision;
use crate::quality::events::Via;
use crate::quality::providers::{Outside, Providers, code_for_status};
use crate::quality::{self, model};
use crate::store;
use axum::http::StatusCode;
use portal_engine::ai::{AiAsk, PromptDef};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::jobs::{JobCtx, JobKind, JobQuery, NewJob, Step};
use portal_engine::records::Records;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::sync::Arc;
use std::time::Duration;

pub const KIND: &str = "lead-discovery";
pub const PLAN_PROMPT: &str = "crm.lead_research.plan";
pub const EVIDENCE_PROMPT: &str = "crm.lead_research.evidence";
pub const SOURCES: [&str; 2] = ["maps", "social"];
pub const MAX_QUERIES: usize = 6;
pub const RESULTS_PER_SEARCH: usize = 8;
pub const MAX_RUNNING: u32 = 2;
pub const TARGET_DEFAULT: u32 = 20;
pub const SETTINGS: &str = "research-sources";

/// What a person asks a discovery for.
#[derive(Debug, Clone, Default, Deserialize, Serialize, JsonSchema, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Request {
    /// One of the CRM's lead types (default: the first).
    #[serde(alias = "lead_type")]
    pub lead_type: String,
    /// The city to search, 2 to 80 characters.
    pub city: String,
    /// Area or locality (at most 80).
    #[serde(alias = "locality")]
    pub area: String,
    /// What kind of business (at most 80).
    pub category: String,
    /// More words to search for, comma separated (at most 200).
    pub keywords: String,
    /// How many qualifying leads to find, 1 to 100 (default 20).
    #[serde(alias = "target_count")]
    pub target_count: Option<u32>,
    /// Count only candidates scoring at least this (0 to 100, at most 2 decimals); none: qualified ones.
    #[serde(alias = "min_score")]
    pub min_score: Option<f64>,
    /// maps and/or social; none: the lead type's default.
    pub sources: Vec<String>,
    /// Ask the AI for evidence quotes from each result (default on).
    #[serde(alias = "ai_evidence")]
    pub ai_evidence: Option<bool>,
}

/// One planned search.
#[derive(Debug, Clone, Default, Deserialize, Serialize, JsonSchema, PartialEq)]
#[serde(default)]
pub struct Search {
    pub query: String,
    pub source: String,
}

/// What the job keeps (and a retry starts again from).
#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Params {
    pub request: Request,
    pub target: u32,
    pub sources: Vec<String>,
    pub queries: Vec<String>,
    pub searches: Vec<Search>,
    pub plan_note: String,
    pub ai_evidence: bool,
}

/// Every problem with a request, by field.
pub fn check(r: &Request, types: &[(String, String)]) -> Vec<(&'static str, String)> {
    let mut out = Vec::new();
    let city = r.city.trim().chars().count();
    if city == 0 {
        out.push(("city", "Pick the city to search".to_owned()));
    } else if !(2..=80).contains(&city) {
        out.push((
            "city",
            "Keep the city between 2 and 80 characters".to_owned(),
        ));
    }
    for (f, v, max) in [
        ("area", &r.area, 80),
        ("category", &r.category, 80),
        ("keywords", &r.keywords, 200),
    ] {
        if v.trim().chars().count() > max {
            out.push((f, format!("Keep this under {max} characters")));
        }
    }
    if let Some(t) = r.target_count
        && !(1..=100).contains(&t)
    {
        out.push((
            "targetCount",
            "Enter a whole number from 1 to 100".to_owned(),
        ));
    }
    if let Some(m) = r.min_score
        && (!(0.0..=100.0).contains(&m) || ((m * 100.0).round() - m * 100.0).abs() > 1e-6)
    {
        out.push((
            "minScore",
            "Enter a score from 0 to 100, with at most 2 decimals".to_owned(),
        ));
    }
    if !r.lead_type.is_empty() && !types.iter().any(|(v, _)| *v == r.lead_type) {
        out.push(("leadType", "Pick one of the CRM's lead types".to_owned()));
    }
    if r.sources.iter().any(|s| !SOURCES.contains(&s.as_str())) {
        out.push(("sources", "Sources are maps and social".to_owned()));
    }
    out
}

/// The default sources of a lead type: people and communities use social, businesses (and
/// the types an organization adds) maps and social. An admin can
/// change them per type (`research-sources` settings).
pub fn default_sources(lead_type: &str) -> Vec<String> {
    match lead_type {
        "individual" | "creator" | "community" | "other" => vec!["social".into()],
        _ => vec!["maps".into(), "social".into()],
    }
}

pub async fn sources_for(records: &Records, org: &str, lead_type: &str) -> ApiResult<Vec<String>> {
    let (saved, _) = store::setting(&records.db, org, SETTINGS).await?;
    let custom: Option<Vec<String>> = saved
        .as_ref()
        .and_then(|v| v.get("sources"))
        .and_then(|m| m.get(lead_type))
        .and_then(|v| serde_json::from_value(v.clone()).ok())
        .filter(|v: &Vec<String>| !v.is_empty());
    Ok(custom.unwrap_or_else(|| default_sources(lead_type)))
}

/// The default sources of every type, as saved or shipped: `{ sources: { type: [..] }, revision }`.
pub async fn settings(records: &Records, org: &str) -> ApiResult<Value> {
    let (_, revision) = store::setting(&records.db, org, SETTINGS).await?;
    let mut map = serde_json::Map::new();
    for (t, _) in service::lead_types(records, org) {
        map.insert(t.clone(), json!(sources_for(records, org, &t).await?));
    }
    Ok(json!({ "sources": map, "revision": revision }))
}

pub async fn save_settings(
    records: &Records,
    org: &str,
    body: &Value,
    revision: i64,
    by: &str,
) -> ApiResult<Value> {
    let types = service::lead_types(records, org);
    let mut clean = serde_json::Map::new();
    for (t, v) in body
        .get("sources")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
    {
        if !types.iter().any(|(x, _)| x == t) {
            return Err(ApiError::new(
                StatusCode::UNPROCESSABLE_ENTITY,
                format!("\"{t}\" is not one of the CRM's lead types."),
            ));
        }
        let list: Vec<String> = serde_json::from_value(v.clone()).unwrap_or_default();
        if list.is_empty() || list.iter().any(|s| !SOURCES.contains(&s.as_str())) {
            return Err(ApiError::new(
                StatusCode::UNPROCESSABLE_ENTITY,
                "Pick maps, social or both for each lead type.",
            ));
        }
        clean.insert(t.clone(), json!(list));
    }
    store::save_setting(
        &records.db,
        org,
        SETTINGS,
        &json!({ "sources": clean }),
        revision,
        by,
    )
    .await?;
    settings(records, org).await
}

/// The searches used when the AI cannot plan: the category and each keyword, with the area and city.
pub fn fallback_queries(r: &Request, type_word: &str) -> Vec<String> {
    let mut topics: Vec<String> = Vec::new();
    for t in std::iter::once(r.category.as_str()).chain(r.keywords.split([',', ';'])) {
        let t = t.split_whitespace().collect::<Vec<_>>().join(" ");
        if !t.is_empty() && !topics.iter().any(|x| x.eq_ignore_ascii_case(&t)) {
            topics.push(t);
        }
    }
    if topics.is_empty() {
        topics.push(type_word.to_lowercase());
    }
    topics
        .into_iter()
        .take(MAX_QUERIES)
        .map(|t| {
            [t.as_str(), r.area.trim(), r.city.trim()]
                .iter()
                .filter(|s| !s.is_empty())
                .copied()
                .collect::<Vec<_>>()
                .join(" ")
        })
        .collect()
}

/// Every query against every source, in order.
pub fn searches(queries: &[String], sources: &[String]) -> Vec<Search> {
    queries
        .iter()
        .flat_map(|q| {
            sources.iter().map(move |s| Search {
                query: q.clone(),
                source: s.clone(),
            })
        })
        .collect()
}

/// "Discover 20 business leads in Pune" (with the area when there is one).
pub fn label(target: u32, type_label: &str, r: &Request) -> String {
    let place = if r.area.trim().is_empty() {
        r.city.trim().to_owned()
    } else {
        format!("{}, {}", r.area.trim(), r.city.trim())
    };
    format!(
        "Discover {target} {} leads in {place}",
        type_label.to_lowercase()
    )
}

#[derive(Deserialize, JsonSchema)]
struct Plan {
    /// Up to 6 web searches.
    queries: Vec<String>,
}

#[derive(Deserialize, JsonSchema)]
struct Quotes {
    items: Vec<Quote>,
}

#[derive(Deserialize, JsonSchema)]
struct Quote {
    key: String,
    quote: String,
}

pub fn prompts() -> Vec<PromptDef> {
    vec![
        PromptDef::user(
            PLAN_PROMPT,
            "Lead discovery: plan the searches",
            "Plan up to 6 short web searches that find {{lead_type}} leads in {{place}}. What they are: {{category}}. \
             Words to use: {{keywords}}. Each search is a few words a person would type, naming the place. Answer JSON \
             {\"queries\": [\"...\"]}.",
        )
        .describe("Turns a discovery request into up to 6 searches.")
        .require(&["lead_type", "place"]),
        PromptDef::user(
            EVIDENCE_PROMPT,
            "Lead discovery: evidence quotes",
            "Here is a page about the possible lead \"{{name}}\" ({{url}}):\n{{text}}\n\nFor each item below the page \
             proves, quote the exact words (8 to 160 characters, copied word for word) that prove it. Skip an item the \
             page does not prove. Items:\n{{items}}\n\nAnswer JSON {\"items\": [{\"key\": \"...\", \"quote\": \"...\"}]}.",
        )
        .describe("Reads a found page for evidence; a quote not on the page is dropped.")
        .require(&["name", "text", "items"]),
    ]
}

/// The AI's plan, else the typed words (with why in `note`).
pub async fn plan(
    records: &Records,
    org: &str,
    by: &str,
    r: &Request,
    type_word: &str,
) -> (Vec<String>, String) {
    let place = [r.area.trim(), r.city.trim()]
        .iter()
        .filter(|s| !s.is_empty())
        .copied()
        .collect::<Vec<_>>()
        .join(", ");
    let ask = AiAsk::new(PLAN_PROMPT)
        .var("lead_type", type_word.to_lowercase())
        .var("place", place)
        .var("category", r.category.trim())
        .var("keywords", r.keywords.trim())
        .by(by);
    match records.ai().ask_json::<Plan>(org, ask).await {
        Ok(p) => {
            let mut q: Vec<String> = Vec::new();
            for s in p.queries {
                let s = s.split_whitespace().collect::<Vec<_>>().join(" ");
                if !s.is_empty() && s.chars().count() <= 120 && !q.contains(&s) {
                    q.push(s);
                }
            }
            q.truncate(MAX_QUERIES);
            if q.is_empty() {
                (
                    fallback_queries(r, type_word),
                    "The AI returned no searches; searched the typed words.".into(),
                )
            } else {
                (q, String::new())
            }
        }
        Err(e) => (
            fallback_queries(r, type_word),
            format!(
                "AI search plan unavailable ({}); searched the typed words.",
                e.message
            ),
        ),
    }
}

fn not_configured() -> ApiError {
    ApiError {
        status: StatusCode::SERVICE_UNAVAILABLE,
        message: "Lead discovery needs the web-search provider key (CRM_SERPER_API_KEY). Ask an admin to set it up."
            .into(),
        extra: Some(("code", json!("NOT_CONFIGURED"))),
    }
}

pub fn configured(p: &Providers) -> bool {
    p.serper_key.is_some()
}

/// Starts a discovery: at most 2 running per person.
pub async fn start(
    crm: &Crm,
    records: &Records,
    org: &str,
    by: &str,
    mut r: Request,
) -> ApiResult<Value> {
    let types = service::lead_types(records, org);
    let problems = check(&r, &types);
    if let Some((_, first)) = problems.first() {
        let fields: serde_json::Map<String, Value> = problems
            .iter()
            .map(|(k, v)| ((*k).to_owned(), json!(v)))
            .collect();
        return Err(ApiError {
            status: StatusCode::UNPROCESSABLE_ENTITY,
            message: format!("{first}."),
            extra: Some(("fields", Value::Object(fields))),
        });
    }
    if !configured(&crm.providers()) {
        return Err(not_configured());
    }
    let running = records
        .jobs()
        .list(
            org,
            by,
            true,
            &JobQuery {
                kind: Some(KIND.into()),
                status: Some("running".into()),
                mine: true,
                page: 1,
                page_size: 10,
                ..JobQuery::default()
            },
        )
        .await?
        .1;
    if running >= u64::from(MAX_RUNNING) {
        return Err(ApiError::new(
            StatusCode::CONFLICT,
            format!(
                "You already have {running} discoveries running. Wait for one to finish or cancel it."
            ),
        ));
    }
    if r.lead_type.is_empty() {
        r.lead_type = types.first().map(|(v, _)| v.clone()).unwrap_or_default();
    }
    let target = r.target_count.unwrap_or(TARGET_DEFAULT);
    let sources = if r.sources.is_empty() {
        sources_for(records, org, &r.lead_type).await?
    } else {
        r.sources.clone()
    };
    let word = type_label(records, org, &r.lead_type);
    let (queries, plan_note) = plan(records, org, by, &r, &word).await;
    let p = Params {
        target,
        searches: searches(&queries, &sources),
        sources,
        queries,
        plan_note,
        ai_evidence: r.ai_evidence.unwrap_or(true),
        request: r.clone(),
    };
    let job = records
        .jobs()
        .start(
            org,
            NewJob::new(KIND, &label(target, &word, &r), by)
                .params(serde_json::to_value(&p).map_err(|e| ApiError::internal(&e))?)
                .url("/research?selectedtab=discoveries")
                .total(u64::from(target)),
        )
        .await?;
    Ok(json!({ "job": job, "plan": p }))
}

pub fn kind(crm: Arc<Crm>) -> JobKind {
    JobKind::new(KIND, move |ctx| step(crm.clone(), ctx))
        .shared()
        .max_running_per_person(MAX_RUNNING)
        .step_timeout(Duration::from_secs(300))
}

/// The text of a found result, for the sources list and the evidence quotes.
fn listing_text(p: &Value) -> String {
    let mut parts: Vec<String> = Vec::new();
    for k in ["title", "address", "category", "phoneNumber", "website"] {
        if let Some(s) = p[k].as_str().filter(|s| !s.is_empty()) {
            parts.push(s.to_owned());
        }
    }
    if let Some(r) = p["rating"].as_f64() {
        parts.push(format!(
            "Rated {r} from {} reviews",
            p["ratingCount"].as_i64().unwrap_or(0)
        ));
    }
    parts.join(". ")
}

/// A maps result as a candidate.
pub fn from_place(p: &Value, r: &Request) -> Input {
    let title = p["title"].as_str().unwrap_or_default().to_owned();
    let url = p["cid"]
        .as_str()
        .map(|c| format!("https://maps.google.com/?cid={c}"))
        .or_else(|| p["website"].as_str().map(str::to_owned))
        .unwrap_or_default();
    Input {
        name: title.clone(),
        lead_type: r.lead_type.clone(),
        city: r.city.trim().to_owned(),
        area: r.area.trim().to_owned(),
        address: p["address"].as_str().unwrap_or_default().to_owned(),
        category: p["category"]
            .as_str()
            .map_or_else(|| r.category.trim().to_owned(), str::to_owned),
        phones: p["phoneNumber"]
            .as_str()
            .map(str::to_owned)
            .into_iter()
            .collect(),
        website: p["website"].as_str().unwrap_or_default().to_owned(),
        sources: vec![Source {
            kind: "maps".into(),
            url,
            title,
            text: listing_text(p),
        }],
        ..Input::default()
    }
}

/// The name in a social result's title: "Blue Cafe (@bluecafe) • Instagram photos" → "Blue Cafe".
pub fn social_name(title: &str) -> String {
    let cut = [" (@", " • ", " | ", " - ", " on Instagram"]
        .iter()
        .filter_map(|m| title.find(m))
        .min()
        .unwrap_or(title.len());
    title[..cut].trim().to_owned()
}

/// Email addresses written in a text.
pub fn emails_in(text: &str) -> Vec<String> {
    let re = regex::Regex::new(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
        .expect("email pattern");
    let mut out: Vec<String> = Vec::new();
    for m in re.find_iter(text) {
        let e = m.as_str().trim_end_matches('.').to_lowercase();
        if !out.contains(&e) {
            out.push(e);
        }
    }
    out.truncate(candidate::MAX_EMAILS);
    out
}

/// A social search result (`organic` row) as a candidate.
pub fn from_social(o: &Value, r: &Request) -> Input {
    let title = o["title"].as_str().unwrap_or_default().to_owned();
    let link = o["link"].as_str().unwrap_or_default().to_owned();
    let snippet = o["snippet"].as_str().unwrap_or_default().to_owned();
    Input {
        name: social_name(&title),
        lead_type: r.lead_type.clone(),
        city: r.city.trim().to_owned(),
        area: r.area.trim().to_owned(),
        category: r.category.trim().to_owned(),
        description: snippet.chars().take(candidate::DESCRIPTION_MAX).collect(),
        emails: emails_in(&snippet),
        social_profile: link.clone(),
        sources: vec![Source {
            kind: "social".into(),
            url: link,
            title,
            text: snippet,
        }],
        ..Input::default()
    }
}

/// Runs one search: up to 8 results as candidates.
pub async fn run_search(
    http: &reqwest::Client,
    p: &Providers,
    s: &Search,
    r: &Request,
) -> Result<Vec<Input>, String> {
    let key = p
        .serper_key
        .as_deref()
        .ok_or("The web-search provider key is not set.")?;
    let (url, q) = if s.source == "maps" {
        (p.serper_url.clone(), s.query.clone())
    } else {
        (
            p.search_url.clone(),
            format!("site:instagram.com {}", s.query),
        )
    };
    let res = http
        .post(&url)
        .header("X-API-KEY", key)
        .json(&json!({ "q": q, "num": RESULTS_PER_SEARCH }))
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .map_err(|e| format!("The search did not answer ({e})."))?;
    let status = res.status().as_u16();
    if status >= 400 {
        return Err(format!(
            "The search answered {status} ({}).",
            code_for_status(status)
        ));
    }
    let body: Value = res
        .json()
        .await
        .map_err(|_| "The search answered something unreadable.".to_owned())?;
    let rows = if s.source == "maps" {
        body["places"].as_array().cloned().unwrap_or_default()
    } else {
        body["organic"].as_array().cloned().unwrap_or_default()
    };
    Ok(rows
        .iter()
        .take(RESULTS_PER_SEARCH)
        .map(|row| {
            if s.source == "maps" {
                from_place(row, r)
            } else {
                from_social(row, r)
            }
        })
        .collect())
}

/// Asks the AI which items a found page proves; keeps quotes that appear word for word.
async fn read_evidence(records: &Records, org: &str, by: &str, input: &Input) -> Vec<Decision> {
    let Some(src) = input.sources.first() else {
        return Vec::new();
    };
    let page = format!("{}\n{}", src.title, src.text);
    let Ok(m) = model::current(&records.db, org, &input.lead_type).await else {
        return Vec::new();
    };
    let items: Vec<String> = quality::enabled_items(&m.config)
        .iter()
        .map(|i| format!("- {}: {} {}", i.key, i.name, i.guidance))
        .collect();
    let ask = AiAsk::new(EVIDENCE_PROMPT)
        .var("name", input.name.clone())
        .var("url", src.url.clone())
        .var("text", page.clone())
        .var("items", items.join("\n"))
        .by(by);
    let Ok(q) = records.ai().ask_json::<Quotes>(org, ask).await else {
        return Vec::new();
    };
    let mut seen = Vec::new();
    q.items
        .into_iter()
        .filter(|x| candidate::quote_ok(&x.quote, &page))
        .filter(|x| {
            let fresh = !seen.contains(&x.key);
            seen.push(x.key.clone());
            fresh
        })
        .map(|x| Decision {
            key: x.key,
            status: "verified".into(),
            evidence: format!(
                "\"{}\" — {}",
                x.quote.trim(),
                if src.title.is_empty() {
                    &src.url
                } else {
                    &src.title
                }
            ),
            source: src.url.clone(),
            sources: Vec::new(),
            notes: String::new(),
        })
        .collect()
}

/// Whether a saved candidate counts toward the target.
pub fn qualifies(row: &Value, min_score: Option<f64>) -> bool {
    match min_score {
        Some(m) => row["score"].as_f64().is_some_and(|s| s >= m) && row["status"] == "new",
        None => row["qualification"] == "qualified" && row["status"] == "new",
    }
}

async fn step(crm: Arc<Crm>, ctx: JobCtx) -> Result<Step, String> {
    let p: Params = serde_json::from_value(ctx.params.clone()).map_err(|e| e.to_string())?;
    let at = ctx.cursor.as_ref().and_then(Value::as_u64).unwrap_or(0) as usize;
    let mut next = Step::done();
    if at == 0 {
        next = next.stat("searchesTotal", p.searches.len() as i64);
    }
    let Some(search) = p.searches.get(at) else {
        return Ok(
            next.result(json!({ "searches": p.searches.len(), "note": "The searches ran out." }))
        );
    };
    if ctx.cancelled().await {
        return Ok(next.result(json!({ "cancelled": true })));
    }
    let providers = crm.providers();
    let found = match run_search(&crm.http, &providers, search, &p.request).await {
        Ok(f) => f,
        Err(e) => {
            // A failed search fails that search, not the job.
            let more = at + 1 < p.searches.len();
            let base = if more {
                Step::more(json!(at + 1))
            } else {
                Step::done()
            };
            let mut s = base
                .stat("searchesRun", 1)
                .stat("searchesFailed", 1)
                .failure(format!("{} ({})", search.query, search.source), e);
            if at == 0 {
                s = s.stat("searchesTotal", p.searches.len() as i64);
            }
            return Ok(s);
        }
    };
    let mut inputs = Vec::new();
    let mut ai_used = false;
    for mut input in found.clone() {
        if p.ai_evidence {
            let d = read_evidence(&ctx.records, &ctx.org, &ctx.started_by, &input).await;
            ai_used |= !d.is_empty();
            input.evidence = d;
        }
        inputs.push(input);
    }
    let outside = Outside::of(&crm);
    let job_id = ctx.id.clone();
    let report = if inputs.is_empty() {
        json!({ "saved": [], "duplicates": [], "alreadyQueued": [], "refused": [] })
    } else {
        service::save(
            &ctx.records,
            &ctx.org,
            &ctx.started_by,
            &inputs,
            &SaveOpts {
                origin: "discovery",
                job: Some(&job_id),
                via: if ai_used { Via::Ai } else { Via::System },
                outside: Some(&outside),
            },
        )
        .await
        .map_err(|e| e.message)?
    };
    let len = |k: &str| report[k].as_array().map_or(0, Vec::len) as i64;
    let qualifying = report["saved"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|r| qualifies(r, p.request.min_score))
        .count() as u64;
    let reached = ctx.succeeded + qualifying >= u64::from(p.target);
    let more = !reached && at + 1 < p.searches.len();
    let mut s = if more {
        Step::more(json!(at + 1))
    } else {
        Step::done()
    };
    if at == 0 {
        s = s.stat("searchesTotal", p.searches.len() as i64);
    }
    s = s
        .stat("searchesRun", 1)
        .stat("found", found.len() as i64)
        .stat("saved", len("saved") - len("duplicates"))
        .stat("qualifying", qualifying as i64)
        .stat("duplicates", len("duplicates"))
        .stat("alreadyQueued", len("alreadyQueued"))
        .stat("refused", len("refused"))
        .succeeded(qualifying);
    if !more {
        s = s.result(json!({
            "reachedTarget": reached,
            "note": if reached { "The target was reached." } else { "The searches ran out." },
        }));
    }
    Ok(s)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn types() -> Vec<(String, String)> {
        vec![
            ("business".into(), "Business".into()),
            ("creator".into(), "Creator".into()),
        ]
    }

    #[test]
    fn checks_a_request() {
        let ok = Request {
            city: "Pune".into(),
            target_count: Some(20),
            min_score: Some(55.5),
            ..Request::default()
        };
        assert!(check(&ok, &types()).is_empty());
        let bad = Request {
            city: String::new(),
            keywords: "x".repeat(201),
            target_count: Some(0),
            min_score: Some(10.123),
            lead_type: "venue".into(),
            sources: vec!["tv".into()],
            ..Request::default()
        };
        let fields: Vec<&str> = check(&bad, &types()).iter().map(|(f, _)| *f).collect();
        assert_eq!(
            fields,
            vec![
                "city",
                "keywords",
                "targetCount",
                "minScore",
                "leadType",
                "sources"
            ]
        );
        assert_eq!(check(&bad, &types())[0].1, "Pick the city to search");
    }

    #[test]
    fn falls_back_to_the_typed_words() {
        let r = Request {
            city: "Pune".into(),
            area: "Baner".into(),
            category: "Cafe".into(),
            keywords: "live music; cafe, board games".into(),
            ..Request::default()
        };
        assert_eq!(
            fallback_queries(&r, "Business"),
            vec![
                "Cafe Baner Pune",
                "live music Baner Pune",
                "board games Baner Pune"
            ]
        );
        let bare = Request {
            city: "Pune".into(),
            ..Request::default()
        };
        assert_eq!(fallback_queries(&bare, "Creator"), vec!["creator Pune"]);
        let many = Request {
            city: "Pune".into(),
            keywords: "a,b,c,d,e,f,g,h".into(),
            ..Request::default()
        };
        assert_eq!(fallback_queries(&many, "x").len(), MAX_QUERIES);
    }

    #[test]
    fn plans_every_query_on_every_source_and_labels() {
        let s = searches(&["a".into(), "b".into()], &["maps".into(), "social".into()]);
        assert_eq!(s.len(), 4);
        assert_eq!((s[1].query.as_str(), s[1].source.as_str()), ("a", "social"));
        let r = Request {
            city: "Pune".into(),
            area: "Baner".into(),
            ..Request::default()
        };
        assert_eq!(
            label(20, "Business", &r),
            "Discover 20 business leads in Baner, Pune"
        );
        assert_eq!(default_sources("business"), vec!["maps", "social"]);
        assert_eq!(default_sources("creator"), vec!["social"]);
    }

    #[test]
    fn reads_results() {
        let r = Request {
            lead_type: "business".into(),
            city: "Pune".into(),
            category: "Cafe".into(),
            ..Request::default()
        };
        let p = json!({ "title": "Blue Cafe", "address": "FC Road", "phoneNumber": "+91 98765 43210", "rating": 4.4, "ratingCount": 120, "cid": "7" });
        let c = from_place(&p, &r);
        assert_eq!(c.phones, vec!["+91 98765 43210"]);
        assert_eq!(c.sources[0].url, "https://maps.google.com/?cid=7");
        assert!(c.sources[0].text.contains("Rated 4.4 from 120 reviews"));
        let o = json!({ "title": "Blue Cafe (@bluecafe) • Instagram photos and videos", "link": "https://www.instagram.com/bluecafe/", "snippet": "Cafe in Pune. Write to hello@bluecafe.in." });
        let s = from_social(&o, &r);
        assert_eq!(s.name, "Blue Cafe");
        assert_eq!(s.emails, vec!["hello@bluecafe.in"]);
        assert_eq!(s.social_profile, "https://www.instagram.com/bluecafe/");
    }

    #[test]
    fn counts_qualifying() {
        let row = json!({ "score": 60.0, "qualification": "not-qualified", "status": "new" });
        assert!(qualifies(&row, Some(55.0)));
        assert!(!qualifies(&row, Some(70.0)));
        assert!(!qualifies(&row, None));
        let dup = json!({ "score": 90.0, "qualification": "qualified", "status": "duplicate" });
        assert!(!qualifies(&dup, None));
    }
}
