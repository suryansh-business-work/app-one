//! The business dashboards, free of the database: the growth funnel (sign-ups followed forward), revenue, provider
//! costs and test health. Every tile is computed identically for the period and the one before it, so it can say
//! "up 12%" rather than print a bare figure nobody can judge.

use crate::period::{DAY_MS, Window, bucket_of_day, day_key, mean, monday_of, pct, round1};
use serde::Serialize;
use std::collections::{HashMap, HashSet};

/// A dashboard tile: its value now and in the period before.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tile {
    pub key: String,
    pub label: String,
    pub value: Option<f64>,
    pub previous: Option<f64>,
    /// number, currency, percent, duration (ms), seconds or days.
    pub format: &'static str,
    pub higher_is_better: bool,
    pub hint: String,
}

pub fn tile(
    key: &str,
    label: &str,
    value: f64,
    previous: f64,
    format: &'static str,
    hint: &str,
) -> Tile {
    Tile {
        key: key.into(),
        label: label.into(),
        value: Some(value),
        previous: Some(previous),
        format,
        higher_is_better: true,
        hint: hint.into(),
    }
}

fn worse(mut t: Tile) -> Tile {
    t.higher_is_better = false;
    t
}

/// A named series over the window's buckets.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Line {
    pub key: String,
    pub label: String,
    pub values: Vec<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Trend {
    pub key: String,
    pub title: String,
    pub format: &'static str,
    pub buckets: Vec<String>,
    pub series: Vec<Line>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Slice {
    pub key: String,
    pub label: String,
    pub value: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Breakdown {
    pub key: String,
    pub title: String,
    pub format: &'static str,
    pub slices: Vec<Slice>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Board {
    pub tiles: Vec<Tile>,
    pub trends: Vec<Trend>,
    pub breakdowns: Vec<Breakdown>,
    /// A ranked table: column names, then rows of a name and one value per column.
    pub table: Option<Table>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Table {
    pub title: String,
    pub columns: Vec<(String, &'static str)>,
    pub rows: Vec<(String, Vec<Option<f64>>)>,
}

impl Board {
    pub fn value(&self, key: &str) -> Option<&Tile> {
        self.tiles.iter().find(|t| t.key == key)
    }
}

/// Per-bucket sums of `(day, value)` pairs.
fn per_bucket<'a>(rows: impl IntoIterator<Item = (&'a str, f64)>, w: &Window) -> Vec<f64> {
    crate::period::series_from_days(rows, w)
}

/// Slices from totals, largest first (ties by key), at most `limit`.
pub fn top_slices(
    totals: HashMap<String, f64>,
    limit: usize,
    label: impl Fn(&str) -> String,
) -> Vec<Slice> {
    let mut v: Vec<Slice> = totals
        .into_iter()
        .map(|(k, value)| Slice {
            label: label(&k),
            key: k,
            value,
        })
        .collect();
    v.sort_by(|a, b| b.value.total_cmp(&a.value).then(a.key.cmp(&b.key)));
    v.truncate(limit);
    v
}

/// Slices for fixed keys, in their order, zeroes kept.
pub fn fixed_slices(keys: &[(&str, &str)], totals: &HashMap<String, f64>) -> Vec<Slice> {
    keys.iter()
        .map(|(k, l)| Slice {
            key: (*k).into(),
            label: (*l).into(),
            value: totals.get(*k).copied().unwrap_or(0.0),
        })
        .collect()
}

/// Banded counts: each value falls in the last band whose minimum it reaches.
pub fn band_slices(values: &[f64], bands: &[(&str, &str, f64)]) -> Vec<Slice> {
    let mut counts = vec![0.0; bands.len()];
    for v in values {
        if let Some(i) = bands.iter().rposition(|(_, _, min)| v >= min) {
            counts[i] += 1.0;
        }
    }
    bands
        .iter()
        .zip(counts)
        .map(|((k, l, _), value)| Slice {
            key: (*k).into(),
            label: (*l).into(),
            value,
        })
        .collect()
}

/// The days of a window, `[first, last]` as calendar keys.
pub fn day_span(from: i64, to: i64, offset: i64) -> (String, String) {
    (day_key(from, offset), day_key(to - 1, offset))
}

fn in_days(day: &str, span: &(String, String)) -> bool {
    !day.is_empty() && day >= span.0.as_str() && day <= span.1.as_str()
}

pub fn average(values: &[f64]) -> f64 {
    mean(values.iter().sum(), values.len() as f64)
}

// ---- Growth funnel ----

/// Someone who signed up, and what they have done since.
#[derive(Debug, Clone, PartialEq)]
pub struct Member {
    pub id: String,
    pub signed_up: i64,
    /// Different calendar days the app saw them.
    pub active_days: Vec<String>,
    pub first_purchase: Option<i64>,
    pub purchases: i64,
}

fn came_back(m: &Member) -> bool {
    m.active_days.len() >= 2
}

fn bought(m: &Member) -> bool {
    m.first_purchase.is_some()
}

fn bought_twice(m: &Member) -> bool {
    m.purchases >= 2
}

fn days_to_buy(members: &[Member]) -> Vec<f64> {
    members
        .iter()
        .filter_map(|m| {
            m.first_purchase
                .map(|p| ((p - m.signed_up) as f64 / DAY_MS as f64).floor().max(0.0))
        })
        .collect()
}

#[derive(Debug, Clone, PartialEq)]
pub struct GrowthFigures {
    pub signups: f64,
    pub buyers: f64,
    pub return_rate: f64,
    pub first_purchase_rate: f64,
    pub repeat_rate: f64,
    pub signup_to_repeat: f64,
    pub days_to_first_purchase: f64,
}

/// Each tile's value for one cohort, computed identically for both periods.
pub fn growth_figures(members: &[Member]) -> GrowthFigures {
    let n = members.len() as f64;
    let buyers = members.iter().filter(|m| bought(m)).count() as f64;
    let twice = members.iter().filter(|m| bought_twice(m)).count() as f64;
    GrowthFigures {
        signups: n,
        buyers,
        return_rate: pct(members.iter().filter(|m| came_back(m)).count() as f64, n),
        first_purchase_rate: pct(buyers, n),
        repeat_rate: pct(twice, buyers),
        signup_to_repeat: pct(twice, n),
        days_to_first_purchase: average(&days_to_buy(members)),
    }
}

const DAYS_TO_BUY: [(&str, &str, f64); 5] = [
    ("same-day", "Same day", 0.0),
    ("1-2-days", "1–2 days", 1.0),
    ("3-7-days", "3–7 days", 3.0),
    ("8-30-days", "8–30 days", 8.0),
    ("31-plus-days", "31+ days", 31.0),
];
const PURCHASE_BANDS: [(&str, &str, f64); 4] = [
    ("0", "None", 0.0),
    ("1", "1", 1.0),
    ("2-4", "2–4", 2.0),
    ("5-plus", "5+", 5.0),
];
const CHECKPOINTS: [i64; 4] = [1, 2, 4, 8];
const MAX_COHORTS: usize = 10;

/// Weekly cohorts of sign-ups (newest first, at most 10): size, the share seen again in week 1, 2, 4 and 8 after
/// (None while that week is still to come) and the share who bought.
pub fn cohort_table(members: &[Member], offset: i64, now: i64) -> Table {
    let mut weeks: HashMap<String, Vec<&Member>> = HashMap::new();
    for m in members {
        weeks
            .entry(monday_of(&day_key(m.signed_up, offset)))
            .or_default()
            .push(m);
    }
    let mut keys: Vec<String> = weeks.keys().cloned().collect();
    keys.sort_by(|a, b| b.cmp(a));
    keys.truncate(MAX_COHORTS);
    let rows = keys
        .into_iter()
        .map(|week| {
            let list = &weeks[&week];
            let start = crate::period::day_start(&week, offset).unwrap_or(0);
            let mut values = vec![Some(list.len() as f64)];
            for n in CHECKPOINTS {
                let from = start + n * 7 * DAY_MS;
                if from + 7 * DAY_MS > now {
                    values.push(None);
                    continue;
                }
                let (a, b) = (day_key(from, offset), day_key(from + 7 * DAY_MS, offset));
                let seen = list
                    .iter()
                    .filter(|m| {
                        m.active_days
                            .iter()
                            .any(|d| d.as_str() >= a.as_str() && d.as_str() < b.as_str())
                    })
                    .count();
                values.push(Some(pct(seen as f64, list.len() as f64)));
            }
            values.push(Some(pct(
                list.iter().filter(|m| bought(m)).count() as f64,
                list.len() as f64,
            )));
            (week, values)
        })
        .collect();
    Table {
        title: "Weekly cohorts".into(),
        columns: vec![
            ("Signed up".into(), "number"),
            ("Week 1".into(), "percent"),
            ("Week 2".into(), "percent"),
            ("Week 4".into(), "percent"),
            ("Week 8".into(), "percent"),
            ("Bought".into(), "percent"),
        ],
        rows,
    }
}

/// The growth funnel: this period's sign-ups followed forward (did they come back, buy, buy again, how soon).
pub fn growth_board(current: &[Member], previous: &[Member], w: &Window, now: i64) -> Board {
    let a = growth_figures(current);
    let b = growth_figures(previous);
    let days = |m: &Member| day_key(m.signed_up, w.offset);
    let bucket_rate = |pick: fn(&Member) -> bool| -> Vec<f64> {
        let mut t: HashMap<String, (f64, f64)> = HashMap::new();
        for m in current {
            let e = t.entry(bucket_of_day(&days(m), w.granularity)).or_default();
            e.1 += 1.0;
            if pick(m) {
                e.0 += 1.0;
            }
        }
        w.buckets
            .iter()
            .map(|k| t.get(k).map_or(0.0, |(p, n)| pct(*p, *n)))
            .collect()
    };
    let signups: Vec<(String, f64)> = current.iter().map(|m| (days(m), 1.0)).collect();
    let buyers: Vec<(String, f64)> = current
        .iter()
        .filter(|m| bought(m))
        .map(|m| (days(m), 1.0))
        .collect();
    Board {
        tiles: vec![
            tile(
                "growth-signups",
                "Sign-ups",
                a.signups,
                b.signups,
                "number",
                "People who signed up in the period",
            ),
            tile(
                "growth-return-rate",
                "Came back",
                a.return_rate,
                b.return_rate,
                "percent",
                "Seen on at least two different days",
            ),
            tile(
                "growth-buyers",
                "Bought",
                a.buyers,
                b.buyers,
                "number",
                "Sign-ups who made a first purchase",
            ),
            tile(
                "growth-first-purchase-rate",
                "First purchase",
                a.first_purchase_rate,
                b.first_purchase_rate,
                "percent",
                "Bought ÷ signed up",
            ),
            tile(
                "growth-repeat-rate",
                "Repeat purchase",
                a.repeat_rate,
                b.repeat_rate,
                "percent",
                "Bought twice ÷ bought once",
            ),
            tile(
                "growth-signup-to-repeat",
                "Sign-up to repeat",
                a.signup_to_repeat,
                b.signup_to_repeat,
                "percent",
                "Bought twice ÷ signed up",
            ),
            worse(tile(
                "growth-days-to-first-purchase",
                "Days to first purchase",
                a.days_to_first_purchase,
                b.days_to_first_purchase,
                "days",
                "Average, for those who bought",
            )),
        ],
        trends: vec![
            Trend {
                key: "cohort".into(),
                title: "Sign-ups and buyers".into(),
                format: "number",
                buckets: w.buckets.clone(),
                series: vec![
                    Line {
                        key: "signups".into(),
                        label: "Sign-ups".into(),
                        values: per_bucket(signups.iter().map(|(d, v)| (d.as_str(), *v)), w),
                    },
                    Line {
                        key: "buyers".into(),
                        label: "Bought".into(),
                        values: per_bucket(buyers.iter().map(|(d, v)| (d.as_str(), *v)), w),
                    },
                ],
            },
            Trend {
                key: "conversion".into(),
                title: "Conversion by sign-up date".into(),
                format: "percent",
                buckets: w.buckets.clone(),
                series: vec![
                    Line {
                        key: "return".into(),
                        label: "Came back".into(),
                        values: bucket_rate(came_back),
                    },
                    Line {
                        key: "first-purchase".into(),
                        label: "First purchase".into(),
                        values: bucket_rate(bought),
                    },
                ],
            },
        ],
        breakdowns: vec![
            Breakdown {
                key: "steps".into(),
                title: "Funnel".into(),
                format: "number",
                slices: vec![
                    Slice {
                        key: "signed-up".into(),
                        label: "Signed up".into(),
                        value: a.signups,
                    },
                    Slice {
                        key: "came-back".into(),
                        label: "Came back".into(),
                        value: current.iter().filter(|m| came_back(m)).count() as f64,
                    },
                    Slice {
                        key: "bought-once".into(),
                        label: "Bought once".into(),
                        value: a.buyers,
                    },
                    Slice {
                        key: "bought-twice".into(),
                        label: "Bought twice".into(),
                        value: current.iter().filter(|m| bought_twice(m)).count() as f64,
                    },
                ],
            },
            Breakdown {
                key: "days-to-buy".into(),
                title: "Days to first purchase".into(),
                format: "number",
                slices: band_slices(&days_to_buy(current), &DAYS_TO_BUY),
            },
            Breakdown {
                key: "purchases".into(),
                title: "Purchases per person".into(),
                format: "number",
                slices: band_slices(
                    &current
                        .iter()
                        .map(|m| m.purchases as f64)
                        .collect::<Vec<_>>(),
                    &PURCHASE_BANDS,
                ),
            },
        ],
        table: Some(cohort_table(current, w.offset, now)),
    }
}

// ---- Revenue ----

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Payment {
    pub reference: String,
    pub customer: String,
    pub amount: f64,
    pub status: String,
    pub refunded_amount: f64,
    pub method: String,
    pub category: String,
    pub paid_on: String,
    pub refunded_on: String,
}

const SUCCESSFUL: [&str; 3] = ["captured", "partially-refunded", "refunded"];

pub fn successful(p: &Payment) -> bool {
    SUCCESSFUL.contains(&p.status.as_str())
}

/// What a payment gave back: its refunded amount, or all of it when it is marked refunded without one.
pub fn refunded_of(p: &Payment) -> f64 {
    if p.refunded_amount > 0.0 {
        p.refunded_amount
    } else if p.status == "refunded" {
        p.amount
    } else {
        0.0
    }
}

fn refund_day(p: &Payment) -> &str {
    if p.refunded_on.is_empty() {
        &p.paid_on
    } else {
        &p.refunded_on
    }
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct RevenueFigures {
    pub collected: f64,
    pub captured: f64,
    pub failed: f64,
    pub payers: f64,
    pub refunds: f64,
    pub refunded: f64,
    pub refund_rate: f64,
    pub net: f64,
    pub avg_payment: f64,
    pub success_rate: f64,
}

fn money(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

/// Payments count by the day they were made, refunds by the day they were paid back.
pub fn revenue_figures(payments: &[Payment], span: &(String, String)) -> RevenueFigures {
    let made: Vec<&Payment> = payments
        .iter()
        .filter(|p| in_days(&p.paid_on, span))
        .collect();
    let ok: Vec<&&Payment> = made.iter().filter(|p| successful(p)).collect();
    let collected = money(ok.iter().map(|p| p.amount).sum());
    let captured = ok.len() as f64;
    let failed = made.iter().filter(|p| p.status == "failed").count() as f64;
    let payers = ok
        .iter()
        .filter(|p| !p.customer.is_empty())
        .map(|p| p.customer.to_lowercase())
        .collect::<HashSet<_>>()
        .len() as f64;
    let back: Vec<f64> = payments
        .iter()
        .filter(|p| in_days(refund_day(p), span))
        .map(refunded_of)
        .filter(|v| *v > 0.0)
        .collect();
    let refunded = money(back.iter().sum());
    RevenueFigures {
        collected,
        captured,
        failed,
        payers,
        refunds: back.len() as f64,
        refunded,
        refund_rate: pct(refunded, collected),
        net: money(collected - refunded),
        avg_payment: mean(collected, captured),
        success_rate: pct(captured, captured + failed),
    }
}

const METHODS: [(&str, &str); 8] = [
    ("card", "Card"),
    ("upi", "UPI"),
    ("net-banking", "Net banking"),
    ("wallet", "Wallet"),
    ("bank-transfer", "Bank transfer"),
    ("cash", "Cash"),
    ("other", "Other"),
    ("", "Not given"),
];

pub fn revenue_board(payments: &[Payment], w: &Window) -> Board {
    let now = day_span(w.from, w.to, w.offset);
    let before = day_span(w.prev_from, w.prev_to, w.offset);
    let a = revenue_figures(payments, &now);
    let b = revenue_figures(payments, &before);
    let made: Vec<&Payment> = payments
        .iter()
        .filter(|p| in_days(&p.paid_on, &now))
        .collect();
    let ok: Vec<&&Payment> = made.iter().filter(|p| successful(p)).collect();
    let back: Vec<&Payment> = payments
        .iter()
        .filter(|p| in_days(refund_day(p), &now) && refunded_of(p) > 0.0)
        .collect();
    let collected = per_bucket(ok.iter().map(|p| (p.paid_on.as_str(), p.amount)), w);
    let refunded = per_bucket(back.iter().map(|p| (refund_day(p), refunded_of(p))), w);
    let net = collected
        .iter()
        .zip(&refunded)
        .map(|(c, r)| money(c - r))
        .collect();
    let mut methods: HashMap<String, f64> = HashMap::new();
    let mut categories: HashMap<String, f64> = HashMap::new();
    let mut customers: HashMap<String, (f64, f64, f64)> = HashMap::new();
    for p in &ok {
        *methods.entry(p.method.clone()).or_default() += 1.0;
        *categories
            .entry(if p.category.is_empty() {
                "Other".into()
            } else {
                p.category.clone()
            })
            .or_default() += p.amount;
        let c = customers
            .entry(if p.customer.is_empty() {
                "Unknown".into()
            } else {
                p.customer.clone()
            })
            .or_default();
        c.0 += p.amount;
        c.1 += 1.0;
        c.2 += refunded_of(p);
    }
    let mut top: Vec<(String, (f64, f64, f64))> = customers.into_iter().collect();
    top.sort_by(|x, y| y.1.0.total_cmp(&x.1.0).then(x.0.cmp(&y.0)));
    top.truncate(10);
    Board {
        tiles: vec![
            tile(
                "revenue-collected",
                "Collected",
                a.collected,
                b.collected,
                "currency",
                "Successful payments made in the period",
            ),
            worse(tile(
                "revenue-refunds",
                "Refunds",
                a.refunds,
                b.refunds,
                "number",
                "Payments paid back in the period",
            )),
            worse(tile(
                "revenue-refunded",
                "Refunded",
                a.refunded,
                b.refunded,
                "currency",
                "Money paid back in the period",
            )),
            worse(tile(
                "revenue-refund-rate",
                "Refund rate",
                a.refund_rate,
                b.refund_rate,
                "percent",
                "Refunded ÷ collected",
            )),
            tile(
                "revenue-net",
                "Net revenue",
                a.net,
                b.net,
                "currency",
                "Collected − refunded",
            ),
            tile(
                "revenue-avg-payment",
                "Average payment",
                a.avg_payment,
                b.avg_payment,
                "currency",
                "Collected ÷ successful payments",
            ),
            tile(
                "revenue-payers",
                "Paying customers",
                a.payers,
                b.payers,
                "number",
                "Different customers who paid",
            ),
            tile(
                "revenue-success-rate",
                "Payment success",
                a.success_rate,
                b.success_rate,
                "percent",
                "Successful ÷ (successful + failed)",
            ),
        ],
        trends: vec![
            Trend {
                key: "money".into(),
                title: "Money in and out".into(),
                format: "currency",
                buckets: w.buckets.clone(),
                series: vec![
                    Line {
                        key: "collected".into(),
                        label: "Collected".into(),
                        values: collected,
                    },
                    Line {
                        key: "refunded".into(),
                        label: "Refunded".into(),
                        values: refunded,
                    },
                    Line {
                        key: "net".into(),
                        label: "Net".into(),
                        values: net,
                    },
                ],
            },
            Trend {
                key: "payments".into(),
                title: "Payments".into(),
                format: "number",
                buckets: w.buckets.clone(),
                series: vec![
                    Line {
                        key: "successful".into(),
                        label: "Successful".into(),
                        values: per_bucket(ok.iter().map(|p| (p.paid_on.as_str(), 1.0)), w),
                    },
                    Line {
                        key: "failed".into(),
                        label: "Failed".into(),
                        values: per_bucket(
                            made.iter()
                                .filter(|p| p.status == "failed")
                                .map(|p| (p.paid_on.as_str(), 1.0)),
                            w,
                        ),
                    },
                    Line {
                        key: "refunds".into(),
                        label: "Refunds".into(),
                        values: per_bucket(back.iter().map(|p| (refund_day(p), 1.0)), w),
                    },
                ],
            },
        ],
        breakdowns: vec![
            Breakdown {
                key: "by-method".into(),
                title: "Payments by method".into(),
                format: "number",
                slices: fixed_slices(&METHODS, &methods)
                    .into_iter()
                    .filter(|s| s.value > 0.0 || !s.key.is_empty())
                    .collect(),
            },
            Breakdown {
                key: "by-category".into(),
                title: "Collected by purpose".into(),
                format: "currency",
                slices: top_slices(categories, 10, str::to_owned),
            },
        ],
        table: Some(Table {
            title: "Top customers".into(),
            columns: vec![
                ("Collected".into(), "currency"),
                ("Payments".into(), "number"),
                ("Average".into(), "currency"),
                ("Refunded".into(), "currency"),
            ],
            rows: top
                .into_iter()
                .map(|(name, (c, n, r))| {
                    (
                        name,
                        vec![Some(money(c)), Some(n), Some(mean(c, n)), Some(money(r))],
                    )
                })
                .collect(),
        }),
    }
}

// ---- Costs ----

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Cost {
    pub provider: String,
    pub category: String,
    pub model: String,
    pub amount: f64,
    pub units: f64,
    pub date: String,
}

pub const CATEGORIES: [(&str, &str); 8] = [
    ("ai", "AI"),
    ("messaging", "Messaging"),
    ("email", "Email"),
    ("sms", "SMS"),
    ("voice", "Calls"),
    ("cloud", "Cloud"),
    ("maps", "Maps"),
    ("other", "Other"),
];
/// The categories that reach people: WhatsApp and chat, SMS, email and calls.
pub const MESSAGING: [&str; 4] = ["messaging", "sms", "email", "voice"];

#[derive(Debug, Clone, Default, PartialEq)]
pub struct CostFigures {
    pub total: f64,
    pub ai: f64,
    pub messaging: f64,
    pub per_day: f64,
    pub providers: f64,
    pub units: f64,
}

pub fn cost_figures(costs: &[Cost], span: &(String, String), days: i64) -> CostFigures {
    let own: Vec<&Cost> = costs.iter().filter(|c| in_days(&c.date, span)).collect();
    let sum =
        |f: &dyn Fn(&Cost) -> bool| money(own.iter().filter(|c| f(c)).map(|c| c.amount).sum());
    let total = sum(&|_| true);
    CostFigures {
        total,
        ai: sum(&|c| c.category == "ai"),
        messaging: sum(&|c| MESSAGING.contains(&c.category.as_str())),
        per_day: mean(total, days as f64),
        providers: own
            .iter()
            .map(|c| c.provider.to_lowercase())
            .collect::<HashSet<_>>()
            .len() as f64,
        units: own.iter().map(|c| c.units).sum(),
    }
}

pub fn costs_board(costs: &[Cost], w: &Window) -> Board {
    let now = day_span(w.from, w.to, w.offset);
    let before = day_span(w.prev_from, w.prev_to, w.offset);
    let a = cost_figures(costs, &now, w.days);
    let b = cost_figures(costs, &before, w.days);
    let own: Vec<&Cost> = costs.iter().filter(|c| in_days(&c.date, &now)).collect();
    let mut categories: HashMap<String, f64> = HashMap::new();
    let mut providers: HashMap<String, f64> = HashMap::new();
    let mut items: HashMap<String, (f64, f64)> = HashMap::new();
    for c in &own {
        *categories.entry(c.category.clone()).or_default() += c.amount;
        *providers.entry(c.provider.clone()).or_default() += c.amount;
        let name = if c.model.is_empty() {
            c.provider.clone()
        } else {
            format!("{} · {}", c.provider, c.model)
        };
        let i = items.entry(name).or_default();
        i.0 += c.amount;
        i.1 += c.units;
    }
    let mut top: Vec<(String, (f64, f64))> = items.into_iter().collect();
    top.sort_by(|x, y| y.1.0.total_cmp(&x.1.0).then(x.0.cmp(&y.0)));
    top.truncate(10);
    let series = |pick: &dyn Fn(&Cost) -> bool| {
        per_bucket(
            own.iter()
                .filter(|c| pick(c))
                .map(|c| (c.date.as_str(), c.amount)),
            w,
        )
    };
    Board {
        tiles: vec![
            worse(tile(
                "costs-total",
                "Total spend",
                a.total,
                b.total,
                "currency",
                "Everything providers charged in the period",
            )),
            worse(tile(
                "costs-ai",
                "AI spend",
                a.ai,
                b.ai,
                "currency",
                "AI models",
            )),
            worse(tile(
                "costs-messaging",
                "Messaging spend",
                a.messaging,
                b.messaging,
                "currency",
                "WhatsApp, SMS, email and calls",
            )),
            worse(tile(
                "costs-per-day",
                "Per day",
                a.per_day,
                b.per_day,
                "currency",
                "Total ÷ days in the period",
            )),
            tile(
                "costs-providers",
                "Providers",
                a.providers,
                b.providers,
                "number",
                "Different providers that charged",
            ),
        ],
        trends: vec![Trend {
            key: "spend".into(),
            title: "Spend".into(),
            format: "currency",
            buckets: w.buckets.clone(),
            series: vec![
                Line {
                    key: "total".into(),
                    label: "Total".into(),
                    values: series(&|_| true),
                },
                Line {
                    key: "ai".into(),
                    label: "AI".into(),
                    values: series(&|c| c.category == "ai"),
                },
                Line {
                    key: "messaging".into(),
                    label: "Messaging".into(),
                    values: series(&|c| MESSAGING.contains(&c.category.as_str())),
                },
            ],
        }],
        breakdowns: vec![
            Breakdown {
                key: "by-category".into(),
                title: "Spend by category".into(),
                format: "currency",
                slices: fixed_slices(&CATEGORIES, &categories),
            },
            Breakdown {
                key: "by-provider".into(),
                title: "Spend by provider".into(),
                format: "currency",
                slices: top_slices(providers, 10, str::to_owned),
            },
        ],
        table: Some(Table {
            title: "Top items".into(),
            columns: vec![
                ("Spend".into(), "currency"),
                ("Units".into(), "number"),
                ("Per 1,000 units".into(), "currency"),
            ],
            rows: top
                .into_iter()
                .map(|(n, (c, u))| {
                    (
                        n,
                        vec![
                            Some(money(c)),
                            Some(u),
                            (u > 0.0).then(|| money(c / u * 1000.0)),
                        ],
                    )
                })
                .collect(),
        }),
    }
}

// ---- Testing ----

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Run {
    pub name: String,
    pub suite: String,
    pub status: String,
    pub branch: String,
    pub started: i64,
    pub duration_s: Option<f64>,
    pub tests: f64,
    pub passed: f64,
    pub failed: f64,
    pub skipped: f64,
    pub suites_failed: f64,
    pub coverage: Option<f64>,
    pub requests: f64,
    pub error_rate: Option<f64>,
    pub p95: Option<f64>,
    pub throughput: Option<f64>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct TestFigures {
    pub runs: f64,
    pub run_pass_rate: f64,
    pub cancelled: f64,
    pub tests: f64,
    pub test_pass_rate: f64,
    pub failed_tests: f64,
    pub skipped: f64,
    pub suites_failed: f64,
    pub avg_duration: f64,
    /// The coverage of the newest measured unit run; None before there is one.
    pub coverage: Option<f64>,
    pub stress_runs: f64,
    pub stress_error_rate: Option<f64>,
    pub stress_p95: Option<f64>,
    pub stress_throughput: Option<f64>,
}

/// The rates of one period: a run still going, or cancelled, neither passed nor failed.
pub fn test_figures(runs: &[&Run]) -> TestFigures {
    let checks: Vec<&&Run> = runs.iter().filter(|r| r.suite != "stress").collect();
    let passed = checks.iter().filter(|r| r.status == "passed").count() as f64;
    let failed = checks.iter().filter(|r| r.status == "failed").count() as f64;
    let tp: f64 = checks.iter().map(|r| r.passed).sum();
    let tf: f64 = checks.iter().map(|r| r.failed).sum();
    let timed: Vec<f64> = checks.iter().filter_map(|r| r.duration_s).collect();
    let stress: Vec<&&Run> = runs.iter().filter(|r| r.suite == "stress").collect();
    let avg_of = |f: &dyn Fn(&Run) -> Option<f64>| {
        let v: Vec<f64> = stress.iter().filter_map(|r| f(r)).collect();
        (!v.is_empty()).then(|| average(&v))
    };
    TestFigures {
        runs: checks.len() as f64,
        run_pass_rate: pct(passed, passed + failed),
        cancelled: checks.iter().filter(|r| r.status == "cancelled").count() as f64,
        tests: checks.iter().map(|r| r.tests).sum(),
        test_pass_rate: pct(tp, tp + tf),
        failed_tests: tf,
        skipped: checks.iter().map(|r| r.skipped).sum(),
        suites_failed: checks.iter().map(|r| r.suites_failed).sum(),
        avg_duration: mean(timed.iter().sum(), timed.len() as f64),
        coverage: checks
            .iter()
            .filter(|r| r.suite == "unit" && r.coverage.is_some())
            .max_by_key(|r| r.started)
            .and_then(|r| r.coverage)
            .map(round1),
        stress_runs: stress.len() as f64,
        stress_error_rate: avg_of(&|r| r.error_rate),
        stress_p95: avg_of(&|r| r.p95),
        stress_throughput: avg_of(&|r| r.throughput),
    }
}

fn opt_tile(
    key: &str,
    label: &str,
    a: Option<f64>,
    b: Option<f64>,
    format: &'static str,
    hint: &str,
    higher: bool,
) -> Tile {
    Tile {
        key: key.into(),
        label: label.into(),
        value: a,
        previous: b,
        format,
        higher_is_better: higher,
        hint: hint.into(),
    }
}

pub fn testing_board(runs: &[Run], w: &Window, suite: Option<&str>) -> Board {
    let pick = |from: i64, to: i64| -> Vec<&Run> {
        runs.iter()
            .filter(|r| r.started >= from && r.started < to && suite.is_none_or(|s| r.suite == s))
            .collect()
    };
    let now = pick(w.from, w.to);
    let a = test_figures(&now);
    let b = test_figures(&pick(w.prev_from, w.prev_to));
    let day = |r: &Run| day_key(r.started, w.offset);
    let by_status = |status: &str| {
        per_bucket_owned(
            now.iter()
                .filter(|r| r.suite != "stress" && r.status == status)
                .map(|r| (day(r), 1.0)),
            w,
        )
    };
    let mut names: HashMap<String, f64> = HashMap::new();
    let mut branches: HashMap<String, f64> = HashMap::new();
    for r in now.iter().filter(|r| r.status == "failed") {
        *names.entry(r.name.clone()).or_default() += 1.0;
        *branches
            .entry(if r.branch.is_empty() {
                "none".into()
            } else {
                r.branch.clone()
            })
            .or_default() += 1.0;
    }
    let mut suites: HashMap<String, f64> = HashMap::new();
    for r in &now {
        *suites.entry(r.suite.clone()).or_default() += 1.0;
    }
    Board {
        tiles: vec![
            tile(
                "testing-runs",
                "Runs",
                a.runs,
                b.runs,
                "number",
                "Unit and end-to-end runs",
            ),
            tile(
                "testing-run-pass-rate",
                "Run pass rate",
                a.run_pass_rate,
                b.run_pass_rate,
                "percent",
                "Passed ÷ (passed + failed)",
            ),
            worse(tile(
                "testing-cancelled",
                "Cancelled",
                a.cancelled,
                b.cancelled,
                "number",
                "Runs stopped before the end",
            )),
            tile(
                "testing-tests",
                "Tests run",
                a.tests,
                b.tests,
                "number",
                "Every test of every run",
            ),
            tile(
                "testing-test-pass-rate",
                "Test pass rate",
                a.test_pass_rate,
                b.test_pass_rate,
                "percent",
                "Tests passed ÷ (passed + failed)",
            ),
            worse(tile(
                "testing-failed-tests",
                "Failed tests",
                a.failed_tests,
                b.failed_tests,
                "number",
                "Across every run",
            )),
            worse(tile(
                "testing-skipped",
                "Skipped tests",
                a.skipped,
                b.skipped,
                "number",
                "Across every run",
            )),
            worse(tile(
                "testing-suites-failed",
                "Suites failed",
                a.suites_failed,
                b.suites_failed,
                "number",
                "Test files that failed",
            )),
            worse(tile(
                "testing-avg-duration",
                "Average run",
                a.avg_duration,
                b.avg_duration,
                "seconds",
                "Across runs that reported a duration",
            )),
            opt_tile(
                "testing-coverage",
                "Line coverage",
                a.coverage,
                b.coverage,
                "percent",
                "Of the newest unit run that measured it",
                true,
            ),
            tile(
                "testing-stress-runs",
                "Stress runs",
                a.stress_runs,
                b.stress_runs,
                "number",
                "Load tests",
            ),
            opt_tile(
                "testing-stress-error-rate",
                "Stress error rate",
                a.stress_error_rate,
                b.stress_error_rate,
                "percent",
                "Average over stress runs",
                false,
            ),
            opt_tile(
                "testing-stress-p95",
                "Stress p95 latency",
                a.stress_p95,
                b.stress_p95,
                "number",
                "Average p95 in ms",
                false,
            ),
            opt_tile(
                "testing-stress-throughput",
                "Stress throughput",
                a.stress_throughput,
                b.stress_throughput,
                "number",
                "Average requests per second",
                true,
            ),
        ],
        trends: vec![
            Trend {
                key: "runs".into(),
                title: "Runs".into(),
                format: "number",
                buckets: w.buckets.clone(),
                series: vec![
                    Line {
                        key: "passed".into(),
                        label: "Passed".into(),
                        values: by_status("passed"),
                    },
                    Line {
                        key: "failed".into(),
                        label: "Failed".into(),
                        values: by_status("failed"),
                    },
                    Line {
                        key: "cancelled".into(),
                        label: "Cancelled".into(),
                        values: by_status("cancelled"),
                    },
                ],
            },
            Trend {
                key: "failed-tests".into(),
                title: "Failed tests".into(),
                format: "number",
                buckets: w.buckets.clone(),
                series: vec![Line {
                    key: "failed-tests".into(),
                    label: "Failed tests".into(),
                    values: per_bucket_owned(now.iter().map(|r| (day(r), r.failed)), w),
                }],
            },
        ],
        breakdowns: vec![
            Breakdown {
                key: "by-suite".into(),
                title: "Runs by suite".into(),
                format: "number",
                slices: fixed_slices(
                    &[
                        ("unit", "Unit"),
                        ("e2e", "End-to-end"),
                        ("stress", "Stress"),
                    ],
                    &suites,
                ),
            },
            Breakdown {
                key: "failing".into(),
                title: "Most failing".into(),
                format: "number",
                slices: top_slices(names, 10, str::to_owned),
            },
            Breakdown {
                key: "branches".into(),
                title: "Failures by branch".into(),
                format: "number",
                slices: top_slices(branches, 10, str::to_owned),
            },
        ],
        table: None,
    }
}

fn per_bucket_owned(rows: impl IntoIterator<Item = (String, f64)>, w: &Window) -> Vec<f64> {
    let v: Vec<(String, f64)> = rows.into_iter().collect();
    per_bucket(v.iter().map(|(d, x)| (d.as_str(), *x)), w)
}

/// The change of a tile against the period before, in %; None when there is nothing to compare with.
pub fn change_pct(t: &Tile) -> Option<f64> {
    change_of(t.value, t.previous)
}

/// The change of one value against another, in %; None when there is nothing to compare with.
pub fn change_of(value: Option<f64>, previous: Option<f64>) -> Option<f64> {
    match (value, previous) {
        (Some(v), Some(p)) if p != 0.0 => Some((v - p) / p.abs() * 100.0),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::period::{Granularity, day_start, parse_instant};

    fn t(s: &str) -> i64 {
        parse_instant(s).unwrap()
    }

    fn window(from: &str, to: &str) -> Window {
        let f = day_start(from, 0).unwrap();
        let tt = day_start(to, 0).unwrap() + DAY_MS;
        Window {
            days: (tt - f) / DAY_MS,
            from: f,
            to: tt,
            prev_from: f - (tt - f),
            prev_to: f,
            year_before: false,
            granularity: Granularity::Day,
            offset: 0,
            buckets: portal_engine::calendar::each_day(from, to),
        }
    }

    fn member(
        id: &str,
        signed: &str,
        days: &[&str],
        first: Option<&str>,
        purchases: i64,
    ) -> Member {
        Member {
            id: id.into(),
            signed_up: t(signed),
            active_days: days.iter().map(|d| (*d).into()).collect(),
            first_purchase: first.map(t),
            purchases,
        }
    }

    #[test]
    fn follows_signups_forward() {
        let members = vec![
            member(
                "a",
                "2026-11-02T10:00:00Z",
                &["2026-11-02", "2026-11-03"],
                Some("2026-11-02T12:00:00Z"),
                2,
            ),
            member(
                "b",
                "2026-11-03T10:00:00Z",
                &["2026-11-03"],
                Some("2026-11-08T09:00:00Z"),
                1,
            ),
            member(
                "c",
                "2026-11-04T10:00:00Z",
                &["2026-11-04", "2026-11-20"],
                None,
                0,
            ),
            member("d", "2026-11-05T10:00:00Z", &[], None, 0),
        ];
        let f = growth_figures(&members);
        assert_eq!((f.signups, f.buyers), (4.0, 2.0));
        assert_eq!(
            (
                f.return_rate,
                f.first_purchase_rate,
                f.repeat_rate,
                f.signup_to_repeat
            ),
            (50.0, 50.0, 50.0, 25.0)
        );
        // 0 days and 4 days (4 days 23 hours, floored): an average of 2.
        assert_eq!(f.days_to_first_purchase, 2.0);
        let empty = growth_figures(&[]);
        assert_eq!(
            (empty.return_rate, empty.days_to_first_purchase),
            (0.0, 0.0)
        );
        let bands = band_slices(&[0.0, 4.0, 40.0], &DAYS_TO_BUY);
        assert_eq!(
            bands.iter().map(|s| s.value).collect::<Vec<_>>(),
            vec![1.0, 0.0, 1.0, 0.0, 1.0]
        );
    }

    #[test]
    fn tables_weekly_cohorts_blank_until_their_week_is_over() {
        let members = vec![
            member(
                "a",
                "2026-11-02T10:00:00Z",
                &["2026-11-02", "2026-11-10"],
                Some("2026-11-02T12:00:00Z"),
                1,
            ),
            member(
                "b",
                "2026-11-04T10:00:00Z",
                &["2026-11-04", "2026-11-17"],
                None,
                0,
            ),
        ];
        let table = cohort_table(&members, 0, t("2026-11-24T00:00:00Z"));
        assert_eq!(table.rows.len(), 1);
        let (week, values) = &table.rows[0];
        assert_eq!(week, "2026-11-02");
        // Week 1 (Nov 9–15) saw a; week 2 (Nov 16–22) saw b; weeks 4 and 8 have not ended yet.
        assert_eq!(
            values,
            &vec![Some(2.0), Some(50.0), Some(50.0), None, None, Some(50.0)]
        );
    }

    fn pay(
        reference: &str,
        amount: f64,
        status: &str,
        day: &str,
        f: impl FnOnce(&mut Payment),
    ) -> Payment {
        let mut p = Payment {
            reference: reference.into(),
            customer: format!("{reference}-c"),
            amount,
            status: status.into(),
            paid_on: day.into(),
            method: "card".into(),
            ..Payment::default()
        };
        f(&mut p);
        p
    }

    #[test]
    fn counts_revenue_by_payment_and_refund_day() {
        let w = window("2026-12-01", "2026-12-10");
        let payments = vec![
            pay("p1", 1000.0, "captured", "2026-12-02", |p| {
                p.customer = "Asha".into()
            }),
            pay("p2", 500.0, "partially-refunded", "2026-12-03", |p| {
                p.customer = "asha".into();
                p.refunded_amount = 100.0;
                p.refunded_on = "2026-12-05".into();
            }),
            pay("p3", 300.0, "failed", "2026-12-04", |_| {}),
            // Paid before the period, refunded in it: the refund counts here, the payment does not.
            pay("p4", 200.0, "refunded", "2026-11-28", |p| {
                p.refunded_on = "2026-12-06".into()
            }),
            pay("p5", 700.0, "captured", "2026-11-25", |p| {
                p.method = "upi".into()
            }),
        ];
        let f = revenue_figures(&payments, &day_span(w.from, w.to, 0));
        assert_eq!(
            (f.collected, f.captured, f.failed, f.payers),
            (1500.0, 2.0, 1.0, 1.0)
        );
        assert_eq!(
            (f.refunds, f.refunded, f.refund_rate, f.net),
            (2.0, 300.0, 20.0, 1200.0)
        );
        assert_eq!((f.avg_payment, f.success_rate), (750.0, 66.7));
        let board = revenue_board(&payments, &w);
        assert_eq!(
            board.value("revenue-collected").unwrap().previous,
            Some(900.0)
        );
        assert_eq!(board.trends[0].series[0].values[1], 1000.0);
        assert_eq!(board.trends[0].series[1].values[4], 100.0);
        let table = board.table.unwrap();
        assert_eq!(table.rows[0].0, "Asha");
        assert_eq!(refunded_of(&pay("x", 50.0, "refunded", "", |_| {})), 50.0);
    }

    #[test]
    fn sums_costs_by_category_and_provider() {
        let w = window("2026-12-01", "2026-12-10");
        let cost = |provider: &str, category: &str, amount: f64, day: &str| Cost {
            provider: provider.into(),
            category: category.into(),
            model: "m".into(),
            amount,
            units: 1000.0,
            date: day.into(),
        };
        let costs = vec![
            cost("OpenAI", "ai", 400.0, "2026-12-02"),
            cost("Anthropic", "ai", 100.0, "2026-12-03"),
            cost("Meta", "messaging", 250.0, "2026-12-03"),
            cost("Twilio", "sms", 50.0, "2026-12-04"),
            cost("AWS", "cloud", 200.0, "2026-11-30"),
        ];
        let f = cost_figures(&costs, &day_span(w.from, w.to, 0), w.days);
        assert_eq!(
            (f.total, f.ai, f.messaging, f.per_day, f.providers),
            (800.0, 500.0, 300.0, 80.0, 4.0)
        );
        let board = costs_board(&costs, &w);
        assert_eq!(board.value("costs-total").unwrap().previous, Some(200.0));
        assert!(!board.value("costs-total").unwrap().higher_is_better);
        assert_eq!(
            board.breakdowns[0].slices[0],
            Slice {
                key: "ai".into(),
                label: "AI".into(),
                value: 500.0
            }
        );
        assert_eq!(
            board.table.unwrap().rows[0].1,
            vec![Some(400.0), Some(1000.0), Some(400.0)]
        );
    }

    fn run(suite: &str, status: &str, at: &str, f: impl FnOnce(&mut Run)) -> Run {
        let mut r = Run {
            name: "ci".into(),
            suite: suite.into(),
            status: status.into(),
            started: t(at),
            ..Run::default()
        };
        f(&mut r);
        r
    }

    #[test]
    fn reads_test_health() {
        let w = window("2026-12-01", "2026-12-10");
        let runs = vec![
            run("unit", "passed", "2026-12-02T10:00:00Z", |r| {
                r.tests = 100.0;
                r.passed = 98.0;
                r.failed = 0.0;
                r.skipped = 2.0;
                r.duration_s = Some(60.0);
                r.coverage = Some(81.26);
            }),
            run("unit", "failed", "2026-12-03T10:00:00Z", |r| {
                r.tests = 100.0;
                r.passed = 95.0;
                r.failed = 5.0;
                r.suites_failed = 1.0;
                r.duration_s = Some(90.0);
                r.coverage = Some(80.0);
            }),
            run("e2e", "cancelled", "2026-12-04T10:00:00Z", |_| {}),
            run("stress", "passed", "2026-12-05T10:00:00Z", |r| {
                r.error_rate = Some(1.0);
                r.p95 = Some(300.0);
                r.throughput = Some(50.0);
            }),
            run("stress", "failed", "2026-12-06T10:00:00Z", |r| {
                r.error_rate = Some(4.0);
                r.p95 = Some(500.0);
            }),
        ];
        let now: Vec<&Run> = runs.iter().collect();
        let f = test_figures(&now);
        assert_eq!((f.runs, f.run_pass_rate, f.cancelled), (3.0, 50.0, 1.0));
        assert_eq!(
            (
                f.tests,
                f.test_pass_rate,
                f.failed_tests,
                f.skipped,
                f.suites_failed
            ),
            (200.0, 97.5, 5.0, 2.0, 1.0)
        );
        assert_eq!(f.avg_duration, 75.0);
        // The newest measured unit run, not the best one.
        assert_eq!(f.coverage, Some(80.0));
        assert_eq!(
            (
                f.stress_runs,
                f.stress_error_rate,
                f.stress_p95,
                f.stress_throughput
            ),
            (2.0, Some(2.5), Some(400.0), Some(50.0))
        );
        let board = testing_board(&runs, &w, None);
        assert_eq!(board.value("testing-coverage").unwrap().previous, None);
        assert_eq!(
            board.breakdowns[0]
                .slices
                .iter()
                .map(|s| s.value)
                .collect::<Vec<_>>(),
            vec![2.0, 1.0, 2.0]
        );
        let unit = testing_board(&runs, &w, Some("unit"));
        assert_eq!(unit.value("testing-runs").unwrap().value, Some(2.0));
        assert_eq!(test_figures(&[]).coverage, None);
    }

    #[test]
    fn measures_change_against_the_period_before() {
        assert_eq!(
            change_pct(&tile("x", "x", 12.0, 10.0, "number", "")),
            Some(20.0)
        );
        assert_eq!(
            change_pct(&tile("x", "x", 8.0, -10.0, "number", "")),
            Some(180.0)
        );
        assert_eq!(change_pct(&tile("x", "x", 8.0, 0.0, "number", "")), None);
    }
}
