//! Coupons: codes made in Marketing and copied here by its events. Whether a code counts is decided in the order's own
//! transaction, so that a code for ten orders is never used eleven times.

use crate::money;
use crate::tx::{Save, Stored, Tx};
use crate::util::{Values, bad_field, int, now_iso, opt, s, yes};
use mongodb::bson::{Document, doc};
use portal_engine::error::ApiResult;
use serde::{Deserialize, Serialize};
use serde_json::json;

pub const MODULE: &str = "coupons";

/// How often a coupon was used: the copy from Marketing never touches this.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
struct Uses {
    used: i64,
}

/// A coupon that counts for an order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Found {
    pub id: String,
    pub code: String,
    /// Hundredths of a percent.
    pub percent: i64,
}

/// Why a coupon does not count for items worth `subtotal`, as far as the coupon itself says.
fn problem(v: &Values, used: i64, subtotal: i64, today: &str, currency: &str) -> Option<String> {
    let code = s(v, "code");
    let percent = money::of(v.get("discountPct")).unwrap_or(0);
    if !yes(v, "active") || !(1..=10_000).contains(&percent) {
        return Some(format!("{code} cannot be used."));
    }
    if opt(v, "validFrom").is_some_and(|d| today < d) {
        return Some(format!("{code} cannot be used yet."));
    }
    if opt(v, "validUntil").is_some_and(|d| today > d) {
        return Some(format!("{code} is no longer valid."));
    }
    let least = money::of(v.get("minOrder")).unwrap_or(0);
    if subtotal < least {
        let least = money::shown(least, currency);
        return Some(format!("{code} counts from {least}."));
    }
    let most = int(v, "maxUses");
    if most > 0 && used >= most {
        return Some(format!("{code} was used up."));
    }
    None
}

/// The coupon with this code, when it counts for this order.
pub async fn find(
    tx: &mut Tx<'_>,
    code: &str,
    subtotal: i64,
    email: &str,
    phone: &str,
) -> ApiResult<Found> {
    let code = code.trim().to_uppercase();
    let refused = |m: String| bad_field("coupon", m);
    let same = tx.all(MODULE, doc! { "values.code": &code }).await?;
    // A code made again in Marketing: the live one counts.
    let Some(c) = same
        .iter()
        .find(|c| yes(c.values(), "active"))
        .or(same.first())
    else {
        return Err(refused(format!("There is no code {code}.")));
    };
    let v = c.values();
    let used = c.detail::<Uses>()?.used;
    let currency = tx.records.currency(tx.org);
    if let Some(p) = problem(v, used, subtotal, &now_iso()[..10], &currency) {
        return Err(refused(p));
    }
    let each = int(v, "perUserLimit");
    let mut who: Vec<Document> = Vec::new();
    for (k, t) in [
        ("email", email.trim().to_lowercase()),
        ("phone", phone.trim().to_owned()),
    ] {
        if !t.is_empty() {
            who.push(doc! { format!("values.{k}"): t });
        }
    }
    if each > 0 && !who.is_empty() {
        let theirs =
            doc! { "detail.coupon": c.id(), "values.status": { "$ne": "cancelled" }, "$or": who };
        let times = i64::try_from(tx.all("orders", theirs).await?.len()).unwrap_or(i64::MAX);
        if times >= each {
            return Err(refused(format!("You already used {code}.")));
        }
    }
    Ok(Found {
        id: c.id().to_owned(),
        code,
        percent: money::of(v.get("discountPct")).unwrap_or(0),
    })
}

/// Counts an order that took the coupon (1) or let go of it (-1).
pub async fn count(tx: &mut Tx<'_>, id: &str, by: i64) -> ApiResult<()> {
    let Some(c): Option<Stored> = tx.maybe(MODULE, id).await? else {
        return Ok(());
    };
    let used = (c.detail::<Uses>()?.used + by).max(0);
    let mut values = c.values().clone();
    values.insert("used".into(), json!(used));
    tx.save(MODULE, &c, &values, Some(&Uses { used }), Save::Figure)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    #[test]
    fn says_why_a_code_does_not_count() {
        let base = json!({
            "code": "TEN", "active": true, "discountPct": 10, "minOrder": 100, "maxUses": 2,
            "validFrom": "2026-01-01", "validUntil": "2026-01-31"
        });
        let check = |change: Value, used, subtotal, today| {
            let mut v = base.as_object().unwrap().clone();
            v.extend(change.as_object().unwrap().clone());
            problem(&v, used, subtotal, today, "EUR").unwrap_or_default()
        };
        let none = json!({});
        assert_eq!(check(none.clone(), 1, 10_000, "2026-01-31"), "");
        for (change, used, subtotal, today, why) in [
            (
                json!({ "active": false }),
                0,
                10_000,
                "2026-01-05",
                "cannot be used.",
            ),
            (
                json!({ "discountPct": 0 }),
                0,
                10_000,
                "2026-01-05",
                "cannot be used.",
            ),
            (
                json!({ "discountPct": 101 }),
                0,
                10_000,
                "2026-01-05",
                "cannot be used.",
            ),
            (none.clone(), 0, 10_000, "2025-12-31", "cannot be used yet."),
            (none.clone(), 0, 10_000, "2026-02-01", "no longer valid."),
            (none.clone(), 0, 9_999, "2026-01-05", "counts from"),
            (none, 2, 10_000, "2026-01-05", "was used up."),
        ] {
            let said = check(change, used, subtotal, today);
            assert!(said.starts_with("TEN ") && said.contains(why), "{said}");
        }
    }
}
