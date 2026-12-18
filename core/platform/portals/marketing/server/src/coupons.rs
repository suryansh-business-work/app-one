//! Coupons: whether a code applies to an order and what it takes off. A percentage discount, rounded down to whole
//! currency units, within the coupon's dates, minimum order and usage limits.

use crate::util::{flag, int, num, round2, text};
use portal_engine::money::money;
use serde::Serialize;
use serde_json::{Map, Value};

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Quote {
    pub code: String,
    pub original: f64,
    pub discount: f64,
    pub total: f64,
    pub discount_pct: f64,
}

/// What the evaluation needs besides the coupon.
pub struct Order<'a> {
    pub amount: f64,
    /// Today, `YYYY-MM-DD`.
    pub today: &'a str,
    /// Earlier redemptions by the same person.
    pub used_by_person: i64,
    /// The organization's currency, for what the customer is told.
    pub currency: &'a str,
}

/// Upper-cased and trimmed, as codes are stored.
pub fn normalize_code(code: &str) -> String {
    code.trim().to_uppercase()
}

/// `coupon`: the coupon record's values, or None when no live coupon has the code.
pub fn evaluate(coupon: Option<&Map<String, Value>>, order: &Order) -> Result<Quote, String> {
    let original = round2(order.amount.max(0.0));
    let c = coupon
        .filter(|c| flag(c, "active") != Some(false))
        .ok_or("Invalid or inactive coupon code")?;
    if text(c, "validFrom").is_some_and(|f| order.today < f.as_str()) {
        return Err("Coupon is not active yet".into());
    }
    if text(c, "validUntil").is_some_and(|u| order.today > u.as_str()) {
        return Err("Coupon has expired".into());
    }
    let min = num(c, "minOrder").unwrap_or(0.0);
    if min > 0.0 && original < min {
        return Err(format!(
            "Minimum order of {} required",
            money(min, order.currency)
        ));
    }
    let used = int(c, "usedCount").unwrap_or(0);
    if int(c, "maxUses").is_some_and(|max| max > 0 && used >= max) {
        return Err("Coupon usage limit reached".into());
    }
    if int(c, "perUserLimit").is_some_and(|limit| limit > 0 && order.used_by_person >= limit) {
        return Err("You have already used this coupon".into());
    }
    let pct = num(c, "discountPct").unwrap_or(0.0).clamp(0.0, 100.0);
    // Whole units, rounded down; the tiny margin keeps exact products (50.0 computed as 49.999…) whole.
    let discount = (original * pct / 100.0 + 1e-9).floor();
    Ok(Quote {
        code: text(c, "code").unwrap_or_default(),
        original,
        discount,
        total: round2((original - discount).max(0.0)),
        discount_pct: pct,
    })
}

/// Field problems of a coupon before it is saved (the form shows them; the engine checks types and the code pattern).
pub fn check(values: &Map<String, Value>) -> Vec<(&'static str, &'static str)> {
    let mut out = Vec::new();
    match num(values, "discountPct") {
        None => out.push(("discountPct", "Discount is required")),
        Some(p) if p < 1.0 => out.push(("discountPct", "Min 1%")),
        Some(p) if p > 100.0 => out.push(("discountPct", "Max 100%")),
        _ => {}
    }
    for key in ["maxUses", "perUserLimit"] {
        if let Some(n) = num(values, key)
            && (n < 1.0 || n.fract() != 0.0)
        {
            out.push((key, "Must be a whole number of at least 1"));
        }
    }
    if let (Some(from), Some(until)) = (text(values, "validFrom"), text(values, "validUntil"))
        && until < from
    {
        out.push((
            "validUntil",
            "The coupon must end on or after the day it starts",
        ));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn coupon(v: Value) -> Map<String, Value> {
        v.as_object().unwrap().clone()
    }

    fn order(amount: f64) -> Order<'static> {
        Order {
            amount,
            today: "2026-12-12",
            used_by_person: 0,
            currency: "INR",
        }
    }

    #[test]
    fn takes_a_percentage_off() {
        let ten = coupon(json!({ "code": "TEN", "discountPct": 10 }));
        let q = evaluate(Some(&ten), &order(500.0)).unwrap();
        assert_eq!((q.discount, q.total), (50.0, 450.0));
        let prev = coupon(json!({ "code": "PREV", "discountPct": 25 }));
        let q = evaluate(Some(&prev), &order(200.0)).unwrap();
        assert_eq!((q.discount, q.total), (50.0, 150.0));
    }

    #[test]
    fn rounds_the_discount_down_to_whole_units() {
        let c = coupon(json!({ "code": "X", "discountPct": 15 }));
        let q = evaluate(Some(&c), &order(99.99)).unwrap();
        assert_eq!((q.discount, q.total), (14.0, 85.99));
    }

    #[test]
    fn refuses_outside_its_limits() {
        let min = coupon(json!({ "code": "MIN1000", "discountPct": 10, "minOrder": 1000 }));
        assert!(
            evaluate(Some(&min), &order(500.0))
                .unwrap_err()
                .contains("Minimum order")
        );
        let cap = coupon(json!({ "code": "CAP", "discountPct": 10, "maxUses": 1, "usedCount": 1 }));
        assert!(
            evaluate(Some(&cap), &order(500.0))
                .unwrap_err()
                .contains("usage limit")
        );
        let once = coupon(json!({ "code": "ONCE", "discountPct": 10, "perUserLimit": 1 }));
        let again = Order {
            used_by_person: 1,
            ..order(500.0)
        };
        assert!(
            evaluate(Some(&once), &again)
                .unwrap_err()
                .contains("already used")
        );
        let off = coupon(json!({ "code": "OFF", "discountPct": 10, "active": false }));
        assert_eq!(
            evaluate(Some(&off), &order(500.0)).unwrap_err(),
            "Invalid or inactive coupon code"
        );
        assert_eq!(
            evaluate(None, &order(500.0)).unwrap_err(),
            "Invalid or inactive coupon code"
        );
        let later = coupon(json!({ "code": "L", "discountPct": 10, "validFrom": "2026-12-13" }));
        assert_eq!(
            evaluate(Some(&later), &order(5.0)).unwrap_err(),
            "Coupon is not active yet"
        );
        let gone = coupon(json!({ "code": "G", "discountPct": 10, "validUntil": "2026-12-11" }));
        assert_eq!(
            evaluate(Some(&gone), &order(5.0)).unwrap_err(),
            "Coupon has expired"
        );
        let last_day =
            coupon(json!({ "code": "G", "discountPct": 10, "validUntil": "2026-12-12" }));
        assert!(evaluate(Some(&last_day), &order(5.0)).is_ok());
    }

    #[test]
    fn checks_the_form() {
        assert_eq!(
            check(&coupon(json!({}))),
            vec![("discountPct", "Discount is required")]
        );
        assert_eq!(
            check(&coupon(json!({ "discountPct": 101 }))),
            vec![("discountPct", "Max 100%")]
        );
        assert_eq!(
            check(&coupon(json!({ "discountPct": 0 }))),
            vec![("discountPct", "Min 1%")]
        );
        assert!(check(&coupon(json!({ "discountPct": 1 }))).is_empty());
        assert!(check(&coupon(json!({ "discountPct": 100, "maxUses": 50 }))).is_empty());
        assert_eq!(
            check(&coupon(json!({ "discountPct": 10, "maxUses": 2.5 })))[0].0,
            "maxUses"
        );
        assert_eq!(
            check(&coupon(json!({ "discountPct": 10, "perUserLimit": 0 })))[0].0,
            "perUserLimit"
        );
        assert_eq!(normalize_code("  summer25  "), "SUMMER25");
    }
}
