//! How an organization's shop works: one document per organization, with defaults for what nobody chose yet.

use crate::money::{self, Money};
use crate::util::{Values, bad_field, conflict};
use mongodb::bson::{self, DateTime, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::Records;
use portal_engine::values::{FieldErrors, is_email};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub const COLL: &str = "_shop_settings";
/// What a product can be asked to have before it goes on sale (a price always).
pub const NEEDS: [&str; 4] = ["photo", "category", "description", "stock"];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Loyalty {
    pub on: bool,
    /// Minor units a customer spends for one point.
    pub spend_per_point: i64,
    /// Minor units one point is worth.
    pub point_value: i64,
    /// The fewest points used at once.
    pub min_points: i64,
    /// The most of an order points may pay, in percent.
    pub max_percent: i64,
}

impl Default for Loyalty {
    fn default() -> Self {
        Self {
            on: false,
            spend_per_point: 10_000,
            point_value: 100,
            min_points: 50,
            max_percent: 50,
        }
    }
}

/// The shop page shoppers open without signing in (`/p/{org}`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
#[allow(clippy::struct_excessive_bools)]
pub struct ShopPage {
    pub on: bool,
    pub tagline: String,
    /// A line over every page.
    pub announcement: String,
    pub whatsapp: String,
    pub social_links: Vec<String>,
    /// Shoppers may pay when the order arrives.
    pub cod: bool,
    /// What that costs on top, minor units.
    pub cod_fee: i64,
    /// Orders that may be paid on delivery; a most of 0 is any.
    pub cod_min: i64,
    pub cod_max: i64,
    /// Starts of postal codes where nobody can pay on delivery.
    pub cod_blocked: Vec<String>,
    /// Shoppers may order now and pay as `pay_note` says.
    pub pay_later: bool,
    pub pay_note: String,
    /// Days an order waits for that payment before it is cancelled; 0 is for ever.
    pub hold_days: i64,
    /// Shoppers may cancel what was not packed yet.
    pub may_cancel: bool,
    pub reviews: bool,
    /// Shoppers may ask for an email when something is back.
    pub alerts: bool,
    /// Customers get emails about their orders and returns.
    pub emails: bool,
    /// Who hears about orders and returns from the shop page.
    pub team_email: String,
}

impl Default for ShopPage {
    fn default() -> Self {
        Self {
            on: false,
            tagline: String::new(),
            announcement: String::new(),
            whatsapp: String::new(),
            social_links: Vec::new(),
            cod: true,
            cod_fee: 0,
            cod_min: 0,
            cod_max: 0,
            cod_blocked: Vec::new(),
            pay_later: false,
            pay_note: String::new(),
            hold_days: 0,
            may_cancel: true,
            reviews: true,
            alerts: true,
            emails: false,
            team_email: String::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub version: i64,
    pub shop_name: String,
    pub legal_name: String,
    pub tax_number: String,
    pub address: String,
    pub email: String,
    pub phone: String,
    pub website: String,
    pub invoice_note: String,
    /// New orders are taken.
    pub open: bool,
    pub order_prefix: String,
    pub return_prefix: String,
    pub sku_prefix: String,
    /// Product prices already include tax.
    pub prices_include_tax: bool,
    /// Tax on shipping, in hundredths of a percent.
    pub shipping_tax: i64,
    /// Totals are rounded to whole units.
    pub round_total: bool,
    /// The low-stock level of products without their own.
    pub low_stock_at: i64,
    /// The least an order's items must cost, minor units.
    pub min_order: i64,
    /// The most pieces of one variant in an order.
    pub max_per_line: i64,
    pub restock_on_cancel: bool,
    pub returns_on: bool,
    /// Days after delivery; 0 is any time.
    pub return_days: i64,
    /// Which of [`NEEDS`] a product must have before it goes on sale.
    pub publish_needs: Vec<String>,
    pub loyalty: Loyalty,
    /// What shoppers see and may do on the shop's own page.
    pub page: ShopPage,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            version: 0,
            shop_name: String::new(),
            legal_name: String::new(),
            tax_number: String::new(),
            address: String::new(),
            email: String::new(),
            phone: String::new(),
            website: String::new(),
            invoice_note: String::new(),
            open: true,
            order_prefix: "ORD-".into(),
            return_prefix: "RET-".into(),
            sku_prefix: "SKU-".into(),
            prices_include_tax: true,
            shipping_tax: 0,
            round_total: false,
            low_stock_at: 5,
            min_order: 0,
            max_per_line: 100,
            restock_on_cancel: true,
            returns_on: true,
            return_days: 14,
            publish_needs: vec!["photo".into(), "category".into()],
            loyalty: Loyalty::default(),
            page: ShopPage::default(),
        }
    }
}

/// What a caller changes; what is left out stays as it is.
#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct Patch {
    /// The version read before changing; leave it out to save over whatever is there.
    pub version: Option<i64>,
    pub shop_name: Option<String>,
    pub legal_name: Option<String>,
    pub tax_number: Option<String>,
    pub address: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub website: Option<String>,
    pub invoice_note: Option<String>,
    /// New orders are taken.
    pub open: Option<bool>,
    pub order_prefix: Option<String>,
    pub return_prefix: Option<String>,
    pub sku_prefix: Option<String>,
    /// Product prices already include tax.
    pub prices_include_tax: Option<bool>,
    /// Tax on shipping in percent, up to two decimals.
    pub shipping_tax: Option<Money>,
    /// Round totals to whole units.
    pub round_total: Option<bool>,
    /// Low-stock level of products without their own.
    pub low_stock_at: Option<i64>,
    /// The least an order's items must cost.
    pub min_order: Option<Money>,
    /// The most pieces of one variant in an order.
    pub max_per_line: Option<i64>,
    pub restock_on_cancel: Option<bool>,
    pub returns_on: Option<bool>,
    /// Days after delivery goods may come back; 0 is any time.
    pub return_days: Option<i64>,
    /// What a product needs before it goes on sale: photo, category, description, stock.
    pub publish_needs: Option<Vec<String>>,
    /// Loyalty points are on.
    pub loyalty_on: Option<bool>,
    /// What a customer spends for one point.
    pub spend_per_point: Option<Money>,
    /// What one point is worth.
    pub point_value: Option<Money>,
    /// The fewest points used at once.
    pub min_points: Option<i64>,
    /// The most of an order points may pay, in percent.
    pub max_points_percent: Option<i64>,
    /// The shop page is open to everyone with its address.
    pub page_on: Option<bool>,
    pub tagline: Option<String>,
    /// A line over every page of the shop.
    pub announcement: Option<String>,
    pub whatsapp: Option<String>,
    /// Addresses starting with https://, at most 8.
    pub social_links: Option<Vec<String>>,
    /// Shoppers may pay when the order arrives.
    pub cod_on: Option<bool>,
    /// The charge for paying on delivery, also on orders staff enter.
    pub cod_fee: Option<Money>,
    /// The least and most an order's items may cost to be paid on delivery on the shop page; a most of 0 is any.
    pub cod_min: Option<Money>,
    pub cod_max: Option<Money>,
    /// Starts of postal codes where nobody can pay on delivery.
    pub cod_blocked: Option<Vec<String>>,
    /// Shoppers may order now and pay later, as payNote says.
    pub pay_later_on: Option<bool>,
    /// How to pay: an account number, a payment link.
    pub pay_note: Option<String>,
    /// Days an order of the shop page waits for its payment before it is cancelled; 0 is for ever.
    pub hold_days: Option<i64>,
    /// Shoppers may cancel an order that was not packed yet.
    pub shoppers_cancel: Option<bool>,
    /// Shoppers may review what was delivered to them.
    pub reviews_on: Option<bool>,
    /// Shoppers may ask for an email when something is back in stock.
    pub stock_alerts_on: Option<bool>,
    /// Customers get emails about their orders and returns.
    pub customer_emails: Option<bool>,
    /// Who gets an email about orders and returns from the shop page.
    pub team_email: Option<String>,
}

impl Settings {
    pub async fn of(records: &Records, org: &str) -> ApiResult<Self> {
        let d = records
            .db
            .collection::<Document>(COLL)
            .find_one(doc! { "_id": org })
            .await?;
        d.map_or_else(
            || Ok(Self::default()),
            |d| bson::from_document(d).map_err(|e| ApiError::internal(&e)),
        )
    }

    /// As the pages and tools show it: amounts in whole units.
    pub fn json(&self) -> Value {
        let mut out = json!({
            "version": self.version,
            "shopName": self.shop_name, "legalName": self.legal_name, "taxNumber": self.tax_number,
            "address": self.address, "email": self.email, "phone": self.phone, "website": self.website,
            "invoiceNote": self.invoice_note, "open": self.open,
            "orderPrefix": self.order_prefix, "returnPrefix": self.return_prefix, "skuPrefix": self.sku_prefix,
            "pricesIncludeTax": self.prices_include_tax, "shippingTax": money::major(self.shipping_tax),
            "roundTotal": self.round_total, "lowStockAt": self.low_stock_at,
            "minOrder": money::major(self.min_order), "maxPerLine": self.max_per_line,
            "restockOnCancel": self.restock_on_cancel, "returnsOn": self.returns_on, "returnDays": self.return_days,
            "publishNeeds": self.publish_needs,
            "loyaltyOn": self.loyalty.on, "spendPerPoint": money::major(self.loyalty.spend_per_point),
            "pointValue": money::major(self.loyalty.point_value), "minPoints": self.loyalty.min_points,
            "maxPointsPercent": self.loyalty.max_percent,
        });
        let p = &self.page;
        let page = json!({
            "pageOn": p.on, "tagline": p.tagline, "announcement": p.announcement, "whatsapp": p.whatsapp,
            "socialLinks": p.social_links, "codOn": p.cod, "codFee": money::major(p.cod_fee),
            "codMin": money::major(p.cod_min), "codMax": money::major(p.cod_max), "codBlocked": p.cod_blocked,
            "payLaterOn": p.pay_later, "payNote": p.pay_note, "holdDays": p.hold_days,
            "shoppersCancel": p.may_cancel, "reviewsOn": p.reviews, "stockAlertsOn": p.alerts,
            "customerEmails": p.emails, "teamEmail": p.team_email,
        });
        for (k, v) in page.as_object().into_iter().flatten() {
            out[k] = v.clone();
        }
        out
    }

    /// These settings with `p` applied, or every problem by field.
    pub fn with(&self, p: Patch) -> ApiResult<Self> {
        let mut errors = FieldErrors::new();
        let mut n = self.clone();
        let mut text = |to: &mut String, from: Option<String>, key: &str, max: usize| {
            if let Some(t) = from {
                let t = t.trim().to_owned();
                if t.chars().count() > max {
                    errors.insert(key.into(), format!("Use at most {max} characters."));
                }
                *to = t;
            }
        };
        text(&mut n.shop_name, p.shop_name, "shopName", 120);
        text(&mut n.legal_name, p.legal_name, "legalName", 160);
        text(&mut n.tax_number, p.tax_number, "taxNumber", 60);
        text(&mut n.address, p.address, "address", 500);
        text(&mut n.email, p.email, "email", 254);
        text(&mut n.phone, p.phone, "phone", 40);
        text(&mut n.website, p.website, "website", 300);
        text(&mut n.invoice_note, p.invoice_note, "invoiceNote", 1000);
        text(&mut n.order_prefix, p.order_prefix, "orderPrefix", 10);
        text(&mut n.return_prefix, p.return_prefix, "returnPrefix", 10);
        text(&mut n.sku_prefix, p.sku_prefix, "skuPrefix", 10);
        let page = &mut n.page;
        text(&mut page.tagline, p.tagline, "tagline", 160);
        text(&mut page.announcement, p.announcement, "announcement", 200);
        text(&mut page.whatsapp, p.whatsapp, "whatsapp", 40);
        text(&mut page.pay_note, p.pay_note, "payNote", 1000);
        text(&mut page.team_email, p.team_email, "teamEmail", 254);
        if !page.team_email.is_empty() && !is_email(&page.team_email) {
            errors.insert("teamEmail".into(), "Enter a full email address.".into());
        }
        let digits = page.whatsapp.chars().filter(char::is_ascii_digit).count();
        if !page.whatsapp.is_empty() && !(7..=15).contains(&digits) {
            errors.insert(
                "whatsapp".into(),
                "Enter the whole number with its country code.".into(),
            );
        }
        if let Some(links) = p.social_links {
            page.social_links = tidy(&links);
            let fine = |l: &String| l.starts_with("https://") && l.len() <= 300;
            if page.social_links.len() > 8 || !page.social_links.iter().all(fine) {
                errors.insert(
                    "socialLinks".into(),
                    "Use at most 8 addresses that start with https://.".into(),
                );
            }
        }
        if let Some(starts) = p.cod_blocked {
            page.cod_blocked = tidy(&starts);
            if page.cod_blocked.len() > 500 || page.cod_blocked.iter().any(|c| c.len() > 20) {
                errors.insert(
                    "codBlocked".into(),
                    "Use at most 500 postal codes or their first digits.".into(),
                );
            }
        }
        if !n.email.is_empty() && !is_email(&n.email) {
            errors.insert("email".into(), "Enter a full email address.".into());
        }
        if !n.website.is_empty()
            && !n.website.starts_with("https://")
            && !n.website.starts_with("http://")
        {
            errors.insert(
                "website".into(),
                "Start the address with https:// or http://.".into(),
            );
        }
        for (key, prefix) in [
            ("orderPrefix", &mut n.order_prefix),
            ("returnPrefix", &mut n.return_prefix),
            ("skuPrefix", &mut n.sku_prefix),
        ] {
            *prefix = prefix.to_uppercase();
            if !prefix
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '/'))
            {
                errors.insert(key.into(), "Use letters, digits, - and / only.".into());
            }
        }
        for (to, from) in [
            (&mut n.open, p.open),
            (&mut n.prices_include_tax, p.prices_include_tax),
            (&mut n.round_total, p.round_total),
            (&mut n.restock_on_cancel, p.restock_on_cancel),
            (&mut n.returns_on, p.returns_on),
            (&mut n.loyalty.on, p.loyalty_on),
            (&mut n.page.on, p.page_on),
            (&mut n.page.cod, p.cod_on),
            (&mut n.page.pay_later, p.pay_later_on),
            (&mut n.page.may_cancel, p.shoppers_cancel),
            (&mut n.page.reviews, p.reviews_on),
            (&mut n.page.alerts, p.stock_alerts_on),
            (&mut n.page.emails, p.customer_emails),
        ] {
            *to = from.unwrap_or(*to);
        }
        let amount = |m: Option<Money>| m.map(|m| m.0);
        for (key, to, from, min, max) in [
            (
                "shippingTax",
                &mut n.shipping_tax,
                amount(p.shipping_tax),
                0,
                10_000,
            ),
            (
                "lowStockAt",
                &mut n.low_stock_at,
                p.low_stock_at,
                0,
                100_000,
            ),
            (
                "minOrder",
                &mut n.min_order,
                amount(p.min_order),
                0,
                money::MAX,
            ),
            ("maxPerLine", &mut n.max_per_line, p.max_per_line, 1, 10_000),
            ("returnDays", &mut n.return_days, p.return_days, 0, 3650),
            (
                "spendPerPoint",
                &mut n.loyalty.spend_per_point,
                amount(p.spend_per_point),
                1,
                money::MAX,
            ),
            (
                "pointValue",
                &mut n.loyalty.point_value,
                amount(p.point_value),
                1,
                money::MAX,
            ),
            (
                "minPoints",
                &mut n.loyalty.min_points,
                p.min_points,
                0,
                1_000_000,
            ),
            (
                "maxPointsPercent",
                &mut n.loyalty.max_percent,
                p.max_points_percent,
                1,
                100,
            ),
            (
                "codFee",
                &mut n.page.cod_fee,
                amount(p.cod_fee),
                0,
                money::MAX,
            ),
            (
                "codMin",
                &mut n.page.cod_min,
                amount(p.cod_min),
                0,
                money::MAX,
            ),
            (
                "codMax",
                &mut n.page.cod_max,
                amount(p.cod_max),
                0,
                money::MAX,
            ),
            ("holdDays", &mut n.page.hold_days, p.hold_days, 0, 365),
        ] {
            if let Some(v) = from {
                if !(min..=max).contains(&v) {
                    let whole = !matches!(
                        key,
                        "shippingTax" | "minOrder" | "spendPerPoint" | "pointValue"
                    );
                    errors.insert(
                        key.into(),
                        if whole {
                            format!("Enter a whole number from {min} to {max}.")
                        } else if key == "shippingTax" {
                            "Enter a rate from 0 to 100.".into()
                        } else {
                            "Enter an amount above 0.".into()
                        },
                    );
                }
                *to = v;
            }
        }
        if n.page.cod_max > 0 && n.page.cod_max < n.page.cod_min {
            errors.insert(
                "codMax".into(),
                "Must be at least the smallest order, or 0 for any.".into(),
            );
        }
        if n.page.pay_later && n.page.pay_note.is_empty() {
            errors.insert("payNote".into(), "Say how shoppers can pay.".into());
        }
        if n.page.on && !n.page.cod && !n.page.pay_later {
            errors.insert(
                "codOn".into(),
                "Choose at least one way to pay for the shop page.".into(),
            );
        }
        if let Some(needs) = p.publish_needs {
            if needs.iter().any(|x| !NEEDS.contains(&x.as_str())) {
                errors.insert(
                    "publishNeeds".into(),
                    format!("Choose from {}.", NEEDS.join(", ")),
                );
            }
            n.publish_needs = NEEDS
                .iter()
                .filter(|x| needs.iter().any(|y| y == *x))
                .map(|x| (*x).to_owned())
                .collect();
        }
        if errors.is_empty() {
            Ok(n)
        } else {
            Err(ApiError::invalid(errors))
        }
    }

    /// Saves `p` over what is there.
    pub async fn save(records: &Records, org: &str, p: Patch, by: &str) -> ApiResult<Self> {
        let current = Self::of(records, org).await?;
        if p.version.is_some_and(|v| v != current.version) {
            return Err(ApiError::conflict(current.json()));
        }
        let mut next = current.with(p)?;
        next.version = current.version + 1;
        let mut d = bson::to_document(&next).map_err(|e| ApiError::internal(&e))?;
        d.insert("updatedAt", DateTime::now());
        d.insert("updatedBy", by);
        let coll = records.db.collection::<Document>(COLL);
        let saved = if current.version == 0 {
            d.insert("_id", org);
            coll.insert_one(d).await.is_ok()
        } else {
            coll.replace_one(doc! { "_id": org, "version": current.version }, d)
                .await?
                .matched_count
                == 1
        };
        if saved {
            Ok(next)
        } else {
            Err(conflict(
                "Someone else changed the shop settings. Reload them and try again.",
            ))
        }
    }
}

/// Texts without blanks, each once.
fn tidy(list: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for t in list.iter().map(|t| t.trim()).filter(|t| !t.is_empty()) {
        if !out.iter().any(|o| o == t) {
            out.push(t.to_owned());
        }
    }
    out
}

/// A percentage a record or caller holds, in hundredths of a percent: 18 → 1800, 12.5 → 1250.
pub fn percent(values: &Values, key: &str) -> ApiResult<i64> {
    money::of(values.get(key))
        .filter(|p| *p <= 10_000)
        .ok_or_else(|| bad_field(key, "Enter a rate from 0 to 100 with at most two decimals."))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn patch(v: Value) -> Patch {
        serde_json::from_value(v).unwrap()
    }

    #[test]
    fn applies_what_is_given() {
        let s = Settings::default()
            .with(patch(json!({
                "shopName": " Mitra ", "orderPrefix": "web/", "shippingTax": 12.5, "minOrder": 99.5,
                "publishNeeds": ["stock", "photo"], "loyaltyOn": true, "pointValue": 0.5
            })))
            .unwrap();
        assert_eq!(
            (s.shop_name.as_str(), s.order_prefix.as_str()),
            ("Mitra", "WEB/")
        );
        assert_eq!((s.shipping_tax, s.min_order), (1250, 9950));
        assert_eq!(s.publish_needs, ["photo", "stock"]);
        assert!(s.loyalty.on && s.open);
        assert_eq!(s.loyalty.point_value, 50);
        assert_eq!(s.json()["shippingTax"], json!(12.5));
    }

    #[test]
    fn names_every_problem() {
        let e = Settings::default()
            .with(patch(json!({
                "shopName": "x".repeat(121), "email": "no", "website": "shop.example", "orderPrefix": "a b",
                "shippingTax": 101, "lowStockAt": -1, "maxPerLine": 0, "returnDays": 4000, "spendPerPoint": 0,
                "maxPointsPercent": 101, "publishNeeds": ["magic"]
            })))
            .unwrap_err();
        let fields = e.extra.unwrap().1;
        for k in [
            "shopName",
            "email",
            "website",
            "orderPrefix",
            "shippingTax",
            "lowStockAt",
            "maxPerLine",
            "returnDays",
            "spendPerPoint",
            "maxPointsPercent",
            "publishNeeds",
        ] {
            assert!(fields[k].is_string(), "{k}: {fields}");
        }
        assert_eq!(fields["shippingTax"], "Enter a rate from 0 to 100.");
        assert_eq!(fields["spendPerPoint"], "Enter an amount above 0.");
    }

    #[test]
    fn checks_the_shop_page() {
        let page = |v: Value| Settings::default().with(patch(v));
        let s = page(json!({
            "pageOn": true, "codFee": 49, "codMin": 100, "codMax": 5000, "codBlocked": ["7", " 7 ", ""],
            "socialLinks": ["https://social.example/shop"], "whatsapp": "+91 98765 43210",
            "payLaterOn": true, "payNote": "Send it to account 12.", "holdDays": 3, "teamEmail": "shop@example.com"
        }))
        .unwrap();
        assert!(s.page.on && s.page.cod && s.page.pay_later);
        assert_eq!((s.page.cod_fee, s.page.hold_days), (4900, 3));
        assert_eq!(s.json()["codBlocked"], json!(["7"]));
        assert_eq!(s.json()["codMax"], 5000);
        let problem = |v: Value, k: &str| {
            let fields = page(v).unwrap_err().extra.unwrap().1;
            assert!(fields[k].is_string(), "{k}: {fields}");
        };
        problem(json!({ "pageOn": true, "codOn": false }), "codOn");
        problem(json!({ "payLaterOn": true }), "payNote");
        problem(json!({ "codMin": 10, "codMax": 5 }), "codMax");
        problem(json!({ "socialLinks": ["http://x"] }), "socialLinks");
        problem(json!({ "codBlocked": ["1".repeat(21)] }), "codBlocked");
        problem(json!({ "whatsapp": "call us" }), "whatsapp");
        problem(json!({ "teamEmail": "me" }), "teamEmail");
        problem(json!({ "holdDays": 366 }), "holdDays");
    }

    #[test]
    fn reads_percentages() {
        let v = json!({ "rate": 12.5, "high": 101 });
        let v = v.as_object().unwrap();
        assert_eq!(percent(v, "rate").unwrap(), 1250);
        assert!(percent(v, "high").is_err() && percent(v, "none").is_err());
    }
}
