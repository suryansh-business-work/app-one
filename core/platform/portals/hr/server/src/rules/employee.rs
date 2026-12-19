//! Employee records: pay structures, status changes, codes.

use super::{to_paise, to_rupees};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Earning,
    Deduction,
    Employer,
}

/// One line of a pay structure, a month's amount in paise.
#[derive(Debug, Clone, PartialEq)]
pub struct PayLine {
    pub label: String,
    pub kind: Kind,
    pub monthly_paise: i64,
    pub target_linked: bool,
}

/// A pay line as records keep it (`compensation.lines`, `settings.salaryTemplate`): rupees.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredLine {
    pub label: String,
    pub kind: Kind,
    pub amount: f64,
    #[serde(default)]
    pub target_linked: bool,
}

impl From<&StoredLine> for PayLine {
    fn from(l: &StoredLine) -> Self {
        Self {
            label: l.label.clone(),
            kind: l.kind,
            monthly_paise: to_paise(l.amount),
            target_linked: l.target_linked,
        }
    }
}

/// The pay lines kept as JSON in a longtext value; none when it is empty or unreadable.
pub fn lines_of(value: Option<&Value>) -> Vec<PayLine> {
    value
        .and_then(Value::as_str)
        .and_then(|s| serde_json::from_str::<Vec<StoredLine>>(s).ok())
        .map(|v| v.iter().map(PayLine::from).collect())
        .unwrap_or_default()
}

/// How a salary template line gets its monthly amount from an annual CTC.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Calc {
    /// The amount itself.
    #[default]
    Fixed,
    /// A percentage of the monthly CTC.
    PercentOfCtc,
    /// A percentage of the first line, the basic.
    PercentOfBasic,
    /// What the other earnings and employer contributions leave of the monthly CTC.
    Balance,
}

/// A line of the salary template (`settings.salaryTemplate`): `amount` is rupees or, for the percentages, a percent.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TemplateLine {
    pub label: String,
    pub kind: Kind,
    #[serde(default)]
    pub calc: Calc,
    #[serde(default)]
    pub amount: f64,
    #[serde(default)]
    pub target_linked: bool,
}

/// What is wrong with a salary template (at most 20 lines), if anything.
pub fn template_problem(lines: &[TemplateLine]) -> Option<&'static str> {
    let percent = |l: &TemplateLine| matches!(l.calc, Calc::PercentOfCtc | Calc::PercentOfBasic);
    let balances: Vec<&TemplateLine> = lines.iter().filter(|l| l.calc == Calc::Balance).collect();
    let unnamed = |l: &TemplateLine| l.label.trim().is_empty() || l.label.chars().count() > 60;
    if lines
        .iter()
        .any(|l| l.kind != Kind::Earning && l.target_linked)
    {
        Some("Only an earning can be linked to targets")
    } else if lines.len() > 20 || lines.iter().any(|l| unnamed(l) || l.amount < 0.0) {
        Some("Name every line and keep amounts at 0 or more (at most 20 lines)")
    } else if lines.iter().any(|l| percent(l) && l.amount > 100.0) {
        Some("A percentage is at most 100")
    } else if lines
        .first()
        .is_some_and(|l| matches!(l.calc, Calc::PercentOfBasic | Calc::Balance))
    {
        Some("The first line is the basic: give it an amount or a percentage of the CTC")
    } else if balances.len() > 1 || balances.iter().any(|l| l.kind != Kind::Earning) {
        Some("Only one line can take the balance, and it must be an earning")
    } else {
        None
    }
}

/// What a set of pay lines adds up to, a month (paise). Worked out on the server, never trusted from a page.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Totals {
    /// Every earning, target-linked lines at 100%.
    pub gross: i64,
    /// Earnings that do not depend on a target.
    pub fixed: i64,
    /// Target-linked earnings at 100%.
    pub variable: i64,
    pub deductions: i64,
    pub employer: i64,
    /// Gross less the employee's deductions.
    pub net: i64,
    /// Twelve months of gross plus employer contributions.
    pub annual_ctc: i64,
}

impl Totals {
    /// Rupees, the `CompTotals` the pages read.
    pub fn json(&self) -> Value {
        json!({
            "fixed": to_rupees(self.fixed), "variable": to_rupees(self.variable),
            "deductions": to_rupees(self.deductions), "employer": to_rupees(self.employer),
            "gross": to_rupees(self.gross), "net": to_rupees(self.net), "annualCtc": to_rupees(self.annual_ctc),
        })
    }
}

pub fn compensation_totals(lines: &[PayLine]) -> Totals {
    let mut t = Totals::default();
    for line in lines {
        let amount = line.monthly_paise.max(0);
        match line.kind {
            Kind::Deduction => t.deductions += amount,
            Kind::Employer => t.employer += amount,
            Kind::Earning if line.target_linked => t.variable += amount,
            Kind::Earning => t.fixed += amount,
        }
    }
    t.gross = t.fixed + t.variable;
    t.net = t.gross - t.deductions;
    t.annual_ctc = (t.gross + t.employer) * 12;
    t
}

/// The revision in force on `day`: the newest whose effective date has arrived (`from` gives each one's date).
pub fn effective_on<'a, T>(
    revisions: &'a [T],
    day: &str,
    from: impl Fn(&T) -> &str,
) -> Option<&'a T> {
    let mut current: Option<&T> = None;
    for r in revisions {
        if from(r) > day {
            continue;
        }
        if current.is_none_or(|c| from(r) >= from(c)) {
            current = Some(r);
        }
    }
    current
}

/// Where an exit lands: a last working day already behind today ends the employment now; today or later serves
/// notice until the daily sweep closes it.
pub fn exit_status_for(last_working_day: &str, today: &str) -> &'static str {
    if last_working_day < today {
        "exited"
    } else {
        "on-notice"
    }
}

/// Notice can be served only by someone still working.
pub fn can_schedule_exit(status: &str) -> bool {
    matches!(status, "onboarding" | "active" | "on-notice")
}
pub fn can_cancel_exit(status: &str) -> bool {
    status == "on-notice"
}
pub fn can_rehire(status: &str) -> bool {
    status == "exited"
}
/// An exited record is history: its job, pay and bank details stay frozen until a rehire.
pub fn is_editable(status: &str) -> bool {
    status != "exited"
}

/// A new person's status on their joining day.
pub fn status_on_joining(join_date: &str, today: &str) -> &'static str {
    if join_date > today {
        "onboarding"
    } else {
        "active"
    }
}

/// A display code from the settings prefix and the next sequence number: `EMP-0042`.
pub fn format_employee_code(prefix: &str, seq: i64, digits: i64) -> String {
    let head = prefix.trim().to_uppercase();
    let width = usize::try_from(digits.max(1)).unwrap_or(1);
    let body = format!("{:0width$}", seq.max(1));
    if head.is_empty() {
        body
    } else {
        format!("{head}-{body}")
    }
}

/// The last four digits of an account number, all the Employee portal shows: `•••• 9012`.
pub fn masked_account(number: &str) -> String {
    let tail: String = number
        .chars()
        .rev()
        .take(4)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    format!("•••• {tail}")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(label: &str, kind: Kind, monthly_paise: i64, target_linked: bool) -> PayLine {
        PayLine {
            label: label.into(),
            kind,
            monthly_paise,
            target_linked,
        }
    }

    #[test]
    fn splits_fixed_and_target_linked_earnings_and_counts_employer_cost_into_the_ctc() {
        let totals = compensation_totals(&[
            line("Basic", Kind::Earning, 4_000_000, false),
            line("Incentive", Kind::Earning, 1_000_000, true),
            line("PF", Kind::Deduction, 180_000, false),
            line("Employer PF", Kind::Employer, 180_000, false),
        ]);
        assert_eq!(
            totals,
            Totals {
                gross: 5_000_000,
                fixed: 4_000_000,
                variable: 1_000_000,
                deductions: 180_000,
                employer: 180_000,
                net: 4_820_000,
                annual_ctc: 62_160_000,
            }
        );
    }

    #[test]
    fn is_all_zero_for_no_lines_and_never_counts_a_negative_amount() {
        assert_eq!(compensation_totals(&[]).annual_ctc, 0);
        assert_eq!(
            compensation_totals(&[line("x", Kind::Earning, -500, false)]).gross,
            0
        );
    }

    #[test]
    fn picks_the_newest_revision_that_has_started() {
        let revisions = ["2026-01-01", "2026-06-01", "2026-12-01"];
        let on = |day| effective_on(&revisions, day, |r| r).copied();
        assert_eq!(on("2026-06-01"), Some("2026-06-01"));
        assert_eq!(on("2026-11-30"), Some("2026-06-01"));
        assert_eq!(on("2027-01-01"), Some("2026-12-01"));
        assert_eq!(on("2025-12-31"), None);
        assert_eq!(effective_on(&[] as &[&str], "2026-01-01", |r| r), None);
    }

    #[test]
    fn formats_the_code_with_an_uppercase_prefix_and_zero_padding() {
        assert_eq!(format_employee_code(" emp ", 7, 4), "EMP-0007");
        assert_eq!(format_employee_code("", 12, 3), "012");
        assert_eq!(format_employee_code("E", 12345, 3), "E-12345");
        assert_eq!(masked_account("123456789012"), "•••• 9012");
    }

    #[test]
    fn exits_now_for_a_past_last_day_and_serves_notice_otherwise() {
        assert_eq!(exit_status_for("2026-11-27", "2026-11-28"), "exited");
        assert_eq!(exit_status_for("2026-11-28", "2026-11-28"), "on-notice");
        assert_eq!(exit_status_for("2026-12-31", "2026-11-28"), "on-notice");
        assert_eq!(status_on_joining("2026-12-01", "2026-11-28"), "onboarding");
        assert_eq!(status_on_joining("2026-11-28", "2026-11-28"), "active");
    }

    #[test]
    fn allows_each_action_only_from_the_states_it_belongs_to() {
        let all = ["active", "on-notice", "exited"];
        assert_eq!(all.map(can_schedule_exit), [true, true, false]);
        assert_eq!(all.map(can_cancel_exit), [false, true, false]);
        assert_eq!(all.map(can_rehire), [false, false, true]);
        assert_eq!(all.map(is_editable), [true, true, false]);
    }

    #[test]
    fn a_salary_template_starts_with_the_basic_and_has_one_balance() {
        let line = |label: &str, kind: Kind, calc: Calc, amount: f64| TemplateLine {
            label: label.into(),
            kind,
            calc,
            amount,
            target_linked: false,
        };
        let good = vec![
            line("Basic", Kind::Earning, Calc::PercentOfCtc, 40.0),
            line("HRA", Kind::Earning, Calc::PercentOfBasic, 50.0),
            line("Employer PF", Kind::Employer, Calc::Fixed, 1800.0),
            line("Special allowance", Kind::Earning, Calc::Balance, 0.0),
        ];
        assert_eq!(template_problem(&good), None);
        assert_eq!(template_problem(&[]), None);
        let problem = |change: &dyn Fn(&mut Vec<TemplateLine>)| {
            let mut lines = good.clone();
            change(&mut lines);
            template_problem(&lines).unwrap_or_default()
        };
        assert!(problem(&|l| l.swap(0, 1)).starts_with("The first line is the basic"));
        assert!(problem(&|l| l.swap(0, 3)).starts_with("The first line is the basic"));
        assert!(problem(&|l| l[1].calc = Calc::Balance).starts_with("Only one line"));
        assert!(problem(&|l| l[3].kind = Kind::Deduction).starts_with("Only one line"));
        assert_eq!(
            problem(&|l| l[0].amount = 101.0),
            "A percentage is at most 100"
        );
        assert!(problem(&|l| l[2].amount = -1.0).starts_with("Name every line"));
        assert!(problem(&|l| l[2].label = " ".into()).starts_with("Name every line"));
        assert!(problem(&|l| l[2].target_linked = true).starts_with("Only an earning"));
        // A template from before the calculations: its lines are fixed amounts.
        let old: Vec<TemplateLine> =
            serde_json::from_str(r#"[{"label":"Basic","kind":"earning","amount":0}]"#).unwrap();
        assert_eq!(old[0].calc, Calc::Fixed);
    }

    #[test]
    fn reads_stored_lines_in_rupees() {
        let v = Value::String(
            r#"[{"label":"Basic","kind":"earning","amount":30000.5},{"label":"PF","kind":"deduction","amount":1800,"targetLinked":false}]"#.into(),
        );
        let lines = lines_of(Some(&v));
        assert_eq!(lines[0].monthly_paise, 3_000_050);
        assert_eq!(lines[1].kind, Kind::Deduction);
        assert!(lines_of(Some(&Value::String("nope".into()))).is_empty());
        assert!(lines_of(None).is_empty());
    }
}
