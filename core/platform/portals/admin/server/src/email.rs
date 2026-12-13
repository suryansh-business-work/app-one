//! Email validation: is an address well formed, does its domain take mail, does the mail server confirm the mailbox,
//! and is it a throwaway or a shared role address. Each check is kept as a record of `email-validations`; a re-run
//! adds a record that points back at the one it re-ran.
//!
//! The network half (MX lookup, SMTP conversation) sits behind [`Verifier`] so tests can answer for it.

use portal_engine::extension::BoxFuture;
use serde::Serialize;
use serde_json::{Map, Value, json};
use std::time::Duration;

/// RFC 5321's cap on a forward path: anything longer only bounces.
pub const MAX_EMAIL_LENGTH: usize = 254;

/// `local@domain.tld`: no spaces, one `@`, at least one dot after it and no empty labels.
pub fn is_email_address(value: &str) -> bool {
    if value.len() > MAX_EMAIL_LENGTH {
        return false;
    }
    let Some((local, domain)) = value.split_once('@') else {
        return false;
    };
    let bad = |c: char| c.is_whitespace() || c == '@';
    !local.is_empty()
        && !local.chars().any(bad)
        && domain.contains('.')
        && !domain.chars().any(bad)
        && domain.split('.').all(|l| !l.is_empty())
}

const ROLE_ACCOUNTS: &[&str] = &[
    "abuse",
    "accounts",
    "admin",
    "administrator",
    "billing",
    "careers",
    "contact",
    "enquiries",
    "enquiry",
    "feedback",
    "finance",
    "hello",
    "help",
    "hostmaster",
    "hr",
    "info",
    "jobs",
    "legal",
    "mail",
    "marketing",
    "media",
    "no-reply",
    "noreply",
    "office",
    "postmaster",
    "press",
    "privacy",
    "sales",
    "security",
    "service",
    "support",
    "team",
    "webmaster",
];

const DISPOSABLE: &[&str] = &[
    "10minutemail.com",
    "dispostable.com",
    "emailondeck.com",
    "fakeinbox.com",
    "getnada.com",
    "guerrillamail.com",
    "guerrillamail.net",
    "mailinator.com",
    "maildrop.cc",
    "mailnesia.com",
    "mintemail.com",
    "mohmal.com",
    "moakt.com",
    "sharklasers.com",
    "temp-mail.org",
    "tempail.com",
    "tempmail.com",
    "throwawaymail.com",
    "trashmail.com",
    "yopmail.com",
];

const COMMON_DOMAINS: &[&str] = &[
    "gmail.com",
    "yahoo.com",
    "yahoo.co.in",
    "hotmail.com",
    "outlook.com",
    "live.com",
    "icloud.com",
    "aol.com",
    "protonmail.com",
    "rediffmail.com",
    "zoho.com",
];

pub fn is_role_account(email: &str) -> bool {
    let local = email.split('@').next().unwrap_or("").to_lowercase();
    let base = local.split('+').next().unwrap_or("");
    ROLE_ACCOUNTS.contains(&base)
}

pub fn is_disposable(email: &str) -> bool {
    let domain = email.rsplit('@').next().unwrap_or("").to_lowercase();
    DISPOSABLE
        .iter()
        .any(|d| domain == *d || domain.ends_with(&format!(".{d}")))
}

fn distance(a: &str, b: &str) -> usize {
    let a: Vec<char> = a.chars().collect();
    let b: Vec<char> = b.chars().collect();
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.iter().enumerate() {
        let mut cur = vec![i + 1; b.len() + 1];
        for (j, cb) in b.iter().enumerate() {
            let cost = usize::from(ca != cb);
            cur[j + 1] = (prev[j] + cost).min(prev[j + 1] + 1).min(cur[j] + 1);
        }
        prev = cur;
    }
    prev[b.len()]
}

/// A likely intended address when the domain is one or two letters off a common one (`gmial.com` → `gmail.com`).
pub fn suggestion(email: &str) -> String {
    let Some((local, domain)) = email.rsplit_once('@') else {
        return String::new();
    };
    let domain = domain.to_lowercase();
    if COMMON_DOMAINS.contains(&domain.as_str()) {
        return String::new();
    }
    COMMON_DOMAINS
        .iter()
        .map(|d| (distance(&domain, d), *d))
        .filter(|(n, _)| (1..=2).contains(n))
        .min_by_key(|(n, _)| *n)
        .map(|(_, d)| format!("{local}@{d}"))
        .unwrap_or_default()
}

/// What the verifier found, as kept on every record.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Flags {
    pub valid_syntax: bool,
    pub accepts_mail: bool,
    pub smtp_connected: bool,
    pub deliverable: bool,
    pub catch_all: bool,
    pub full_inbox: bool,
    pub disabled: bool,
    pub disposable: bool,
    pub role_account: bool,
}

/// The verifier's four statuses. A reader is given three verdicts: unknown (the server would not say) is risky.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    Verified,
    Risky,
    Invalid,
    Unknown,
}

impl Status {
    pub const fn value(self) -> &'static str {
        match self {
            Self::Verified => "verified",
            Self::Risky => "risky",
            Self::Invalid => "invalid",
            Self::Unknown => "unknown",
        }
    }

    pub const fn verdict(self) -> &'static str {
        match self {
            Self::Verified => "valid",
            Self::Invalid => "invalid",
            Self::Risky | Self::Unknown => "risky",
        }
    }
}

/// The status from the flags: malformed or no mail server is invalid; a server that never answered is unknown; a
/// throwaway, role, catch-all or full mailbox is risky; a mailbox the server refused or disabled is invalid.
pub fn status_of(f: &Flags) -> Status {
    if !f.valid_syntax || !f.accepts_mail {
        Status::Invalid
    } else if !f.smtp_connected {
        Status::Unknown
    } else if f.disposable || f.role_account || f.catch_all || f.full_inbox {
        Status::Risky
    } else if !f.deliverable || f.disabled {
        Status::Invalid
    } else {
        Status::Verified
    }
}

/// Every test, in the order a reader is shown them: each later one leans on the ones above it.
pub const CHECK_KEYS: [&str; 9] = [
    "syntax",
    "mail-server",
    "smtp-connection",
    "mailbox-exists",
    "mailbox-enabled",
    "inbox-has-space",
    "not-catch-all",
    "not-disposable",
    "not-role-account",
];

/// Each test's outcome; None when it could not run because one it depends on failed (the stored `false` is then only
/// the absence of an answer).
pub fn checks_of(f: &Flags) -> Vec<(&'static str, Option<bool>)> {
    let syntax = f.valid_syntax;
    let server = syntax && f.accepts_mail;
    let smtp = server && f.smtp_connected;
    let when = |ran: bool, passed: bool| ran.then_some(passed);
    let outcomes = [
        Some(syntax),
        when(syntax, f.accepts_mail),
        when(server, f.smtp_connected),
        when(smtp, f.deliverable),
        when(smtp, !f.disabled),
        when(smtp, !f.full_inbox),
        when(smtp, !f.catch_all),
        when(syntax, !f.disposable),
        when(syntax, !f.role_account),
    ];
    CHECK_KEYS.into_iter().zip(outcomes).collect()
}

/// What the mail server said about one recipient.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Rcpt {
    Accepted,
    Rejected,
    FullInbox,
    Disabled,
}

/// What the SMTP conversation found; None when no server answered.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SmtpAnswer {
    pub mailbox: Rcpt,
    /// A made-up address at the same domain was accepted too: the domain takes everything.
    pub catch_all: bool,
}

/// The network half of a check.
pub trait Verifier: Send + Sync {
    /// The domain's mail servers, most preferred first; empty when it has none.
    fn mail_servers<'a>(&'a self, domain: &'a str) -> BoxFuture<'a, Vec<String>>;
    /// Ask `host` about `email`; None when it cannot be reached.
    fn ask<'a>(&'a self, host: &'a str, email: &'a str) -> BoxFuture<'a, Option<SmtpAnswer>>;
}

/// Runs every check of `raw` (trimmed, lower-cased).
pub async fn check(verifier: &dyn Verifier, raw: &str) -> (String, Flags) {
    let email = raw.trim().to_lowercase();
    let mut f = Flags {
        valid_syntax: is_email_address(&email),
        ..Flags::default()
    };
    if !f.valid_syntax {
        return (email, f);
    }
    f.disposable = is_disposable(&email);
    f.role_account = is_role_account(&email);
    let domain = email.rsplit('@').next().unwrap_or("").to_owned();
    let servers = verifier.mail_servers(&domain).await;
    f.accepts_mail = !servers.is_empty();
    for host in servers.iter().take(2) {
        if let Some(answer) = verifier.ask(host, &email).await {
            f.smtp_connected = true;
            f.deliverable = answer.mailbox == Rcpt::Accepted;
            f.full_inbox = answer.mailbox == Rcpt::FullInbox;
            f.disabled = answer.mailbox == Rcpt::Disabled;
            f.catch_all = answer.catch_all;
            break;
        }
    }
    (email, f)
}

/// The record values of a finished check.
pub fn record_values(
    email: &str,
    f: &Flags,
    portal: &str,
    checked_by: &str,
    revalidated_from: Option<&str>,
) -> Map<String, Value> {
    let status = status_of(f);
    let mut v = json!({
        "email": email,
        "verdict": status.verdict(),
        "status": status.value(),
        "validSyntax": f.valid_syntax,
        "acceptsMail": f.accepts_mail,
        "smtpConnected": f.smtp_connected,
        "deliverable": f.deliverable,
        "catchAll": f.catch_all,
        "fullInbox": f.full_inbox,
        "disabled": f.disabled,
        "disposable": f.disposable,
        "roleAccount": f.role_account,
        "suggestion": if f.valid_syntax { suggestion(email) } else { String::new() },
        "portal": portal,
        "mode": "single",
        "checkedBy": checked_by,
    });
    if let Some(id) = revalidated_from {
        v["revalidatedFrom"] = json!(id);
    }
    v.as_object().cloned().unwrap_or_default()
}

/// The flags back from a stored record.
pub fn flags_of(v: &Map<String, Value>) -> Flags {
    let b = |k: &str| v.get(k).and_then(Value::as_bool).unwrap_or(false);
    Flags {
        valid_syntax: b("validSyntax"),
        accepts_mail: b("acceptsMail"),
        smtp_connected: b("smtpConnected"),
        deliverable: b("deliverable"),
        catch_all: b("catchAll"),
        full_inbox: b("fullInbox"),
        disabled: b("disabled"),
        disposable: b("disposable"),
        role_account: b("roleAccount"),
    }
}

// ---- The real verifier: DNS and SMTP ----

const SMTP_TIMEOUT: Duration = Duration::from_secs(10);
/// Who the checks say they are (HELO and MAIL FROM).
const HELO: &str = "verify.dashapp.cloud";

pub struct Network;

/// The reply code of an SMTP response (the last line's first three digits).
pub fn reply_code(response: &str) -> u16 {
    response
        .lines()
        .last()
        .and_then(|l| l.get(..3))
        .and_then(|c| c.parse().ok())
        .unwrap_or(0)
}

/// What a RCPT reply means for the mailbox.
pub fn classify_rcpt(response: &str) -> Rcpt {
    let code = reply_code(response);
    let text = response.to_lowercase();
    if (200..300).contains(&code) {
        Rcpt::Accepted
    } else if code == 552
        || text.contains("full")
        || text.contains("quota")
        || text.contains("insufficient storage")
    {
        Rcpt::FullInbox
    } else if text.contains("disabled") || text.contains("inactive") || text.contains("suspended") {
        Rcpt::Disabled
    } else {
        Rcpt::Rejected
    }
}

async fn read_reply(stream: &mut tokio::io::BufReader<tokio::net::TcpStream>) -> Option<String> {
    use tokio::io::AsyncBufReadExt;
    let mut all = String::new();
    loop {
        let mut line = String::new();
        let n = tokio::time::timeout(SMTP_TIMEOUT, stream.read_line(&mut line))
            .await
            .ok()?
            .ok()?;
        if n == 0 {
            return None;
        }
        all.push_str(&line);
        // "250-..." continues, "250 ..." ends.
        if line.as_bytes().get(3) != Some(&b'-') || all.len() > 16 * 1024 {
            return Some(all);
        }
    }
}

async fn send(
    stream: &mut tokio::io::BufReader<tokio::net::TcpStream>,
    command: &str,
) -> Option<String> {
    use tokio::io::AsyncWriteExt;
    tokio::time::timeout(
        SMTP_TIMEOUT,
        stream
            .get_mut()
            .write_all(format!("{command}\r\n").as_bytes()),
    )
    .await
    .ok()?
    .ok()?;
    read_reply(stream).await
}

async fn converse(host: &str, email: &str) -> Option<SmtpAnswer> {
    let tcp = tokio::time::timeout(SMTP_TIMEOUT, tokio::net::TcpStream::connect((host, 25)))
        .await
        .ok()?
        .ok()?;
    let mut stream = tokio::io::BufReader::new(tcp);
    if reply_code(&read_reply(&mut stream).await?) != 220 {
        return None;
    }
    if reply_code(&send(&mut stream, &format!("EHLO {HELO}")).await?) != 250 {
        return None;
    }
    if !(200..300).contains(&reply_code(
        &send(&mut stream, &format!("MAIL FROM:<check@{HELO}>")).await?,
    )) {
        return None;
    }
    let mailbox = classify_rcpt(&send(&mut stream, &format!("RCPT TO:<{email}>")).await?);
    let domain = email.rsplit('@').next().unwrap_or("");
    let probe = format!("no-such-mailbox-{}@{domain}", uuid::Uuid::new_v4().simple());
    let catch_all = mailbox == Rcpt::Accepted
        && send(&mut stream, &format!("RCPT TO:<{probe}>"))
            .await
            .is_some_and(|r| classify_rcpt(&r) == Rcpt::Accepted);
    let _ = send(&mut stream, "QUIT").await;
    Some(SmtpAnswer { mailbox, catch_all })
}

impl Verifier for Network {
    fn mail_servers<'a>(&'a self, domain: &'a str) -> BoxFuture<'a, Vec<String>> {
        Box::pin(async move {
            use hickory_resolver::TokioResolver;
            use hickory_resolver::proto::rr::RData;
            let Ok(builder) = TokioResolver::builder_tokio() else {
                return Vec::new();
            };
            let Ok(resolver) = builder.build() else {
                return Vec::new();
            };
            let Ok(lookup) = resolver.mx_lookup(format!("{domain}.")).await else {
                return Vec::new();
            };
            let mut servers: Vec<(u16, String)> = lookup
                .answers()
                .iter()
                .filter_map(|r| match &r.data {
                    RData::MX(mx) => Some((
                        mx.preference,
                        mx.exchange.to_string().trim_end_matches('.').to_owned(),
                    )),
                    _ => None,
                })
                .filter(|(_, h)| !h.is_empty())
                .collect();
            servers.sort();
            servers.into_iter().map(|(_, h)| h).collect()
        })
    }

    fn ask<'a>(&'a self, host: &'a str, email: &'a str) -> BoxFuture<'a, Option<SmtpAnswer>> {
        Box::pin(converse(host, email))
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::collections::HashMap;

    /// A verifier that answers from tables: domain → servers, server → answer.
    #[derive(Default)]
    pub struct Fake {
        pub servers: HashMap<String, Vec<String>>,
        pub answers: HashMap<String, SmtpAnswer>,
    }

    impl Fake {
        pub fn with(domain: &str, answer: Option<SmtpAnswer>) -> Self {
            let mut f = Self::default();
            let host = format!("mx.{domain}");
            f.servers.insert(domain.into(), vec![host.clone()]);
            if let Some(a) = answer {
                f.answers.insert(host, a);
            }
            f
        }
    }

    impl Verifier for Fake {
        fn mail_servers<'a>(&'a self, domain: &'a str) -> BoxFuture<'a, Vec<String>> {
            Box::pin(async move { self.servers.get(domain).cloned().unwrap_or_default() })
        }
        fn ask<'a>(&'a self, host: &'a str, _email: &'a str) -> BoxFuture<'a, Option<SmtpAnswer>> {
            Box::pin(async move { self.answers.get(host).copied() })
        }
    }

    fn flags() -> Flags {
        Flags {
            valid_syntax: true,
            accepts_mail: true,
            smtp_connected: true,
            deliverable: true,
            ..Flags::default()
        }
    }

    fn outcome(f: &Flags) -> HashMap<&'static str, Option<bool>> {
        checks_of(f).into_iter().collect()
    }

    #[test]
    fn verdicts_from_statuses() {
        assert_eq!(Status::Verified.verdict(), "valid");
        assert_eq!(Status::Invalid.verdict(), "invalid");
        assert_eq!(Status::Risky.verdict(), "risky");
        assert_eq!(Status::Unknown.verdict(), "risky");
    }

    #[test]
    fn every_test_in_reading_order() {
        let keys: Vec<&str> = checks_of(&flags()).into_iter().map(|(k, _)| k).collect();
        assert_eq!(keys, CHECK_KEYS);
        assert!(checks_of(&flags()).iter().all(|(_, p)| *p == Some(true)));
    }

    #[test]
    fn fails_the_tests_whose_flag_says_so() {
        let o = outcome(&Flags {
            catch_all: true,
            disposable: true,
            role_account: true,
            full_inbox: true,
            disabled: true,
            ..flags()
        });
        assert_eq!(o["not-catch-all"], Some(false));
        assert_eq!(o["not-disposable"], Some(false));
        assert_eq!(o["not-role-account"], Some(false));
        assert_eq!(o["inbox-has-space"], Some(false));
        assert_eq!(o["mailbox-enabled"], Some(false));
        assert_eq!(o["mailbox-exists"], Some(true));
    }

    #[test]
    fn a_malformed_address_runs_no_other_test() {
        let o = outcome(&Flags::default());
        assert_eq!(o["syntax"], Some(false));
        for k in CHECK_KEYS.iter().filter(|k| **k != "syntax") {
            assert_eq!(o[k], None, "{k}");
        }
    }

    #[test]
    fn with_no_mail_server_the_smtp_tests_do_not_run() {
        let o = outcome(&Flags {
            accepts_mail: false,
            smtp_connected: false,
            deliverable: false,
            ..flags()
        });
        assert_eq!(o["syntax"], Some(true));
        assert_eq!(o["mail-server"], Some(false));
        for k in [
            "smtp-connection",
            "mailbox-exists",
            "mailbox-enabled",
            "inbox-has-space",
            "not-catch-all",
        ] {
            assert_eq!(o[k], None, "{k}");
        }
        assert_eq!(o["not-disposable"], Some(true));
        assert_eq!(o["not-role-account"], Some(true));
    }

    #[test]
    fn a_silent_server_is_not_a_missing_mailbox() {
        let o = outcome(&Flags {
            smtp_connected: false,
            deliverable: false,
            ..flags()
        });
        assert_eq!(o["smtp-connection"], Some(false));
        assert_eq!(o["mailbox-exists"], None);
        assert_eq!(o["mailbox-enabled"], None);
        assert_eq!(o["not-catch-all"], None);
    }

    #[test]
    fn statuses_from_flags() {
        assert_eq!(status_of(&flags()), Status::Verified);
        assert_eq!(status_of(&Flags::default()), Status::Invalid);
        assert_eq!(
            status_of(&Flags {
                accepts_mail: false,
                ..flags()
            }),
            Status::Invalid
        );
        assert_eq!(
            status_of(&Flags {
                smtp_connected: false,
                ..flags()
            }),
            Status::Unknown
        );
        for risky in [
            Flags {
                disposable: true,
                ..flags()
            },
            Flags {
                role_account: true,
                ..flags()
            },
            Flags {
                catch_all: true,
                ..flags()
            },
            Flags {
                full_inbox: true,
                deliverable: false,
                ..flags()
            },
        ] {
            assert_eq!(status_of(&risky), Status::Risky, "{risky:?}");
        }
        assert_eq!(
            status_of(&Flags {
                deliverable: false,
                ..flags()
            }),
            Status::Invalid
        );
        assert_eq!(
            status_of(&Flags {
                disabled: true,
                ..flags()
            }),
            Status::Invalid
        );
    }

    #[test]
    fn addresses_and_their_kinds() {
        assert!(is_email_address("asha@acme.com"));
        assert!(is_email_address("a.b+c@mail.acme.co.in"));
        assert!(!is_email_address("asha@acme"));
        assert!(!is_email_address("asha@@acme.com"));
        assert!(!is_email_address("as ha@acme.com"));
        assert!(!is_email_address("@acme.com"));
        assert!(!is_email_address("asha@acme..com"));
        assert!(!is_email_address(&format!("{}@acme.com", "a".repeat(250))));
        assert!(is_role_account("support@acme.com"));
        assert!(is_role_account("Info+news@acme.com"));
        assert!(!is_role_account("asha@acme.com"));
        assert!(is_disposable("x@mailinator.com"));
        assert!(is_disposable("x@eu.mailinator.com"));
        assert!(!is_disposable("x@notmailinator.com"));
        assert_eq!(suggestion("asha@gmial.com"), "asha@gmail.com");
        assert_eq!(suggestion("asha@gmail.con"), "asha@gmail.com");
        assert_eq!(suggestion("asha@hotmial.com"), "asha@hotmail.com");
        assert_eq!(suggestion("asha@gmail.com"), "");
        assert_eq!(suggestion("asha@acme.com"), "");
    }

    #[test]
    fn smtp_replies() {
        assert_eq!(reply_code("250 OK\r\n"), 250);
        assert_eq!(reply_code("250-first\r\n250 last\r\n"), 250);
        assert_eq!(reply_code("garbage"), 0);
        assert_eq!(classify_rcpt("250 2.1.5 OK"), Rcpt::Accepted);
        assert_eq!(classify_rcpt("550 5.1.1 No such user"), Rcpt::Rejected);
        assert_eq!(classify_rcpt("552 5.2.2 Mailbox full"), Rcpt::FullInbox);
        assert_eq!(classify_rcpt("452 4.2.2 Over quota"), Rcpt::FullInbox);
        assert_eq!(
            classify_rcpt("550 5.2.1 The email account is disabled"),
            Rcpt::Disabled
        );
    }

    #[tokio::test]
    async fn checks_run_through_the_verifier() {
        let ok = Fake::with(
            "acme.com",
            Some(SmtpAnswer {
                mailbox: Rcpt::Accepted,
                catch_all: false,
            }),
        );
        let (email, f) = check(&ok, "  Asha@ACME.com ").await;
        assert_eq!(email, "asha@acme.com");
        assert_eq!(status_of(&f), Status::Verified);

        let catch_all = Fake::with(
            "acme.com",
            Some(SmtpAnswer {
                mailbox: Rcpt::Accepted,
                catch_all: true,
            }),
        );
        assert_eq!(
            status_of(&check(&catch_all, "asha@acme.com").await.1),
            Status::Risky
        );

        let silent = Fake::with("acme.com", None);
        let f = check(&silent, "asha@acme.com").await.1;
        assert!(f.accepts_mail && !f.smtp_connected);
        assert_eq!(status_of(&f), Status::Unknown);

        let none = Fake::default();
        let f = check(&none, "asha@nowhere.example").await.1;
        assert!(!f.accepts_mail);
        assert_eq!(status_of(&f), Status::Invalid);

        let f = check(&none, "not an email").await.1;
        assert!(!f.valid_syntax);
        assert_eq!(status_of(&f), Status::Invalid);
    }

    #[test]
    fn record_values_round_trip() {
        let f = Flags {
            role_account: true,
            ..flags()
        };
        let v = record_values("info@gmial.com", &f, "admin", "asha@acme.com", Some("r1"));
        assert_eq!(v["verdict"], "risky");
        assert_eq!(v["status"], "risky");
        assert_eq!(v["suggestion"], "info@gmail.com");
        assert_eq!(v["revalidatedFrom"], "r1");
        assert_eq!(v["mode"], "single");
        assert_eq!(flags_of(&v), f);
        assert!(
            !record_values("bad", &Flags::default(), "admin", "a@b.co", None)
                .contains_key("revalidatedFrom")
        );
    }
}
