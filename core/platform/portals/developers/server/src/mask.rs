//! What a log may show of a request or an answer: passwords, tokens and keys are struck out, email addresses and phone
//! numbers keep only enough to recognise them. Done before anything is stored, so the log never holds the real ones.

use crate::common::short;
use serde_json::{Value, json};

const HIDDEN: &str = "[hidden]";
/// The most characters of a body that a log keeps.
pub const MAX: usize = 4000;
/// Parts of a name that say its value is a secret.
const SECRET: [&str; 12] = [
    "password",
    "passwd",
    "secret",
    "token",
    "authorization",
    "cookie",
    "apikey",
    "signature",
    "cvv",
    "cardnumber",
    "accountnumber",
    "privatekey",
];
/// Parts of a name that say its value is a phone number.
const PHONE: [&str; 4] = ["phone", "mobile", "whatsapp", "telephone"];
/// How keys and secrets start.
const MARKS: [&str; 7] = ["dk_", "dlk_", "whsec_", "sk_", "rk_", "xox", "eyJ"];

fn plain(name: &str) -> String {
    name.chars()
        .filter(char::is_ascii_alphanumeric)
        .collect::<String>()
        .to_lowercase()
}

fn last_four(digits: &str) -> String {
    let tail = digits.len().saturating_sub(4);
    format!("•••• {}", &digits[tail..])
}

fn digits(s: &str) -> String {
    s.chars().filter(char::is_ascii_digit).collect()
}

fn word(w: &str) -> String {
    if let Some((name, domain)) = w.split_once('@')
        && !name.is_empty()
        && domain.contains('.')
    {
        let first: String = name.chars().take(1).collect();
        return format!("{first}•••@{domain}");
    }
    if w.len() > 8 && MARKS.iter().any(|m| w.starts_with(m)) {
        return HIDDEN.into();
    }
    if (10..=12).contains(&w.len()) && w.bytes().all(|b| b.is_ascii_digit()) {
        return last_four(w);
    }
    w.to_owned()
}

/// Masks the contact details and keys inside a text.
pub fn text(s: &str) -> String {
    let chars: Vec<char> = s.chars().collect();
    let mut out = String::with_capacity(s.len());
    let mut i = 0;
    while i < chars.len() {
        let start = i;
        if chars[i] == '+' && chars.get(i + 1).is_some_and(char::is_ascii_digit) {
            let mut end = i + 1;
            while end < chars.len() && (chars[end].is_ascii_digit() || " -()".contains(chars[end]))
            {
                end += 1;
            }
            while !chars[end - 1].is_ascii_digit() {
                end -= 1;
            }
            let number = digits(&chars[i..end].iter().collect::<String>());
            if (8..=15).contains(&number.len()) {
                out.push_str(&last_four(&number));
                i = end;
                continue;
            }
        }
        while i < chars.len() && (chars[i].is_alphanumeric() || "._%+-@".contains(chars[i])) {
            i += 1;
        }
        if i == start {
            out.push(chars[i]);
            i += 1;
        } else {
            out.push_str(&word(&chars[start..i].iter().collect::<String>()));
        }
    }
    out
}

/// Masks a JSON value, however deep things sit.
pub fn value(v: &mut Value) {
    match v {
        Value::Object(map) => {
            for (name, inner) in map.iter_mut() {
                let name = plain(name);
                if inner.is_null() {
                    continue;
                }
                let is = |parts: &[&str]| parts.iter().any(|p| name.contains(p));
                let number = match &*inner {
                    Value::String(s) => digits(s),
                    Value::Number(n) => n.to_string(),
                    _ => String::new(),
                };
                if (is(&SECRET) || name.starts_with("otp")) && !inner.is_boolean() {
                    *inner = json!(HIDDEN);
                } else if is(&PHONE) && number.len() >= 6 {
                    *inner = json!(last_four(&number));
                } else {
                    value(inner);
                }
            }
        }
        Value::Array(list) => list.iter_mut().for_each(value),
        Value::String(s) => *s = text(s),
        _ => {}
    }
}

/// A body as a log shows it: masked, easy to read, and cut when it is long.
pub fn body(v: &Value) -> String {
    let mut v = v.clone();
    value(&mut v);
    let text = match &v {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        other => serde_json::to_string_pretty(other).unwrap_or_default(),
    };
    short(&text, MAX)
}

/// A body that arrived as text: as JSON when it is JSON.
pub fn raw(s: &str) -> String {
    body(&serde_json::from_str(s).unwrap_or_else(|_| json!(s)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn contact_details_and_keys_in_a_text_are_masked() {
        assert_eq!(
            text("Mail olga@acme.com, or call +91 98765 43210."),
            "Mail o•••@acme.com, or call •••• 3210."
        );
        assert_eq!(text("id 9876543210"), "id •••• 3210");
        assert_eq!(text(&format!("key={}", "dk_live_0123456789")), "key=[hidden]");
        assert_eq!(text("whsec_abcdefgh!"), "[hidden]!");
        for same in [
            "2026-12-19T10:00:00Z",
            "order 12345, 5 + 3",
            "+1 is not a number",
            "a@b",
            "crm.deals.created",
        ] {
            assert_eq!(text(same), same);
        }
    }

    #[test]
    fn names_say_what_is_secret() {
        let shown = body(&json!({
            "api_key": "abc", "Authorization": "Bearer x", "ok": true, "token": null, "hasSecret": true,
            "people": [{ "mobile": "98765 43210", "phone": 9_876_543_210_i64, "email": "max@acme.com", "n": 12 }],
        }));
        for real in ["abc", "Bearer", "98765", "9876543210", "max@"] {
            assert!(!shown.contains(real), "{real}: {shown}");
        }
        let v: Value = serde_json::from_str(&shown).unwrap();
        assert_eq!(v["hasSecret"], true);
        assert_eq!(v["token"], Value::Null);
        assert_eq!(v["people"][0]["mobile"], "•••• 3210");
        assert_eq!(v["people"][0]["n"], 12);
    }

    #[test]
    fn bodies_are_cut_and_read_as_json_when_they_are() {
        assert_eq!(body(&Value::Null), "");
        assert_eq!(raw("plain olga@acme.com"), "plain o•••@acme.com");
        assert_eq!(
            raw("{\"secret\":\"x\"}"),
            "{\n  \"secret\": \"[hidden]\"\n}"
        );
        assert_eq!(body(&json!("y".repeat(9000))).chars().count(), MAX);
    }
}
