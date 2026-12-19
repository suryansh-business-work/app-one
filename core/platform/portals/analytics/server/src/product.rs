//! Product analytics arithmetic, free of the database so it can be checked by hand: who an event is about, screens,
//! clickstream elements, funnels, cohort retention and time spent. The routes read events and sessions for a period
//! (`store.rs`) and hand them here.

use crate::ingest::{APP_BACKGROUND, ELEMENT_CLICK, ERROR_EVENTS, FRUSTRATION_EVENTS, SCREEN_VIEW};
use crate::period::{Window, bucket_of_day, day_key, monday_of, rate};
use crate::visit::Visit;
use portal_engine::calendar::add_days;
use serde::Serialize;
use std::collections::{BTreeMap, HashMap, HashSet};

/// One stored event, as the calculations read it.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Ev {
    pub user: Option<String>,
    pub device: String,
    pub session: String,
    pub name: String,
    pub platform: String,
    pub app_version: String,
    pub screen: String,
    pub previous: String,
    pub element_id: String,
    pub element_name: String,
    pub element_type: String,
    pub duration: Option<i64>,
    pub at: i64,
}

impl Ev {
    /// An element's stable key: its id when it has one, else its label.
    pub fn element_key(&self) -> &str {
        if self.element_id.is_empty() {
            &self.element_name
        } else {
            &self.element_id
        }
    }
}

/// One session, rolled up as its events arrived.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sess {
    #[serde(rename = "sessionId")]
    pub id: String,
    #[serde(rename = "userId")]
    pub user: Option<String>,
    #[serde(rename = "deviceId")]
    pub device: String,
    pub platform: String,
    pub app_version: String,
    pub os_version: String,
    pub device_type: String,
    #[serde(skip)]
    pub started: i64,
    #[serde(skip)]
    pub ended: i64,
    /// Time the app was in front; None on sessions rolled up before it was counted (read their span instead).
    #[serde(skip)]
    pub foreground: Option<i64>,
    pub events: i64,
    pub screen_views: i64,
    pub clicks: i64,
    pub errors: i64,
    pub frustrations: i64,
    #[serde(rename = "entryScreen")]
    pub entry: String,
    #[serde(rename = "exitScreen")]
    pub exit: String,
    /// Where the visit came from and what it was made with.
    #[serde(flatten)]
    pub visit: Visit,
}

impl Sess {
    /// The session's time: its foreground time, or its span when that was never counted.
    pub fn time(&self) -> i64 {
        self.foreground.unwrap_or(self.ended - self.started).max(0)
    }
}

// ---- Identity ----

/// Who an event is about. A signed-in event names its person. A signed-out one names only its device, and the same
/// person must not count twice because they browsed before signing in: a device someone signed in on belongs to
/// them (the last one, on a shared phone). A device nobody signed in on stays a visitor of its own: `d:<device>`.
pub fn visitor_key(device: &str) -> String {
    format!("d:{device}")
}

pub fn is_visitor(actor: &str) -> bool {
    actor.starts_with("d:")
}

pub fn actor_of(user: Option<&str>, device: &str, owners: &HashMap<String, String>) -> String {
    user.map(str::to_owned)
        .or_else(|| owners.get(device).cloned())
        .unwrap_or_else(|| visitor_key(device))
}

/// device → person, from the events themselves (oldest first): a device seen signed in owns its signed-out events.
pub fn owners_from(evs: &[Ev]) -> HashMap<String, String> {
    let mut owners = HashMap::new();
    for e in evs {
        if let Some(u) = &e.user {
            owners.insert(e.device.clone(), u.clone());
        }
    }
    owners
}

pub fn actor(e: &Ev, owners: &HashMap<String, String>) -> String {
    actor_of(e.user.as_deref(), &e.device, owners)
}

/// Every person's set of active days.
pub fn actor_days(
    evs: &[Ev],
    owners: &HashMap<String, String>,
    offset: i64,
) -> HashMap<String, HashSet<String>> {
    let mut days: HashMap<String, HashSet<String>> = HashMap::new();
    for e in evs {
        days.entry(actor(e, owners))
            .or_default()
            .insert(day_key(e.at, offset));
    }
    days
}

/// A named count: a screen, an element, a platform.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Count {
    pub key: String,
    pub count: i64,
}

/// Counts largest first (ties by key), capped.
pub fn top_counts(counts: HashMap<String, i64>, limit: usize) -> Vec<Count> {
    let mut out: Vec<Count> = counts
        .into_iter()
        .map(|(key, count)| Count { key, count })
        .collect();
    out.sort_by(|a, b| b.count.cmp(&a.count).then(a.key.cmp(&b.key)));
    out.truncate(limit);
    out
}

pub fn count_by<'a>(keys: impl IntoIterator<Item = &'a str>, limit: usize) -> Vec<Count> {
    let mut counts: HashMap<String, i64> = HashMap::new();
    for k in keys {
        *counts.entry(k.to_owned()).or_default() += 1;
    }
    top_counts(counts, limit)
}

/// Per key: the total, and how many distinct people it covers (clicks are not users).
pub fn keyed_totals(
    rows: impl IntoIterator<Item = (String, String, i64)>,
) -> HashMap<String, (i64, usize)> {
    let mut counts: HashMap<String, i64> = HashMap::new();
    let mut people: HashMap<String, HashSet<String>> = HashMap::new();
    for (key, actor, n) in rows {
        *counts.entry(key.clone()).or_default() += n;
        people.entry(key).or_default().insert(actor);
    }
    counts
        .into_iter()
        .map(|(k, c)| {
            let n = people.get(&k).map_or(0, HashSet::len);
            (k, (c, n))
        })
        .collect()
}

// ---- Screens ----

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenRow {
    pub screen_name: String,
    pub views: i64,
    pub unique_users: usize,
    /// Foreground time per view; None when the screen never reported any.
    pub avg_time_ms: Option<i64>,
    pub total_time_ms: i64,
    pub entries: i64,
    pub exits: i64,
    /// The share of the screen's views that ended a session.
    pub exit_rate: f64,
    /// The share of sessions that began on the screen and saw nothing else.
    pub bounce_rate: f64,
    /// 0 to 100, how well the screen goes; None with too few views to tell.
    pub score: Option<f64>,
}

/// The fewest views an experience score is given for.
pub const SCORE_VIEWS: i64 = 20;

/// How well a screen goes: 100, less up to 30 for visits that end on it, 40 for signs of frustration (rage and dead
/// clicks; one in five views costs it all) and 30 for errors (one in ten views costs it all).
pub fn experience(views: i64, exits: i64, frustrations: i64, errors: i64) -> Option<f64> {
    if views < SCORE_VIEWS {
        return None;
    }
    let per = |n: i64, most: f64| (n as f64 / views as f64 * most).min(1.0);
    let lost = 30.0 * per(exits, 1.0) + 40.0 * per(frustrations, 5.0) + 30.0 * per(errors, 10.0);
    Some((100.0 - lost).round())
}

/// Foreground time per screen: what a screen view closed for the screen before it, and a background for the one on
/// top.
pub fn screen_time(evs: &[Ev]) -> HashMap<String, i64> {
    let mut out: HashMap<String, i64> = HashMap::new();
    for e in evs {
        let Some(d) = e.duration.filter(|d| *d > 0) else {
            continue;
        };
        let screen = match e.name.as_str() {
            SCREEN_VIEW => &e.previous,
            APP_BACKGROUND => &e.screen,
            _ => continue,
        };
        if !screen.is_empty() {
            *out.entry(screen.clone()).or_default() += d;
        }
    }
    out
}

/// Views and distinct people per screen.
pub fn screen_views(evs: &[Ev], owners: &HashMap<String, String>) -> HashMap<String, (i64, usize)> {
    keyed_totals(
        evs.iter()
            .filter(|e| e.name == SCREEN_VIEW && !e.screen.is_empty())
            .map(|e| (e.screen.clone(), actor(e, owners), 1)),
    )
}

/// One row per screen viewed in the period, most viewed first.
pub fn screen_rows(
    evs: &[Ev],
    sessions: &[Sess],
    owners: &HashMap<String, String>,
) -> Vec<ScreenRow> {
    let time = screen_time(evs);
    let mut entries: HashMap<&str, i64> = HashMap::new();
    let mut bounces: HashMap<&str, i64> = HashMap::new();
    let mut exits: HashMap<&str, i64> = HashMap::new();
    for s in sessions {
        if !s.entry.is_empty() {
            *entries.entry(&s.entry).or_default() += 1;
            if s.screen_views <= 1 {
                *bounces.entry(&s.entry).or_default() += 1;
            }
        }
        if !s.exit.is_empty() {
            *exits.entry(&s.exit).or_default() += 1;
        }
    }
    let mut trouble: HashMap<&str, (i64, i64)> = HashMap::new();
    for e in evs {
        let name = e.name.as_str();
        if FRUSTRATION_EVENTS.contains(&name) {
            trouble.entry(&e.screen).or_default().0 += 1;
        } else if ERROR_EVENTS.contains(&name) {
            trouble.entry(&e.screen).or_default().1 += 1;
        }
    }
    let mut rows: Vec<ScreenRow> = screen_views(evs, owners)
        .into_iter()
        .map(|(screen, (views, people))| {
            let total = time.get(&screen).copied().unwrap_or(0);
            let entered = entries.get(screen.as_str()).copied().unwrap_or(0);
            let exited = exits.get(screen.as_str()).copied().unwrap_or(0);
            let (frustrated, failed) = trouble.get(screen.as_str()).copied().unwrap_or_default();
            ScreenRow {
                avg_time_ms: (total > 0).then(|| (total as f64 / views as f64).round() as i64),
                total_time_ms: total,
                entries: entered,
                exits: exited,
                score: experience(views, exited, frustrated, failed),
                exit_rate: rate(exited as f64, views as f64).unwrap_or(0.0),
                bounce_rate: rate(
                    bounces.get(screen.as_str()).copied().unwrap_or(0) as f64,
                    entered as f64,
                )
                .unwrap_or(0.0),
                screen_name: screen,
                views,
                unique_users: people,
            }
        })
        .collect();
    rows.sort_by(|a, b| {
        b.views
            .cmp(&a.views)
            .then(a.screen_name.cmp(&b.screen_name))
    });
    rows
}

/// A count and its distinct people per bucket: a detail page's two lines.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CountSeries {
    pub buckets: Vec<String>,
    pub counts: Vec<i64>,
    pub people: Vec<usize>,
}

pub fn count_series<'a>(
    evs: impl IntoIterator<Item = &'a Ev>,
    owners: &HashMap<String, String>,
    w: &Window,
) -> CountSeries {
    let mut counts: HashMap<String, i64> = HashMap::new();
    let mut people: HashMap<String, HashSet<String>> = HashMap::new();
    for e in evs {
        let b = bucket_of_day(&day_key(e.at, w.offset), w.granularity);
        *counts.entry(b.clone()).or_default() += 1;
        people.entry(b).or_default().insert(actor(e, owners));
    }
    CountSeries {
        buckets: w.buckets.clone(),
        counts: w
            .buckets
            .iter()
            .map(|b| counts.get(b).copied().unwrap_or(0))
            .collect(),
        people: w
            .buckets
            .iter()
            .map(|b| people.get(b).map_or(0, HashSet::len))
            .collect(),
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenDetail {
    pub screen_name: String,
    pub views: i64,
    pub avg_time_ms: Option<i64>,
    pub series: CountSeries,
    /// Where people came from; "" is the start of a session.
    pub previous_screens: Vec<Count>,
    pub next_screens: Vec<Count>,
    pub elements: Vec<Count>,
    pub platforms: Vec<Count>,
}

pub fn screen_detail(
    name: &str,
    evs: &[Ev],
    owners: &HashMap<String, String>,
    w: &Window,
) -> ScreenDetail {
    let views: Vec<&Ev> = evs
        .iter()
        .filter(|e| e.name == SCREEN_VIEW && e.screen == name)
        .collect();
    let total = screen_time(evs).get(name).copied().unwrap_or(0);
    ScreenDetail {
        screen_name: name.to_owned(),
        views: views.len() as i64,
        avg_time_ms: (total > 0 && !views.is_empty())
            .then(|| (total as f64 / views.len() as f64).round() as i64),
        series: count_series(views.iter().copied(), owners, w),
        previous_screens: count_by(views.iter().map(|e| e.previous.as_str()), 10),
        next_screens: count_by(
            evs.iter()
                .filter(|e| e.name == SCREEN_VIEW && e.previous == name)
                .map(|e| e.screen.as_str()),
            10,
        ),
        elements: count_by(
            evs.iter()
                .filter(|e| e.name == ELEMENT_CLICK && e.screen == name)
                .map(Ev::element_key),
            10,
        ),
        platforms: count_by(views.iter().map(|e| e.platform.as_str()), 10),
    }
}

// ---- Clickstream ----

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ElementRow {
    pub key: String,
    pub element_id: String,
    pub element_name: String,
    pub element_type: String,
    pub screen_name: String,
    pub clicks: i64,
    pub unique_users: usize,
    /// Clicks beyond each person's first.
    pub repeat_clicks: i64,
    pub screen_views: i64,
    /// Clicks on the element ÷ views of the screen it sits on, in the same period.
    pub ctr: Option<f64>,
}

/// One row per (screen, element) pressed in the period, most pressed first. The same "Join" on two screens is two
/// rows.
pub fn element_rows(evs: &[Ev], owners: &HashMap<String, String>) -> Vec<ElementRow> {
    let views = screen_views(evs, owners);
    let clicks: Vec<&Ev> = evs.iter().filter(|e| e.name == ELEMENT_CLICK).collect();
    let pair = |e: &Ev| format!("{}\u{1f}{}", e.screen, e.element_key());
    let totals = keyed_totals(clicks.iter().map(|e| (pair(e), actor(e, owners), 1)));
    let mut first: HashMap<String, &Ev> = HashMap::new();
    for e in &clicks {
        first.entry(pair(e)).or_insert(e);
    }
    let mut rows: Vec<ElementRow> = totals
        .into_iter()
        .filter_map(|(p, (count, people))| {
            let e = first.get(&p)?;
            let screen_views = views.get(&e.screen).map_or(0, |v| v.0);
            Some(ElementRow {
                key: e.element_key().to_owned(),
                element_id: e.element_id.clone(),
                element_name: if e.element_name.is_empty() {
                    e.element_key().to_owned()
                } else {
                    e.element_name.clone()
                },
                element_type: e.element_type.clone(),
                screen_name: e.screen.clone(),
                clicks: count,
                unique_users: people,
                repeat_clicks: count - people as i64,
                screen_views,
                ctr: rate(count as f64, screen_views as f64),
            })
        })
        .collect();
    rows.sort_by(|a, b| b.clicks.cmp(&a.clicks).then(a.key.cmp(&b.key)));
    rows
}

/// One element opened: its clicks over time, who pressed it, and from which screens and platforms.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ElementDetail {
    pub key: String,
    pub screen_name: String,
    pub clicks: i64,
    pub unique_users: usize,
    pub series: CountSeries,
    pub people: Vec<Count>,
    /// Every screen an element by this id or label was pressed on.
    pub screens: Vec<Count>,
    pub platforms: Vec<Count>,
    pub versions: Vec<Count>,
}

pub fn element_detail(
    (key, screen): (&str, &str),
    evs: &[Ev],
    owners: &HashMap<String, String>,
    w: &Window,
) -> ElementDetail {
    let everywhere: Vec<&Ev> = evs
        .iter()
        .filter(|e| e.name == ELEMENT_CLICK && e.element_key() == key)
        .collect();
    let here: Vec<&Ev> = everywhere
        .iter()
        .copied()
        .filter(|e| e.screen == screen)
        .collect();
    let people: Vec<String> = here.iter().map(|e| actor(e, owners)).collect();
    ElementDetail {
        key: key.to_owned(),
        screen_name: screen.to_owned(),
        clicks: here.len() as i64,
        unique_users: people.iter().collect::<HashSet<_>>().len(),
        series: count_series(here.iter().copied(), owners, w),
        people: count_by(people.iter().map(String::as_str), 20),
        screens: count_by(everywhere.iter().map(|e| e.screen.as_str()), 10),
        platforms: count_by(here.iter().map(|e| e.platform.as_str()), 10),
        versions: count_by(
            here.iter()
                .map(|e| e.app_version.as_str())
                .filter(|v| !v.is_empty()),
            10,
        ),
    }
}

// ---- People ----

/// What is known of one person from their visits, newest first.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Facts {
    pub first_seen: i64,
    pub last_seen: i64,
    pub sessions: i64,
    pub events: i64,
    pub clicks: i64,
    pub errors: i64,
    pub frustrations: i64,
    pub devices: usize,
    pub platforms: Vec<Count>,
    pub systems: Vec<Count>,
    pub versions: Vec<Count>,
    pub countries: Vec<Count>,
    pub languages: Vec<Count>,
    /// How the first visit arrived.
    pub first_channel: String,
    pub first_source: String,
}

/// The operating system of a visit: the browser's, else what the app said.
pub fn system_of(s: &Sess) -> &str {
    if s.visit.os.is_empty() {
        &s.os_version
    } else {
        &s.visit.os
    }
}

fn told<'a>(values: impl Iterator<Item = &'a str>) -> Vec<Count> {
    count_by(values.filter(|v| !v.is_empty()), 5)
}

pub fn facts(sessions: &[Sess]) -> Option<Facts> {
    let first = sessions.iter().min_by_key(|s| s.started)?;
    let sum = |f: fn(&Sess) -> i64| sessions.iter().map(f).sum::<i64>();
    Some(Facts {
        first_seen: first.started,
        last_seen: sessions.iter().map(|s| s.ended).max().unwrap_or(0),
        sessions: sessions.len() as i64,
        events: sum(|s| s.events),
        clicks: sum(|s| s.clicks),
        errors: sum(|s| s.errors),
        frustrations: sum(|s| s.frustrations),
        devices: sessions
            .iter()
            .map(|s| s.device.as_str())
            .collect::<HashSet<_>>()
            .len(),
        platforms: told(sessions.iter().map(|s| s.platform.as_str())),
        systems: told(sessions.iter().map(system_of)),
        versions: told(sessions.iter().map(|s| s.app_version.as_str())),
        countries: told(sessions.iter().map(|s| s.visit.country.as_str())),
        languages: told(sessions.iter().map(|s| s.visit.language.as_str())),
        first_channel: first.visit.channel.clone(),
        first_source: first.visit.source.clone(),
    })
}

// ---- Funnels ----

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Step {
    /// event, screen or element.
    pub kind: String,
    pub value: String,
}

pub const MIN_STEPS: usize = 2;
pub const MAX_STEPS: usize = 8;

/// Steps from a saved funnel's text: one per line, `event:<name>`, `screen:<name>` or `element:<key>` (a bare line is
/// an event name).
pub fn parse_steps(text: &str) -> Vec<Step> {
    text.lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .map(|l| match l.split_once(':') {
            Some((k, v)) if ["event", "screen", "element"].contains(&k.trim()) => Step {
                kind: k.trim().to_owned(),
                value: v.trim().to_owned(),
            },
            _ => Step {
                kind: "event".into(),
                value: l.to_owned(),
            },
        })
        .collect()
}

pub fn check_steps(steps: &[Step]) -> Result<(), String> {
    if !(MIN_STEPS..=MAX_STEPS).contains(&steps.len()) {
        return Err("A funnel has 2 to 8 steps.".into());
    }
    for s in steps {
        if s.value.trim().is_empty() {
            return Err("Every step needs a value.".into());
        }
        if !["event", "screen", "element"].contains(&s.kind.as_str()) {
            return Err(format!(
                "{} is not a kind of step (event, screen or element).",
                s.kind
            ));
        }
    }
    Ok(())
}

/// Does `e` count as step `s`? An element step names its key, or `<screen>|<key>`.
pub fn matches_step(e: &Ev, s: &Step) -> bool {
    match s.kind.as_str() {
        "screen" => e.name == SCREEN_VIEW && e.screen == s.value,
        "element" => {
            e.name == ELEMENT_CLICK
                && match s.value.split_once('|') {
                    Some((screen, key)) => e.screen == screen && e.element_key() == key,
                    None => e.element_key() == s.value,
                }
        }
        _ => e.name == s.value,
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FunnelStepResult {
    /// People who reached this step in order.
    pub entered: i64,
    /// % of the step before's people who reached this one; None for the first step.
    pub conversion_from_previous: Option<f64>,
    /// % of the first step's people who reached this one.
    pub conversion_from_start: Option<f64>,
    /// People who reached the step before and stopped there; 0 for the first step.
    pub dropped: i64,
    /// The typical time from the step before, ms; None for the first step or when nobody reached it.
    pub median_ms_from_previous: Option<i64>,
}

/// The middle value; the mean of the middle two (rounded) for an even list; 0 for none.
pub fn median(values: &[i64]) -> i64 {
    if values.is_empty() {
        return 0;
    }
    let mut v = values.to_vec();
    v.sort_unstable();
    let mid = v.len() / 2;
    if v.len() % 2 == 1 {
        v[mid]
    } else {
        ((v[mid - 1] + v[mid]) as f64 / 2.0).round() as i64
    }
}

/// The earliest time in an ascending list that is ≥ `after` and ≤ `until`.
pub fn first_between(times: &[i64], after: i64, until: i64) -> Option<i64> {
    for &t in times {
        if t > until {
            return None;
        }
        if t >= after {
            return Some(t);
        }
    }
    None
}

/// How far one person got: each person enters at their FIRST step-1 occurrence in `[from, to)`; each next step counts
/// at its earliest occurrence at or after the step before, no later than the window after entry. Order matters.
pub fn journey_of(steps: &[Vec<i64>], from: i64, to: i64, window_ms: i64) -> Vec<i64> {
    let Some(entry) = first_between(steps.first().map_or(&[][..], Vec::as_slice), from, to - 1)
    else {
        return Vec::new();
    };
    let mut reached = vec![entry];
    let deadline = entry + window_ms;
    for times in steps.iter().skip(1) {
        match first_between(times, *reached.last().unwrap_or(&entry), deadline) {
            Some(at) => reached.push(at),
            None => break,
        }
    }
    reached
}

pub fn compute_funnel<'a>(
    people: impl IntoIterator<Item = &'a Vec<Vec<i64>>>,
    step_count: usize,
    from: i64,
    to: i64,
    window_ms: i64,
) -> Vec<FunnelStepResult> {
    let mut entered = vec![0_i64; step_count];
    let mut gaps: Vec<Vec<i64>> = vec![Vec::new(); step_count];
    for steps in people {
        let reached = journey_of(steps, from, to, window_ms);
        for (i, at) in reached.iter().enumerate() {
            entered[i] += 1;
            if i > 0 {
                gaps[i].push(at - reached[i - 1]);
            }
        }
    }
    (0..step_count)
        .map(|i| FunnelStepResult {
            entered: entered[i],
            conversion_from_previous: if i == 0 {
                None
            } else {
                rate(entered[i] as f64, entered[i - 1] as f64)
            },
            conversion_from_start: rate(entered[i] as f64, entered[0] as f64),
            dropped: if i == 0 {
                0
            } else {
                entered[i - 1] - entered[i]
            },
            median_ms_from_previous: (i > 0 && !gaps[i].is_empty()).then(|| median(&gaps[i])),
        })
        .collect()
}

/// Per person, each step's occurrence times, ascending.
pub fn times_by_person(
    evs: &[Ev],
    steps: &[Step],
    owners: &HashMap<String, String>,
) -> HashMap<String, Vec<Vec<i64>>> {
    let mut people: HashMap<String, Vec<Vec<i64>>> = HashMap::new();
    for e in evs {
        for (i, s) in steps.iter().enumerate() {
            if matches_step(e, s) {
                people
                    .entry(actor(e, owners))
                    .or_insert_with(|| vec![Vec::new(); steps.len()])[i]
                    .push(e.at);
            }
        }
    }
    for steps in people.values_mut() {
        for t in steps.iter_mut() {
            t.sort_unstable();
        }
    }
    people
}

// ---- Retention ----

pub const DAY_OFFSETS: [i64; 5] = [1, 3, 7, 14, 30];
pub const WEEK_OFFSETS: [i64; 8] = [1, 2, 3, 4, 5, 6, 7, 8];

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CohortRow {
    pub cohort: String,
    pub size: usize,
    /// % retained per offset; None where the day or week has not come yet.
    pub retained: Vec<Option<f64>>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct RetentionTable {
    pub offsets: Vec<i64>,
    pub rows: Vec<CohortRow>,
    /// Each offset's retention over every cohort that has reached it, weighted by size.
    pub average: Vec<Option<f64>>,
}

fn came_back(days: Option<&HashSet<String>>, cohort: &str, offset: i64, weekly: bool) -> bool {
    let Some(days) = days else { return false };
    if !weekly {
        return days.contains(&add_days(cohort, offset));
    }
    let start = add_days(cohort, offset * 7);
    (0..7).any(|d| days.contains(&add_days(&start, d)))
}

/// Starters grouped into cohorts: by their start day, or by its Monday.
pub fn cohorts_of(starts: &HashMap<String, String>, weekly: bool) -> BTreeMap<String, Vec<String>> {
    let mut out: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for (actor, day) in starts {
        let c = if weekly { monday_of(day) } else { day.clone() };
        out.entry(c).or_default().push(actor.clone());
    }
    for v in out.values_mut() {
        v.sort();
    }
    out
}

/// Day cohorts use classic day-N retention: of the people who started on a day, the share active again exactly N days
/// later. Week cohorts start on a Monday; week N counts any activity in the Nth week after. A cell whose day or week
/// has not happened yet is None, not 0, which would read as "nobody came back".
pub fn compute_retention(
    starts: &HashMap<String, String>,
    activity: &HashMap<String, HashSet<String>>,
    weekly: bool,
    today: &str,
) -> RetentionTable {
    let offsets: Vec<i64> = if weekly {
        WEEK_OFFSETS.to_vec()
    } else {
        DAY_OFFSETS.to_vec()
    };
    let span = if weekly { 7 } else { 1 };
    let mut totals = vec![(0_usize, 0_usize); offsets.len()];
    let rows = cohorts_of(starts, weekly)
        .into_iter()
        .map(|(cohort, members)| {
            let retained = offsets
                .iter()
                .enumerate()
                .map(|(i, &o)| {
                    if add_days(&cohort, o * span).as_str() > today {
                        return None;
                    }
                    let kept = members
                        .iter()
                        .filter(|a| came_back(activity.get(*a), &cohort, o, weekly))
                        .count();
                    totals[i].0 += kept;
                    totals[i].1 += members.len();
                    rate(kept as f64, members.len() as f64)
                })
                .collect();
            CohortRow {
                size: members.len(),
                cohort,
                retained,
            }
        })
        .collect();
    RetentionTable {
        offsets,
        rows,
        average: totals
            .iter()
            .map(|(k, s)| rate(*k as f64, *s as f64))
            .collect(),
    }
}

/// First-seen starters: people whose first active day falls in `[from_day, to_day]`.
pub fn first_seen(
    activity: &HashMap<String, HashSet<String>>,
    from_day: &str,
    to_day: &str,
) -> HashMap<String, String> {
    activity
        .iter()
        .filter_map(|(a, days)| {
            let first = days.iter().min()?;
            (first.as_str() >= from_day && first.as_str() <= to_day)
                .then(|| (a.clone(), first.clone()))
        })
        .collect()
}

// ---- Time spent ----

/// One person's time on one calendar day, on one platform.
#[derive(Debug, Clone, PartialEq)]
pub struct DayRow {
    pub day: String,
    pub platform: String,
    pub ms: i64,
    pub sessions: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimeShare {
    pub key: String,
    pub time_ms: i64,
}

/// `total ÷ count`, rounded to the millisecond; None when there is nothing to divide by.
pub fn average_of(total: i64, count: i64) -> Option<i64> {
    (count > 0).then(|| (total as f64 / count as f64).round() as i64)
}

/// The first day of the month `offset` months from the month of `day`.
pub fn shift_month(day: &str, offset: i64) -> String {
    let y: i64 = day[..4].parse().unwrap_or(1970);
    let m: i64 = day[5..7].parse().unwrap_or(1);
    let total = y * 12 + (m - 1) + offset;
    format!(
        "{:04}-{:02}-01",
        total.div_euclid(12),
        total.rem_euclid(12) + 1
    )
}

pub fn days_ending_on(last: &str, count: i64) -> Vec<String> {
    (0..count).map(|i| add_days(last, i - count + 1)).collect()
}

pub fn months_ending_on(last: &str, count: i64) -> Vec<String> {
    (0..count)
        .map(|i| shift_month(last, i - count + 1))
        .collect()
}

/// Time per platform, largest first; platforms with no time left out.
pub fn platform_shares<'a>(rows: impl IntoIterator<Item = (&'a str, i64)>) -> Vec<TimeShare> {
    let mut totals: HashMap<String, i64> = HashMap::new();
    for (p, ms) in rows {
        *totals.entry(p.to_owned()).or_default() += ms;
    }
    let mut out: Vec<TimeShare> = totals
        .into_iter()
        .filter(|(_, ms)| *ms > 0)
        .map(|(key, time_ms)| TimeShare { key, time_ms })
        .collect();
    out.sort_by(|a, b| b.time_ms.cmp(&a.time_ms).then(a.key.cmp(&b.key)));
    out
}

pub const DAILY_DAYS: i64 = 30;
pub const MONTHLY_MONTHS: i64 = 12;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimeDay {
    pub date: String,
    pub time_ms: i64,
    pub sessions: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimeMonth {
    pub month: String,
    pub time_ms: i64,
    pub sessions: i64,
    pub active_days: i64,
}

/// One person's time in the app: today, the last 7 and 30 days, this month, lifetime, and daily and monthly bars.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemberAppTime {
    pub today_ms: i64,
    pub last7_days_ms: i64,
    pub last30_days_ms: i64,
    pub this_month_ms: i64,
    pub lifetime_ms: i64,
    pub lifetime_sessions: i64,
    pub lifetime_active_days: i64,
    pub active_days30: i64,
    pub avg_per_active_day_ms: Option<i64>,
    pub avg_session_ms: Option<i64>,
    pub avg_per_active_day_lifetime_ms: Option<i64>,
    pub avg_per_active_month_ms: Option<i64>,
    pub first_day: Option<String>,
    pub daily: Vec<TimeDay>,
    pub monthly: Vec<TimeMonth>,
    pub platforms: Vec<TimeShare>,
}

fn totals_by_day(rows: &[DayRow]) -> BTreeMap<String, (i64, i64)> {
    let mut days: BTreeMap<String, (i64, i64)> = BTreeMap::new();
    for r in rows {
        let d = days.entry(r.day.clone()).or_default();
        d.0 += r.ms;
        d.1 += r.sessions;
    }
    days
}

/// Sums of the days from `from` to `to`, both included: time, sessions and active days (a day is there only because a
/// session began on it).
fn since(days: &BTreeMap<String, (i64, i64)>, from: &str, to: &str) -> (i64, i64, i64) {
    days.iter()
        .filter(|(d, _)| d.as_str() >= from && d.as_str() <= to)
        .fold((0, 0, 0), |acc, (_, (ms, s))| {
            (acc.0 + ms, acc.1 + s, acc.2 + 1)
        })
}

/// A person's card from their per-day rows; `today` is the current calendar day.
pub fn member_app_time(rows: &[DayRow], today: &str) -> MemberAppTime {
    let days = totals_by_day(rows);
    let all = since(&days, "", today);
    let last30 = since(&days, &add_days(today, 1 - DAILY_DAYS), today);
    let monthly: Vec<TimeMonth> = months_ending_on(today, MONTHLY_MONTHS)
        .into_iter()
        .map(|month| {
            let own: Vec<&(i64, i64)> = days
                .iter()
                .filter(|(d, _)| d.starts_with(&month[..7]))
                .map(|(_, v)| v)
                .collect();
            TimeMonth {
                time_ms: own.iter().map(|v| v.0).sum(),
                sessions: own.iter().map(|v| v.1).sum(),
                active_days: own.len() as i64,
                month,
            }
        })
        .collect();
    let active_months: Vec<&TimeMonth> = monthly.iter().filter(|m| m.active_days > 0).collect();
    MemberAppTime {
        today_ms: days.get(today).map_or(0, |v| v.0),
        last7_days_ms: since(&days, &add_days(today, -6), today).0,
        last30_days_ms: last30.0,
        this_month_ms: since(&days, &shift_month(today, 0), today).0,
        lifetime_ms: all.0,
        lifetime_sessions: all.1,
        lifetime_active_days: all.2,
        active_days30: last30.2,
        avg_per_active_day_ms: average_of(last30.0, last30.2),
        avg_session_ms: average_of(last30.0, last30.1),
        avg_per_active_day_lifetime_ms: average_of(all.0, all.2),
        avg_per_active_month_ms: average_of(
            active_months.iter().map(|m| m.time_ms).sum(),
            active_months.len() as i64,
        ),
        first_day: days.keys().next().cloned(),
        daily: days_ending_on(today, DAILY_DAYS)
            .into_iter()
            .map(|date| {
                let v = days.get(&date).copied().unwrap_or_default();
                TimeDay {
                    date,
                    time_ms: v.0,
                    sessions: v.1,
                }
            })
            .collect(),
        monthly,
        platforms: platform_shares(rows.iter().map(|r| (r.platform.as_str(), r.ms))),
    }
}

/// The band with no upper bound: a day of an hour or more.
pub const OPEN_BAND_KEY: &str = "over-60m";
/// How long people spent on a day they used the app: bands with their upper bounds (ms).
pub const DAILY_BANDS: [(&str, i64); 6] = [
    ("under-1m", 60_000),
    ("1m-5m", 5 * 60_000),
    ("5m-15m", 15 * 60_000),
    ("15m-30m", 30 * 60_000),
    ("30m-60m", 60 * 60_000),
    (OPEN_BAND_KEY, i64::MAX),
];

pub fn band_of(ms: i64) -> &'static str {
    DAILY_BANDS
        .iter()
        .find(|(_, below)| ms < *below)
        .map_or(OPEN_BAND_KEY, |(k, _)| k)
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimeSpent {
    pub total_time_ms: i64,
    pub sessions: i64,
    pub active_users: i64,
    pub active_user_days: i64,
    pub avg_per_user_ms: Option<i64>,
    pub avg_daily_per_user_ms: Option<i64>,
    pub avg_monthly_per_user_ms: Option<i64>,
    pub avg_session_ms: Option<i64>,
    pub avg_days_active: Option<f64>,
    pub buckets: Vec<String>,
    pub total_series: Vec<i64>,
    pub avg_daily_series: Vec<i64>,
    pub daily_bands: Vec<Count>,
    pub platforms: Vec<TimeShare>,
    pub users: Vec<TimeSpentUser>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimeSpentUser {
    pub actor: String,
    pub total_time_ms: i64,
    pub active_days: i64,
    pub sessions: i64,
    pub avg_daily_ms: Option<i64>,
    /// Over the months the person was there in.
    pub avg_monthly_ms: Option<i64>,
    pub avg_session_ms: Option<i64>,
    pub last_seen_at: i64,
}

/// Time spent over every person: sessions count on the calendar day they began.
pub fn time_spent(sessions: &[Sess], owners: &HashMap<String, String>, w: &Window) -> TimeSpent {
    // (actor, day) → (ms, sessions)
    let mut per: HashMap<(String, String), (i64, i64)> = HashMap::new();
    let mut last_seen: HashMap<String, i64> = HashMap::new();
    let mut months: HashSet<(String, String)> = HashSet::new();
    let mut platforms: Vec<(&str, i64)> = Vec::new();
    for s in sessions {
        let a = actor_of(s.user.as_deref(), &s.device, owners);
        let day = day_key(s.started, w.offset);
        months.insert((a.clone(), day[..7].to_owned()));
        let v = per.entry((a.clone(), day)).or_default();
        v.0 += s.time();
        v.1 += 1;
        let seen = last_seen.entry(a).or_default();
        *seen = (*seen).max(s.ended);
        platforms.push((s.platform.as_str(), s.time()));
    }
    let total: i64 = per.values().map(|v| v.0).sum();
    let count = sessions.len() as i64;
    let mut by_bucket: HashMap<String, (i64, i64)> = HashMap::new();
    let mut bands: HashMap<String, i64> = HashMap::new();
    let mut users: HashMap<String, (i64, i64, i64)> = HashMap::new();
    for ((a, day), (ms, n)) in &per {
        let b = by_bucket
            .entry(bucket_of_day(day, w.granularity))
            .or_default();
        b.0 += ms;
        b.1 += 1;
        *bands.entry(band_of(*ms).to_owned()).or_default() += 1;
        let u = users.entry(a.clone()).or_default();
        u.0 += ms;
        u.1 += 1;
        u.2 += n;
    }
    let user_days = per.len() as i64;
    let active = users.len() as i64;
    let mut own_months: HashMap<&str, i64> = HashMap::new();
    for (a, _) in &months {
        *own_months.entry(a).or_default() += 1;
    }
    let mut users: Vec<TimeSpentUser> = users
        .into_iter()
        .map(|(actor, (ms, days, n))| TimeSpentUser {
            last_seen_at: last_seen.get(&actor).copied().unwrap_or(0),
            avg_monthly_ms: average_of(ms, own_months.get(actor.as_str()).copied().unwrap_or(0)),
            actor,
            total_time_ms: ms,
            active_days: days,
            sessions: n,
            avg_daily_ms: average_of(ms, days),
            avg_session_ms: average_of(ms, n),
        })
        .collect();
    users.sort_by(|a, b| {
        b.total_time_ms
            .cmp(&a.total_time_ms)
            .then(a.actor.cmp(&b.actor))
    });
    TimeSpent {
        total_time_ms: total,
        sessions: count,
        active_users: active,
        active_user_days: user_days,
        avg_per_user_ms: average_of(total, active),
        avg_daily_per_user_ms: average_of(total, user_days),
        avg_monthly_per_user_ms: average_of(total, months.len() as i64),
        avg_session_ms: average_of(total, count),
        avg_days_active: (active > 0)
            .then(|| crate::period::round1(user_days as f64 / active as f64)),
        buckets: w.buckets.clone(),
        total_series: w
            .buckets
            .iter()
            .map(|b| by_bucket.get(b).map_or(0, |v| v.0))
            .collect(),
        // A bucket exists only for days someone used the app, so it always has a person-day to divide by.
        avg_daily_series: w
            .buckets
            .iter()
            .map(|b| {
                by_bucket
                    .get(b)
                    .map_or(0, |v| (v.0 as f64 / v.1 as f64).round() as i64)
            })
            .collect(),
        daily_bands: DAILY_BANDS
            .iter()
            .map(|(k, _)| Count {
                key: (*k).to_owned(),
                count: bands.get(*k).copied().unwrap_or(0),
            })
            .collect(),
        platforms: platform_shares(platforms),
        users,
    }
}

/// A person's per-day rows from their sessions.
pub fn day_rows(sessions: &[Sess], offset: i64) -> Vec<DayRow> {
    sessions
        .iter()
        .map(|s| DayRow {
            day: day_key(s.started, offset),
            platform: s.platform.clone(),
            ms: s.time(),
            sessions: 1,
        })
        .collect()
}

// ---- Overview ----

/// The figures of one period, computed identically for the period before.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Figures {
    pub events: i64,
    pub sessions: i64,
    pub active_users: i64,
    pub signed_in_users: i64,
    pub screen_views: i64,
    pub clicks: i64,
    pub avg_session_ms: Option<i64>,
    pub bounce_rate: Option<f64>,
    pub events_per_session: Option<f64>,
    pub errors: i64,
    /// % of the sessions with a rage click, a dead click or repeated going back.
    pub frustration_rate: Option<f64>,
}

pub fn figures(evs: &[Ev], sessions: &[Sess], owners: &HashMap<String, String>) -> Figures {
    let people: HashSet<String> = evs.iter().map(|e| actor(e, owners)).collect();
    let signed = people.iter().filter(|a| !is_visitor(a)).count();
    let time: i64 = sessions.iter().map(Sess::time).sum();
    let bounced = sessions.iter().filter(|s| s.screen_views <= 1).count();
    Figures {
        events: evs.len() as i64,
        sessions: sessions.len() as i64,
        active_users: people.len() as i64,
        signed_in_users: signed as i64,
        screen_views: evs.iter().filter(|e| e.name == SCREEN_VIEW).count() as i64,
        clicks: evs.iter().filter(|e| e.name == ELEMENT_CLICK).count() as i64,
        avg_session_ms: average_of(time, sessions.len() as i64),
        bounce_rate: rate(bounced as f64, sessions.len() as f64),
        events_per_session: (!sessions.is_empty()).then(|| {
            crate::period::round1(
                sessions.iter().map(|s| s.events).sum::<i64>() as f64 / sessions.len() as f64,
            )
        }),
        errors: sessions.iter().map(|s| s.errors).sum(),
        frustration_rate: rate(
            sessions.iter().filter(|s| s.frustrations > 0).count() as f64,
            sessions.len() as f64,
        ),
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Overview {
    pub now: Figures,
    pub before: Figures,
    pub series: CountSeries,
    pub sessions_series: Vec<i64>,
    pub top_events: Vec<Count>,
    pub top_screens: Vec<Count>,
    pub platforms: Vec<Count>,
    pub versions: Vec<Count>,
    pub devices: Vec<Count>,
    pub systems: Vec<Count>,
    pub first_screens: Vec<Count>,
}

pub fn overview(
    evs: &[Ev],
    sessions: &[Sess],
    before: Figures,
    owners: &HashMap<String, String>,
    w: &Window,
) -> Overview {
    let mut per_bucket: HashMap<String, i64> = HashMap::new();
    for s in sessions {
        *per_bucket
            .entry(bucket_of_day(&day_key(s.started, w.offset), w.granularity))
            .or_default() += 1;
    }
    Overview {
        now: figures(evs, sessions, owners),
        before,
        series: count_series(evs, owners, w),
        sessions_series: w
            .buckets
            .iter()
            .map(|b| per_bucket.get(b).copied().unwrap_or(0))
            .collect(),
        top_events: count_by(evs.iter().map(|e| e.name.as_str()), 10),
        top_screens: count_by(
            evs.iter()
                .filter(|e| e.name == SCREEN_VIEW && !e.screen.is_empty())
                .map(|e| e.screen.as_str()),
            10,
        ),
        platforms: count_by(sessions.iter().map(|s| s.platform.as_str()), 10),
        versions: count_by(
            sessions
                .iter()
                .filter(|s| !s.app_version.is_empty())
                .map(|s| s.app_version.as_str()),
            10,
        ),
        devices: count_by(sessions.iter().map(|s| s.device_type.as_str()), 10),
        systems: count_by(sessions.iter().map(system_of), 10),
        first_screens: count_by(
            sessions
                .iter()
                .map(|s| s.entry.as_str())
                .filter(|s| !s.is_empty()),
            10,
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::period::{Granularity, parse_instant};

    const HOUR: i64 = 3_600_000;
    const DAY: i64 = 24 * HOUR;
    const MIN: i64 = 60_000;

    fn t(s: &str) -> i64 {
        parse_instant(s).unwrap()
    }

    fn ev(user: Option<&str>, device: &str, name: &str, f: impl FnOnce(&mut Ev)) -> Ev {
        let mut e = Ev {
            user: user.map(str::to_owned),
            device: device.into(),
            session: "s".into(),
            name: name.into(),
            at: t("2026-10-01T10:00:00Z"),
            ..Ev::default()
        };
        f(&mut e);
        e
    }

    fn window(granularity: Granularity, buckets: &[&str]) -> Window {
        Window {
            days: 1,
            from: 0,
            to: 0,
            prev_from: 0,
            prev_to: 0,
            year_before: false,
            granularity,
            offset: 0,
            buckets: buckets.iter().map(|b| (*b).to_owned()).collect(),
        }
    }

    #[test]
    fn stitches_people_across_devices() {
        let evs = vec![
            // Browsed signed out on day 1, signed in on day 2: one person, not two.
            ev(None, "phone-1", "x", |e| e.at = t("2026-10-01T10:00:00Z")),
            ev(Some("m1"), "phone-1", "x", |e| {
                e.at = t("2026-10-02T10:00:00Z")
            }),
            // Never signed in anywhere: a visitor of their own.
            ev(None, "tablet-9", "x", |e| e.at = t("2026-10-02T10:00:00Z")),
            ev(Some("m1"), "laptop-2", "x", |e| {
                e.at = t("2026-10-03T10:00:00Z")
            }),
        ];
        let owners = owners_from(&evs);
        assert_eq!(owners.get("phone-1").map(String::as_str), Some("m1"));
        assert_eq!(owners.get("laptop-2").map(String::as_str), Some("m1"));
        assert_eq!(actor_of(None, "phone-1", &owners), "m1");
        assert_eq!(actor_of(None, "tablet-9", &owners), visitor_key("tablet-9"));
        assert_eq!(actor_of(Some("m2"), "phone-1", &owners), "m2");
        assert!(is_visitor(&visitor_key("x")) && !is_visitor("m1"));
        let days = actor_days(&evs, &owners, 0);
        assert_eq!(
            days["m1"],
            HashSet::from([
                "2026-10-01".into(),
                "2026-10-02".into(),
                "2026-10-03".into()
            ])
        );
        assert_eq!(days["d:tablet-9"], HashSet::from(["2026-10-02".into()]));
        let totals = keyed_totals(vec![
            ("Join".into(), "m1".into(), 3),
            ("Join".into(), "m1".into(), 2),
            ("Join".into(), "d:tablet-9".into(), 1),
            ("Share".into(), "m1".into(), 1),
        ]);
        assert_eq!(totals["Join"], (6, 2));
        assert_eq!(totals["Share"], (1, 1));
    }

    #[test]
    fn reads_screens_time_entries_exits_and_bounces() {
        let sv = |screen: &str, prev: &str, dur: Option<i64>, user: &str| {
            ev(Some(user), user, SCREEN_VIEW, |e| {
                e.screen = screen.into();
                e.previous = prev.into();
                e.duration = dur;
            })
        };
        let evs = vec![
            sv("Home", "", None, "a"),
            sv("Pay", "Home", Some(40_000), "a"),
            ev(Some("a"), "a", APP_BACKGROUND, |e| {
                e.screen = "Pay".into();
                e.duration = Some(20_000);
            }),
            sv("Home", "", None, "b"),
            sv("Home", "", None, "b"),
        ];
        let sessions = vec![
            Sess {
                entry: "Home".into(),
                exit: "Pay".into(),
                screen_views: 2,
                ..Sess::default()
            },
            Sess {
                entry: "Home".into(),
                exit: "Home".into(),
                screen_views: 1,
                ..Sess::default()
            },
        ];
        let rows = screen_rows(&evs, &sessions, &owners_from(&evs));
        let home = &rows[0];
        assert_eq!(
            (home.screen_name.as_str(), home.views, home.unique_users),
            ("Home", 3, 2)
        );
        assert_eq!(
            (home.avg_time_ms, home.total_time_ms),
            (Some(13_333), 40_000)
        );
        assert_eq!(
            (home.entries, home.exits, home.exit_rate, home.bounce_rate),
            (2, 1, 33.3, 50.0)
        );
        let pay = &rows[1];
        assert_eq!(
            (pay.views, pay.avg_time_ms, pay.exit_rate, pay.bounce_rate),
            (1, Some(20_000), 100.0, 0.0)
        );
    }

    #[test]
    fn counts_clicks_people_repeats_and_ctr() {
        let click = |user: &str, id: &str, name: &str| {
            ev(Some(user), user, ELEMENT_CLICK, |e| {
                e.screen = "Pod".into();
                e.element_id = id.into();
                e.element_name = name.into();
            })
        };
        let evs = vec![
            ev(Some("a"), "a", SCREEN_VIEW, |e| e.screen = "Pod".into()),
            ev(Some("b"), "b", SCREEN_VIEW, |e| e.screen = "Pod".into()),
            ev(Some("c"), "c", SCREEN_VIEW, |e| e.screen = "Pod".into()),
            ev(Some("c"), "c", SCREEN_VIEW, |e| e.screen = "Pod".into()),
            click("a", "join", "Join"),
            click("a", "join", "Join"),
            click("b", "join", "Join"),
            click("b", "", "Share"),
        ];
        let rows = element_rows(&evs, &owners_from(&evs));
        assert_eq!(rows.len(), 2);
        let join = &rows[0];
        assert_eq!(
            (
                join.key.as_str(),
                join.clicks,
                join.unique_users,
                join.repeat_clicks,
                join.screen_views,
                join.ctr
            ),
            ("join", 3, 2, 1, 4, Some(75.0))
        );
        assert_eq!(
            (
                rows[1].key.as_str(),
                rows[1].element_name.as_str(),
                rows[1].ctr
            ),
            ("Share", "Share", Some(25.0))
        );
    }

    #[test]
    fn details_one_screen() {
        let w = window(Granularity::Day, &["2026-10-01", "2026-10-02"]);
        let evs = vec![
            ev(Some("a"), "a", SCREEN_VIEW, |e| {
                e.screen = "Home".into();
                e.platform = "ios".into();
            }),
            ev(Some("a"), "a", SCREEN_VIEW, |e| {
                e.screen = "Pay".into();
                e.previous = "Home".into();
                e.duration = Some(10_000);
            }),
            ev(Some("b"), "b", SCREEN_VIEW, |e| {
                e.screen = "Home".into();
                e.previous = "Pay".into();
                e.at = t("2026-10-02T09:00:00Z");
                e.platform = "web".into();
            }),
            ev(Some("a"), "a", ELEMENT_CLICK, |e| {
                e.screen = "Home".into();
                e.element_id = "buy".into();
            }),
        ];
        let d = screen_detail("Home", &evs, &owners_from(&evs), &w);
        assert_eq!((d.views, d.avg_time_ms), (2, Some(5_000)));
        assert_eq!(d.series.counts, vec![1, 1]);
        assert_eq!(d.series.people, vec![1, 1]);
        assert_eq!(
            d.previous_screens,
            vec![
                Count {
                    key: String::new(),
                    count: 1
                },
                Count {
                    key: "Pay".into(),
                    count: 1
                }
            ]
        );
        assert_eq!(
            d.next_screens,
            vec![Count {
                key: "Pay".into(),
                count: 1
            }]
        );
        assert_eq!(
            d.elements,
            vec![Count {
                key: "buy".into(),
                count: 1
            }]
        );
        assert_eq!(d.platforms.len(), 2);
    }

    // Funnels: the same cases and numbers as the console's own tests.
    const FROM: i64 = 1_790_812_800_000; // 2026-10-01T00:00:00Z
    const TO: i64 = FROM + 7 * DAY;
    fn at(hours: i64) -> i64 {
        FROM + hours * HOUR
    }

    #[test]
    fn finds_the_first_time_between_bounds() {
        assert_eq!(t("2026-10-01T00:00:00Z"), FROM);
        assert_eq!(first_between(&[5, 10, 15], 10, 20), Some(10));
        assert_eq!(first_between(&[5, 10, 15], 11, 15), Some(15));
        assert_eq!(first_between(&[5, 10], 11, 20), None);
        assert_eq!(first_between(&[25, 30], 0, 20), None);
        assert_eq!(first_between(&[], 0, 20), None);
    }

    #[test]
    fn follows_one_journey_in_order() {
        assert_eq!(
            journey_of(
                &[vec![at(1), at(5)], vec![at(2), at(6)], vec![at(3)]],
                FROM,
                TO,
                7 * DAY
            ),
            vec![at(1), at(2), at(3)]
        );
        assert_eq!(
            journey_of(
                &[vec![FROM - HOUR, at(4)], vec![at(1), at(5)]],
                FROM,
                TO,
                7 * DAY
            ),
            vec![at(4), at(5)]
        );
        assert!(journey_of(&[vec![TO + HOUR], vec![TO + 2 * HOUR]], FROM, TO, 7 * DAY).is_empty());
        assert!(journey_of(&[vec![], vec![at(1)]], FROM, TO, 7 * DAY).is_empty());
        // Paid at hour 1, viewed at hour 2: never "viewed, then paid".
        assert_eq!(
            journey_of(&[vec![at(2)], vec![at(1)]], FROM, TO, 7 * DAY),
            vec![at(2)]
        );
        assert_eq!(
            journey_of(&[vec![at(1)], vec![at(1)]], FROM, TO, DAY),
            vec![at(1), at(1)]
        );
        assert_eq!(
            journey_of(&[vec![at(0)], vec![at(10)], vec![at(30)]], FROM, TO, DAY),
            vec![at(0), at(10)]
        );
        assert_eq!(
            journey_of(&[vec![TO - HOUR], vec![TO + HOUR]], FROM, TO, DAY),
            vec![TO - HOUR, TO + HOUR]
        );
    }

    #[test]
    fn computes_a_funnel() {
        let people = vec![
            vec![vec![at(0)], vec![at(1)], vec![at(3)]],
            vec![vec![at(0)], vec![at(3)], vec![]],
            vec![vec![at(0)], vec![], vec![]],
            vec![vec![at(0)], vec![at(5)], vec![at(6)]],
        ];
        let r = compute_funnel(&people, 3, FROM, TO, 7 * DAY);
        assert_eq!(
            r.iter().map(|s| s.entered).collect::<Vec<_>>(),
            vec![4, 3, 2]
        );
        assert_eq!(
            r[0],
            FunnelStepResult {
                entered: 4,
                conversion_from_previous: None,
                conversion_from_start: Some(100.0),
                dropped: 0,
                median_ms_from_previous: None
            }
        );
        assert_eq!(
            (
                r[1].conversion_from_previous,
                r[1].conversion_from_start,
                r[1].dropped,
                r[1].median_ms_from_previous
            ),
            (Some(75.0), Some(75.0), 1, Some(3 * HOUR))
        );
        assert_eq!(
            (
                r[2].conversion_from_previous,
                r[2].conversion_from_start,
                r[2].dropped,
                r[2].median_ms_from_previous
            ),
            (Some(66.7), Some(50.0), 1, Some(HOUR + HOUR / 2))
        );
        let empty = compute_funnel(&Vec::<Vec<Vec<i64>>>::new(), 2, FROM, TO, DAY);
        assert!(empty.iter().all(|s| s.entered == 0
            && s.conversion_from_start.is_none()
            && s.median_ms_from_previous.is_none()));
    }

    #[test]
    fn reads_and_matches_steps() {
        let steps =
            parse_steps("event:sign_up\n screen: Checkout \nelement:Checkout|pay\nopened_app\n\n");
        assert_eq!(
            steps
                .iter()
                .map(|s| (s.kind.as_str(), s.value.as_str()))
                .collect::<Vec<_>>(),
            vec![
                ("event", "sign_up"),
                ("screen", "Checkout"),
                ("element", "Checkout|pay"),
                ("event", "opened_app")
            ]
        );
        assert!(check_steps(&steps).is_ok());
        assert_eq!(
            check_steps(&steps[..1]).unwrap_err(),
            "A funnel has 2 to 8 steps."
        );
        assert!(
            check_steps(&[
                Step {
                    kind: "event".into(),
                    value: " ".into()
                },
                steps[0].clone()
            ])
            .is_err()
        );
        let pay = ev(None, "d", ELEMENT_CLICK, |e| {
            e.screen = "Checkout".into();
            e.element_id = "pay".into();
        });
        assert!(matches_step(&pay, &steps[2]));
        assert!(matches_step(
            &pay,
            &Step {
                kind: "element".into(),
                value: "pay".into()
            }
        ));
        assert!(!matches_step(
            &pay,
            &Step {
                kind: "element".into(),
                value: "Home|pay".into()
            }
        ));
        let view = ev(None, "d", SCREEN_VIEW, |e| e.screen = "Checkout".into());
        assert!(matches_step(&view, &steps[1]) && !matches_step(&view, &steps[0]));
        let people = times_by_person(
            &[view.clone(), pay.clone(), view],
            &steps[1..3],
            &HashMap::new(),
        );
        assert_eq!(people["d:d"][0].len(), 2);
        assert_eq!(median(&[3, 1]), 2);
        assert_eq!(median(&[]), 0);
    }

    #[test]
    fn counts_day_and_week_retention() {
        let starts: HashMap<String, String> = [
            ("a", "2026-10-01"),
            ("b", "2026-10-01"),
            ("c", "2026-10-02"),
        ]
        .iter()
        .map(|(a, d)| ((*a).into(), (*d).into()))
        .collect();
        let set = |l: &[&str]| {
            l.iter()
                .map(|d| (*d).to_owned())
                .collect::<HashSet<String>>()
        };
        let activity: HashMap<String, HashSet<String>> = [
            ("a", set(&["2026-10-01", "2026-10-02", "2026-10-08"])),
            ("b", set(&["2026-10-01", "2026-10-03"])),
            ("c", set(&["2026-10-02", "2026-10-03", "2026-10-05"])),
        ]
        .into_iter()
        .map(|(a, d)| (a.to_owned(), d))
        .collect();
        let full = compute_retention(&starts, &activity, false, "2026-11-30");
        assert_eq!(full.offsets, vec![1, 3, 7, 14, 30]);
        assert_eq!(
            full.rows,
            vec![
                CohortRow {
                    cohort: "2026-10-01".into(),
                    size: 2,
                    retained: vec![Some(50.0), Some(0.0), Some(50.0), Some(0.0), Some(0.0)]
                },
                CohortRow {
                    cohort: "2026-10-02".into(),
                    size: 1,
                    retained: vec![Some(100.0), Some(100.0), Some(0.0), Some(0.0), Some(0.0)]
                },
            ]
        );
        let early = compute_retention(&starts, &activity, false, "2026-10-08");
        assert_eq!(
            early.rows[0].retained,
            vec![Some(50.0), Some(0.0), Some(50.0), None, None]
        );
        assert_eq!(
            early.rows[1].retained,
            vec![Some(100.0), Some(100.0), None, None, None]
        );
        assert_eq!(
            early.average,
            vec![Some(66.7), Some(33.3), Some(50.0), None, None]
        );
        let ghost = compute_retention(
            &HashMap::from([("g".into(), "2026-10-01".into())]),
            &HashMap::new(),
            false,
            "2026-12-01",
        );
        assert_eq!(ghost.rows[0].retained, vec![Some(0.0); 5]);
        let weeks: HashMap<String, String> = [("a", "2026-10-28"), ("b", "2026-10-26")]
            .iter()
            .map(|(a, d)| ((*a).into(), (*d).into()))
            .collect();
        let wact: HashMap<String, HashSet<String>> = [
            ("a", set(&["2026-10-28", "2026-11-08"])),
            ("b", set(&["2026-10-26", "2026-11-10"])),
        ]
        .into_iter()
        .map(|(a, d)| (a.to_owned(), d))
        .collect();
        let wt = compute_retention(&weeks, &wact, true, "2026-11-12");
        assert_eq!(wt.offsets, vec![1, 2, 3, 4, 5, 6, 7, 8]);
        assert_eq!(
            wt.rows,
            vec![CohortRow {
                cohort: "2026-10-26".into(),
                size: 2,
                retained: vec![Some(50.0), Some(50.0), None, None, None, None, None, None]
            }]
        );
        assert_eq!(cohorts_of(&weeks, true).len(), 1);
        let fs = first_seen(&activity, "2026-10-02", "2026-10-31");
        assert_eq!(fs, HashMap::from([("c".into(), "2026-10-02".into())]));
    }

    #[test]
    fn steps_calendar_days_and_months() {
        assert_eq!(add_days("2026-03-01", -1), "2026-02-28");
        assert_eq!(add_days("2028-03-01", -1), "2028-02-29");
        assert_eq!(shift_month("2026-01-31", -1), "2025-12-01");
        assert_eq!(shift_month("2026-12-02", 1), "2027-01-01");
        assert_eq!(
            days_ending_on("2026-12-02", 3),
            vec!["2026-11-30", "2026-12-01", "2026-12-02"]
        );
        assert_eq!(
            months_ending_on("2026-02-10", 3),
            vec!["2025-12-01", "2026-01-01", "2026-02-01"]
        );
        assert_eq!(average_of(10, 3), Some(3));
        assert_eq!(average_of(10, 0), None);
    }

    fn row(day: &str, ms: i64, sessions: i64, platform: &str) -> DayRow {
        DayRow {
            day: day.into(),
            platform: platform.into(),
            ms,
            sessions,
        }
    }

    #[test]
    fn reads_a_members_app_time() {
        let today = "2026-12-02";
        let empty = member_app_time(&[], today);
        assert_eq!(
            (
                empty.today_ms,
                empty.lifetime_ms,
                empty.avg_per_active_day_ms,
                empty.first_day.clone()
            ),
            (0, 0, None, None)
        );
        assert_eq!((empty.daily.len(), empty.monthly.len()), (30, 12));
        assert_eq!(empty.daily.last().unwrap().date, today);
        assert_eq!(empty.monthly.last().unwrap().month, "2026-12-01");
        let time = member_app_time(
            &[
                row(today, 10 * MIN, 2, "android"),
                row(today, 5 * MIN, 1, "mweb"),
                row("2026-11-26", 20 * MIN, 1, "android"),
                row("2026-11-25", 40 * MIN, 1, "android"),
                row("2026-11-02", 30 * MIN, 1, "android"),
                row("2025-12-15", 60 * MIN, 3, "android"),
            ],
            today,
        );
        assert_eq!(
            (
                time.today_ms,
                time.last7_days_ms,
                time.last30_days_ms,
                time.this_month_ms
            ),
            (15 * MIN, 35 * MIN, 75 * MIN, 15 * MIN)
        );
        assert_eq!(
            (
                time.lifetime_ms,
                time.lifetime_sessions,
                time.lifetime_active_days,
                time.active_days30
            ),
            (165 * MIN, 9, 5, 3)
        );
        assert_eq!(
            (
                time.avg_per_active_day_ms,
                time.avg_session_ms,
                time.avg_per_active_day_lifetime_ms
            ),
            (Some(25 * MIN), Some(15 * MIN), Some(33 * MIN))
        );
        assert_eq!(time.first_day.as_deref(), Some("2025-12-15"));
        assert_eq!(
            time.platforms,
            vec![
                TimeShare {
                    key: "android".into(),
                    time_ms: 160 * MIN
                },
                TimeShare {
                    key: "mweb".into(),
                    time_ms: 5 * MIN
                }
            ]
        );
        let bars = member_app_time(
            &[
                row(today, 10 * MIN, 1, "a"),
                row("2026-11-25", 40 * MIN, 1, "a"),
                row("2026-11-02", 30 * MIN, 1, "a"),
                row("2025-12-15", 60 * MIN, 1, "a"),
            ],
            today,
        );
        assert_eq!(
            bars.daily
                .iter()
                .find(|d| d.date == "2026-11-25")
                .unwrap()
                .time_ms,
            40 * MIN
        );
        assert!(!bars.daily.iter().any(|d| d.date == "2026-11-02"));
        assert_eq!(
            bars.monthly
                .iter()
                .find(|m| m.month == "2026-11-01")
                .unwrap(),
            &TimeMonth {
                month: "2026-11-01".into(),
                time_ms: 70 * MIN,
                sessions: 2,
                active_days: 2
            }
        );
        assert_eq!(
            bars.monthly[0],
            TimeMonth {
                month: "2026-01-01".into(),
                time_ms: 0,
                sessions: 0,
                active_days: 0
            }
        );
        assert_eq!(bars.avg_per_active_month_ms, Some(40 * MIN));
        let idle = member_app_time(&[row(today, 0, 1, "a")], today);
        assert_eq!(
            (idle.active_days30, idle.avg_per_active_day_ms),
            (1, Some(0))
        );
        let ahead = member_app_time(&[row("2026-12-03", 10 * MIN, 1, "a")], today);
        assert_eq!((ahead.lifetime_ms, ahead.lifetime_active_days), (0, 0));
    }

    #[test]
    fn puts_daily_time_in_bands() {
        assert_eq!(band_of(0), "under-1m");
        assert_eq!(band_of(MIN - 1), "under-1m");
        assert_eq!(band_of(MIN), "1m-5m");
        assert_eq!(band_of(15 * MIN), "15m-30m");
        assert_eq!(band_of(59 * MIN), "30m-60m");
        assert_eq!(band_of(60 * MIN), OPEN_BAND_KEY);
        assert_eq!(
            platform_shares([("ios", 5), ("web", 0), ("ios", 10), ("android", 20)]),
            vec![
                TimeShare {
                    key: "android".into(),
                    time_ms: 20
                },
                TimeShare {
                    key: "ios".into(),
                    time_ms: 15
                }
            ]
        );
    }

    fn sess(user: &str, started: &str, minutes: i64, platform: &str) -> Sess {
        let s = t(started);
        Sess {
            id: format!("{user}-{started}"),
            user: Some(user.into()),
            device: user.into(),
            platform: platform.into(),
            started: s,
            ended: s + minutes * MIN,
            foreground: Some(minutes * MIN),
            ..Sess::default()
        }
    }

    #[test]
    fn averages_time_spent_over_people_days_and_months() {
        let w = window(
            Granularity::Day,
            &["2026-11-30", "2026-12-01", "2026-12-02"],
        );
        let sessions = vec![
            sess("a", "2026-12-01T09:00:00Z", 60, "ios"),
            sess("a", "2026-12-01T18:00:00Z", 10, "ios"),
            sess("b", "2026-12-01T10:00:00Z", 20, "ios"),
            sess("a", "2026-12-02T09:00:00Z", 30, "ios"),
        ];
        let o = time_spent(&sessions, &HashMap::new(), &w);
        assert_eq!(
            (
                o.total_time_ms,
                o.sessions,
                o.active_users,
                o.active_user_days
            ),
            (120 * MIN, 4, 2, 3)
        );
        assert_eq!(
            (
                o.avg_per_user_ms,
                o.avg_daily_per_user_ms,
                o.avg_monthly_per_user_ms,
                o.avg_session_ms
            ),
            (
                Some(60 * MIN),
                Some(40 * MIN),
                Some(60 * MIN),
                Some(30 * MIN)
            )
        );
        assert_eq!(o.avg_days_active, Some(1.5));
        assert_eq!(o.total_series, vec![0, 90 * MIN, 30 * MIN]);
        assert_eq!(o.avg_daily_series, vec![0, 45 * MIN, 30 * MIN]);
        assert_eq!(
            o.daily_bands
                .iter()
                .map(|b| b.key.as_str())
                .collect::<Vec<_>>(),
            DAILY_BANDS.iter().map(|b| b.0).collect::<Vec<_>>()
        );
        assert_eq!(
            o.daily_bands
                .iter()
                .find(|b| b.key == OPEN_BAND_KEY)
                .unwrap()
                .count,
            1
        );
        assert_eq!(o.users[0].actor, "a");
        assert_eq!(
            (
                o.users[0].active_days,
                o.users[0].sessions,
                o.users[0].avg_daily_ms
            ),
            (2, 3, Some(50 * MIN))
        );
        let weekly = time_spent(
            &sessions,
            &HashMap::new(),
            &window(Granularity::Week, &["2026-11-23", "2026-11-30"]),
        );
        assert_eq!(weekly.total_series, vec![0, 120 * MIN]);
        assert_eq!(weekly.avg_daily_series, vec![0, 40 * MIN]);
        let none = time_spent(
            &[],
            &HashMap::new(),
            &window(Granularity::Day, &["2026-12-02"]),
        );
        assert_eq!(
            (
                none.avg_per_user_ms,
                none.avg_session_ms,
                none.avg_days_active,
                none.total_series.clone()
            ),
            (None, None, None, vec![0])
        );
    }

    #[test]
    fn sums_the_overview_figures() {
        let w = window(Granularity::Day, &["2026-10-01"]);
        let evs = vec![
            ev(Some("a"), "a", SCREEN_VIEW, |e| e.screen = "Home".into()),
            ev(None, "z", SCREEN_VIEW, |e| e.screen = "Home".into()),
            ev(Some("a"), "a", ELEMENT_CLICK, |_| {}),
        ];
        let sessions = vec![
            Sess {
                started: t("2026-10-01T10:00:00Z"),
                ended: t("2026-10-01T10:10:00Z"),
                foreground: None,
                screen_views: 1,
                events: 1,
                platform: "web".into(),
                ..Sess::default()
            },
            Sess {
                started: t("2026-10-01T11:00:00Z"),
                ended: t("2026-10-01T11:00:00Z"),
                foreground: Some(4 * MIN),
                screen_views: 3,
                events: 2,
                errors: 1,
                platform: "web".into(),
                ..Sess::default()
            },
        ];
        let o = overview(&evs, &sessions, Figures::default(), &owners_from(&evs), &w);
        assert_eq!(
            (
                o.now.events,
                o.now.sessions,
                o.now.active_users,
                o.now.signed_in_users
            ),
            (3, 2, 2, 1)
        );
        assert_eq!(
            (
                o.now.screen_views,
                o.now.clicks,
                o.now.avg_session_ms,
                o.now.bounce_rate,
                o.now.events_per_session,
                o.now.errors
            ),
            (2, 1, Some(7 * MIN), Some(50.0), Some(1.5), 1)
        );
        assert_eq!(o.sessions_series, vec![2]);
        assert_eq!(
            o.top_screens,
            vec![Count {
                key: "Home".into(),
                count: 2
            }]
        );
        assert_eq!(
            o.platforms,
            vec![Count {
                key: "web".into(),
                count: 2
            }]
        );
    }
}
