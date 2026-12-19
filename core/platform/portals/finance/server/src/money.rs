//! Finance's arithmetic, pure: the round-off rule, ledger compensation, how a closed rental settles and the profit
//! calculator. Money that is split is worked in integer paise with half-up rounding per line, so the parts always add
//! back to the whole.

use serde::{Deserialize, Serialize};

/// Half-up rounding to a whole number, the way the browser's `Math.round` does it (−2.5 → −2).
pub fn half_up(x: f64) -> f64 {
    (x + 0.5).floor()
}

/// Rounded to paise.
pub fn round2(x: f64) -> f64 {
    if x.is_finite() {
        half_up(x * 100.0) / 100.0
    } else {
        0.0
    }
}

#[allow(clippy::cast_possible_truncation)]
fn to_paise(rupees: f64) -> i64 {
    if rupees.is_finite() {
        half_up(rupees.max(0.0) * 100.0) as i64
    } else {
        0
    }
}

#[allow(clippy::cast_precision_loss)]
fn to_rupees(paise: i64) -> f64 {
    paise as f64 / 100.0
}

/// A bill rounded up to the next whole rupee, and what rounding added (`0 ≤ round_off < 1`).
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoundedBill {
    pub rounded: f64,
    pub round_off: f64,
}

/// Rounds a bill UP to the next whole rupee, worked in paise so float residue cannot tip a whole amount over
/// (118.00000000000001 stays ₹118). A negative or unusable amount is nothing to charge.
#[allow(clippy::cast_precision_loss)]
pub fn round_up_bill(amount: f64) -> RoundedBill {
    let paise = to_paise(if amount.is_finite() { amount } else { 0.0 });
    let rounded = (paise + 99) / 100;
    RoundedBill {
        rounded: rounded as f64,
        round_off: to_rupees(rounded * 100 - paise),
    }
}

/// A payment's stored round-off, never negative.
pub fn round_off_of(stored: Option<f64>) -> f64 {
    stored.filter(|v| v.is_finite()).unwrap_or(0.0).max(0.0)
}

// ---- Ledger compensation ----

/// How much of a ledger expense has come back. Worked out from the amounts; only `rejected` is stated by a person.
pub fn compensation_status(amount: f64, compensated: f64, rejected: bool) -> &'static str {
    if rejected {
        "rejected"
    } else if compensated <= 0.0 {
        "pending"
    } else if compensated >= amount {
        "full"
    } else {
        "partial"
    }
}

// ---- Rentals ----

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum RentalOutcome {
    Returned,
    Damaged,
    /// The item never went out (the renter cancelled).
    Released,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RentalRules {
    pub commission_pct: f64,
    pub deposit_refundable: bool,
    pub rent_refundable_on_cancel: bool,
}

/// What a closed rental owes: the refund to the renter, the item owner's share and the company's commission.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RentalMoney {
    pub refund_due: f64,
    pub owner_amount: f64,
    pub commission_amount: f64,
    pub damage_claim: f64,
}

/// How a rental settles once its outcome is known. Commission is on rent only, never on a deposit; a damage claim
/// comes out of the deposit and never exceeds it; a non-refundable deposit goes to the owner; an item that never went
/// out gives the deposit back (and the rent, when the rules say so). Refund + owner + commission = rent + deposit.
pub fn settle_rental(
    rent: f64,
    deposit: f64,
    outcome: RentalOutcome,
    rules: RentalRules,
    claimed: f64,
) -> RentalMoney {
    let rent = rent.max(0.0);
    let deposit = deposit.max(0.0);
    let kept_rent = if outcome == RentalOutcome::Released && rules.rent_refundable_on_cancel {
        0.0
    } else {
        rent
    };
    let commission = round2(kept_rent * rules.commission_pct / 100.0);
    let claim = if outcome == RentalOutcome::Damaged {
        deposit.min(round2(claimed).max(0.0))
    } else {
        0.0
    };
    if outcome == RentalOutcome::Released {
        return RentalMoney {
            refund_due: round2(rent - kept_rent + deposit),
            owner_amount: round2(kept_rent - commission),
            commission_amount: commission,
            damage_claim: 0.0,
        };
    }
    let deposit_back = if rules.deposit_refundable {
        round2(deposit - claim)
    } else {
        0.0
    };
    RentalMoney {
        refund_due: deposit_back,
        owner_amount: round2(kept_rent - commission + deposit - deposit_back),
        commission_amount: commission,
        damage_claim: claim,
    }
}

// ---- Profit calculator ----

/// Who pays an expense out of what they were already paid.
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, Default, schemars::JsonSchema,
)]
#[serde(rename_all = "lowercase")]
pub enum Bearer {
    #[default]
    Business,
    Partner,
    Supplier,
}

#[derive(Debug, Clone, PartialEq, Deserialize, Serialize, Default, schemars::JsonSchema)]
#[serde(rename_all = "camelCase", default)]
pub struct ProfitExpense {
    pub key: String,
    pub label: String,
    /// Cost for ONE batch.
    pub amount: f64,
    pub borne_by: Bearer,
}

/// What a price holds already.
#[derive(
    Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, Serialize, schemars::JsonSchema,
)]
#[serde(rename_all = "lowercase")]
pub enum PriceIncludes {
    #[default]
    Both,
    Tax,
    Commission,
    None,
}

impl PriceIncludes {
    /// Tax, platform fee.
    fn parts(self) -> (bool, bool) {
        (
            matches!(self, Self::Both | Self::Tax),
            matches!(self, Self::Both | Self::Commission),
        )
    }
}

/// One offering: `units` sold at `unit_price`, of which `free_units` are given away. The collection
/// pays tax, the platform fee and the channel's cut; the supplier is paid its fixed `supplier_amount`, the partner
/// keeps the rest; the business takes a commission from each. `batches` repeats the whole thing.
#[derive(Debug, Clone, PartialEq, Deserialize, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase", default)]
pub struct ProfitInputs {
    /// What the offering is called.
    pub label: String,
    pub unit_price: f64,
    /// What `unit_price` holds already: both (tax and the platform fee), tax, commission or none. The rest goes on
    /// top of it.
    pub price_includes: PriceIncludes,
    pub units: f64,
    pub free_units: f64,
    pub batches: f64,
    pub tax_pct: f64,
    pub platform_fee_pct: f64,
    pub channel_cut_pct: f64,
    pub supplier_amount: f64,
    pub supplier_commission_pct: f64,
    pub partner_commission_pct: f64,
    pub expenses: Vec<ProfitExpense>,
}

impl Default for ProfitInputs {
    fn default() -> Self {
        Self {
            label: String::new(),
            unit_price: 1000.0,
            price_includes: PriceIncludes::Both,
            units: 30.0,
            free_units: 0.0,
            batches: 1.0,
            tax_pct: 18.0,
            platform_fee_pct: 5.0,
            channel_cut_pct: 3.0,
            supplier_amount: 400.0,
            supplier_commission_pct: 10.0,
            partner_commission_pct: 10.0,
            expenses: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct BearerTotals {
    pub business: f64,
    pub partner: f64,
    pub supplier: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfitScaled {
    pub batches: i64,
    pub collection_total: f64,
    pub tax_amount: f64,
    pub supplier_receives: f64,
    pub partner_receives: f64,
    pub business_revenue: f64,
    pub expenses: BearerTotals,
    pub expense_total: f64,
    pub supplier_net: f64,
    pub partner_net: f64,
    pub business_net: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfitResults {
    pub total_units: i64,
    pub payable_units: i64,
    pub collection_total: f64,
    pub tax_amount: f64,
    pub net_amount: f64,
    pub platform_fee_amount: f64,
    pub pool_amount: f64,
    pub channel_cut_amount: f64,
    pub supplier_amount: f64,
    pub supplier_commission_amount: f64,
    pub supplier_receives: f64,
    pub partner_amount: f64,
    pub partner_commission_amount: f64,
    pub partner_receives: f64,
    pub business_revenue: f64,
    pub partner_earn_percent: f64,
    pub reconciled_total: f64,
    pub expenses: BearerTotals,
    pub expense_total: f64,
    pub supplier_net: f64,
    pub partner_net: f64,
    pub business_net: f64,
    pub partner_net_percent: f64,
    pub scaled: ProfitScaled,
}

fn clamp_pct(v: f64) -> f64 {
    if v.is_finite() {
        v.clamp(0.0, 100.0)
    } else {
        0.0
    }
}

#[allow(clippy::cast_possible_truncation)]
fn whole(v: f64) -> i64 {
    if v.is_finite() { half_up(v) as i64 } else { 0 }
}

#[allow(clippy::cast_precision_loss)]
fn pct_of(paise: i64, pct: f64) -> i64 {
    whole(paise as f64 * pct / 100.0)
}

#[allow(clippy::cast_precision_loss)]
fn share_percent(part: i64, whole_amount: i64) -> f64 {
    if whole_amount == 0 {
        0.0
    } else {
        half_up(part as f64 / whole_amount as f64 * 10000.0) / 100.0
    }
}

fn scale(paise: i64, count: i64) -> f64 {
    to_rupees(paise * count)
}

/// The profit waterfall of one offering, and the same figures across its batches. Expenses sit outside the
/// waterfall: each side pays its own out of what it was paid, so `reconciled_total` still adds back to the collection.
#[allow(clippy::cast_precision_loss)]
pub fn calculate_profit(inputs: &ProfitInputs) -> ProfitResults {
    let total_units = whole(inputs.units).max(0);
    let batches = whole(inputs.batches).max(1);
    let payable = (total_units - whole(inputs.free_units).max(0)).max(0);
    let priced = to_paise(inputs.unit_price) * payable;
    let (tax_inside, fee_inside) = inputs.price_includes.parts();
    let tax_pct = clamp_pct(inputs.tax_pct);
    let tax_in_price = if tax_inside {
        whole(priced as f64 * tax_pct / (100.0 + tax_pct))
    } else {
        0
    };
    let fee = pct_of(priced - tax_in_price, clamp_pct(inputs.platform_fee_pct));
    let on_top = if fee_inside { 0 } else { fee };
    let net = priced - tax_in_price + on_top;
    let tax = tax_in_price + pct_of(if tax_inside { on_top } else { net }, tax_pct);
    // What customers pay in all.
    let amount = net + tax;
    let pool = net - fee;
    let channel = pool.min(pct_of(pool, clamp_pct(inputs.channel_cut_pct)));
    let split = pool - channel;
    // The supplier is owed its whole fixed amount; a shortfall lands on the partner as a negative remainder.
    let supplier = to_paise(inputs.supplier_amount);
    let partner = split - supplier;
    let supplier_commission = pct_of(supplier, clamp_pct(inputs.supplier_commission_pct));
    let partner_commission = if partner > 0 {
        pct_of(partner, clamp_pct(inputs.partner_commission_pct))
    } else {
        0
    };
    let supplier_receives = supplier - supplier_commission;
    let partner_receives = partner - partner_commission;
    let business = fee + partner_commission + supplier_commission + channel;

    let mut exp = [0_i64; 3];
    for e in &inputs.expenses {
        let i = match e.borne_by {
            Bearer::Business => 0,
            Bearer::Partner => 1,
            Bearer::Supplier => 2,
        };
        exp[i] += to_paise(e.amount);
    }
    let exp_total: i64 = exp.iter().sum();
    let supplier_net = supplier_receives - exp[2];
    let partner_net = partner_receives - exp[1];
    let business_net = business - exp[0];
    let totals = |f: &dyn Fn(i64) -> f64| BearerTotals {
        business: f(exp[0]),
        partner: f(exp[1]),
        supplier: f(exp[2]),
    };

    ProfitResults {
        total_units,
        payable_units: payable,
        collection_total: to_rupees(amount),
        tax_amount: to_rupees(tax),
        net_amount: to_rupees(net),
        platform_fee_amount: to_rupees(fee),
        pool_amount: to_rupees(pool),
        channel_cut_amount: to_rupees(channel),
        supplier_amount: to_rupees(supplier),
        supplier_commission_amount: to_rupees(supplier_commission),
        supplier_receives: to_rupees(supplier_receives),
        partner_amount: to_rupees(partner),
        partner_commission_amount: to_rupees(partner_commission),
        partner_receives: to_rupees(partner_receives),
        business_revenue: to_rupees(business),
        partner_earn_percent: share_percent(partner_receives, amount),
        reconciled_total: to_rupees(tax + partner_receives + supplier_receives + business),
        expenses: totals(&to_rupees),
        expense_total: to_rupees(exp_total),
        supplier_net: to_rupees(supplier_net),
        partner_net: to_rupees(partner_net),
        business_net: to_rupees(business_net),
        partner_net_percent: share_percent(partner_net, amount),
        scaled: ProfitScaled {
            batches,
            collection_total: scale(amount, batches),
            tax_amount: scale(tax, batches),
            supplier_receives: scale(supplier_receives, batches),
            partner_receives: scale(partner_receives, batches),
            business_revenue: scale(business, batches),
            expenses: totals(&|p| scale(p, batches)),
            expense_total: scale(exp_total, batches),
            supplier_net: scale(supplier_net, batches),
            partner_net: scale(partner_net, batches),
            business_net: scale(business_net, batches),
        },
    }
}

/// Totals of several offerings' scaled figures.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ProfitTotals {
    pub batches: i64,
    pub collection_total: f64,
    pub business_net: f64,
    pub partner_net: f64,
    pub supplier_net: f64,
    pub expense_total: f64,
}

pub fn sum_profits(results: &[ProfitResults]) -> ProfitTotals {
    let mut t = ProfitTotals::default();
    for r in results {
        t.batches += r.scaled.batches;
        t.collection_total += r.scaled.collection_total;
        t.business_net += r.scaled.business_net;
        t.partner_net += r.scaled.partner_net;
        t.supplier_net += r.scaled.supplier_net;
        t.expense_total += r.scaled.expense_total;
    }
    ProfitTotals {
        collection_total: round2(t.collection_total),
        business_net: round2(t.business_net),
        partner_net: round2(t.partner_net),
        supplier_net: round2(t.supplier_net),
        expense_total: round2(t.expense_total),
        ..t
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounds_bills_up_to_the_next_rupee() {
        for (bill, rounded, off) in [
            (101.47, 102.0, 0.53),
            (499.5, 500.0, 0.5),
            (0.01, 1.0, 0.99),
            (359.1, 360.0, 0.9),
            (1179.99, 1180.0, 0.01),
        ] {
            assert_eq!(
                round_up_bill(bill),
                RoundedBill {
                    rounded,
                    round_off: off
                },
                "{bill}"
            );
        }
        for bill in [0.0, 1.0, 118.0, 1180.0, 25000.0] {
            assert_eq!(
                round_up_bill(bill),
                RoundedBill {
                    rounded: bill,
                    round_off: 0.0
                },
                "{bill}"
            );
        }
    }

    #[test]
    fn float_residue_never_tips_a_whole_bill_over() {
        assert_eq!(
            round_up_bill(118.000_000_000_000_01),
            RoundedBill {
                rounded: 118.0,
                round_off: 0.0
            }
        );
        assert_eq!(
            round_up_bill(359.1 - 0.1),
            RoundedBill {
                rounded: 359.0,
                round_off: 0.0
            }
        );
        assert_eq!(
            round_up_bill(100.01),
            RoundedBill {
                rounded: 101.0,
                round_off: 0.99
            }
        );
        assert!((round_up_bill(100.49).rounded - 101.0).abs() < f64::EPSILON);
    }

    #[test]
    fn round_off_stays_under_a_rupee_and_adds_back() {
        for bill in [0.5, 12.34, 77.77, 999.99, 4321.05] {
            let r = round_up_bill(bill);
            assert!(r.round_off >= 0.0 && r.round_off < 1.0);
            assert!(
                (half_up((bill + r.round_off) * 100.0) - r.rounded * 100.0).abs() < f64::EPSILON
            );
        }
    }

    #[test]
    fn a_negative_or_unusable_bill_is_nothing() {
        assert_eq!(
            round_up_bill(-12.5),
            RoundedBill {
                rounded: 0.0,
                round_off: 0.0
            }
        );
        assert_eq!(
            round_up_bill(f64::NAN),
            RoundedBill {
                rounded: 0.0,
                round_off: 0.0
            }
        );
        assert!((round_off_of(Some(0.53)) - 0.53).abs() < f64::EPSILON);
        assert!(round_off_of(None).abs() < f64::EPSILON);
        assert!(round_off_of(Some(-0.4)).abs() < f64::EPSILON);
    }

    #[test]
    fn compensation_follows_the_amounts() {
        assert_eq!(compensation_status(1000.0, 0.0, false), "pending");
        assert_eq!(compensation_status(1000.0, 400.0, false), "partial");
        assert_eq!(compensation_status(1000.0, 1000.0, false), "full");
        assert_eq!(compensation_status(1000.0, 1000.0, true), "rejected");
    }

    const RULES: RentalRules = RentalRules {
        commission_pct: 10.0,
        deposit_refundable: true,
        rent_refundable_on_cancel: true,
    };

    fn splits(m: RentalMoney) -> f64 {
        round2(m.refund_due + m.owner_amount + m.commission_amount)
    }

    fn money(refund: f64, owner: f64, commission: f64, claim: f64) -> RentalMoney {
        RentalMoney {
            refund_due: refund,
            owner_amount: owner,
            commission_amount: commission,
            damage_claim: claim,
        }
    }

    #[test]
    fn a_returned_item_refunds_the_whole_deposit() {
        let m = settle_rental(1000.0, 500.0, RentalOutcome::Returned, RULES, 0.0);
        assert_eq!(m, money(500.0, 900.0, 100.0, 0.0));
        assert!((splits(m) - 1500.0).abs() < f64::EPSILON);
        let kept = settle_rental(
            1000.0,
            500.0,
            RentalOutcome::Returned,
            RentalRules {
                deposit_refundable: false,
                ..RULES
            },
            0.0,
        );
        assert_eq!(kept, money(0.0, 1400.0, 100.0, 0.0));
    }

    #[test]
    fn damage_comes_out_of_the_deposit_and_never_more() {
        assert_eq!(
            settle_rental(1000.0, 500.0, RentalOutcome::Damaged, RULES, 200.0),
            money(300.0, 1100.0, 100.0, 200.0)
        );
        let all = settle_rental(1000.0, 500.0, RentalOutcome::Damaged, RULES, 500.0);
        assert!(
            all.refund_due.abs() < f64::EPSILON && (all.owner_amount - 1400.0).abs() < f64::EPSILON
        );
        assert!(
            (settle_rental(1000.0, 500.0, RentalOutcome::Damaged, RULES, 9999.0).damage_claim
                - 500.0)
                .abs()
                < f64::EPSILON
        );
        assert!(
            settle_rental(1000.0, 500.0, RentalOutcome::Damaged, RULES, -50.0)
                .damage_claim
                .abs()
                < f64::EPSILON
        );
        assert!(
            settle_rental(1000.0, 500.0, RentalOutcome::Returned, RULES, 200.0)
                .damage_claim
                .abs()
                < f64::EPSILON
        );
        let paise = settle_rental(0.0, 25.5, RentalOutcome::Damaged, RULES, 0.25);
        assert!(
            (paise.refund_due - 25.25).abs() < f64::EPSILON
                && (paise.owner_amount - 0.25).abs() < f64::EPSILON
        );
    }

    #[test]
    fn a_cancelled_rental_gives_the_deposit_back() {
        assert_eq!(
            settle_rental(1000.0, 500.0, RentalOutcome::Released, RULES, 0.0),
            money(1500.0, 0.0, 0.0, 0.0)
        );
        let keep_rent = RentalRules {
            rent_refundable_on_cancel: false,
            ..RULES
        };
        assert_eq!(
            settle_rental(1000.0, 500.0, RentalOutcome::Released, keep_rent, 0.0),
            money(500.0, 900.0, 100.0, 0.0)
        );
        let strict = RentalRules {
            deposit_refundable: false,
            ..keep_rent
        };
        assert!(
            (settle_rental(1000.0, 500.0, RentalOutcome::Released, strict, 0.0).refund_due - 500.0)
                .abs()
                < f64::EPSILON
        );
    }

    #[test]
    fn rental_commission_rounds_to_paise() {
        let m = settle_rental(
            333.0,
            0.0,
            RentalOutcome::Returned,
            RentalRules {
                commission_pct: 12.5,
                ..RULES
            },
            0.0,
        );
        assert!((m.commission_amount - 41.63).abs() < f64::EPSILON);
        assert!((m.owner_amount - 291.37).abs() < f64::EPSILON);
        assert!((splits(m) - 333.0).abs() < 0.001);
    }

    /// ₹1,000 × 29 paying units (30 with one free), ₹400 supplier, 18 / 5 / 10 / 10 / 3 %.
    fn shipped() -> ProfitInputs {
        ProfitInputs {
            free_units: 1.0,
            expenses: vec![
                ProfitExpense {
                    key: "e1".into(),
                    label: "Refreshments".into(),
                    amount: 600.0,
                    borne_by: Bearer::Business,
                },
                ProfitExpense {
                    key: "e2".into(),
                    label: "Travel".into(),
                    amount: 1000.5,
                    borne_by: Bearer::Partner,
                },
                ProfitExpense {
                    key: "e3".into(),
                    label: "Cleaning".into(),
                    amount: 100.0,
                    borne_by: Bearer::Supplier,
                },
            ],
            ..ProfitInputs::default()
        }
    }

    fn eq(a: f64, b: f64) -> bool {
        (a - b).abs() < 0.001
    }

    #[test]
    fn the_waterfall_reconciles_to_the_collection() {
        let r = calculate_profit(&shipped());
        assert_eq!((r.total_units, r.payable_units), (30, 29));
        assert!(eq(r.collection_total, 29000.0));
        assert!(eq(r.tax_amount, 4423.73));
        assert!(eq(r.platform_fee_amount, 1228.81));
        assert!(eq(r.channel_cut_amount, 700.42));
        assert!(eq(r.supplier_receives, 360.0));
        assert!(eq(r.partner_receives, 20022.34));
        assert!(eq(r.business_revenue, 4193.93));
        assert!(eq(r.reconciled_total, 29000.0));
        assert_eq!(
            r.expenses,
            BearerTotals {
                business: 600.0,
                partner: 1000.5,
                supplier: 100.0
            }
        );
        assert!(eq(r.expense_total, 1700.5));
        assert!(eq(r.supplier_net, 260.0));
        assert!(eq(r.partner_net, 19021.84));
        assert!(eq(r.business_net, 3593.93));
        assert!(eq(r.partner_net_percent, 65.59));
    }

    #[test]
    fn batches_multiply_every_figure_without_rerounding() {
        let r = calculate_profit(&ProfitInputs {
            batches: 3.0,
            ..shipped()
        });
        assert!(eq(r.collection_total, 29000.0));
        let s = r.scaled;
        assert_eq!(s.batches, 3);
        for (got, want) in [
            (s.collection_total, 87000.0),
            (s.tax_amount, 13271.19),
            (s.supplier_receives, 1080.0),
            (s.partner_receives, 60067.02),
            (s.business_revenue, 12581.79),
            (s.expense_total, 5101.5),
            (s.supplier_net, 780.0),
            (s.partner_net, 57065.52),
            (s.business_net, 10781.79),
        ] {
            assert!(eq(got, want), "{got} != {want}");
        }
        assert_eq!(
            s.expenses,
            BearerTotals {
                business: 1800.0,
                partner: 3001.5,
                supplier: 300.0
            }
        );
    }

    #[test]
    fn a_shortfall_lands_on_the_partner_without_commission() {
        let r = calculate_profit(&ProfitInputs {
            unit_price: 10.0,
            units: 2.0,
            supplier_amount: 400.0,
            ..ProfitInputs::default()
        });
        assert!(r.partner_amount < 0.0);
        assert!(eq(r.partner_commission_amount, 0.0));
        assert!(eq(r.reconciled_total, r.collection_total));
    }

    #[test]
    fn nothing_sold_is_all_zero_and_one_batch_at_least() {
        let r = calculate_profit(&ProfitInputs {
            units: 0.0,
            batches: 0.0,
            supplier_amount: 0.0,
            ..ProfitInputs::default()
        });
        assert_eq!(r.scaled.batches, 1);
        assert!(eq(r.collection_total, 0.0) && eq(r.partner_earn_percent, 0.0));
        let t = sum_profits(&[
            calculate_profit(&shipped()),
            calculate_profit(&ProfitInputs {
                batches: 3.0,
                ..shipped()
            }),
        ]);
        assert_eq!(t.batches, 4);
        assert!(eq(t.collection_total, 116_000.0));
    }
}
