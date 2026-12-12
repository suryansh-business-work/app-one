//! The arithmetic behind the AI portal's dashboards, with no database in it: model calls grouped by feature, area,
//! model, person and day; the change against the previous window; the prompt library's summary; and the
//! monitoring and automation tallies. Totals are summed FROM the per-feature rows rather than counted a second
//! time, so the dashboard and the features table can never disagree.

use crate::util::{day_of, flag, instant_ms, midnight, num_or0, round1, round6, text, text_or};
use portal_engine::calendar::add_days;
use portal_engine::records::RecordView;
use serde::Serialize;
use serde_json::{Map, Value};
use std::collections::{BTreeMap, HashMap, HashSet};

/// One model call (a `usage` record), as the dashboards read it.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Call {
    pub id: String,
    pub task: String,
    pub feature: Option<String>,
    pub prompt: Option<String>,
    pub model: String,
    pub provider: String,
    /// success, failed or skipped.
    pub status: String,
    pub person: String,
    pub channel: String,
    pub app: String,
    pub device: String,
    pub tokens_in: f64,
    pub tokens_out: f64,
    pub cost: f64,
    pub priced: bool,
    pub duration_ms: f64,
    pub at_ms: i64,
    pub error: String,
}

impl Call {
    pub fn from_record(r: &RecordView) -> Self {
        let v = &r.values;
        // When it happened: its own time, else noon of its date, else when it was recorded.
        let at_ms = text(v, "at")
            .and_then(|s| instant_ms(&s))
            .or_else(|| text(v, "date").map(|d| midnight(&d, 0) + 12 * 3_600_000))
            .or_else(|| instant_ms(&r.created_at))
            .unwrap_or(0);
        Self {
            id: r.id.clone(),
            task: text_or(v, "task"),
            feature: text(v, "feature"),
            prompt: text(v, "prompt"),
            model: text_or(v, "model"),
            provider: text_or(v, "provider"),
            status: text(v, "status").unwrap_or_else(|| "success".into()),
            person: text_or(v, "person").to_lowercase(),
            channel: text_or(v, "channel"),
            app: text_or(v, "app"),
            device: text_or(v, "device"),
            tokens_in: num_or0(v, "tokensIn"),
            tokens_out: num_or0(v, "tokensOut"),
            cost: num_or0(v, "cost"),
            priced: flag(v, "priced", true),
            duration_ms: num_or0(v, "durationMs"),
            at_ms,
            error: text_or(v, "error"),
        }
    }

    pub fn tokens(&self) -> f64 {
        self.tokens_in + self.tokens_out
    }

    pub fn skipped(&self) -> bool {
        self.status == "skipped"
    }

    pub fn failed(&self) -> bool {
        self.status == "failed"
    }

    /// Tokens spent on a model with no rate: the cost shown is a floor.
    pub fn unpriced(&self) -> bool {
        !self.priced && self.tokens() > 0.0
    }
}

fn avg(sum: f64, n: usize) -> f64 {
    #[allow(clippy::cast_precision_loss)]
    if n == 0 { 0.0 } else { sum / n as f64 }
}

/* ------------------------------- features -------------------------------- */

/// A prompt a feature sends, with where it stands in the library.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FeaturePrompt {
    pub id: String,
    pub title: String,
    pub role: String,
    /// The live text differs from the prompt's default text.
    pub edited: bool,
    pub in_library: bool,
}

/// One AI feature with its switch and what it used over the range.
#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FeatureRow {
    pub id: String,
    pub key: String,
    pub name: String,
    pub area: String,
    pub enabled: bool,
    pub model: String,
    pub description: String,
    pub when_off: String,
    pub switched_by: Option<String>,
    pub switched_at: Option<String>,
    pub version: i64,
    pub prompts: Vec<FeaturePrompt>,
    pub calls: u64,
    pub failed_calls: u64,
    pub skipped_calls: u64,
    pub prompt_tokens: f64,
    pub completion_tokens: f64,
    pub total_tokens: f64,
    pub cost_usd: f64,
    pub avg_duration_ms: f64,
    pub unpriced_calls: u64,
    pub last_called_at: Option<String>,
}

/// Usage figures of a set of calls, the way a feature row carries them.
pub fn usage_of(row: &mut FeatureRow, calls: &[&Call]) {
    row.calls = calls.len() as u64;
    row.failed_calls = calls.iter().filter(|c| c.failed()).count() as u64;
    row.skipped_calls = calls.iter().filter(|c| c.skipped()).count() as u64;
    row.prompt_tokens = calls.iter().map(|c| c.tokens_in).sum();
    row.completion_tokens = calls.iter().map(|c| c.tokens_out).sum();
    row.total_tokens = row.prompt_tokens + row.completion_tokens;
    row.cost_usd = round6(calls.iter().map(|c| c.cost).sum());
    row.avg_duration_ms = avg(calls.iter().map(|c| c.duration_ms).sum(), calls.len()).round();
    row.unpriced_calls = calls.iter().filter(|c| c.unpriced()).count() as u64;
    row.last_called_at = calls.iter().map(|c| c.at_ms).max().map(crate::util::iso);
}

/// The prompts a feature names (system first, then user), looked up in the library.
fn feature_prompts(
    v: &Map<String, Value>,
    prompts: &HashMap<String, &RecordView>,
) -> Vec<FeaturePrompt> {
    ["systemPrompt", "userPrompt"]
        .iter()
        .filter_map(|k| text(v, k))
        .map(|id| match prompts.get(&id) {
            Some(p) => FeaturePrompt {
                id: id.clone(),
                title: text_or(&p.values, "title"),
                role: text_or(&p.values, "role"),
                edited: prompt_edited(&p.values) == Some(true),
                in_library: true,
            },
            None => FeaturePrompt {
                id,
                title: String::new(),
                role: String::new(),
                edited: false,
                in_library: false,
            },
        })
        .collect()
}

/// Every feature with its usage over the calls given (already limited to the range).
pub fn feature_rows(
    features: &[RecordView],
    prompts: &[RecordView],
    calls: &[Call],
) -> Vec<FeatureRow> {
    let by_id: HashMap<String, &RecordView> = prompts.iter().map(|p| (p.id.clone(), p)).collect();
    let mut by_feature: HashMap<&str, Vec<&Call>> = HashMap::new();
    for c in calls {
        if let Some(f) = &c.feature {
            by_feature.entry(f.as_str()).or_default().push(c);
        }
    }
    features
        .iter()
        .map(|f| {
            let v = &f.values;
            let mut row = FeatureRow {
                id: f.id.clone(),
                key: text_or(v, "key"),
                name: text_or(v, "name"),
                area: text(v, "area").unwrap_or_else(|| "general".into()),
                enabled: flag(v, "enabled", true),
                model: text_or(v, "model"),
                description: text_or(v, "description"),
                when_off: text_or(v, "whenOff"),
                switched_by: text(v, "switchedBy"),
                switched_at: text(v, "switchedAt"),
                version: f.version,
                prompts: feature_prompts(v, &by_id),
                ..FeatureRow::default()
            };
            usage_of(
                &mut row,
                by_feature.get(f.id.as_str()).map_or(&[][..], Vec::as_slice),
            );
            row
        })
        .collect()
}

/// A feature's average is over its own calls, so the overall average weighs each feature by its call count: a plain
/// mean of averages would let a feature called once count as much as one called ten thousand times.
fn weighted_average(rows: &[&FeatureRow]) -> f64 {
    let calls: u64 = rows.iter().map(|r| r.calls).sum();
    if calls == 0 {
        return 0.0;
    }
    #[allow(clippy::cast_precision_loss)]
    let weighted: f64 = rows
        .iter()
        .map(|r| r.avg_duration_ms * r.calls as f64)
        .sum();
    #[allow(clippy::cast_precision_loss)]
    (weighted / calls as f64).round()
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct FeatureTotals {
    pub features_total: u64,
    pub features_enabled: u64,
    pub features_used: u64,
    pub calls: u64,
    pub failed_calls: u64,
    pub skipped_calls: u64,
    pub prompt_tokens: f64,
    pub completion_tokens: f64,
    pub total_tokens: f64,
    pub cost_usd: f64,
    pub avg_duration_ms: f64,
    pub unpriced_calls: u64,
}

pub fn feature_totals(rows: &[FeatureRow]) -> FeatureTotals {
    let all: Vec<&FeatureRow> = rows.iter().collect();
    FeatureTotals {
        features_total: rows.len() as u64,
        features_enabled: rows.iter().filter(|r| r.enabled).count() as u64,
        features_used: rows.iter().filter(|r| r.calls > 0).count() as u64,
        calls: rows.iter().map(|r| r.calls).sum(),
        failed_calls: rows.iter().map(|r| r.failed_calls).sum(),
        skipped_calls: rows.iter().map(|r| r.skipped_calls).sum(),
        prompt_tokens: rows.iter().map(|r| r.prompt_tokens).sum(),
        completion_tokens: rows.iter().map(|r| r.completion_tokens).sum(),
        total_tokens: rows.iter().map(|r| r.total_tokens).sum(),
        cost_usd: round6(rows.iter().map(|r| r.cost_usd).sum()),
        avg_duration_ms: weighted_average(&all),
        unpriced_calls: rows.iter().map(|r| r.unpriced_calls).sum(),
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FeatureArea {
    pub area: String,
    pub features: u64,
    pub enabled: u64,
    pub calls: u64,
    pub failed_calls: u64,
    pub total_tokens: f64,
    pub cost_usd: f64,
    pub avg_duration_ms: f64,
}

/// One row per area, most expensive first, then busiest, then by name.
pub fn feature_areas(rows: &[FeatureRow]) -> Vec<FeatureArea> {
    let mut by_area: BTreeMap<&str, Vec<&FeatureRow>> = BTreeMap::new();
    for r in rows {
        by_area.entry(r.area.as_str()).or_default().push(r);
    }
    let mut out: Vec<FeatureArea> = by_area
        .into_iter()
        .map(|(area, list)| FeatureArea {
            area: area.to_owned(),
            features: list.len() as u64,
            enabled: list.iter().filter(|r| r.enabled).count() as u64,
            calls: list.iter().map(|r| r.calls).sum(),
            failed_calls: list.iter().map(|r| r.failed_calls).sum(),
            total_tokens: list.iter().map(|r| r.total_tokens).sum(),
            cost_usd: round6(list.iter().map(|r| r.cost_usd).sum()),
            avg_duration_ms: weighted_average(&list),
        })
        .collect();
    out.sort_by(|a, b| {
        b.cost_usd
            .total_cmp(&a.cost_usd)
            .then(b.calls.cmp(&a.calls))
            .then(a.area.cmp(&b.area))
    });
    out
}

/* --------------------------------- days ---------------------------------- */

/// Every calendar day from `since` to `now` in the admin's time zone, oldest first.
pub fn day_keys(since_ms: i64, now_ms: i64, offset_min: i64) -> Vec<String> {
    let first = day_of(since_ms, offset_min);
    let last = day_of(now_ms.max(since_ms), offset_min);
    let mut out = vec![first.clone()];
    let mut day = first;
    while day < last && out.len() < 400 {
        day = add_days(&day, 1);
        out.push(day.clone());
    }
    out
}

/// One day of a usage series. A day with no calls is a zero, not a gap: a chart that skips it lies about the trend.
#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Day {
    pub date: String,
    pub calls: u64,
    pub success_calls: u64,
    pub failed_calls: u64,
    pub skipped_calls: u64,
    pub total_tokens: f64,
    pub cost_usd: f64,
    pub avg_duration_ms: f64,
    pub active_users: u64,
}

/// The calls per day over `keys`; calls on other days are left out.
pub fn daily(calls: &[&Call], keys: &[String], offset_min: i64) -> Vec<Day> {
    let mut by_day: HashMap<String, Vec<&Call>> = HashMap::new();
    for c in calls {
        by_day
            .entry(day_of(c.at_ms, offset_min))
            .or_default()
            .push(c);
    }
    keys.iter()
        .map(|date| {
            let list = by_day.get(date).map_or(&[][..], Vec::as_slice);
            let users: HashSet<&str> = list
                .iter()
                .map(|c| c.person.as_str())
                .filter(|p| !p.is_empty())
                .collect();
            Day {
                date: date.clone(),
                calls: list.len() as u64,
                success_calls: list.iter().filter(|c| c.status == "success").count() as u64,
                failed_calls: list.iter().filter(|c| c.failed()).count() as u64,
                skipped_calls: list.iter().filter(|c| c.skipped()).count() as u64,
                total_tokens: list.iter().map(|c| c.tokens()).sum(),
                cost_usd: round6(list.iter().map(|c| c.cost).sum()),
                avg_duration_ms: avg(list.iter().map(|c| c.duration_ms).sum(), list.len()).round(),
                active_users: users.len() as u64,
            }
        })
        .collect()
}

/* ------------------------------- overview -------------------------------- */

/// Percent of calls that failed, to one decimal. No calls is 0, not a division by zero.
pub fn error_rate(failed: u64, calls: u64) -> f64 {
    #[allow(clippy::cast_precision_loss)]
    if calls == 0 {
        0.0
    } else {
        round1(failed as f64 / calls as f64 * 100.0)
    }
}

/// How many distinct people a set of emails names: a call with no person is not a person.
pub fn distinct_people<'a>(people: impl IntoIterator<Item = &'a str>) -> u64 {
    people
        .into_iter()
        .filter(|p| !p.is_empty())
        .collect::<HashSet<_>>()
        .len() as u64
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Totals {
    pub calls: u64,
    pub success_calls: u64,
    pub failed_calls: u64,
    pub skipped_calls: u64,
    pub error_rate: f64,
    pub prompt_tokens: f64,
    pub completion_tokens: f64,
    pub total_tokens: f64,
    pub cost_usd: f64,
    pub avg_duration_ms: f64,
    pub active_users: u64,
    pub unpriced_calls: u64,
}

pub fn totals(calls: &[&Call]) -> Totals {
    let n = calls.len() as u64;
    let failed = calls.iter().filter(|c| c.failed()).count() as u64;
    let prompt_tokens: f64 = calls.iter().map(|c| c.tokens_in).sum();
    let completion_tokens: f64 = calls.iter().map(|c| c.tokens_out).sum();
    Totals {
        calls: n,
        success_calls: calls.iter().filter(|c| c.status == "success").count() as u64,
        failed_calls: failed,
        skipped_calls: calls.iter().filter(|c| c.skipped()).count() as u64,
        error_rate: error_rate(failed, n),
        prompt_tokens,
        completion_tokens,
        total_tokens: prompt_tokens + completion_tokens,
        cost_usd: round6(calls.iter().map(|c| c.cost).sum()),
        avg_duration_ms: avg(calls.iter().map(|c| c.duration_ms).sum(), calls.len()).round(),
        active_users: distinct_people(calls.iter().map(|c| c.person.as_str())),
        unpriced_calls: calls.iter().filter(|c| c.unpriced()).count() as u64,
    }
}

/// Percent change against the previous window, to one decimal; None with nothing to compare against.
pub fn percent_change(current: f64, previous: f64) -> Option<f64> {
    (previous != 0.0).then(|| round1((current - previous) / previous * 100.0))
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub calls: Option<f64>,
    pub cost_usd: Option<f64>,
    pub total_tokens: Option<f64>,
    pub active_users: Option<f64>,
    pub avg_duration_ms: Option<f64>,
    /// The error rate is already a percentage, so its change is in points (3% to 5% is +2 points, not +66%).
    pub error_rate_points: Option<f64>,
}

#[allow(clippy::cast_precision_loss)]
pub fn change_between(current: &Totals, previous: &Totals) -> Change {
    Change {
        calls: percent_change(current.calls as f64, previous.calls as f64),
        cost_usd: percent_change(current.cost_usd, previous.cost_usd),
        total_tokens: percent_change(current.total_tokens, previous.total_tokens),
        active_users: percent_change(current.active_users as f64, previous.active_users as f64),
        avg_duration_ms: percent_change(current.avg_duration_ms, previous.avg_duration_ms),
        error_rate_points: (previous.calls != 0)
            .then(|| round1(current.error_rate - previous.error_rate)),
    }
}

/// Calls grouped by one of their values: the busiest, the dearest, the slowest and the most failing.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Group {
    pub key: String,
    pub name: String,
    pub calls: u64,
    pub skipped_calls: u64,
    pub failed_calls: u64,
    pub failure_rate: f64,
    pub total_tokens: f64,
    pub cost_usd: f64,
    pub avg_duration_ms: f64,
    pub last_at: Option<String>,
}

/// Calls grouped by `key_of`, most expensive first, then busiest, then by key; at most `top` groups.
pub fn group_by(calls: &[&Call], top: usize, key_of: impl Fn(&Call) -> String) -> Vec<Group> {
    let mut groups: HashMap<String, Vec<&Call>> = HashMap::new();
    for c in calls {
        groups.entry(key_of(c)).or_default().push(c);
    }
    let mut out: Vec<Group> = groups
        .into_iter()
        .map(|(key, list)| {
            let skipped = list.iter().filter(|c| c.skipped()).count() as u64;
            let failed = list.iter().filter(|c| c.failed()).count() as u64;
            let made = list.len() as u64 - skipped;
            Group {
                name: key.clone(),
                key,
                calls: made,
                skipped_calls: skipped,
                failed_calls: failed,
                failure_rate: error_rate(failed, made),
                total_tokens: list.iter().map(|c| c.tokens()).sum(),
                cost_usd: round6(list.iter().map(|c| c.cost).sum()),
                avg_duration_ms: avg(list.iter().map(|c| c.duration_ms).sum(), list.len()).round(),
                last_at: list.iter().map(|c| c.at_ms).max().map(crate::util::iso),
            }
        })
        .collect();
    out.sort_by(|a, b| {
        b.cost_usd
            .total_cmp(&a.cost_usd)
            .then(b.calls.cmp(&a.calls))
            .then(a.key.cmp(&b.key))
    });
    out.truncate(top);
    out
}

/// Models with tokens but no rate in the window: their cost is counted at zero.
pub fn unpriced_models(calls: &[&Call]) -> Vec<String> {
    let mut models: Vec<String> = calls
        .iter()
        .filter(|c| c.unpriced())
        .map(|c| c.model.clone())
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    models.sort();
    models
}

/// A failure reason trimmed for a one-line list; the full text is one click away in the log.
pub const ERROR_PREVIEW_CHARS: usize = 160;

pub fn trim_error(message: &str) -> String {
    let t = message.trim();
    if t.chars().count() > ERROR_PREVIEW_CHARS {
        let cut: String = t.chars().take(ERROR_PREVIEW_CHARS - 1).collect();
        format!("{cut}…")
    } else {
        t.to_owned()
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Count {
    pub key: String,
    pub count: u64,
}

/// Tallies in the given order, every known value present (a zero is an answer), and any value the order no
/// longer lists kept at the end rather than silently dropped.
pub fn ordered_counts<'a>(values: impl IntoIterator<Item = &'a str>, order: &[&str]) -> Vec<Count> {
    let mut counts: BTreeMap<String, u64> = BTreeMap::new();
    let mut extra: Vec<String> = Vec::new();
    for v in values {
        if !order.contains(&v) && !counts.contains_key(v) {
            extra.push(v.to_owned());
        }
        *counts.entry(v.to_owned()).or_default() += 1;
    }
    order
        .iter()
        .map(|k| Count {
            key: (*k).to_owned(),
            count: counts.get(*k).copied().unwrap_or(0),
        })
        .chain(extra.into_iter().map(|k| Count {
            count: counts[&k],
            key: k,
        }))
        .collect()
}

fn count_of(counts: &[Count], key: &str) -> u64 {
    counts.iter().find(|c| c.key == key).map_or(0, |c| c.count)
}

pub const RISKS: [&str; 4] = ["pending", "low", "medium", "high"];
pub const ACTIONS: [&str; 4] = ["none", "allowed", "flagged", "blocked"];
pub const CHECK_STATUSES: [&str; 4] = ["pending", "completed", "failed", "skipped"];
pub const RUN_STATUSES: [&str; 6] = [
    "running",
    "waiting-reply",
    "waiting-delay",
    "completed",
    "failed",
    "cancelled",
];
pub const FLOW_CHANNELS: [&str; 2] = ["whatsapp", "email"];

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MonitoringSummary {
    pub scanned: u64,
    pub flagged: u64,
    pub blocked: u64,
    pub failed: u64,
    pub by_risk: Vec<Count>,
}

/// Upload checks over the window: images checked, passed to a person, blocked, and checks that failed.
pub fn monitoring_summary(
    risks: &[&str],
    actions: &[&str],
    statuses: &[&str],
) -> MonitoringSummary {
    let by_action = ordered_counts(actions.iter().copied(), &ACTIONS);
    let by_status = ordered_counts(statuses.iter().copied(), &CHECK_STATUSES);
    MonitoringSummary {
        scanned: by_status.iter().map(|c| c.count).sum(),
        flagged: count_of(&by_action, "flagged"),
        blocked: count_of(&by_action, "blocked"),
        failed: count_of(&by_status, "failed"),
        by_risk: ordered_counts(risks.iter().copied(), &RISKS),
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AutomationSummary {
    pub runs: u64,
    pub completed: u64,
    pub failed: u64,
    pub in_progress: u64,
    pub by_status: Vec<Count>,
    pub by_channel: Vec<Count>,
    pub active_flows: u64,
    pub total_flows: u64,
}

/// Live automation runs started in the window, by state and by channel, and the flows switched on.
pub fn automation_summary(
    statuses: &[&str],
    channels: &[&str],
    active: u64,
    total: u64,
) -> AutomationSummary {
    let by_status = ordered_counts(statuses.iter().copied(), &RUN_STATUSES);
    AutomationSummary {
        runs: by_status.iter().map(|c| c.count).sum(),
        completed: count_of(&by_status, "completed"),
        failed: count_of(&by_status, "failed"),
        in_progress: by_status
            .iter()
            .filter(|c| ["running", "waiting-reply", "waiting-delay"].contains(&c.key.as_str()))
            .map(|c| c.count)
            .sum(),
        by_channel: ordered_counts(channels.iter().copied(), &FLOW_CHANNELS),
        by_status,
        active_flows: active,
        total_flows: total,
    }
}

/* -------------------------------- pricing -------------------------------- */

/// The cost of a call from its tokens and the model's rate card (USD per million input and output tokens), to a
/// millionth of a dollar, and whether it was priced. A model with no rate costs 0 and is marked unpriced, so the
/// spend shown is never silently short.
pub fn price(tokens_in: f64, tokens_out: f64, rate: Option<(f64, f64)>) -> (f64, bool) {
    match rate {
        Some((input, output)) => (
            round6(tokens_in / 1e6 * input + tokens_out / 1e6 * output),
            true,
        ),
        None => (0.0, false),
    }
}

/* -------------------------------- library -------------------------------- */

/// Whether a prompt's live text differs from its default text; None when it has no default to compare against.
pub fn prompt_edited(v: &Map<String, Value>) -> Option<bool> {
    let default = text(v, "defaultPrompt")?;
    Some(text_or(v, "prompt") != default)
}

/// A rough token count of a prompt body: about four characters a token, at least one for any text.
pub fn estimate_tokens(text: &str) -> u64 {
    let n = text.trim().chars().count() as u64;
    if n == 0 { 0 } else { n.div_ceil(4).max(1) }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct KindCount {
    pub key: String,
    pub feature: u64,
    pub library: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PromptStat {
    pub id: String,
    pub key: String,
    pub kind: String,
    pub role: String,
    pub title: String,
    pub category: String,
    pub model: String,
    pub status: String,
    pub token_count: u64,
    pub edited: Option<bool>,
    pub updated_at: String,
    pub features: Vec<String>,
    pub calls: u64,
    pub failed_calls: u64,
    pub total_tokens: f64,
    pub cost_usd: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LibrarySummary {
    pub range_days: i64,
    pub feature_prompts: u64,
    pub system_prompts: u64,
    pub user_prompts: u64,
    pub library_prompts: u64,
    pub approved_library_prompts: u64,
    pub edited_feature_prompts: u64,
    pub features_total: u64,
    pub features_with_prompt: u64,
    pub by_category: Vec<KindCount>,
    pub by_model: Vec<KindCount>,
    pub prompts: Vec<PromptStat>,
}

/// Prompts per value of `pick`, split by kind; the biggest group first, then by name.
fn count_by(rows: &[&RecordView], pick: impl Fn(&RecordView) -> String) -> Vec<KindCount> {
    let mut counts: BTreeMap<String, (u64, u64)> = BTreeMap::new();
    for r in rows {
        let e = counts.entry(pick(r)).or_default();
        if text(&r.values, "kind").as_deref() == Some("feature") {
            e.0 += 1;
        } else {
            e.1 += 1;
        }
    }
    let mut out: Vec<KindCount> = counts
        .into_iter()
        .map(|(key, (feature, library))| KindCount {
            key,
            feature,
            library,
        })
        .collect();
    out.sort_by(|a, b| {
        (b.feature + b.library)
            .cmp(&(a.feature + a.library))
            .then(a.key.cmp(&b.key))
    });
    out
}

/// The library dashboard from the prompts and the feature rows: what the library holds, which feature prompts
/// differ from their default text, and the usage of the features each prompt serves.
pub fn summarise_library(
    prompts: &[RecordView],
    features: &[FeatureRow],
    range_days: i64,
) -> LibrarySummary {
    let rows: Vec<&RecordView> = prompts.iter().collect();
    let is = |r: &RecordView, k: &str, v: &str| text(&r.values, k).as_deref() == Some(v);
    let feature: Vec<&&RecordView> = rows.iter().filter(|r| is(r, "kind", "feature")).collect();
    let library: Vec<&&RecordView> = rows.iter().filter(|r| !is(r, "kind", "feature")).collect();
    let stats = rows
        .iter()
        .map(|r| {
            let served: Vec<&FeatureRow> = features
                .iter()
                .filter(|f| f.prompts.iter().any(|p| p.id == r.id))
                .collect();
            let v = &r.values;
            PromptStat {
                id: r.id.clone(),
                key: text_or(v, "key"),
                kind: text(v, "kind").unwrap_or_else(|| "library".into()),
                role: text(v, "role").unwrap_or_else(|| "system".into()),
                title: text_or(v, "title"),
                category: text(v, "category").unwrap_or_else(|| "general".into()),
                model: text_or(v, "model"),
                status: text_or(v, "status"),
                token_count: estimate_tokens(&text_or(v, "prompt")),
                edited: prompt_edited(v),
                updated_at: r.updated_at.clone(),
                features: served.iter().map(|f| f.key.clone()).collect(),
                calls: served.iter().map(|f| f.calls).sum(),
                failed_calls: served.iter().map(|f| f.failed_calls).sum(),
                total_tokens: served.iter().map(|f| f.total_tokens).sum(),
                cost_usd: round6(served.iter().map(|f| f.cost_usd).sum()),
            }
        })
        .collect();
    LibrarySummary {
        range_days,
        feature_prompts: feature.len() as u64,
        system_prompts: feature.iter().filter(|r| !is(r, "role", "user")).count() as u64,
        user_prompts: feature.iter().filter(|r| is(r, "role", "user")).count() as u64,
        library_prompts: library.len() as u64,
        approved_library_prompts: library
            .iter()
            .filter(|r| is(r, "status", "approved"))
            .count() as u64,
        edited_feature_prompts: feature
            .iter()
            .filter(|r| prompt_edited(&r.values) == Some(true))
            .count() as u64,
        features_total: features.len() as u64,
        features_with_prompt: features.iter().filter(|f| !f.prompts.is_empty()).count() as u64,
        by_category: count_by(&rows, |r| {
            text(&r.values, "category").unwrap_or_else(|| "general".into())
        }),
        // Prompts that name no model use the default one and are not counted per model.
        by_model: count_by(&rows, |r| text_or(&r.values, "model"))
            .into_iter()
            .filter(|c| !c.key.is_empty())
            .collect(),
        prompts: stats,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn row(over: Value) -> FeatureRow {
        let mut r = FeatureRow {
            area: "moderation".into(),
            enabled: true,
            ..FeatureRow::default()
        };
        let o = over.as_object().unwrap();
        let n = |k: &str| o.get(k).and_then(Value::as_f64).unwrap_or(0.0);
        #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
        let u = |k: &str| n(k) as u64;
        if let Some(a) = o.get("area").and_then(Value::as_str) {
            r.area = a.into();
        }
        if let Some(e) = o.get("enabled").and_then(Value::as_bool) {
            r.enabled = e;
        }
        r.calls = u("calls");
        r.failed_calls = u("failed");
        r.skipped_calls = u("skipped");
        r.prompt_tokens = n("in");
        r.completion_tokens = n("out");
        r.total_tokens = n("tokens");
        r.cost_usd = n("cost");
        r.avg_duration_ms = n("ms");
        r.unpriced_calls = u("unpriced");
        r
    }

    #[test]
    fn adds_up_every_feature_row_and_counts_enabled_and_used_features() {
        let t = feature_totals(&[
            row(
                json!({ "calls": 10, "failed": 2, "skipped": 1, "in": 100, "out": 40, "tokens": 140, "cost": 0.123_456_4, "ms": 1000, "unpriced": 1 }),
            ),
            row(
                json!({ "enabled": false, "calls": 30, "tokens": 60, "cost": 0.000_000_2, "ms": 200 }),
            ),
            row(json!({ "enabled": false })),
        ]);
        assert_eq!(
            t,
            FeatureTotals {
                features_total: 3,
                features_enabled: 1,
                features_used: 2,
                calls: 40,
                failed_calls: 2,
                skipped_calls: 1,
                prompt_tokens: 100.0,
                completion_tokens: 40.0,
                total_tokens: 200.0,
                cost_usd: 0.123_457,
                // (1000 × 10 + 200 × 30) / 40: weighted by calls, not (1000 + 200) / 2.
                avg_duration_ms: 400.0,
                unpriced_calls: 1,
            }
        );
        let none = feature_totals(&[row(json!({})), row(json!({ "enabled": false }))]);
        assert_eq!(
            (
                none.features_total,
                none.features_used,
                none.calls,
                none.avg_duration_ms
            ),
            (2, 0, 0, 0.0)
        );
        assert_eq!(feature_totals(&[]).features_total, 0);
    }

    #[test]
    fn rolls_features_up_per_area_with_weighted_latency() {
        let areas = feature_areas(&[
            row(
                json!({ "area": "crm", "calls": 1, "cost": 0.5, "tokens": 10, "ms": 900, "failed": 1 }),
            ),
            row(
                json!({ "area": "crm", "enabled": false, "calls": 3, "cost": 0.25, "tokens": 30, "ms": 100 }),
            ),
            row(json!({ "area": "support", "calls": 7, "cost": 2, "tokens": 70, "ms": 50 })),
        ]);
        assert_eq!(
            areas,
            vec![
                FeatureArea {
                    area: "support".into(),
                    features: 1,
                    enabled: 1,
                    calls: 7,
                    failed_calls: 0,
                    total_tokens: 70.0,
                    cost_usd: 2.0,
                    avg_duration_ms: 50.0
                },
                FeatureArea {
                    area: "crm".into(),
                    features: 2,
                    enabled: 1,
                    calls: 4,
                    failed_calls: 1,
                    total_tokens: 40.0,
                    cost_usd: 0.75,
                    avg_duration_ms: 300.0
                },
            ]
        );
        let order = feature_areas(&[
            row(json!({ "area": "zeta", "calls": 1, "cost": 1 })),
            row(json!({ "area": "beta" })),
            row(json!({ "area": "alpha" })),
            row(json!({ "area": "gamma", "calls": 5, "cost": 1 })),
        ]);
        assert_eq!(
            order.iter().map(|a| a.area.as_str()).collect::<Vec<_>>(),
            vec!["gamma", "zeta", "alpha", "beta"]
        );
    }

    #[test]
    fn lists_every_calendar_day_of_a_window_in_the_admin_zone() {
        // 18:30 UTC is midnight in India, so the window starts on the 16th there.
        let since = instant_ms("2026-11-15T18:30:00Z").unwrap();
        let now = instant_ms("2026-11-22T18:30:00Z").unwrap();
        assert_eq!(
            day_keys(since, now, 330),
            vec![
                "2026-11-16",
                "2026-11-17",
                "2026-11-18",
                "2026-11-19",
                "2026-11-20",
                "2026-11-21",
                "2026-11-22",
                "2026-11-23"
            ]
        );
        let at = instant_ms("2026-11-22T20:00:00Z").unwrap();
        assert_eq!(day_keys(at, at, 330), vec!["2026-11-23"]);
        assert_eq!(day_keys(at, at, 0), vec!["2026-11-22"]);
    }

    fn call(status: &str, person: &str, at: &str, cost: f64, ms: f64) -> Call {
        Call {
            status: status.into(),
            person: person.into(),
            at_ms: instant_ms(at).unwrap(),
            cost,
            duration_ms: ms,
            tokens_in: 10.0,
            tokens_out: 5.0,
            priced: true,
            model: "gpt-4o-mini".into(),
            ..Call::default()
        }
    }

    #[test]
    fn keeps_the_days_that_had_calls_and_fills_the_rest_with_zeros() {
        let calls = [
            call("success", "a@x.co", "2026-11-21T06:00:00Z", 0.02, 700.0),
            call("failed", "", "2026-11-21T07:00:00Z", 0.0, 100.0),
            call("success", "a@x.co", "2020-01-01T06:00:00Z", 9.0, 1.0),
        ];
        let refs: Vec<&Call> = calls.iter().collect();
        let days = daily(
            &refs,
            &[
                "2026-11-20".into(),
                "2026-11-21".into(),
                "2026-11-22".into(),
            ],
            0,
        );
        assert_eq!(
            days[0],
            Day {
                date: "2026-11-20".into(),
                ..Day::default()
            }
        );
        assert_eq!(
            days[1],
            Day {
                date: "2026-11-21".into(),
                calls: 2,
                success_calls: 1,
                failed_calls: 1,
                skipped_calls: 0,
                total_tokens: 30.0,
                cost_usd: 0.02,
                avg_duration_ms: 400.0,
                active_users: 1
            }
        );
        assert_eq!(days[2].calls, 0);
    }

    #[test]
    fn is_failed_over_all_calls_and_counts_each_person_once() {
        assert!((error_rate(1, 3) - 33.3).abs() < 1e-9);
        assert!((error_rate(3, 3) - 100.0).abs() < 1e-9);
        assert!(error_rate(0, 0).abs() < 1e-9);
        assert_eq!(distinct_people(["a", "b", "a", ""]), 2);
        assert_eq!(distinct_people([]), 0);
    }

    #[test]
    fn is_the_change_against_the_previous_figure() {
        assert_eq!(percent_change(150.0, 100.0), Some(50.0));
        assert_eq!(percent_change(50.0, 100.0), Some(-50.0));
        assert_eq!(percent_change(1.0, 3.0), Some(-66.7));
        assert_eq!(percent_change(100.0, 100.0), Some(0.0));
        assert_eq!(percent_change(10.0, 0.0), None);
        assert_eq!(percent_change(0.0, 0.0), None);
        let t = |calls: u64, failed: u64, cost: f64, ms: f64, users: u64| Totals {
            calls,
            failed_calls: failed,
            error_rate: error_rate(failed, calls),
            total_tokens: 300.0,
            cost_usd: cost,
            avg_duration_ms: ms,
            active_users: users,
            ..Totals::default()
        };
        assert_eq!(
            change_between(&t(20, 4, 3.0, 900.0, 3), &t(10, 1, 4.0, 1200.0, 2)),
            Change {
                calls: Some(100.0),
                cost_usd: Some(-25.0),
                total_tokens: Some(0.0),
                active_users: Some(50.0),
                avg_duration_ms: Some(-25.0),
                error_rate_points: Some(10.0)
            }
        );
        let none = change_between(&t(5, 1, 0.0, 0.0, 0), &Totals::default());
        assert_eq!(none.error_rate_points, None);
        assert_eq!(none.calls, None);
    }

    #[test]
    fn maps_a_window_rounding_money_to_six_places_and_time_to_whole_ms() {
        let mut calls: Vec<Call> = (0..8)
            .map(|i| {
                let status = match i {
                    0..=4 => "success",
                    5 | 6 => "failed",
                    _ => "skipped",
                };
                call(
                    status,
                    ["u1@x.co", "u2@x.co", "u1@x.co", ""][i % 4],
                    "2026-11-21T06:00:00Z",
                    0.0,
                    0.0,
                )
            })
            .collect();
        calls[0].cost = 0.123_456_78;
        calls[0].duration_ms = 1234.6 * 8.0;
        calls[0].priced = false;
        let refs: Vec<&Call> = calls.iter().collect();
        let t = totals(&refs);
        assert_eq!(
            (t.calls, t.success_calls, t.failed_calls, t.skipped_calls),
            (8, 5, 2, 1)
        );
        assert!((t.error_rate - 25.0).abs() < 1e-9);
        assert!((t.cost_usd - 0.123_457).abs() < 1e-12);
        assert!((t.avg_duration_ms - 1235.0).abs() < 1e-9);
        assert_eq!((t.active_users, t.unpriced_calls), (2, 1));
    }

    #[test]
    fn lists_every_known_value_in_order_and_keeps_unknown_ones_last() {
        let c = ordered_counts(["high", "high"], &["low", "high"]);
        assert_eq!(
            c,
            vec![
                Count {
                    key: "low".into(),
                    count: 0
                },
                Count {
                    key: "high".into(),
                    count: 2
                }
            ]
        );
        let c = ordered_counts(["legacy", "low", "low", "low"], &["low"]);
        assert_eq!(
            c,
            vec![
                Count {
                    key: "low".into(),
                    count: 3
                },
                Count {
                    key: "legacy".into(),
                    count: 1
                }
            ]
        );
    }

    #[test]
    fn counts_checks_flags_blocks_and_failed_checks() {
        let risks = ["high", "high", "low", "low", "low", "low", "low"];
        let actions = [
            "blocked", "blocked", "flagged", "allowed", "allowed", "allowed", "allowed",
        ];
        let statuses = ["completed"; 7]
            .into_iter()
            .chain(["failed"; 3])
            .collect::<Vec<_>>();
        let s = monitoring_summary(&risks, &actions, &statuses);
        assert_eq!((s.scanned, s.flagged, s.blocked, s.failed), (10, 1, 2, 3));
        assert_eq!(
            s.by_risk.iter().map(|c| c.count).collect::<Vec<_>>(),
            vec![0, 5, 0, 2]
        );
        let empty = monitoring_summary(&[], &[], &[]);
        assert_eq!(
            (empty.scanned, empty.flagged, empty.blocked, empty.failed),
            (0, 0, 0, 0)
        );
    }

    #[test]
    fn counts_runs_completions_failures_and_the_runs_still_going() {
        let mut statuses = vec!["completed"; 6];
        statuses.extend([
            "failed",
            "failed",
            "running",
            "waiting-reply",
            "waiting-reply",
            "waiting-delay",
            "cancelled",
        ]);
        let s = automation_summary(&statuses, &["email"; 13], 3, 5);
        assert_eq!(
            (
                s.runs,
                s.completed,
                s.failed,
                s.in_progress,
                s.active_flows,
                s.total_flows
            ),
            (13, 6, 2, 4, 3, 5)
        );
        assert_eq!(
            s.by_channel,
            vec![
                Count {
                    key: "whatsapp".into(),
                    count: 0
                },
                Count {
                    key: "email".into(),
                    count: 13
                }
            ]
        );
    }

    #[test]
    fn trims_a_long_reason_to_the_preview_length() {
        assert_eq!(trim_error("  timeout  "), "timeout");
        let long = trim_error(&"x".repeat(400));
        assert_eq!(long.chars().count(), ERROR_PREVIEW_CHARS);
        assert!(long.ends_with('…'));
        assert_eq!(trim_error(""), "");
    }

    #[test]
    fn prices_a_call_on_its_rate_card() {
        // 1,200 input and 300 output tokens at $0.15 / $0.60 per million.
        assert_eq!(price(1200.0, 300.0, Some((0.15, 0.6))), (0.000_36, true));
        assert_eq!(
            price(1_000_000.0, 1_000_000.0, Some((3.0, 15.0))),
            (18.0, true)
        );
        assert_eq!(price(500.0, 500.0, None), (0.0, false));
        assert_eq!(price(0.0, 0.0, Some((3.0, 15.0))), (0.0, true));
    }

    #[test]
    fn estimates_tokens() {
        assert_eq!(estimate_tokens(""), 0);
        assert_eq!(estimate_tokens("   \n  "), 0);
        assert!(estimate_tokens("hi") >= 1);
        assert!(
            estimate_tokens("a longer prompt body with several words") > estimate_tokens("short")
        );
    }

    fn prompt(id: &str, values: Value) -> RecordView {
        RecordView {
            id: id.into(),
            values: values.as_object().unwrap().clone(),
            created_at: String::new(),
            updated_at: "2026-12-01T00:00:00Z".into(),
            created_by: String::new(),
            updated_by: String::new(),
            version: 1,
            deleted_at: None,
            source: None,
            refs: Map::new(),
        }
    }

    #[test]
    fn summarises_the_library_and_the_usage_behind_each_prompt() {
        let prompts = [
            prompt(
                "p1",
                json!({ "title": "Pod check", "kind": "feature", "role": "system", "category": "moderation", "prompt": "Check it", "defaultPrompt": "Check it", "model": "gpt-4o" }),
            ),
            prompt(
                "p2",
                json!({ "title": "Pod check user", "kind": "feature", "role": "user", "category": "moderation", "prompt": "Edited", "defaultPrompt": "Original" }),
            ),
            prompt(
                "p3",
                json!({ "title": "Cold email", "kind": "library", "category": "sales", "prompt": "Write", "status": "approved", "model": "gpt-4o" }),
            ),
            prompt(
                "p4",
                json!({ "title": "Idea", "category": "sales", "prompt": "x", "status": "draft" }),
            ),
        ];
        let mut feature = row(json!({ "calls": 10, "failed": 1, "tokens": 500, "cost": 0.1 }));
        feature.key = "moderation.pod".into();
        feature.prompts = vec![FeaturePrompt {
            id: "p1".into(),
            title: String::new(),
            role: "system".into(),
            edited: false,
            in_library: true,
        }];
        let s = summarise_library(&prompts, &[feature, row(json!({}))], 7);
        assert_eq!(
            (
                s.feature_prompts,
                s.system_prompts,
                s.user_prompts,
                s.library_prompts,
                s.approved_library_prompts,
                s.edited_feature_prompts,
                s.features_total,
                s.features_with_prompt
            ),
            (2, 1, 1, 2, 1, 1, 2, 1)
        );
        let p1 = &s.prompts[0];
        assert_eq!(
            (
                p1.features.clone(),
                p1.calls,
                p1.failed_calls,
                p1.total_tokens,
                p1.cost_usd,
                p1.edited
            ),
            (
                vec!["moderation.pod".to_owned()],
                10,
                1,
                500.0,
                0.1,
                Some(false)
            )
        );
        assert_eq!((s.prompts[3].calls, s.prompts[3].edited), (0, None));
        assert_eq!(
            s.by_category,
            vec![
                KindCount {
                    key: "moderation".into(),
                    feature: 2,
                    library: 0
                },
                KindCount {
                    key: "sales".into(),
                    feature: 0,
                    library: 2
                }
            ]
        );
        assert_eq!(
            s.by_model[0],
            KindCount {
                key: "gpt-4o".into(),
                feature: 1,
                library: 1
            }
        );
    }

    #[test]
    fn groups_calls_dearest_first() {
        let calls = [
            Call {
                model: "a".into(),
                ..call("success", "", "2026-11-21T06:00:00Z", 1.0, 100.0)
            },
            Call {
                model: "b".into(),
                ..call("failed", "", "2026-11-21T06:00:00Z", 2.0, 300.0)
            },
            Call {
                model: "b".into(),
                ..call("skipped", "", "2026-11-21T06:00:00Z", 0.0, 0.0)
            },
        ];
        let refs: Vec<&Call> = calls.iter().collect();
        let g = group_by(&refs, 10, |c| c.model.clone());
        assert_eq!(g[0].key, "b");
        assert_eq!(
            (
                g[0].calls,
                g[0].skipped_calls,
                g[0].failed_calls,
                g[0].failure_rate
            ),
            (1, 1, 1, 100.0)
        );
        assert_eq!(group_by(&refs, 1, |c| c.model.clone()).len(), 1);
    }
}
