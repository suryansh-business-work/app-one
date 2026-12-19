//! Asking for leave, taking it back, and a manager's answer on a report's request. HR decides in the end: the
//! manager's answer is for HR to read.

use crate::notices::{self, Notice};
use crate::rules::{self, Booked, LeaveInput, TeamDecision, same_email, text};
use crate::store::{self, Me, clash, refuse, status_is};
use portal_engine::calendar::total_days;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::RecordView;
use serde_json::{Value, json};

const NOT_FOUND: &str = "Leave request not found";

pub fn is_live(r: &RecordView) -> bool {
    status_is(r, "pending") || status_is(r, "approved")
}

/// The dates a request covers, what they cost and what is left of that type.
pub struct Costed {
    dates: rules::LeaveDates,
    days: Vec<(String, f64)>,
    holidays: Vec<(String, String, bool)>,
    rules: rules::WorkRules,
}

async fn cost(me: &Me<'_>, input: &LeaveInput, need_summary: bool) -> ApiResult<Costed> {
    let dates = rules::check_leave(input, need_summary).map_err(ApiError::invalid)?;
    let rules = store::work_rules(me.records, me.org).await?;
    let holidays = rules::holidays_between(
        &store::holiday_values(me.records, me.org).await?,
        &dates.start,
        &dates.end,
    );
    let keys: Vec<String> = holidays.iter().map(|h| h.0.clone()).collect();
    let days = rules::request_days(&dates, &rules, &keys);
    Ok(Costed {
        dates,
        days,
        holidays,
        rules,
    })
}

fn is_false(r: &RecordView, key: &str) -> bool {
    r.values.get(key).and_then(Value::as_bool) == Some(false)
}

/// Everything that can stop this request, the same for the preview and for asking.
async fn check(me: &Me<'_>, c: &Costed, profile: &RecordView) -> ApiResult<()> {
    let types = store::every(me.records, me.org, "leave-types").await?;
    let kind = types
        .iter()
        .find(|t| text(&t.values, "code").as_deref() == Some(c.dates.leave_type.as_str()));
    let name = kind
        .and_then(|t| text(&t.values, "name"))
        .unwrap_or_else(|| c.dates.leave_type.clone());
    match kind {
        None if !types.is_empty() => return Err(refuse(format!("{name} is not offered"))),
        Some(t) if is_false(t, "active") => {
            return Err(refuse(format!("{name} is no longer offered")));
        }
        Some(t) if c.dates.half_day.is_some() && is_false(t, "allowHalfDay") => {
            return Err(refuse(format!("{name} cannot be taken as a half day")));
        }
        _ => {}
    }
    rules::check_window(
        &c.dates,
        &store::today(me.records, me.org).await,
        c.rules.backdate_days,
        text(&profile.values, "joinDate").as_deref(),
        text(&profile.values, "exitDate").as_deref(),
    )
    .map_err(refuse)?;
    if c.days.is_empty() {
        return Err(refuse("Every date you picked is a weekly off or a holiday"));
    }
    let booked: Vec<Booked> = me
        .mine("leave-requests")
        .await?
        .iter()
        .filter(|r| is_live(r))
        .filter_map(|r| {
            Some(Booked {
                start: text(&r.values, "startDate")?,
                end: text(&r.values, "endDate")?,
                half_day: text(&r.values, "halfDay"),
            })
        })
        .collect();
    if let Some(date) = rules::taken_date(&c.days, c.dates.half_day.as_deref(), &booked) {
        return Err(clash(format!("You already have leave on {date}")));
    }
    if kind.is_none_or(|t| !is_false(t, "paid"))
        && let Some(problem) = rules::balance_problem(
            store::balances_of(profile).as_ref(),
            &c.dates.leave_type,
            &c.days,
        )
    {
        return Err(refuse(problem));
    }
    Ok(())
}

/// What a request would cost and leave, and the reason it would be refused, if any.
pub async fn preview(me: &Me<'_>, input: &LeaveInput) -> ApiResult<Value> {
    let c = cost(me, input, false).await?;
    let profile = me.profile().await?;
    let problem = match &profile {
        None => Some(store::NO_RECORD.to_owned()),
        Some(p) => check(me, &c, p).await.err().map(|e| e.message),
    };
    let left = profile.as_ref().and_then(|p| {
        rules::left_after(store::balances_of(p).as_ref(), &c.dates.leave_type, &c.days)
    });
    Ok(json!({
        "days": total_days(&c.days),
        "dates": c.days,
        "holidays": c.holidays.iter().map(|(date, name, _)| json!({ "date": date, "name": name })).collect::<Vec<_>>(),
        "available": left.map(|l| l.0),
        "after": left.map(|l| l.1),
        "problem": problem,
    }))
}

pub async fn apply(me: &Me<'_>, input: &LeaveInput) -> ApiResult<RecordView> {
    let c = cost(me, input, true).await?;
    let profile = me
        .working("Your employment has ended, so you cannot ask for leave")
        .await?;
    let trimmed = |v: &Option<String>| {
        v.as_deref()
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .map(str::to_owned)
    };
    let made = me
        .alone("leave", async {
            check(me, &c, &profile).await?;
            let values = store::set([
                ("summary", json!(trimmed(&input.summary))),
                (
                    "employee",
                    json!(text(&profile.values, "email").unwrap_or_else(|| me.email.to_owned())),
                ),
                ("employeeName", json!(text(&profile.values, "name"))),
                ("leaveType", json!(c.dates.leave_type)),
                ("startDate", json!(c.dates.start)),
                ("endDate", json!(c.dates.end)),
                ("halfDay", json!(c.dates.half_day)),
                ("days", json!(total_days(&c.days))),
                ("status", json!("pending")),
                ("handover", json!(trimmed(&input.handover))),
            ]);
            me.records
                .create(me.org, "leave-requests", &values, None, &me.actor())
                .await
        })
        .await?;
    tell_deciders(me, &made, &profile, "asked for leave", "asked").await?;
    Ok(made)
}

/// Tells the manager and the people who run HR that a request was made or taken back.
async fn tell_deciders(
    me: &Me<'_>,
    request: &RecordView,
    profile: &RecordView,
    did: &str,
    key: &str,
) -> ApiResult<()> {
    let v = &request.values;
    let who = notices::name_of(v, "employeeName", "employee");
    let mut n = Notice {
        kind: "leave",
        subject: format!("{who} {did}"),
        text: format!(
            "{who} {did}: {}. Reason: {}",
            notices::days_text(v),
            text(v, "summary").unwrap_or_default()
        ),
        link: format!(
            "{}?selectedtab=team",
            notices::link("employee", me.org, "leave")
        ),
    };
    let profiles = store::every(me.records, me.org, "profiles").await?;
    let manager = notices::manager_of(&profiles, profile)
        .and_then(|m| text(&m.values, "email"))
        .filter(|m| !same_email(m, me.email));
    let key = format!("leave:{}:{key}", request.id);
    let managers: Vec<String> = manager.into_iter().collect();
    notices::tell_after(me, &key, &managers, &n).await;
    n.link = notices::link("hr", me.org, "leave");
    let mut admins = notices::admins(me.records, me.org, me.email).await?;
    admins.retain(|a| !managers.iter().any(|m| same_email(m, a)));
    notices::tell_after(me, &key, &admins, &n).await;
    Ok(())
}

pub async fn cancel(me: &Me<'_>, id: &str) -> ApiResult<RecordView> {
    let r = me.own_record("leave-requests", id, NOT_FOUND).await?;
    if !is_live(&r) {
        return Err(refuse("This request is already closed"));
    }
    let today = store::today(me.records, me.org).await;
    if status_is(&r, "approved") && text(&r.values, "startDate").is_some_and(|s| s <= today) {
        return Err(refuse(
            "Leave that has already started can only be cancelled by HR",
        ));
    }
    let saved = me
        .save(
            "leave-requests",
            &r,
            store::set([("status", json!("cancelled"))]),
        )
        .await?;
    if let Some(profile) = me.profile().await? {
        tell_deciders(me, &saved, &profile, "cancelled their leave", "cancelled").await?;
    }
    Ok(saved)
}

/// The people who report to this person, and their leave, newest first.
pub async fn team(me: &Me<'_>) -> ApiResult<(Vec<RecordView>, Vec<RecordView>)> {
    let profiles = store::every(me.records, me.org, "profiles").await?;
    let reports: Vec<RecordView> = store::reports_of(&profiles, me.email)
        .into_iter()
        .cloned()
        .collect();
    if reports.is_empty() {
        return Ok((reports, Vec::new()));
    }
    let emails: Vec<String> = reports
        .iter()
        .filter_map(|p| text(&p.values, "email"))
        .collect();
    let mut leave: Vec<RecordView> = store::every(me.records, me.org, "leave-requests")
        .await?
        .into_iter()
        .filter(|r| holds(&emails, r))
        .collect();
    leave.sort_by_key(|r| std::cmp::Reverse(text(&r.values, "startDate")));
    Ok((reports, leave))
}

pub fn holds(emails: &[String], r: &RecordView) -> bool {
    text(&r.values, "employee").is_some_and(|e| emails.iter().any(|x| same_email(x, &e)))
}

/// A team request that still waits for this manager's answer.
pub fn waits_for_manager(r: &RecordView) -> bool {
    status_is(r, "pending") && text(&r.values, "managerDecision").is_none()
}

/// The manager's answer on a report's pending request. Until HR decides, the manager may change it.
pub async fn decide(me: &Me<'_>, id: &str, input: &TeamDecision) -> ApiResult<RecordView> {
    let (decision, note) = rules::check_decision(input).map_err(ApiError::invalid)?;
    // Someone else's report answers like a request that does not exist.
    let r = team(me)
        .await?
        .1
        .into_iter()
        .find(|r| r.id == id)
        .ok_or_else(|| ApiError::not_found(NOT_FOUND))?;
    if same_email(&text(&r.values, "employee").unwrap_or_default(), me.email) {
        return Err(ApiError::forbidden(
            "You cannot answer your own leave request. HR does.",
        ));
    }
    if !status_is(&r, "pending") {
        return Err(refuse("This request is already closed"));
    }
    let by = me
        .profile()
        .await?
        .and_then(|p| text(&p.values, "name"))
        .unwrap_or_else(|| me.email.to_owned());
    let saved = me
        .save(
            "leave-requests",
            &r,
            store::set([
                ("managerDecision", json!(decision)),
                ("managerNote", json!(note)),
                ("managerBy", json!(by)),
                ("managerAt", json!(rules::now_rfc3339())),
            ]),
        )
        .await?;
    let v = &saved.values;
    let key = format!("leave:{}:manager:{}", saved.id, saved.version);
    let said = note.map_or(String::new(), |n| format!(" Note: {n}"));
    let employee: Vec<String> = text(v, "employee").into_iter().collect();
    let mut n = Notice {
        kind: "leave",
        subject: format!("Your manager {decision} your leave"),
        text: format!(
            "{by} {decision} your leave for {}. HR has the last word.{said}",
            notices::days_text(v)
        ),
        link: notices::link("employee", me.org, "leave"),
    };
    notices::tell_after(me, &key, &employee, &n).await;
    let who = notices::name_of(v, "employeeName", "employee");
    n.subject = format!("{by} {decision} the leave of {who}");
    n.text = format!(
        "{by} {decision} the leave of {who} for {}. It waits for HR.{said}",
        notices::days_text(v)
    );
    n.link = notices::link("hr", me.org, "leave");
    let mut admins = notices::admins(me.records, me.org, me.email).await?;
    admins.retain(|a| !employee.iter().any(|e| same_email(a, e)));
    notices::tell_after(me, &key, &admins, &n).await;
    Ok(saved)
}
