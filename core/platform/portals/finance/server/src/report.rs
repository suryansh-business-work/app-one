//! The profit report: the offerings of the profit calculator as a PDF, and a saved scenario's result as an email to a
//! colleague.

use crate::invoices::desk;
use crate::money::ProfitResults;
use crate::notices::{self, Notice, letter};
use crate::pdf::{self, Align};
use crate::routes::{Scenario, calculate, jsons, one, one_error, refuse};
use crate::rules::text;
use portal_engine::error::ApiResult;
use portal_engine::money::money;
use portal_engine::records::Records;
use portal_engine::tenancy;
use schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{Value, json};

/// What an offering is called when nobody named it.
fn name_of(label: &str, i: usize) -> String {
    let label = label.trim();
    if label.is_empty() {
        format!("Offering {}", i + 1)
    } else {
        label.to_owned()
    }
}

/// The report of a scenario, saved or not: one line per offering, for all its batches.
pub async fn profit_pdf(records: &Records, org: &str, s: &Scenario) -> ApiResult<Vec<u8>> {
    let (results, totals) = calculate(&s.entries)?;
    let desk = desk(records, org).await?;
    let cash = |n: f64| money(n, &desk.currency);
    let line = |name: String, batches: i64, [all, costs, supplier, partner, business]: [f64; 5]| {
        let mut row = vec![name, batches.to_string()];
        row.extend([all, costs, supplier, partner, business].map(cash));
        row
    };
    let mut rows: Vec<Vec<String>> = s
        .entries
        .iter()
        .zip(&results)
        .enumerate()
        .map(|(i, (e, r))| {
            let ProfitResults { scaled: t, .. } = r;
            let sums = [
                t.collection_total,
                t.expense_total,
                t.supplier_net,
                t.partner_net,
                t.business_net,
            ];
            line(name_of(&e.label, i), t.batches, sums)
        })
        .collect();
    let sums = [
        totals.collection_total,
        totals.expense_total,
        totals.supplier_net,
        totals.partner_net,
        totals.business_net,
    ];
    rows.push(line("All offerings".into(), totals.batches, sums));
    let mut facts = vec![desk.business()];
    if !s.name.trim().is_empty() {
        facts.push(s.name.trim().to_owned());
    }
    if !s.notes.trim().is_empty() {
        facts.push(s.notes.trim().to_owned());
    }
    let columns = [
        ("Offering", 190.0, Align::Left),
        ("Batches", 60.0, Align::Right),
        ("Collected", 100.0, Align::Right),
        ("Expenses", 100.0, Align::Right),
        ("Supplier keeps", 100.0, Align::Right),
        ("Partner keeps", 100.0, Align::Right),
        ("Business keeps", 100.0, Align::Right),
    ];
    Ok(pdf::table("Profit report", &facts, &columns, &rows))
}

/// Who gets a scenario's result.
#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
#[serde(default, deny_unknown_fields)]
pub struct MailReport {
    /// The email address of someone in the organization.
    pub to: String,
    /// Your own words at the top.
    pub note: String,
}

/// Emails what a saved scenario comes to. It holds the business's margins, so it goes to the organization's own
/// people only; a second click within a minute sends nothing.
pub async fn mail(
    records: &Records,
    org: &str,
    by: &str,
    id: &str,
    m: &MailReport,
) -> ApiResult<Value> {
    let scenario = one(records, org, "profit-scenarios", id).await?;
    let to = m.to.trim();
    let people = tenancy::members(&records.db, org).await?;
    if !people.iter().any(|p| p.email.eq_ignore_ascii_case(to)) {
        return Err(one_error("to", "Choose someone of your organization."));
    }
    if m.note.chars().count() > 1000 {
        return Err(one_error("note", "At most 1000 characters."));
    }
    let name = text(&scenario.values, "name").unwrap_or_default();
    let (results, totals) = calculate(&jsons(&scenario, "entries"))?;
    let entries: Vec<crate::money::ProfitInputs> = jsons(&scenario, "entries");
    let desk = desk(records, org).await?;
    let cash = |n: f64| money(n, &desk.currency);
    let mut lines: Vec<String> = entries
        .iter()
        .zip(&results)
        .enumerate()
        .map(|(i, (e, r))| {
            let (all, left) = (cash(r.scaled.collection_total), cash(r.scaled.business_net));
            format!(
                "{}: collected {all}, the business keeps {left}",
                name_of(&e.label, i)
            )
        })
        .collect();
    lines.push(format!(
        "All offerings: collected {}, suppliers {}, partners {}, the business keeps {}",
        cash(totals.collection_total),
        cash(totals.supplier_net),
        cash(totals.partner_net),
        cash(totals.business_net)
    ));
    let who = to.split('@').next().unwrap_or(to);
    let n = Notice {
        event: "profit-report",
        record: format!("profit-scenarios:{id}"),
        to,
        subject: format!("Profit report: {name}"),
        body: letter(who, &m.note, &lines, &desk),
        amount: Some(totals.business_net).filter(|n| *n >= 0.0),
    };
    if !notices::queue(records, org, by, n, Some(60)).await? {
        return Err(refuse("This report went to them a moment ago."));
    }
    Ok(json!({ "sent": true, "to": to }))
}
