//! What an order costs, worked out in whole minor units: items, discount, points, shipping, tax and rounding.

use crate::money::{allocate, mul_div};

/// One line as it is priced: pieces, the price of one, and its tax in hundredths of a percent.
#[derive(Debug, Clone, Copy)]
pub struct Item {
    pub quantity: i64,
    pub price: i64,
    pub tax_rate: i64,
    /// The discount is for other products.
    pub full_price: bool,
}

#[derive(Debug, Clone, Default)]
pub struct Terms {
    /// Taken off the items, at most what they cost.
    pub discount: i64,
    /// What loyalty points pay of the items.
    pub points: i64,
    pub shipping: i64,
    pub shipping_tax_rate: i64,
    /// Prices (and the shipping charge) already include tax.
    pub inclusive: bool,
    /// Round the total to whole units.
    pub round: bool,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct PricedLine {
    /// Pieces × price.
    pub gross: i64,
    /// This line's share of the discount and the points.
    pub off: i64,
    pub tax: i64,
    /// What the customer pays for the line, tax included.
    pub total: i64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Priced {
    pub lines: Vec<PricedLine>,
    pub subtotal: i64,
    pub discount: i64,
    pub points: i64,
    pub shipping: i64,
    pub shipping_tax: i64,
    /// All tax: lines and shipping.
    pub tax: i64,
    pub round_off: i64,
    pub total: i64,
}

/// The tax inside (`inclusive`) or on top of `amount`.
pub fn tax_of(amount: i64, rate: i64, inclusive: bool) -> i64 {
    mul_div(amount, rate, if inclusive { 10_000 + rate } else { 10_000 })
}

pub fn price(items: &[Item], terms: &Terms) -> Priced {
    let gross: Vec<i64> = items.iter().map(|i| i.quantity * i.price).collect();
    let subtotal: i64 = gross.iter().sum();
    let cheaper: Vec<i64> = items
        .iter()
        .zip(&gross)
        .map(|(i, g)| if i.full_price { 0 } else { *g })
        .collect();
    let discount = terms.discount.clamp(0, cheaper.iter().sum());
    let points = terms.points.clamp(0, subtotal - discount);
    let off = if cheaper == gross {
        allocate(discount + points, &gross)
    } else {
        let off = allocate(discount, &cheaper);
        let left: Vec<i64> = gross.iter().zip(&off).map(|(g, o)| g - o).collect();
        let paid = allocate(points, &left);
        off.iter().zip(paid).map(|(o, p)| o + p).collect()
    };
    let on_top = |tax: i64| if terms.inclusive { 0 } else { tax };
    let lines: Vec<PricedLine> = items
        .iter()
        .zip(&gross)
        .zip(&off)
        .map(|((item, gross), off)| {
            let net = gross - off;
            let tax = tax_of(net, item.tax_rate, terms.inclusive);
            PricedLine {
                gross: *gross,
                off: *off,
                tax,
                total: net + on_top(tax),
            }
        })
        .collect();
    let shipping_tax = tax_of(terms.shipping, terms.shipping_tax_rate, terms.inclusive);
    let exact = lines.iter().map(|l| l.total).sum::<i64>() + terms.shipping + on_top(shipping_tax);
    let total = if terms.round {
        mul_div(exact, 1, 100) * 100
    } else {
        exact
    };
    Priced {
        tax: lines.iter().map(|l| l.tax).sum::<i64>() + shipping_tax,
        lines,
        subtotal,
        discount,
        points,
        shipping: terms.shipping,
        shipping_tax,
        round_off: total - exact,
        total,
    }
}

/// The part of a line's `total` that `quantity` of its pieces are worth when `before` pieces were already counted:
/// all parts together are exactly the total.
pub fn share(total: i64, pieces: i64, before: i64, quantity: i64) -> i64 {
    mul_div(total, before + quantity, pieces) - mul_div(total, before, pieces)
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEE: Item = Item {
        quantity: 2,
        price: 49_900,
        tax_rate: 1200,
        full_price: false,
    };

    #[test]
    fn prices_with_tax_inside() {
        let p = price(
            &[TEE],
            &Terms {
                shipping: 5000,
                shipping_tax_rate: 1800,
                inclusive: true,
                ..Terms::default()
            },
        );
        assert_eq!((p.subtotal, p.total), (99_800, 104_800));
        assert_eq!(p.lines[0].tax, 10_693);
        assert_eq!(p.shipping_tax, 763);
        assert_eq!(p.tax, 11_456);
    }

    #[test]
    fn prices_with_tax_on_top_discount_and_points() {
        let cap = Item {
            quantity: 1,
            price: 100,
            tax_rate: 0,
            full_price: false,
        };
        let p = price(
            &[TEE, cap],
            &Terms {
                discount: 10_000,
                points: 1000,
                shipping: 0,
                ..Terms::default()
            },
        );
        assert_eq!((p.subtotal, p.discount, p.points), (99_900, 10_000, 1000));
        assert_eq!(p.lines.iter().map(|l| l.off).sum::<i64>(), 11_000);
        assert_eq!(p.total, 99_900 - 11_000 + p.tax);
        assert_eq!(p.tax, tax_of(99_800 - p.lines[0].off, 1200, false));
    }

    #[test]
    fn a_discount_stays_with_its_products() {
        let full = Item {
            quantity: 1,
            price: 10_000,
            tax_rate: 0,
            full_price: true,
        };
        let terms = Terms {
            discount: 20_000,
            points: 5000,
            ..Terms::default()
        };
        let p = price(&[TEE, full], &terms);
        assert_eq!(p.discount, 20_000);
        assert_eq!(p.lines.iter().map(|l| l.off).sum::<i64>(), 25_000);
        // Points pay of what is left of every line.
        assert_eq!(p.lines[1].off, 557);
        let all = price(
            &[TEE, full],
            &Terms {
                discount: 1_000_000,
                ..Terms::default()
            },
        );
        assert_eq!((all.discount, all.lines[1].off), (99_800, 0));
    }

    #[test]
    fn never_takes_off_more_than_there_is() {
        let p = price(
            &[TEE],
            &Terms {
                discount: 1_000_000,
                points: 500,
                ..Terms::default()
            },
        );
        assert_eq!((p.discount, p.points, p.total), (99_800, 0, 0));
        assert_eq!(price(&[], &Terms::default()), Priced::default());
    }

    #[test]
    fn rounds_the_total() {
        let one = |price| Item {
            quantity: 1,
            price,
            tax_rate: 0,
            full_price: false,
        };
        let round = Terms {
            round: true,
            ..Terms::default()
        };
        let up = price(&[one(1050)], &round);
        assert_eq!((up.total, up.round_off), (1100, 50));
        let down = price(&[one(1049)], &round);
        assert_eq!((down.total, down.round_off), (1000, -49));
    }

    #[test]
    fn shares_of_a_line_add_up() {
        let parts: Vec<i64> = (0..3).map(|i| share(1000, 3, i, 1)).collect();
        assert_eq!(parts.iter().sum::<i64>(), 1000);
        assert_eq!(share(1000, 3, 0, 3), 1000);
    }
}
