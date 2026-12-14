//! Lead quality score rules: what a valid scoring model is, and how a lead's 0-100 score, band, gates and
//! qualification follow from its evidence. Pure: the routes read and write, this adds up.
//!
//! Arithmetic is done in hundredths (integers), so 33.33 + 33.33 + 33.34 is exactly 100 and a score never drifts
//! past 100 through rounding.

pub mod analytics;
pub mod engine;
pub mod events;
#[cfg(test)]
mod it;
pub mod mcp;
pub mod model;
pub mod preview;
pub mod providers;
pub mod recalc;
pub mod routes;
pub mod search;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::{BTreeMap, HashSet};

pub const MAX_SCORE: i64 = 100;
const SCALE: i64 = 100;
const MAX_TOTAL: i64 = MAX_SCORE * SCALE;
const MAX_THRESHOLD: i64 = 10_000_000;

pub const LIMIT_CRITERIA: usize = 30;
pub const LIMIT_SUB: usize = 12;
pub const LIMIT_BANDS: usize = 8;
pub const LIMIT_NAME: usize = 80;
pub const LIMIT_GUIDANCE: usize = 300;
pub const LIMIT_KEY: usize = 40;

/// Checks the server runs itself. `none`: a person records the evidence. The database checks (uniqueness, email,
/// phone, social profile) always run; the rest call out to a provider and run only when asked (reverify).
pub const AUTO_CHECKS: [&str; 10] = [
    "none",
    "crm-uniqueness",
    "email-deliverable",
    "website-reachable",
    "has-phone",
    "has-social-profile",
    "maps-listing",
    "maps-reviews-min",
    "social-followers-min",
    "days-since-last-post",
];
/// The checks that compare what the provider observed against the item's threshold: at least N reviews on the maps
/// listing, at least N followers on the social profile, at most N days since the last post.
pub const THRESHOLD_CHECKS: [&str; 3] = [
    "maps-reviews-min",
    "social-followers-min",
    "days-since-last-post",
];
pub const BAND_TONES: [&str; 3] = ["success", "warning", "error"];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Evidence {
    Verified,
    Pending,
    Failed,
}

impl Evidence {
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "verified" => Some(Self::Verified),
            "pending" => Some(Self::Pending),
            "failed" => Some(Self::Failed),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubCriterion {
    pub key: String,
    pub name: String,
    pub points: f64,
    pub mandatory: bool,
    pub auto_check: String,
    pub threshold: Option<f64>,
    pub guidance: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Criterion {
    pub key: String,
    pub name: String,
    pub weightage: f64,
    pub enabled: bool,
    pub mandatory: bool,
    pub auto_check: String,
    pub threshold: Option<f64>,
    pub guidance: String,
    pub sub_criteria: Vec<SubCriterion>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Band {
    pub key: String,
    pub label: String,
    pub min: f64,
    pub tone: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Config {
    pub criteria: Vec<Criterion>,
    /// None: qualification depends on the mandatory gates only.
    pub min_qualification_score: Option<f64>,
    pub bands: Vec<Band>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Draft,
    Publish,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Issue {
    /// Where in the model, e.g. `criteria.2.subCriteria.0.points`.
    pub path: String,
    pub code: &'static str,
    pub message: String,
    pub amount: Option<f64>,
}

/// A value as hundredths, or None when it is not a finite number with at most two decimals.
pub fn to_hundredths(value: f64) -> Option<i64> {
    if !value.is_finite() {
        return None;
    }
    let scaled = value * 100.0;
    let rounded = scaled.round();
    #[allow(clippy::cast_possible_truncation)]
    ((scaled - rounded).abs() < 1e-6).then_some(rounded as i64)
}

#[allow(clippy::cast_precision_loss)]
fn from_hundredths(value: i64) -> f64 {
    value as f64 / 100.0
}

/// "1.5", "100", "33.33": a number as people write it.
pub fn show(n: f64) -> String {
    let s = format!("{n:.2}");
    s.trim_end_matches('0').trim_end_matches('.').to_owned()
}

/// "Instagram Verification" → "instagram_verification".
pub fn slug_key(name: &str) -> String {
    let mut out = String::new();
    let mut gap = false;
    for c in name.to_lowercase().chars() {
        if c.is_ascii_lowercase() || c.is_ascii_digit() {
            if gap && !out.is_empty() {
                out.push('_');
            }
            gap = false;
            out.push(c);
        } else {
            gap = true;
        }
    }
    out.chars().take(LIMIT_KEY).collect()
}

fn key_ok(key: &str) -> bool {
    let b = key.as_bytes();
    !b.is_empty()
        && b.len() <= LIMIT_KEY
        && (b[0].is_ascii_lowercase() || b[0].is_ascii_digit())
        && b.iter()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'_')
}

/// A key that is not taken yet: the slug, then slug_2, slug_3…
fn free_key(base: &str, taken: &mut HashSet<String>) -> String {
    let root = if base.is_empty() { "item" } else { base };
    let mut candidate = root.to_owned();
    let mut n = 2;
    while taken.contains(&candidate) {
        let cut: String = root.chars().take(LIMIT_KEY - 4).collect();
        candidate = format!("{cut}_{n}");
        n += 1;
    }
    taken.insert(candidate.clone());
    candidate
}

/// Blank keys filled from the names (evidence is stored against keys); given keys are kept.
pub fn with_keys(mut body: Config) -> Config {
    let mut criterion_keys: HashSet<String> = body
        .criteria
        .iter()
        .filter(|c| !c.key.is_empty())
        .map(|c| c.key.clone())
        .collect();
    let mut band_keys: HashSet<String> = body
        .bands
        .iter()
        .filter(|b| !b.key.is_empty())
        .map(|b| b.key.clone())
        .collect();
    for c in &mut body.criteria {
        let mut sub_keys: HashSet<String> = c
            .sub_criteria
            .iter()
            .filter(|s| !s.key.is_empty())
            .map(|s| s.key.clone())
            .collect();
        if c.key.is_empty() {
            c.key = free_key(&slug_key(&c.name), &mut criterion_keys);
        }
        for s in &mut c.sub_criteria {
            if s.key.is_empty() {
                s.key = free_key(&slug_key(&s.name), &mut sub_keys);
            }
        }
    }
    for b in &mut body.bands {
        if b.key.is_empty() {
            b.key = free_key(&slug_key(&b.label), &mut band_keys);
        }
    }
    body
}

fn issue(
    path: impl Into<String>,
    code: &'static str,
    message: impl Into<String>,
    amount: Option<f64>,
) -> Issue {
    Issue {
        path: path.into(),
        code,
        message: message.into(),
        amount,
    }
}

/// A 0-100 value with at most two decimals, as hundredths; pushes the problem when it is not one.
fn checked_amount(
    value: f64,
    path: &str,
    label: &str,
    max: i64,
    issues: &mut Vec<Issue>,
) -> Option<i64> {
    if !value.is_finite() {
        issues.push(issue(
            path,
            "NOT_A_NUMBER",
            format!("{label} must be a number."),
            None,
        ));
        return None;
    }
    let Some(h) = to_hundredths(value) else {
        issues.push(issue(
            path,
            "TOO_MANY_DECIMALS",
            format!("{label} can have at most two decimals."),
            None,
        ));
        return None;
    };
    if !(0..=max).contains(&h) {
        let top = from_hundredths(max);
        issues.push(issue(
            path,
            "OUT_OF_RANGE",
            format!("{label} must be between 0 and {}.", show(top)),
            Some(top),
        ));
        return None;
    }
    Some(h)
}

fn check_name(name: &str, path: &str, issues: &mut Vec<Issue>) {
    let text = name.trim();
    if text.is_empty() {
        issues.push(issue(path, "NAME_REQUIRED", "Enter a name.", None));
    } else if text.chars().count() > LIMIT_NAME {
        #[allow(clippy::cast_precision_loss)]
        issues.push(issue(
            path,
            "NAME_TOO_LONG",
            format!("Keep names under {LIMIT_NAME} characters."),
            Some(LIMIT_NAME as f64),
        ));
    }
}

fn check_key(key: &str, path: &str, seen: &mut HashSet<String>, issues: &mut Vec<Issue>) {
    if !key_ok(key) {
        issues.push(issue(
            path,
            "KEY_INVALID",
            "Keys use lowercase letters, digits and underscores, up to 40 characters.",
            None,
        ));
    } else if seen.contains(key) {
        issues.push(issue(
            path,
            "KEY_DUPLICATE",
            format!("The key \"{key}\" is used twice."),
            None,
        ));
    }
    seen.insert(key.to_owned());
}

fn check_guidance(text: &str, path: &str, issues: &mut Vec<Issue>) {
    if text.chars().count() > LIMIT_GUIDANCE {
        #[allow(clippy::cast_precision_loss)]
        issues.push(issue(
            path,
            "NAME_TOO_LONG",
            format!("Keep guidance under {LIMIT_GUIDANCE} characters."),
            Some(LIMIT_GUIDANCE as f64),
        ));
    }
}

fn check_auto(auto_check: &str, threshold: Option<f64>, path: &str, issues: &mut Vec<Issue>) {
    if !AUTO_CHECKS.contains(&auto_check) {
        issues.push(issue(
            format!("{path}.autoCheck"),
            "AUTO_CHECK_INVALID",
            "Pick one of the listed automatic checks.",
            None,
        ));
        return;
    }
    let needs = THRESHOLD_CHECKS.contains(&auto_check);
    #[allow(clippy::cast_precision_loss)]
    let bad = threshold.is_none_or(|t| t.fract() != 0.0 || t < 1.0 || t > MAX_THRESHOLD as f64);
    if needs && bad {
        #[allow(clippy::cast_precision_loss)]
        issues.push(issue(
            format!("{path}.threshold"),
            "THRESHOLD_REQUIRED",
            format!("This check needs a whole-number threshold from 1 to {MAX_THRESHOLD}."),
            Some(MAX_THRESHOLD as f64),
        ));
    } else if !needs && threshold.is_some() {
        issues.push(issue(
            format!("{path}.threshold"),
            "THRESHOLD_UNUSED",
            "This check does not take a threshold; clear it.",
            None,
        ));
    }
}

/// The sub-criteria's points against the parent's weightage.
fn check_subs(c: &Criterion, path: &str, weight: Option<i64>, mode: Mode, issues: &mut Vec<Issue>) {
    let subs = &c.sub_criteria;
    if subs.len() > LIMIT_SUB {
        #[allow(clippy::cast_precision_loss)]
        issues.push(issue(
            format!("{path}.subCriteria"),
            "TOO_MANY",
            format!("A criterion can have at most {LIMIT_SUB} sub-criteria."),
            Some(LIMIT_SUB as f64),
        ));
    }
    if !subs.is_empty() && c.auto_check != "none" {
        issues.push(issue(
            format!("{path}.autoCheck"),
            "PARENT_AUTO_CHECK",
            "A criterion with sub-criteria is checked through its sub-criteria; set the check on them.",
            None,
        ));
    }
    let mut keys = HashSet::new();
    let mut sum = 0;
    let mut readable = true;
    for (i, s) in subs.iter().enumerate() {
        let sp = format!("{path}.subCriteria.{i}");
        check_name(&s.name, &format!("{sp}.name"), issues);
        check_key(&s.key, &format!("{sp}.key"), &mut keys, issues);
        check_auto(&s.auto_check, s.threshold, &sp, issues);
        check_guidance(&s.guidance, &format!("{sp}.guidance"), issues);
        match checked_amount(
            s.points,
            &format!("{sp}.points"),
            "Points",
            MAX_TOTAL,
            issues,
        ) {
            Some(p) => sum += p,
            None => readable = false,
        }
    }
    let Some(weight) = weight else { return };
    if subs.is_empty() || !readable {
        return;
    }
    if sum > weight {
        issues.push(issue(
            format!("{path}.subCriteria"),
            "SUB_SUM_OVER",
            format!(
                "Sub-criteria add up to {}, more than the {} this criterion is worth.",
                show(from_hundredths(sum)),
                show(from_hundredths(weight))
            ),
            Some(from_hundredths(sum - weight)),
        ));
    } else if mode == Mode::Publish && sum != weight {
        issues.push(issue(
            format!("{path}.subCriteria"),
            "SUB_SUM_MISMATCH",
            format!(
                "Sub-criteria add up to {}; give out the remaining {} points.",
                show(from_hundredths(sum)),
                show(from_hundredths(weight - sum))
            ),
            Some(from_hundredths(weight - sum)),
        ));
    }
}

fn check_criterion(
    c: &Criterion,
    index: usize,
    keys: &mut HashSet<String>,
    mode: Mode,
    issues: &mut Vec<Issue>,
) -> Option<i64> {
    let path = format!("criteria.{index}");
    check_name(&c.name, &format!("{path}.name"), issues);
    check_key(&c.key, &format!("{path}.key"), keys, issues);
    check_guidance(&c.guidance, &format!("{path}.guidance"), issues);
    if c.sub_criteria.is_empty() {
        check_auto(&c.auto_check, c.threshold, &path, issues);
    }
    let weight = checked_amount(
        c.weightage,
        &format!("{path}.weightage"),
        "Weightage",
        MAX_TOTAL,
        issues,
    );
    check_subs(c, &path, weight, mode, issues);
    weight
}

fn check_bands(bands: &[Band], issues: &mut Vec<Issue>) {
    if bands.len() > LIMIT_BANDS {
        #[allow(clippy::cast_precision_loss)]
        issues.push(issue(
            "bands",
            "TOO_MANY",
            format!("Use at most {LIMIT_BANDS} classification bands."),
            Some(LIMIT_BANDS as f64),
        ));
    }
    let mut keys = HashSet::new();
    let mut mins = HashSet::new();
    for (i, b) in bands.iter().enumerate() {
        let path = format!("bands.{i}");
        check_name(&b.label, &format!("{path}.label"), issues);
        check_key(&b.key, &format!("{path}.key"), &mut keys, issues);
        if !BAND_TONES.contains(&b.tone.as_str()) {
            issues.push(issue(
                format!("{path}.tone"),
                "BAND_TONE_INVALID",
                "Pick green, yellow or red.",
                None,
            ));
        }
        if let Some(min) = checked_amount(
            b.min,
            &format!("{path}.min"),
            "The band start",
            MAX_TOTAL,
            issues,
        ) && !mins.insert(min)
        {
            issues.push(issue(
                format!("{path}.min"),
                "KEY_DUPLICATE",
                format!("Two bands start at {}.", show(from_hundredths(min))),
                None,
            ));
        }
    }
    if !mins.contains(&0) {
        issues.push(issue(
            "bands",
            "BAND_ZERO_MISSING",
            "One band must start at 0 so every score has a classification.",
            None,
        ));
    }
}

/// The enabled criteria's weightage, in percent (two decimals).
pub fn weightage_total(criteria: &[Criterion]) -> f64 {
    from_hundredths(
        criteria
            .iter()
            .filter(|c| c.enabled)
            .map(|c| to_hundredths(c.weightage).unwrap_or(0))
            .sum(),
    )
}

/// Everything wrong with a model. A draft may be short of 100% (it is being built); nothing may ever go over
/// 100%, and publishing needs exactly 100% with every criterion's sub-criteria adding up to it.
pub fn validate(body: &Config, mode: Mode) -> Vec<Issue> {
    let mut issues = Vec::new();
    if body.criteria.len() > LIMIT_CRITERIA {
        #[allow(clippy::cast_precision_loss)]
        issues.push(issue(
            "criteria",
            "TOO_MANY",
            format!("Use at most {LIMIT_CRITERIA} criteria."),
            Some(LIMIT_CRITERIA as f64),
        ));
    }
    let mut keys = HashSet::new();
    let mut total = 0;
    let mut readable = true;
    for (i, c) in body.criteria.iter().enumerate() {
        match check_criterion(c, i, &mut keys, mode, &mut issues) {
            Some(w) if c.enabled => total += w,
            Some(_) => {}
            None => readable = false,
        }
    }
    if mode == Mode::Publish && !body.criteria.iter().any(|c| c.enabled) {
        issues.push(issue(
            "criteria",
            "NO_CRITERIA",
            "Enable at least one criterion before publishing.",
            None,
        ));
    }
    if readable && total > MAX_TOTAL {
        issues.push(issue(
            "criteria",
            "TOTAL_OVER",
            "Weightage cannot exceed 100%.",
            Some(from_hundredths(total - MAX_TOTAL)),
        ));
    } else if readable && mode == Mode::Publish && total < MAX_TOTAL {
        let rest = from_hundredths(MAX_TOTAL - total);
        issues.push(issue(
            "criteria",
            "TOTAL_UNDER",
            format!("Allocate the remaining {}% before publishing.", show(rest)),
            Some(rest),
        ));
    }
    if let Some(min) = body.min_qualification_score {
        checked_amount(
            min,
            "minQualificationScore",
            "The minimum qualifying score",
            MAX_TOTAL,
            &mut issues,
        );
    }
    check_bands(&body.bands, &mut issues);
    issues
}

// ---- Scoring ----

/// One thing evidence is recorded against: a sub-criterion, or a criterion that has none.
#[derive(Debug, Clone, PartialEq)]
pub struct Item {
    pub key: String,
    pub criterion_key: String,
    pub sub_key: Option<String>,
    pub name: String,
    /// Hundredths.
    pub points: i64,
    pub mandatory: bool,
    pub auto_check: String,
    pub threshold: Option<f64>,
    pub guidance: String,
}

pub fn items_of(c: &Criterion) -> Vec<Item> {
    if c.sub_criteria.is_empty() {
        return vec![Item {
            key: c.key.clone(),
            criterion_key: c.key.clone(),
            sub_key: None,
            name: c.name.clone(),
            points: to_hundredths(c.weightage).unwrap_or(0),
            // The criterion's own gate already covers its single item.
            mandatory: false,
            auto_check: c.auto_check.clone(),
            threshold: c.threshold,
            guidance: c.guidance.clone(),
        }];
    }
    c.sub_criteria
        .iter()
        .map(|s| Item {
            key: format!("{}.{}", c.key, s.key),
            criterion_key: c.key.clone(),
            sub_key: Some(s.key.clone()),
            name: s.name.clone(),
            points: to_hundredths(s.points).unwrap_or(0),
            mandatory: s.mandatory,
            auto_check: s.auto_check.clone(),
            threshold: s.threshold,
            guidance: s.guidance.clone(),
        })
        .collect()
}

/// Every item of the enabled criteria, in display order.
pub fn enabled_items(body: &Config) -> Vec<Item> {
    body.criteria
        .iter()
        .filter(|c| c.enabled)
        .flat_map(items_of)
        .collect()
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemResult {
    pub key: String,
    pub criterion_key: String,
    pub sub_key: Option<String>,
    pub name: String,
    pub points: f64,
    pub earned: f64,
    pub status: Evidence,
    pub mandatory: bool,
    pub auto_check: String,
    pub threshold: Option<f64>,
    pub guidance: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CriterionResult {
    pub key: String,
    pub name: String,
    pub max: f64,
    pub earned: f64,
    /// verified | partial | pending | failed
    pub status: &'static str,
    pub mandatory: bool,
    pub items: Vec<ItemResult>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Gate {
    pub key: String,
    pub name: String,
    /// passed | failed | pending
    pub state: &'static str,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Score {
    pub score: f64,
    pub max_score: i64,
    pub classification: String,
    pub classification_label: String,
    pub tone: String,
    /// qualified | not-qualified | pending-verification
    pub qualification: &'static str,
    /// complete | in-progress | pending
    pub verification: &'static str,
    pub min_qualification_score: Option<f64>,
    /// The score if every pending item were verified.
    pub potential_score: f64,
    pub gates: Vec<Gate>,
    pub verified_items: usize,
    pub pending_items: usize,
    pub failed_items: usize,
    pub criteria: Vec<CriterionResult>,
}

fn criterion_status(items: &[ItemResult]) -> &'static str {
    let verified = items
        .iter()
        .filter(|i| i.status == Evidence::Verified)
        .count();
    if verified == items.len() {
        "verified"
    } else if verified > 0 {
        "partial"
    } else if items.iter().any(|i| i.status == Evidence::Pending) {
        "pending"
    } else {
        "failed"
    }
}

/// A criterion gate passes on any verified item and fails only when every item failed.
fn criterion_gate(items: &[ItemResult]) -> &'static str {
    if items.iter().any(|i| i.status == Evidence::Verified) {
        "passed"
    } else if items.iter().all(|i| i.status == Evidence::Failed) {
        "failed"
    } else {
        "pending"
    }
}

fn item_gate(s: Evidence) -> &'static str {
    match s {
        Evidence::Verified => "passed",
        Evidence::Failed => "failed",
        Evidence::Pending => "pending",
    }
}

/// The band a score falls in: the one with the highest start at or below it.
pub fn classify(score: f64, bands: &[Band]) -> Option<&Band> {
    let mut sorted: Vec<&Band> = bands.iter().collect();
    sorted.sort_by(|a, b| b.min.total_cmp(&a.min));
    sorted.into_iter().find(|b| b.min <= score)
}

fn qualification_of(gates: &[Gate], earned: i64, potential: i64, min: Option<i64>) -> &'static str {
    let passed = gates.iter().all(|g| g.state == "passed");
    if passed && min.is_none_or(|m| earned >= m) {
        return "qualified";
    }
    let cannot_reach = min.is_some_and(|m| potential < m);
    if gates.iter().any(|g| g.state == "failed") || cannot_reach {
        "not-qualified"
    } else {
        "pending-verification"
    }
}

fn verification_of(verified: usize, failed: usize, pending: usize) -> &'static str {
    if verified + failed + pending == 0 || verified + failed == 0 {
        "pending"
    } else if pending == 0 {
        "complete"
    } else {
        "in-progress"
    }
}

pub type Statuses = BTreeMap<String, Evidence>;

/// A lead's score from the published model and the status of each item. Only verified items earn points;
/// anything without a status is pending. Errs when the model would let a score pass 100 (a published model never
/// does, so that is a bug, never a lead to save).
pub fn score_lead(body: &Config, statuses: &Statuses) -> Result<Score, String> {
    let (mut earned, mut max, mut pending_points) = (0_i64, 0_i64, 0_i64);
    let (mut nv, mut np, mut nf) = (0, 0, 0);
    let mut gates = Vec::new();
    let mut criteria = Vec::new();
    for c in body.criteria.iter().filter(|c| c.enabled) {
        let mut item_gates = Vec::new();
        let mut items = Vec::new();
        let (mut c_earned, mut c_max) = (0, 0);
        for item in items_of(c) {
            let status = statuses
                .get(&item.key)
                .copied()
                .unwrap_or(Evidence::Pending);
            match status {
                Evidence::Verified => nv += 1,
                Evidence::Pending => {
                    np += 1;
                    pending_points += item.points;
                }
                Evidence::Failed => nf += 1,
            }
            if item.mandatory {
                item_gates.push(Gate {
                    key: item.key.clone(),
                    name: format!("{} › {}", c.name, item.name),
                    state: item_gate(status),
                });
            }
            let got = if status == Evidence::Verified {
                item.points
            } else {
                0
            };
            c_earned += got;
            c_max += item.points;
            items.push(ItemResult {
                key: item.key,
                criterion_key: item.criterion_key,
                sub_key: item.sub_key,
                name: item.name,
                points: from_hundredths(item.points),
                earned: from_hundredths(got),
                status,
                mandatory: item.mandatory,
                auto_check: item.auto_check,
                threshold: item.threshold,
                guidance: item.guidance,
            });
        }
        if c.mandatory {
            gates.push(Gate {
                key: c.key.clone(),
                name: c.name.clone(),
                state: criterion_gate(&items),
            });
        }
        gates.extend(item_gates);
        earned += c_earned;
        max += c_max;
        criteria.push(CriterionResult {
            key: c.key.clone(),
            name: c.name.clone(),
            max: from_hundredths(c_max),
            earned: from_hundredths(c_earned),
            status: criterion_status(&items),
            mandatory: c.mandatory,
            items,
        });
    }
    if max > MAX_TOTAL {
        return Err(
            "This scoring model lets a score pass 100; publish a valid model first.".into(),
        );
    }
    let score = from_hundredths(earned);
    let band = classify(score, &body.bands);
    let min = body.min_qualification_score;
    Ok(Score {
        score,
        max_score: MAX_SCORE,
        classification: band.map(|b| b.key.clone()).unwrap_or_default(),
        classification_label: band.map(|b| b.label.clone()).unwrap_or_default(),
        tone: band.map_or_else(|| "error".to_owned(), |b| b.tone.clone()),
        qualification: qualification_of(
            &gates,
            earned,
            earned + pending_points,
            min.and_then(to_hundredths),
        ),
        verification: verification_of(nv, nf, np),
        min_qualification_score: min,
        potential_score: from_hundredths(earned + pending_points),
        gates,
        verified_items: nv,
        pending_items: np,
        failed_items: nf,
        criteria,
    })
}

// ---- Reading what a client sends ----

fn text(v: &Map<String, Value>, k: &str) -> String {
    v.get(k)
        .and_then(Value::as_str)
        .unwrap_or_default()
        .trim()
        .to_owned()
}

fn number(v: &Map<String, Value>, k: &str) -> f64 {
    v.get(k).and_then(Value::as_f64).unwrap_or(f64::NAN)
}

fn threshold(v: &Map<String, Value>) -> Option<f64> {
    match v.get("threshold") {
        None | Some(Value::Null) => None,
        Some(x) => Some(x.as_f64().unwrap_or(f64::NAN)),
    }
}

fn auto(v: &Map<String, Value>) -> String {
    let a = text(v, "autoCheck");
    if a.is_empty() { "none".into() } else { a }
}

fn objects(v: Option<&Value>) -> Vec<Map<String, Value>> {
    v.and_then(Value::as_array)
        .map(|a| a.iter().filter_map(|x| x.as_object().cloned()).collect())
        .unwrap_or_default()
}

/// A model exactly as typed: nothing is clamped or rounded, so validation sees what was sent. Keys are filled.
pub fn from_input(input: &Value) -> Config {
    let o = input.as_object().cloned().unwrap_or_default();
    let criteria = objects(o.get("criteria"))
        .iter()
        .map(|c| Criterion {
            key: text(c, "key"),
            name: text(c, "name"),
            weightage: number(c, "weightage"),
            enabled: c.get("enabled").and_then(Value::as_bool) != Some(false),
            mandatory: c.get("mandatory").and_then(Value::as_bool) == Some(true),
            auto_check: auto(c),
            threshold: threshold(c),
            guidance: text(c, "guidance"),
            sub_criteria: objects(c.get("subCriteria"))
                .iter()
                .map(|s| SubCriterion {
                    key: text(s, "key"),
                    name: text(s, "name"),
                    points: number(s, "points"),
                    mandatory: s.get("mandatory").and_then(Value::as_bool) == Some(true),
                    auto_check: auto(s),
                    threshold: threshold(s),
                    guidance: text(s, "guidance"),
                })
                .collect(),
        })
        .collect();
    let bands = objects(o.get("bands"))
        .iter()
        .map(|b| Band {
            key: text(b, "key"),
            label: text(b, "label"),
            min: number(b, "min"),
            tone: text(b, "tone"),
        })
        .collect();
    let min_qualification_score = match o.get("minQualificationScore") {
        None | Some(Value::Null) => None,
        Some(v) => Some(v.as_f64().unwrap_or(f64::NAN)),
    };
    with_keys(Config {
        criteria,
        min_qualification_score,
        bands,
    })
}

// ---- The model every lead type starts with ----

/// Green 80-100, yellow 40-79, red 0-39.
pub fn default_bands() -> Vec<Band> {
    [
        ("excellent", "Excellent", 80.0, "success"),
        ("good", "Good", 60.0, "warning"),
        ("moderate", "Moderate", 40.0, "warning"),
        ("low", "Low", 20.0, "error"),
        ("very_low", "Very low", 0.0, "error"),
    ]
    .into_iter()
    .map(|(k, l, m, t)| Band {
        key: k.into(),
        label: l.into(),
        min: m,
        tone: t.into(),
    })
    .collect()
}

fn sub(
    key: &str,
    name: &str,
    points: f64,
    mandatory: bool,
    auto_check: &str,
    guidance: &str,
) -> SubCriterion {
    SubCriterion {
        key: key.into(),
        name: name.into(),
        points,
        mandatory,
        auto_check: auto_check.into(),
        threshold: None,
        guidance: guidance.into(),
    }
}

fn crit(
    key: &str,
    name: &str,
    weightage: f64,
    mandatory: bool,
    auto_check: &str,
    guidance: &str,
    subs: Vec<SubCriterion>,
) -> Criterion {
    Criterion {
        key: key.into(),
        name: name.into(),
        weightage,
        enabled: true,
        mandatory,
        auto_check: auto_check.into(),
        threshold: None,
        guidance: guidance.into(),
        sub_criteria: subs,
    }
}

/// Version 1 of every lead type: adds up to exactly 100, each criterion's sub-criteria to its weightage.
pub fn default_config() -> Config {
    Config {
        min_qualification_score: Some(60.0),
        bands: default_bands(),
        criteria: vec![
            crit(
                "uniqueness",
                "Not already in the CRM",
                20.0,
                true,
                "crm-uniqueness",
                "No other lead shares its phone, email or website.",
                vec![],
            ),
            crit(
                "contact",
                "Reachable contact",
                30.0,
                true,
                "none",
                "",
                vec![
                    sub(
                        "phone",
                        "Phone number on record",
                        10.0,
                        false,
                        "has-phone",
                        "A phone number we can call.",
                    ),
                    sub(
                        "email",
                        "Email that accepts mail",
                        10.0,
                        false,
                        "email-deliverable",
                        "The email passed the email verifier.",
                    ),
                    sub(
                        "decision_maker",
                        "Decision maker identified",
                        10.0,
                        false,
                        "none",
                        "We know who decides and how to reach them.",
                    ),
                ],
            ),
            crit(
                "presence",
                "Real, active business",
                25.0,
                false,
                "none",
                "",
                vec![
                    sub(
                        "website",
                        "Website reachable",
                        10.0,
                        false,
                        "website-reachable",
                        "The website answers.",
                    ),
                    sub(
                        "social",
                        "Social profile",
                        5.0,
                        false,
                        "has-social-profile",
                        "A public social profile of the lead.",
                    ),
                    sub(
                        "active",
                        "Recently active",
                        10.0,
                        false,
                        "none",
                        "Posted, sold or answered in the last 90 days.",
                    ),
                ],
            ),
            crit(
                "fit",
                "Fits what we sell",
                25.0,
                false,
                "none",
                "",
                vec![
                    sub(
                        "need",
                        "Need confirmed",
                        15.0,
                        false,
                        "none",
                        "They told us they need what we offer.",
                    ),
                    sub(
                        "budget",
                        "Budget confirmed",
                        10.0,
                        false,
                        "none",
                        "They can pay for it.",
                    ),
                ],
            ),
        ],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bands() -> Vec<Band> {
        [
            ("excellent", "Excellent", 80.0, "success"),
            ("good", "Good", 60.0, "warning"),
            ("moderate", "Moderate", 40.0, "warning"),
            ("low", "Low", 0.0, "error"),
        ]
        .into_iter()
        .map(|(k, l, m, t)| Band {
            key: k.into(),
            label: l.into(),
            min: m,
            tone: t.into(),
        })
        .collect()
    }

    fn s(key: &str, points: f64) -> SubCriterion {
        SubCriterion {
            key: key.into(),
            name: format!("Sub {key}"),
            points,
            mandatory: false,
            auto_check: "none".into(),
            threshold: None,
            guidance: String::new(),
        }
    }

    fn sm(key: &str, points: f64) -> SubCriterion {
        SubCriterion {
            mandatory: true,
            ..s(key, points)
        }
    }

    fn c(key: &str, weightage: f64) -> Criterion {
        Criterion {
            key: key.into(),
            name: format!("Criterion {key}"),
            weightage,
            enabled: true,
            mandatory: false,
            auto_check: "none".into(),
            threshold: None,
            guidance: String::new(),
            sub_criteria: vec![],
        }
    }

    fn body(criteria: Vec<Criterion>) -> Config {
        Config {
            criteria,
            min_qualification_score: None,
            bands: bands(),
        }
    }

    fn codes(cfg: &Config, mode: Mode) -> Vec<&'static str> {
        validate(cfg, mode).into_iter().map(|i| i.code).collect()
    }

    fn st(pairs: &[(&str, Evidence)]) -> Statuses {
        pairs.iter().map(|(k, v)| ((*k).to_owned(), *v)).collect()
    }

    use Evidence::{Failed as F, Verified as V};

    #[test]
    fn hundredths_are_exact_and_refuse_more_than_two_decimals() {
        assert_eq!(to_hundredths(20.0), Some(2000));
        assert_eq!(to_hundredths(33.33), Some(3333));
        assert_eq!(to_hundredths(0.1), Some(10));
        assert_eq!(to_hundredths(0.0), Some(0));
        assert_eq!(to_hundredths(f64::NAN), None);
        assert_eq!(to_hundredths(f64::INFINITY), None);
        assert_eq!(to_hundredths(12.345), None);
    }

    #[test]
    fn totals() {
        assert!(validate(&body(vec![c("a", 60.0), c("b", 40.0)]), Mode::Publish).is_empty());
        let over = body(vec![c("a", 60.0), c("b", 45.0)]);
        for mode in [Mode::Draft, Mode::Publish] {
            let first = &validate(&over, mode)[0];
            assert_eq!(
                (first.code, first.message.as_str(), first.amount),
                ("TOTAL_OVER", "Weightage cannot exceed 100%.", Some(5.0))
            );
        }
        let under = body(vec![c("a", 60.0), c("b", 35.0)]);
        assert!(validate(&under, Mode::Draft).is_empty());
        let issues = validate(&under, Mode::Publish);
        assert_eq!(issues.len(), 1);
        assert_eq!(
            (issues[0].code, issues[0].message.as_str(), issues[0].amount),
            (
                "TOTAL_UNDER",
                "Allocate the remaining 5% before publishing.",
                Some(5.0)
            )
        );
    }

    #[test]
    fn only_enabled_criteria_count_and_decimals_add_exactly() {
        let mut off = c("b", 30.0);
        off.enabled = false;
        let cfg = body(vec![c("a", 100.0), off]);
        assert!(validate(&cfg, Mode::Publish).is_empty());
        assert!((weightage_total(&cfg.criteria) - 100.0).abs() < f64::EPSILON);
        let exact = body(vec![c("a", 33.33), c("b", 33.33), c("c", 33.34)]);
        assert!(validate(&exact, Mode::Publish).is_empty());
        assert!((weightage_total(&exact.criteria) - 100.0).abs() < f64::EPSILON);
        let mut only = c("a", 100.0);
        only.enabled = false;
        assert!(codes(&body(vec![only]), Mode::Publish).contains(&"NO_CRITERIA"));
    }

    #[test]
    fn bad_values() {
        for (v, code) in [
            (-5.0, "OUT_OF_RANGE"),
            (101.0, "OUT_OF_RANGE"),
            (f64::NAN, "NOT_A_NUMBER"),
            (10.005, "TOO_MANY_DECIMALS"),
        ] {
            assert!(
                codes(&body(vec![c("a", v)]), Mode::Draft).contains(&code),
                "{v}"
            );
        }
        assert!(
            !codes(&body(vec![c("a", f64::NAN), c("b", 100.0)]), Mode::Publish)
                .contains(&"TOTAL_UNDER")
        );
        let mut blank = c("a", 50.0);
        blank.name = "  ".into();
        let got = codes(
            &body(vec![blank, c("a", 25.0), c("Bad Key", 25.0)]),
            Mode::Draft,
        );
        for code in ["NAME_REQUIRED", "KEY_DUPLICATE", "KEY_INVALID"] {
            assert!(got.contains(&code), "{code}");
        }
        let mut long = c("a", 100.0);
        long.name = "x".repeat(81);
        assert!(codes(&body(vec![long]), Mode::Draft).contains(&"NAME_TOO_LONG"));
        let many: Vec<Criterion> = (0..31)
            .map(|i| c(&format!("c{i}"), if i == 0 { 100.0 } else { 0.0 }))
            .collect();
        assert!(codes(&body(many), Mode::Draft).contains(&"TOO_MANY"));
        let mut min = body(vec![c("a", 100.0)]);
        min.min_qualification_score = Some(120.0);
        assert!(codes(&min, Mode::Draft).contains(&"OUT_OF_RANGE"));
        min.min_qualification_score = Some(61.0);
        assert!(validate(&min, Mode::Publish).is_empty());
    }

    #[test]
    fn sub_criteria() {
        let mut ig = c("ig", 20.0);
        ig.sub_criteria = vec![s("a", 10.0), s("b", 5.0), s("c", 5.0)];
        assert!(validate(&body(vec![ig.clone(), c("rest", 80.0)]), Mode::Publish).is_empty());
        ig.sub_criteria = vec![s("a", 15.0), s("b", 10.0)];
        let first = &validate(&body(vec![ig.clone(), c("rest", 80.0)]), Mode::Draft)[0];
        assert_eq!(
            (first.code, first.amount, first.path.as_str()),
            ("SUB_SUM_OVER", Some(5.0), "criteria.0.subCriteria")
        );
        ig.sub_criteria = vec![s("a", 10.0)];
        assert!(validate(&body(vec![ig.clone(), c("rest", 80.0)]), Mode::Draft).is_empty());
        let issues = validate(&body(vec![ig, c("rest", 80.0)]), Mode::Publish);
        assert_eq!(
            (issues.len(), issues[0].code, issues[0].amount),
            (1, "SUB_SUM_MISMATCH", Some(10.0))
        );
        let mut parent = c("ig", 100.0);
        parent.auto_check = "crm-uniqueness".into();
        parent.sub_criteria = vec![s("a", 100.0)];
        assert!(codes(&body(vec![parent]), Mode::Draft).contains(&"PARENT_AUTO_CHECK"));
        let mut dupes = c("ig", 100.0);
        dupes.sub_criteria = vec![s("a", 50.0), s("a", 50.0)];
        assert!(codes(&body(vec![dupes]), Mode::Draft).contains(&"KEY_DUPLICATE"));
        let mut many = c("ig", 100.0);
        many.sub_criteria = (0..13)
            .map(|i| s(&format!("s{i}"), if i == 0 { 100.0 } else { 0.0 }))
            .collect();
        assert!(codes(&body(vec![many]), Mode::Draft).contains(&"TOO_MANY"));
    }

    #[test]
    fn checks_and_bands() {
        let mut u = c("u", 100.0);
        u.auto_check = "crm-uniqueness".into();
        u.threshold = Some(5.0);
        assert!(codes(&body(vec![u.clone()]), Mode::Draft).contains(&"THRESHOLD_UNUSED"));
        u.auto_check = "scrape-everything".into();
        u.threshold = None;
        assert!(codes(&body(vec![u]), Mode::Draft).contains(&"AUTO_CHECK_INVALID"));
        let mut no_zero = body(vec![c("a", 100.0)]);
        no_zero.bands = vec![Band {
            key: "hi".into(),
            label: "High".into(),
            min: 50.0,
            tone: "success".into(),
        }];
        assert!(codes(&no_zero, Mode::Draft).contains(&"BAND_ZERO_MISSING"));
        let mut clash = body(vec![c("a", 100.0)]);
        clash.bands = vec![
            Band {
                key: "a".into(),
                label: "A".into(),
                min: 0.0,
                tone: "error".into(),
            },
            Band {
                key: "b".into(),
                label: "B".into(),
                min: 0.0,
                tone: "purple".into(),
            },
        ];
        let got = codes(&clash, Mode::Draft);
        assert!(got.contains(&"KEY_DUPLICATE") && got.contains(&"BAND_TONE_INVALID"));
    }

    #[test]
    fn keys_from_names() {
        let mut first = c("", 50.0);
        first.name = "Instagram Verification".into();
        first.sub_criteria = vec![SubCriterion {
            name: "Authentic Profile".into(),
            ..s("", 50.0)
        }];
        let keyed = with_keys(body(vec![first, c("kept", 50.0)]));
        assert_eq!(
            keyed
                .criteria
                .iter()
                .map(|c| c.key.as_str())
                .collect::<Vec<_>>(),
            ["instagram_verification", "kept"]
        );
        assert_eq!(keyed.criteria[0].sub_criteria[0].key, "authentic_profile");
        let mut a = c("", 50.0);
        a.name = "Contact".into();
        let mut b = c("", 50.0);
        b.name = "Contact!".into();
        let keyed = with_keys(body(vec![a, b]));
        assert_eq!(
            keyed
                .criteria
                .iter()
                .map(|c| c.key.as_str())
                .collect::<Vec<_>>(),
            ["contact", "contact_2"]
        );
        assert_eq!(
            slug_key("  Venue Identity & Operational Status "),
            "venue_identity_operational_status"
        );
        assert_eq!(slug_key("!!!"), "");
    }

    #[test]
    fn items() {
        let mut maps = c("maps", 5.0);
        maps.auto_check = "website-reachable".into();
        let items = items_of(&maps);
        assert_eq!(
            (
                items[0].key.as_str(),
                items[0].sub_key.clone(),
                items[0].points,
                items[0].mandatory
            ),
            ("maps", None, 500, false)
        );
        let mut ig = c("ig", 20.0);
        ig.sub_criteria = vec![s("a", 20.0)];
        let mut off = c("off", 80.0);
        off.enabled = false;
        assert_eq!(
            enabled_items(&body(vec![ig, off]))
                .iter()
                .map(|i| i.key.as_str())
                .collect::<Vec<_>>(),
            ["ig.a"]
        );
    }

    fn venue_like() -> Config {
        let mut ig = c("instagram", 20.0);
        ig.sub_criteria = vec![sm("authentic", 10.0), s("outlet", 5.0), s("recent", 5.0)];
        let mut contact = c("contact", 20.0);
        contact.mandatory = true;
        contact.sub_criteria = vec![
            s("phone", 8.0),
            s("whatsapp", 5.0),
            s("email", 4.0),
            s("booking", 3.0),
        ];
        let mut dedup = c("dedup", 50.0);
        dedup.mandatory = true;
        let mut cfg = body(vec![ig, contact, c("maps", 10.0), dedup]);
        cfg.min_qualification_score = Some(61.0);
        cfg
    }

    fn gate<'a>(r: &'a Score, key: &str) -> &'a str {
        r.gates.iter().find(|g| g.key == key).unwrap().state
    }

    #[test]
    fn verified_items_earn_points() {
        let r = score_lead(
            &venue_like(),
            &st(&[
                ("instagram.authentic", V),
                ("contact.phone", V),
                ("contact.email", F),
                ("dedup", V),
            ]),
        )
        .unwrap();
        assert!((r.score - 68.0).abs() < f64::EPSILON);
        let rows: Vec<(&str, f64, f64, &str)> = r
            .criteria
            .iter()
            .map(|c| (c.key.as_str(), c.earned, c.max, c.status))
            .collect();
        assert_eq!(
            rows,
            [
                ("instagram", 10.0, 20.0, "partial"),
                ("contact", 8.0, 20.0, "partial"),
                ("maps", 0.0, 10.0, "pending"),
                ("dedup", 50.0, 50.0, "verified")
            ]
        );
        assert_eq!(
            (
                r.verified_items,
                r.failed_items,
                r.pending_items,
                r.max_score
            ),
            (3, 1, 5, 100)
        );
        assert!((r.potential_score - 96.0).abs() < f64::EPSILON);
    }

    #[test]
    fn gates_and_qualification() {
        let r = score_lead(
            &venue_like(),
            &st(&[
                ("instagram.authentic", V),
                ("contact.phone", V),
                ("dedup", V),
            ]),
        )
        .unwrap();
        let gates: Vec<(&str, &str, &str)> = r
            .gates
            .iter()
            .map(|g| (g.key.as_str(), g.name.as_str(), g.state))
            .collect();
        assert_eq!(
            gates,
            [
                (
                    "instagram.authentic",
                    "Criterion instagram › Sub authentic",
                    "passed"
                ),
                ("contact", "Criterion contact", "passed"),
                ("dedup", "Criterion dedup", "passed"),
            ]
        );
        assert_eq!(r.qualification, "qualified");
        let r = score_lead(
            &venue_like(),
            &st(&[("instagram.authentic", V), ("dedup", V), ("maps", V)]),
        )
        .unwrap();
        assert_eq!(
            (gate(&r, "contact"), r.qualification),
            ("pending", "pending-verification")
        );
        let r = score_lead(
            &venue_like(),
            &st(&[
                ("instagram.authentic", V),
                ("contact.phone", V),
                ("maps", V),
                ("dedup", F),
            ]),
        )
        .unwrap();
        assert_eq!(
            (gate(&r, "dedup"), r.qualification),
            ("failed", "not-qualified")
        );
        let all_failed = st(&[
            ("contact.phone", F),
            ("contact.whatsapp", F),
            ("contact.email", F),
            ("contact.booking", F),
        ]);
        let r = score_lead(&venue_like(), &all_failed).unwrap();
        assert_eq!(gate(&r, "contact"), "failed");
        assert_eq!(
            r.criteria
                .iter()
                .find(|c| c.key == "contact")
                .unwrap()
                .status,
            "failed"
        );
    }

    #[test]
    fn unreachable_minimum_and_gates_only() {
        let r = score_lead(
            &venue_like(),
            &st(&[
                ("instagram.authentic", V),
                ("contact.phone", V),
                ("dedup", F),
            ]),
        )
        .unwrap();
        assert_eq!(r.qualification, "not-qualified");
        let mut short = body(vec![c("a", 50.0), c("b", 50.0)]);
        short.min_qualification_score = Some(61.0);
        let r = score_lead(&short, &st(&[("a", V), ("b", F)])).unwrap();
        assert!((r.potential_score - 50.0).abs() < f64::EPSILON);
        assert_eq!(r.qualification, "not-qualified");
        let mut evidence = c("evidence", 15.0);
        evidence.mandatory = true;
        let r = score_lead(
            &body(vec![evidence, c("rest", 85.0)]),
            &st(&[("evidence", V)]),
        )
        .unwrap();
        assert!((r.score - 15.0).abs() < f64::EPSILON);
        assert_eq!(r.qualification, "qualified");
    }

    #[test]
    fn bands_progress_and_limits() {
        let cfg = body(vec![c("a", 82.0), c("b", 18.0)]);
        let r = score_lead(&cfg, &st(&[("a", V)])).unwrap();
        assert_eq!(
            (
                r.classification.as_str(),
                r.classification_label.as_str(),
                r.tone.as_str()
            ),
            ("excellent", "Excellent", "success")
        );
        let r = score_lead(&cfg, &st(&[("b", V)])).unwrap();
        assert_eq!(
            (r.score, r.classification.as_str(), r.tone.as_str()),
            (18.0, "low", "error")
        );
        let two = body(vec![c("a", 50.0), c("b", 50.0)]);
        assert_eq!(score_lead(&two, &st(&[])).unwrap().verification, "pending");
        assert_eq!(
            score_lead(&two, &st(&[("a", V)])).unwrap().verification,
            "in-progress"
        );
        assert_eq!(
            score_lead(&two, &st(&[("a", V), ("b", F)]))
                .unwrap()
                .verification,
            "complete"
        );
        let exact = body(vec![c("a", 33.33), c("b", 33.33), c("c", 33.34)]);
        assert!(
            (score_lead(&exact, &st(&[("a", V), ("b", V), ("c", V)]))
                .unwrap()
                .score
                - 100.0)
                .abs()
                < f64::EPSILON
        );
        assert!(score_lead(&body(vec![c("a", 70.0), c("b", 40.0)]), &st(&[])).is_err());
        assert!(
            score_lead(&body(vec![c("a", 100.0)]), &st(&[("ghost", V)]))
                .unwrap()
                .score
                .abs()
                < f64::EPSILON
        );
    }

    #[test]
    fn classify_picks_the_highest_band_at_or_below() {
        let b = bands();
        assert_eq!(classify(80.0, &b).unwrap().key, "excellent");
        assert_eq!(classify(79.99, &b).unwrap().key, "good");
        assert_eq!(classify(0.0, &b).unwrap().key, "low");
        assert!(classify(10.0, &[]).is_none());
    }

    #[test]
    fn the_default_model_is_publishable() {
        assert!(validate(&default_config(), Mode::Publish).is_empty());
    }

    #[test]
    fn input_is_read_as_typed() {
        let cfg = from_input(&serde_json::json!({
            "criteria": [{ "name": "Contact", "weightage": 100, "subCriteria": [{ "name": "Phone", "points": "x" }] }],
            "minQualificationScore": null,
            "bands": [{ "label": "All", "min": 0, "tone": "error" }]
        }));
        assert_eq!(cfg.criteria[0].key, "contact");
        assert_eq!(cfg.criteria[0].sub_criteria[0].key, "phone");
        assert!(cfg.criteria[0].sub_criteria[0].points.is_nan());
        assert_eq!(cfg.criteria[0].auto_check, "none");
        assert!(cfg.criteria[0].enabled);
        assert_eq!(cfg.bands[0].key, "all");
    }
}
