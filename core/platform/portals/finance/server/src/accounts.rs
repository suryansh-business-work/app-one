//! Bank accounts by the way they are paid. Each country writes its accounts its own way: an IBAN carries its own
//! check, India has the IFSC, Britain the sort code, the United States the routing number, and everywhere else a bank
//! is found by its SWIFT code (BIC). The record keeps that second number in `ifsc`, whatever it is called.

use portal_engine::values::FieldErrors;
use regex::Regex;
use std::sync::LazyLock;

fn pattern(p: &str) -> Regex {
    Regex::new(p).expect("account pattern")
}

static UPI_ID: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9.-]{2,64}$"));
static IFSC: LazyLock<Regex> = LazyLock::new(|| pattern(r"^[A-Z]{4}0[A-Z0-9]{6}$"));
static BIC: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$"));

/// Every way money can be sent, as the `method` fields name them.
pub const METHODS: [&str; 7] = ["upi", "imps", "neft", "iban", "uk-bank", "us-bank", "swift"];
/// What the record keeps of a full number.
const MASK: &str = "••••";

/// Letters and digits only, in capitals: how an account is compared, checked and kept.
pub fn plain(raw: &str) -> String {
    raw.chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .collect::<String>()
        .to_uppercase()
}

/// A full account number, not the masked one a record keeps.
pub fn is_full(number: &str) -> bool {
    let n = plain(number);
    !n.starts_with(MASK) && n.len() >= 5 && n.bytes().all(|b| b.is_ascii_alphanumeric())
}

fn digits(s: &str, sizes: std::ops::RangeInclusive<usize>) -> bool {
    sizes.contains(&s.len()) && s.bytes().all(|b| b.is_ascii_digit())
}

/// The length of an IBAN by its country; other countries may be 15 to 34 long.
const IBAN_LENGTHS: [(&str, usize); 30] = [
    ("AE", 23),
    ("AT", 20),
    ("BE", 16),
    ("BG", 22),
    ("CH", 21),
    ("CY", 28),
    ("CZ", 24),
    ("DE", 22),
    ("DK", 18),
    ("EE", 20),
    ("ES", 24),
    ("FI", 18),
    ("FR", 27),
    ("GB", 22),
    ("GR", 27),
    ("HR", 21),
    ("HU", 28),
    ("IE", 22),
    ("IT", 27),
    ("LT", 20),
    ("LU", 20),
    ("LV", 21),
    ("NL", 18),
    ("NO", 15),
    ("PL", 28),
    ("PT", 25),
    ("RO", 24),
    ("SA", 24),
    ("SE", 24),
    ("SK", 24),
];

/// Is this an IBAN? Its first four characters moved to the end and letters read as 10 to 35, it leaves 1 when
/// divided by 97.
pub fn is_iban(n: &str) -> bool {
    let b = n.as_bytes();
    let shape = (15..=34).contains(&b.len())
        && b.iter().all(u8::is_ascii_alphanumeric)
        && b[..2].iter().all(u8::is_ascii_uppercase)
        && b[2..4].iter().all(u8::is_ascii_digit);
    let long = IBAN_LENGTHS.iter().find(|(c, _)| n.starts_with(c));
    if !shape || long.is_some_and(|(_, l)| *l != b.len()) {
        return false;
    }
    let rest = b[4..].iter().chain(&b[..4]).fold(0_u32, |rest, c| {
        let v = char::from(*c).to_digit(36).unwrap_or(0);
        (rest * if v > 9 { 100 } else { 10 } + v) % 97
    });
    rest == 1
}

/// Is this a routing number? Its nine digits weighted 3, 7, 1 add up to a multiple of ten.
pub fn is_routing(n: &str) -> bool {
    digits(n, 9..=9)
        && n.chars()
            .filter_map(|c| c.to_digit(10))
            .zip([3, 7, 1].into_iter().cycle())
            .map(|(d, w)| d * w)
            .sum::<u32>()
            % 10
            == 0
}

/// Where money goes to, as typed in.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Account {
    pub method: String,
    pub holder: String,
    pub number: String,
    /// The bank's code: IFSC, BIC, sort code or routing number.
    pub ifsc: String,
    pub upi: String,
}

fn number_problem(method: &str, n: &str) -> Option<&'static str> {
    let (ok, why) = match method {
        "iban" => (is_iban(n), "Check the IBAN: it does not add up."),
        "uk-bank" => (digits(n, 8..=8), "A UK account number is 8 digits."),
        "us-bank" => (digits(n, 5..=17), "A US account number is 5 to 17 digits."),
        "swift" => (
            (5..=34).contains(&n.len()) && n.bytes().all(|b| b.is_ascii_alphanumeric()),
            "An account number is 5 to 34 letters and digits.",
        ),
        _ => (digits(n, 6..=18), "An account number is 6 to 18 digits."),
    };
    (!ok).then_some(why)
}

fn code_problem(method: &str, c: &str) -> Option<&'static str> {
    let (ok, why) = match method {
        "iban" => (
            c.is_empty() || BIC.is_match(c),
            "A BIC is 8 or 11 characters, like DEUTDEFF. Leave it empty if you do not have it.",
        ),
        "uk-bank" => (digits(c, 6..=6), "A sort code is 6 digits."),
        "us-bank" => (
            is_routing(c),
            "Check the routing number: 9 digits that add up.",
        ),
        "swift" => (
            BIC.is_match(c),
            "A SWIFT code is 8 or 11 characters, like DEUTDEFF.",
        ),
        _ => (IFSC.is_match(c), "Enter a valid IFSC (HDFC0001234)."),
    };
    (!ok).then_some(why)
}

/// An account in the one way it is kept: numbers without spaces or dashes, in capitals, and only the fields its
/// method has.
pub fn tidy(a: &Account) -> Account {
    let method = a.method.trim().to_lowercase();
    if method == "upi" {
        return Account {
            method,
            upi: a.upi.trim().to_owned(),
            ..Account::default()
        };
    }
    Account {
        method,
        holder: a.holder.trim().to_owned(),
        number: plain(&a.number),
        ifsc: plain(&a.ifsc),
        upi: String::new(),
    }
}

/// What is wrong with a (tidy) account, by field.
pub fn problems(a: &Account) -> FieldErrors {
    let mut e = FieldErrors::new();
    let mut say = |key: &str, why: &str| {
        e.insert(key.to_owned(), why.to_owned());
    };
    if a.method == "upi" {
        if !UPI_ID.is_match(&a.upi) {
            say("upiId", "Enter a valid UPI ID (name@bank).");
        }
        return e;
    }
    if !METHODS.contains(&a.method.as_str()) {
        say("method", "Choose how the money is sent.");
        return e;
    }
    if a.holder.is_empty() {
        say("accountHolder", "Enter the name on the account.");
    } else if a.holder.chars().count() > 120 {
        say("accountHolder", "At most 120 characters.");
    }
    if let Some(why) = number_problem(&a.method, &a.number) {
        say("accountNumber", why);
    }
    if let Some(why) = code_problem(&a.method, &a.ifsc) {
        say("ifsc", why);
    }
    e
}

/// Titles and fillers that say nothing about whose account it is.
const NOISE: [&str; 14] = [
    "mr", "mrs", "ms", "miss", "dr", "shri", "smt", "the", "and", "ltd", "limited", "pvt",
    "private", "llp",
];

fn words(name: &str) -> Vec<String> {
    let mut all: Vec<String> = name
        .to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty() && !NOISE.contains(w))
        .map(str::to_owned)
        .collect();
    all.sort();
    all.dedup();
    all
}

/// Two words of a name that may be the same: equal, or one the initial of the other.
fn akin(a: &str, b: &str) -> bool {
    a == b || (a.len().min(b.len()) == 1 && a.chars().next() == b.chars().next())
}

/// How far the name the bank holds is the payee's, from 0 to 100: word by word, in any order, initials counting.
pub fn name_match(ours: &str, banks: &str) -> u32 {
    let (a, b) = (words(ours), words(banks));
    let longest = a.len().max(b.len());
    if a.is_empty() || b.is_empty() {
        return 0;
    }
    let hits = a.iter().filter(|w| b.iter().any(|x| akin(w, x))).count();
    u32::try_from(hits.min(b.len()) * 100 / longest).unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn account(method: &str, number: &str, code: &str) -> Account {
        tidy(&Account {
            method: method.into(),
            holder: "Asha Rao".into(),
            number: number.into(),
            ifsc: code.into(),
            upi: String::new(),
        })
    }

    #[test]
    fn each_country_writes_its_accounts_its_own_way() {
        for (method, number, code) in [
            ("imps", "1234 5678 9012", "hdfc0001234"),
            ("iban", "GB29 NWBK 6016 1331 9268 19", ""),
            ("iban", "DE89370400440532013000", "deutdeff"),
            ("uk-bank", "31926819", "60-16-13"),
            ("us-bank", "000123456789", "021000021"),
            ("swift", "AB-123456", "DEUTDEFF500"),
        ] {
            let found = problems(&account(method, number, code));
            assert!(found.is_empty(), "{method}: {found:?}");
        }
        for (method, number, code, field) in [
            ("neft", "12345", "HDFC0001234", "accountNumber"),
            ("imps", "123456789", "021000021", "ifsc"),
            ("iban", "GB29NWBK60161331926818", "", "accountNumber"),
            ("iban", "DE8937040044053201300", "", "accountNumber"),
            ("iban", "ZZ1", "", "accountNumber"),
            ("iban", "DE89370400440532013000", "XX", "ifsc"),
            ("uk-bank", "3192681", "601613", "accountNumber"),
            ("uk-bank", "31926819", "6016", "ifsc"),
            ("us-bank", "1234", "021000021", "accountNumber"),
            ("us-bank", "123456789", "021000022", "ifsc"),
            ("swift", "12", "DEUTDEFF", "accountNumber"),
            ("swift", "123456", "", "ifsc"),
            ("cheque", "123456", "", "method"),
        ] {
            let found = problems(&account(method, number, code));
            assert_eq!(
                found.keys().collect::<Vec<_>>(),
                [field],
                "{method} {number}"
            );
        }
    }

    #[test]
    fn upi_needs_only_its_id() {
        let upi = |id: &str| {
            tidy(&Account {
                method: " UPI ".into(),
                number: "123456".into(),
                upi: id.into(),
                ..Account::default()
            })
        };
        assert!(problems(&upi("asha@okaxis")).is_empty());
        assert_eq!(upi("asha@okaxis").number, "");
        assert!(problems(&upi("asha")).contains_key("upiId"));
    }

    #[test]
    fn a_name_is_needed_and_not_endless() {
        let mut a = account("iban", "DE89370400440532013000", "");
        a.holder = String::new();
        assert_eq!(
            problems(&a)["accountHolder"],
            "Enter the name on the account."
        );
        a.holder = "a".repeat(121);
        assert_eq!(problems(&a)["accountHolder"], "At most 120 characters.");
    }

    #[test]
    fn masked_numbers_are_not_full_ones() {
        assert!(is_full("GB29 NWBK 6016 1331 9268 19"));
        assert!(is_full("123456"));
        assert!(!is_full("•••• 9012") && !is_full("") && !is_full("12"));
    }

    #[test]
    fn names_match_word_by_word() {
        for (ours, banks, match_) in [
            ("Asha Rao", "RAO ASHA", 100),
            ("Asha Rao", "Mrs. A Rao", 100),
            ("Studio Nine", "STUDIO NINE PRIVATE LIMITED", 100),
            ("Asha Rao", "Asha Menon", 50),
            ("Asha", "Ravi Kumar", 0),
            ("", "Ravi", 0),
        ] {
            assert_eq!(name_match(ours, banks), match_, "{ours} / {banks}");
        }
    }
}
