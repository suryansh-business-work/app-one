//! Who is on the website and in the apps right now: the events of the last half hour, read by their time index.

use crate::ingest::SCREEN_VIEW;
use crate::period::iso;
use crate::product::{self, Count, Ev, Sess, count_by};
use crate::store::{self, MAX_ROWS, Narrow, SESSIONS};
use futures::TryStreamExt;
use mongodb::Database;
use mongodb::bson::{Document, doc};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};

const MINUTE_MS: i64 = 60_000;
/// The minutes the chart shows, and the ones that count as "now".
const MINUTES: i64 = 30;
const NOW_MINUTES: i64 = 5;
/// The newest events the feed lists.
const FEED: usize = 40;

/// The different people active in each of the last `MINUTES` minutes, oldest first.
fn per_minute(evs: &[Ev], owners: &HashMap<String, String>, now: i64) -> Vec<usize> {
    let mut people: Vec<HashSet<String>> = vec![HashSet::new(); MINUTES as usize];
    for e in evs {
        let back = (now - e.at).max(0) / MINUTE_MS;
        if back < MINUTES {
            people[(MINUTES - 1 - back) as usize].insert(product::actor(e, owners));
        }
    }
    people.iter().map(HashSet::len).collect()
}

/// The page each session is on: the last one it opened.
fn on_screens(evs: &[Ev]) -> Vec<Count> {
    let mut last: HashMap<&str, &str> = HashMap::new();
    for e in evs
        .iter()
        .filter(|e| e.name == SCREEN_VIEW && !e.screen.is_empty())
    {
        last.insert(&e.session, &e.screen);
    }
    count_by(last.into_values(), 10)
}

pub async fn now_active(
    db: &Database,
    org: &str,
    narrow: &Narrow,
    now: i64,
) -> Result<Value, mongodb::error::Error> {
    // Devices' clocks may run up to five minutes ahead; those events are happening now too.
    let (evs, truncated) = store::events_between(
        db,
        org,
        now - MINUTES * MINUTE_MS,
        now + NOW_MINUTES * MINUTE_MS,
        narrow,
        Document::new(),
    )
    .await?;
    let owners = store::owners_for(db, org, &evs).await?;
    let current: Vec<Ev> = evs
        .iter()
        .filter(|e| now - e.at < NOW_MINUTES * MINUTE_MS)
        .cloned()
        .collect();
    let people: HashSet<String> = current.iter().map(|e| product::actor(e, &owners)).collect();
    let ids: Vec<&str> = current
        .iter()
        .map(|e| e.session.as_str())
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    let rows: Vec<Document> = store::coll(db, SESSIONS)
        .find(doc! { "orgId": org, "sessionId": { "$in": &ids } })
        .limit(MAX_ROWS)
        .await?
        .try_collect()
        .await?;
    let sessions: Vec<Sess> = rows.iter().map(store::sess_of).collect();
    let by = |value: fn(&Sess) -> &str| count_by(sessions.iter().map(value), 10);
    Ok(json!({
        "at": iso(now),
        "activeNow": people.len(),
        "signedIn": people.iter().filter(|a| !product::is_visitor(a)).count(),
        "sessions": sessions.len(),
        "perMinute": per_minute(&evs, &owners, now),
        "screens": on_screens(&current),
        "channels": by(|s| &s.visit.channel),
        "countries": by(|s| &s.visit.country),
        "devices": by(|s| &s.device_type),
        "feed": evs.iter().rev().take(FEED).map(|e| crate::routes::ev_json(e, &owners)).collect::<Vec<_>>(),
        "truncated": truncated,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ev(session: &str, device: &str, name: &str, screen: &str, at: i64) -> Ev {
        Ev {
            session: session.into(),
            device: device.into(),
            name: name.into(),
            screen: screen.into(),
            at,
            ..Ev::default()
        }
    }

    #[test]
    fn counts_people_per_minute_and_the_page_they_are_on() {
        let now = 100 * MINUTE_MS;
        let evs = [
            ev("s1", "a", SCREEN_VIEW, "Home", now - 29 * MINUTE_MS),
            ev("s1", "a", SCREEN_VIEW, "Shop", now - 30_000),
            ev("s1", "a", "scroll", "", now - 20_000),
            ev("s2", "b", SCREEN_VIEW, "Shop", now + 30_000),
            ev("s3", "c", "scroll", "", now - 31 * MINUTE_MS),
        ];
        let m = per_minute(&evs, &HashMap::new(), now);
        assert_eq!(
            (m.len(), m[0], m[29], m.iter().sum::<usize>()),
            (30, 1, 2, 3)
        );
        assert_eq!(
            on_screens(&evs),
            [Count {
                key: "Shop".into(),
                count: 2
            }]
        );
    }
}
