//! The org chart's rules: where a seat may sit, what a seat's pay lines cost a month and a scorecard's weights.

use super::{to_paise, to_rupees};
use serde::Deserialize;
use std::collections::{HashMap, HashSet};

pub const SEATS_MAX: usize = 500;
pub const PAY_LINES_MAX: usize = 12;
pub const KRAS_MAX: usize = 10;
pub const KPIS_MAX: usize = 10;
const PAY_MAX: f64 = 1_000_000_000.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PayKind {
    Fixed,
    Variable,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PayEvery {
    Month,
    Year,
    /// Per sale, lead or anything counted: no monthly budget.
    Unit,
}

/// One line of what a seat pays, in rupees. A variable line has the expected amount and its range.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SeatPay {
    pub label: String,
    pub kind: PayKind,
    pub every: PayEvery,
    pub amount: f64,
    #[serde(default)]
    pub min: Option<f64>,
    #[serde(default)]
    pub max: Option<f64>,
    #[serde(default)]
    pub note: Option<String>,
}

/// How often a KPI is measured.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum KpiEvery {
    Month,
    Quarter,
    Year,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Kpi {
    pub name: String,
    #[serde(default)]
    pub unit: Option<String>,
    #[serde(default, rename = "target")]
    pub _target: Option<f64>,
    #[serde(rename = "every")]
    pub _every: KpiEvery,
    pub weight: f64,
}

/// A key result area: part of a seat's scorecard, measured by its KPIs.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Kra {
    pub title: String,
    #[serde(default)]
    pub description: Option<String>,
    pub weight: f64,
    #[serde(default)]
    pub kpis: Vec<Kpi>,
}

fn long(text: &str, max: usize) -> bool {
    text.trim().chars().count() > max
}

fn money_ok(amount: f64) -> bool {
    (0.0..=PAY_MAX).contains(&amount)
}

/// Reads a seat's pay lines, or says what is wrong with them.
pub fn pay_lines(text: &str) -> Result<Vec<SeatPay>, String> {
    let lines: Vec<SeatPay> =
        serde_json::from_str(text).map_err(|_| "The pay lines could not be read".to_owned())?;
    if lines.len() > PAY_LINES_MAX {
        return Err(format!("At most {PAY_LINES_MAX} pay lines"));
    }
    for l in &lines {
        let name = l.label.trim();
        if name.is_empty() || long(name, 80) {
            return Err("Name every pay line, in at most 80 characters".into());
        }
        if l.note.as_deref().is_some_and(|n| long(n, 240)) {
            return Err(format!("Keep the note of {name} to 240 characters"));
        }
        let range = [l.min, l.max];
        if !money_ok(l.amount) || range.iter().flatten().any(|x| !money_ok(*x)) {
            return Err(format!("Give {name} an amount from 0 to 1,000,000,000"));
        }
        if l.kind == PayKind::Fixed {
            if range.iter().any(Option::is_some) {
                return Err(format!("Only variable pay has a range; {name} is fixed"));
            }
        } else if l.min.is_some_and(|x| x > l.amount) || l.max.is_some_and(|x| x < l.amount) {
            return Err(format!(
                "The expected amount of {name} must be in its range"
            ));
        }
    }
    Ok(lines)
}

/// What a seat costs a month, in rupees: fixed pay and the expected variable pay; a yearly amount counts as a
/// twelfth and pay per unit is not budgeted.
pub fn monthly_cost(lines: &[SeatPay]) -> f64 {
    let paise: i64 = lines
        .iter()
        .map(|l| match l.every {
            PayEvery::Month => to_paise(l.amount),
            PayEvery::Year => to_paise(l.amount / 12.0),
            PayEvery::Unit => 0,
        })
        .sum();
    to_rupees(paise)
}

fn adds_to_100(weights: impl Iterator<Item = f64>) -> bool {
    (weights.sum::<f64>() - 100.0).abs() <= 0.01
}

/// Reads a seat's scorecard, or says what is wrong with it. The weights of the KRAs add up to 100, and so do the
/// weights of the KPIs inside each.
pub fn kras(text: &str) -> Result<Vec<Kra>, String> {
    let all: Vec<Kra> =
        serde_json::from_str(text).map_err(|_| "The KRAs could not be read".to_owned())?;
    if all.len() > KRAS_MAX {
        return Err(format!("At most {KRAS_MAX} KRAs"));
    }
    for kra in &all {
        let title = kra.title.trim();
        if title.is_empty() || long(title, 120) {
            return Err("Name every KRA, in at most 120 characters".into());
        }
        if kra.description.as_deref().is_some_and(|d| long(d, 500)) {
            return Err(format!("Keep the description of {title} to 500 characters"));
        }
        if kra.kpis.len() > KPIS_MAX {
            return Err(format!("At most {KPIS_MAX} KPIs in {title}"));
        }
        if kra.kpis.iter().any(|k| {
            k.name.trim().is_empty()
                || long(&k.name, 120)
                || k.unit.as_deref().is_some_and(|u| long(u, 24))
        }) {
            return Err(format!(
                "Name every KPI of {title}, in at most 120 characters (its unit in 24)"
            ));
        }
        if kra.weight < 0.0 || kra.kpis.iter().any(|k| k.weight < 0.0) {
            return Err("A weight cannot be negative".into());
        }
        if !kra.kpis.is_empty() && !adds_to_100(kra.kpis.iter().map(|k| k.weight)) {
            return Err(format!("The KPI weights of {title} must add up to 100"));
        }
    }
    if !all.is_empty() && !adds_to_100(all.iter().map(|k| k.weight)) {
        return Err("The KRA weights must add up to 100".into());
    }
    Ok(all)
}

/// Would `seat` under `parent` sit under itself? `parents` gives every seat's parent.
pub fn goes_round(parents: &HashMap<String, String>, seat: &str, parent: &str) -> bool {
    let mut seen = HashSet::new();
    let mut at = Some(parent);
    while let Some(id) = at {
        if id == seat {
            return true;
        }
        if !seen.insert(id) {
            return false;
        }
        at = parents.get(id).map(String::as_str);
    }
    false
}

/// `seat` and every seat under it, the seat itself first.
pub fn branch(parents: &HashMap<String, String>, seat: &str) -> Vec<String> {
    let mut out = vec![seat.to_owned()];
    let mut at = 0;
    while at < out.len() {
        let mut under: Vec<String> = parents
            .iter()
            .filter(|(id, parent)| **parent == out[at] && !out.contains(id))
            .map(|(id, _)| id.clone())
            .collect();
        under.sort();
        out.extend(under);
        at += 1;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn bad_pay(v: &Value) -> String {
        pay_lines(&v.to_string()).unwrap_err()
    }

    #[test]
    fn a_seat_costs_its_fixed_and_expected_variable_pay() {
        let lines = pay_lines(
            &json!([
                { "label": "Salary", "kind": "fixed", "every": "month", "amount": 50000 },
                { "label": "Bonus", "kind": "fixed", "every": "year", "amount": 100_000 },
                { "label": "Incentive", "kind": "variable", "every": "month", "amount": 5000, "min": 0, "max": 12000, "note": "On target" },
                { "label": "Commission", "kind": "variable", "every": "unit", "amount": 300 },
            ])
            .to_string(),
        )
        .unwrap();
        assert!((monthly_cost(&lines) - 63_333.33).abs() < 1e-9);
        assert!(monthly_cost(&[]).abs() < 1e-9);
    }

    #[test]
    fn pay_lines_are_named_in_range_and_few() {
        let line = json!({ "label": "Salary", "kind": "fixed", "every": "month", "amount": 1 });
        let with = |changes: &[(&str, Value)]| {
            let mut l = line.clone();
            for (key, v) in changes {
                l[*key] = v.clone();
            }
            json!([l])
        };
        assert_eq!(
            pay_lines("nope").unwrap_err(),
            "The pay lines could not be read"
        );
        assert_eq!(
            bad_pay(&json!(vec![line.clone(); 13])),
            "At most 12 pay lines"
        );
        assert!(bad_pay(&with(&[("label", json!(" "))])).starts_with("Name every pay line"));
        assert!(bad_pay(&with(&[("note", json!("x".repeat(241)))])).contains("240"));
        assert!(bad_pay(&with(&[("amount", json!(-1))])).starts_with("Give Salary an amount"));
        assert!(bad_pay(&with(&[("min", json!(1))])).contains("is fixed"));
        for (key, v) in [("max", json!(0.5)), ("min", json!(2))] {
            let range = with(&[("kind", json!("variable")), (key, v)]);
            assert!(bad_pay(&range).contains("must be in its range"));
        }
    }

    #[test]
    fn a_scorecards_weights_add_up_to_100() {
        let kpi = json!({ "name": "Deals", "unit": "deals", "target": 5, "every": "month", "weight": 100 });
        let kra = |weight: f64| json!({ "title": "Sales", "weight": weight, "kpis": [kpi] });
        assert!(kras("[]").unwrap().is_empty());
        let two = json!([kra(33.33), kra(66.67)]).to_string();
        assert_eq!(kras(&two).unwrap().len(), 2);
        let bad = |v: &Value| kras(&v.to_string()).unwrap_err();
        assert_eq!(
            bad(&json!([kra(90.0)])),
            "The KRA weights must add up to 100"
        );
        assert_eq!(bad(&json!({})), "The KRAs could not be read");
        assert_eq!(bad(&json!(vec![kra(1.0); 11])), "At most 10 KRAs");
        let change = |f: &dyn Fn(&mut Value)| {
            let mut k = kra(100.0);
            f(&mut k);
            bad(&json!([k]))
        };
        assert!(change(&|k| k["title"] = json!("")).starts_with("Name every KRA"));
        assert!(change(&|k| k["description"] = json!("x".repeat(501))).contains("500"));
        assert!(change(&|k| k["kpis"] = json!(vec![kpi.clone(); 11])).contains("At most 10"));
        assert!(change(&|k| k["kpis"][0]["name"] = json!("")).contains("every KPI of Sales"));
        assert!(change(&|k| k["kpis"][0]["weight"] = json!(40)).contains("KPI weights of Sales"));
        assert_eq!(
            change(&|k| k["weight"] = json!(-1)),
            "A weight cannot be negative"
        );
    }

    #[test]
    fn a_seat_never_sits_under_its_own_team() {
        let parents: HashMap<String, String> =
            [("b", "a"), ("c", "b"), ("d", "a"), ("x", "y"), ("y", "x")]
                .map(|(k, v)| (k.to_owned(), v.to_owned()))
                .into();
        assert!(goes_round(&parents, "a", "c"));
        assert!(goes_round(&parents, "a", "a"));
        assert!(!goes_round(&parents, "c", "d"));
        assert!(
            !goes_round(&parents, "a", "x"),
            "an old circle ends the walk"
        );
        assert_eq!(branch(&parents, "a"), ["a", "b", "d", "c"]);
        assert_eq!(branch(&parents, "x"), ["x", "y"]);
    }
}
