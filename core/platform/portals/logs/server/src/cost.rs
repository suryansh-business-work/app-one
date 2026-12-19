//! What a message cost: the organization's own prices by channel and country (Settings), written on the log when the
//! message goes out. It stays as it was then: a later price is for later messages.

use crate::find::MESSAGES;
use crate::settings;
use portal_engine::error::ApiResult;
use portal_engine::extension::{Draft, WriteKind};
use portal_engine::mcp::schemars;
use portal_engine::records::Records;
use portal_engine::values::FieldErrors;
use serde::{Deserialize, Serialize};
use serde_json::json;

const CHANNELS: [&str; 4] = ["email", "sms", "otp", "whatsapp"];
/// A message in one of these states left the provider, so it is charged.
const CHARGED: [&str; 4] = ["sent", "delivered", "read", "bounced"];
const MOST: f64 = 10_000.0;
const MAX_PRICES: usize = 200;

/// The price of one message.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, schemars::JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MessagePrice {
    /// email, sms, otp or whatsapp.
    pub channel: String,
    /// The calling code it is for, like 44. Empty for every country without a price of its own.
    #[serde(default)]
    pub country_code: String,
    /// In the currency of the organization.
    pub price: f64,
}

/// What is wrong with the prices, at `messagePrices.<row>.<field>`.
pub fn check(prices: &[MessagePrice], wrong: &mut FieldErrors) {
    if prices.len() > MAX_PRICES {
        wrong.insert(
            "messagePrices".into(),
            format!("At most {MAX_PRICES} prices."),
        );
    }
    for (i, p) in prices.iter().enumerate() {
        let mut say = |field: &str, why: &str| {
            wrong.insert(format!("messagePrices.{i}.{field}"), why.into());
        };
        let code = p.country_code.as_str();
        if !CHANNELS.contains(&p.channel.as_str()) {
            say("channel", "Choose a channel.");
        }
        if code.len() > 6 || !code.chars().all(|c| c.is_ascii_digit()) {
            say(
                "countryCode",
                "Only the digits of the calling code, like 44.",
            );
        } else if p.channel == "email" && !code.is_empty() {
            say("countryCode", "An email has no country. Leave it empty.");
        } else if prices[..i]
            .iter()
            .any(|o| (&o.channel, &o.country_code) == (&p.channel, &p.country_code))
        {
            say("countryCode", "There is a price for this already.");
        }
        if !(0.0..=MOST).contains(&p.price) {
            say("price", "Use 0 to 10000.");
        }
    }
}

/// The price of one message to `recipient`: the longest calling code that fits wins. A number without its calling
/// code (no +) only has the price of every country.
fn price_of(prices: &[MessagePrice], channel: &str, recipient: &str) -> Option<f64> {
    let number: String = match recipient.trim().strip_prefix('+') {
        Some(rest) => rest.chars().filter(char::is_ascii_digit).collect(),
        None => String::new(),
    };
    prices
        .iter()
        .filter(|p| p.channel == channel && number.starts_with(&p.country_code))
        .max_by_key(|p| p.country_code.len())
        .map(|p| p.price)
}

/// Writes the cost on a message log that goes out. WhatsApp charges only what arrives: one that failed costs nothing.
pub async fn before_write(records: &Records, draft: &mut Draft) -> ApiResult<()> {
    if draft.module != MESSAGES || !matches!(draft.kind, WriteKind::Create | WriteKind::Update) {
        return Ok(());
    }
    let known = draft.values.get("cost").is_some_and(|c| !c.is_null());
    let status = draft.text("status");
    let cost = if known && status == "failed" && draft.text("channel") == "whatsapp" {
        Some(0.0)
    } else if !known && CHARGED.contains(&status) {
        let prices = settings::read(records, &draft.org).await?.message_prices;
        price_of(&prices, draft.text("channel"), draft.text("recipient"))
    } else {
        None
    };
    if let Some(cost) = cost {
        draft.values.insert("cost".into(), json!(cost));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn price(channel: &str, code: &str, price: f64) -> MessagePrice {
        MessagePrice {
            channel: channel.into(),
            country_code: code.into(),
            price,
        }
    }

    #[test]
    fn the_longest_calling_code_wins() {
        let all = [
            price("sms", "", 0.5),
            price("sms", "1", 0.4),
            price("sms", "1868", 0.9),
            price("email", "", 0.001),
        ];
        let sms = |to| price_of(&all, "sms", to);
        assert_eq!(sms("+1 868 555 0100"), Some(0.9));
        assert_eq!(sms("+1 (212) 555-0100"), Some(0.4));
        assert_eq!(sms("+44 20 7946 0000"), Some(0.5));
        assert_eq!(sms("186 8555 0100"), Some(0.5), "no calling code");
        assert_eq!(price_of(&all, "email", "a@b.co"), Some(0.001));
        assert_eq!(price_of(&all, "whatsapp", "+1 212 555 0100"), None);
        assert_eq!(price_of(&all[1..3], "sms", "+44 20 7946 0000"), None);
    }

    #[test]
    fn prices_are_checked_at_their_row() {
        let mut wrong = FieldErrors::new();
        check(
            &[price("sms", "44", 1.0), price("sms", "", 0.0)],
            &mut wrong,
        );
        assert!(wrong.is_empty(), "{wrong:?}");
        check(
            &[
                price("fax", "", 1.0),
                price("sms", "+44", 1.0),
                price("email", "44", 1.0),
                price("otp", "", -1.0),
                price("otp", "", 2.0),
            ],
            &mut wrong,
        );
        let keys: Vec<&String> = wrong.keys().collect();
        assert_eq!(
            keys,
            [
                "messagePrices.0.channel",
                "messagePrices.1.countryCode",
                "messagePrices.2.countryCode",
                "messagePrices.3.price",
                "messagePrices.4.countryCode"
            ]
        );
        let mut many = FieldErrors::new();
        let codes: Vec<MessagePrice> = (0..201)
            .map(|i| price("sms", &i.to_string(), 1.0))
            .collect();
        check(&codes, &mut many);
        assert!(many.contains_key("messagePrices"));
    }
}
