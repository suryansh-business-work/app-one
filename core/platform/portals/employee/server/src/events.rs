//! What other portals' events mean for a person here, after the reactions of the definition wrote the records: a
//! notice for what HR or Finance decided. Every notice has the event's id in its key, so an
//! event that arrives twice tells once.

use crate::notices::{self, Notice};
use crate::rules::{self, same_email, text};
use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::records::{RecordView, Records};
use serde_json::{Map, Value};

pub async fn on_event(records: &Records, ev: &Envelope) -> Result<(), String> {
    if let Some((to, notice)) = notice_of(records, ev).await.map_err(|e| e.message)? {
        notices::tell(
            records,
            &ev.org_id,
            &format!("event:{}", ev.id),
            &[to],
            &notice,
            ev.hops + 1,
        )
        .await
        .map_err(|e| e.message)?;
    }
    Ok(())
}

fn changed(ev: &Envelope, key: &str) -> bool {
    ev.data
        .get("changed")
        .and_then(Value::as_array)
        .is_some_and(|c| c.iter().any(|k| k == key))
}

/// Our own record that the event's record was made from (`employee.leave-requests:<id>`).
async fn origin(records: &Records, ev: &Envelope, module: &str) -> ApiResult<Option<RecordView>> {
    let id = ev
        .data
        .get("source")
        .and_then(Value::as_str)
        .and_then(|s| s.strip_prefix(&format!("employee.{module}:")));
    match id {
        Some(id) => records.get(&ev.org_id, module, id).await,
        None => Ok(None),
    }
}

/// The note of whoever decided, as a sentence of its own.
fn note(values: &Map<String, Value>, key: &str) -> String {
    text(values, key).map_or(String::new(), |n| format!(" Note: {n}"))
}

async fn notice_of(records: &Records, ev: &Envelope) -> ApiResult<Option<(String, Notice)>> {
    let empty = Map::new();
    let values = ev
        .data
        .get("values")
        .and_then(Value::as_object)
        .unwrap_or(&empty);
    let status = text(values, "status").unwrap_or_default();
    let org = ev.org_id.as_str();
    let page = |section: &str| notices::link("employee", org, section);
    let decided = changed(ev, "status");
    let found = match ev.kind.as_str() {
        "hr.leave.updated" if decided => {
            let Some(r) = origin(records, ev, "leave-requests").await? else {
                return Ok(None);
            };
            let to = text(&r.values, "employee").unwrap_or_default();
            let did = match status.as_str() {
                "approved" => "approved",
                "rejected" => "declined",
                // HR's copy of a request that the person cancelled here says nothing new.
                "cancelled" if !same_email(&ev.actor, &to) => "cancelled",
                _ => return Ok(None),
            };
            let n = Notice {
                kind: "leave",
                subject: format!("Your leave was {did}"),
                text: format!(
                    "HR {did} your leave for {}.{}",
                    notices::days_text(&r.values),
                    note(values, "decisionNote")
                ),
                link: page("leave"),
            };
            (to, n)
        }
        "hr.payroll-lines.updated"
            if changed(ev, "published")
                && values.get("published").and_then(Value::as_bool) == Some(true) =>
        {
            let month = rules::month_name(&text(values, "month").unwrap_or_default());
            let n = Notice {
                kind: "salary",
                subject: format!("Your payslip for {month} is ready"),
                text: format!("HR released your payslip for {month}. Open it in the portal."),
                link: page("payslips"),
            };
            (text(values, "employeeEmail").unwrap_or_default(), n)
        }
        "hr.bank-requests.updated" if decided => {
            let Some(r) = origin(records, ev, "bank-changes").await? else {
                return Ok(None);
            };
            let said = match status.as_str() {
                "approved" => "HR approved it. Your next salary goes to the new account.",
                // Turning down a change that its owner took back says nothing new.
                "rejected" if text(&r.values, "status").as_deref() != Some("withdrawn") => {
                    "HR turned it down. Your salary account stays as it was."
                }
                _ => return Ok(None),
            };
            let n = Notice {
                kind: "bank",
                subject: format!("Your bank account change was {status}"),
                text: format!("{said}{}", note(values, "decisionNote")),
                link: page("bank"),
            };
            (text(&r.values, "employee").unwrap_or_default(), n)
        }
        "hr.targets.created" if status == "assigned" => {
            let title = text(values, "title").unwrap_or_default();
            let month = rules::month_name(&text(values, "month").unwrap_or_default());
            let n = Notice {
                kind: "target",
                subject: format!("New target: {title}"),
                text: format!("You have a new target for {month}: {title}."),
                link: page("targets"),
            };
            (text(values, "employee").unwrap_or_default(), n)
        }
        "hr.targets.updated" if decided && status == "reviewed" => {
            let title = text(values, "title").unwrap_or_default();
            let n = Notice {
                kind: "target",
                subject: format!("Your target was reviewed: {title}"),
                text: format!(
                    "HR reviewed your report on \"{title}\".{}",
                    note(values, "reviewNote")
                ),
                link: page("targets"),
            };
            (text(values, "employee").unwrap_or_default(), n)
        }
        "finance.expenses.updated" if decided => {
            let Some(r) = origin(records, ev, "expense-claims").await? else {
                return Ok(None);
            };
            if !matches!(status.as_str(), "approved" | "rejected" | "paid")
                || (status == "rejected"
                    && text(&r.values, "status").as_deref() == Some("withdrawn"))
            {
                return Ok(None);
            }
            let what = text(&r.values, "description").unwrap_or_default();
            let number = text(&r.values, "claimNumber").map_or(String::new(), |n| format!("{n} "));
            let n = Notice {
                kind: "expense",
                subject: format!("Your expense claim was {status}: {what}"),
                text: format!(
                    "Finance marked your claim {number}\"{what}\" as {status}.{}",
                    note(values, "reviewNote")
                ),
                link: page("expenses"),
            };
            (text(&r.values, "employee").unwrap_or_default(), n)
        }
        _ => return Ok(None),
    };
    Ok(Some(found).filter(|(to, _)| !to.is_empty()))
}
