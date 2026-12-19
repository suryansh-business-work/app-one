//! The plans an organization keeps in Admin, for the live block that shows them. Admin says the whole public list again
//! after each change and when this portal starts; the newest one is kept, one for each organization.

use mongodb::bson::{Bson, DateTime, Document, doc, to_bson};
use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::mail::escape;
use portal_engine::money::money;
use portal_engine::records::Records;
use serde_json::{Value, json};
use std::fmt::Write as _;

pub const EVENT: &str = "admin.pricing.snapshot";
const KEPT: &str = "website_pricing";

/// Keeps what Admin says, unless something newer is here already.
pub async fn keep(records: &Records, ev: &Envelope) -> Result<(), String> {
    let (Some(org), Some(at)) = (
        ev.data["org"].as_str().filter(|o| !o.is_empty()),
        ev.data["at"]
            .as_str()
            .and_then(|t| DateTime::parse_rfc3339_str(t).ok()),
    ) else {
        return Ok(());
    };
    let list = json!({ "plans": ev.data["plans"], "benefits": ev.data["benefits"] });
    let table = records.db.collection::<Document>(KEPT);
    let older = doc! { "_id": org, "at": { "$lt": at } };
    let now = doc! { "_id": org, "at": at, "list": to_bson(&list).map_err(|e| e.to_string())? };
    let there = table
        .replace_one(older, &now)
        .await
        .map_err(|e| e.to_string())?;
    if there.matched_count == 0 {
        // The first one; one that is as new or newer stays.
        table
            .update_one(doc! { "_id": org }, doc! { "$setOnInsert": { "at": at, "list": now.get("list").cloned().unwrap_or(Bson::Null) } })
            .upsert(true)
            .await
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// The kept list: `{ plans, benefits }`, both empty before Admin said anything.
pub async fn list(records: &Records, org: &str) -> ApiResult<Value> {
    let kept = records
        .db
        .collection::<Document>(KEPT)
        .find_one(doc! { "_id": org })
        .await?;
    let list = kept.and_then(|mut d| d.remove("list"));
    Ok(list.map_or_else(
        || json!({ "plans": [], "benefits": [] }),
        Bson::into_relaxed_extjson,
    ))
}

fn word<'a>(v: &'a Value, key: &str) -> Option<&'a str> {
    v[key].as_str().map(str::trim).filter(|s| !s.is_empty())
}

fn rows<'a>(list: &'a Value, key: &str) -> &'a [Value] {
    list[key].as_array().map_or(&[], Vec::as_slice)
}

/// What a plan costs, in words, and for how long.
fn cost(plan: &Value, currency: &str) -> Option<(String, &'static str)> {
    let each = match word(plan, "billing") {
        Some("monthly") => "a month",
        Some("quarterly") => "every 3 months",
        Some("yearly") => "a year",
        Some("one-time") => "once",
        _ => "",
    };
    if let Some(said) = word(plan, "priceLabel") {
        return Some((said.to_owned(), ""));
    }
    match plan["price"].as_f64() {
        Some(p) if p > 0.0 => Some((money(p, currency), each)),
        _ if word(plan, "billing") == Some("free") => Some(("Free".into(), "")),
        Some(_) => Some(("Free".into(), "")),
        None => None,
    }
}

/// What a plan gets of a benefit: nothing, all of it, or so much.
enum Gets<'a> {
    None,
    All,
    Some(&'a str),
}

fn gets<'a>(benefit: &'a Value, plan: &Value) -> Gets<'a> {
    let cell = plan["key"].as_str().map(|key| &benefit["cells"][key]);
    match cell {
        Some(Value::Bool(true)) => Gets::All,
        Some(Value::String(s)) => match s.trim() {
            "" | "-" | "—" | "✗" => Gets::None,
            "✓" => Gets::All,
            much => Gets::Some(much),
        },
        _ => Gets::None,
    }
}

/// What the block was told.
pub struct Look<'a> {
    pub columns: usize,
    /// Where the button of every plan goes; none: no buttons.
    pub url: Option<&'a str>,
    pub benefits: bool,
    pub table: bool,
}

fn card(plan: &Value, list: &Value, currency: &str, look: &Look<'_>) -> String {
    let mut out = String::from("<li class=\"cms-card\"><div class=\"cms-card-text\">");
    if let Some(b) = word(plan, "badgeLabel") {
        let _ = write!(out, "<span class=\"cms-badge\">{}</span>", escape(b));
    }
    let name = escape(word(plan, "name").unwrap_or_default());
    let _ = write!(out, "<h3>{name}</h3>");
    if let Some(t) = word(plan, "tagline") {
        let _ = write!(out, "<p>{}</p>", escape(t));
    }
    if let Some((price, each)) = cost(plan, currency) {
        let each = if each.is_empty() {
            String::new()
        } else {
            format!(" <span class=\"cms-meta\">{each}</span>")
        };
        let _ = write!(out, "<p class=\"cms-price\">{}{each}</p>", escape(&price));
    }
    if let Some(n) = word(plan, "priceNote") {
        let _ = write!(out, "<p class=\"cms-meta\">{}</p>", escape(n));
    }
    if look.benefits {
        let items: String = rows(list, "benefits")
            .iter()
            .filter_map(|b| {
                let label = escape(word(b, "label")?);
                match gets(b, plan) {
                    Gets::None => None,
                    Gets::All => Some(format!("<li>{label}</li>")),
                    Gets::Some(much) => Some(format!("<li>{label}: {}</li>", escape(much))),
                }
            })
            .collect();
        if !items.is_empty() {
            let _ = write!(out, "<ul class=\"cms-gets\">{items}</ul>");
        }
    }
    if let Some(url) = look.url {
        let label = escape(word(plan, "ctaLabel").unwrap_or("Choose this plan"));
        // Read out with the plan's name, as every plan may have the same words.
        let _ = write!(
            out,
            "<a class=\"button\" href=\"{url}\" aria-label=\"{label}: {name}\">{label}</a>"
        );
    }
    out.push_str("</div></li>");
    out
}

/// Every benefit beside every plan.
fn table(list: &Value) -> String {
    let plans = rows(list, "plans");
    let benefits = rows(list, "benefits");
    if benefits.is_empty() {
        return String::new();
    }
    let mut out = String::from(
        "<div class=\"cms-compare\" role=\"region\" aria-label=\"Compare the plans\" tabindex=\"0\"><table><thead><tr><th scope=\"col\">What you get</th>",
    );
    for p in plans {
        let name = escape(word(p, "name").unwrap_or_default());
        let _ = write!(out, "<th scope=\"col\">{name}</th>");
    }
    out.push_str("</tr></thead><tbody>");
    for b in benefits {
        let label = escape(word(b, "label").unwrap_or_default());
        let _ = write!(out, "<tr><th scope=\"row\">{label}</th>");
        for p in plans {
            let cell = match gets(b, p) {
                Gets::None => "No".to_owned(),
                Gets::All => "Yes".to_owned(),
                Gets::Some(much) => escape(much),
            };
            let _ = write!(out, "<td>{cell}</td>");
        }
        out.push_str("</tr>");
    }
    out.push_str("</tbody></table></div>");
    out
}

/// The plans as cards, with a table to compare them when the block asks for it. None while there is no plan.
pub fn draw(list: &Value, currency: &str, look: &Look<'_>) -> Option<String> {
    let plans = rows(list, "plans");
    if plans.is_empty() {
        return None;
    }
    let cards: String = plans
        .iter()
        .map(|p| card(p, list, currency, look))
        .collect();
    let mut out = format!(
        "<ul class=\"cms-cards\" style=\"--cms-cols:{}\">{cards}</ul>",
        look.columns
    );
    if look.table {
        out.push_str(&table(list));
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn look(url: Option<&str>, table: bool) -> Look<'_> {
        Look {
            columns: 2,
            url,
            benefits: true,
            table,
        }
    }

    #[test]
    fn says_what_a_plan_costs() {
        let of = |v: Value| cost(&v, "INR");
        let asked = |billing: &str| of(json!({ "price": 10, "billing": billing })).unwrap().1;
        assert_eq!(
            ["monthly", "quarterly", "yearly", "one-time", "odd"].map(asked),
            ["a month", "every 3 months", "a year", "once", ""]
        );
        let said = of(json!({ "price": 10, "priceLabel": "Ask us" })).unwrap();
        assert_eq!(said, ("Ask us".into(), ""));
        assert_eq!(of(json!({ "billing": "free" })).unwrap().0, "Free");
        assert_eq!(
            of(json!({ "price": 0, "billing": "monthly" })).unwrap().0,
            "Free"
        );
        assert_eq!(of(json!({ "billing": "monthly" })), None);
    }

    #[test]
    fn draws_cards_and_a_table_with_every_word_as_text() {
        let list = json!({
            "plans": [
                { "key": "a", "name": "A <b>", "tagline": "Start & see", "billing": "free", "badgeLabel": "New", "priceNote": "No card" },
                { "key": "b", "name": "B", "price": 10, "billing": "monthly", "ctaLabel": "Join" },
            ],
            "benefits": [
                { "label": "Help", "cells": { "a": "✓", "b": true } },
                { "label": "Seats", "cells": { "a": "—", "b": "5 <i>" } },
                { "label": "Nobody has it", "cells": {} },
            ],
        });
        let html = draw(&list, "INR", &look(Some("/join"), true)).unwrap();
        for part in [
            "--cms-cols:2",
            "<h3>A &lt;b&gt;</h3><p>Start &amp; see</p><p class=\"cms-price\">Free</p><p class=\"cms-meta\">No card</p>",
            "<ul class=\"cms-gets\"><li>Help</li></ul>",
            "<li>Help</li><li>Seats: 5 &lt;i&gt;</li>",
            "aria-label=\"Join: B\">Join</a>",
            ">Choose this plan</a>",
            "<tr><th scope=\"row\">Seats</th><td>No</td><td>5 &lt;i&gt;</td></tr>",
            "<tr><th scope=\"row\">Help</th><td>Yes</td><td>Yes</td></tr>",
        ] {
            assert!(html.contains(part), "{part} in {html}");
        }
        let html = draw(&list, "INR", &look(None, false)).unwrap();
        assert!(!html.contains("<a ") && !html.contains("<table>"));
        let bare = json!({ "plans": [{ "key": "a", "name": "A" }], "benefits": [] });
        let html = draw(&bare, "INR", &look(None, true)).unwrap();
        assert!(
            !html.contains("cms-gets") && !html.contains("<table>") && !html.contains("cms-price")
        );
        assert_eq!(draw(&json!({}), "INR", &look(None, true)), None);
    }
}
