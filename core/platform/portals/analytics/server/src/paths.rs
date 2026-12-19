//! The ways people take: the screens of a visit in order, how many visits went the same way, and where people went
//! after they stopped in a funnel. Pure arithmetic over events, oldest first.

use crate::ingest::SCREEN_VIEW;
use crate::period::{PeriodQuery, rate};
use crate::product::{Count, Ev, Step, actor, matches_step, top_counts};
use crate::routes::{scope, window_json};
use crate::store;
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::routing::get;
use axum::{Json, Router};
use mongodb::Database;
use mongodb::bson::doc;
use portal_engine::error::ApiResult;
use portal_engine::http::AppState;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};

const MIN_SCREENS: usize = 2;
const MAX_SCREENS: usize = 6;
const DEFAULT_SCREENS: usize = 4;
/// The most common paths answered.
const MAX_PATHS: usize = 50;

pub fn router() -> Router<AppState> {
    Router::new().route("/o/{org}/analytics/journeys", get(journeys))
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Journey {
    pub screens: Vec<String>,
    /// The visit ended after the last of these screens; false when it went on.
    pub ended: bool,
    pub sessions: i64,
    pub people: usize,
    /// % of the visits that have a path.
    pub share: Option<f64>,
}

/// The first `length` screens of every visit (from its first view of `start`, when one is named), the same screen
/// twice in a row counted once; the most travelled first, and how many visits have a path at all.
pub fn journeys_of(
    evs: &[Ev],
    owners: &HashMap<String, String>,
    start: Option<&str>,
    length: usize,
) -> (Vec<Journey>, i64) {
    let mut visits: HashMap<&str, (Vec<&str>, &Ev)> = HashMap::new();
    for e in evs
        .iter()
        .filter(|e| e.name == SCREEN_VIEW && !e.screen.is_empty())
    {
        let (screens, _) = visits
            .entry(e.session.as_str())
            .or_insert_with(|| (Vec::new(), e));
        if screens.is_empty() && start.is_some_and(|s| s != e.screen) {
            continue;
        }
        if screens.last() != Some(&e.screen.as_str()) {
            screens.push(&e.screen);
        }
    }
    let mut paths: HashMap<(Vec<String>, bool), (i64, HashSet<String>)> = HashMap::new();
    let mut total = 0;
    for (screens, e) in visits.values().filter(|(s, _)| !s.is_empty()) {
        total += 1;
        let path: Vec<String> = screens.iter().take(length).map(|s| (*s).into()).collect();
        let p = paths.entry((path, screens.len() <= length)).or_default();
        p.0 += 1;
        p.1.insert(actor(e, owners));
    }
    let mut out: Vec<Journey> = paths
        .into_iter()
        .map(|((screens, ended), (sessions, people))| Journey {
            screens,
            ended,
            sessions,
            people: people.len(),
            share: rate(sessions as f64, total as f64),
        })
        .collect();
    out.sort_by(|a, b| {
        b.sessions
            .cmp(&a.sessions)
            .then_with(|| (&a.screens, a.ended).cmp(&(&b.screens, b.ended)))
    });
    out.truncate(MAX_PATHS);
    (out, total)
}

/// Where the people who stopped after each step of a funnel went next: the first other screen they opened inside the
/// time allowed to finish, "" when they opened none. One list per step; the last step's is empty, nobody stopped there.
pub fn after_stopping(
    evs: &[Ev],
    steps: &[Step],
    people: &HashMap<String, Vec<Vec<i64>>>,
    owners: &HashMap<String, String>,
    (from, to, window_ms): (i64, i64, i64),
) -> Vec<Vec<Count>> {
    // person → (the step they stopped at, when they reached it, until when they had)
    let stopped: HashMap<&str, (usize, i64, i64)> = people
        .iter()
        .filter_map(|(who, times)| {
            let reached = crate::product::journey_of(times, from, to, window_ms);
            let (first, last) = (*reached.first()?, *reached.last()?);
            (reached.len() < steps.len())
                .then(|| (who.as_str(), (reached.len() - 1, last, first + window_ms)))
        })
        .collect();
    let mut next: HashMap<String, &str> = HashMap::new();
    for e in evs
        .iter()
        .filter(|e| e.name == SCREEN_VIEW && !e.screen.is_empty())
    {
        let who = actor(e, owners);
        let Some(&(step, at, until)) = stopped.get(who.as_str()) else {
            continue;
        };
        if e.at > at && e.at <= until && !matches_step(e, &steps[step]) {
            next.entry(who).or_insert(&e.screen);
        }
    }
    let mut counts: Vec<HashMap<String, i64>> = vec![HashMap::new(); steps.len()];
    for (who, (step, ..)) in &stopped {
        let screen = next.get(*who).copied().unwrap_or_default();
        *counts[*step].entry(screen.to_owned()).or_default() += 1;
    }
    counts.into_iter().map(|c| top_counts(c, 5)).collect()
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct JourneyQuery {
    /// Only the visits that saw this screen, from there on.
    pub start: Option<String>,
    /// How many screens of each visit to compare, 2 to 6.
    pub length: Option<usize>,
}

pub async fn report(
    db: &Database,
    org: &str,
    q: &PeriodQuery,
    j: &JourneyQuery,
) -> ApiResult<Value> {
    let (w, narrow) = scope(db, org, q).await?;
    let views = doc! { "eventName": SCREEN_VIEW };
    let (evs, truncated) = store::events_between(db, org, w.from, w.to, &narrow, views).await?;
    let owners = store::owners_for(db, org, &evs).await?;
    let length = j
        .length
        .unwrap_or(DEFAULT_SCREENS)
        .clamp(MIN_SCREENS, MAX_SCREENS);
    let start = j.start.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let (journeys, sessions) = journeys_of(&evs, &owners, start, length);
    let screens = crate::product::count_by(
        evs.iter()
            .filter(|e| !e.screen.is_empty())
            .map(|e| e.screen.as_str()),
        200,
    );
    Ok(json!({
        "window": window_json(&w), "length": length, "start": start, "sessions": sessions,
        "journeys": journeys, "screens": screens, "truncated": truncated,
    }))
}

async fn journeys(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<PeriodQuery>,
    Query(j): Query<JourneyQuery>,
) -> ApiResult<Json<Value>> {
    state.org(&headers, &org).await?;
    Ok(Json(report(&state.records.db, &org, &q, &j).await?))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::product::{parse_steps, times_by_person};

    fn view(session: &str, user: &str, screen: &str, at: i64) -> Ev {
        Ev {
            session: session.into(),
            user: Some(user.into()),
            device: user.into(),
            name: SCREEN_VIEW.into(),
            screen: screen.into(),
            at,
            ..Ev::default()
        }
    }

    #[test]
    fn counts_the_same_way_together() {
        let evs = [
            view("s1", "a", "Home", 1),
            view("s1", "a", "Home", 2),
            view("s1", "a", "Shop", 3),
            view("s2", "a", "Home", 4),
            view("s2", "a", "Shop", 5),
            view("s3", "b", "Home", 6),
            view("s3", "b", "Shop", 7),
            view("s3", "b", "Cart", 8),
            view("s4", "c", "Blog", 9),
            view("s4", "c", "Shop", 10),
        ];
        let none = HashMap::new();
        let (paths, total) = journeys_of(&evs, &none, None, 2);
        assert_eq!(total, 4);
        let shop = &paths[0];
        assert_eq!(shop.screens, ["Home", "Shop"]);
        assert_eq!(
            (shop.sessions, shop.people, shop.ended, shop.share),
            (2, 1, true, Some(50.0)),
            "the visit that went on to Cart is a way of its own"
        );
        let (from, total) = journeys_of(&evs, &none, Some("Shop"), 3);
        assert_eq!((total, from[0].sessions), (4, 3));
        assert_eq!(from[1].screens, ["Shop", "Cart"]);
        assert_eq!(journeys_of(&evs, &none, Some("Nowhere"), 3).1, 0);
    }

    #[test]
    fn tells_where_people_went_after_they_stopped() {
        let steps = parse_steps("screen:Home\nscreen:Cart\nscreen:Paid");
        let evs = [
            view("1", "a", "Home", 10),
            view("1", "a", "Help", 20),
            view("2", "b", "Home", 10),
            view("3", "c", "Home", 10),
            view("3", "c", "Cart", 20),
            view("3", "c", "Help", 2_000),
            view("4", "d", "Home", 10),
            view("4", "d", "Cart", 20),
            view("4", "d", "Paid", 30),
        ];
        let none = HashMap::new();
        let people = times_by_person(&evs, &steps, &none);
        let after = after_stopping(&evs, &steps, &people, &none, (0, 100, 1_000));
        let at = |i: usize| -> Vec<(&str, i64)> {
            after[i].iter().map(|c| (c.key.as_str(), c.count)).collect()
        };
        assert_eq!(at(0), [("", 1), ("Help", 1)]);
        // Help came after the time allowed to finish: c left as far as the funnel knows.
        assert_eq!(at(1), [("", 1)]);
        assert!(after[2].is_empty());
    }
}
