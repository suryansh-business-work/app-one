//! The response cache (README "Response cache"): answers to the expensive generic reads (the overview's numbers,
//! boards, lists) kept in Redis for a minute. It is never the source of truth. Without `REDIS_URL`, or while Redis is
//! down or slow, every read goes to MongoDB as if this file did not exist.
//!
//! An answer is found again only with the same key: portal, database, definition, organization, what was asked, who
//! may see it, and the *generation* of every module it was read from. A write gives the module a new generation, so
//! older answers are not found any more; they run out by themselves. Generations are random, not counted: one that
//! Redis lost never comes back with its old answers. A read takes the generations before it asks MongoDB, so what it
//! keeps can only be too new for its key, never too old.
//!
//! Writes are noticed at the MongoDB driver ([`Cache::watch`]), not only in `records.rs`: portals also change their
//! modules' records directly (their own transactions, bulk updates), and an answer must not outlive those either.

use crate::def::{FieldType, Module, PortalDef};
use crate::error::ApiResult;
use crate::extension::BoxFuture;
use mongodb::bson::{Bson, Document};
use mongodb::event::EventHandler;
use mongodb::event::command::CommandEvent;
use mongodb::options::ClientOptions;
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};
use tokio::sync::Notify;

/// Raise it when the shape of a cached answer changes.
const VERSION: u32 = 1;
/// How long an answer stays: the backstop for a change nobody told the cache about (someone in the database shell).
const TTL: Duration = Duration::from_secs(60);
/// How long a generation stays; it must outlive every answer found with it.
const GENERATION_TTL: Duration = Duration::from_secs(86_400);
/// Larger answers are not kept.
pub const MAX_ENTRY: usize = 256 * 1024;
/// The longest a person waits for Redis. After one failure nobody does, until it answers again.
const PATIENCE: Duration = Duration::from_millis(150);
/// How often a Redis that is down is tried again, in the background, and how long it may then take.
const RETRY: Duration = Duration::from_secs(5);
const RETRY_PATIENCE: Duration = Duration::from_secs(2);
/// A write that never reported back (its request was dropped) counts as done after this long.
const LOST: Duration = Duration::from_secs(120);
/// With more changed modules than this waiting for Redis, whole modules are renewed instead of one organization's.
const WAITING_MAX: usize = 5_000;
/// Stands for every organization, where a write does not say which one it changes.
const ANY: &str = "*";

/// One thing to keep.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entry {
    pub key: String,
    pub value: String,
    pub ttl: Duration,
    /// Leave a value that is already there.
    pub only_new: bool,
}

/// Where answers are kept: Redis, or a map in tests.
pub trait Store: Send + Sync + 'static {
    /// The values of `keys`, in their order.
    fn get<'a>(&'a self, keys: &'a [String]) -> BoxFuture<'a, Result<Vec<Option<String>>, String>>;
    fn put<'a>(&'a self, entries: &'a [Entry]) -> BoxFuture<'a, Result<(), String>>;
}

struct Redis(redis::aio::ConnectionManager);

impl Redis {
    /// Does not connect yet. The error names what is wrong, never the address: it holds the password.
    fn new(url: &str) -> Result<Self, String> {
        let why = |e: redis::RedisError| format!("{:?}", e.kind());
        let client = redis::Client::open(url).map_err(why)?;
        let config = redis::aio::ConnectionManagerConfig::new()
            .set_number_of_retries(1)
            .set_connection_timeout(Some(RETRY_PATIENCE))
            .set_response_timeout(Some(RETRY_PATIENCE));
        redis::aio::ConnectionManager::new_lazy_with_config(client, config)
            .map(Self)
            .map_err(why)
    }
}

impl Store for Redis {
    fn get<'a>(&'a self, keys: &'a [String]) -> BoxFuture<'a, Result<Vec<Option<String>>, String>> {
        Box::pin(async move {
            let mut con = self.0.clone();
            let mut cmd = redis::cmd("MGET");
            cmd.arg(keys);
            cmd.query_async(&mut con).await.map_err(|e| e.to_string())
        })
    }

    fn put<'a>(&'a self, entries: &'a [Entry]) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            let mut con = self.0.clone();
            let mut pipe = redis::pipe();
            for e in entries {
                let set = pipe.cmd("SET").arg(&e.key).arg(&e.value);
                let set = set.arg("EX").arg(e.ttl.as_secs());
                if e.only_new {
                    set.arg("NX");
                }
                set.ignore();
            }
            pipe.query_async(&mut con).await.map_err(|e| e.to_string())
        })
    }
}

/// A module of one organization ([`ANY`]: of every organization).
type Changed = (String, String);

/// A write on its way to MongoDB.
struct Flight {
    since: Instant,
    changes: BTreeSet<Changed>,
    /// Set when it commits this transaction.
    commits: Option<String>,
}

#[derive(Default)]
struct Writes {
    /// By the driver's request id.
    flying: HashMap<i32, Flight>,
    /// What open transactions changed so far, by session and number.
    open: HashMap<String, (Instant, BTreeSet<Changed>)>,
    /// Done, but Redis does not know yet: what changed, and which time that was.
    waiting: HashMap<Changed, u64>,
    count: u64,
}

impl Writes {
    fn done(&mut self, changes: BTreeSet<Changed>) {
        for c in changes {
            self.count += 1;
            self.waiting.insert(c, self.count);
        }
        if self.waiting.len() > WAITING_MAX {
            let modules: BTreeSet<Changed> = self
                .waiting
                .drain()
                .map(|((_, module), _)| (ANY.to_owned(), module))
                .collect();
            for c in modules {
                self.count += 1;
                self.waiting.insert(c, self.count);
            }
        }
    }

    /// Counts writes nobody heard of again as done.
    fn give_up(&mut self, now: Instant) {
        let lost = |since: &Instant| now.duration_since(*since) > LOST;
        let mut late = BTreeSet::new();
        self.flying.retain(|_, f| {
            let gone = lost(&f.since);
            if gone {
                late.append(&mut f.changes);
            }
            !gone
        });
        self.open.retain(|_, (since, changes)| {
            let gone = lost(since);
            if gone {
                late.append(changes);
            }
            !gone
        });
        self.done(late);
    }
}

/// What a MongoDB command changes among `modules` of the database `db`.
fn changes(
    db: &str,
    modules: &HashSet<String>,
    name: &str,
    on: &str,
    c: &Document,
) -> BTreeSet<Changed> {
    let every = || {
        modules
            .iter()
            .map(|m| (ANY.to_owned(), m.clone()))
            .collect()
    };
    if name == "bulkWrite" {
        return every(); // names its collections in a list of its own; nothing here uses it
    }
    if on != db {
        return BTreeSet::new();
    }
    let org = |d: Option<&Document>| {
        d.and_then(|d| d.get_str("orgId").ok())
            .unwrap_or(ANY)
            .to_owned()
    };
    let each = |list: &str, inner: Option<&str>| -> Vec<String> {
        let rows = c.get_array(list).map(Vec::as_slice).unwrap_or_default();
        let rows = rows.iter().map(Bson::as_document);
        rows.map(|d| match inner {
            Some(k) => org(d.and_then(|d| d.get_document(k).ok())),
            None => org(d),
        })
        .collect()
    };
    let orgs = match name {
        "insert" => each("documents", None),
        "update" => each("updates", Some("q")),
        "delete" => each("deletes", Some("q")),
        "findAndModify" => vec![org(c.get_document("query").ok())],
        "drop" => vec![ANY.to_owned()],
        "dropDatabase" | "renameCollection" => return every(),
        // A pipeline that writes: its target is the last stage.
        "aggregate" => {
            let last = c.get_array("pipeline").ok().and_then(|p| p.last());
            let last = last.and_then(Bson::as_document);
            return if last.is_some_and(|s| s.contains_key("$merge") || s.contains_key("$out")) {
                every()
            } else {
                BTreeSet::new()
            };
        }
        _ => return BTreeSet::new(),
    };
    match c.get_str(name) {
        Ok(module) if modules.contains(module) => orgs
            .into_iter()
            .map(|org| (org, module.to_owned()))
            .collect(),
        _ => BTreeSet::new(),
    }
}

/// The transaction a command belongs to.
fn transaction(c: &Document) -> Option<String> {
    (c.get("autocommit") == Some(&Bson::Boolean(false)))
        .then(|| format!("{:?}|{:?}", c.get("lsid"), c.get("txnNumber")))
}

struct On {
    store: Arc<dyn Store>,
    /// `dash:1:crm:portal_crm:`
    prefix: String,
    db: String,
    modules: HashSet<String>,
    writes: Mutex<Writes>,
    /// The hash of the definition each organization used last, and the portal's own.
    defs: Mutex<HashMap<String, (Arc<PortalDef>, String)>>,
    /// Redis does not answer: nobody waits for it, [`Cache::run`] tries it.
    down: AtomicBool,
    /// The outage is in the log.
    told: AtomicBool,
    wake: Notify,
    hits: AtomicU64,
    misses: AtomicU64,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

fn hex(text: &str) -> String {
    use std::fmt::Write;
    let digest = Sha256::digest(text.as_bytes());
    digest.iter().fold(String::new(), |mut out, b| {
        let _ = write!(out, "{b:02x}");
        out
    })
}

impl On {
    fn generation(&self, (org, module): &Changed) -> String {
        format!("{}g:{org}:{module}", self.prefix)
    }

    fn fresh(&self, c: &Changed, only_new: bool) -> Entry {
        Entry {
            key: self.generation(c),
            value: uuid::Uuid::new_v4().simple().to_string(),
            ttl: GENERATION_TTL,
            only_new,
        }
    }

    /// Asks the store, at most `patience`. A failure switches the cache off until it answers again.
    async fn call<T>(
        &self,
        patience: Duration,
        work: BoxFuture<'_, Result<T, String>>,
    ) -> Option<T> {
        let why = match tokio::time::timeout(patience, work).await {
            Ok(Ok(v)) => return Some(v),
            Ok(Err(e)) => e,
            Err(_) => "no answer in time".to_owned(),
        };
        self.down.store(true, Ordering::Release);
        if !self.told.swap(true, Ordering::AcqRel) {
            tracing::warn!(error = %why, "Redis does not answer; the response cache is off until it does");
        }
        self.wake.notify_one();
        None
    }

    fn notice(&self, ev: CommandEvent) {
        match ev {
            CommandEvent::Started(e) => {
                let now = Instant::now();
                match e.command_name.as_str() {
                    "commitTransaction" => {
                        let Some(tx) = transaction(&e.command) else {
                            return;
                        };
                        let mut w = lock(&self.writes);
                        if let Some((_, changes)) = w.open.get(&tx) {
                            let changes = changes.clone();
                            let flight = Flight {
                                since: now,
                                changes,
                                commits: Some(tx),
                            };
                            w.flying.insert(e.request_id, flight);
                        }
                    }
                    "abortTransaction" => {
                        if let Some(tx) = transaction(&e.command) {
                            lock(&self.writes).open.remove(&tx);
                        }
                    }
                    name => {
                        let changes = changes(&self.db, &self.modules, name, &e.db, &e.command);
                        if changes.is_empty() {
                            return;
                        }
                        let mut w = lock(&self.writes);
                        w.give_up(now);
                        if let Some(tx) = transaction(&e.command) {
                            let open = w.open.entry(tx);
                            open.or_insert_with(|| (now, BTreeSet::new()))
                                .1
                                .extend(changes);
                        } else {
                            let flight = Flight {
                                since: now,
                                changes,
                                commits: None,
                            };
                            w.flying.insert(e.request_id, flight);
                        }
                    }
                }
            }
            CommandEvent::Succeeded(e) => self.landed(e.request_id, true),
            // A write that failed may still have been made (the connection broke before the answer).
            CommandEvent::Failed(e) => self.landed(e.request_id, false),
            _ => {}
        }
    }

    fn landed(&self, request: i32, ok: bool) {
        let mut w = lock(&self.writes);
        let Some(f) = w.flying.remove(&request) else {
            return;
        };
        // A commit that failed is tried again: what it changed stays known until then.
        if let Some(tx) = f.commits.filter(|_| ok) {
            w.open.remove(&tx);
        }
        w.done(f.changes);
        drop(w);
        self.wake.notify_one();
    }

    /// Gives everything that changed a new generation. False when Redis does not know yet.
    async fn flush(&self, patience: Duration) -> bool {
        let waiting: Vec<(Changed, u64)> = lock(&self.writes)
            .waiting
            .iter()
            .map(|(c, n)| (c.clone(), *n))
            .collect();
        if waiting.is_empty() {
            return true;
        }
        let entries: Vec<Entry> = waiting.iter().map(|(c, _)| self.fresh(c, false)).collect();
        if self
            .call(patience, self.store.put(&entries))
            .await
            .is_none()
        {
            return false;
        }
        // Only now, and only what did not change again: a reader in between renews it once more, which is harmless.
        let mut w = lock(&self.writes);
        for (c, n) in waiting {
            if w.waiting.get(&c) == Some(&n) {
                w.waiting.remove(&c);
            }
        }
        true
    }

    /// Tries a Redis that was down: it must take a value, and then hear what changed meanwhile.
    async fn heal(&self) -> bool {
        let probe = [Entry {
            key: format!("{}up", self.prefix),
            value: "1".into(),
            ttl: TTL,
            only_new: false,
        }];
        let took = self.call(RETRY_PATIENCE, self.store.put(&probe)).await;
        if took.is_none() || !self.flush(RETRY_PATIENCE).await {
            return false;
        }
        self.down.store(false, Ordering::Release);
        self.told.store(false, Ordering::Release);
        tracing::info!("Redis answers; the response cache is on");
        true
    }

    fn def_hash(&self, org: &str, def: &Arc<PortalDef>) -> String {
        let mut defs = lock(&self.defs);
        if let Some((known, hash)) = defs.get(org)
            && Arc::ptr_eq(known, def)
        {
            return hash.clone();
        }
        let hash = hex(&format!("{def:?}"));
        defs.insert(org.to_owned(), (def.clone(), hash.clone()));
        hash
    }

    /// The key of an answer right now; `None` when the cache cannot be used.
    async fn key(&self, ask: &Ask<'_>) -> Option<String> {
        if self.down.load(Ordering::Acquire) || !self.flush(PATIENCE).await {
            return None;
        }
        let from: Vec<Changed> = ask
            .modules
            .iter()
            .flat_map(|m| [(ask.org.to_owned(), m.clone()), (ANY.to_owned(), m.clone())])
            .collect();
        let keys: Vec<String> = from.iter().map(|c| self.generation(c)).collect();
        let mut found = self.call(PATIENCE, self.store.get(&keys)).await?;
        let new: Vec<Entry> = from
            .iter()
            .zip(&found)
            .filter(|(_, g)| g.is_none())
            .map(|(c, _)| self.fresh(c, true))
            .collect();
        if !new.is_empty() {
            self.call(PATIENCE, self.store.put(&new)).await?;
            found = self.call(PATIENCE, self.store.get(&keys)).await?;
        }
        let generations: Vec<String> = found.into_iter().collect::<Option<_>>()?;
        let all = json!([
            ask.org,
            self.def_hash(ask.org, ask.def),
            ask.what,
            ask.viewer,
            ask.query,
            from,
            generations
        ]);
        Some(format!("{}a:{}", self.prefix, hex(&all.to_string())))
    }

    async fn find<T: DeserializeOwned>(&self, key: &str) -> Option<T> {
        let keys = [key.to_owned()];
        let found = self.call(PATIENCE, self.store.get(&keys)).await?;
        serde_json::from_str(found.first()?.as_deref()?).ok()
    }

    async fn keep<T: Serialize>(&self, key: String, answer: &T) {
        let Ok(value) = serde_json::to_string(answer) else {
            return;
        };
        if value.len() > MAX_ENTRY || self.down.load(Ordering::Acquire) {
            return;
        }
        let entry = [Entry {
            key,
            value,
            ttl: TTL,
            only_new: false,
        }];
        self.call(PATIENCE, self.store.put(&entry)).await;
    }
}

/// A read whose answer may be kept. Everything the answer depends on must be in here.
pub(crate) struct Ask<'a> {
    pub org: &'a str,
    /// The organization's definition (its option labels and currency are in the answer).
    pub def: &'a Arc<PortalDef>,
    /// `list`, `board`, `summary`.
    pub what: &'static str,
    /// Every module the answer is read from, linked ones included ([`read_from`]).
    pub modules: BTreeSet<String>,
    /// Who sees the answer, as far as it makes a difference: the email a view is limited to, the platform team.
    pub viewer: Value,
    pub query: String,
}

/// `module` and the modules whose titles its records show.
pub(crate) fn read_from(module: &Module) -> impl Iterator<Item = String> + '_ {
    let links = module.fields.iter().filter(|f| f.kind == FieldType::Ref);
    links
        .filter_map(|f| f.module.clone())
        .chain([module.id.clone()])
}

/// May whole records of `module` be kept? Not when they hold `private` fields: those stay in MongoDB.
pub(crate) fn may_keep(module: &Module) -> bool {
    !module.fields.iter().any(|f| f.private)
}

/// The portal's response cache; the default is none.
#[derive(Clone, Default)]
pub struct Cache(Option<Arc<On>>);

impl Cache {
    /// The cache in the Redis at `url`. An address that cannot be used is logged, and the portal runs without.
    pub fn redis(url: &str, db: &str, def: &PortalDef) -> Self {
        match Redis::new(url) {
            Ok(store) => {
                let cache = Self::with_store(Arc::new(store), db, def);
                if let Some(on) = &cache.0 {
                    on.down.store(true, Ordering::Release); // until `run` reached it
                }
                cache
            }
            Err(e) => {
                tracing::warn!(error = %e, "REDIS_URL cannot be used; the response cache is off");
                Self::default()
            }
        }
    }

    /// A cache that keeps its answers in `store`, for the portal `def` with the database `db`.
    pub fn with_store(store: Arc<dyn Store>, db: &str, def: &PortalDef) -> Self {
        Self(Some(Arc::new(On {
            store,
            prefix: format!("dash:{VERSION}:{}:{db}:", def.id),
            db: db.to_owned(),
            modules: def.modules.iter().map(|m| m.id.clone()).collect(),
            writes: Mutex::default(),
            defs: Mutex::default(),
            down: AtomicBool::new(false),
            told: AtomicBool::new(false),
            wake: Notify::new(),
            hits: AtomicU64::new(0),
            misses: AtomicU64::new(0),
        })))
    }

    /// Notices every write the client of `options` makes to a module's records, whoever makes it. Costs the driver a
    /// second look at each command, so only with a cache.
    pub(crate) fn watch(&self, options: &mut ClientOptions) {
        if let Some(on) = self.0.clone() {
            options.command_event_handler = Some(EventHandler::callback(move |ev| on.notice(ev)));
        }
    }

    /// Tells Redis what changed. Called after every write of `records.rs`, so that another replica of this portal
    /// does not answer with what was before. Never fails: what Redis did not hear waits here.
    pub(crate) async fn flush(&self) {
        if let Some(on) = &self.0
            && !on.down.load(Ordering::Acquire)
        {
            on.flush(PATIENCE).await;
        }
    }

    /// The kept answer to `ask`, or the one of `load`, kept for the next time. Errors are never kept.
    pub(crate) async fn read<T, F>(&self, ask: &Ask<'_>, load: F) -> ApiResult<T>
    where
        T: Serialize + DeserializeOwned,
        F: Future<Output = ApiResult<T>>,
    {
        let Some(on) = &self.0 else {
            return load.await;
        };
        // First the generations, then MongoDB: see the top of this file.
        let Some(key) = on.key(ask).await else {
            return load.await;
        };
        if let Some(kept) = on.find(&key).await {
            on.hits.fetch_add(1, Ordering::Relaxed);
            return Ok(kept);
        }
        on.misses.fetch_add(1, Ordering::Relaxed);
        let answer = load.await?;
        on.keep(key, &answer).await;
        Ok(answer)
    }

    /// Keeps the connection and passes on what changed, for as long as the portal runs.
    pub(crate) async fn run(self) {
        let Some(on) = self.0 else {
            return;
        };
        loop {
            if on.down.load(Ordering::Acquire) {
                if !on.heal().await {
                    tokio::time::sleep(RETRY).await;
                }
                continue;
            }
            on.wake.notified().await;
            if !on.down.load(Ordering::Acquire) {
                on.flush(PATIENCE).await;
            }
        }
    }

    /// For `/health`: `off`, `ok` or `down`, and how many reads found their answer.
    pub(crate) fn health(&self) -> Value {
        let Some(on) = &self.0 else {
            return json!({ "status": "off" });
        };
        let status = if on.down.load(Ordering::Acquire) {
            "down"
        } else {
            "ok"
        };
        json!({ "status": status, "hits": on.hits.load(Ordering::Relaxed), "misses": on.misses.load(Ordering::Relaxed) })
    }

    #[cfg(test)]
    pub(crate) async fn heal(&self) -> bool {
        match &self.0 {
            Some(on) => on.heal().await,
            None => false,
        }
    }
}

/// A store in memory, for tests: it can break, and it can hang.
#[cfg(any(test, feature = "testing"))]
#[derive(Default)]
pub struct Memory {
    pub kept: Mutex<HashMap<String, Entry>>,
    pub broken: AtomicBool,
    pub hangs: AtomicBool,
    /// How often it was asked.
    pub asked: AtomicU64,
}

#[cfg(any(test, feature = "testing"))]
impl Memory {
    async fn answer(&self) -> Result<(), String> {
        self.asked.fetch_add(1, Ordering::Relaxed);
        if self.hangs.load(Ordering::Relaxed) {
            std::future::pending::<()>().await;
        }
        if self.broken.load(Ordering::Relaxed) {
            return Err("broken".into());
        }
        Ok(())
    }

    /// The answers kept now, as text.
    pub fn answers(&self) -> Vec<String> {
        let kept = lock(&self.kept);
        let answers = kept.values().filter(|e| e.key.contains(":a:"));
        answers.map(|e| e.value.clone()).collect()
    }
}

#[cfg(any(test, feature = "testing"))]
impl Store for Memory {
    fn get<'a>(&'a self, keys: &'a [String]) -> BoxFuture<'a, Result<Vec<Option<String>>, String>> {
        Box::pin(async move {
            self.answer().await?;
            let kept = lock(&self.kept);
            let found = keys.iter().map(|k| kept.get(k).map(|e| e.value.clone()));
            Ok(found.collect())
        })
    }

    fn put<'a>(&'a self, entries: &'a [Entry]) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            self.answer().await?;
            let mut kept = lock(&self.kept);
            for e in entries {
                if !(e.only_new && kept.contains_key(&e.key)) {
                    kept.insert(e.key.clone(), e.clone());
                }
            }
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mongodb::bson::doc;

    fn of(name: &str, on: &str, c: Document) -> Vec<String> {
        let modules = ["deals", "notes"].map(str::to_owned).into();
        changes("db", &modules, name, on, &c)
            .into_iter()
            .map(|(org, module)| format!("{org}/{module}"))
            .collect()
    }

    #[test]
    fn reads_what_a_command_changes() {
        let insert = doc! { "insert": "deals", "documents": [{ "orgId": "a" }, { "orgId": "b" }, { "orgId": "a" }] };
        assert_eq!(of("insert", "db", insert.clone()), ["a/deals", "b/deals"]);
        assert!(of("insert", "other", insert).is_empty());
        let update = doc! { "update": "notes", "updates": [{ "q": { "_id": 1, "orgId": "a" } }, { "q": { "_id": 2 } }] };
        assert_eq!(of("update", "db", update), ["*/notes", "a/notes"]);
        let delete =
            doc! { "delete": "deals", "deletes": [{ "q": { "orgId": { "$in": ["a"] } } }] };
        assert_eq!(of("delete", "db", delete), ["*/deals"]);
        let modify = doc! { "findAndModify": "deals", "query": { "orgId": "a" } };
        assert_eq!(of("findAndModify", "db", modify), ["a/deals"]);
        assert_eq!(of("drop", "db", doc! { "drop": "deals" }), ["*/deals"]);
        for (name, on) in [("bulkWrite", "admin"), ("dropDatabase", "db")] {
            assert_eq!(of(name, on, doc! { name: 1 }), ["*/deals", "*/notes"]);
        }
        let merge =
            doc! { "aggregate": "x", "pipeline": [{ "$match": {} }, { "$merge": "deals" }] };
        assert_eq!(of("aggregate", "db", merge).len(), 2);
        for (name, c) in [
            (
                "aggregate",
                doc! { "aggregate": "deals", "pipeline": [{ "$match": {} }] },
            ),
            ("find", doc! { "find": "deals", "filter": { "orgId": "a" } }),
            ("insert", doc! { "insert": "_outbox", "documents": [{}] }),
        ] {
            assert!(of(name, "db", c).is_empty(), "{name}");
        }
    }

    #[test]
    fn writes_that_never_report_back_count_as_done() {
        let mut w = Writes::default();
        let then = Instant::now();
        let changed = |org: &str| BTreeSet::from([(org.to_owned(), "deals".to_owned())]);
        let flight = Flight {
            since: then,
            changes: changed("a"),
            commits: None,
        };
        w.flying.insert(1, flight);
        w.open.insert("tx".into(), (then, changed("b")));
        w.give_up(then);
        assert!(w.waiting.is_empty());
        w.give_up(then + LOST + Duration::from_secs(1));
        assert_eq!(w.waiting.len(), 2);
        assert!(w.flying.is_empty() && w.open.is_empty());
    }

    #[test]
    fn many_waiting_changes_become_one_per_module() {
        let mut w = Writes::default();
        let all = (0..=WAITING_MAX).map(|n| (format!("org{n}"), "deals".to_owned()));
        w.done(all.collect());
        let left: Vec<&Changed> = w.waiting.keys().collect();
        assert_eq!(left, [&("*".to_owned(), "deals".to_owned())]);
    }

    #[tokio::test]
    async fn an_address_that_is_wrong_switches_it_off() {
        let def = PortalDef::parse(crate::testdata::SAMPLE).unwrap();
        for bad in ["", "http://x", "redis://:secret@host:port"] {
            assert_eq!(Cache::redis(bad, "db", &def).health()["status"], "off");
            let why = Redis::new(bad).err().unwrap();
            assert!(!why.contains("secret"), "{why}");
        }
        // One that could be right is used once it answered.
        let cache = Cache::redis("redis://127.0.0.1:1/0", "db", &def);
        assert_eq!(cache.health()["status"], "down");
        assert!(!cache.heal().await);
    }

    /// Against a real Redis (`TEST_REDIS_URL`, set in CI); without one there is nothing to test.
    #[tokio::test]
    async fn speaks_to_redis() {
        let Ok(url) = std::env::var("TEST_REDIS_URL") else {
            return;
        };
        let store = Redis::new(&url).unwrap();
        let id = uuid::Uuid::new_v4().simple().to_string();
        let keys = ["a", "b", "c"].map(|k| format!("dash:test:{id}:{k}"));
        let entry = |n: usize, value: &str, only_new| Entry {
            key: keys[n].clone(),
            value: value.into(),
            ttl: Duration::from_secs(30),
            only_new,
        };
        let texts = [entry(0, "one \u{20b9}", false), entry(1, "two", true)];
        store.put(&texts).await.unwrap();
        store
            .put(&[entry(1, "not this", true), entry(0, "three", false)])
            .await
            .unwrap();
        let found = store.get(&keys).await.unwrap();
        assert_eq!(found, [Some("three".into()), Some("two".into()), None]);
        let mut con = store.0.clone();
        let left: i64 = redis::cmd("TTL")
            .arg(&keys[1])
            .query_async(&mut con)
            .await
            .unwrap();
        assert!((1..=30).contains(&left), "{left}");
        let def = PortalDef::parse(crate::testdata::SAMPLE).unwrap();
        let cache = Cache::redis(&url, &id, &def);
        assert!(cache.heal().await);
        assert_eq!(cache.health()["status"], "ok");
    }
}
