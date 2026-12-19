//! The hourly reminders besides targets: trainings and reviews that are due, records that end, checklist steps, and
//! probation that ends. Each one is said once for a day that is due and once when it has passed (the key of a notice
//! holds the day, so another day is another reminder).

use crate::checklists;
use crate::growth;
use crate::notices::{self, Notice};
use crate::rules::{day_name, same_email, text};
use crate::store::{self, status_is};
use crate::{news, team};
use portal_engine::calendar::add_days;
use portal_engine::error::ApiResult;
use portal_engine::records::{RecordView, Records};

/// Days before a training or a review is due.
const SOON: i64 = 3;
/// Days before a document, a benefit or a probation ends.
const ENDS: i64 = 30;
const PROBATION: i64 = 14;
/// What passed longer ago is not said any more: the keys that remember it are kept longer than this.
const PASSED: i64 = 30;

/// `soon` from `before` days ahead, `late` once the day has passed; None outside both.
fn phase(today: &str, day: &str, before: i64) -> Option<&'static str> {
    if day < today {
        (day >= add_days(today, -PASSED).as_str()).then_some("late")
    } else {
        (day <= add_days(today, before).as_str()).then_some("soon")
    }
}

struct Round<'a> {
    records: &'a Records,
    org: &'a str,
    today: String,
    /// The people who work here.
    people: Vec<RecordView>,
    admins: Vec<String>,
}

impl Round<'_> {
    fn works_here(&self, email: &str) -> Option<&RecordView> {
        self.people
            .iter()
            .find(|p| text(&p.values, "email").is_some_and(|e| same_email(&e, email)))
    }

    fn page(&self, section: &str) -> String {
        notices::link("employee", self.org, section)
    }

    async fn tell(&self, key: &str, to: &[String], n: &Notice) -> ApiResult<()> {
        notices::tell(self.records, self.org, key, to, n, 0).await
    }

    /// Records of `module` that are open and whose `dueDate` is near or passed, each told to its person.
    async fn due(
        &self,
        module: &str,
        open: fn(&RecordView) -> bool,
        what: fn(&str, &str) -> (String, String),
    ) -> ApiResult<()> {
        for r in store::every(self.records, self.org, module).await? {
            let (Some(day), Some(to)) = (text(&r.values, "dueDate"), text(&r.values, "employee"))
            else {
                continue;
            };
            let Some(phase) = phase(&self.today, &day, SOON) else {
                continue;
            };
            if store::removed(&r) || !open(&r) || self.works_here(&to).is_none() {
                continue;
            }
            let title = text(&r.values, "title").unwrap_or_default();
            let when = if phase == "late" { "was due" } else { "is due" };
            let (subject, text) = what(&title, &format!("{when} on {}", day_name(&day)));
            let n = Notice {
                kind: "growth",
                subject,
                text,
                link: self.page(module),
            };
            let key = format!("{module}:{}:{day}:{phase}", r.id);
            self.tell(&key, &[to], &n).await?;
        }
        Ok(())
    }

    /// Documents and benefits that end soon, to their person and to the people who run HR.
    async fn ending(&self) -> ApiResult<()> {
        for d in store::every(self.records, self.org, "documents").await? {
            let (Some(day), Some(to)) = (text(&d.values, "expiresOn"), text(&d.values, "employee"))
            else {
                continue;
            };
            let back = text(&d.values, "returnedOn").is_some();
            let soon = phase(&self.today, &day, ENDS) == Some("soon");
            let Some(person) = self.works_here(&to) else {
                continue;
            };
            if store::removed(&d) || back || !soon {
                continue;
            }
            let title = text(&d.values, "title").unwrap_or_default();
            let who = notices::name_of(&person.values, "name", "email");
            let mut n = Notice {
                kind: "record",
                subject: format!("{title} ends on {}", day_name(&day)),
                text: format!(
                    "Your {title} is valid until {}. Talk to HR if you need a new one.",
                    day_name(&day)
                ),
                link: self.page("records"),
            };
            let key = format!("ends:{}:{day}", d.id);
            self.tell(&key, std::slice::from_ref(&to), &n).await?;
            n.subject = format!("{title} of {who} ends on {}", day_name(&day));
            n.text = format!("{title} of {who} is valid until {}.", day_name(&day));
            n.link = notices::link("hr", self.org, "documents");
            self.tell(&key, &self.without(&to), &n).await?;
        }
        Ok(())
    }

    fn without(&self, email: &str) -> Vec<String> {
        let mut all = self.admins.clone();
        all.retain(|a| !same_email(a, email));
        all
    }

    /// Checklist steps on their day and once when they are late, to whoever does them.
    async fn steps(&self) -> ApiResult<()> {
        for list in store::every(self.records, self.org, "checklists").await? {
            if store::removed(&list) || status_is(&list, "done") {
                continue;
            }
            let email = text(&list.values, "employee").unwrap_or_default();
            let who = notices::name_of(&list.values, "employeeName", "employee");
            let person = self.works_here(&email);
            for s in checklists::steps_of(&list) {
                let Some(phase) = phase(&self.today, &s.due, 0).filter(|_| !s.done) else {
                    continue;
                };
                let (to, link) = match (s.owner.as_str(), person) {
                    ("employee", Some(_)) => (vec![email.clone()], self.page("checklists")),
                    ("manager", Some(p)) => (
                        team::deciders(self.records, self.org, p).await?,
                        self.page("checklists"),
                    ),
                    ("hr" | "it", _) => (
                        self.admins.clone(),
                        notices::link("hr", self.org, "checklists"),
                    ),
                    _ => continue,
                };
                let when = if phase == "late" { "was due" } else { "is due" };
                let n = Notice {
                    kind: "checklist",
                    subject: format!("{}: {}", who, s.label),
                    text: format!(
                        "\"{}\" of the checklist for {who} {when} on {}.",
                        s.label,
                        day_name(&s.due)
                    ),
                    link,
                };
                let key = format!("step:{}:{}:{}:{phase}", list.id, s.key, s.due);
                self.tell(&key, &to, &n).await?;
            }
        }
        Ok(())
    }

    /// Probation that ends within two weeks, to the manager and the people who run HR.
    async fn probation(&self) -> ApiResult<()> {
        for p in &self.people {
            let Some(day) = text(&p.values, "probationEndDate") else {
                continue;
            };
            if phase(&self.today, &day, PROBATION) != Some("soon") {
                continue;
            }
            let email = text(&p.values, "email").unwrap_or_default();
            let who = notices::name_of(&p.values, "name", "email");
            let mut to = team::deciders(self.records, self.org, p).await?;
            let managers = to.clone();
            to.extend(
                self.without(&email)
                    .into_iter()
                    .filter(|a| !managers.iter().any(|m| same_email(m, a))),
            );
            let n = Notice {
                kind: "record",
                subject: format!("Probation of {who} ends on {}", day_name(&day)),
                text: format!(
                    "The probation of {who} ends on {}. Decide with HR how it goes on.",
                    day_name(&day)
                ),
                link: self.page("team"),
            };
            let key = format!("probation:{}:{day}", p.id);
            self.tell(&key, &to, &n).await?;
        }
        Ok(())
    }
}

pub async fn remind(records: &Records, org: &str) -> ApiResult<()> {
    let mut people = store::every(records, org, "profiles").await?;
    people.retain(|p| !store::exited(p));
    let round = Round {
        records,
        org,
        today: store::today(records, org).await,
        people,
        admins: notices::admins(records, org, "").await?,
    };
    news::announce(records, org).await?;
    let training = |title: &str, when: &str| {
        (
            format!("Training: {title}"),
            format!("Your training \"{title}\" {when}."),
        )
    };
    let review = |title: &str, when: &str| {
        (
            format!("Your part of the review: {title}"),
            format!("Your review {title} {when}. Write your part."),
        )
    };
    let unfinished = |r: &RecordView| !status_is(r, "completed");
    round.due("trainings", unfinished, training).await?;
    round.due("reviews", growth::waits_for_self, review).await?;
    round.ending().await?;
    round.steps().await?;
    round.probation().await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_day_is_soon_then_late_then_forgotten() {
        let today = "2026-03-10";
        let at = |day: &str| phase(today, day, 3);
        assert_eq!(at("2026-03-14"), None);
        assert_eq!(at("2026-03-13"), Some("soon"));
        assert_eq!(at("2026-03-10"), Some("soon"));
        assert_eq!(at("2026-03-09"), Some("late"));
        assert_eq!(at("2026-02-08"), Some("late"));
        assert_eq!(at("2026-02-07"), None);
    }
}
