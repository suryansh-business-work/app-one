//! What the app recorded: sessions and their intervals (DEVICE_API.md, "Sync"). Everything may arrive late, twice and in
//! any order. An item is stored once, by the id the app gave it, and refused for good when it breaks a rule: no consent
//! at that moment, time that was recorded already, impossible lengths or counts.

use crate::consent::{self, Consents};
use crate::pair::Caller;
use crate::refusal::{Answer, refuse, take, typed_content};
use crate::settings::{self, Settings};
use crate::store::{
    DAY, INTERVALS, MINUTE, SESSIONS, coll, insert_once, int, key, now, opt_int, text,
};
use crate::{hours, people, projects, zone};
use futures::TryStreamExt;
use mongodb::bson::{Bson, Document, doc};
use portal_engine::live::Audience;
use portal_engine::records::Records;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::{BTreeSet, HashMap};

const SESSIONS_MAX: usize = 50;
const INTERVALS_MAX: usize = 200;
const APPS_MAX: usize = 40;
/// Clocks that differ by less than this are left alone.
const SKEW: i64 = 30_000;
/// How far an item may lie in the future, and how long ago.
const AHEAD: i64 = 2 * MINUTE;
const OLDEST: i64 = 31 * DAY;
const SLACK: i64 = 2_000;
const OVERLAP: i64 = 30_000;
const END_REASONS: [&str; 7] = [
    "stopped", "switched", "idle", "schedule", "quit", "sleep", "other",
];

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SyncInput {
    client_now: i64,
    #[serde(default)]
    sessions: Vec<SessionInput>,
    #[serde(default)]
    intervals: Vec<IntervalInput>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SessionInput {
    id: String,
    started_at: i64,
    ended_at: Option<i64>,
    end_reason: Option<String>,
    project: Option<String>,
    task: Option<String>,
    note: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct IntervalInput {
    id: String,
    session: String,
    started_at: i64,
    ended_at: i64,
    active_ms: i64,
    idle_ms: i64,
    keys: i64,
    clicks: i64,
    #[serde(default)]
    apps: Vec<AppInput>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AppInput {
    name: String,
    title: Option<String>,
    ms: i64,
}

/// Why an item is refused for good: the code and a sentence.
pub type Why = (&'static str, &'static str);

const NO_CONSENT: Why = ("consent", "There was no accepted consent at that moment.");
const FUTURE: Why = ("future", "This lies in the future.");
const TOO_OLD: Why = ("too-old", "This is more than 31 days ago.");
const NO_SESSION: Why = ("no-session", "This session is not known.");
const OUTSIDE: Why = ("outside-session", "This lies outside its session.");
const BAD_ID: Why = ("invalid", "The id is not a lowercase UUID.");

/// A lowercase UUID.
pub fn is_uuid(id: &str) -> bool {
    let fits = |(i, b): (usize, u8)| match i {
        8 | 13 | 18 | 23 => b == b'-',
        _ => b.is_ascii_digit() || (b'a'..=b'f').contains(&b),
    };
    id.len() == 36 && id.bytes().enumerate().all(fits)
}

/// How much to move the times of a body: nothing while the clocks agree.
pub fn shift(client_now: i64) -> i64 {
    let offset = now().saturating_sub(client_now);
    if offset.saturating_abs() > SKEW {
        offset
    } else {
        0
    }
}

/// One line of plain text, at most `max` characters.
pub fn line(s: &str, max: usize) -> String {
    let words = s
        .split(|c: char| c.is_whitespace() || c.is_control())
        .filter(|w| !w.is_empty());
    words
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(max)
        .collect()
}

/// Is this a moment that may be stored at all: not ahead, not too long ago, and with consent?
pub fn allowed(consents: &Consents, at: i64) -> Result<(), Why> {
    if at > now() + AHEAD {
        Err(FUTURE)
    } else if at < now() - OLDEST {
        Err(TOO_OLD)
    } else if consents.covers(at) {
        Ok(())
    } else {
        Err(NO_CONSENT)
    }
}

/// When a session ended. One the server gave up on (`lost`) goes on when its computer is back.
fn ended(session: &Document) -> Option<i64> {
    opt_int(session, "endedAt").filter(|_| text(session, "endReason") != "lost")
}

/// The session a moment belongs to, if it may be stored.
pub async fn moment(
    records: &Records,
    c: &Caller,
    consents: &Consents,
    session: &str,
    at: i64,
) -> Answer<Result<Document, Why>> {
    if let Err(why) = allowed(consents, at) {
        return Ok(Err(why));
    }
    let id = key(&c.org, c.email(), session);
    let Some(s) = coll(&records.db, SESSIONS)
        .find_one(doc! { "_id": id })
        .await?
    else {
        return Ok(Err(NO_SESSION));
    };
    let inside = at >= int(&s, "startedAt") - SLACK && ended(&s).is_none_or(|e| at <= e + SLACK);
    Ok(if inside { Ok(s) } else { Err(OUTSIDE) })
}

struct Batch<'a> {
    records: &'a Records,
    c: &'a Caller,
    consents: Consents,
    settings: Settings,
    /// The days of the moments in this batch, in the person's zone.
    days: HashMap<i64, String>,
    touched: BTreeSet<String>,
}

type Kept = Answer<Result<&'static str, Why>>;

impl Batch<'_> {
    fn day(&self, at: i64) -> String {
        self.days.get(&at).cloned().unwrap_or_default()
    }

    async fn session(&self, s: &SessionInput) -> Kept {
        let id = key(&self.c.org, self.c.email(), &s.id);
        if s.ended_at.is_some_and(|e| e > now() + AHEAD) {
            return Ok(Err(FUTURE));
        }
        if s.ended_at.is_some_and(|e| e < s.started_at) {
            return Ok(Err(("bad-time", "The end comes before the start.")));
        }
        match coll(&self.records.db, SESSIONS)
            .find_one(doc! { "_id": &id })
            .await?
        {
            Some(stored) => self.finish(s, &stored).await,
            None => match allowed(&self.consents, s.started_at) {
                Ok(()) => self.begin(s, id).await,
                Err(why) => Ok(Err(why)),
            },
        }
    }

    /// A session that is known gets its end once; nothing else of it changes.
    async fn finish(&self, s: &SessionInput, stored: &Document) -> Kept {
        let Some(end) = s.ended_at.filter(|_| ended(stored).is_none()) else {
            return Ok(Ok("duplicate"));
        };
        let set = doc! { "endedAt": end.max(int(stored, "startedAt")), "endReason": reason(s) };
        let open = doc! { "_id": text(stored, "_id"), "$or": [{ "endedAt": Bson::Null }, { "endReason": "lost" }] };
        coll(&self.records.db, SESSIONS)
            .update_one(open, doc! { "$set": set })
            .await?;
        Ok(Ok("stored"))
    }

    async fn begin(&self, s: &SessionInput, id: String) -> Kept {
        let (records, org, email) = (self.records, &self.c.org, self.c.email());
        let (mut ended, mut why) = (s.ended_at, reason(s));
        if let Some(sooner) = self
            .one_at_a_time(s)
            .await?
            .filter(|at| ended.is_none_or(|e| e > *at))
        {
            (ended, why) = (Some(sooner), "other-device");
        }
        let about =
            projects::chosen(records, org, email, s.project.as_deref(), s.task.as_deref()).await?;
        let day = self.day(s.started_at);
        let row = doc! {
            "_id": id, "org": org, "email": email, "device": &self.c.id, "id": &s.id, "day": &day, "startedAt": s.started_at,
            "endedAt": ended.map_or(Bson::Null, Bson::Int64), "endReason": ended.map_or(Bson::Null, |_| Bson::from(why)),
            "project": about.project, "projectName": about.project_name, "task": about.task, "taskTitle": about.task_title,
            "note": line(s.note.as_deref().unwrap_or_default(), 200),
        };
        if !insert_once(&records.db, SESSIONS, row).await? {
            return Ok(Ok("duplicate"));
        }
        if self.settings.attendance {
            hours::attend(records, org, email, &day, s.started_at, None).await?;
        }
        Ok(Ok("stored"))
    }

    /// A person records on one computer at a time: the new session ends those that were open before it. One that began
    /// later already goes on, so it ends the new one: the answer is when.
    async fn one_at_a_time(&self, s: &SessionInput) -> Answer<Option<i64>> {
        let filter = doc! { "org": &self.c.org, "email": self.c.email(), "endedAt": Bson::Null };
        let open: Vec<Document> = coll(&self.records.db, SESSIONS)
            .find(filter)
            .await?
            .try_collect()
            .await?;
        let mut sooner: Option<i64> = None;
        for o in &open {
            let began = int(o, "startedAt");
            if began > s.started_at {
                sooner = Some(sooner.map_or(began, |at| at.min(began)));
            } else {
                let why = if text(o, "device") == self.c.id {
                    "switched"
                } else {
                    "other-device"
                };
                people::end_sessions(
                    self.records,
                    doc! { "_id": text(o, "_id") },
                    why,
                    s.started_at,
                )
                .await?;
            }
        }
        Ok(sooner)
    }

    async fn interval(&mut self, i: &IntervalInput) -> Kept {
        let (db, email) = (&self.records.db, self.c.email());
        let id = key(&self.c.org, email, &i.id);
        if coll(db, INTERVALS)
            .find_one(doc! { "_id": &id })
            .await?
            .is_some()
        {
            return Ok(Ok("duplicate"));
        }
        if let Err(why) = lengths(i) {
            return Ok(Err(why));
        }
        let session = match moment(
            self.records,
            self.c,
            &self.consents,
            &i.session,
            i.started_at,
        )
        .await?
        {
            Ok(s) => s,
            Err(why) => return Ok(Err(why)),
        };
        if i.ended_at > now() + AHEAD {
            return Ok(Err(FUTURE));
        }
        if ended(&session).is_some_and(|e| i.ended_at > e + SLACK) {
            return Ok(Err(OUTSIDE));
        }
        if self.recorded(i).await? {
            return Ok(Err(("overlap", "This time was already recorded.")));
        }
        let day = self.day(i.started_at);
        let row = doc! {
            "_id": &id, "org": &self.c.org, "email": email, "device": &self.c.id, "session": &i.session, "day": &day,
            "startedAt": i.started_at, "endedAt": i.ended_at, "activeMs": i.active_ms, "idleMs": i.idle_ms,
            "keys": i.keys, "clicks": i.clicks, "apps": self.apps(i),
            "project": text(&session, "project"), "projectName": text(&session, "projectName"),
        };
        let new = insert_once(db, INTERVALS, row).await?;
        self.touched.insert(day);
        Ok(Ok(if new { "stored" } else { "duplicate" }))
    }

    /// Was more than a moment of this time recorded already, on any computer?
    async fn recorded(&self, i: &IntervalInput) -> Answer<bool> {
        let filter = doc! {
            "org": &self.c.org, "email": self.c.email(),
            "startedAt": { "$lt": i.ended_at, "$gt": i.started_at - 2 * 60 * MINUTE }, "endedAt": { "$gt": i.started_at },
        };
        let near: Vec<Document> = coll(&self.records.db, INTERVALS)
            .find(filter)
            .await?
            .try_collect()
            .await?;
        let shared = |d: &Document| {
            int(d, "endedAt").min(i.ended_at) - int(d, "startedAt").max(i.started_at)
        };
        Ok(near
            .iter()
            .any(|d| shared(d) > OVERLAP.min((i.ended_at - i.started_at) / 2)))
    }

    /// Time per app. Titles are kept only where the organization records them.
    fn apps(&self, i: &IntervalInput) -> Vec<Document> {
        let whole = i.ended_at - i.started_at;
        let row = |a: &AppInput| {
            let mut d = doc! { "name": line(&a.name, 100), "ms": a.ms.clamp(0, whole) };
            let title = line(a.title.as_deref().unwrap_or_default(), 300);
            if self.settings.window_titles && !title.is_empty() {
                d.insert("title", title);
            }
            d
        };
        i.apps
            .iter()
            .take(APPS_MAX)
            .filter(|a| !a.name.trim().is_empty())
            .map(row)
            .collect()
    }
}

fn reason(s: &SessionInput) -> &str {
    s.end_reason
        .as_deref()
        .filter(|r| END_REASONS.contains(r))
        .unwrap_or("stopped")
}

fn lengths(i: &IntervalInput) -> Result<(), Why> {
    let whole = i.ended_at.saturating_sub(i.started_at);
    if whole <= 0 || whole > 60 * MINUTE + SLACK {
        return Err((
            "bad-time",
            "An interval is at most 60 minutes long and ends after it starts.",
        ));
    }
    if i.active_ms < 0 || i.idle_ms < 0 || i.active_ms.saturating_add(i.idle_ms) > whole + SLACK {
        return Err((
            "bad-time",
            "Active and idle time are longer than the interval.",
        ));
    }
    let minutes = whole / MINUTE + 1;
    if i.keys > 2_000 * minutes || i.clicks > 1_000 * minutes {
        return Err(("bad-count", "Nobody presses that many keys."));
    }
    Ok(())
}

pub fn result(id: &str, kept: Result<&'static str, Why>) -> Value {
    match kept {
        Ok(status) => json!({ "id": id, "status": status }),
        Err((code, message)) => {
            json!({ "id": id, "status": "refused", "code": code, "message": message })
        }
    }
}

/// The days of these moments in somebody's zone. Numbers that are no dates of ours never reach the database.
async fn days_of(
    records: &Records,
    zone: &str,
    at: impl Iterator<Item = i64>,
) -> Answer<HashMap<i64, String>> {
    let at: Vec<i64> = at.filter(|at| (0..=now() + DAY).contains(at)).collect();
    let locals = zone::locals(&records.db, zone, &at).await?;
    Ok(at
        .into_iter()
        .zip(locals.into_iter().map(|l| l.day))
        .collect())
}

/// `POST /api/device/sync`
pub async fn sync(records: &Records, c: &Caller, body: Value) -> Answer<Value> {
    if typed_content(&body) {
        return Err(refuse(
            422,
            "typed-content",
            "Only counts of keys and clicks are stored, never what was typed.",
        ));
    }
    let mut input: SyncInput = take(body)?;
    if input.sessions.len() > SESSIONS_MAX || input.intervals.len() > INTERVALS_MAX {
        return Err(refuse(
            413,
            "too-large",
            "Send at most 50 sessions and 200 intervals at once.",
        ));
    }
    let by = shift(input.client_now);
    for s in &mut input.sessions {
        s.started_at = s.started_at.saturating_add(by);
        s.ended_at = s.ended_at.map(|e| e.saturating_add(by));
    }
    for i in &mut input.intervals {
        i.started_at = i.started_at.saturating_add(by);
        i.ended_at = i.ended_at.saturating_add(by);
    }
    consent::current(records, &c.org).await?;
    let starts = input
        .sessions
        .iter()
        .map(|s| s.started_at)
        .chain(input.intervals.iter().map(|i| i.started_at));
    let mut batch = Batch {
        records,
        c,
        consents: Consents::load(records, &c.org, c.email()).await?,
        settings: settings::read(records, &c.org).await?.0,
        days: days_of(records, c.zone(), starts).await?,
        touched: BTreeSet::new(),
    };
    let mut sessions = Vec::new();
    for s in &input.sessions {
        let kept = if is_uuid(&s.id) {
            batch.session(s).await?
        } else {
            Err(BAD_ID)
        };
        sessions.push(result(&s.id, kept));
    }
    let mut intervals = Vec::new();
    for i in &input.intervals {
        let kept = if is_uuid(&i.id) {
            batch.interval(i).await?
        } else {
            Err(BAD_ID)
        };
        intervals.push(result(&i.id, kept));
    }
    for day in &batch.touched {
        hours::rebuild(records, &c.org, c.email(), day).await?;
    }
    if !batch.touched.is_empty() || !sessions.is_empty() {
        tell_live(records, c, "time").await;
    }
    Ok(json!({
        "clockOffsetMs": now().saturating_sub(input.client_now), "sessions": sessions, "intervals": intervals,
        "today": hours::today(records, &c.org, &c.grant).await?,
    }))
}

/// Refreshes the open pages of the person and of those who manage their time. Says whose time changed, nothing else.
pub async fn tell_live(records: &Records, c: &Caller, what: &str) {
    let people = [c.email(), c.grant.manager.as_str()]
        .into_iter()
        .filter(|e| !e.is_empty());
    let data = json!({ "email": c.email(), "what": what });
    records
        .live()
        .publish(&c.org, "tracker", data, Audience::people(people))
        .await;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn interval(len: i64, active: i64, idle: i64, keys: i64) -> IntervalInput {
        let (id, session) = (String::new(), String::new());
        IntervalInput {
            id,
            session,
            started_at: 0,
            ended_at: len,
            active_ms: active,
            idle_ms: idle,
            keys,
            clicks: 0,
            apps: vec![],
        }
    }

    #[test]
    fn an_interval_has_possible_lengths_and_counts() {
        assert!(lengths(&interval(600_000, 540_000, 60_000, 800)).is_ok());
        for (i, code) in [
            (interval(0, 0, 0, 0), "bad-time"),
            (interval(62 * MINUTE, 0, 0, 0), "bad-time"),
            (interval(60_000, 60_000, 10_000, 0), "bad-time"),
            (interval(60_000, -1, 0, 0), "bad-time"),
            (interval(60_000, 60_000, 0, 5_000), "bad-count"),
        ] {
            assert_eq!(lengths(&i).unwrap_err().0, code);
        }
    }

    #[test]
    fn clocks_are_corrected_only_when_they_differ() {
        assert_eq!(shift(now() - 10_000), 0);
        assert!((shift(now() - 3_600_000) - 3_600_000).abs() < 5_000);
        assert!(shift(now() + 3_600_000) < -3_500_000);
        assert_eq!(
            shift(i64::MIN),
            i64::MAX,
            "nonsense does not stop the server"
        );
    }

    #[test]
    fn ids_and_lines_are_plain() {
        assert!(is_uuid("0d4e1a2b-1111-4222-8333-444455556666"));
        for bad in [
            "",
            "0D4E1A2B-1111-4222-8333-444455556666",
            "../../../etc/passwd/0000000000000000",
        ] {
            assert!(!is_uuid(bad), "{bad}");
        }
        assert_eq!(line(" a\n\tb  c\u{0}", 100), "a b c");
        assert_eq!(line("abcdef", 3), "abc");
    }
}
