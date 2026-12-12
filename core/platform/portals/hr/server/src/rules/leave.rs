//! Leave years, what a leave type grants, and balances: always worked out from the records (grants, carry-over,
//! HR's adjustments, approved and pending requests), never kept as a running counter that could drift.

use portal_engine::calendar::{last_day_of, month_key, round_days};

/// The calendar year a date's leave year starts in (an April–March year that starts in April 2026 is 2026).
pub fn leave_year_of(day: &str, start_month: u32) -> i64 {
    let year: i64 = day.get(..4).and_then(|y| y.parse().ok()).unwrap_or(1970);
    let month: u32 = day.get(5..7).and_then(|m| m.parse().ok()).unwrap_or(1);
    if month >= start_month { year } else { year - 1 }
}

/// First and last day of a leave year.
pub fn leave_year_range(year: i64, start_month: u32) -> (String, String) {
    let (end_year, end_month) = if start_month <= 1 {
        (year, 12)
    } else {
        (year + 1, start_month - 1)
    };
    (
        format!("{}-01", month_key(year, start_month.clamp(1, 12))),
        last_day_of(&month_key(end_year, end_month)),
    )
}

/// The twelve `YYYY-MM` keys of a leave year, in order.
pub fn leave_year_months(year: i64, start_month: u32) -> Vec<String> {
    (0..12)
        .map(|i| {
            let index = i64::from(start_month.clamp(1, 12)) - 1 + i;
            month_key(
                year + index / 12,
                u32::try_from(index % 12 + 1).unwrap_or(1),
            )
        })
        .collect()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Accrual {
    Yearly,
    Monthly,
}

/// What a leave type grants by.
#[derive(Debug, Clone)]
pub struct GrantRule {
    pub annual_quota: f64,
    pub accrual: Accrual,
}

/// Days a leave type has granted in a leave year by the day `as_of`.
///
/// Only months the person is employed in count, the joining month in full. Yearly grants those months' share of
/// the quota on the first day of the year (or on joining); monthly grants a twelfth at the start of each month, so a
/// month not yet begun has granted nothing. A year that has ended has granted everything it ever will.
pub fn granted_in(
    rule: &GrantRule,
    year: i64,
    start_month: u32,
    joining: &str,
    as_of: &str,
) -> f64 {
    let joining_month = joining.get(..7).unwrap_or(joining);
    let as_of_month = as_of.get(..7).unwrap_or(as_of);
    let months: Vec<String> = leave_year_months(year, start_month)
        .into_iter()
        .filter(|m| m.as_str() >= joining_month)
        .collect();
    let share = rule.annual_quota / 12.0;
    let count = match rule.accrual {
        Accrual::Yearly => {
            let started =
                as_of >= leave_year_range(year, start_month).0.as_str() && as_of >= joining;
            if started { months.len() } else { 0 }
        }
        Accrual::Monthly => months.iter().filter(|m| m.as_str() <= as_of_month).count(),
    };
    #[allow(clippy::cast_precision_loss)]
    round_days(share * count as f64)
}

/// One leave type's figures for one leave year.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct Figures {
    pub granted: f64,
    pub carried: f64,
    pub adjusted: f64,
    pub taken: f64,
    pub pending: f64,
}

/// What is left to ask for: granted, carried and adjusted, less what is taken or waiting.
pub fn available_of(f: &Figures) -> f64 {
    round_days(f.granted + f.carried + f.adjusted - f.taken - f.pending)
}

/// What a year closes on: the pending requests are not taken yet.
pub fn closing_of(f: &Figures) -> f64 {
    round_days(f.granted + f.carried + f.adjusted - f.taken)
}

/// A closing balance carried into the next year, capped and never negative.
pub fn carry_of(closing: f64, cap: f64) -> f64 {
    round_days(closing.min(cap).max(0.0))
}

/// One request's days, date by date (worked out with the working-day rules).
#[derive(Debug, Clone)]
pub struct Booked {
    pub code: String,
    pub approved: bool,
    pub days: Vec<(String, f64)>,
}

/// One employee's leave records, loaded once and summed per type and year.
#[derive(Debug, Clone)]
pub struct Ledger {
    pub start_month: u32,
    pub tracking_start_year: i64,
    pub joining: String,
    pub requests: Vec<Booked>,
    /// (code, leave year, days)
    pub adjustments: Vec<(String, i64, f64)>,
}

impl Ledger {
    /// Taken and pending days of one type inside one leave year, counted date by date.
    fn used_in(&self, code: &str, year: i64) -> (f64, f64) {
        let (from, to) = leave_year_range(year, self.start_month);
        let (mut taken, mut pending) = (0.0, 0.0);
        for r in self.requests.iter().filter(|r| r.code == code) {
            for (day, d) in &r.days {
                if day.as_str() < from.as_str() || day.as_str() > to.as_str() {
                    continue;
                }
                if r.approved {
                    taken += d;
                } else {
                    pending += d;
                }
            }
        }
        (round_days(taken), round_days(pending))
    }

    fn adjusted_in(&self, code: &str, year: i64) -> f64 {
        round_days(
            self.adjustments
                .iter()
                .filter(|(c, y, _)| c == code && *y == year)
                .map(|(_, _, d)| d)
                .sum(),
        )
    }

    /// One type's figures for a leave year as of a day. Earlier years are summed as closed (everything granted) so
    /// their closing balance carries forward; nothing carries in from before the first tracked year.
    pub fn figures_for(
        &self,
        code: &str,
        rule: &GrantRule,
        carry_cap: f64,
        year: i64,
        as_of: &str,
    ) -> Figures {
        let mut carried = 0.0;
        for y in self.tracking_start_year..year {
            let year_end = leave_year_range(y, self.start_month).1;
            let (taken, pending) = self.used_in(code, y);
            let past = Figures {
                granted: granted_in(rule, y, self.start_month, &self.joining, &year_end),
                carried,
                adjusted: self.adjusted_in(code, y),
                taken,
                pending,
            };
            carried = carry_of(closing_of(&past), carry_cap);
        }
        let (taken, pending) = self.used_in(code, year);
        Figures {
            granted: granted_in(rule, year, self.start_month, &self.joining, as_of),
            carried,
            adjusted: self.adjusted_in(code, year),
            taken,
            pending,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const YEARLY: GrantRule = GrantRule {
        annual_quota: 12.0,
        accrual: Accrual::Yearly,
    };

    fn eq(a: f64, b: f64) {
        assert!((a - b).abs() < 1e-9, "{a} != {b}");
    }

    #[test]
    fn places_a_date_in_the_year_its_leave_year_starts_in() {
        assert_eq!(leave_year_of("2027-03-31", 4), 2026);
        assert_eq!(leave_year_of("2026-04-01", 4), 2026);
        assert_eq!(leave_year_of("2026-12-01", 1), 2026);
    }

    #[test]
    fn spans_april_to_march_or_january_to_december() {
        assert_eq!(
            leave_year_range(2026, 4),
            ("2026-04-01".into(), "2027-03-31".into())
        );
        assert_eq!(
            leave_year_range(2026, 1),
            ("2026-01-01".into(), "2026-12-31".into())
        );
        let months = leave_year_months(2026, 11);
        assert_eq!(months.len(), 12);
        assert_eq!(
            [&months[0], &months[2], &months[11]],
            ["2026-11", "2027-01", "2027-10"]
        );
    }

    #[test]
    fn grants_a_whole_yearly_quota_on_the_first_day_to_someone_already_employed() {
        eq(
            granted_in(&YEARLY, 2026, 1, "2025-06-10", "2026-01-01"),
            12.0,
        );
    }

    #[test]
    fn grants_a_mid_year_joiner_the_share_of_months_left_from_the_joining_day_only() {
        eq(
            granted_in(&YEARLY, 2026, 1, "2026-07-15", "2026-08-01"),
            6.0,
        );
        eq(
            granted_in(&YEARLY, 2026, 1, "2026-07-15", "2026-07-01"),
            0.0,
        );
    }

    #[test]
    fn grants_nothing_for_a_year_that_has_not_started() {
        eq(
            granted_in(&YEARLY, 2027, 1, "2025-06-10", "2026-12-31"),
            0.0,
        );
    }

    #[test]
    fn grants_a_monthly_quota_a_twelfth_at_a_time_joining_month_included() {
        let monthly = GrantRule {
            annual_quota: 15.0,
            accrual: Accrual::Monthly,
        };
        eq(
            granted_in(&monthly, 2026, 1, "2025-01-01", "2026-03-10"),
            3.75,
        );
        eq(
            granted_in(&monthly, 2026, 1, "2026-02-20", "2026-04-01"),
            3.75,
        );
        let twelve = GrantRule {
            annual_quota: 12.0,
            accrual: Accrual::Monthly,
        };
        eq(
            granted_in(&twelve, 2025, 1, "2024-01-01", "2025-12-31"),
            12.0,
        );
    }

    #[test]
    fn leaves_pending_days_out_of_the_closing_balance_and_caps_the_carry() {
        let f = Figures {
            granted: 10.0,
            carried: 2.0,
            adjusted: -1.0,
            taken: 3.0,
            pending: 1.5,
        };
        eq(available_of(&f), 6.5);
        eq(closing_of(&f), 8.0);
        eq(carry_of(8.0, 5.0), 5.0);
        eq(carry_of(3.5, 5.0), 3.5);
        eq(carry_of(-2.0, 5.0), 0.0);
    }

    #[test]
    fn carries_last_years_closing_balance_into_this_year() {
        let ledger = Ledger {
            start_month: 1,
            tracking_start_year: 2025,
            joining: "2024-01-01".into(),
            requests: vec![
                Booked {
                    code: "casual".into(),
                    approved: true,
                    days: vec![("2025-03-02".into(), 1.0), ("2025-03-03".into(), 1.0)],
                },
                Booked {
                    code: "casual".into(),
                    approved: true,
                    days: vec![("2026-02-02".into(), 0.5)],
                },
                Booked {
                    code: "casual".into(),
                    approved: false,
                    days: vec![("2026-12-28".into(), 1.0)],
                },
                Booked {
                    code: "sick".into(),
                    approved: true,
                    days: vec![("2026-02-03".into(), 1.0)],
                },
            ],
            adjustments: vec![("casual".into(), 2026, 1.5), ("casual".into(), 2025, -1.0)],
        };
        // 2025: 12 granted - 1 adjusted - 2 taken = 9 closing, capped at 5.
        let f = ledger.figures_for("casual", &YEARLY, 5.0, 2026, "2026-12-12");
        assert_eq!(
            f,
            Figures {
                granted: 12.0,
                carried: 5.0,
                adjusted: 1.5,
                taken: 0.5,
                pending: 1.0
            }
        );
        eq(available_of(&f), 17.0);
        // Nothing carries in from before the first tracked year.
        let first = ledger.figures_for("casual", &YEARLY, 5.0, 2025, "2025-12-31");
        eq(first.carried, 0.0);
    }
}
