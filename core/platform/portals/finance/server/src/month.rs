//! This month against the last: what came in, went back and went out from the 1st to today, next to the same days of
//! the month before, so a half month is never held against a whole one.

use crate::billing::{major, minor};
use crate::money::round2;
use crate::routes::{day_of, every, spends, status_of};
use crate::rules::number;
use crate::startup::{Spend, pct};
use portal_engine::calendar::{days_in_month, first_day_of, parse_month, shift_month};
use portal_engine::error::ApiResult;
use portal_engine::records::{RecordView, Records};
use serde_json::{Value, json};

/// Days from the first to the last, both included.
struct Days {
    from: String,
    to: String,
}

impl Days {
    fn hold(&self, day: &str) -> bool {
        day >= self.from.as_str() && day <= self.to.as_str()
    }
}

/// The same days of the month before: the 31st stands for that month's last day.
fn before(today: &str) -> Days {
    let month = shift_month(&today[..7], -1);
    let last = parse_month(&month).map_or(28, |(y, m)| days_in_month(y, m));
    let day: u32 = today[8..].parse().unwrap_or(1);
    Days {
        from: first_day_of(&month),
        to: format!("{month}-{:02}", day.min(last)),
    }
}

/// How many records have one of the statuses on some days (by the field `day`, else by when they were made), and
/// what their field `amount` comes to.
fn add(
    list: &[RecordView],
    days: &Days,
    (day, amount): (&str, &str),
    statuses: &[&str],
) -> (i32, i64) {
    list.iter()
        .filter(|r| statuses.contains(&status_of(r).as_str()))
        .filter(|r| {
            let made = r.created_at.get(..10).unwrap_or_default();
            days.hold(&day_of(&r.values, day).unwrap_or_else(|| made.to_owned()))
        })
        .fold((0, 0), |(n, sum), r| {
            (n + 1, sum + minor(number(&r.values, amount)))
        })
}

struct Books {
    payments: Vec<RecordView>,
    refunds: Vec<RecordView>,
    out: Vec<RecordView>,
    spends: Vec<Spend>,
}

impl Books {
    /// The figures of some days, in the order they are shown: key, value, and whether it is money.
    fn figures(&self, d: &Days) -> [(&'static str, f64, bool); 8] {
        let received = ["success", "partially-refunded", "refunded"];
        let paid_at = ("paidAt", "total");
        let (count, came) = add(&self.payments, d, paid_at, &received);
        let (failed, _) = add(&self.payments, d, paid_at, &["failed"]);
        let (_, back) = add(&self.refunds, d, ("refundedAt", "amount"), &["refunded"]);
        let (_, out) = add(&self.out, d, ("paidAt", "approvedAmount"), &["paid"]);
        let spent: i64 = self
            .spends
            .iter()
            .filter(|s| d.hold(&s.day))
            .map(|s| minor(s.amount))
            .sum();
        [
            ("received", major(came), true),
            ("refunded", major(back), true),
            ("net", major(came - back), true),
            ("spent", major(spent), true),
            ("left", major(came - back - spent), true),
            ("paidOut", major(out), true),
            ("payments", f64::from(count), false),
            ("failed", f64::from(failed), false),
        ]
    }
}

/// `GET …/month?today=`: each figure with its value for the same days of the last month and the change in percent.
pub async fn compare(records: &Records, org: &str, today: &str) -> ApiResult<Value> {
    let mut out = every(records, org, "payouts").await?;
    out.extend(every(records, org, "withdrawals").await?);
    let books = Books {
        payments: every(records, org, "payments").await?,
        refunds: every(records, org, "refunds").await?,
        out,
        spends: spends(records, org).await?,
    };
    let this = Days {
        from: first_day_of(&today[..7]),
        to: today.to_owned(),
    };
    let last = before(today);
    let rows: Vec<Value> = books
        .figures(&this)
        .iter()
        .zip(&books.figures(&last))
        .map(|((key, value, money), (_, was, _))| {
            // From a loss there is no percent that says anything.
            let change = (*was >= 0.0).then(|| round2(pct(*value, *was)));
            json!({ "key": key, "value": value, "before": was, "deltaPct": change, "money": money })
        })
        .collect();
    Ok(json!({
        "from": this.from, "to": this.to, "beforeFrom": last.from, "beforeTo": last.to, "rows": rows,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_same_days_of_the_month_before() {
        for (today, from, to) in [
            ("2026-12-19", "2026-11-01", "2026-11-19"),
            ("2026-12-31", "2026-11-01", "2026-11-30"),
            ("2027-01-05", "2026-12-01", "2026-12-05"),
            ("2027-03-30", "2027-02-01", "2027-02-28"),
        ] {
            let d = before(today);
            assert_eq!((d.from.as_str(), d.to.as_str()), (from, to), "{today}");
        }
    }
}
