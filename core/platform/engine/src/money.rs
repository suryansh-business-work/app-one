//! Amounts as text, in the organization's currency (`Records::currency`).

/// What stands before an amount: "₹" for INR, "AED " for a currency without a sign of its own.
fn sign_of(currency: &str) -> String {
    match currency {
        "INR" => "₹".into(),
        "USD" => "$".into(),
        "EUR" => "€".into(),
        "GBP" => "£".into(),
        "JPY" => "¥".into(),
        other => format!("{other} "),
    }
}

/// Digits in groups: the last three, then pairs for rupees (12,34,567) and threes for the rest (1,234,567).
fn grouped(digits: &str, size: usize) -> String {
    let (mut head, last) = digits.split_at(digits.len().saturating_sub(3));
    let mut parts = vec![last];
    while !head.is_empty() {
        let (rest, part) = head.split_at(head.len().saturating_sub(size));
        parts.insert(0, part);
        head = rest;
    }
    parts.join(",")
}

/// An amount the way people write it, without decimals when whole: "₹12,34,567", "$1,234.50", "AED 99".
pub fn money(amount: f64, currency: &str) -> String {
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let minor = (amount.abs() * 100.0).round() as u64;
    let minus = if amount < 0.0 && minor > 0 { "-" } else { "" };
    let whole = grouped(
        &(minor / 100).to_string(),
        if currency == "INR" { 2 } else { 3 },
    );
    let sign = sign_of(currency);
    match minor % 100 {
        0 => format!("{minus}{sign}{whole}"),
        rest => format!("{minus}{sign}{whole}.{rest:02}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rupees_use_indian_grouping() {
        for (amount, text) in [
            (0.0, "₹0"),
            (999.0, "₹999"),
            (1000.0, "₹1,000"),
            (123_456.0, "₹1,23,456"),
            (1_234_567.5, "₹12,34,567.50"),
            (10_000_000.0, "₹1,00,00,000"),
            (-1500.25, "-₹1,500.25"),
            (-0.001, "₹0"),
            (0.005, "₹0.01"),
        ] {
            assert_eq!(money(amount, "INR"), text);
        }
    }

    #[test]
    fn other_currencies_use_thousands_and_their_own_sign() {
        assert_eq!(money(1_234_567.5, "USD"), "$1,234,567.50");
        assert_eq!(money(-99.0, "EUR"), "-€99");
        assert_eq!(money(1000.0, "GBP"), "£1,000");
        assert_eq!(money(12_000.0, "JPY"), "¥12,000");
        assert_eq!(money(2500.0, "AED"), "AED 2,500");
    }
}
