//! The CRM's numbers (Duncit `pages/dashboard`, `leadDashboard.compute.ts`, `leadDashboard.pipeline.ts`,
//! `leadFunnel.service.ts` and `leadFunnel.ai.ts`): the CRM home dashboard for a range, the leads dashboard and the
//! leads funnel with their filters, and the funnel's AI insight, all computed on the server. Pure: the routes read the
//! leads, this adds them up.

use crate::rules::{LeadFacts, NONE_KEY, Slice, TOP, top_slices};
use crate::stages::{self, DAY_MS, Funnel, Pipelines, Stage, Transition, average, ratio};
use portal_engine::calendar;
use portal_engine::values::{civil_from_days, is_date};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashMap, HashSet};

pub type Errors = BTreeMap<String, String>;

/// Leads one funnel reads; past it the funnel says it is partial (Duncit `MAX_FUNNEL_LEADS`).
pub const MAX_FUNNEL_LEADS: usize = 50_000;
/// Up to two months a point per day, up to two years a point per week, past that a point per month.
pub const DAY_SPAN: i64 = 62;
pub const WEEK_SPAN: i64 = 731;
/// A guard against a window that would draw thousands of points.
pub const MAX_POINTS: usize = 400;
pub const PRIORITIES: [&str; 3] = ["high", "medium", "low"];
pub const BAND_KEYS: [&str; 5] = ["B0", "B1", "B2", "B3", "B4"];
pub const UNSCORED_KEY: &str = "UNSCORED";
pub const FOLLOW_UP_KEYS: [&str; 4] = ["OVERDUE", "TODAY", "UPCOMING", "NONE"];
pub const AGE_KEYS: [&str; 4] = ["D0_7", "D8_30", "D31_90", "D90_PLUS"];
pub const RANGES: [&str; 6] = ["today", "week", "month", "year", "all", "custom"];
/// A lead without a category on the home dashboard.
pub const UNCATEGORISED: &str = "Uncategorised";
pub const INSIGHT_PRIORITIES: [&str; 3] = ["HIGH", "MEDIUM", "LOW"];
pub const MAX_ACTIONS: usize = 5;
pub const MAX_RISKS: usize = 3;
const TEXT_CAP: usize = 600;

// ---- Days in the admin's time zone ----

/// The local day (YYYY-MM-DD) of an instant, `offset` minutes ahead of UTC.
/// An owner row: display name, whether it is an old free-text owner, and total / open / won / overdue counts.
type OwnerRow = (String, bool, [usize; 4]);

pub fn local_day(ms: i64, offset: i32) -> String {
    civil_from_days((ms + i64::from(offset) * 60_000).div_euclid(DAY_MS))
}

/// The instant a local day starts.
pub fn day_start_ms(day: &str, offset: i32) -> Option<i64> {
    calendar::day_number(day).map(|n| n * DAY_MS - i64::from(offset) * 60_000)
}

/// The Monday of the week `day` is in.
pub fn monday_of(day: &str) -> String {
    let back = calendar::weekday(day).map_or(0, |w| (i64::from(w) + 6) % 7);
    calendar::add_days(day, -back)
}

// ---- Filters (Duncit `leadFilter` + priority) ----

/// The filters of the leads dashboard and funnel. Every field may be left out.
#[derive(Debug, Clone, Default, Deserialize, Serialize, JsonSchema)]
#[serde(default, rename_all = "camelCase")]
pub struct LeadFilter {
    /// One lead type (business, individual, partner, reseller, creator, community, other); empty for every type.
    #[serde(rename = "type")]
    pub lead_type: String,
    /// Leads created on or after this day (YYYY-MM-DD, in the admin's time zone).
    pub from: String,
    /// Leads created on or before this day.
    pub to: String,
    /// One lead source (website, referral, social, …).
    pub source: String,
    /// One city (any letter case).
    pub city: String,
    /// One assignee's email.
    pub assignee: String,
    /// high, medium or low (the leads dashboard only).
    pub priority: String,
    /// Minutes the admin's clock is ahead of UTC (330 for India); the engine's default when left out.
    pub utc_offset: Option<i32>,
}

/// The creation window a filter picks: `[from, to)` in milliseconds.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Window {
    pub from: Option<i64>,
    pub to: Option<i64>,
}

impl Window {
    pub fn holds(&self, ms: i64) -> bool {
        self.from.is_none_or(|f| ms >= f) && self.to.is_none_or(|t| ms < t)
    }
}

impl LeadFilter {
    pub fn offset(&self) -> i32 {
        self.utc_offset.unwrap_or(portal_engine::ai::DEFAULT_OFFSET)
    }

    /// The checked window, or the fields that are wrong (Duncit's messages).
    pub fn window(&self) -> Result<Window, Errors> {
        let mut e = Errors::new();
        let offset = self.offset();
        if !(-720..=840).contains(&offset) {
            e.insert(
                "utcOffset".into(),
                "utcOffset must be between -720 and 840 minutes.".into(),
            );
        }
        let day = |field: &str, value: &str, e: &mut Errors| -> Option<String> {
            let v = value.trim();
            if v.is_empty() {
                return None;
            }
            if is_date(v) {
                Some(v.to_owned())
            } else {
                e.insert(
                    field.into(),
                    format!("{field} must be a day written yyyy-MM-dd."),
                );
                None
            }
        };
        let from = day("from", &self.from, &mut e);
        let to = day("to", &self.to, &mut e);
        if let (Some(f), Some(t)) = (&from, &to)
            && f > t
        {
            e.insert("from".into(), "from must be on or before to.".into());
        }
        let p = self.priority.trim();
        if !p.is_empty() && !PRIORITIES.contains(&p.to_lowercase().as_str()) {
            e.insert(
                "priority".into(),
                "priority must be one of high, medium, low.".into(),
            );
        }
        if !e.is_empty() {
            return Err(e);
        }
        Ok(Window {
            from: from.and_then(|d| day_start_ms(&d, offset)),
            to: to.and_then(|d| day_start_ms(&calendar::add_days(&d, 1), offset)),
        })
    }

    /// Whether the lead passes every filter but the dates.
    pub fn picks(&self, l: &LeadFacts) -> bool {
        let same = |want: &str, got: &str| want.trim().is_empty() || want.trim() == got;
        same(&self.lead_type, &l.lead_type)
            && same(&self.source, &l.source)
            && (self.assignee.trim().is_empty()
                || self.assignee.trim().eq_ignore_ascii_case(&l.assignee))
            && (self.city.trim().is_empty()
                || self.city.trim().to_lowercase() == l.city.trim().to_lowercase())
            && (self.priority.trim().is_empty()
                || self.priority.trim().eq_ignore_ascii_case(&l.priority))
    }

    /// WhatsApp leads carry no owner, source or priority, so a filter on one of them (or on a type) hides the block.
    pub fn counts_whatsapp(&self) -> bool {
        [
            &self.lead_type,
            &self.assignee,
            &self.source,
            &self.priority,
        ]
        .iter()
        .all(|v| v.trim().is_empty())
    }

    /// "Business leads · created 2026-11-01 to 2026-11-30 · source website" (the AI's scope line).
    pub fn scope_line(&self, type_label: Option<&str>) -> String {
        let mut parts =
            vec![type_label.map_or_else(|| "All lead types".to_owned(), |l| format!("{l} leads"))];
        if !self.from.trim().is_empty() || !self.to.trim().is_empty() {
            let f = if self.from.trim().is_empty() {
                "any time"
            } else {
                self.from.trim()
            };
            let t = if self.to.trim().is_empty() {
                "today"
            } else {
                self.to.trim()
            };
            parts.push(format!("created {f} to {t}"));
        }
        if !self.source.trim().is_empty() {
            parts.push(format!("source {}", self.source.trim()));
        }
        if !self.city.trim().is_empty() {
            parts.push(format!("city {}", self.city.trim()));
        }
        if !self.assignee.trim().is_empty() {
            parts.push("one assignee".into());
        }
        parts.join(" · ")
    }
}

fn outcome_of<'a>(stages: &'a [Stage], key: &str) -> &'a str {
    stages
        .iter()
        .find(|s| s.key == key)
        .map_or("open", |s| s.outcome.as_str())
}

// ---- CRM home dashboard (Duncit `pages/dashboard`, `@duncit/utils` crm-dashboard) ----

/// The window a home range covers, ending now: calendar today (from midnight, not the last 24 hours), this week
/// from Monday, this month, this year, all time, or whole custom days (the last one included).
pub fn range_window(
    range: &str,
    from: &str,
    to: &str,
    now_ms: i64,
    offset: i32,
) -> Result<Window, Errors> {
    let today = local_day(now_ms, offset);
    let start = |day: &str| day_start_ms(day, offset);
    let w = match range {
        "today" => Window {
            from: start(&today),
            to: None,
        },
        "week" => Window {
            from: start(&monday_of(&today)),
            to: None,
        },
        "month" => Window {
            from: start(&format!("{}01", &today[..8])),
            to: None,
        },
        "year" => Window {
            from: start(&format!("{}-01-01", &today[..4])),
            to: None,
        },
        "all" | "" => Window::default(),
        "custom" => {
            let f = LeadFilter {
                from: from.into(),
                to: to.into(),
                utc_offset: Some(offset),
                ..LeadFilter::default()
            };
            return f.window();
        }
        _ => {
            let mut e = Errors::new();
            e.insert(
                "range".into(),
                format!("range must be one of {}.", RANGES.join(", ")),
            );
            return Err(e);
        }
    };
    Ok(w)
}

/// Counts per lead type, as `[{ leadType, count }]` in the types' order.
fn by_type(types: &[(String, String)], leads: &[&LeadFacts]) -> Vec<Value> {
    types
        .iter()
        .map(|(v, _)| json!({ "leadType": v, "count": leads.iter().filter(|l| &l.lead_type == v).count() }))
        .collect()
}

/// The home dashboard: KPI cards (a count per lead type, total, won rate in whole percent, services offered), leads
/// per stage and type, priorities, categories and the most common services.
#[allow(clippy::cast_precision_loss)]
pub fn home(leads: &[&LeadFacts], stage_list: &[Stage], types: &[(String, String)]) -> Value {
    let total = leads.len();
    let won = leads
        .iter()
        .filter(|l| outcome_of(stage_list, &l.stage) == "won")
        .count();
    let conversion = if total == 0 {
        0.0
    } else {
        (won as f64 / total as f64 * 100.0).round()
    };
    let mut stage_rows: Vec<Value> = stage_list
        .iter()
        .map(|s| {
            let mine: Vec<&LeadFacts> = leads.iter().copied().filter(|l| l.stage == s.key).collect();
            json!({ "key": s.key, "name": s.name, "tone": s.tone, "outcome": s.outcome, "total": mine.len(), "byType": by_type(types, &mine) })
        })
        .collect();
    let unstaged: Vec<&LeadFacts> = leads
        .iter()
        .copied()
        .filter(|l| !stage_list.iter().any(|s| s.key == l.stage))
        .collect();
    if !unstaged.is_empty() {
        stage_rows.push(json!({ "key": NONE_KEY, "name": "Not in a stage", "tone": "neutral", "outcome": "open", "total": unstaged.len(), "byType": by_type(types, &unstaged) }));
    }
    let priorities: Vec<Value> = PRIORITIES
        .iter()
        .map(|p| json!({ "key": p, "count": leads.iter().filter(|l| l.priority == *p).count() }))
        .collect();

    let mut categories: BTreeMap<String, (BTreeMap<String, usize>, Vec<&LeadFacts>)> =
        BTreeMap::new();
    for l in leads {
        let name = l.category.trim();
        let key = name.to_lowercase();
        let c = categories.entry(key).or_default();
        *c.0.entry(if name.is_empty() {
            UNCATEGORISED.to_owned()
        } else {
            name.to_owned()
        })
        .or_default() += 1;
        c.1.push(l);
    }
    let mut category_rows: Vec<(String, Vec<&LeadFacts>)> = categories
        .into_values()
        .map(|(spellings, mine)| {
            let mut ranked: Vec<(String, usize)> = spellings.into_iter().collect();
            ranked.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
            (ranked[0].0.clone(), mine)
        })
        .collect();
    category_rows.sort_by(|a, b| b.1.len().cmp(&a.1.len()).then_with(|| a.0.cmp(&b.0)));

    let mut tally: BTreeMap<String, usize> = BTreeMap::new();
    let (mut rows, mut with_services) = (0usize, 0usize);
    for l in leads {
        if !l.services.is_empty() {
            with_services += 1;
        }
        for s in &l.services {
            *tally.entry(s.clone()).or_default() += 1;
            rows += 1;
        }
    }
    let mut services: Vec<(String, usize)> = tally.into_iter().collect();
    services.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));

    json!({
        "totals": {
            "total": total,
            "byType": types.iter().map(|(v, label)| json!({ "leadType": v, "label": label, "count": leads.iter().filter(|l| &l.lead_type == v).count() })).collect::<Vec<_>>(),
            "won": won,
            "conversionRate": conversion,
            "uniqueServices": services.len(),
            "totalServiceRows": rows,
            "leadsWithServices": with_services,
        },
        "stages": stage_rows,
        "priorities": priorities,
        "categories": category_rows.into_iter().map(|(label, mine)| json!({ "label": label, "total": mine.len(), "byType": by_type(types, &mine) })).collect::<Vec<_>>(),
        "services": services.into_iter().map(|(label, count)| json!({ "label": label, "count": count })).collect::<Vec<_>>(),
    })
}

// ---- Leads dashboard (Duncit `leadDashboard`) ----

/// DAY up to 62 days, WEEK up to 731, else MONTH.
pub fn bucket_for(from_ms: i64, to_ms: i64) -> &'static str {
    let span = (to_ms - from_ms) / DAY_MS;
    if span <= DAY_SPAN {
        "DAY"
    } else if span <= WEEK_SPAN {
        "WEEK"
    } else {
        "MONTH"
    }
}

/// The first day of the period `day` falls in.
pub fn period_of(day: &str, bucket: &str) -> String {
    match bucket {
        "WEEK" => monday_of(day),
        "MONTH" => format!("{}01", day.get(..8).unwrap_or(day)),
        _ => day.to_owned(),
    }
}

/// Every period from `from` to `to` (both days included), each named by its first day; at most 400.
pub fn period_keys(from: &str, to: &str, bucket: &str) -> Vec<String> {
    let mut keys = Vec::new();
    let mut at = period_of(from, bucket);
    while at.as_str() <= to && keys.len() < MAX_POINTS && is_date(&at) {
        keys.push(at.clone());
        at = match bucket {
            "WEEK" => calendar::add_days(&at, 7),
            "MONTH" => calendar::first_day_of(&calendar::shift_month(&at[..7], 1)),
            _ => calendar::add_days(&at, 1),
        };
    }
    keys
}

fn fixed(keys: &[&str], count: impl Fn(&str) -> usize) -> Vec<Slice> {
    keys.iter()
        .map(|k| Slice {
            key: (*k).to_owned(),
            count: count(k),
        })
        .collect()
}

/// High, Medium, Low, then any other stored value, then leads with none.
pub fn priority_slices(leads: &[&LeadFacts]) -> Vec<Slice> {
    let mut out = fixed(&PRIORITIES, |p| {
        leads.iter().filter(|l| l.priority == p).count()
    });
    let extra: BTreeMap<&str, usize> = leads
        .iter()
        .filter(|l| !l.priority.is_empty() && !PRIORITIES.contains(&l.priority.as_str()))
        .fold(BTreeMap::new(), |mut m, l| {
            *m.entry(l.priority.as_str()).or_default() += 1;
            m
        });
    out.extend(extra.into_iter().map(|(k, c)| Slice {
        key: k.to_owned(),
        count: c,
    }));
    let blank = leads.iter().filter(|l| l.priority.is_empty()).count();
    if blank > 0 {
        out.push(Slice {
            key: NONE_KEY.into(),
            count: blank,
        });
    }
    out
}

/// What the leads dashboard reads besides the leads.
pub struct DashboardCtx<'a> {
    pub stages: &'a [Stage],
    pub types: &'a [(String, String)],
    /// Assignee email → name (staff directory).
    pub names: &'a HashMap<String, String>,
    pub now_ms: i64,
    pub offset: i32,
    pub window: Window,
    /// The WhatsApp block (None when a type, assignee, source or priority filter is set): the leads who replied to a
    /// broadcast.
    pub replied: Option<&'a HashSet<String>>,
}

/// The leads dashboard over the filtered leads (Duncit `leadDashboard.service.dashboard`).
#[allow(clippy::too_many_lines)]
pub fn leads_dashboard(leads: &[&LeadFacts], ctx: &DashboardCtx<'_>) -> Value {
    let stage_list = ctx.stages;
    let outcome = |l: &LeadFacts| outcome_of(stage_list, &l.stage);
    let today = local_day(ctx.now_ms, ctx.offset);
    let open: Vec<&LeadFacts> = leads
        .iter()
        .copied()
        .filter(|l| outcome(l) == "open")
        .collect();
    let won = leads.iter().filter(|l| outcome(l) == "won").count();
    let lost = leads.iter().filter(|l| outcome(l) == "lost").count();
    let overdue = |l: &LeadFacts| {
        l.next_follow_up
            .as_deref()
            .is_some_and(|d| d < today.as_str())
    };
    let scores: Vec<f64> = leads.iter().filter_map(|l| l.score).collect();

    // Trend: from the filter's first day (or the oldest lead) to its last day (or today).
    let to_ms = ctx.window.to.map_or(ctx.now_ms, |t| t - 1);
    let from_ms = ctx
        .window
        .from
        .or_else(|| leads.iter().map(|l| l.created_ms).min())
        .unwrap_or(to_ms)
        .min(to_ms);
    let bucket = bucket_for(from_ms, to_ms);
    let periods = period_keys(
        &local_day(from_ms, ctx.offset),
        &local_day(to_ms, ctx.offset),
        bucket,
    );
    let mut per: HashMap<String, (BTreeMap<String, usize>, usize)> = HashMap::new();
    for l in leads {
        let p = period_of(&local_day(l.created_ms, ctx.offset), bucket);
        let e = per.entry(p).or_default();
        *e.0.entry(l.lead_type.clone()).or_default() += 1;
        e.1 += usize::from(outcome(l) == "won");
    }
    let trend: Vec<Value> = periods
        .iter()
        .map(|p| {
            let row = per.get(p);
            let counts = ctx.types.iter().map(|(v, _)| json!({ "leadType": v, "count": row.and_then(|r| r.0.get(v)).copied().unwrap_or(0) })).collect::<Vec<_>>();
            let total: usize = row.map_or(0, |r| r.0.values().sum());
            json!({ "period": p, "total": total, "won": row.map_or(0, |r| r.1), "byType": counts })
        })
        .collect();

    let mut stage_rows: Vec<Value> = stage_list
        .iter()
        .map(|s| json!({ "key": s.key, "name": s.name, "tone": s.tone, "outcome": s.outcome, "count": leads.iter().filter(|l| l.stage == s.key).count() }))
        .collect();
    let mut unstaged: BTreeMap<String, usize> = BTreeMap::new();
    for l in leads
        .iter()
        .filter(|l| !stage_list.iter().any(|s| s.key == l.stage))
    {
        *unstaged
            .entry(if l.stage.is_empty() {
                NONE_KEY.to_owned()
            } else {
                l.stage.clone()
            })
            .or_default() += 1;
    }
    let mut unstaged: Vec<(String, usize)> = unstaged.into_iter().collect();
    unstaged.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    for (key, count) in unstaged {
        stage_rows.push(json!({ "key": key, "name": key, "tone": "neutral", "outcome": "open", "count": count }));
    }

    let mut bands = [0usize; 5];
    for s in &scores {
        #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
        let i = ((s.max(0.0) / 20.0).floor() as usize).min(4);
        bands[i] += 1;
    }
    let mut quality_bands: Vec<Slice> = BAND_KEYS
        .iter()
        .zip(bands)
        .map(|(k, c)| Slice {
            key: (*k).into(),
            count: c,
        })
        .collect();
    quality_bands.push(Slice {
        key: UNSCORED_KEY.into(),
        count: leads.len() - scores.len(),
    });

    let follow_ups = fixed(&FOLLOW_UP_KEYS, |k| {
        open.iter()
            .filter(|l| match (k, l.next_follow_up.as_deref()) {
                ("OVERDUE", Some(d)) => d < today.as_str(),
                ("TODAY", Some(d)) => d == today,
                ("UPCOMING", Some(d)) => d > today.as_str(),
                ("NONE", None) => true,
                _ => false,
            })
            .count()
    });
    let age = |l: &LeadFacts| (ctx.now_ms - l.created_ms).max(0) / DAY_MS;
    let ages = fixed(&AGE_KEYS, |k| {
        open.iter()
            .filter(|l| {
                let d = age(l);
                match k {
                    "D0_7" => d <= 7,
                    "D8_30" => (8..=30).contains(&d),
                    "D31_90" => (31..=90).contains(&d),
                    _ => d > 90,
                }
            })
            .count()
    });

    // Owners: the assignee, or (older leads) the free-text owner they were filed under.
    let mut owners: BTreeMap<String, (String, bool, [usize; 4])> = BTreeMap::new();
    for l in leads {
        let (id, legacy) = if l.assignee.is_empty() {
            (l.owner.trim().to_owned(), true)
        } else {
            (l.assignee.to_lowercase(), false)
        };
        if id.is_empty() {
            continue;
        }
        let name = if legacy {
            id.clone()
        } else {
            ctx.names
                .get(&id)
                .cloned()
                .filter(|n| !n.is_empty())
                .or_else(|| Some(l.owner.clone()).filter(|o| !o.trim().is_empty()))
                .unwrap_or_else(|| id.clone())
        };
        let o = owners.entry(id).or_insert((name, legacy, [0; 4]));
        o.2[0] += 1;
        if outcome(l) == "open" {
            o.2[1] += 1;
            o.2[3] += usize::from(overdue(l));
        }
        o.2[2] += usize::from(outcome(l) == "won");
    }
    let mut owner_rows: Vec<(String, OwnerRow)> = owners.into_iter().collect();
    owner_rows.sort_by(|a, b| {
        b.1.2[0]
            .cmp(&a.1.2[0])
            .then(b.1.2[1].cmp(&a.1.2[1]))
            .then_with(|| a.0.cmp(&b.0))
    });
    owner_rows.truncate(TOP);

    let by_type: Vec<Value> = ctx
        .types
        .iter()
        .map(|(value, label)| {
            let mine: Vec<&LeadFacts> = leads
                .iter()
                .copied()
                .filter(|l| &l.lead_type == value)
                .collect();
            let w = mine.iter().filter(|l| outcome(l) == "won").count();
            let s: Vec<f64> = mine.iter().filter_map(|l| l.score).collect();
            json!({
                "leadType": value, "label": label, "total": mine.len(),
                "open": mine.iter().filter(|l| outcome(l) == "open").count(), "won": w,
                "lost": mine.iter().filter(|l| outcome(l) == "lost").count(),
                "conversionRate": ratio(w, mine.len()),
                "avgQualityScore": average(s.iter().sum(), s.len()),
            })
        })
        .collect();

    let whatsapp = ctx.replied.map(|replied| {
        let wa: Vec<&LeadFacts> = leads.iter().copied().filter(|l| l.has_whatsapp).collect();
        json!({
            "total": wa.len(),
            "replied": wa.iter().filter(|l| replied.contains(&l.id)).count(),
            "converted": wa.iter().filter(|l| outcome(l) == "won").count(),
            "notInterested": wa.iter().filter(|l| outcome(l) == "lost").count(),
            "byStage": stage_list.iter().map(|s| json!({ "key": s.key, "name": s.name, "count": wa.iter().filter(|l| l.stage == s.key).count() })).collect::<Vec<_>>(),
        })
    });

    json!({
        "grandTotal": leads.len(),
        "whatsapp": whatsapp,
        "trendBucket": bucket,
        "totals": {
            "total": leads.len(), "open": open.len(), "won": won, "lost": lost,
            "conversionRate": ratio(won, leads.len()), "winRate": ratio(won, won + lost),
            "unassigned": open.iter().filter(|l| l.assignee.is_empty()).count(),
            "highPriority": open.iter().filter(|l| l.priority == "high").count(),
            "overdueFollowUps": open.iter().filter(|l| overdue(l)).count(),
            "scored": scores.len(),
            "qualified": leads.iter().filter(|l| l.qualification == "qualified").count(),
            "avgQualityScore": average(scores.iter().sum(), scores.len()),
        },
        "byType": by_type,
        "trend": trend,
        "stages": stage_rows,
        "priorities": priority_slices(leads),
        "sources": top_slices(leads.iter().map(|l| l.source.as_str()), false),
        "cities": top_slices(leads.iter().map(|l| l.city.trim()), true),
        "qualityBands": quality_bands,
        "followUps": follow_ups,
        "ages": ages,
        "contact": {
            "withPhone": leads.iter().filter(|l| l.has_phone).count(),
            "withEmail": leads.iter().filter(|l| l.has_email).count(),
            "withInstagram": leads.iter().filter(|l| l.has_social).count(),
            "withWebsite": leads.iter().filter(|l| l.has_website).count(),
        },
        "owners": owner_rows.into_iter().map(|(id, (name, legacy, n))| json!({ "id": id, "name": name, "legacy": legacy, "total": n[0], "open": n[1], "won": n[2], "overdue": n[3] })).collect::<Vec<_>>(),
    })
}

// ---- Leads funnel (Duncit `leadFunnel.service`) ----

fn funnel_leads(leads: &[&LeadFacts]) -> Vec<stages::FunnelLead> {
    leads
        .iter()
        .map(|l| stages::FunnelLead {
            id: l.id.clone(),
            stage: l.stage.clone(),
            created: l.created_ms,
        })
        .collect()
}

/// The funnel over the filtered leads: at most 50,000 read (newest first, then `truncated`), the funnel, one summary
/// per lead type, and when it was made. Lead types with stages of their own get their own funnel; the report is all of
/// them merged.
pub fn funnel_report(
    leads: &[&LeadFacts],
    pipelines: &Pipelines,
    history: &[Transition],
    types: &[(String, String)],
    now_ms: i64,
) -> (Funnel, Value) {
    let mut sorted: Vec<&LeadFacts> = leads.to_vec();
    sorted.sort_by(|a, b| {
        b.created_ms
            .cmp(&a.created_ms)
            .then_with(|| a.id.cmp(&b.id))
    });
    let truncated = sorted.len() > MAX_FUNNEL_LEADS;
    sorted.truncate(MAX_FUNNEL_LEADS);
    let ids: HashSet<&str> = sorted.iter().map(|l| l.id.as_str()).collect();
    let mine: Vec<Transition> = history
        .iter()
        .filter(|t| ids.contains(t.lead.as_str()))
        .cloned()
        .collect();
    let funnel_of = |list: &[Stage], pick: &dyn Fn(&LeadFacts) -> bool| {
        let leads: Vec<&LeadFacts> = sorted.iter().copied().filter(|l| pick(l)).collect();
        stages::funnel(list, &funnel_leads(&leads), &mine, now_ms)
    };
    // The report of one type is its own funnel; a pipeline nobody in the report uses stays out of it.
    let mut parts = Vec::new();
    if types.iter().any(|(t, _)| pipelines.covers(None, t))
        || sorted.iter().any(|l| pipelines.covers(None, &l.lead_type))
    {
        parts.push(funnel_of(&pipelines.shared.stages, &|l| {
            pipelines.covers(None, &l.lead_type)
        }));
    }
    for (t, p) in &pipelines.own {
        if types.iter().any(|(v, _)| v == t) || sorted.iter().any(|l| l.lead_type == *t) {
            parts.push(funnel_of(&p.stages, &|l| l.lead_type == *t));
        }
    }
    let all = stages::merge_funnels(&parts);
    let by_type: Vec<Value> = types
        .iter()
        .map(|(value, label)| {
            let f = funnel_of(pipelines.of(value), &|l| l.lead_type == *value);
            json!({
                "leadType": value, "label": label, "leads": f.totals.leads, "open": f.totals.open,
                "won": f.totals.won, "lost": f.totals.lost, "conversionRate": f.totals.conversion_rate,
                "truncated": truncated,
            })
        })
        .collect();
    let extra = json!({
        "byType": by_type,
        "truncated": truncated,
        "maxLeads": MAX_FUNNEL_LEADS,
        "generatedAt": iso(now_ms),
    });
    (all, extra)
}

pub fn iso(ms: i64) -> String {
    mongodb::bson::DateTime::from_millis(ms)
        .try_to_rfc3339_string()
        .unwrap_or_default()
}

// ---- Funnel insights (Duncit `leadFunnel.ai`) ----

/// What the model sees: the funnel's own numbers, nothing else about any lead.
pub fn funnel_context(f: &Funnel, by_type: Option<&Value>) -> String {
    let mut v = json!({
        "stages": f.stages.iter().map(|s| json!({
            "name": s.name, "phase": s.phase, "outcome": s.outcome, "in_stage_now": s.current, "reached": s.reached,
            "conversion_from_previous": s.conversion_from_previous, "drop_off": s.drop_off, "lost_from_here": s.lost_here,
            "stale": s.stale, "target_days": s.target_days, "avg_days_in_stage": s.avg_days_in_stage, "win_chance": s.probability,
        })).collect::<Vec<_>>(),
        "lost": f.lost,
        "totals": f.totals,
        "computed_bottleneck": f.bottleneck.as_ref().and_then(|k| f.stages.iter().find(|s| &s.key == k).map(|s| s.name.clone())),
    });
    if let Some(b) = by_type {
        v["by_type"] = b.clone();
    }
    v.to_string()
}

/// The model's answer (strict JSON).
#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
pub struct RawInsight {
    pub summary: String,
    pub bottleneck: Option<String>,
    #[serde(default)]
    pub actions: Vec<RawAction>,
    #[serde(default)]
    pub risks: Vec<String>,
}

#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
pub struct RawAction {
    pub title: String,
    #[serde(default)]
    pub detail: String,
    #[serde(default)]
    pub stage: Option<String>,
    /// HIGH, MEDIUM or LOW.
    #[serde(default)]
    pub priority: String,
}

fn cap(text: &str, n: usize) -> String {
    text.trim().chars().take(n).collect()
}

/// The answer kept only where it names stages that exist; None when it has no summary (refused as invalid).
pub fn parse_insight(raw: &RawInsight, f: &Funnel, now_ms: i64) -> Option<Value> {
    let names: HashSet<&str> = f
        .stages
        .iter()
        .map(|s| s.name.as_str())
        .chain(f.lost.iter().map(|s| s.name.as_str()))
        .collect();
    let stage_or_null = |v: Option<&String>| {
        v.map(|s| s.trim())
            .filter(|s| names.contains(s))
            .map(str::to_owned)
    };
    let summary = cap(&raw.summary, TEXT_CAP);
    if summary.is_empty() {
        return None;
    }
    let computed = f.bottleneck.as_ref().and_then(|k| {
        f.stages
            .iter()
            .find(|s| &s.key == k)
            .map(|s| s.name.clone())
    });
    let actions: Vec<Value> = raw
        .actions
        .iter()
        .map(|a| {
            let p = a.priority.trim().to_uppercase();
            json!({
                "title": cap(&a.title, 120),
                "detail": cap(&a.detail, TEXT_CAP),
                "stage": stage_or_null(a.stage.as_ref()),
                "priority": if INSIGHT_PRIORITIES.contains(&p.as_str()) { p } else { "MEDIUM".into() },
            })
        })
        .filter(|a| a["title"].as_str().is_some_and(|t| !t.is_empty()))
        .take(MAX_ACTIONS)
        .collect();
    Some(json!({
        "summary": summary,
        "bottleneck": stage_or_null(raw.bottleneck.as_ref()).or(computed),
        "actions": actions,
        "risks": raw.risks.iter().map(|r| cap(r, 240)).filter(|r| !r.is_empty()).take(MAX_RISKS).collect::<Vec<_>>(),
        "generatedAt": iso(now_ms),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    // 2026-12-13T06:30:00Z = 12:00 in India.
    const NOW: i64 = 1_797_143_400_000;

    fn lead(id: &str, kind: &str, stage: &str, created: &str) -> LeadFacts {
        LeadFacts {
            id: id.into(),
            lead_type: kind.into(),
            stage: stage.into(),
            created_ms: mongodb::bson::DateTime::parse_rfc3339_str(created)
                .unwrap()
                .timestamp_millis(),
            ..LeadFacts::default()
        }
    }

    fn types() -> Vec<(String, String)> {
        vec![
            ("business".into(), "Business".into()),
            ("creator".into(), "Creator".into()),
        ]
    }

    #[test]
    fn days_follow_the_admins_clock() {
        assert_eq!(local_day(NOW, 330), "2026-12-13");
        // 20:00 UTC on the 12th is already the 13th in India.
        let late = mongodb::bson::DateTime::parse_rfc3339_str("2026-12-12T20:00:00Z")
            .unwrap()
            .timestamp_millis();
        assert_eq!(local_day(late, 330), "2026-12-13");
        assert_eq!(local_day(late, 0), "2026-12-12");
        assert_eq!(monday_of("2026-12-13"), "2026-12-07");
        assert_eq!(
            day_start_ms("2026-12-13", 330).map(|m| local_day(m, 330)),
            Some("2026-12-13".into())
        );
    }

    #[test]
    fn filters_check_dates_priority_and_offset() {
        let bad = LeadFilter {
            from: "2026-12-10".into(),
            to: "2026-12-01".into(),
            priority: "urgent".into(),
            ..LeadFilter::default()
        };
        let e = bad.window().unwrap_err();
        assert_eq!(e["from"], "from must be on or before to.");
        assert_eq!(e["priority"], "priority must be one of high, medium, low.");
        let e = LeadFilter {
            to: "12/01".into(),
            utc_offset: Some(900),
            ..LeadFilter::default()
        }
        .window()
        .unwrap_err();
        assert_eq!(e["to"], "to must be a day written yyyy-MM-dd.");
        assert!(e.contains_key("utcOffset"));
        let w = LeadFilter {
            from: "2026-12-01".into(),
            to: "2026-12-01".into(),
            utc_offset: Some(0),
            ..LeadFilter::default()
        }
        .window()
        .unwrap();
        assert_eq!(
            w.to.unwrap() - w.from.unwrap(),
            DAY_MS,
            "to covers its whole day"
        );
        let f = LeadFilter {
            city: "PUNE ".into(),
            assignee: "Sam@Acme.com".into(),
            ..LeadFilter::default()
        };
        let mut l = lead("a", "business", "new", "2026-12-01T00:00:00Z");
        l.city = "pune".into();
        l.assignee = "sam@acme.com".into();
        assert!(f.picks(&l));
        assert!(!f.counts_whatsapp());
        assert!(
            LeadFilter {
                city: "Pune".into(),
                ..LeadFilter::default()
            }
            .counts_whatsapp()
        );
        assert_eq!(
            LeadFilter {
                from: "2026-11-01".into(),
                source: "website".into(),
                assignee: "a".into(),
                ..LeadFilter::default()
            }
            .scope_line(Some("Business")),
            "Business leads · created 2026-11-01 to today · source website · one assignee"
        );
    }

    #[test]
    fn home_ranges_end_now() {
        let w = range_window("today", "", "", NOW, 330).unwrap();
        assert_eq!(local_day(w.from.unwrap(), 330), "2026-12-13");
        assert_eq!(w.to, None);
        assert_eq!(
            local_day(
                range_window("week", "", "", NOW, 330)
                    .unwrap()
                    .from
                    .unwrap(),
                330
            ),
            "2026-12-07"
        );
        assert_eq!(
            local_day(
                range_window("month", "", "", NOW, 330)
                    .unwrap()
                    .from
                    .unwrap(),
                330
            ),
            "2026-12-01"
        );
        assert_eq!(
            local_day(
                range_window("year", "", "", NOW, 330)
                    .unwrap()
                    .from
                    .unwrap(),
                330
            ),
            "2026-01-01"
        );
        assert_eq!(
            range_window("all", "", "", NOW, 330).unwrap(),
            Window::default()
        );
        let c = range_window("custom", "2026-12-01", "2026-12-02", NOW, 330).unwrap();
        assert_eq!(c.to.unwrap() - c.from.unwrap(), 2 * DAY_MS);
        assert!(
            range_window("decade", "", "", NOW, 330)
                .unwrap_err()
                .contains_key("range")
        );
    }

    #[test]
    fn home_counts_types_stages_priorities_categories_and_services() {
        let stage_list = stages::defaults();
        let won_key = stage_list
            .iter()
            .find(|s| s.outcome == "won")
            .unwrap()
            .key
            .clone();
        let mut a = lead("a", "business", "new", "2026-12-01T00:00:00Z");
        a.priority = "high".into();
        a.category = "Cafe".into();
        a.services = vec!["Catering".into(), "Other".into()];
        let mut b = lead("b", "creator", &won_key, "2026-12-02T00:00:00Z");
        b.category = "cafe".into();
        b.services = vec!["Catering".into()];
        let c = lead("c", "business", "gone", "2026-12-02T00:00:00Z");
        let h = home(&[&a, &b, &c], &stage_list, &types());
        assert_eq!(h["totals"]["total"], 3);
        assert_eq!(h["totals"]["byType"][0]["count"], 2);
        assert_eq!(h["totals"]["conversionRate"], 33.0);
        assert_eq!(h["totals"]["uniqueServices"], 2);
        assert_eq!(h["totals"]["leadsWithServices"], 2);
        assert_eq!(h["services"][0], json!({ "label": "Catering", "count": 2 }));
        assert_eq!(h["priorities"][0], json!({ "key": "high", "count": 1 }));
        assert_eq!(h["categories"][0]["total"], 2);
        assert_eq!(h["categories"][1]["label"], UNCATEGORISED);
        let last = h["stages"].as_array().unwrap().last().unwrap().clone();
        assert_eq!(last["name"], "Not in a stage");
        assert_eq!(
            h["stages"][0]["byType"][0],
            json!({ "leadType": "business", "count": 1 })
        );
        assert_eq!(
            home(&[], &stage_list, &types())["totals"]["conversionRate"],
            0.0
        );
    }

    #[test]
    fn buckets_and_periods() {
        assert_eq!(bucket_for(0, 62 * DAY_MS), "DAY");
        assert_eq!(bucket_for(0, 63 * DAY_MS), "WEEK");
        assert_eq!(bucket_for(0, 800 * DAY_MS), "MONTH");
        assert_eq!(
            period_keys("2026-12-11", "2026-12-13", "DAY"),
            vec!["2026-12-11", "2026-12-12", "2026-12-13"]
        );
        assert_eq!(
            period_keys("2026-12-02", "2026-12-15", "WEEK"),
            vec!["2026-11-30", "2026-12-07", "2026-12-14"]
        );
        assert_eq!(
            period_keys("2026-11-20", "2027-01-02", "MONTH"),
            vec!["2026-11-01", "2026-12-01", "2027-01-01"]
        );
        assert_eq!(
            period_keys("2000-01-01", "2026-01-01", "DAY").len(),
            MAX_POINTS
        );
    }

    #[test]
    fn the_leads_dashboard_adds_up_like_duncit() {
        let stage_list = stages::defaults();
        let won_key = stage_list
            .iter()
            .find(|s| s.outcome == "won")
            .unwrap()
            .key
            .clone();
        let lost_key = stage_list
            .iter()
            .find(|s| s.outcome == "lost")
            .unwrap()
            .key
            .clone();
        let mut a = lead("a", "business", "new", "2026-12-10T00:00:00Z");
        a.priority = "high".into();
        a.next_follow_up = Some("2026-12-01".into());
        a.score = Some(85.0);
        a.has_whatsapp = true;
        a.city = "Pune".into();
        a.assignee = "sam@acme.com".into();
        let mut b = lead("b", "creator", &won_key, "2026-12-12T00:00:00Z");
        b.score = Some(100.0);
        b.city = "pune".into();
        b.has_whatsapp = true;
        b.owner = "Old Owner".into();
        let mut c = lead("c", "business", &lost_key, "2024-08-01T00:00:00Z");
        c.priority = "urgent".into();
        let names: HashMap<String, String> = [("sam@acme.com".to_owned(), "Sam".to_owned())]
            .into_iter()
            .collect();
        let replied: HashSet<String> = ["a".to_owned()].into_iter().collect();
        let ctx = DashboardCtx {
            stages: &stage_list,
            types: &types(),
            names: &names,
            now_ms: NOW,
            offset: 330,
            window: Window::default(),
            replied: Some(&replied),
        };
        let d = leads_dashboard(&[&a, &b, &c], &ctx);
        let t = &d["totals"];
        assert_eq!(
            (
                t["total"].as_u64(),
                t["open"].as_u64(),
                t["won"].as_u64(),
                t["lost"].as_u64()
            ),
            (Some(3), Some(1), Some(1), Some(1))
        );
        assert_eq!(t["winRate"], 0.5);
        assert_eq!(t["unassigned"], 0, "only open leads count");
        assert_eq!(t["highPriority"], 1);
        assert_eq!(t["overdueFollowUps"], 1);
        assert_eq!(t["avgQualityScore"], 92.5);
        assert_eq!(
            d["trendBucket"], "MONTH",
            "2024-08-01 to 2026-12-13 is over 731 days"
        );
        assert_eq!(d["qualityBands"][4], json!({ "key": "B4", "count": 2 }));
        assert_eq!(
            d["qualityBands"][5],
            json!({ "key": "UNSCORED", "count": 1 })
        );
        assert_eq!(d["priorities"][3], json!({ "key": "urgent", "count": 1 }));
        assert_eq!(d["priorities"][4], json!({ "key": NONE_KEY, "count": 1 }));
        assert_eq!(d["cities"][0], json!({ "key": "Pune", "count": 2 }));
        assert_eq!(d["followUps"][0], json!({ "key": "OVERDUE", "count": 1 }));
        assert_eq!(d["ages"][0], json!({ "key": "D0_7", "count": 1 }));
        assert_eq!(
            d["owners"][0]["name"], "Sam",
            "a tie on leads goes to more open leads"
        );
        assert_eq!(d["owners"][1]["name"], "Old Owner");
        assert_eq!(d["owners"][1]["legacy"], true);
        assert_eq!(d["whatsapp"]["total"], 2);
        assert_eq!(d["whatsapp"]["replied"], 1);
        assert_eq!(d["whatsapp"]["converted"], 1);
        assert_eq!(d["byType"][1]["conversionRate"], 1.0);
        let trend = d["trend"].as_array().unwrap();
        assert_eq!(trend.first().unwrap()["period"], "2024-08-01");
        assert_eq!(trend.last().unwrap()["total"], 2);
        let no_wa = DashboardCtx {
            replied: None,
            ..ctx
        };
        assert!(leads_dashboard(&[&a], &no_wa)["whatsapp"].is_null());
    }

    #[test]
    fn a_type_with_its_own_stages_gets_its_own_funnel_and_the_report_merges_them() {
        let shared = stages::defaults();
        let mut own = shared.clone();
        own.retain(|s| s.key == "new" || s.key == "converted");
        let mut demo = own[0].clone();
        demo.key = "demo".into();
        demo.name = "Demo".into();
        own.insert(1, demo);
        let pipelines = Pipelines {
            shared: stages::Pipeline {
                stages: shared,
                revision: 1,
            },
            own: [(
                "creator".to_owned(),
                stages::Pipeline {
                    stages: own,
                    revision: 1,
                },
            )]
            .into(),
        };
        let a = lead("a", "business", "contacted", "2026-12-10T00:00:00Z");
        let b = lead("b", "creator", "demo", "2026-12-11T00:00:00Z");
        let (f, extra) = funnel_report(&[&a, &b], &pipelines, &[], &types(), NOW);
        assert_eq!((f.totals.leads, f.totals.unstaged), (2, 0));
        let reached = |key: &str| f.stages.iter().find(|s| s.key == key).unwrap().reached;
        assert_eq!(
            (reached("new"), reached("demo"), reached("contacted")),
            (2, 2, 1)
        );
        assert_eq!(extra["byType"][0]["leads"], 1);
        // The report of one type has only its own stages.
        let creator = vec![("creator".to_owned(), "Creator".to_owned())];
        let (f, _) = funnel_report(&[&b], &pipelines, &[], &creator, NOW);
        assert_eq!(
            f.stages.iter().map(|s| s.key.as_str()).collect::<Vec<_>>(),
            ["new", "demo", "converted"]
        );
    }

    #[test]
    fn the_funnel_caps_and_splits_by_type_and_insights_are_checked() {
        let stage_list = stages::defaults();
        let a = lead("a", "business", "new", "2026-12-10T00:00:00Z");
        let b = lead("b", "creator", "new", "2026-12-11T00:00:00Z");
        let one = Pipelines {
            shared: stages::Pipeline {
                stages: stage_list.clone(),
                revision: 0,
            },
            own: std::collections::BTreeMap::new(),
        };
        let (f, extra) = funnel_report(&[&a, &b], &one, &[], &types(), NOW);
        assert_eq!(f.totals.leads, 2);
        assert_eq!(extra["truncated"], false);
        assert_eq!(extra["byType"][1]["leads"], 1);
        let raw = RawInsight {
            summary: " Leads stall early. ".into(),
            bottleneck: Some("Nowhere".into()),
            actions: (0..7)
                .map(|i| RawAction {
                    title: format!("Do {i}"),
                    detail: "x".into(),
                    stage: Some(stage_list[0].name.clone()),
                    priority: "urgent".into(),
                })
                .collect(),
            risks: vec![
                "a".into(),
                String::new(),
                "b".into(),
                "c".into(),
                "d".into(),
            ],
        };
        let v = parse_insight(&raw, &f, NOW).unwrap();
        assert_eq!(v["summary"], "Leads stall early.");
        assert_eq!(v["actions"].as_array().unwrap().len(), MAX_ACTIONS);
        assert_eq!(v["actions"][0]["priority"], "MEDIUM");
        assert_eq!(v["actions"][0]["stage"], stage_list[0].name.as_str());
        assert_eq!(v["risks"], json!(["a", "b", "c"]));
        assert!(v["bottleneck"].is_null());
        assert!(parse_insight(&RawInsight::default(), &f, NOW).is_none());
        let ctx: Value = serde_json::from_str(&funnel_context(&f, Some(&extra["byType"]))).unwrap();
        assert!(ctx["stages"][0]["reached"].is_number());
        assert!(ctx["by_type"].is_array());
    }
}
