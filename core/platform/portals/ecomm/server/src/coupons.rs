//! Coupons: codes made in Marketing and copied here by its events. What a code counts for (some products only, at most
//! so much, a first order) is chosen here. Whether it counts is decided in the order's own transaction, so that a code
//! for ten orders is never used eleven times.

use crate::collections::{matching, with_below};
use crate::money::{self, Money, mul_div};
use crate::orders::Line;
use crate::own::{self, rows, whole};
use crate::tx::{self, Save, Stored, Tx};
use crate::util::{Values, bad_field, int, now_iso, opt, s, yes};
use crate::{collections, in_tx, products};
use mongodb::bson::{Bson, Document, doc};
use portal_engine::error::ApiResult;
use portal_engine::records::{Actor, Records};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

pub const MODULE: &str = "coupons";
const MISSING: &str = "No such coupon.";
/// The most products, categories, brands or collections a coupon names.
const MOST: usize = 200;

/// What a coupon counts for. Nothing named: for every product.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Rules {
    pub products: Vec<String>,
    pub categories: Vec<String>,
    pub brands: Vec<String>,
    pub collections: Vec<String>,
    /// The most it takes off, minor units; 0 is any.
    pub most_off: i64,
    /// Only for who never ordered before.
    pub first_order: bool,
}

/// What the shop keeps of a coupon itself: the copy from Marketing never touches this.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
struct Detail {
    used: i64,
    rules: Rules,
}

/// A coupon that counts for an order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Found {
    pub id: String,
    pub code: String,
    /// Hundredths of a percent.
    pub percent: i64,
    pub rules: Rules,
}

impl Rules {
    fn lists(&self) -> [(&'static str, &Vec<String>); 4] {
        [
            (products::MODULE, &self.products),
            ("categories", &self.categories),
            ("brands", &self.brands),
            (collections::MODULE, &self.collections),
        ]
    }

    fn for_all(&self) -> bool {
        self.lists().iter().all(|(_, ids)| ids.is_empty())
    }

    /// What finds the products it counts for.
    async fn finds(&self, records: &Records, org: &str) -> ApiResult<Vec<Document>> {
        let mut any = vec![doc! { "_id": { "$in": &self.products } }];
        let mut inside = Vec::new();
        for c in &self.categories {
            inside.extend(with_below(records, org, c).await?);
        }
        any.push(doc! { "values.category": { "$in": inside } });
        any.push(doc! { "values.brand": { "$in": &self.brands } });
        let theirs = doc! { "orgId": org, "deletedAt": Bson::Null, "_id": { "$in": &self.collections }, "values.active": true };
        let found = own::some(records, collections::MODULE, theirs, 200).await?;
        for c in found.into_iter().map(Stored::new) {
            let today = now_iso();
            if collections::is_on(c.values(), &today[..10]) {
                let chosen = c.detail::<collections::Detail>()?.products;
                any.push(matching(records, org, c.values(), &chosen).await?);
            }
        }
        Ok(any)
    }

    /// Which of `lines` it counts for.
    pub async fn cover(
        &self,
        records: &Records,
        org: &str,
        lines: &[Line],
    ) -> ApiResult<Vec<bool>> {
        if self.for_all() {
            return Ok(vec![true; lines.len()]);
        }
        let ids: Vec<&str> = lines.iter().map(|l| l.product.as_str()).collect();
        let any = self.finds(records, org).await?;
        let filter = doc! { "orgId": org, "$and": [{ "_id": { "$in": ids } }, { "$or": any }] };
        let fit = own::some(records, products::MODULE, filter, 100).await?;
        let fits = |l: &Line| fit.iter().any(|p| p.get_str("_id") == Ok(&l.product));
        Ok(lines.iter().map(fits).collect())
    }
}

impl Found {
    /// What it takes off items worth `worth`.
    pub fn off(&self, worth: i64) -> i64 {
        let off = mul_div(worth, self.percent, 10_000);
        if self.rules.most_off > 0 {
            off.min(self.rules.most_off)
        } else {
            off
        }
    }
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

/// The coupon with this code, when it counts for this order, and which of its lines it counts for.
pub async fn find(
    tx: &mut Tx<'_>,
    code: &str,
    lines: &[Line],
    email: &str,
    phone: &str,
) -> ApiResult<(Found, Vec<bool>)> {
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
    let Detail { used, rules } = c.detail()?;
    let currency = tx.records.currency(tx.org);
    let covered = rules.cover(tx.records, tx.org, lines).await?;
    let worth = worth(lines, &covered);
    if !covered.contains(&true) {
        return Err(refused(format!("{code} is not for these products.")));
    }
    if let Some(p) = problem(v, used, worth, &now_iso()[..10], &currency) {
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
    if rules.first_order && !who.is_empty() {
        let theirs = doc! { "orgId": tx.org, "deletedAt": Bson::Null, "values.status": { "$ne": "cancelled" }, "$or": who.clone() };
        if tx.find_one("orders", theirs).await?.is_some() {
            return Err(refused(format!("{code} is only for a first order.")));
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
    let found = Found {
        id: c.id().to_owned(),
        code,
        percent: money::of(v.get("discountPct")).unwrap_or(0),
        rules,
    };
    Ok((found, covered))
}

/// What the covered `lines` cost.
pub fn worth(lines: &[Line], covered: &[bool]) -> i64 {
    let theirs = lines.iter().zip(covered).filter(|(_, yes)| **yes);
    theirs
        .map(|(l, _)| l.quantity.saturating_mul(l.price))
        .fold(0, i64::saturating_add)
}

/// Counts an order that took the coupon (1) or let go of it (-1).
pub async fn count(tx: &mut Tx<'_>, id: &str, by: i64) -> ApiResult<()> {
    let Some(c): Option<Stored> = tx.maybe(MODULE, id).await? else {
        return Ok(());
    };
    let mut d: Detail = c.detail()?;
    d.used = (d.used + by).max(0);
    let mut values = c.values().clone();
    values.insert("used".into(), json!(d.used));
    tx.save(MODULE, &c, &values, Some(&d), Save::Figure).await?;
    Ok(())
}

#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct RulesInput {
    /// Record ids of what the code counts for; all four empty: every product.
    pub products: Vec<String>,
    /// Also everything inside them.
    pub categories: Vec<String>,
    pub brands: Vec<String>,
    pub collections: Vec<String>,
    /// The most it takes off an order; 0 or left out is any.
    pub most_off: Option<Money>,
    /// Only for who never ordered before.
    pub first_order: bool,
}

/// Chooses what a coupon counts for. Orders already placed keep their discount.
pub async fn set_rules(
    records: &Records,
    org: &str,
    id: &str,
    input: &RulesInput,
    actor: &Actor,
) -> ApiResult<Value> {
    let tidy = |ids: &[String]| {
        let mut ids = ids.to_vec();
        ids.sort();
        ids.dedup();
        ids
    };
    let rules = Rules {
        products: tidy(&input.products),
        categories: tidy(&input.categories),
        brands: tidy(&input.brands),
        collections: tidy(&input.collections),
        most_off: input.most_off.map_or(0, |m| m.0),
        first_order: input.first_order,
    };
    for (module, ids) in rules.lists() {
        if ids.len() > MOST {
            return Err(bad_field(module, format!("Choose at most {MOST}.")));
        }
        let there = doc! { "orgId": org, "deletedAt": Bson::Null, "_id": { "$in": ids } };
        let there = records.coll(module).count_documents(there).await?;
        if usize::try_from(there).unwrap_or(0) < ids.len() {
            return Err(bad_field(module, "Choose existing ones."));
        }
    }
    let saved: ApiResult<Stored> = in_tx!(records, org, actor, |tx| {
        let c = tx.live(MODULE, id, MISSING).await?;
        let mut d: Detail = c.detail()?;
        d.rules = rules.clone();
        tx.save(MODULE, &c, c.values(), Some(&d), Save::Change)
            .await
    });
    view(records, org, &saved?).await
}

/// A coupon with what it counts for, by name, and what it brought.
async fn view(records: &Records, org: &str, c: &Stored) -> ApiResult<Value> {
    let d: Detail = c.detail()?;
    let mut named = Map::new();
    for (module, ids) in d.rules.lists() {
        let theirs = doc! { "orgId": org, "_id": { "$in": ids } };
        let found = own::some(records, module, theirs, 200).await?;
        let found = found.into_iter().map(Stored::new);
        let list = found.map(|r| json!({ "id": r.id(), "name": r.values()["name"] }));
        named.insert(module.into(), list.collect());
    }
    let sold = doc! { "orgId": org, "deletedAt": Bson::Null, "detail.coupon": c.id(), "values.status": { "$ne": "cancelled" }, "detail.test": { "$ne": true } };
    let sums = doc! { "_id": Bson::Null, "n": { "$sum": 1_i64 }, "sales": { "$sum": "$detail.total" }, "off": { "$sum": "$detail.discount" } };
    let pipeline = vec![doc! { "$match": sold }, doc! { "$group": sums }];
    let sums = rows(records, "orders", pipeline).await?;
    let of = |k: &str| sums.first().map_or(0, |r| whole(r, k));
    Ok(json!({
        "record": c.view.json(), "rules": named, "mostOff": money::major(d.rules.most_off),
        "firstOrder": d.rules.first_order, "forAll": d.rules.for_all(),
        "orders": of("n"), "sales": money::major(of("sales")), "given": money::major(of("off")),
    }))
}

/// [`view`] of the coupon `id`.
pub async fn one(records: &Records, org: &str, id: &str) -> ApiResult<Value> {
    let c = tx::read(records, org, MODULE, id, MISSING).await?;
    view(records, org, &c).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_off_at_most_what_it_may() {
        let mut c = Found {
            id: String::new(),
            code: String::new(),
            percent: 1000,
            rules: Rules::default(),
        };
        assert_eq!(c.off(50_005), 5001);
        c.rules.most_off = 2000;
        assert_eq!((c.off(50_005), c.off(1000)), (2000, 100));
    }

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
