//! What must not be kept: passwords, keys, sign-in tokens, email addresses inside web addresses and card numbers. They
//! are struck out on the server before a log is stored, whoever sent it, by the name a value stands under and by how
//! the value itself looks. Text stays readable: only the secret part of a line goes.

use serde_json::{Map, Value, json};

pub const STRUCK: &str = "[hidden]";
/// Parts of a name that say its value is a secret.
const SECRET: [&str; 14] = [
    "password",
    "passwd",
    "secret",
    "token",
    "authorization",
    "cookie",
    "apikey",
    "otp",
    "cvv",
    "cardnumber",
    "accountnumber",
    "privatekey",
    "credential",
    "signature",
];
/// How the keys of well-known services, and DashApp's own, begin.
const PREFIXES: [&str; 22] = [
    "sk_",
    "sk-",
    "pk_live",
    "rk_",
    "whsec_",
    "ghp_",
    "gho_",
    "ghs_",
    "ghu_",
    "github_pat_",
    "glpat-",
    "npm_",
    "xoxa-",
    "xoxb-",
    "xoxp-",
    "AKIA",
    "AIza",
    "ya29.",
    "dlk_",
    "dtk_",
    "dtt_",
    "dash_pat_",
];
/// The text fields of a log that people write into.
const FIELDS: [&str; 6] = [
    "summary",
    "page",
    "component",
    "errorName",
    "message",
    "stack",
];

fn plain(name: &str) -> String {
    name.chars()
        .filter(char::is_ascii_alphanumeric)
        .collect::<String>()
        .to_lowercase()
}

/// Is the value under this name a secret? `apiKey`, `api_key` and `API-KEY` are the same name.
fn secret(name: &str) -> bool {
    let plain = plain(name);
    SECRET.iter().any(|s| plain.contains(s))
}

/// Long enough and mixed enough to be a key, where a key is expected.
fn dense(word: &str) -> bool {
    word.len() >= 16 || (word.len() >= 4 && word.bytes().any(|b| b.is_ascii_digit()))
}

/// Does this word look like a key, wherever it stands?
fn key_like(word: &str) -> bool {
    let signed = word.starts_with("eyJ") && word.matches('.').count() >= 2;
    signed || (word.len() >= 16 && PREFIXES.iter().any(|p| word.starts_with(p)))
}

/// `asha@acme.com`, but not `react@19.2.0` and not `@mui/material`.
fn email_like(word: &str) -> bool {
    let word = word.replace("%40", "@");
    let Some((name, host)) = word.split_once('@') else {
        return false;
    };
    let end = host.rsplit_once('.').map_or("", |(_, end)| end);
    !name.is_empty() && end.len() >= 2 && end.bytes().all(|b| b.is_ascii_alphabetic())
}

/// The `name=value` parts of a query without their secrets.
fn query(text: &str) -> String {
    let parts: Vec<String> = text
        .split('&')
        .map(|part| match part.split_once('=') {
            Some((name, value)) if secret(name) || email_like(value) || key_like(value) => {
                format!("{name}={STRUCK}")
            }
            _ if email_like(part) => STRUCK.to_owned(),
            _ => part.to_owned(),
        })
        .collect();
    parts.join("&")
}

/// A web address without a sign-in, emails or secrets in it.
pub fn url(text: &str) -> String {
    let (scheme, rest) = match text.split_once("://") {
        Some((scheme, rest)) => (format!("{scheme}://"), rest),
        None => (String::new(), text),
    };
    let cut = rest.find(['?', '#']).unwrap_or(rest.len());
    let (path, tail) = rest.split_at(cut);
    let mut parts: Vec<String> = path.split('/').map(str::to_owned).collect();
    for (i, part) in parts.iter_mut().enumerate() {
        if i == 0 && !scheme.is_empty() {
            if let Some((_, host)) = part.rsplit_once('@') {
                *part = format!("{STRUCK}@{host}");
            }
        } else if email_like(part) || key_like(part) {
            STRUCK.clone_into(part);
        }
    }
    let mut out = format!("{scheme}{}", parts.join("/"));
    // "?a=1#b=2" is two queries, each behind its own mark.
    for piece in tail.split_inclusive(['?', '#']) {
        let mark = piece.ends_with(['?', '#']);
        let body = if mark {
            &piece[..piece.len() - 1]
        } else {
            piece
        };
        out.push_str(&query(body));
        out.push_str(&piece[body.len()..]);
    }
    out
}

/// Ends a word. An equals sign and a colon stay inside, they join a name to its value.
fn edge(c: char) -> bool {
    c.is_whitespace() || "\"'`<>(){}[],;".contains(c)
}

/// What the words before this one say about it.
#[derive(Default)]
struct Reader {
    /// The word before, when it names a secret and its value is still to come.
    name: Option<String>,
    /// A sign stood between that name and this word.
    joined: bool,
    /// "Bearer" or "Basic" stood before.
    sign_in: bool,
}

impl Reader {
    /// Is `value` the secret of `name`? "password: …" always, "token: …" only when it looks like one, so that
    /// "unexpected token: }" stays readable.
    fn hides(name: &str, equals: bool, value: &str) -> bool {
        !value.is_empty() && (equals || plain(name).contains("passw") || dense(value))
    }

    fn word(&mut self, word: &str) -> String {
        let before = std::mem::take(self);
        if word.contains("://") || word.starts_with('/') {
            return url(word);
        }
        if key_like(word) || (before.sign_in && dense(word)) {
            return STRUCK.to_owned();
        }
        if let Some(name) = before.name {
            let sign = word.starts_with([':', '=']);
            let value = word.trim_start_matches([':', '=']);
            if sign && value.is_empty() {
                (self.name, self.joined) = (Some(name), true);
                return word.to_owned();
            }
            if (sign || before.joined) && Self::hides(&name, word.starts_with('='), value) {
                return format!("{}{STRUCK}", &word[..word.len() - value.len()]);
            }
        }
        self.sign_in = ["bearer", "basic"].contains(&word.to_lowercase().as_str());
        let Some(at) = word.find([':', '=']) else {
            self.name = secret(word).then(|| word.to_owned());
            return word.to_owned();
        };
        let (name, value) = (&word[..at], &word[at + 1..]);
        if !secret(name) {
            return word.to_owned();
        }
        if Self::hides(name, word[at..].starts_with('='), value) {
            return format!("{}{STRUCK}", &word[..=at]);
        }
        if value.is_empty() {
            (self.name, self.joined) = (Some(name.to_owned()), true);
        }
        word.to_owned()
    }
}

/// Is this run of digits a card number? 14 to 19 digits that begin like a card and add up (Luhn).
fn card(digits: &[u32]) -> bool {
    if !(14..=19).contains(&digits.len()) || !(2..=6).contains(&digits[0]) {
        return false;
    }
    let sum: u32 = digits
        .iter()
        .rev()
        .enumerate()
        .map(|(i, d)| {
            if i % 2 == 0 {
                *d
            } else {
                d * 2 - 9 * u32::from(*d > 4)
            }
        })
        .sum();
    sum.is_multiple_of(10)
}

/// Strikes out card numbers, written together or in groups with spaces or dashes.
fn cards(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len());
    let mut i = 0;
    while i < chars.len() {
        let inside = i > 0 && (chars[i - 1].is_alphanumeric() || chars[i - 1] == '.');
        if !chars[i].is_ascii_digit() || inside {
            out.push(chars[i]);
            i += 1;
            continue;
        }
        let (mut digits, mut end) = (Vec::new(), i);
        let mut at = i;
        while at < chars.len() {
            if let Some(d) = chars[at].to_digit(10) {
                digits.push(d);
                end = at + 1;
            } else if !matches!(chars[at], ' ' | '-') || end != at {
                break;
            }
            at += 1;
        }
        if card(&digits) {
            out.push_str(STRUCK);
        } else {
            out.extend(&chars[i..end]);
        }
        i = end;
    }
    out
}

/// A whole private key: everything from its first line to its last.
fn private_keys(text: &str) -> String {
    let (mut out, mut rest) = (String::new(), text);
    while let Some(start) = rest.find("-----BEGIN ") {
        out.push_str(&rest[..start]);
        let block = &rest[start..];
        let end = block
            .find("-----END ")
            .and_then(|e| Some(e + 9 + block[e + 9..].find("-----")? + 5))
            .unwrap_or(block.len());
        out.push_str(if block[..end].contains("PRIVATE KEY") {
            STRUCK
        } else {
            &block[..end]
        });
        rest = &block[end..];
    }
    out + rest
}

/// Text without the secrets in it.
pub fn text(text: &str) -> String {
    let whole = private_keys(text);
    let mut out = String::with_capacity(whole.len());
    let mut reader = Reader::default();
    let mut rest = whole.as_str();
    while !rest.is_empty() {
        let space = rest.find(|c| !edge(c)).unwrap_or(rest.len());
        out.push_str(&rest[..space]);
        rest = &rest[space..];
        let word = rest.find(edge).unwrap_or(rest.len());
        if word > 0 {
            out.push_str(&reader.word(&rest[..word]));
            rest = &rest[word..];
        }
    }
    cards(&out)
}

/// Strikes out secrets in structured data, however deep they sit.
pub fn strike(v: &mut Value) {
    match v {
        Value::Object(map) => {
            for (name, inner) in map.iter_mut() {
                if secret(name) && !inner.is_null() {
                    *inner = json!(STRUCK);
                } else {
                    strike(inner);
                }
            }
        }
        Value::Array(list) => list.iter_mut().for_each(strike),
        Value::String(s) => *s = text(s),
        Value::Number(n) if cards(&n.to_string()) == STRUCK => *v = json!(STRUCK),
        _ => {}
    }
}

/// A log as somebody sent it, without its secrets: its text, its web address and its structured data, which may come as
/// an object or as its text and leaves as text.
pub fn log(raw: &mut Map<String, Value>) {
    for key in FIELDS {
        if let Some(Value::String(s)) = raw.get_mut(key) {
            *s = text(s);
        }
    }
    if let Some(Value::String(s)) = raw.get_mut("url") {
        *s = url(s.trim());
    }
    if let Some(mut data) = raw.remove("data").filter(|d| !d.is_null()) {
        let read = data.as_str().and_then(|s| serde_json::from_str(s).ok());
        data = read.unwrap_or(data);
        strike(&mut data);
        let said = data.as_str().map(str::to_owned);
        raw.insert(
            "data".into(),
            json!(said.unwrap_or_else(|| data.to_string())),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secrets_are_struck_out_wherever_they_sit() {
        let mut v = json!({ "user": { "API_Key": "k", "name": "Asha" }, "list": [{ "accessToken": 5 }], "password": null,
            "card": 4_111_111_111_111_111_u64, "n": 12, "at": "/x?otp=12" });
        strike(&mut v);
        let hidden = json!({ "user": { "API_Key": STRUCK, "name": "Asha" }, "list": [{ "accessToken": STRUCK }], "password": null,
            "card": STRUCK, "n": 12, "at": "/x?otp=[hidden]" });
        assert_eq!(v, hidden);
    }

    #[test]
    fn web_addresses_lose_sign_ins_emails_and_secrets() {
        for (given, kept) in [
            (
                "https://a.co/x?token=1&page=2&flag",
                "https://a.co/x?token=[hidden]&page=2&flag",
            ),
            ("https://a.co/x", "https://a.co/x"),
            ("https://asha:pw@a.co/x", "https://[hidden]@a.co/x"),
            (
                "https://a.co/u/asha@acme.com/edit",
                "https://a.co/u/[hidden]/edit",
            ),
            (
                "https://a.co/?to=asha%40acme.com&asha@acme.com",
                "https://a.co/?to=[hidden]&[hidden]",
            ),
            (
                "https://a.co/cb#access_token=abc&state=1",
                "https://a.co/cb#access_token=[hidden]&state=1",
            ),
            (
                "https://cdn.co/react@19.2.0/index.js",
                "https://cdn.co/react@19.2.0/index.js",
            ),
            (
                "/assets/@mui/material.js?v=3",
                "/assets/@mui/material.js?v=3",
            ),
            (
                "https://a.co/reset/dlk_abcdefghijklmnop",
                "https://a.co/reset/[hidden]",
            ),
        ] {
            assert_eq!(url(given), kept);
        }
    }

    #[test]
    fn text_keeps_its_words_and_loses_its_secrets() {
        for (given, kept) in [
            (
                "Login failed: password=hunter2, user asha",
                "Login failed: password=[hidden], user asha",
            ),
            ("password: hunter", "password: [hidden]"),
            (
                "{\"password\":\"open\",\"a\":1}",
                "{\"password\":\"[hidden]\",\"a\":1}",
            ),
            ("token = abc", "token = abc"),
            ("token=abc", "token=[hidden]"),
            ("access_token: 8f2k9d", "access_token: [hidden]"),
            ("Unexpected token: }", "Unexpected token: }"),
            (
                "Unexpected token < in JSON at position 0",
                "Unexpected token < in JSON at position 0",
            ),
            (
                "The token 12345678 was refused",
                "The token 12345678 was refused",
            ),
            (
                "Authorization: Bearer abc123def456",
                "Authorization: Bearer [hidden]",
            ),
            ("Basic understanding", "Basic understanding"),
            ("got eyJhbGciOi.eyJzdWIi.c2ln back", "got [hidden] back"),
            ("key ghp_0123456789abcdef", "key [hidden]"),
            (
                "GET https://a.co/x?otp=123 failed",
                "GET https://a.co/x?otp=[hidden] failed",
            ),
            ("card 4111 1111 1111 1111 refused", "card [hidden] refused"),
            ("card 4111-1111-1111-1112", "card 4111-1111-1111-1112"),
            ("paid 5500005555555559.", "paid [hidden]."),
            ("took 0.4111111111111111 ms", "took 0.4111111111111111 ms"),
            (
                "at 1734567890123456, row 12 - 3",
                "at 1734567890123456, row 12 - 3",
            ),
            ("", ""),
            ("Zoë  said \"hi\"", "Zoë  said \"hi\""),
        ] {
            assert_eq!(text(given), kept);
        }
    }

    #[test]
    fn a_private_key_goes_as_a_whole() {
        let key = "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----";
        assert_eq!(text(&format!("read {key} ok")), "read [hidden] ok");
        assert_eq!(
            text("cut -----BEGIN RSA PRIVATE KEY-----\nabc"),
            "cut [hidden]"
        );
        let open = "-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----";
        assert_eq!(text(open), open);
    }

    #[test]
    fn every_text_of_a_log_is_looked_at() {
        let raw = json!({ "message": "otp=123456", "stack": "at /x?token=a", "url": " https://a.co/?otp=1 ", "data": "{\"otp\":\"1\",\"n\":[1]}",
            "app": "shop", "page": 5 });
        let mut raw = raw.as_object().unwrap().clone();
        log(&mut raw);
        assert_eq!(raw["message"], "otp=[hidden]");
        assert_eq!(raw["stack"], "at /x?token=[hidden]");
        assert_eq!(raw["url"], "https://a.co/?otp=[hidden]");
        assert_eq!(raw["data"], "{\"otp\":\"[hidden]\",\"n\":[1]}");
        assert_eq!((&raw["app"], &raw["page"]), (&json!("shop"), &json!(5)));
        let mut none = json!({ "data": null }).as_object().unwrap().clone();
        log(&mut none);
        assert!(none.is_empty());
        let mut words = json!({ "data": "secret=abc" }).as_object().unwrap().clone();
        log(&mut words);
        assert_eq!(words["data"], "secret=[hidden]");
    }
}
