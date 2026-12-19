//! Scoring a lead: the quality record kept per lead (`crm_evidence`: one evidence item per criterion or
//! sub-criterion, with its provenance, plus the result, origin, revision, diagnostics and findings), the evidence a
//! person or an agent decides, the automatic checks merged with it (a person's decision is never overwritten; a
//! check that disagrees sets `conflict`), and the score event appended to the history.

use crate::Crm;
use crate::checks;
use crate::quality::events::{self, NewEvent, Trigger, Via};
use crate::quality::model;
use crate::quality::providers::{self, Diagnostic, Outside, Trouble};
use crate::quality::{self, Config, Evidence, Item, Score, Statuses};
use crate::rules::{self, Duplicate, text};
use crate::store;
use axum::http::StatusCode;
use mongodb::Database;
use mongodb::bson::{self, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::{Actor, Outcome, RecordView, Records};
use schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashMap};

pub const ENGINE_VERSION: &str = "dashapp-quality/1";
pub const MIN_TEXT: usize = 3;
pub const MAX_TEXT: usize = 1000;
pub const MAX_URL: usize = 500;
pub const MAX_DECISIONS: usize = 50;
pub const MAX_SOURCES: usize = 5;
/// How long an outside observation is trusted before a reverify is due.
const FRESH_DAYS: i64 = 30;

fn refuse(message: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, message)
}

// ---- Evidence decisions ----

/// One decision about an item: verified (earns its points), failed (not met) or pending (clears the decision).
#[derive(Debug, Clone, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Decision {
    /// The item's key, as the lead's quality details list them (`criterion` or `criterion.sub`).
    pub key: String,
    /// verified, failed or pending.
    pub status: String,
    /// What proves it (verified) or why it is not met (failed): 3 to 1000 characters.
    #[serde(default, alias = "note")]
    pub evidence: String,
    /// The public http(s) link it was verified from (at most 500 characters). Required for a verified decision made
    /// by an agent.
    #[serde(default, alias = "source_url", alias = "sourceUrl")]
    pub source: String,
    /// More links (at most 5).
    #[serde(default)]
    pub sources: Vec<String>,
    /// Anything else worth keeping (at most 1000 characters).
    #[serde(default)]
    pub notes: String,
}

/// A decision that passed the rules.
#[derive(Debug, Clone, PartialEq)]
pub struct Clean {
    pub key: String,
    pub status: Evidence,
    pub evidence: String,
    pub source: String,
    pub sources: Vec<String>,
    pub notes: String,
}

fn clean_text(s: &str) -> String {
    s.trim().chars().take(MAX_TEXT).collect()
}

fn url_ok(s: &str) -> bool {
    let s = s.trim();
    (s.starts_with("https://") || s.starts_with("http://"))
        && s.len() > 8
        && s.chars().count() <= MAX_URL
        && !s.contains(char::is_whitespace)
}

/// The evidence rules: 1 to 50 decisions, known keys sent once, a verified item says what proves it (and an agent's
/// says where from), a failed item says why, and every link is http(s). Answers every problem at once.
pub fn check_decisions(
    items: &[Item],
    decisions: &[Decision],
    via: Via,
) -> Result<Vec<Clean>, Vec<String>> {
    let mut problems = Vec::new();
    if decisions.is_empty() {
        problems.push("Send at least one item to decide.".to_owned());
    }
    if decisions.len() > MAX_DECISIONS {
        problems.push(format!("Decide at most {MAX_DECISIONS} items at a time."));
    }
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for d in decisions {
        let key = d.key.trim();
        if !items.iter().any(|i| i.key == key) {
            problems.push(format!(
                "{key}: not an item of the published scoring model. Read the lead's quality details for the item keys."
            ));
            continue;
        }
        if !seen.insert(key.to_owned()) {
            problems.push(format!("{key}: sent twice."));
            continue;
        }
        let Some(status) = Evidence::parse(d.status.trim()) else {
            problems.push(format!(
                "{key}: the status must be verified, failed or pending."
            ));
            continue;
        };
        let evidence = d.evidence.trim();
        let source = d.source.trim();
        let sources: Vec<String> = d
            .sources
            .iter()
            .map(|s| s.trim().to_owned())
            .filter(|s| !s.is_empty())
            .collect();
        if !source.is_empty() && !url_ok(source) {
            problems.push(format!("{key}: the source must be an http(s) link."));
        }
        if sources.len() > MAX_SOURCES {
            problems.push(format!("{key}: give at most {MAX_SOURCES} more sources."));
        }
        if sources.iter().any(|s| !url_ok(s)) {
            problems.push(format!("{key}: every source must be an http(s) link."));
        }
        if evidence.chars().count() > MAX_TEXT || d.notes.trim().chars().count() > MAX_TEXT {
            problems.push(format!(
                "{key}: keep the evidence and notes to {MAX_TEXT} characters."
            ));
        }
        match status {
            Evidence::Verified if evidence.chars().count() < MIN_TEXT => problems.push(format!(
                "{key}: say what proves it (the evidence) before marking it verified."
            )),
            Evidence::Verified if matches!(via, Via::Mcp | Via::Ai) && source.is_empty() => {
                problems.push(format!(
                    "{key}: an AI-verified item needs the public source link it was verified from."
                ))
            }
            Evidence::Failed if evidence.chars().count() < MIN_TEXT => {
                problems.push(format!("{key}: say why it is not met."));
            }
            _ => {}
        }
        out.push(Clean {
            key: key.to_owned(),
            status,
            evidence: clean_text(evidence),
            source: source.to_owned(),
            sources,
            notes: clean_text(&d.notes),
        });
    }
    if problems.is_empty() {
        Ok(out)
    } else {
        Err(problems)
    }
}

/// The evidence rules' problems as one refusal (`problems` lists each).
pub fn refuse_problems(problems: Vec<String>) -> ApiError {
    ApiError {
        status: StatusCode::UNPROCESSABLE_ENTITY,
        message: problems.first().cloned().unwrap_or_default(),
        extra: Some(("problems", json!(problems))),
    }
}

// ---- The quality record ----

/// What is kept about one lead's quality.
#[derive(Debug, Clone, Default)]
pub struct Record {
    pub exists: bool,
    pub items: Map<String, Value>,
    pub result: Value,
    pub revision: i64,
    pub origin: String,
    pub candidate: Option<String>,
    pub diagnostics: Vec<Value>,
    pub findings: Vec<Value>,
    pub intel_checked_at: Option<String>,
    pub config_version: Option<i64>,
    /// The key of the scoring model the score was worked out with.
    pub model: String,
    pub scored_at: Option<String>,
}

fn id_of(org: &str, lead: &str) -> String {
    format!("{org}:{lead}")
}

fn list(d: &Document, k: &str) -> Vec<Value> {
    store::to_json(d.get(k))
        .as_array()
        .cloned()
        .unwrap_or_default()
}

fn opt_text(d: &Document, k: &str) -> Option<String> {
    d.get_str(k)
        .ok()
        .map(str::to_owned)
        .filter(|s| !s.is_empty())
}

impl Record {
    pub fn from_doc(d: &Document) -> Self {
        Self {
            exists: true,
            items: store::to_json(d.get("items"))
                .as_object()
                .cloned()
                .unwrap_or_default(),
            result: store::to_json(d.get("result")),
            revision: d.get_i64("revision").unwrap_or(0),
            origin: opt_text(d, "origin").unwrap_or_else(|| "manual".into()),
            candidate: opt_text(d, "candidate"),
            diagnostics: list(d, "diagnostics"),
            findings: list(d, "findings"),
            intel_checked_at: opt_text(d, "intelCheckedAt"),
            config_version: d.get_i64("configVersion").ok(),
            model: opt_text(d, "model").unwrap_or_else(|| model::ONE.into()),
            scored_at: opt_text(d, "scoredAt"),
        }
    }

    /// Whether a score is stored (records written before scores were kept have none).
    pub fn scored(&self) -> bool {
        self.result.get("score").is_some_and(Value::is_number)
    }
}

pub async fn load(db: &Database, org: &str, lead: &str) -> ApiResult<Record> {
    let d = store::coll(db, store::EVIDENCE)
        .find_one(doc! { "_id": id_of(org, lead) })
        .await?;
    Ok(d.as_ref().map(Record::from_doc).unwrap_or_else(|| Record {
        origin: "manual".into(),
        ..Record::default()
    }))
}

/// Writes the record if nobody wrote it since `rec.revision` was read; false when someone did.
async fn write(
    db: &Database,
    org: &str,
    lead: &str,
    rec: &Record,
    summary: &Value,
) -> ApiResult<bool> {
    let set = doc! {
        "org": org,
        "lead": lead,
        "items": store::to_bson(&Value::Object(rec.items.clone()))?,
        "result": store::to_bson(&rec.result)?,
        "summary": store::to_bson(summary)?,
        "score": rec.result.get("score").and_then(Value::as_f64),
        "revision": rec.revision + 1,
        "origin": &rec.origin,
        "candidate": rec.candidate.clone(),
        "diagnostics": store::to_bson(&Value::Array(rec.diagnostics.clone()))?,
        "findings": store::to_bson(&Value::Array(rec.findings.clone()))?,
        "intelCheckedAt": rec.intel_checked_at.clone(),
        "configVersion": rec.config_version,
        "model": &rec.model,
        "scoredAt": rec.scored_at.clone(),
        "engineVersion": ENGINE_VERSION,
        "updatedAt": bson::DateTime::now(),
    };
    let coll = store::coll(db, store::EVIDENCE);
    let id = id_of(org, lead);
    let filter = if rec.revision == 0 {
        doc! { "_id": &id, "$or": [{ "revision": 0_i64 }, { "revision": { "$exists": false } }] }
    } else {
        doc! { "_id": &id, "revision": rec.revision }
    };
    let done = coll
        .update_one(filter, doc! { "$set": set.clone() })
        .await?;
    if done.matched_count == 1 {
        return Ok(true);
    }
    if rec.revision == 0 && coll.find_one(doc! { "_id": &id }).await?.is_none() {
        let mut fresh = set;
        fresh.insert("_id", &id);
        return match coll.insert_one(fresh).await {
            Ok(_) => Ok(true),
            Err(e) if e.to_string().contains("E11000") => Ok(false),
            Err(e) => Err(e.into()),
        };
    }
    Ok(false)
}

pub fn statuses_of(items: &Map<String, Value>) -> Statuses {
    items
        .iter()
        .filter_map(|(k, v)| Some((k.clone(), Evidence::parse(v.get("status")?.as_str()?)?)))
        .collect()
}

/// What the lead carries about its score: band, qualification, gates and items still open.
pub fn summary_of(score: &Score, version: i64, at: &str) -> Value {
    let gate = |s: &str| score.gates.iter().filter(|g| g.state == s).count();
    json!({
        "score": score.score,
        "classification": score.classification,
        "label": score.classification_label,
        "tone": score.tone,
        "qualification": score.qualification,
        "verification": score.verification,
        "failedGates": gate("failed"),
        "pendingGates": gate("pending"),
        "pendingItems": score.pending_items,
        "configVersion": version,
        "scoredAt": at,
    })
}

/// (verified + failed) / items, as a whole percentage.
pub fn completeness(score: &Score) -> i64 {
    let total = score.verified_items + score.pending_items + score.failed_items;
    if total == 0 {
        return 0;
    }
    #[allow(clippy::cast_possible_truncation, clippy::cast_precision_loss)]
    let pct = (((score.verified_items + score.failed_items) as f64 / total as f64) * 100.0).round()
        as i64;
    pct
}

// ---- What the checks know about a lead ----

/// What the database checks read: the other leads sharing an identity key, and the newest email-verifier status.
#[derive(Debug, Clone, Default)]
pub struct Facts {
    pub duplicates: Vec<Duplicate>,
    pub email_status: Option<String>,
}

/// The newest email-verifier status of each email: `email-checks` read once.
pub async fn email_statuses(records: &Records, org: &str) -> ApiResult<HashMap<String, String>> {
    let mut out = HashMap::new();
    for r in records.all(org, "email-checks", &Map::new()).await? {
        if let (Some(e), Some(s)) = (
            text(&r.values, "email")
                .as_deref()
                .and_then(rules::email_key),
            text(&r.values, "status"),
        ) {
            out.insert(e, s);
        }
    }
    Ok(out)
}

/// The facts of one lead, with every lead and the email statuses already read (bulk callers read them once).
pub fn facts_with(
    lead: &RecordView,
    all: &[RecordView],
    emails: &HashMap<String, String>,
) -> Facts {
    Facts {
        duplicates: rules::duplicates(
            &lead.values,
            all.iter()
                .filter(|r| r.deleted_at.is_none())
                .map(|r| (r.id.as_str(), &r.values)),
            Some(&lead.id),
        ),
        email_status: text(&lead.values, "email")
            .as_deref()
            .and_then(rules::email_key)
            .and_then(|e| emails.get(&e).cloned()),
    }
}

pub async fn facts(records: &Records, org: &str, lead: &RecordView) -> ApiResult<Facts> {
    let all = records.all(org, "leads", &Map::new()).await?;
    let emails = email_statuses(records, org).await?;
    Ok(facts_with(lead, &all, &emails))
}

// ---- Automatic checks ----

/// What a check found for one item, with where it came from.
#[derive(Debug, Clone, PartialEq)]
pub struct Found {
    pub key: String,
    pub status: Evidence,
    pub note: String,
    pub provider: &'static str,
    pub method: &'static str,
    pub confidence: &'static str,
    pub observed: Value,
    pub sources: Vec<String>,
    pub expires: bool,
}

/// Everything one run of the checks produced.
#[derive(Debug, Clone, Default)]
pub struct Checked {
    pub found: Vec<Found>,
    pub diagnostics: Vec<Diagnostic>,
    pub findings: Vec<Value>,
    pub skipped: Vec<String>,
    pub external: bool,
}

fn found(
    item: &Item,
    status: Evidence,
    note: impl Into<String>,
    provider: &'static str,
    method: &'static str,
) -> Found {
    Found {
        key: item.key.clone(),
        status,
        note: note.into(),
        provider,
        method,
        confidence: "high",
        observed: Value::Null,
        sources: Vec::new(),
        expires: false,
    }
}

fn pass(ok: bool) -> Evidence {
    if ok {
        Evidence::Verified
    } else {
        Evidence::Failed
    }
}

/// The database checks, which never call out: duplicates, the email verifier's word, a phone and a social profile.
pub fn database_checks(cfg: &Config, values: &Map<String, Value>, facts: &Facts) -> Vec<Found> {
    let mut out = Vec::new();
    for item in quality::enabled_items(cfg) {
        let f = match item.auto_check.as_str() {
            "crm-uniqueness" => match facts.duplicates.first() {
                Some(d) => found(
                    &item,
                    Evidence::Failed,
                    rules::duplicate_message(d),
                    "crm",
                    "database",
                ),
                None => found(
                    &item,
                    Evidence::Verified,
                    "No other CRM lead shares its phone, email, website or social profile.",
                    "crm",
                    "database",
                ),
            },
            "has-phone" => {
                let ok = text(values, "phone").is_some() || text(values, "whatsapp").is_some();
                found(
                    &item,
                    pass(ok),
                    if ok {
                        "The lead has a phone or WhatsApp number."
                    } else {
                        "No phone or WhatsApp number on this lead."
                    },
                    "crm",
                    "rules",
                )
            }
            "has-social-profile" => {
                let ok = text(values, "socialProfile").is_some();
                found(
                    &item,
                    pass(ok),
                    if ok {
                        "The lead has a social profile link."
                    } else {
                        "No social profile on this lead."
                    },
                    "crm",
                    "rules",
                )
            }
            "email-deliverable" => match (text(values, "email"), facts.email_status.as_deref()) {
                (None, _) => found(
                    &item,
                    Evidence::Failed,
                    "No email on this lead.",
                    "crm",
                    "rules",
                ),
                (Some(e), Some("valid" | "risky")) => found(
                    &item,
                    Evidence::Verified,
                    format!("{e} was verified deliverable by the Email Verifier."),
                    "email-verifier",
                    "database",
                ),
                (Some(e), Some("invalid")) => found(
                    &item,
                    Evidence::Failed,
                    format!("The Email Verifier found {e} undeliverable."),
                    "email-verifier",
                    "database",
                ),
                (Some(_), _) => {
                    let mut f = found(
                        &item,
                        Evidence::Pending,
                        "Check the email with the Email Verifier.",
                        "email-verifier",
                        "database",
                    );
                    f.confidence = "low";
                    f
                }
            },
            "website-reachable" if text(values, "website").is_none() => found(
                &item,
                Evidence::Failed,
                "No website on this lead.",
                "crm",
                "rules",
            ),
            "maps-listing" | "maps-reviews-min" if text(values, "name").is_none() => found(
                &item,
                Evidence::Failed,
                "The lead has no name to look up.",
                "crm",
                "rules",
            ),
            "social-followers-min" | "days-since-last-post"
                if text(values, "socialProfile").is_none() =>
            {
                found(
                    &item,
                    Evidence::Failed,
                    "No social profile on this lead.",
                    "crm",
                    "rules",
                )
            }
            _ => continue,
        };
        out.push(f);
    }
    out
}

fn diag(
    code: &'static str,
    provider: &'static str,
    item: &Item,
    message: impl Into<String>,
) -> Diagnostic {
    Diagnostic {
        code,
        provider,
        check: item.auto_check.clone(),
        item: item.key.clone(),
        message: message.into(),
        api: providers::is_api_trouble(code),
        at: store::now_iso(),
    }
}

fn threshold_of(item: &Item) -> i64 {
    #[allow(clippy::cast_possible_truncation)]
    item.threshold.map_or(1, |t| t as i64)
}

/// The full run: the database checks, then (with `outside`) the checks that call out. `deep` also checks the email's
/// mail server live when the verifier has no word on it.
pub async fn run_checks(
    cfg: &Config,
    values: &Map<String, Value>,
    facts: &Facts,
    outside: Option<&Outside<'_>>,
    deep: bool,
) -> Checked {
    let mut out = Checked {
        found: database_checks(cfg, values, facts),
        external: outside.is_some(),
        ..Checked::default()
    };
    let Some(o) = outside else {
        return out;
    };
    let decided: Vec<String> = out
        .found
        .iter()
        .filter(|f| f.status != Evidence::Pending)
        .map(|f| f.key.clone())
        .collect();
    let name = text(values, "name").unwrap_or_default();
    let city = text(values, "city").unwrap_or_default();
    let mut listing: Option<Result<Option<providers::Listing>, Trouble>> = None;
    let mut profile: Option<Result<providers::Profile, Trouble>> = None;
    for item in quality::enabled_items(cfg) {
        if decided.contains(&item.key) {
            continue;
        }
        let skip = |out: &mut Checked, t: &Trouble, provider: &'static str| {
            out.diagnostics
                .push(diag(t.code, provider, &item, t.message.clone()));
            out.skipped.push(format!(
                "{}: the {} check failed ({}).",
                item.name, item.auto_check, t.message
            ));
        };
        match item.auto_check.as_str() {
            "email-deliverable" => {
                // Up to two live checks: the lead's email and its first contact's.
                let mut emails: Vec<String> = text(values, "email").into_iter().collect();
                emails.extend(
                    rules::contact_rows(values)
                        .iter()
                        .filter_map(|r| text(r, "email")),
                );
                emails.dedup();
                if !deep && facts.email_status.is_some() {
                    continue;
                }
                let mut verdict = None;
                for e in emails.iter().take(2) {
                    let domain = e.rsplit('@').next().unwrap_or_default();
                    match checks::has_mail_server(o.crm, domain).await {
                        Some(true) => {
                            verdict = Some((
                                Evidence::Verified,
                                format!(
                                    "{e} has a mail server (checked live on {}).",
                                    &store::now_iso()[..10]
                                ),
                            ));
                            break;
                        }
                        Some(false) => {
                            verdict = Some((
                                Evidence::Failed,
                                format!("{e} has no mail server (checked live)."),
                            ));
                        }
                        None => {
                            let t = Trouble {
                                code: providers::TEMPORARY_ERROR,
                                message: "The DNS lookup did not answer.".into(),
                            };
                            skip(&mut out, &t, "dns");
                        }
                    }
                }
                if let Some((status, note)) = verdict {
                    let mut f = found(&item, status, note, "dns", "web");
                    f.confidence = "medium";
                    f.expires = true;
                    out.found.retain(|x| x.key != item.key);
                    out.found.push(f);
                }
            }
            "website-reachable" => {
                let Some(url) = text(values, "website") else {
                    continue;
                };
                match providers::website(o.http, &url).await {
                    Ok(Some(title)) => {
                        let note = if title.is_empty() {
                            "The website answered with a page.".to_owned()
                        } else {
                            format!("The website answered with the page \"{title}\".")
                        };
                        let mut f = found(&item, Evidence::Verified, note, "website", "web");
                        f.observed = json!(title);
                        f.sources = vec![url.clone()];
                        f.expires = true;
                        out.found.push(f);
                    }
                    Ok(None) => {
                        let mut f = found(
                            &item,
                            Evidence::Failed,
                            "The website did not answer with a readable page; check it by hand.",
                            "website",
                            "web",
                        );
                        f.confidence = "medium";
                        f.sources = vec![url.clone()];
                        f.expires = true;
                        out.found.push(f);
                    }
                    Err(t) => skip(&mut out, &t, "website"),
                }
            }
            "maps-listing" | "maps-reviews-min" => {
                if listing.is_none() {
                    let got = providers::maps_listing(o, &name, &city).await;
                    if let Ok(Some(l)) = &got {
                        out.findings.push(json!({
                            "kind": "maps-listing", "label": l.title, "detail": l.address, "rating": l.rating,
                            "reviews": l.reviews, "url": l.url, "provider": "serper",
                        }));
                    }
                    listing = Some(got);
                }
                match listing.as_ref() {
                    Some(Err(t)) => skip(&mut out, t, "serper"),
                    Some(Ok(None)) => {
                        let where_ = if city.is_empty() {
                            String::new()
                        } else {
                            format!(" in {city}")
                        };
                        let mut f = found(
                            &item,
                            Evidence::Failed,
                            format!("No maps listing matching \"{name}\" was found{where_}."),
                            "serper",
                            "api-metric",
                        );
                        f.confidence = "medium";
                        f.expires = true;
                        out.found.push(f);
                    }
                    Some(Ok(Some(l))) if item.auto_check == "maps-listing" => {
                        let mut f = found(
                            &item,
                            Evidence::Verified,
                            format!("Maps listing \"{}\" ({}) matches.", l.title, l.address),
                            "serper",
                            "api-metric",
                        );
                        f.observed = json!(l.title);
                        f.sources = vec![l.url.clone()]
                            .into_iter()
                            .filter(|u| !u.is_empty())
                            .collect();
                        f.expires = true;
                        out.found.push(f);
                    }
                    Some(Ok(Some(l))) => match l.reviews {
                        None => {
                            out.diagnostics.push(diag(
                                providers::INSUFFICIENT_EVIDENCE,
                                "serper",
                                &item,
                                "The maps listing does not show a review count.",
                            ));
                        }
                        Some(n) => {
                            let need = threshold_of(&item);
                            let note = if n >= need {
                                format!("{n} reviews on the maps listing (needs {need}).")
                            } else {
                                format!("Needs {need} reviews; the maps listing has {n}.")
                            };
                            let mut f = found(&item, pass(n >= need), note, "serper", "api-metric");
                            f.observed = json!(n);
                            f.sources = vec![l.url.clone()]
                                .into_iter()
                                .filter(|u| !u.is_empty())
                                .collect();
                            f.expires = true;
                            out.found.push(f);
                        }
                    },
                    None => {}
                }
            }
            "social-followers-min" | "days-since-last-post" => {
                let Some(link) = text(values, "socialProfile") else {
                    continue;
                };
                if profile.is_none() {
                    let got = providers::social_profile(o, &link).await;
                    if let Ok(p) = &got {
                        out.findings.push(json!({
                            "kind": "social-profile", "label": p.name, "followers": p.followers,
                            "lastPostAt": p.last_post_at, "url": p.url, "provider": "social",
                        }));
                    }
                    profile = Some(got);
                }
                match profile.as_ref() {
                    Some(Err(t)) => skip(&mut out, t, "social"),
                    Some(Ok(p)) => {
                        let need = threshold_of(&item);
                        let (observed, ok, note) = if item.auto_check == "social-followers-min" {
                            match p.followers {
                                Some(n) => (
                                    n,
                                    n >= need,
                                    if n >= need {
                                        format!(
                                            "{n} followers on the social profile (needs {need})."
                                        )
                                    } else {
                                        format!(
                                            "Needs {need} followers; the social profile has {n}."
                                        )
                                    },
                                ),
                                None => {
                                    out.diagnostics.push(diag(providers::INSUFFICIENT_EVIDENCE, "social", &item, "The provider did not say how many followers the profile has."));
                                    continue;
                                }
                            }
                        } else {
                            match p
                                .last_post_at
                                .as_deref()
                                .and_then(|t| providers::days_since(t, store::now_ms()))
                            {
                                Some(days) => (
                                    days,
                                    days <= need,
                                    if days <= need {
                                        format!("Last posted {days} days ago (at most {need}).")
                                    } else {
                                        format!(
                                            "Last posted {days} days ago; needs a post within {need} days."
                                        )
                                    },
                                ),
                                None => {
                                    out.diagnostics.push(diag(
                                        providers::INSUFFICIENT_EVIDENCE,
                                        "social",
                                        &item,
                                        "The provider did not say when the profile last posted.",
                                    ));
                                    continue;
                                }
                            }
                        };
                        let mut f = found(&item, pass(ok), note, "social", "api-metric");
                        f.observed = json!(observed);
                        f.sources = vec![p.url.clone()];
                        f.expires = true;
                        out.found.push(f);
                    }
                    None => {}
                }
            }
            _ => {}
        }
    }
    out
}

/// Puts what the checks found into the items: an automatic item is replaced, a person's decision is kept, and a
/// check that disagrees with it sets `conflict` on it.
pub fn merge(items: &mut Map<String, Value>, found: &[Found], version: i64) -> Vec<String> {
    let now = store::now_iso();
    let mut conflicts = Vec::new();
    for f in found {
        let status = serde_json::to_value(f.status).unwrap_or(Value::Null);
        if let Some(Value::Object(mine)) = items.get_mut(&f.key)
            && mine.get("auto").and_then(Value::as_bool) == Some(false)
        {
            if mine.get("status") == Some(&status) {
                mine.insert("conflict".into(), Value::Null);
            } else {
                let says = status.as_str().unwrap_or_default().to_uppercase();
                mine.insert(
                    "conflict".into(),
                    json!(format!("The automatic check now says {says}: {}", f.note)),
                );
                conflicts.push(f.key.clone());
            }
            continue;
        }
        let expires = f.expires.then(|| {
            bson::DateTime::from_millis(store::now_ms() + FRESH_DAYS * 86_400_000)
                .try_to_rfc3339_string()
                .unwrap_or_default()
        });
        items.insert(
            f.key.clone(),
            json!({
                "status": status, "note": f.note, "evidence": f.note, "source": f.sources.first().cloned().unwrap_or_default(),
                "sources": f.sources, "notes": "", "by": "automatic check", "at": now, "auto": true, "via": "system",
                "provider": f.provider, "method": f.method, "confidence": f.confidence, "observed": f.observed,
                "expiresAt": expires, "engineVersion": ENGINE_VERSION, "configVersion": version, "conflict": null,
            }),
        );
    }
    conflicts
}

/// Puts a person's (or an agent's) decisions into the items. Pending clears the decision.
pub fn apply(
    items: &mut Map<String, Value>,
    decisions: &[Clean],
    by: &str,
    via: Via,
    version: i64,
) {
    let now = store::now_iso();
    for d in decisions {
        if d.status == Evidence::Pending {
            items.remove(&d.key);
            continue;
        }
        let status = serde_json::to_value(d.status).unwrap_or(Value::Null);
        let mut sources = Vec::new();
        if !d.source.is_empty() {
            sources.push(d.source.clone());
        }
        sources.extend(d.sources.iter().cloned());
        items.insert(
            d.key.clone(),
            json!({
                "status": status, "note": d.evidence, "evidence": d.evidence, "source": d.source, "sources": sources,
                "notes": d.notes, "by": by, "at": now, "auto": false, "via": via.as_str(),
                "provider": if via == Via::Manual { "person" } else { via.as_str() }, "method": "manual",
                "confidence": "high", "observed": null, "expiresAt": null, "engineVersion": ENGINE_VERSION,
                "configVersion": version, "conflict": null,
            }),
        );
    }
}

// ---- Scoring ----

/// How to score.
pub struct Run<'a> {
    pub trigger: Trigger,
    pub via: Via,
    pub by: &'a str,
    pub decisions: Vec<Clean>,
    pub outside: Option<&'a Outside<'a>>,
    pub deep: bool,
    /// Set the record's origin (`research` when the lead came through Lead research).
    pub origin: Option<&'a str>,
    pub candidate: Option<&'a str>,
}

impl<'a> Run<'a> {
    pub fn new(trigger: Trigger, via: Via, by: &'a str) -> Self {
        Self {
            trigger,
            via,
            by,
            decisions: Vec::new(),
            outside: None,
            deep: false,
            origin: None,
            candidate: None,
        }
    }
}

/// What a scoring answered.
#[derive(Debug, Clone)]
pub struct Scored {
    pub score: Score,
    pub items: Map<String, Value>,
    pub lead: RecordView,
    pub diagnostics: Vec<Value>,
    pub skipped: Vec<String>,
    pub conflicts: Vec<String>,
    pub before: Option<f64>,
}

impl Scored {
    pub fn json(&self) -> Value {
        json!({
            "score": self.score, "evidence": self.items, "lead": self.lead.json(), "diagnostics": self.diagnostics,
            "skipped": self.skipped, "conflicts": self.conflicts, "before": self.before,
        })
    }
}

/// Puts the score, band and qualification on the lead when they changed.
async fn put_on_lead(
    records: &Records,
    org: &str,
    lead: &RecordView,
    score: &Score,
    by: &str,
) -> ApiResult<RecordView> {
    let changes = json!({ "score": score.score, "classification": score.classification_label, "qualification": score.qualification });
    let changes = changes.as_object().cloned().unwrap_or_default();
    let mut current = lead.clone();
    for _ in 0..3 {
        let same = changes.iter().all(|(k, v)| {
            current.values.get(k).unwrap_or(&Value::Null) == v
                || (k == "classification"
                    && v == ""
                    && current.values.get(k).is_none_or(Value::is_null))
        });
        if same {
            return Ok(current);
        }
        let mut values = current.values.clone();
        values.extend(changes.clone());
        match records
            .update(
                org,
                "leads",
                &current.id,
                &values,
                current.version,
                &Actor::person(by),
            )
            .await?
        {
            Outcome::Done(r) => return Ok(r),
            Outcome::NotFound => return Err(ApiError::not_found("No such lead.")),
            Outcome::Conflict(r) => current = r,
        }
    }
    Err(ApiError::new(
        StatusCode::CONFLICT,
        "This lead keeps changing. Try again in a moment.",
    ))
}

/// The lead's type, which picks the scoring model.
pub fn lead_type(lead: &RecordView) -> String {
    text(&lead.values, "leadType").unwrap_or_default()
}

/// Scores one lead: decisions applied, checks run and merged, the record written (retried 3 times when someone else
/// scored it at the same moment), the lead's summary fields updated, and the events appended.
pub async fn score(
    records: &Records,
    org: &str,
    lead: &RecordView,
    run: Run<'_>,
) -> ApiResult<Scored> {
    let db = &records.db;
    let model::Model {
        config: cfg,
        version,
        key,
    } = model::current(db, org, &lead_type(lead)).await?;
    let facts = facts(records, org, lead).await?;
    let checked = run_checks(&cfg, &lead.values, &facts, run.outside, run.deep).await;
    for _ in 0..3 {
        let mut rec = load(db, org, &lead.id).await?;
        let before_result = rec.result.clone();
        let before = before_result.get("score").and_then(Value::as_f64);
        let before_statuses = statuses_of(&rec.items);
        apply(&mut rec.items, &run.decisions, run.by, run.via, version);
        let conflicts = merge(&mut rec.items, &checked.found, version);
        let score = quality::score_lead(&cfg, &statuses_of(&rec.items)).map_err(refuse)?;
        let now = store::now_iso();
        let mut diagnostics: Vec<Value> = checked.diagnostics.iter().map(|d| json!(d)).collect();
        for key in &conflicts {
            diagnostics.push(json!({
                "code": providers::CONFLICTING_EVIDENCE, "provider": "crm", "check": "", "item": key,
                "message": "An automatic check disagrees with the decision recorded for this item.", "api": false, "at": now,
            }));
        }
        if checked.external {
            rec.diagnostics = diagnostics.clone();
            rec.findings = checked.findings.clone();
            rec.intel_checked_at = Some(now.clone());
        } else {
            // The database checks only replace their own diagnostics.
            rec.diagnostics
                .retain(|d| d.get("code") != Some(&json!(providers::CONFLICTING_EVIDENCE)));
            rec.diagnostics.extend(diagnostics.iter().cloned());
        }
        if let Some(o) = run.origin {
            rec.origin = o.to_owned();
        }
        if let Some(c) = run.candidate {
            rec.candidate = Some(c.to_owned());
        }
        rec.result = serde_json::to_value(&score).map_err(|e| ApiError::internal(&e))?;
        rec.config_version = Some(version);
        rec.model.clone_from(&key);
        rec.scored_at = Some(now.clone());
        let summary = summary_of(&score, version, &now);
        if !write(db, org, &lead.id, &rec, &summary).await? {
            continue;
        }
        let saved = put_on_lead(records, org, lead, &score, run.by).await?;
        let after_statuses = statuses_of(&rec.items);
        let changed: Vec<String> = after_statuses
            .iter()
            .filter(|(k, v)| before_statuses.get(*k) != Some(*v))
            .map(|(k, _)| k.clone())
            .chain(
                before_statuses
                    .keys()
                    .filter(|k| !after_statuses.contains_key(*k))
                    .cloned(),
            )
            .collect();
        if !run.decisions.is_empty() {
            events::append(
                db,
                org,
                NewEvent {
                    kind: events::EVIDENCE,
                    lead: Some(lead.id.clone()),
                    trigger: Some(Trigger::Evidence.as_str()),
                    via: run.via.as_str(),
                    by: run.by.to_owned(),
                    version: Some(version),
                    items: run.decisions.iter().map(|d| d.key.clone()).collect(),
                    detail: json!(run.decisions.iter().map(|d| json!({ "key": d.key, "status": d.status, "evidence": d.evidence, "source": d.source })).collect::<Vec<_>>()),
                    ..NewEvent::default()
                },
            )
            .await?;
        }
        let moved = before != Some(score.score)
            || before_result.get("qualification").and_then(Value::as_str)
                != Some(score.qualification);
        if moved || !run.trigger.quiet() {
            events::append(
                db,
                org,
                NewEvent {
                    kind: events::SCORE,
                    lead: Some(lead.id.clone()),
                    trigger: Some(run.trigger.as_str()),
                    via: run.via.as_str(),
                    by: run.by.to_owned(),
                    version: Some(version),
                    before,
                    after: Some(score.score),
                    classification: score.classification_label.clone(),
                    qualification: score.qualification.to_owned(),
                    items: changed,
                    detail: json!({ "external": checked.external, "deep": run.deep, "skipped": checked.skipped }),
                    ..NewEvent::default()
                },
            )
            .await?;
        }
        return Ok(Scored {
            score,
            items: rec.items,
            lead: saved,
            diagnostics: rec.diagnostics,
            skipped: checked.skipped,
            conflicts,
            before,
        });
    }
    Err(ApiError::new(
        StatusCode::CONFLICT,
        "This lead was being scored by someone else at the same moment. Try again.",
    ))
}

// ---- Reading ----

/// The item rows of a result with their evidence (one list for the tab and for agents).
fn item_rows(score: &Score, items: &Map<String, Value>) -> Vec<Value> {
    score
        .criteria
        .iter()
        .flat_map(|c| c.items.iter().map(move |i| (c, i)))
        .map(|(c, i)| {
            json!({
                "key": i.key, "criterion": c.name, "name": i.name, "points": i.points, "earned": i.earned,
                "status": i.status, "mandatory": i.mandatory, "autoCheck": i.auto_check, "threshold": i.threshold,
                "guidance": i.guidance, "evidence": items.get(&i.key),
            })
        })
        .collect()
}

/// Splits diagnostics into API trouble (never counted against the lead) and evidence problems.
pub fn split_diagnostics(all: &[Value]) -> Value {
    let (api, evidence): (Vec<&Value>, Vec<&Value>) = all.iter().partition(|d| {
        d.get("code")
            .and_then(Value::as_str)
            .is_some_and(providers::is_api_trouble)
    });
    json!({ "api": api, "evidence": evidence })
}

/// The Quality tab's (and the agents') view of one lead: summary, gates, breakdown, items with evidence and
/// provenance, staleness, completeness, diagnostics and findings.
pub async fn details(records: &Records, org: &str, lead: &RecordView) -> ApiResult<Value> {
    let db = &records.db;
    let model::Model {
        config: cfg,
        version: published,
        key,
    } = model::current(db, org, &lead_type(lead)).await?;
    let rec = load(db, org, &lead.id).await?;
    let now_score = quality::score_lead(&cfg, &statuses_of(&rec.items)).map_err(refuse)?;
    let scored = rec.scored();
    let result = if scored {
        rec.result.clone()
    } else {
        serde_json::to_value(&now_score).unwrap_or(Value::Null)
    };
    let stale = scored && (rec.model != key || rec.config_version.is_some_and(|v| v != published));
    Ok(json!({
        "leadId": lead.id,
        "leadName": text(&lead.values, "name").unwrap_or_default(),
        "scored": scored,
        "recorded": rec.exists,
        "result": result,
        "current": now_score,
        "items": item_rows(&now_score, &rec.items),
        "evidence": rec.items,
        "scoredVersion": rec.config_version,
        "publishedVersion": published,
        "ownModel": key != model::ONE,
        "stale": stale,
        "scoredAt": rec.scored_at,
        "origin": rec.origin,
        "candidate": rec.candidate,
        "completenessPct": completeness(&now_score),
        "diagnostics": split_diagnostics(&rec.diagnostics),
        "findings": rec.findings,
        "intelCheckedAt": rec.intel_checked_at,
        "config": cfg,
    }))
}

/// Just the diagnostics of a lead (what an agent reads before reverifying).
pub async fn diagnostics(records: &Records, org: &str, lead: &RecordView) -> ApiResult<Value> {
    let rec = load(&records.db, org, &lead.id).await?;
    Ok(json!({
        "leadId": lead.id,
        "diagnostics": split_diagnostics(&rec.diagnostics),
        "intelCheckedAt": rec.intel_checked_at,
        "findings": rec.findings,
        "note": "API trouble is the provider's fault and never counts against the lead.",
    }))
}

/// Every lead's stored summary, by lead id.
pub async fn summaries(db: &Database, org: &str) -> ApiResult<BTreeMap<String, Record>> {
    use futures::TryStreamExt;
    let docs: Vec<Document> = store::coll(db, store::EVIDENCE)
        .find(doc! { "org": org })
        .await?
        .try_collect()
        .await?;
    Ok(docs
        .iter()
        .map(|d| {
            (
                d.get_str("lead").unwrap_or_default().to_owned(),
                Record::from_doc(d),
            )
        })
        .collect())
}

/// Reads a lead that is not deleted.
pub async fn lead(records: &Records, org: &str, id: &str) -> ApiResult<RecordView> {
    records
        .get(org, "leads", id)
        .await?
        .filter(|r| r.deleted_at.is_none())
        .ok_or_else(|| ApiError::not_found("No such lead."))
}

/// For the older callers: scores with the database checks, plus the outside ones when `crm` is given.
pub async fn auto(
    crm: Option<&Crm>,
    records: &Records,
    org: &str,
    lead: &RecordView,
    by: &str,
    trigger: Trigger,
) -> ApiResult<Scored> {
    let outside = match crm {
        Some(crm) => Some(Outside::of(crm, records, org).await),
        None => None,
    };
    let mut run = Run::new(trigger, Via::System, by);
    run.outside = outside.as_ref();
    score(records, org, lead, run).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::quality::default_config;

    fn items() -> Vec<Item> {
        quality::enabled_items(&default_config())
    }

    fn d(key: &str, status: &str, evidence: &str, source: &str) -> Decision {
        Decision {
            key: key.into(),
            status: status.into(),
            evidence: evidence.into(),
            source: source.into(),
            sources: vec![],
            notes: String::new(),
        }
    }

    #[test]
    fn decisions_follow_the_rules() {
        let all = items();
        assert_eq!(
            check_decisions(&all, &[], Via::Manual).unwrap_err(),
            vec!["Send at least one item to decide."]
        );
        let ok = check_decisions(
            &all,
            &[d("contact.phone", "verified", "Called them.", "")],
            Via::Manual,
        )
        .unwrap();
        assert_eq!(ok[0].status, Evidence::Verified);
        let bad = check_decisions(
            &all,
            &[
                d("nope", "verified", "x", ""),
                d("contact.phone", "verified", "ok", ""),
                d("contact.email", "failed", "", ""),
                d("fit.need", "verified", "They said so", "ftp://x"),
                d("fit.budget", "verified", "Budget mail", ""),
            ],
            Via::Mcp,
        )
        .unwrap_err();
        assert!(bad[0].starts_with("nope: not an item"));
        assert!(
            bad.iter().any(|p| p
                == "contact.phone: say what proves it (the evidence) before marking it verified.")
        );
        assert!(
            bad.iter()
                .any(|p| p == "contact.email: say why it is not met.")
        );
        assert!(
            bad.iter()
                .any(|p| p == "fit.need: the source must be an http(s) link.")
        );
        assert!(
            bad.iter()
                .any(|p| p.starts_with("fit.budget: an AI-verified item needs"))
        );
        let twice = check_decisions(
            &all,
            &[
                d("fit.need", "pending", "", ""),
                d("fit.need", "pending", "", ""),
            ],
            Via::Manual,
        )
        .unwrap_err();
        assert_eq!(twice, vec!["fit.need: sent twice."]);
        let many: Vec<Decision> = (0..51).map(|_| d("fit.need", "pending", "", "")).collect();
        assert!(
            check_decisions(&all, &many, Via::Manual).unwrap_err()[0]
                .starts_with("Decide at most 50")
        );
    }

    #[test]
    fn a_person_is_never_overwritten() {
        let mut items = Map::new();
        apply(
            &mut items,
            &[Clean {
                key: "contact.phone".into(),
                status: Evidence::Verified,
                evidence: "Called them.".into(),
                source: String::new(),
                sources: vec![],
                notes: String::new(),
            }],
            "sam@acme.com",
            Via::Manual,
            1,
        );
        let f = Found {
            key: "contact.phone".into(),
            status: Evidence::Failed,
            note: "No phone or WhatsApp number on this lead.".into(),
            provider: "crm",
            method: "rules",
            confidence: "high",
            observed: Value::Null,
            sources: vec![],
            expires: false,
        };
        let conflicts = merge(&mut items, std::slice::from_ref(&f), 1);
        assert_eq!(conflicts, vec!["contact.phone"]);
        assert_eq!(items["contact.phone"]["status"], "verified");
        assert_eq!(
            items["contact.phone"]["conflict"],
            "The automatic check now says FAILED: No phone or WhatsApp number on this lead."
        );
        // An automatic item is replaced.
        let mut auto = Map::new();
        merge(
            &mut auto,
            &[Found {
                status: Evidence::Verified,
                ..f.clone()
            }],
            1,
        );
        merge(&mut auto, &[f], 2);
        assert_eq!(auto["contact.phone"]["status"], "failed");
        assert_eq!(auto["contact.phone"]["configVersion"], 2);
        // Pending clears a decision.
        apply(
            &mut items,
            &[Clean {
                key: "contact.phone".into(),
                status: Evidence::Pending,
                evidence: String::new(),
                source: String::new(),
                sources: vec![],
                notes: String::new(),
            }],
            "sam@acme.com",
            Via::Manual,
            1,
        );
        assert!(!items.contains_key("contact.phone"));
    }

    #[test]
    fn database_checks_read_the_lead() {
        let cfg = default_config();
        let v = json!({ "name": "Blue", "phone": "+91 98765 43210", "email": "a@acme.com" })
            .as_object()
            .unwrap()
            .clone();
        let f = database_checks(
            &cfg,
            &v,
            &Facts {
                duplicates: vec![],
                email_status: Some("valid".into()),
            },
        );
        let status = |k: &str| f.iter().find(|x| x.key == k).map(|x| x.status);
        assert_eq!(status("uniqueness"), Some(Evidence::Verified));
        assert_eq!(status("contact.phone"), Some(Evidence::Verified));
        assert_eq!(status("contact.email"), Some(Evidence::Verified));
        assert_eq!(status("presence.website"), Some(Evidence::Failed));
        assert_eq!(status("presence.social"), Some(Evidence::Failed));
        assert_eq!(status("fit.need"), None);
    }

    #[test]
    fn completeness_counts_decided_items() {
        let cfg = default_config();
        let mut s = Statuses::new();
        s.insert("contact.phone".into(), Evidence::Verified);
        s.insert("contact.email".into(), Evidence::Failed);
        let score = quality::score_lead(&cfg, &s).unwrap();
        let total = score.verified_items + score.pending_items + score.failed_items;
        #[allow(clippy::cast_possible_truncation, clippy::cast_precision_loss)]
        let want = ((2.0 / total as f64) * 100.0).round() as i64;
        assert_eq!(completeness(&score), want);
        let sum = summary_of(&score, 3, "2026-01-01T00:00:00Z");
        assert_eq!(sum["configVersion"], 3);
        assert!(sum["pendingGates"].as_u64().unwrap() >= 1);
    }

    #[test]
    fn diagnostics_are_split() {
        let all = vec![
            json!({ "code": "RATE_LIMITED" }),
            json!({ "code": "INSUFFICIENT_EVIDENCE" }),
        ];
        let s = split_diagnostics(&all);
        assert_eq!(s["api"].as_array().unwrap().len(), 1);
        assert_eq!(s["evidence"].as_array().unwrap().len(), 1);
    }
}
