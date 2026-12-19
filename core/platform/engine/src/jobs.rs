//! Background jobs (README "Background jobs"): long work a person starts (find leads, recalculate scores, import a
//! sheet) that runs in steps, shows its progress, and can be cancelled, retried and dismissed. Jobs are kept per
//! organization in `_jobs` for 30 days after they finish.
//!
//! A portal declares its kinds in `Extension::jobs`: [`JobKind::new`] with a step function the engine calls again
//! and again (each call does a slice of the work and says where to go on, [`Step::more`], or that it is finished,
//! [`Step::done`]), or [`JobKind::manual`] for work the extension runs itself and reports with
//! [`Jobs::report`]. Steps run on one replica at a time (a two-minute lease), so a job survives a restart: another
//! replica takes it over from the last cursor.
//!
//! ```ignore
//! fn jobs(self: Arc<Self>) -> Vec<JobKind> {
//!     vec![JobKind::new("lead-rescore", |ctx: JobCtx| async move {
//!         let page = ctx.cursor.as_ref().and_then(Value::as_u64).unwrap_or(0);
//!         let (done, scored) = rescore_page(&ctx.records, &ctx.org, page).await?;
//!         let step = if done { Step::done() } else { Step::more(json!(page + 1)) };
//!         Ok(step.succeeded(scored))
//!     }).max_running_per_person(2)]
//! }
//! // In a route: records.jobs().start(&org, NewJob::new("lead-rescore", "Rescore leads", &user.email)).await?
//! ```

use crate::error::{ApiError, ApiResult};
use crate::extension::BoxFuture;
use crate::http::{AppState, limited};
use crate::live::{Audience, LiveEvent};
use crate::mcp::McpTool;
use crate::records::{Actor, Records};
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures::TryStreamExt;
use mongodb::bson::{Bson, DateTime, Document, doc};
use mongodb::options::{IndexOptions, ReturnDocument};
use mongodb::{Collection, IndexModel};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::collections::HashMap;
use std::future::Future;
use std::sync::Arc;
use std::time::Duration;

pub const JOBS: &str = "_jobs";
/// How long a replica holds a job while it runs one step.
pub const LEASE: Duration = Duration::from_secs(120);
/// The longest one step may take by default (less than the lease).
pub const STEP_TIMEOUT: Duration = Duration::from_secs(100);
/// Failed items a job keeps (the first).
pub const MAX_FAILURES: i32 = 20;
const KEEP_DAYS: u64 = 30;
const WORKERS: usize = 4;
const IDLE: Duration = Duration::from_secs(2);

pub const RUNNING: &str = "running";
pub const COMPLETED: &str = "completed";
pub const FAILED: &str = "failed";
pub const CANCELLED: &str = "cancelled";
const STATUSES: [&str; 4] = [RUNNING, COMPLETED, FAILED, CANCELLED];

type StepFn = Arc<dyn Fn(JobCtx) -> BoxFuture<'static, Result<Step, String>> + Send + Sync>;

/// A kind of job a portal runs (`Extension::jobs`).
#[derive(Clone)]
pub struct JobKind {
    pub(crate) kind: String,
    step: Option<StepFn>,
    pub(crate) shared: bool,
    max_running_per_person: u32,
    step_timeout: Duration,
}

impl std::fmt::Debug for JobKind {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("JobKind")
            .field("kind", &self.kind)
            .field("stepped", &self.step.is_some())
            .field("shared", &self.shared)
            .finish_non_exhaustive()
    }
}

impl JobKind {
    /// A job the engine runs by calling `step` until it answers [`Step::done`] (or an error, which fails the job).
    pub fn new<F, Fut>(kind: &str, step: F) -> Self
    where
        F: Fn(JobCtx) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = Result<Step, String>> + Send + 'static,
    {
        Self {
            step: Some(Arc::new(move |ctx| -> BoxFuture<'static, _> {
                Box::pin(step(ctx))
            })),
            ..Self::manual(kind)
        }
    }

    /// A job the extension runs itself, reporting with [`Jobs::report`] and [`Jobs::fail`].
    pub fn manual(kind: &str) -> Self {
        Self {
            kind: kind.to_owned(),
            step: None,
            shared: false,
            max_running_per_person: 0,
            step_timeout: STEP_TIMEOUT,
        }
    }

    /// Everyone in the organization sees these jobs (by default only the person who started one, and admins).
    pub fn shared(mut self) -> Self {
        self.shared = true;
        self
    }

    /// At most `n` running jobs of this kind per person (0, the default: no limit).
    pub fn max_running_per_person(mut self, n: u32) -> Self {
        self.max_running_per_person = n;
        self
    }

    /// The longest one step may take, at most 110 seconds (default 100).
    pub fn step_timeout(mut self, d: Duration) -> Self {
        self.step_timeout = d.min(Duration::from_secs(110));
        self
    }
}

/// Checks the kinds at startup: valid, unique names.
pub(crate) fn check(kinds: &[JobKind]) -> Result<(), String> {
    let mut seen = std::collections::HashSet::new();
    for k in kinds {
        if !crate::extension::valid_name(&k.kind) {
            return Err(format!(
                "job kind \"{}\": use lowercase words joined by - or . (2 to 64 characters)",
                k.kind
            ));
        }
        if !seen.insert(k.kind.as_str()) {
            return Err(format!("job kind \"{}\" is declared twice", k.kind));
        }
    }
    Ok(())
}

/// What one step of a job gets.
#[derive(Clone)]
pub struct JobCtx {
    pub records: Records,
    pub org: String,
    pub id: String,
    pub kind: String,
    /// What the job was started with.
    pub params: Value,
    /// Where the last step said to go on (`None` for the first step).
    pub cursor: Option<Value>,
    pub started_by: String,
    pub total: Option<u64>,
    pub succeeded: u64,
    pub failed: u64,
}

impl JobCtx {
    /// Writes made by the job are made as the person who started it.
    pub fn actor(&self) -> Actor {
        Actor::person(&self.started_by)
    }

    /// Was the job cancelled meanwhile? A long step may check between items and stop early.
    pub async fn cancelled(&self) -> bool {
        self.records.jobs().cancelled(&self.org, &self.id).await
    }
}

/// The outcome of one step, or a report of a manual job: counts to add, where to go on, and whether it is done.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Step {
    done: bool,
    cursor: Option<Value>,
    succeeded: u64,
    failed: u64,
    failures: Vec<(String, String)>,
    stats: Vec<(String, i64)>,
    total: Option<u64>,
    result: Option<Value>,
}

impl Step {
    /// There is more to do: the next step starts from `cursor`.
    pub fn more(cursor: Value) -> Self {
        Self {
            cursor: Some(cursor),
            ..Self::default()
        }
    }

    /// Only counts (a manual job's progress): neither a cursor nor the end.
    pub fn progress() -> Self {
        Self::default()
    }

    /// The job is finished.
    pub fn done() -> Self {
        Self {
            done: true,
            ..Self::default()
        }
    }

    /// These counts, and it goes on from `cursor`.
    pub(crate) fn go_on(mut self, cursor: Value) -> Self {
        self.cursor = Some(cursor);
        self
    }

    /// These counts, and the job is finished.
    pub(crate) fn finished(mut self) -> Self {
        self.done = true;
        self
    }

    /// `n` more items worked.
    pub fn succeeded(mut self, n: u64) -> Self {
        self.succeeded += n;
        self
    }

    /// `n` more items failed (without saying why).
    pub fn failed(mut self, n: u64) -> Self {
        self.failed += n;
        self
    }

    /// One item failed and why: counted, and kept among the first 20.
    pub fn failure(mut self, item: impl Into<String>, error: impl Into<String>) -> Self {
        self.failed += 1;
        self.failures.push((item.into(), error.into()));
        self
    }

    /// Adds `n` to a named count shown with the job (`found`, `duplicates`, `skipped`).
    pub fn stat(mut self, key: &str, n: i64) -> Self {
        self.stats.push((key.to_owned(), n));
        self
    }

    /// How many items there are in all (the progress bar's 100 %).
    pub fn total(mut self, n: u64) -> Self {
        self.total = Some(n);
        self
    }

    /// The job's answer (shown when it is done; a list of saved ids, a summary).
    pub fn result(mut self, v: Value) -> Self {
        self.result = Some(v);
        self
    }
}

/// A job to start.
#[derive(Debug, Clone)]
pub struct NewJob {
    kind: String,
    label: String,
    by: String,
    params: Value,
    url: Option<String>,
    total: Option<u64>,
}

impl NewJob {
    /// A job of `kind` (declared in `Extension::jobs`), shown as `label`, started by `by` (an email).
    pub fn new(kind: &str, label: &str, by: &str) -> Self {
        Self {
            kind: kind.to_owned(),
            label: label.chars().take(200).collect(),
            by: by.to_owned(),
            params: Value::Null,
            url: None,
            total: None,
        }
    }

    /// What the steps get as `ctx.params` (kept for a retry).
    pub fn params(mut self, v: Value) -> Self {
        self.params = v;
        self
    }

    /// The portal page that shows the job's outcome (a path such as `/leads?search=…`).
    pub fn url(mut self, u: &str) -> Self {
        self.url = Some(u.to_owned());
        self
    }

    /// How many items there are, when known up front.
    pub fn total(mut self, n: u64) -> Self {
        self.total = Some(n);
        self
    }
}

/// A job as the API shows it.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    pub id: String,
    pub kind: String,
    pub label: String,
    /// The page it was started from, or "".
    pub url: String,
    pub status: String,
    /// 0 while unknown.
    pub total: u64,
    pub succeeded: u64,
    pub failed: u64,
    /// 0 to 1, or null while the total is unknown (0).
    pub percent: Option<f64>,
    /// The first 20 failed items: `{ id, message }`.
    pub failures: Vec<Value>,
    pub stats: Map<String, Value>,
    pub params: Value,
    pub result: Value,
    /// Why it failed or was cancelled, else "".
    pub error_message: String,
    pub started_by: String,
    pub retry_of: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub finished_at: Option<String>,
    pub dismissed: bool,
    /// Started by the viewer.
    pub mine: bool,
    /// The viewer may cancel it (running, and theirs or they are an admin).
    pub can_cancel: bool,
}

fn iso(d: &Document, key: &str) -> Option<String> {
    d.get_datetime(key)
        .ok()
        .and_then(|t| t.try_to_rfc3339_string().ok())
}

fn json_text(d: &Document, key: &str) -> Value {
    d.get_str(key)
        .ok()
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or(Value::Null)
}

#[allow(clippy::cast_sign_loss, clippy::cast_precision_loss)]
impl Job {
    fn from_doc(d: &Document) -> Self {
        let n = |k: &str| d.get_i64(k).unwrap_or(0).max(0) as u64;
        let total = n("total");
        let status = d.get_str("status").unwrap_or(RUNNING).to_owned();
        let (succeeded, failed) = (n("succeeded"), n("failed"));
        let percent = if status == COMPLETED {
            Some(1.0)
        } else {
            (total > 0).then(|| ((succeeded + failed) as f64 / total as f64).min(1.0))
        };
        Self {
            id: d.get_str("_id").unwrap_or_default().to_owned(),
            kind: d.get_str("kind").unwrap_or_default().to_owned(),
            label: d.get_str("label").unwrap_or_default().to_owned(),
            url: d.get_str("url").unwrap_or_default().to_owned(),
            status,
            total,
            succeeded,
            failed,
            percent,
            failures: d
                .get_array("failures")
                .map(|a| a.iter().map(|f| f.clone().into_relaxed_extjson()).collect())
                .unwrap_or_default(),
            stats: match d.get("stats").cloned().map(Bson::into_relaxed_extjson) {
                Some(Value::Object(m)) => m,
                _ => Map::new(),
            },
            params: json_text(d, "params"),
            result: json_text(d, "result"),
            error_message: d.get_str("errorMessage").unwrap_or_default().to_owned(),
            started_by: d.get_str("startedBy").unwrap_or_default().to_owned(),
            retry_of: d.get_str("retryOf").ok().map(str::to_owned),
            created_at: iso(d, "createdAt").unwrap_or_default(),
            updated_at: iso(d, "updatedAt").unwrap_or_default(),
            finished_at: iso(d, "finishedAt"),
            dismissed: d.get_datetime("dismissedAt").is_ok(),
            mine: false,
            can_cancel: false,
        }
    }

    /// The job as `email` sees it.
    pub fn for_viewer(mut self, email: &str, admin: bool) -> Self {
        self.mine = self.started_by == email;
        self.can_cancel = self.status == RUNNING && (self.mine || admin);
        self
    }

    fn json(&self) -> Value {
        serde_json::to_value(self).unwrap_or(Value::Null)
    }
}

/// [`Job::for_viewer`] on a job's JSON (a live event).
pub(crate) fn for_viewer(mut job: Value, email: &str, admin: bool) -> Value {
    let mine = job["startedBy"].as_str() == Some(email);
    let running = job["status"].as_str() == Some(RUNNING);
    job["mine"] = json!(mine);
    job["canCancel"] = json!(running && (mine || admin));
    job
}

/// Which jobs to list.
#[derive(Debug, Clone, Default)]
pub struct JobQuery {
    pub kind: Option<String>,
    pub status: Option<String>,
    /// Only the viewer's own jobs.
    pub mine: bool,
    /// Include dismissed jobs.
    pub dismissed: bool,
    pub page: u64,
    pub page_size: i64,
}

/// The organization's jobs: `records.jobs()`.
pub struct Jobs<'a> {
    records: &'a Records,
}

impl Records {
    /// Background jobs of this portal.
    pub fn jobs(&self) -> Jobs<'_> {
        Jobs { records: self }
    }
}

pub(crate) async fn ensure_indexes(db: &mongodb::Database) -> Result<(), mongodb::error::Error> {
    db.collection::<Document>(JOBS)
        .create_indexes([
            IndexModel::builder()
                .keys(doc! { "orgId": 1, "createdAt": -1 })
                .build(),
            IndexModel::builder()
                .keys(doc! { "status": 1, "kind": 1, "stepAt": 1 })
                .build(),
            IndexModel::builder()
                .keys(doc! { "orgId": 1, "kind": 1, "startedBy": 1, "status": 1 })
                .build(),
            IndexModel::builder()
                .keys(doc! { "finishedAt": 1 })
                .options(
                    IndexOptions::builder()
                        .expire_after(Duration::from_secs(KEEP_DAYS * 86_400))
                        .build(),
                )
                .build(),
        ])
        .await?;
    Ok(())
}

fn to_text(v: &Value) -> Bson {
    if v.is_null() {
        Bson::Null
    } else {
        Bson::String(v.to_string())
    }
}

fn later(d: Duration) -> DateTime {
    #[allow(clippy::cast_possible_truncation)]
    DateTime::from_millis(DateTime::now().timestamp_millis() + d.as_millis() as i64)
}

impl Jobs<'_> {
    fn coll(&self) -> Collection<Document> {
        self.records.db.collection(JOBS)
    }

    fn kind(&self, kind: &str) -> ApiResult<&JobKind> {
        self.records
            .hooks
            .job(kind)
            .ok_or_else(|| ApiError::bad_request(format!("No job kind {kind} in this portal.")))
    }

    /// Who sees a job's live events.
    fn audience(&self, job: &Job) -> Audience {
        if self.records.hooks.job(&job.kind).is_some_and(|k| k.shared) {
            Audience::everyone()
        } else {
            Audience::people([job.started_by.clone()])
        }
    }

    async fn push(&self, org: &str, job: &Job) {
        self.records
            .live
            .send(LiveEvent {
                org: org.to_owned(),
                name: "job".into(),
                data: job.json(),
                audience: self.audience(job),
            })
            .await;
    }

    /// Starts a job; the engine runs a stepped kind's steps on its workers. 429 when the person already runs the
    /// kind's maximum.
    pub async fn start(&self, org: &str, new: NewJob) -> ApiResult<Job> {
        self.start_retry(org, new, None).await
    }

    async fn start_retry(&self, org: &str, new: NewJob, retry_of: Option<&str>) -> ApiResult<Job> {
        let kind = self.kind(&new.kind)?;
        if kind.max_running_per_person > 0 {
            let running = self
                .coll()
                .count_documents(doc! { "orgId": org, "kind": &new.kind, "startedBy": &new.by, "status": RUNNING })
                .await?;
            if running >= u64::from(kind.max_running_per_person) {
                return Err(ApiError::new(
                    StatusCode::TOO_MANY_REQUESTS,
                    format!(
                        "You already have {running} of these running. Wait for one to finish or cancel it."
                    ),
                ));
            }
        }
        let now = DateTime::now();
        #[allow(clippy::cast_possible_wrap)]
        let row = doc! {
            "_id": uuid::Uuid::new_v4().simple().to_string(),
            "orgId": org,
            "kind": &new.kind,
            "label": &new.label,
            "url": new.url.clone().unwrap_or_default(),
            "status": RUNNING,
            "params": to_text(&new.params),
            "cursor": Bson::Null,
            "total": new.total.unwrap_or(0) as i64,
            "succeeded": 0_i64,
            "failed": 0_i64,
            "failures": [],
            "stats": {},
            "result": Bson::Null,
            "errorMessage": "",
            "startedBy": &new.by,
            "retryOf": retry_of.map_or(Bson::Null, |r| Bson::String(r.to_owned())),
            "createdAt": now,
            "updatedAt": now,
            "stepAt": now,
            "finishedAt": Bson::Null,
            "dismissedAt": Bson::Null,
            "leaseOwner": Bson::Null,
            "leaseUntil": Bson::Null,
        };
        self.coll().insert_one(&row).await?;
        let job = Job::from_doc(&row);
        self.push(org, &job).await;
        self.records.jobs_wake.notify_one();
        Ok(job)
    }

    /// A job of the organization.
    pub async fn get(&self, org: &str, id: &str) -> ApiResult<Option<Job>> {
        Ok(self
            .coll()
            .find_one(doc! { "_id": id, "orgId": org })
            .await?
            .as_ref()
            .map(Job::from_doc))
    }

    /// Was the job cancelled (or is it gone)?
    pub async fn cancelled(&self, org: &str, id: &str) -> bool {
        match self.get(org, id).await {
            Ok(Some(j)) => j.status == CANCELLED,
            Ok(None) => true,
            Err(_) => false,
        }
    }

    /// The filter of jobs `email` may see: everything for an admin, else their own and shared kinds'.
    fn visible(&self, org: &str, email: &str, admin: bool) -> Document {
        if admin {
            return doc! { "orgId": org };
        }
        let shared: Vec<&str> = self
            .records
            .hooks
            .jobs
            .iter()
            .filter(|k| k.shared)
            .map(|k| k.kind.as_str())
            .collect();
        doc! { "orgId": org, "$or": [{ "startedBy": email }, { "kind": { "$in": shared } }] }
    }

    /// The jobs `email` may see, newest first.
    pub async fn list(
        &self,
        org: &str,
        email: &str,
        admin: bool,
        q: &JobQuery,
    ) -> ApiResult<(Vec<Job>, u64)> {
        let mut filter = self.visible(org, email, admin);
        if let Some(k) = q.kind.as_deref().filter(|k| !k.is_empty()) {
            filter.insert("kind", k);
        }
        if let Some(s) = q.status.as_deref().filter(|s| !s.is_empty()) {
            if !STATUSES.contains(&s) {
                return Err(ApiError::bad_request(
                    "status must be running, completed, failed or cancelled.",
                ));
            }
            filter.insert("status", s);
        }
        if q.mine {
            filter.insert("startedBy", email);
        }
        if !q.dismissed {
            filter.insert("dismissedAt", Bson::Null);
        }
        let size = q.page_size.clamp(1, 100);
        let page = q.page.clamp(1, 10_000);
        let total = self.coll().count_documents(filter.clone()).await?;
        #[allow(clippy::cast_sign_loss)]
        let rows: Vec<Document> = self
            .coll()
            .find(filter)
            .sort(doc! { "createdAt": -1, "_id": -1 })
            .skip((page - 1) * size as u64)
            .limit(size)
            .await?
            .try_collect()
            .await?;
        Ok((
            rows.iter()
                .map(|d| Job::from_doc(d).for_viewer(email, admin))
                .collect(),
            total,
        ))
    }

    /// A job `email` may see.
    async fn seen(&self, org: &str, id: &str, email: &str, admin: bool) -> ApiResult<Job> {
        let mut filter = self.visible(org, email, admin);
        filter.insert("_id", id);
        self.coll()
            .find_one(filter)
            .await?
            .as_ref()
            .map(|d| Job::from_doc(d).for_viewer(email, admin))
            .ok_or_else(|| ApiError::not_found("This job does not exist."))
    }

    /// Cancels a running job: by the person who started it or an admin. Its steps stop at the next one.
    pub async fn cancel(&self, org: &str, id: &str, email: &str, admin: bool) -> ApiResult<Job> {
        let job = self.seen(org, id, email, admin).await?;
        if job.status != RUNNING {
            return Err(ApiError::new(
                StatusCode::CONFLICT,
                "This job is no longer running.",
            ));
        }
        if !job.can_cancel {
            return Err(ApiError::forbidden(
                "Only the person who started this job or an admin can cancel it.",
            ));
        }
        self.finish(org, id, CANCELLED, Some(&format!("Cancelled by {email}.")))
            .await?;
        self.seen(org, id, email, admin).await
    }

    /// Starts the job again with the same parameters (a new job that names the old one); not while it runs.
    pub async fn retry(&self, org: &str, id: &str, email: &str, admin: bool) -> ApiResult<Job> {
        let job = self.seen(org, id, email, admin).await?;
        if job.status == RUNNING {
            return Err(ApiError::new(
                StatusCode::CONFLICT,
                "This job is still running. Cancel it first.",
            ));
        }
        if !job.mine && !admin {
            return Err(ApiError::forbidden(
                "Only the person who started this job or an admin can run it again.",
            ));
        }
        let mut new = NewJob::new(&job.kind, &job.label, email).params(job.params.clone());
        new.url = Some(job.url.clone()).filter(|u| !u.is_empty());
        new.total = Some(job.total).filter(|t| *t > 0);
        Ok(self
            .start_retry(org, new, Some(&job.id))
            .await?
            .for_viewer(email, admin))
    }

    /// Hides a finished job from the list (it stays readable by id): its starter or an admin.
    pub async fn dismiss(&self, org: &str, id: &str, email: &str, admin: bool) -> ApiResult<Job> {
        let job = self.seen(org, id, email, admin).await?;
        if job.status == RUNNING {
            return Err(ApiError::new(
                StatusCode::CONFLICT,
                "A running job cannot be dismissed. Cancel it first.",
            ));
        }
        if !job.mine && !admin {
            return Err(ApiError::forbidden(
                "Only the person who started this job or an admin can dismiss it.",
            ));
        }
        self.coll()
            .update_one(
                doc! { "_id": id, "orgId": org },
                doc! { "$set": { "dismissedAt": DateTime::now() } },
            )
            .await?;
        self.seen(org, id, email, admin).await
    }

    /// Hides every finished job `email` started; how many.
    pub async fn dismiss_finished(&self, org: &str, email: &str) -> ApiResult<u64> {
        let res = self
            .coll()
            .update_many(
                doc! { "orgId": org, "startedBy": email, "status": { "$ne": RUNNING }, "dismissedAt": Bson::Null },
                doc! { "$set": { "dismissedAt": DateTime::now() } },
            )
            .await?;
        Ok(res.modified_count)
    }

    /// Adds a step's counts to a running job (a manual job's progress, or a step of the engine's workers); a
    /// [`Step::done`] completes it. `None` when the job is not running any more (cancelled meanwhile).
    pub async fn report(&self, org: &str, id: &str, step: Step) -> ApiResult<Option<Job>> {
        self.apply(org, id, &step, None).await
    }

    /// Fails a running job with a message for people.
    pub async fn fail(&self, org: &str, id: &str, message: &str) -> ApiResult<Option<Job>> {
        self.finish(org, id, FAILED, Some(message)).await
    }

    /// Changes the answer of a finished job.
    pub(crate) async fn answer(&self, org: &str, id: &str, result: &Value) -> ApiResult<()> {
        let set = doc! { "$set": { "result": to_text(result), "updatedAt": DateTime::now() } };
        let after = self
            .coll()
            .find_one_and_update(doc! { "_id": id, "orgId": org }, set)
            .return_document(ReturnDocument::After)
            .await?;
        if let Some(d) = &after {
            self.push(org, &Job::from_doc(d)).await;
        }
        Ok(())
    }

    async fn finish(
        &self,
        org: &str,
        id: &str,
        status: &str,
        message: Option<&str>,
    ) -> ApiResult<Option<Job>> {
        let now = DateTime::now();
        let message: Option<String> = message.map(|m| m.chars().take(1000).collect());
        let done = self
            .coll()
            .find_one_and_update(
                doc! { "_id": id, "orgId": org, "status": RUNNING },
                doc! { "$set": {
                    "status": status, "finishedAt": now, "updatedAt": now,
                    "errorMessage": message.map_or(Bson::Null, Bson::String),
                    "leaseOwner": Bson::Null, "leaseUntil": Bson::Null,
                } },
            )
            .return_document(ReturnDocument::After)
            .await?;
        let job = done.as_ref().map(Job::from_doc);
        if let Some(j) = &job {
            self.push(org, j).await;
        }
        Ok(job)
    }

    /// Applies a step; with `lease`, only while this replica still holds the job.
    async fn apply(
        &self,
        org: &str,
        id: &str,
        step: &Step,
        lease: Option<&str>,
    ) -> ApiResult<Option<Job>> {
        let now = DateTime::now();
        let mut filter = doc! { "_id": id, "orgId": org, "status": RUNNING };
        if let Some(owner) = lease {
            filter.insert("leaseOwner", owner);
        }
        #[allow(clippy::cast_possible_wrap)]
        let mut inc = doc! { "succeeded": step.succeeded as i64, "failed": step.failed as i64 };
        let mut stats: HashMap<String, i64> = HashMap::new();
        for (k, n) in &step.stats {
            *stats.entry(k.replace(['.', '$'], "_")).or_default() += n;
        }
        for (k, n) in stats {
            inc.insert(format!("stats.{k}"), n);
        }
        let mut set = doc! { "updatedAt": now, "stepAt": now, "leaseOwner": Bson::Null, "leaseUntil": Bson::Null };
        if let Some(c) = &step.cursor {
            set.insert("cursor", to_text(c));
        }
        if let Some(t) = step.total {
            #[allow(clippy::cast_possible_wrap)]
            set.insert("total", t as i64);
        }
        if let Some(r) = &step.result {
            set.insert("result", to_text(r));
        }
        if step.done {
            set.insert("status", COMPLETED);
            set.insert("finishedAt", now);
        }
        let mut update = doc! { "$inc": inc, "$set": set };
        if !step.failures.is_empty() {
            let items: Vec<Document> = step
                .failures
                .iter()
                .map(|(item, error)| {
                    doc! {
                        "id": item.chars().take(200).collect::<String>(),
                        "message": error.chars().take(500).collect::<String>(),
                    }
                })
                .collect();
            update.insert(
                "$push",
                doc! { "failures": { "$each": items, "$slice": MAX_FAILURES } },
            );
        }
        let after = self
            .coll()
            .find_one_and_update(filter, update)
            .return_document(ReturnDocument::After)
            .await?;
        let job = after.as_ref().map(Job::from_doc);
        if let Some(j) = &job {
            self.push(org, j).await;
        }
        Ok(job)
    }

    /// Takes the next running job of a stepped kind whose lease is free, for one step.
    async fn claim(&self, kinds: &[String]) -> ApiResult<Option<Document>> {
        let now = DateTime::now();
        Ok(self
            .coll()
            .find_one_and_update(
                doc! {
                    "status": RUNNING,
                    "kind": { "$in": kinds },
                    "$or": [{ "leaseUntil": Bson::Null }, { "leaseUntil": { "$lt": now } }],
                },
                doc! { "$set": { "leaseOwner": crate::instance(), "leaseUntil": later(LEASE) } },
            )
            .sort(doc! { "stepAt": 1 })
            .return_document(ReturnDocument::After)
            .await?)
    }

    /// Runs one step of one job, if any is waiting. True when a step ran.
    pub(crate) async fn step_once(&self) -> ApiResult<bool> {
        let kinds: Vec<String> = self
            .records
            .hooks
            .all_jobs()
            .filter(|k| k.step.is_some())
            .map(|k| k.kind.clone())
            .collect();
        if kinds.is_empty() {
            return Ok(false);
        }
        let Some(row) = self.claim(&kinds).await? else {
            return Ok(false);
        };
        let job = Job::from_doc(&row);
        let org = row.get_str("orgId").unwrap_or_default().to_owned();
        let Some(kind) = self.records.hooks.job(&job.kind).cloned() else {
            return Ok(false);
        };
        let Some(step_fn) = kind.step.clone() else {
            return Ok(false);
        };
        let ctx = JobCtx {
            records: self.records.clone(),
            org: org.clone(),
            id: job.id.clone(),
            kind: job.kind.clone(),
            params: job.params.clone(),
            cursor: Some(json_text(&row, "cursor")).filter(|c| !c.is_null()),
            started_by: job.started_by.clone(),
            total: Some(job.total).filter(|t| *t > 0),
            succeeded: job.succeeded,
            failed: job.failed,
        };
        let run = tokio::spawn(step_fn(ctx));
        let outcome = match tokio::time::timeout(kind.step_timeout, run).await {
            Ok(Ok(Ok(step))) => Ok(step),
            Ok(Ok(Err(why))) => Err(why),
            Ok(Err(panic)) => {
                tracing::error!(error = %panic, job = %job.id, kind = %job.kind, "a job step panicked");
                let why = panic.to_string();
                crate::screen_errors::server(self.records, "JobError", &job.kind, &why).await;
                Err("The job stopped because of an error on our side.".to_owned())
            }
            Err(_) => Err(format!(
                "A step took longer than {} seconds.",
                kind.step_timeout.as_secs()
            )),
        };
        match outcome {
            Ok(step) => {
                self.apply(&org, &job.id, &step, Some(crate::instance()))
                    .await?;
            }
            Err(why) => {
                self.finish(&org, &job.id, FAILED, Some(&why)).await?;
            }
        }
        Ok(true)
    }
}

/// Runs every waiting step now, one after another (tests; at most 10 000 steps). How many ran.
pub async fn run_pending(records: &Records) -> usize {
    let mut n = 0;
    while n < 10_000 {
        match records.jobs().step_once().await {
            Ok(true) => n += 1,
            Ok(false) => break,
            Err(e) => {
                tracing::warn!(error = %e.message, "a job step failed");
                break;
            }
        }
    }
    n
}

/// The job workers of `serve`: each takes a step of the oldest waiting job, again and again.
pub async fn run(records: Records) {
    for _ in 0..WORKERS {
        let records = records.clone();
        tokio::spawn(async move {
            loop {
                match records.jobs().step_once().await {
                    Ok(true) => {}
                    Ok(false) => {
                        tokio::select! {
                            () = records.jobs_wake.notified() => {}
                            () = tokio::time::sleep(IDLE) => {}
                        }
                    }
                    Err(e) => {
                        tracing::warn!(error = %e.message, "running a job step failed");
                        tokio::time::sleep(IDLE).await;
                    }
                }
            }
        });
    }
}

// HTTP routes

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/jobs", get(list))
        .route("/o/{org}/jobs/dismiss-finished", post(dismiss_finished))
        .route("/o/{org}/jobs/{id}", get(read))
        .route("/o/{org}/jobs/{id}/cancel", post(cancel))
        .route("/o/{org}/jobs/{id}/retry", post(retry))
        .route("/o/{org}/jobs/{id}/dismiss", post(dismiss))
}

async fn viewer(s: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<(String, bool)> {
    let (user, access) = s.org(headers, org).await?;
    let admin = !limited(&user, &access);
    Ok((user.email, admin))
}

fn flag(q: &HashMap<String, String>, key: &str) -> bool {
    q.get(key).is_some_and(|v| v == "1" || v == "true")
}

async fn list(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<HashMap<String, String>>,
) -> ApiResult<Json<Value>> {
    let (email, admin) = viewer(&s, &headers, &org).await?;
    let page = q.get("page").and_then(|p| p.parse().ok()).unwrap_or(1);
    let page_size = q.get("pageSize").and_then(|p| p.parse().ok()).unwrap_or(25);
    let query = JobQuery {
        kind: q.get("kind").cloned(),
        status: q.get("status").cloned(),
        mine: flag(&q, "mine"),
        dismissed: flag(&q, "dismissed"),
        page,
        page_size,
    };
    let (items, total) = s.records.jobs().list(&org, &email, admin, &query).await?;
    Ok(Json(
        json!({ "items": items, "total": total, "page": page.clamp(1, 10_000), "pageSize": page_size.clamp(1, 100) }),
    ))
}

async fn read(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Job>> {
    let (email, admin) = viewer(&s, &headers, &org).await?;
    Ok(Json(s.records.jobs().seen(&org, &id, &email, admin).await?))
}

async fn cancel(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Job>> {
    let (email, admin) = viewer(&s, &headers, &org).await?;
    Ok(Json(
        s.records.jobs().cancel(&org, &id, &email, admin).await?,
    ))
}

async fn retry(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<(StatusCode, Json<Job>)> {
    let (email, admin) = viewer(&s, &headers, &org).await?;
    let job = s.records.jobs().retry(&org, &id, &email, admin).await?;
    Ok((StatusCode::CREATED, Json(job)))
}

async fn dismiss(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<StatusCode> {
    let (email, admin) = viewer(&s, &headers, &org).await?;
    s.records.jobs().dismiss(&org, &id, &email, admin).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn dismiss_finished(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    let (email, _) = viewer(&s, &headers, &org).await?;
    let n = s.records.jobs().dismiss_finished(&org, &email).await?;
    Ok(Json(json!({ "dismissed": n })))
}

// MCP tools (every portal has them: deleting many records is a job)

/// Names of the engine's job tools; an extension may not use them.
pub const MCP_TOOLS: [&str; 4] = ["list_jobs", "get_job_status", "cancel_job", "retry_job"];

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct ListJobsArgs {
    /// Only this kind of job.
    kind: Option<String>,
    /// running, completed, failed or cancelled.
    status: Option<String>,
    /// Page, from 1.
    page: Option<u64>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct JobArgs {
    /// The job's id (from list_jobs or the tool that started it).
    id: String,
}

/// Who looks at jobs over MCP: the operator sees every job, like an admin; a person what they see in the portal.
fn mcp_viewer(call: &crate::mcp::ToolCall) -> (String, bool) {
    match &call.person {
        Some(p) => (p.user.email.clone(), p.manages()),
        None => ("mcp".into(), true),
    }
}

pub(crate) fn mcp_tools() -> Vec<McpTool> {
    vec![
        McpTool::read(
            "list_jobs",
            "List the organization's background jobs, newest first, with their progress.",
            |call, a: ListJobsArgs| async move {
                let q = JobQuery {
                    kind: a.kind,
                    status: a.status,
                    mine: false,
                    dismissed: true,
                    page: a.page.unwrap_or(1),
                    page_size: 25,
                };
                let (email, admin) = mcp_viewer(&call);
                let (items, total) = call
                    .state
                    .records
                    .jobs()
                    .list(&call.org, &email, admin, &q)
                    .await?;
                Ok(json!({ "items": items, "total": total }))
            },
        )
        .for_members(),
        McpTool::read(
            "get_job_status",
            "A background job's status and progress: counts, the latest failures and its result when done.",
            |call, a: JobArgs| async move {
                let (email, admin) = mcp_viewer(&call);
                call.state
                    .records
                    .jobs()
                    .seen(&call.org, &a.id, &email, admin)
                    .await
            },
        )
        .for_members(),
        McpTool::write(
            "cancel_job",
            "Cancel a running background job. Ask the user first.",
            |call, a: JobArgs| async move {
                let (email, admin) = mcp_viewer(&call);
                call.state
                    .records
                    .jobs()
                    .cancel(&call.org, &a.id, &email, admin)
                    .await
            },
        )
        .for_members()
        .confirmed(),
        McpTool::write(
            "retry_job",
            "Run a finished background job again with the same parameters (a new job). Ask the user first.",
            |call, a: JobArgs| async move {
                let (_, admin) = mcp_viewer(&call);
                call.state
                    .records
                    .jobs()
                    .retry(&call.org, &a.id, &call.actor.email, admin)
                    .await
            },
        )
        .for_members()
        .confirmed(),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn steps_add_up() {
        let s = Step::more(json!(2))
            .succeeded(3)
            .failure("a", "bad")
            .stat("found", 4)
            .total(10);
        assert_eq!(s.failed, 1);
        assert_eq!(s.failures, vec![("a".to_owned(), "bad".to_owned())]);
        assert!(!s.done && Step::done().done);
        assert_eq!(s.cursor, Some(json!(2)));
    }

    #[test]
    fn jobs_show_percent_and_viewer_flags() {
        let d = doc! { "_id": "j1", "kind": "k", "status": RUNNING, "total": 4_i64, "succeeded": 1_i64, "failed": 1_i64, "startedBy": "a@x.io" };
        let j = Job::from_doc(&d);
        assert_eq!(j.percent, Some(0.5));
        let mine = j.clone().for_viewer("a@x.io", false);
        assert!(mine.mine && mine.can_cancel);
        let other = j.clone().for_viewer("b@x.io", false);
        assert!(!other.mine && !other.can_cancel);
        assert!(j.clone().for_viewer("b@x.io", true).can_cancel);
        let v = for_viewer(j.json(), "a@x.io", false);
        assert_eq!(v["mine"], json!(true));
        let done = Job::from_doc(&doc! { "status": COMPLETED });
        assert_eq!(done.percent, Some(1.0));
        assert_eq!(Job::from_doc(&doc! { "status": RUNNING }).percent, None);
        assert_eq!(Job::from_doc(&doc! { "status": RUNNING }).url, "");
    }

    #[test]
    fn checks_kinds() {
        assert!(check(&[JobKind::manual("a-b"), JobKind::manual("c")]).is_err());
        assert!(check(&[JobKind::manual("a-b"), JobKind::manual("a-b")]).is_err());
        assert!(check(&[JobKind::manual("lead-search")]).is_ok());
    }
}
