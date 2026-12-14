//! Lead stages: the pipeline every lead moves through (Settings › Lead stages), and the leads funnel worked out
//! from the leads and their stage history. Pure: the routes read and write, this adds up.
//!
//! A lead's `stage` holds the stage's `key`, a lowercase-kebab code made from the name when the stage is added. Renaming
//! a stage keeps its key, so no lead moves; removing one moves its leads to the stage the admin picks.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

pub const OUTCOMES: [&str; 3] = ["open", "won", "lost"];
/// Which half of the funnel a stage belongs to.
pub const PHASES: [&str; 2] = ["marketing", "sales"];
pub const TONES: [&str; 8] = [
    "primary",
    "info",
    "accent",
    "secondary",
    "warning",
    "success",
    "error",
    "neutral",
];

pub const MIN_STAGES: usize = 2;
pub const MAX_STAGES: usize = 20;
pub const MAX_NAME: usize = 40;
pub const MAX_DESCRIPTION: usize = 240;
pub const MAX_EXIT: usize = 500;
pub const MAX_TARGET_DAYS: i64 = 365;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Stage {
    #[serde(default)]
    pub key: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub exit_criteria: String,
    pub tone: String,
    pub phase: String,
    pub outcome: String,
    #[serde(default)]
    pub probability: Option<f64>,
    #[serde(default)]
    pub target_days: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct StageIssue {
    pub code: &'static str,
    pub index: Option<usize>,
    pub message: String,
}

/// Lower-cased and space-collapsed: "Follow-up" and " follow-UP " are the same stage.
pub fn name_key(name: &str) -> String {
    name.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

/// "Follow up call" → "follow-up-call" (at most 40 characters).
pub fn code_of(name: &str) -> String {
    let mut out = String::new();
    for part in name
        .to_lowercase()
        .split(|c: char| !c.is_ascii_alphanumeric())
    {
        if part.is_empty() {
            continue;
        }
        if !out.is_empty() {
            out.push('-');
        }
        out.push_str(part);
    }
    out.chars()
        .take(40)
        .collect::<String>()
        .trim_end_matches('-')
        .to_owned()
}

fn whole(n: f64, min: i64, max: i64) -> bool {
    #[allow(clippy::cast_precision_loss)]
    let ok = n.fract() == 0.0 && n >= min as f64 && n <= max as f64;
    ok
}

fn field_issues(s: &Stage, i: usize, out: &mut Vec<StageIssue>) {
    let mut at = |code, message: String| {
        out.push(StageIssue {
            code,
            index: Some(i),
            message: format!("Stage {}: {message}", i + 1),
        });
    };
    let name = s.name.trim();
    if name.is_empty() {
        at("NAME_REQUIRED", "a name is required.".into());
    }
    if name.chars().count() > MAX_NAME {
        at(
            "NAME_TOO_LONG",
            format!("the name is longer than {MAX_NAME} characters."),
        );
    }
    if s.description.trim().chars().count() > MAX_DESCRIPTION {
        at(
            "DESCRIPTION_TOO_LONG",
            format!("the description is longer than {MAX_DESCRIPTION} characters."),
        );
    }
    if s.exit_criteria.trim().chars().count() > MAX_EXIT {
        at(
            "EXIT_CRITERIA_TOO_LONG",
            format!("the exit criteria are longer than {MAX_EXIT} characters."),
        );
    }
    if !TONES.contains(&s.tone.as_str()) {
        at(
            "BAD_TONE",
            format!("the colour must be one of {}.", TONES.join(", ")),
        );
    }
    if !PHASES.contains(&s.phase.as_str()) {
        at(
            "BAD_PHASE",
            "the funnel half must be marketing or sales.".into(),
        );
    }
    if !OUTCOMES.contains(&s.outcome.as_str()) {
        at(
            "BAD_OUTCOME",
            "the outcome must be open, won or lost.".into(),
        );
    }
    if s.outcome == "open" && s.probability.is_some_and(|p| !whole(p, 0, 100)) {
        at(
            "BAD_PROBABILITY",
            "the win chance must be a whole number from 0 to 100.".into(),
        );
    }
    if s.target_days.is_some_and(|d| !whole(d, 1, MAX_TARGET_DAYS)) {
        at(
            "BAD_TARGET_DAYS",
            format!("the days in stage must be a whole number from 1 to {MAX_TARGET_DAYS}."),
        );
    }
}

fn list_issues(stages: &[Stage], out: &mut Vec<StageIssue>) {
    let mut whole_list = |code, message: String| {
        out.push(StageIssue {
            code,
            index: None,
            message,
        })
    };
    if stages.len() < MIN_STAGES {
        whole_list(
            "TOO_FEW",
            format!("A pipeline needs at least {MIN_STAGES} stages."),
        );
    }
    if stages.len() > MAX_STAGES {
        whole_list(
            "TOO_MANY",
            format!("A pipeline can have at most {MAX_STAGES} stages."),
        );
    }
    if !stages.iter().any(|s| s.outcome == "open") {
        whole_list(
            "NO_OPEN",
            "At least one stage must be an open (working) stage.".into(),
        );
    }
    if stages.iter().filter(|s| s.outcome == "won").count() != 1 {
        whole_list(
            "WON_COUNT",
            "Exactly one stage must be the Won stage.".into(),
        );
    }
    let last_open = stages.iter().rposition(|s| s.outcome == "open");
    let first_closed = stages.iter().position(|s| s.outcome != "open");
    if let (Some(fc), Some(lo)) = (first_closed, last_open)
        && fc < lo
    {
        whole_list(
            "CLOSED_BEFORE_OPEN",
            "Won and Lost stages must come after every open stage.".into(),
        );
    }
    let mut seen: HashMap<String, usize> = HashMap::new();
    for (i, s) in stages.iter().enumerate() {
        let key = name_key(&s.name);
        if key.is_empty() {
            continue;
        }
        if let Some(first) = seen.get(&key) {
            out.push(StageIssue {
                code: "NAME_DUPLICATE",
                index: Some(i),
                message: format!(
                    "Stage {}: \"{}\" is already stage {}.",
                    i + 1,
                    s.name.trim(),
                    first + 1
                ),
            });
        } else {
            seen.insert(key, i);
        }
    }
}

/// Every problem with a stage list, in list order; empty when it can be saved.
pub fn validate(stages: &[Stage]) -> Vec<StageIssue> {
    let mut out = Vec::new();
    list_issues(stages, &mut out);
    for (i, s) in stages.iter().enumerate() {
        field_issues(s, i, &mut out);
    }
    out
}

/// Won is always a 100% chance and Lost 0%; an open stage without one counts as 0.
pub fn probability_for(outcome: &str, probability: Option<f64>) -> f64 {
    match outcome {
        "won" => 100.0,
        "lost" => 0.0,
        _ => probability.unwrap_or(0.0),
    }
}

/// A valid list as it is stored: trimmed text, closed stages on the sales half, no target days on a closed stage,
/// and a key for every stage (kept when it had one, made from the name and unique otherwise).
pub fn clean(stages: &[Stage]) -> Vec<Stage> {
    let mut taken: HashSet<String> = stages
        .iter()
        .filter(|s| !s.key.is_empty())
        .map(|s| s.key.clone())
        .collect();
    stages
        .iter()
        .map(|s| {
            let open = s.outcome == "open";
            let key = if s.key.is_empty() {
                let base = match code_of(&s.name) {
                    b if b.is_empty() => "stage".to_owned(),
                    b => b,
                };
                let mut k = base.clone();
                let mut n = 2;
                while taken.contains(&k) {
                    k = format!("{base}-{n}");
                    n += 1;
                }
                taken.insert(k.clone());
                k
            } else {
                s.key.clone()
            };
            Stage {
                key,
                name: s.name.split_whitespace().collect::<Vec<_>>().join(" "),
                description: s.description.trim().to_owned(),
                exit_criteria: s.exit_criteria.trim().to_owned(),
                tone: s.tone.clone(),
                phase: if open {
                    s.phase.clone()
                } else {
                    "sales".into()
                },
                outcome: s.outcome.clone(),
                probability: Some(probability_for(&s.outcome, s.probability)),
                target_days: if open { s.target_days } else { None },
            }
        })
        .collect()
}

#[allow(clippy::too_many_arguments)]
fn stage(
    key: &str,
    name: &str,
    tone: &str,
    phase: &str,
    outcome: &str,
    probability: f64,
    target: Option<f64>,
    description: &str,
    exit: &str,
) -> Stage {
    Stage {
        key: key.into(),
        name: name.into(),
        description: description.into(),
        exit_criteria: exit.into(),
        tone: tone.into(),
        phase: phase.into(),
        outcome: outcome.into(),
        probability: Some(probability),
        target_days: target,
    }
}

/// The pipeline an organization starts with. Its keys are the ones the lead form has always offered.
pub fn defaults() -> Vec<Stage> {
    vec![
        stage(
            "new",
            "New",
            "info",
            "marketing",
            "open",
            5.0,
            Some(2.0),
            "Just added; nobody has spoken to them yet.",
            "First contact attempted by call, WhatsApp or email.",
        ),
        stage(
            "contacted",
            "Contacted",
            "accent",
            "marketing",
            "open",
            15.0,
            Some(5.0),
            "We reached them and introduced ourselves.",
            "They replied and showed interest, or a need was confirmed.",
        ),
        stage(
            "qualified",
            "Qualified",
            "secondary",
            "sales",
            "open",
            30.0,
            Some(7.0),
            "They fit what we sell and want to talk further.",
            "A follow-up call, visit or proposal is agreed.",
        ),
        stage(
            "follow-up",
            "Follow-up",
            "primary",
            "sales",
            "open",
            45.0,
            Some(7.0),
            "Interested; waiting on a call, visit or decision.",
            "Terms are being discussed.",
        ),
        stage(
            "negotiation",
            "Negotiation",
            "warning",
            "sales",
            "open",
            70.0,
            Some(14.0),
            "Discussing terms and pricing.",
            "They agree and sign up, or decline.",
        ),
        stage(
            "converted",
            "Won",
            "success",
            "sales",
            "won",
            100.0,
            None,
            "Signed up and onboarded.",
            "",
        ),
        stage(
            "lost",
            "Lost",
            "error",
            "sales",
            "lost",
            0.0,
            None,
            "Not going ahead.",
            "",
        ),
    ]
}

/// The lead's summary status (the `stage` select other portals read) for a pipeline stage: converted when won,
/// lost when lost, new for the first open stage, contacted for the other marketing stages and qualified for sales.
pub fn status_for(stages: &[Stage], key: &str) -> &'static str {
    let Some((i, s)) = stages.iter().enumerate().find(|(_, s)| s.key == key) else {
        return "new";
    };
    match s.outcome.as_str() {
        "won" => "converted",
        "lost" => "lost",
        _ if stages.iter().position(|x| x.outcome == "open") == Some(i) => "new",
        _ if s.phase == "marketing" => "contacted",
        _ => "qualified",
    }
}

/// Reads a stored or sent list; None when it is not a list of stages.
pub fn from_value(v: &Value) -> Option<Vec<Stage>> {
    serde_json::from_value(v.clone()).ok()
}

// ---- Forward-only status ----

/// At most this many leads may change stage in one save of the pipeline (Duncit `MAX_LEADS_MOVED`).
pub const MAX_LEADS_MOVED: usize = 20_000;
/// The longest goal a person may give "Suggest stages".
pub const MAX_GOAL: usize = 600;

fn index_of(stages: &[Stage], key: &str) -> Option<usize> {
    if key.is_empty() {
        return None;
    }
    stages.iter().position(|s| s.key == key)
}

/// Which stages a lead now in `from` may be moved to, in list order. A lead only moves forward: once saved in a
/// stage, the stages before it can no longer be picked. A lead in the first stage, or in a stage the pipeline no
/// longer has, may go anywhere.
pub fn allowed(stages: &[Stage], from: &str) -> Vec<bool> {
    let at = index_of(stages, from).unwrap_or(0);
    (0..stages.len()).map(|i| i >= at).collect()
}

/// Refuses a move to a stage before the lead's current one (`EARLIER_STAGE`).
pub fn check_forward(stages: &[Stage], from: &str, to: &str) -> Result<(), StageIssue> {
    let (Some(at), Some(next)) = (index_of(stages, from), index_of(stages, to)) else {
        return Ok(());
    };
    if at > 0 && next < at {
        return Err(StageIssue {
            code: "EARLIER_STAGE",
            index: Some(next),
            message: format!(
                "A lead only moves forward: it is in \"{}\", so \"{}\" can no longer be picked.",
                stages[at].name, stages[next].name
            ),
        });
    }
    Ok(())
}

/// What the AI answers for "Suggest stages" (`crm.lead_stages.suggest`).
#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Suggestion {
    pub stages: Vec<SuggestedStage>,
    #[serde(default)]
    pub reason: String,
}

#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct SuggestedStage {
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub exit_criteria: String,
    /// marketing or sales
    pub phase: String,
    /// open, won or lost
    pub outcome: String,
    #[serde(default)]
    pub probability: Option<f64>,
    #[serde(default)]
    pub target_days: Option<f64>,
    /// primary, info, accent, secondary, warning, success, error or neutral
    pub tone: String,
}

/// The lines the suggest prompt reads for the current pipeline: "1. New (open, 40 leads)".
pub fn describe_current(
    stages: &[Stage],
    counts: &std::collections::BTreeMap<String, usize>,
) -> String {
    stages
        .iter()
        .enumerate()
        .map(|(i, s)| {
            format!(
                "{}. {} ({}, {} leads)",
                i + 1,
                s.name,
                s.outcome,
                counts.get(&s.key).copied().unwrap_or(0)
            )
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// The rules the suggest prompt passes on.
pub fn limits_text() -> String {
    format!(
        "{MIN_STAGES} to {MAX_STAGES} stages; names up to {MAX_NAME} characters and each used once; at least one open stage; exactly one won stage; won and lost stages after every open stage"
    )
}

/// Turns an AI suggestion into a stage list: a stage keeps the key of the current stage with the same name, so its
/// leads stay where they are; the values are lower-cased; the list must pass the same rules as a saved one.
pub fn suggestion_to_stages(
    s: &Suggestion,
    current: &[Stage],
) -> Result<Vec<Stage>, Vec<StageIssue>> {
    let list: Vec<Stage> = s
        .stages
        .iter()
        .map(|x| {
            let key = current
                .iter()
                .find(|c| name_key(&c.name) == name_key(&x.name))
                .map(|c| c.key.clone())
                .unwrap_or_default();
            let outcome = x.outcome.trim().to_lowercase();
            Stage {
                key,
                name: x.name.clone(),
                description: x.description.chars().take(MAX_DESCRIPTION).collect(),
                exit_criteria: x.exit_criteria.chars().take(MAX_EXIT).collect(),
                tone: x.tone.trim().to_lowercase(),
                phase: x.phase.trim().to_lowercase(),
                probability: x.probability.map(f64::round),
                target_days: if outcome == "open" {
                    x.target_days.map(f64::round)
                } else {
                    None
                },
                outcome,
            }
        })
        .collect();
    let issues = validate(&list);
    if issues.is_empty() {
        Ok(clean(&list))
    } else {
        Err(issues)
    }
}

// ---- Funnel ----

pub const DAY_MS: i64 = 86_400_000;
/// A stage needs this many leads arriving before its conversion can be called the bottleneck.
pub const BOTTLENECK_MIN_LEADS: usize = 5;

#[derive(Debug, Clone)]
pub struct FunnelLead {
    pub id: String,
    pub stage: String,
    /// Milliseconds since 1970.
    pub created: i64,
}

#[derive(Debug, Clone)]
pub struct Transition {
    pub lead: String,
    pub from: String,
    pub to: String,
    pub at: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FunnelRow {
    pub key: String,
    pub name: String,
    pub tone: String,
    pub phase: String,
    pub outcome: String,
    pub probability: f64,
    pub target_days: Option<f64>,
    pub current: usize,
    pub reached: usize,
    pub conversion_from_previous: Option<f64>,
    pub conversion_from_top: Option<f64>,
    pub drop_off: usize,
    pub lost_here: usize,
    pub stale: usize,
    pub avg_days_in_stage: Option<f64>,
    pub samples: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LostRow {
    pub key: String,
    pub name: String,
    pub tone: String,
    pub count: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Totals {
    pub leads: usize,
    pub open: usize,
    pub won: usize,
    pub lost: usize,
    pub unstaged: usize,
    pub stale: usize,
    pub win_rate: Option<f64>,
    pub conversion_rate: Option<f64>,
    pub expected_wins: f64,
    pub avg_days_to_win: Option<f64>,
    pub win_samples: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Funnel {
    pub stages: Vec<FunnelRow>,
    pub lost: Vec<LostRow>,
    pub totals: Totals,
    pub bottleneck: Option<String>,
}

/// part ÷ whole rounded to three places; None when there is nothing to divide.
#[allow(clippy::cast_precision_loss)]
pub fn ratio(part: usize, whole: usize) -> Option<f64> {
    (whole > 0).then(|| ((part as f64 / whole as f64) * 1000.0).round() / 1000.0)
}

#[allow(clippy::cast_precision_loss)]
pub fn average(sum: f64, n: usize) -> Option<f64> {
    (n > 0).then(|| ((sum / n as f64) * 10.0).round() / 10.0)
}

#[derive(Debug, Clone, PartialEq)]
pub struct Stint {
    pub stage: String,
    pub from: i64,
    pub to: Option<i64>,
}

/// The lead's stays in each stage, oldest first; the last one is still running.
pub fn stints_of(lead: &FunnelLead, history: &[&Transition]) -> Vec<Stint> {
    let Some(first) = history.first() else {
        return vec![Stint {
            stage: lead.stage.clone(),
            from: lead.created,
            to: None,
        }];
    };
    let mut out = vec![Stint {
        stage: first.from.clone(),
        from: lead.created,
        to: Some(first.at),
    }];
    for (i, t) in history.iter().enumerate() {
        out.push(Stint {
            stage: t.to.clone(),
            from: t.at,
            to: history.get(i + 1).map(|n| n.at),
        });
    }
    out
}

struct Row {
    stage: Stage,
    current: usize,
    reached: usize,
    lost_here: usize,
    stale: usize,
    day_sum: f64,
    samples: usize,
}

/// The funnel of `stages` over `leads`; `now` decides how long the stints still running have lasted.
#[allow(clippy::cast_precision_loss, clippy::too_many_lines)]
pub fn funnel(
    stages: &[Stage],
    leads: &[FunnelLead],
    transitions: &[Transition],
    now: i64,
) -> Funnel {
    let path: Vec<&Stage> = stages.iter().filter(|s| s.outcome != "lost").collect();
    let lost_stages: Vec<&Stage> = stages.iter().filter(|s| s.outcome == "lost").collect();
    let mut rows: Vec<Row> = path
        .iter()
        .map(|s| Row {
            stage: (*s).clone(),
            current: 0,
            reached: 0,
            lost_here: 0,
            stale: 0,
            day_sum: 0.0,
            samples: 0,
        })
        .collect();
    let position: HashMap<&str, usize> = path
        .iter()
        .enumerate()
        .map(|(i, s)| (s.key.as_str(), i))
        .collect();
    let lost_keys: HashSet<&str> = lost_stages.iter().map(|s| s.key.as_str()).collect();
    let won_index = path.iter().position(|s| s.outcome == "won");
    let last_open = path.iter().rposition(|s| s.outcome == "open");
    let mut lost_counts: HashMap<String, usize> = HashMap::new();
    let (mut open, mut won, mut lost, mut unstaged, mut stale) = (0, 0, 0, 0, 0);
    let (mut expected, mut win_days, mut win_samples) = (0.0_f64, 0.0_f64, 0);

    let mut sorted: Vec<&Transition> = transitions.iter().collect();
    sorted.sort_by_key(|t| t.at);
    let mut by_lead: HashMap<&str, Vec<&Transition>> = HashMap::new();
    for t in sorted {
        by_lead.entry(t.lead.as_str()).or_default().push(t);
    }

    for lead in leads {
        let history = by_lead.get(lead.id.as_str()).cloned().unwrap_or_default();
        let is_lost = lost_keys.contains(lead.stage.as_str());
        let at = position.get(lead.stage.as_str()).copied();
        if at.is_none() && !is_lost {
            unstaged += 1;
            continue;
        }
        let stints = stints_of(lead, &history);
        // reach: the furthest stage the lead counts for; for a lost lead, the open stage it was lost from.
        let furthest_open = stints
            .iter()
            .filter_map(|s| position.get(s.stage.as_str()).copied())
            .filter(|n| last_open.is_some_and(|lo| *n <= lo))
            .max();
        let reach = match at {
            Some(c) if Some(c) == won_index => c,
            Some(c) => c.max(furthest_open.unwrap_or(0)),
            None => furthest_open.unwrap_or(0),
        };
        if rows.is_empty() {
            continue;
        }
        for row in rows.iter_mut().take(reach + 1) {
            row.reached += 1;
        }
        for s in &stints {
            if let (Some(p), Some(to)) = (position.get(s.stage.as_str()), s.to) {
                rows[*p].day_sum += (to - s.from) as f64;
                rows[*p].samples += 1;
            }
        }
        let Some(at) = at else {
            lost += 1;
            *lost_counts.entry(lead.stage.clone()).or_default() += 1;
            rows[reach].lost_here += 1;
            continue;
        };
        let row = &mut rows[at];
        row.current += 1;
        if row.stage.outcome == "won" {
            won += 1;
            // The last time the lead reached its won stage.
            if let Some(win_at) = history
                .iter()
                .filter(|t| t.to == lead.stage)
                .map(|t| t.at)
                .next_back()
            {
                win_days += (win_at - lead.created) as f64;
                win_samples += 1;
            }
        } else {
            open += 1;
            expected += row.stage.probability.unwrap_or(0.0) / 100.0;
            let entered = stints.last().map_or(lead.created, |s| s.from);
            if let Some(days) = row.stage.target_days
                && days > 0.0
                && (now - entered) as f64 > days * DAY_MS as f64
            {
                row.stale += 1;
                stale += 1;
            }
        }
    }

    let top = rows.first().map_or(0, |r| r.reached);
    let reached: Vec<usize> = rows.iter().map(|r| r.reached).collect();
    let stage_rows: Vec<FunnelRow> = rows
        .into_iter()
        .enumerate()
        .map(|(i, r)| FunnelRow {
            key: r.stage.key.clone(),
            name: r.stage.name.clone(),
            tone: r.stage.tone.clone(),
            phase: r.stage.phase.clone(),
            outcome: r.stage.outcome.clone(),
            probability: probability_for(&r.stage.outcome, r.stage.probability),
            target_days: r.stage.target_days,
            current: r.current,
            reached: r.reached,
            conversion_from_previous: if i == 0 {
                None
            } else {
                ratio(r.reached, reached[i - 1])
            },
            conversion_from_top: ratio(r.reached, top),
            drop_off: if i == 0 {
                0
            } else {
                reached[i - 1].saturating_sub(r.reached)
            },
            lost_here: r.lost_here,
            stale: r.stale,
            avg_days_in_stage: average(r.day_sum / DAY_MS as f64, r.samples),
            samples: r.samples,
        })
        .collect();
    let bottleneck = bottleneck_of(&stage_rows);
    Funnel {
        lost: lost_stages
            .iter()
            .map(|s| LostRow {
                key: s.key.clone(),
                name: s.name.clone(),
                tone: s.tone.clone(),
                count: lost_counts.get(&s.key).copied().unwrap_or(0),
            })
            .collect(),
        totals: Totals {
            leads: leads.len(),
            open,
            won,
            lost,
            unstaged,
            stale,
            win_rate: ratio(won, won + lost),
            conversion_rate: ratio(won, leads.len() - unstaged),
            expected_wins: (expected * 10.0).round() / 10.0,
            avg_days_to_win: average(win_days / DAY_MS as f64, win_samples),
            win_samples,
        },
        stages: stage_rows,
        bottleneck,
    }
}

/// The step with the lowest conversion among those with enough leads arriving; ties go to the earlier stage.
pub fn bottleneck_of(rows: &[FunnelRow]) -> Option<String> {
    let mut worst: Option<(&str, f64)> = None;
    for (i, row) in rows.iter().enumerate() {
        let Some(rate) = row.conversion_from_previous else {
            continue;
        };
        if i == 0 || rows[i - 1].reached < BOTTLENECK_MIN_LEADS {
            continue;
        }
        if worst.is_none_or(|(_, w)| rate < w) {
            worst = Some((row.name.as_str(), rate));
        }
    }
    worst.map(|(n, _)| n.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_796_472_000_000; // 2026-12-05T12:00:00Z
    fn days_ago(n: f64) -> i64 {
        #[allow(clippy::cast_possible_truncation)]
        let ms = (n * DAY_MS as f64) as i64;
        NOW - ms
    }

    fn def(name: &str, outcome: &str) -> Stage {
        Stage {
            key: name.to_owned(),
            name: name.to_owned(),
            description: String::new(),
            exit_criteria: String::new(),
            tone: "primary".into(),
            phase: "sales".into(),
            outcome: outcome.into(),
            probability: Some(if outcome == "won" { 100.0 } else { 0.0 }),
            target_days: None,
        }
    }

    fn stages() -> Vec<Stage> {
        let mut new = def("New", "open");
        new.phase = "marketing".into();
        new.probability = Some(10.0);
        new.target_days = Some(2.0);
        let mut talking = def("Talking", "open");
        talking.probability = Some(40.0);
        talking.target_days = Some(5.0);
        let mut lost = def("Lost", "lost");
        lost.tone = "error".into();
        let mut no_answer = def("No answer", "lost");
        no_answer.tone = "neutral".into();
        vec![new, talking, def("Won", "won"), lost, no_answer]
    }

    fn lead(id: &str, stage: &str, created: f64) -> FunnelLead {
        FunnelLead {
            id: id.into(),
            stage: stage.into(),
            created: days_ago(created),
        }
    }

    fn mv(lead: &str, from: &str, to: &str, ago: f64) -> Transition {
        Transition {
            lead: lead.into(),
            from: from.into(),
            to: to.into(),
            at: days_ago(ago),
        }
    }

    fn row<'a>(f: &'a Funnel, name: &str) -> &'a FunnelRow {
        f.stages.iter().find(|s| s.name == name).unwrap()
    }

    #[test]
    fn helpers() {
        assert_eq!(ratio(1, 3), Some(0.333));
        assert_eq!(ratio(2, 2), Some(1.0));
        assert_eq!(ratio(1, 0), None);
        assert_eq!(average(10.0, 3), Some(3.3));
        assert_eq!(average(10.0, 0), None);
        assert_eq!(
            stints_of(&lead("a", "New", 3.0), &[]),
            vec![Stint {
                stage: "New".into(),
                from: days_ago(3.0),
                to: None
            }]
        );
        let h = [
            mv("a", "New", "Talking", 6.0),
            mv("a", "Talking", "Won", 2.0),
        ];
        let refs: Vec<&Transition> = h.iter().collect();
        assert_eq!(
            stints_of(&lead("a", "Won", 10.0), &refs),
            vec![
                Stint {
                    stage: "New".into(),
                    from: days_ago(10.0),
                    to: Some(days_ago(6.0))
                },
                Stint {
                    stage: "Talking".into(),
                    from: days_ago(6.0),
                    to: Some(days_ago(2.0))
                },
                Stint {
                    stage: "Won".into(),
                    from: days_ago(2.0),
                    to: None
                },
            ]
        );
    }

    #[test]
    fn counts_every_stage_a_lead_got_to() {
        let leads = [
            lead("a", "New", 1.0),
            lead("b", "Talking", 1.0),
            lead("c", "Won", 10.0),
        ];
        let f = funnel(&stages(), &leads, &[mv("c", "New", "Won", 2.0)], NOW);
        let got: Vec<(&str, usize, usize)> = f
            .stages
            .iter()
            .map(|s| (s.name.as_str(), s.reached, s.current))
            .collect();
        assert_eq!(got, [("New", 3, 1), ("Talking", 2, 1), ("Won", 1, 1)]);
        let conv: Vec<(Option<f64>, Option<f64>, usize)> = f
            .stages
            .iter()
            .map(|s| {
                (
                    s.conversion_from_previous,
                    s.conversion_from_top,
                    s.drop_off,
                )
            })
            .collect();
        assert_eq!(
            conv,
            [
                (None, Some(1.0), 0),
                (Some(0.667), Some(0.667), 1),
                (Some(0.5), Some(0.333), 1)
            ]
        );
    }

    #[test]
    fn going_back_keeps_the_furthest_stage() {
        let f = funnel(
            &stages(),
            &[lead("a", "New", 10.0)],
            &[
                mv("a", "New", "Talking", 5.0),
                mv("a", "Talking", "New", 1.0),
            ],
            NOW,
        );
        assert_eq!(
            (
                row(&f, "New").current,
                row(&f, "Talking").reached,
                row(&f, "Talking").current
            ),
            (1, 1, 0)
        );
    }

    #[test]
    fn lost_leads() {
        let h = [
            mv("a", "New", "Talking", 6.0),
            mv("a", "Talking", "No answer", 1.0),
        ];
        let f = funnel(
            &stages(),
            &[lead("a", "No answer", 10.0), lead("b", "Lost", 10.0)],
            &h,
            NOW,
        );
        assert_eq!(
            (
                row(&f, "Talking").reached,
                row(&f, "Talking").lost_here,
                row(&f, "Talking").current
            ),
            (1, 1, 0)
        );
        assert_eq!((row(&f, "New").reached, row(&f, "New").lost_here), (2, 1));
        let lost: Vec<(&str, &str, usize)> = f
            .lost
            .iter()
            .map(|l| (l.name.as_str(), l.tone.as_str(), l.count))
            .collect();
        assert_eq!(lost, [("Lost", "error", 1), ("No answer", "neutral", 1)]);
        assert_eq!(
            (
                f.totals.lost,
                f.totals.won,
                f.totals.open,
                f.totals.win_rate,
                f.totals.conversion_rate
            ),
            (2, 0, 0, Some(0.0), Some(0.0))
        );
    }

    #[test]
    fn unstaged_and_stale() {
        let f = funnel(
            &stages(),
            &[lead("a", "Retired stage", 10.0), lead("b", "Won", 10.0)],
            &[],
            NOW,
        );
        assert_eq!(
            (
                f.totals.leads,
                f.totals.unstaged,
                f.totals.won,
                f.totals.conversion_rate
            ),
            (2, 1, 1, Some(1.0))
        );
        assert_eq!(row(&f, "New").reached, 1);
        let no_limit: Vec<Stage> = stages()
            .into_iter()
            .map(|mut s| {
                if s.name == "Talking" {
                    s.target_days = None;
                }
                s
            })
            .collect();
        let leads = [
            lead("fresh", "New", 1.0),
            lead("old", "New", 3.0),
            lead("talk", "Talking", 30.0),
        ];
        let f = funnel(
            &no_limit,
            &leads,
            &[mv("talk", "New", "Talking", 20.0)],
            NOW,
        );
        assert_eq!(
            (
                row(&f, "New").stale,
                row(&f, "Talking").stale,
                f.totals.stale
            ),
            (1, 0, 1)
        );
        let f = funnel(
            &stages(),
            &[lead("a", "Talking", 30.0)],
            &[mv("a", "New", "Talking", 1.0)],
            NOW,
        );
        assert_eq!(row(&f, "Talking").stale, 0);
    }

    #[test]
    fn timings() {
        let h = [
            mv("a", "New", "Talking", 8.0),
            mv("b", "New", "Talking", 6.0),
            mv("a", "Talking", "Won", 4.0),
        ];
        let f = funnel(
            &stages(),
            &[lead("a", "Won", 10.0), lead("b", "Talking", 10.0)],
            &h,
            NOW,
        );
        assert_eq!(
            (row(&f, "New").avg_days_in_stage, row(&f, "New").samples),
            (Some(3.0), 2)
        );
        assert_eq!(
            (
                row(&f, "Talking").avg_days_in_stage,
                row(&f, "Talking").samples
            ),
            (Some(4.0), 1)
        );
        assert_eq!(
            (row(&f, "Won").avg_days_in_stage, row(&f, "Won").samples),
            (None, 0)
        );
        let h = [
            mv("a", "Talking", "Won", 4.0),
            mv("a", "New", "Talking", 8.0),
        ];
        let f = funnel(&stages(), &[lead("a", "Won", 10.0)], &h, NOW);
        assert_eq!(
            (f.totals.avg_days_to_win, f.totals.win_samples),
            (Some(6.0), 1)
        );
        let f = funnel(
            &stages(),
            &[lead("a", "Won", 10.0), lead("b", "Won", 3.0)],
            &[mv("a", "New", "Won", 4.0)],
            NOW,
        );
        assert_eq!(
            (
                f.totals.won,
                f.totals.avg_days_to_win,
                f.totals.win_samples,
                f.totals.win_rate
            ),
            (2, Some(6.0), 1, Some(1.0))
        );
    }

    #[test]
    fn expected_wins_and_unknown_history() {
        let leads = [
            lead("a", "New", 1.0),
            lead("b", "Talking", 1.0),
            lead("c", "Talking", 1.0),
        ];
        assert!((funnel(&stages(), &leads, &[], NOW).totals.expected_wins - 0.9).abs() < 1e-9);
        let f = funnel(
            &stages(),
            &[lead("a", "Talking", 10.0)],
            &[mv("a", "Old", "Older", 3.0)],
            NOW,
        );
        assert_eq!(
            (
                row(&f, "Talking").reached,
                row(&f, "Talking").current,
                row(&f, "New").samples
            ),
            (1, 1, 0)
        );
    }

    #[test]
    fn an_empty_funnel_has_no_made_up_rates() {
        let f = funnel(&stages(), &[], &[], NOW);
        assert_eq!(
            (
                f.totals.leads,
                f.totals.win_rate,
                f.totals.conversion_rate,
                f.totals.avg_days_to_win
            ),
            (0, None, None, None)
        );
        assert!(f.totals.expected_wins.abs() < f64::EPSILON);
        assert!(f.stages.iter().all(|s| s.reached == 0));
        assert_eq!(f.bottleneck, None);
        let none = funnel(&[], &[lead("a", "x", 1.0)], &[], NOW);
        assert!(none.stages.is_empty() && none.lost.is_empty() && none.bottleneck.is_none());
    }

    fn step(name: &str, reached: usize, conversion: Option<f64>) -> FunnelRow {
        FunnelRow {
            key: name.into(),
            name: name.into(),
            tone: String::new(),
            phase: String::new(),
            outcome: "open".into(),
            probability: 0.0,
            target_days: None,
            current: 0,
            reached,
            conversion_from_previous: conversion,
            conversion_from_top: None,
            drop_off: 0,
            lost_here: 0,
            stale: 0,
            avg_days_in_stage: None,
            samples: 0,
        }
    }

    #[test]
    fn bottleneck() {
        assert_eq!(
            bottleneck_of(&[
                step("A", 20, None),
                step("B", 10, Some(0.5)),
                step("C", 2, Some(0.2)),
                step("D", 1, Some(0.5))
            ])
            .as_deref(),
            Some("C")
        );
        assert_eq!(
            bottleneck_of(&[
                step("A", 20, None),
                step("B", 10, Some(0.5)),
                step("C", 5, Some(0.5))
            ])
            .as_deref(),
            Some("B")
        );
        assert_eq!(
            bottleneck_of(&[
                step("A", BOTTLENECK_MIN_LEADS - 1, None),
                step("B", 0, Some(0.0))
            ]),
            None
        );
        assert_eq!(
            bottleneck_of(&[
                step("A", BOTTLENECK_MIN_LEADS, None),
                step("B", 0, Some(0.0))
            ])
            .as_deref(),
            Some("B")
        );
        assert_eq!(
            bottleneck_of(&[step("A", 10, None), step("B", 0, None)]),
            None
        );
    }

    #[test]
    fn stage_rules() {
        assert!(validate(&defaults()).is_empty());
        let codes = |s: &[Stage]| validate(s).into_iter().map(|i| i.code).collect::<Vec<_>>();
        assert!(codes(&[def("A", "open")]).contains(&"TOO_FEW"));
        assert!(codes(&[def("A", "won"), def("B", "lost")]).contains(&"NO_OPEN"));
        assert!(codes(&[def("A", "open"), def("B", "lost")]).contains(&"WON_COUNT"));
        assert!(
            codes(&[def("A", "open"), def("W", "won"), def("X", "won")]).contains(&"WON_COUNT")
        );
        assert!(
            codes(&[def("A", "open"), def("W", "won"), def("B", "open")])
                .contains(&"CLOSED_BEFORE_OPEN")
        );
        let dupes = validate(&[
            def("Follow-up", "open"),
            def(" follow-UP ", "open"),
            def("W", "won"),
        ]);
        assert!(dupes.iter().any(|i| i.code == "NAME_DUPLICATE"
            && i.message == "Stage 2: \"follow-UP\" is already stage 1."));
        let mut bad = def("", "open");
        bad.tone = "pink".into();
        bad.probability = Some(101.0);
        bad.target_days = Some(0.0);
        let got = codes(&[bad, def("W", "won")]);
        for code in [
            "NAME_REQUIRED",
            "BAD_TONE",
            "BAD_PROBABILITY",
            "BAD_TARGET_DAYS",
        ] {
            assert!(got.contains(&code), "{code}");
        }
        assert_eq!(
            validate(&[def("", "open"), def("W", "won")])[0].message,
            "Stage 1: a name is required."
        );
    }

    #[test]
    fn status_follows_the_stage() {
        let d = defaults();
        let got: Vec<&str> = d.iter().map(|s| status_for(&d, &s.key)).collect();
        assert_eq!(
            got,
            [
                "new",
                "contacted",
                "qualified",
                "qualified",
                "qualified",
                "converted",
                "lost"
            ]
        );
        assert_eq!(status_for(&d, "retired"), "new");
    }

    #[test]
    fn cleaning_and_keys() {
        assert!((probability_for("won", Some(3.0)) - 100.0).abs() < f64::EPSILON);
        assert!(probability_for("lost", Some(3.0)).abs() < f64::EPSILON);
        assert!(probability_for("open", None).abs() < f64::EPSILON);
        let mut lost = def("  Gone   cold ", "lost");
        lost.key = String::new();
        lost.phase = "marketing".into();
        lost.target_days = Some(3.0);
        let mut kept = def("New", "open");
        kept.key = "new".into();
        let mut copy = def("New!", "open");
        copy.key = String::new();
        let out = clean(&[kept, copy, lost]);
        assert_eq!(
            out.iter().map(|s| s.key.as_str()).collect::<Vec<_>>(),
            ["new", "new-2", "gone-cold"]
        );
        assert_eq!(
            (
                out[2].name.as_str(),
                out[2].phase.as_str(),
                out[2].target_days
            ),
            ("Gone cold", "sales", None)
        );
        assert_eq!(code_of("Follow up call"), "follow-up-call");
        assert_eq!(name_key(" Follow-UP "), "follow-up");
    }

    #[test]
    fn a_lead_only_moves_forward() {
        let list = defaults();
        assert_eq!(allowed(&list, "new"), vec![true; 7]);
        assert_eq!(allowed(&list, "gone"), vec![true; 7]);
        let at_qualified = allowed(&list, "qualified");
        assert_eq!(at_qualified[..3], [false, false, true]);
        assert!(check_forward(&list, "qualified", "negotiation").is_ok());
        assert!(check_forward(&list, "qualified", "qualified").is_ok());
        assert!(check_forward(&list, "new", "lost").is_ok());
        let e = check_forward(&list, "negotiation", "contacted").unwrap_err();
        assert_eq!(e.code, "EARLIER_STAGE");
        assert_eq!(
            e.message,
            "A lead only moves forward: it is in \"Negotiation\", so \"Contacted\" can no longer be picked."
        );
    }

    #[test]
    fn suggestions_keep_keys_and_pass_the_rules() {
        let current = defaults();
        let s: Suggestion = serde_json::from_value(serde_json::json!({
            "stages": [
                { "name": "new", "phase": "MARKETING", "outcome": "OPEN", "probability": 5.4, "targetDays": 2, "tone": "INFO" },
                { "name": "Site visit", "phase": "SALES", "outcome": "OPEN", "probability": 50, "targetDays": 7, "tone": "WARNING" },
                { "name": "Won", "phase": "SALES", "outcome": "WON", "probability": 100, "targetDays": 3, "tone": "SUCCESS" },
                { "name": "Lost", "phase": "SALES", "outcome": "LOST", "tone": "ERROR" }
            ],
            "reason": "Adds a visit."
        }))
        .unwrap();
        let out = suggestion_to_stages(&s, &current).unwrap();
        assert_eq!(
            out.iter().map(|s| s.key.as_str()).collect::<Vec<_>>(),
            ["new", "site-visit", "converted", "lost"]
        );
        assert_eq!(out[0].probability, Some(5.0));
        assert_eq!(out[2].target_days, None);
        let bad: Suggestion = serde_json::from_value(serde_json::json!({
            "stages": [{ "name": "Only", "phase": "sales", "outcome": "open", "tone": "info" }]
        }))
        .unwrap();
        let issues = suggestion_to_stages(&bad, &current).unwrap_err();
        assert!(issues.iter().any(|i| i.code == "TOO_FEW"));
        assert!(issues.iter().any(|i| i.code == "WON_COUNT"));
        let mut counts = std::collections::BTreeMap::new();
        counts.insert("new".to_owned(), 4);
        assert!(
            describe_current(&current, &counts)
                .starts_with("1. New (open, 4 leads)\n2. Contacted (open, 0 leads)")
        );
        assert!(limits_text().starts_with("2 to 20 stages"));
    }
}
