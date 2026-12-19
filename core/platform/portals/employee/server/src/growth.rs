//! Goals, reviews and trainings: HR makes them, the person reports and writes their part, and their own manager adds a
//! note to a goal and finishes a review. HR's record follows (`progressAt`, `selfAt`, `managerAt` say whose change it
//! was).

use crate::notices::{self, Notice};
use crate::rules::{self, COMMENT_MAX, Problems, same_email, text};
use crate::store::{self, Me, clash, status_is};
use crate::team;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::extension::{Draft, Via};
use portal_engine::records::RecordView;
use serde::Deserialize;
use serde_json::{Value, json};

const RATINGS: [&str; 4] = ["exceeds", "meets", "partly-meets", "below"];
/// What an assessment has at least, so that it says something.
const ASSESSMENT_MIN: usize = 10;
const ASSESSMENT_MAX: usize = 8000;
/// What HR or a manager thinks of a person, shown to them when the review is finished.
const JUDGED: [&str; 5] = [
    "managerAssessment",
    "rating",
    "score",
    "actionPlan",
    "summary",
];

/// HR's copy of a goal that is only drafted, or of a review that is not finished, shows no more than it should.
pub fn before_write(draft: &mut Draft) {
    if draft.via != Via::Reaction {
        return;
    }
    if draft.module == "goals" && draft.text("status") == "draft" {
        draft.values.insert("removed".into(), json!(true));
    }
    if draft.module == "reviews" && draft.text("status") != "completed" {
        for key in JUDGED {
            draft.values.insert(key.into(), Value::Null);
        }
    }
}

#[derive(Debug, Default, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GoalInput {
    /// 0 to 100.
    pub progress: Option<f64>,
    pub note: Option<String>,
    /// The goal is reached.
    pub done: bool,
}

fn share(p: &mut Problems, key: &str, value: Option<f64>, max: f64) -> Option<f64> {
    match value {
        Some(x) if (0.0..=max).contains(&x) => Some(x),
        _ => {
            p.fail(key, format!("Use a number from 0 to {max}"));
            None
        }
    }
}

pub async fn report_goal(me: &Me<'_>, id: &str, input: &GoalInput) -> ApiResult<RecordView> {
    let g = me.own_record("goals", id, "Goal not found").await?;
    if !status_is(&g, "active") {
        return Err(clash("This goal is no longer open"));
    }
    let mut p = Problems::default();
    let given = if input.done {
        Some(100.0)
    } else {
        input.progress
    };
    let progress = share(&mut p, "progress", given, 100.0);
    let note = p.longest("note", input.note.as_ref(), COMMENT_MAX);
    p.done()?;
    let status = if input.done { "completed" } else { "active" };
    let set = store::set([
        ("progress", json!(progress)),
        ("progressNote", json!(note)),
        ("status", json!(status)),
        ("progressAt", json!(rules::moment())),
    ]);
    let saved = me.save("goals", &g, set).await?;
    if input.done {
        let who = team::signature(me).await?;
        let title = text(&saved.values, "title").unwrap_or_default();
        let n = about_growth(
            me,
            "team",
            format!("{who} reached a goal: {title}"),
            format!("{who} says the goal \"{title}\" is reached."),
        );
        tell_manager(me, &format!("goal-done:{id}"), &n).await?;
    }
    Ok(saved)
}

fn about_growth(me: &Me<'_>, section: &str, subject: String, text: String) -> Notice {
    Notice {
        kind: "growth",
        subject,
        text,
        link: notices::link("employee", me.org, section),
    }
}

/// Tells the person's own manager.
async fn tell_manager(me: &Me<'_>, key: &str, n: &Notice) -> ApiResult<()> {
    let profiles = store::every(me.records, me.org, "profiles").await?;
    let manager = profiles
        .iter()
        .find(|p| text(&p.values, "email").is_some_and(|e| same_email(&e, me.email)))
        .and_then(|p| notices::manager_of(&profiles, p))
        .and_then(|m| text(&m.values, "email"))
        .filter(|m| !same_email(m, me.email));
    let to: Vec<String> = manager.into_iter().collect();
    notices::tell_after(me, key, &to, n).await;
    Ok(())
}

#[derive(Debug, Default, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TrainingInput {
    /// in-progress or completed.
    pub status: Option<String>,
    /// Where the certificate is.
    pub certificate: Option<String>,
    pub note: Option<String>,
}

pub async fn report_training(
    me: &Me<'_>,
    id: &str,
    input: &TrainingInput,
) -> ApiResult<RecordView> {
    let t = me.own_record("trainings", id, "Training not found").await?;
    let mut p = Problems::default();
    let status = input.status.as_deref().unwrap_or_default();
    if status != "in-progress" && status != "completed" {
        p.fail("status", "Say if you started or finished it");
    }
    if status == "in-progress" && status_is(&t, "completed") {
        p.fail("status", "You already finished this training");
    }
    let link = p.longest("certificate", input.certificate.as_ref(), 500);
    if link.as_ref().is_some_and(|l| !rules::is_web_link(l)) {
        p.fail("certificate", "Use a link that starts with https://");
    }
    let note = p.longest("note", input.note.as_ref(), COMMENT_MAX);
    p.done()?;
    let finished = match text(&t.values, "completedOn") {
        _ if status != "completed" => None,
        Some(day) => Some(day),
        None => Some(store::today(me.records, me.org).await),
    };
    let set = store::set([
        ("status", json!(status)),
        ("certificate", json!(link)),
        ("note", json!(note)),
        ("completedOn", json!(finished)),
        ("progressAt", json!(rules::moment())),
    ]);
    me.save("trainings", &t, set).await
}

#[derive(Debug, Default, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SelfInput {
    pub assessment: Option<String>,
}

/// Does this review wait for the person's own part? It may be sent again until the manager writes theirs.
pub fn waits_for_self(r: &RecordView) -> bool {
    status_is(r, "not-started") || status_is(r, "self-review")
}

fn assessment(p: &mut Problems, given: Option<&String>) -> Option<String> {
    let out = p.longest("assessment", given, ASSESSMENT_MAX);
    if out
        .as_ref()
        .is_none_or(|t| t.chars().count() < ASSESSMENT_MIN)
    {
        p.fail(
            "assessment",
            format!("Write at least {ASSESSMENT_MIN} characters"),
        );
    }
    out
}

pub async fn self_assess(me: &Me<'_>, id: &str, input: &SelfInput) -> ApiResult<RecordView> {
    let r = me.own_record("reviews", id, "Review not found").await?;
    if !waits_for_self(&r) && !status_is(&r, "manager-review") {
        return Err(clash("This review is already finished"));
    }
    let mut p = Problems::default();
    let words = assessment(&mut p, input.assessment.as_ref());
    p.done()?;
    let set = store::set([
        ("selfAssessment", json!(words)),
        ("selfAt", json!(rules::moment())),
        ("status", json!("manager-review")),
    ]);
    let saved = me.save("reviews", &r, set).await?;
    let who = team::signature(me).await?;
    let cycle = text(&saved.values, "title").unwrap_or_default();
    let n = about_growth(
        me,
        "team",
        format!("Review of {who} waits for you"),
        format!("{who} sent their part of the review {cycle}. Write yours on the My team page."),
    );
    tell_manager(me, &format!("review-self:{id}"), &n).await?;
    Ok(saved)
}

#[derive(Debug, Default, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ManagerInput {
    pub rating: Option<String>,
    /// 0 to 10.
    pub score: Option<f64>,
    pub assessment: Option<String>,
    pub action_plan: Option<String>,
}

/// A live record of one of this person's own reports; anyone else's answers like one that does not exist.
async fn of_report(me: &Me<'_>, module: &str, id: &str, missing: &str) -> ApiResult<RecordView> {
    let own = team::emails(&team::own_reports(me).await?);
    team::about(me, module, &own)
        .await?
        .into_iter()
        .find(|r| r.id == id)
        .ok_or_else(|| ApiError::not_found(missing))
}

pub async fn manager_assess(me: &Me<'_>, id: &str, input: &ManagerInput) -> ApiResult<RecordView> {
    let r = of_report(me, "reviews", id, "Review not found").await?;
    if waits_for_self(&r) {
        return Err(clash("They have not sent their own part yet"));
    }
    if !status_is(&r, "manager-review") {
        return Err(clash("This review is already finished"));
    }
    let mut p = Problems::default();
    let rating = input.rating.as_deref().unwrap_or_default();
    if !RATINGS.contains(&rating) {
        p.fail("rating", "Choose a rating");
    }
    let score = input
        .score
        .and_then(|s| share(&mut p, "score", Some(s), 10.0));
    let words = assessment(&mut p, input.assessment.as_ref());
    let plan = p.longest("actionPlan", input.action_plan.as_ref(), ASSESSMENT_MAX);
    p.done()?;
    let by = team::signature(me).await?;
    let set = store::set([
        ("rating", json!(rating)),
        ("score", json!(score)),
        ("managerAssessment", json!(words)),
        ("actionPlan", json!(plan)),
        ("reviewer", json!(by)),
        ("managerAt", json!(rules::moment())),
        ("status", json!("completed")),
    ]);
    let saved = me.save("reviews", &r, set).await?;
    let (to, n) = finished(me.org, &saved);
    notices::tell_after(me, &done_key(&saved), &to, &n).await;
    Ok(saved)
}

/// One key for a finished review, whoever finished it (the manager here or HR there).
pub fn done_key(r: &RecordView) -> String {
    format!("review-done:{}", r.source.as_deref().unwrap_or(&r.id))
}

/// What the person hears when a review is finished.
pub fn finished(org: &str, r: &RecordView) -> (Vec<String>, Notice) {
    let cycle = text(&r.values, "title").unwrap_or_default();
    let n = Notice {
        kind: "growth",
        subject: format!("Your review is finished: {cycle}"),
        text: format!("Your review {cycle} is finished. Read it on the Reviews page."),
        link: notices::link("employee", org, "reviews"),
    };
    (text(&r.values, "employee").into_iter().collect(), n)
}

#[derive(Debug, Default, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct NoteInput {
    pub note: Option<String>,
}

/// The manager's word on a report's goal.
pub async fn note_goal(me: &Me<'_>, id: &str, input: &NoteInput) -> ApiResult<RecordView> {
    let g = of_report(me, "goals", id, "Goal not found").await?;
    let mut p = Problems::default();
    let note = p.longest("note", input.note.as_ref(), COMMENT_MAX);
    if note.is_none() {
        p.fail("note", "Write a note");
    }
    p.done()?;
    let by = team::signature(me).await?;
    let set = store::set([
        ("managerNote", json!(note)),
        ("managerBy", json!(by)),
        ("managerAt", json!(rules::moment())),
    ]);
    let saved = me.save("goals", &g, set).await?;
    let title = text(&saved.values, "title").unwrap_or_default();
    let n = about_growth(
        me,
        "goals",
        format!("A note on your goal: {title}"),
        format!("{by} wrote a note on your goal \"{title}\"."),
    );
    let to: Vec<String> = text(&saved.values, "employee").into_iter().collect();
    let key = format!("goal-note:{id}:{}", saved.version);
    notices::tell_after(me, &key, &to, &n).await;
    Ok(saved)
}

/// How a manager's own reports stand.
pub struct TeamGrowth {
    pub goals: Vec<RecordView>,
    pub trainings: Vec<RecordView>,
    pub reviews: Vec<RecordView>,
}

pub async fn of_team(me: &Me<'_>, own: &[String]) -> ApiResult<TeamGrowth> {
    let mut goals = team::about(me, "goals", own).await?;
    goals.sort_by_key(|g| text(&g.values, "dueDate"));
    let mut trainings = team::about(me, "trainings", own).await?;
    trainings.retain(|t| !status_is(t, "completed"));
    trainings.sort_by_key(|t| text(&t.values, "dueDate"));
    let mut reviews = team::about(me, "reviews", own).await?;
    reviews.sort_by_key(|r| std::cmp::Reverse(text(&r.values, "dueDate")));
    Ok(TeamGrowth {
        goals,
        trainings,
        reviews,
    })
}
