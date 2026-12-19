//! Estimates of who may stop coming and who may reach a goal soon, from how often people came lately. They are
//! arithmetic anybody can follow, not knowledge: every one says its reasons, a look back says how often the same
//! estimate was right two weeks ago, and with too few people there is no estimate at all.

use crate::access::{Right, holder};
use crate::ingest::is_event_name;
use crate::period::{DAY_MS, iso, rate};
use crate::product::{Sess, actor, actor_of, is_visitor};
use crate::routes::PEOPLE;
use crate::settings;
use crate::store::{self, Narrow};
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::routing::get;
use axum::{Json, Router};
use mongodb::Database;
use mongodb::bson::{Document, doc};
use portal_engine::error::ApiResult;
use portal_engine::http::AppState;
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::HashMap;

/// Days an estimate looks at, and days it looks ahead.
const LOOKS_AT: i64 = 28;
const AHEAD: i64 = 14;
/// Fewer people than this are not enough to say anything about.
const ENOUGH: usize = 20;
/// An estimate from here up is a warning or a hope worth acting on.
const LIKELY: i64 = 50;
const SHOWN: usize = 200;

pub fn router() -> Router<AppState> {
    Router::new().route("/o/{org}/analytics/predictions", get(predictions))
}

/// What one person did before a moment, and after it.
#[derive(Debug, Clone, Default, PartialEq)]
struct Person {
    /// Instants of their visits, and how many frustration signals each had.
    visits: Vec<(i64, i64)>,
    goals: Vec<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Estimate {
    /// Chances in percent that they do not come back, and that they reach a goal, in the next two weeks.
    pub leaving: i64,
    pub goal: i64,
    pub reasons: Vec<String>,
    #[serde(skip)]
    last: i64,
}

fn plural(n: i64, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

/// The estimate about a person as of `at`; None when they were not seen in the weeks before it.
fn estimate(p: &Person, at: i64) -> Option<Estimate> {
    let within = |from: i64, to: i64| {
        p.visits
            .iter()
            .filter(move |(t, _)| (at - from * DAY_MS..at - to * DAY_MS).contains(t))
    };
    let last = within(LOOKS_AT, 0).map(|(t, _)| *t).max()?;
    let idle = (at - last) / DAY_MS;
    let (recent, earlier) = (within(AHEAD, 0).count(), within(LOOKS_AT, AHEAD).count());
    let fewer = if earlier > recent {
        (earlier - recent) as f64 / earlier as f64
    } else {
        0.0
    };
    let trouble: i64 = within(AHEAD, 0).map(|(_, f)| f).sum();
    let goals = p
        .goals
        .iter()
        .filter(|t| (at - LOOKS_AT * DAY_MS..at).contains(t))
        .count();
    let share = |n: f64, of: f64| (n / of).min(1.0);
    let leaving =
        0.5 * share(idle as f64, AHEAD as f64) + 0.35 * fewer + 0.15 * share(trouble as f64, 10.0);
    let goal = 0.6 * share(goals as f64, 3.0) + 0.4 * (1.0 - share(idle as f64, 7.0));
    let mut reasons = vec![match idle {
        0 => "Came within the last day".to_owned(),
        n => format!("Last came {} ago", plural(n, "day", "days")),
    }];
    if fewer > 0.0 {
        reasons.push(format!(
            "{} in the last two weeks, {earlier} in the two before",
            plural(recent as i64, "visit", "visits")
        ));
    }
    if trouble > 0 {
        reasons.push(plural(trouble, "sign of trouble", "signs of trouble"));
    }
    if goals > 0 {
        reasons.push(format!(
            "Reached a goal {} in four weeks",
            plural(goals as i64, "time", "times")
        ));
    }
    let percent = |x: f64| (x * 100.0).round() as i64;
    Some(Estimate {
        leaving: percent(leaving),
        goal: percent(goal),
        reasons,
        last,
    })
}

/// How an estimate did: of the people it picked, and of the others, the part it came true for.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct LookBack {
    picked: usize,
    came_true: usize,
    came_true_rate: Option<f64>,
    others: usize,
    others_rate: Option<f64>,
}

fn look_back(people: &HashMap<String, Person>, now: i64) -> Option<(LookBack, LookBack)> {
    let then = now - AHEAD * DAY_MS;
    let known: Vec<(&Person, Estimate)> = people
        .values()
        .filter_map(|p| Some((p, estimate(p, then)?)))
        .collect();
    if known.len() < ENOUGH {
        return None;
    }
    let count = |picks: fn(&Estimate) -> bool, came_true: &dyn Fn(&Person) -> bool| {
        let (yes, no): (Vec<_>, Vec<_>) = known.iter().partition(|(_, e)| picks(e));
        let hit = |list: &[&(&Person, Estimate)]| list.iter().filter(|(p, _)| came_true(p)).count();
        LookBack {
            picked: yes.len(),
            came_true: hit(&yes),
            came_true_rate: rate(hit(&yes) as f64, yes.len() as f64),
            others: no.len(),
            others_rate: rate(hit(&no) as f64, no.len() as f64),
        }
    };
    Some((
        count(|e| e.leaving >= LIKELY, &|p| {
            !p.visits.iter().any(|(t, _)| *t >= then)
        }),
        count(|e| e.goal >= LIKELY, &|p| {
            p.goals.iter().any(|t| *t >= then)
        }),
    ))
}

async fn people_of(
    db: &Database,
    org: &str,
    goals: &[String],
    now: i64,
) -> ApiResult<(HashMap<String, Person>, bool)> {
    let from = now - (LOOKS_AT + AHEAD) * DAY_MS;
    let all = Narrow::default();
    let (visits, cut) =
        store::sessions_between(db, org, from, now + 1, &all, Document::new()).await?;
    let owners = store::session_owners(db, org, &visits).await?;
    let named = doc! { "eventName": { "$in": goals } };
    let (reached, more) = store::events_between(db, org, from, now + 1, &all, named).await?;
    let mut people: HashMap<String, Person> = HashMap::new();
    let who = |s: &Sess| actor_of(s.user.as_deref(), &s.device, &owners);
    for s in &visits {
        let p = people.entry(who(s)).or_default();
        p.visits.push((s.started, s.frustrations + s.errors));
    }
    for e in &reached {
        if let Some(p) = people.get_mut(&actor(e, &owners)) {
            p.goals.push(e.at);
        }
    }
    // Who never signed in cannot be told apart from one day to the next, nor be written to.
    people.retain(|a, _| !is_visitor(a));
    Ok((people, cut || more))
}

pub async fn report(db: &Database, org: &str, now: i64) -> ApiResult<Value> {
    let goals: Vec<String> = settings::load(db, org)
        .await?
        .goal_events
        .into_iter()
        .filter(|g| is_event_name(g))
        .collect();
    let (people, truncated) = people_of(db, org, &goals, now).await?;
    let mut list: Vec<(&String, Estimate)> = people
        .iter()
        .filter_map(|(a, p)| Some((a, estimate(p, now)?)))
        .collect();
    let enough = list.len() >= ENOUGH;
    let base = json!({
        "enough": enough, "people": list.len(), "needed": ENOUGH, "goals": goals, "truncated": truncated,
        "looksAtDays": LOOKS_AT, "aheadDays": AHEAD, "likelyFrom": LIKELY,
    });
    let mut out = base;
    if !enough {
        return Ok(out);
    }
    list.sort_by(|a, b| b.1.leaving.cmp(&a.1.leaving).then(a.0.cmp(b.0)));
    out["leaving"] = json!(list.iter().filter(|(_, e)| e.leaving >= LIKELY).count());
    out["reaching"] = json!(list.iter().filter(|(_, e)| e.goal >= LIKELY).count());
    if let Some((leaving, reaching)) = look_back(&people, now) {
        out["lookBack"] = json!({ "leaving": leaving, "reaching": reaching });
    }
    // The most likely to leave and the most likely to reach a goal: both ends of one list, each long enough.
    let mut hopeful: Vec<&(&String, Estimate)> = list.iter().collect();
    hopeful.sort_by(|a, b| b.1.goal.cmp(&a.1.goal).then(a.0.cmp(b.0)));
    let row = |(a, e): &(&String, Estimate)| json!({ "actor": a, "leaving": e.leaving, "goal": e.goal, "reasons": e.reasons, "lastSeenAt": iso(e.last) });
    let picked = |e: &&(&String, Estimate)| e.1.goal >= LIKELY;
    out["mayLeave"] = json!(
        list.iter()
            .filter(|(_, e)| e.leaving >= LIKELY)
            .take(SHOWN)
            .map(row)
            .collect::<Vec<_>>()
    );
    out["mayReach"] = json!(
        hopeful
            .into_iter()
            .filter(picked)
            .take(SHOWN)
            .map(row)
            .collect::<Vec<_>>()
    );
    Ok(out)
}

async fn predictions(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    holder(&state, &headers, &org, Right::People, PEOPLE).await?;
    Ok(Json(report(&state.records.db, &org, store::now()).await?))
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_797_076_800_000;

    fn person(days: &[i64], goals: &[i64]) -> Person {
        Person {
            visits: days.iter().map(|d| (NOW - d * DAY_MS - 1, 0)).collect(),
            goals: goals.iter().map(|d| NOW - d * DAY_MS - 1).collect(),
        }
    }

    #[test]
    fn says_why_somebody_may_leave_or_buy() {
        let mut gone = person(&[12, 16, 18, 20, 25], &[]);
        gone.visits[0].1 = 4;
        let e = estimate(&gone, NOW).unwrap();
        assert_eq!((e.leaving, e.goal), (75, 0));
        assert_eq!(
            e.reasons,
            [
                "Last came 12 days ago",
                "1 visit in the last two weeks, 4 in the two before",
                "4 signs of trouble"
            ]
        );
        let keen = estimate(&person(&[0, 1, 3, 15], &[0, 1, 3]), NOW).unwrap();
        assert_eq!((keen.leaving, keen.goal), (0, 100));
        assert_eq!(
            keen.reasons,
            [
                "Came within the last day",
                "Reached a goal 3 times in four weeks"
            ]
        );
        assert_eq!(estimate(&person(&[40], &[]), NOW), None, "not seen lately");
    }

    #[test]
    fn looks_back_at_how_it_did() {
        let mut people = HashMap::new();
        for i in 0..12 {
            // Gone quiet before two weeks ago; three of them came back all the same.
            let mut p = person(&[27, 30, 32, 35, 38, 41], &[]);
            if i < 3 {
                p.visits.push((NOW - 5 * DAY_MS, 0));
            }
            people.insert(format!("quiet-{i}"), p);
        }
        assert_eq!(look_back(&people, NOW), None, "too few to say");
        for i in 0..8 {
            people.insert(
                format!("loyal-{i}"),
                person(&[2, 15, 17, 20, 30], &[2, 15, 17, 20]),
            );
        }
        let (leaving, reaching) = look_back(&people, NOW).unwrap();
        assert_eq!(
            (leaving.picked, leaving.came_true, leaving.came_true_rate),
            (12, 9, Some(75.0))
        );
        assert_eq!((leaving.others, leaving.others_rate), (8, Some(0.0)));
        assert_eq!(
            (
                reaching.picked,
                reaching.came_true_rate,
                reaching.others_rate
            ),
            (8, Some(100.0), Some(0.0))
        );
    }
}
