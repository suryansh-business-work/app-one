//! Where a visit came from and what it was made with: the referrer and campaign a batch names, the browser and
//! system of its User-Agent, the country of its time zone. Worked out once per batch and kept on the session; the
//! address the request came from is never kept, and neither is the full User-Agent.

use crate::ingest::redact_text;
use crate::zones;
use serde::Serialize;

/// What a batch says about its visit (`context`), checked but not yet understood.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Context {
    pub referrer: String,
    pub source: String,
    pub medium: String,
    pub campaign: String,
    pub term: String,
    pub content: String,
    pub landing: String,
    pub language: String,
    pub time_zone: String,
}

/// What a session keeps about its visit. Empty text is "not known".
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Visit {
    /// How the person arrived: direct, search, social, email, paid, messages, ai, referral or campaign.
    pub channel: String,
    pub source: String,
    pub medium: String,
    pub campaign: String,
    pub term: String,
    pub content: String,
    /// The referring site's host, without `www.`.
    pub referrer: String,
    /// The path of the first page.
    pub landing: String,
    pub browser: String,
    pub os: String,
    /// desktop, phone or tablet; kept as the session's device type.
    #[serde(skip)]
    pub device: String,
    pub country: String,
    /// The language's code ("en"), without its region.
    pub language: String,
}

const SEARCH: [&str; 11] = [
    "google",
    "bing",
    "duckduckgo",
    "yahoo",
    "ecosia",
    "baidu",
    "yandex",
    "brave",
    "startpage",
    "naver",
    "qwant",
];
const SOCIAL: [&str; 21] = [
    "facebook",
    "fb",
    "ig",
    "instagram",
    "linkedin",
    "lnkd",
    "twitter",
    "x",
    "t.co",
    "youtube",
    "youtu",
    "pinterest",
    "reddit",
    "tiktok",
    "threads",
    "snapchat",
    "quora",
    "tumblr",
    "vk",
    "bsky",
    "mastodon",
];
const ASSISTANTS: [&str; 7] = [
    "chatgpt",
    "openai",
    "perplexity",
    "claude",
    "gemini",
    "copilot",
    "deepseek",
];
const MESSENGERS: [&str; 8] = [
    "whatsapp", "wa", "telegram", "t.me", "signal", "slack", "discord", "sms",
];
const WEBMAIL: [&str; 6] = [
    "mail",
    "outlook",
    "webmail",
    "newsletter",
    "email",
    "com.google.android.gm",
];

/// The host of an address, lower case, without `www.`, port or user; "" when it has none.
pub fn host_of(address: &str) -> String {
    let rest = address
        .trim()
        .split_once("://")
        .map_or("", |(_, rest)| rest);
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    let host = authority.rsplit('@').next().unwrap_or_default();
    let host = host.split(':').next().unwrap_or_default();
    clean_host(host)
}

/// A host as a person writes it in a source's "Domain" field: with or without a scheme, `www.` or a path.
pub fn domain_of(text: &str) -> String {
    let t = text.trim();
    if t.contains("://") {
        return host_of(t);
    }
    clean_host(t.split(['/', ':', '?']).next().unwrap_or_default())
}

fn clean_host(host: &str) -> String {
    let h = host.trim_end_matches('.').to_ascii_lowercase();
    let h = h.strip_prefix("www.").unwrap_or(&h);
    let valid = !h.is_empty()
        && h.len() <= 253
        && h.chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.' || c == '_');
    if valid { h.to_owned() } else { String::new() }
}

/// Whether `host` is `domain` or one of its subdomains.
pub fn within(host: &str, domain: &str) -> bool {
    host == domain
        || host
            .strip_suffix(domain)
            .is_some_and(|rest| rest.ends_with('.'))
}

/// Whether a source's name or host is one of `list`: the whole of it ("t.co"), or one of its labels ("google" in
/// "news.google.co.in").
fn names(value: &str, list: &[&str]) -> bool {
    list.contains(&value)
        || value.contains('.')
            && value
                .split('.')
                .any(|label| label.len() > 2 && list.contains(&label))
        || value
            .split_once('.')
            .is_some_and(|(first, rest)| !rest.contains('.') && list.contains(&first))
}

/// How a visit arrived, from its campaign tags first and its referring site second.
pub fn channel_of(source: &str, medium: &str, campaign: &str, referrer: &str) -> &'static str {
    match medium {
        "cpc" | "ppc" | "cpm" | "cpv" | "paid" | "paidsearch" | "paid_search" | "paid-search"
        | "paidsocial" | "paid_social" | "paid-social" | "display" | "banner" | "ads"
        | "affiliate" | "retargeting" => return "paid",
        "email" | "e-mail" | "newsletter" => return "email",
        "sms" | "whatsapp" | "push" | "message" | "chat" => return "messages",
        "social" | "organic_social" | "organic-social" | "social-media" | "social_media" => {
            return "social";
        }
        "organic" => return "search",
        "ai" => return "ai",
        "referral" => return "referral",
        _ => {}
    }
    let tagged = !medium.is_empty() || !campaign.is_empty() || !source.is_empty();
    let by = if source.is_empty() { referrer } else { source };
    if by.is_empty() {
        return if tagged { "campaign" } else { "direct" };
    }
    // Before search and social: gemini.google.com is an assistant, mail.google.com a mailbox.
    if names(by, &ASSISTANTS) {
        "ai"
    } else if names(by, &WEBMAIL) {
        "email"
    } else if names(by, &MESSENGERS) {
        "messages"
    } else if names(by, &SEARCH) {
        "search"
    } else if names(by, &SOCIAL) {
        "social"
    } else if tagged {
        "campaign"
    } else {
        "referral"
    }
}

/// A campaign tag as it is kept: lower case where case means nothing, private text masked.
fn tag(v: &str, lower: bool) -> String {
    let t = redact_tag(v);
    if lower { t.to_lowercase() } else { t }
}

/// Campaign names carry dates and numbers ("diwali-2026"), so only addresses are masked.
fn redact_tag(v: &str) -> String {
    if v.contains('@') {
        redact_text(v, 120)
    } else {
        v.split_whitespace().collect::<Vec<_>>().join(" ")
    }
}

/// A path as it is kept: no query, no fragment, and no email address in it.
pub fn clean_path(path: &str) -> String {
    let p = path.split(['?', '#']).next().unwrap_or_default();
    let p = p.split_once("://").map_or(p, |(_, rest)| {
        rest.find('/').map_or("/", |slash| &rest[slash..])
    });
    if !p.contains('@') && !p.contains("%40") {
        return p.to_owned();
    }
    p.split('/')
        .map(|part| {
            if part.contains('@') || part.contains("%40") {
                "[email]"
            } else {
                part
            }
        })
        .collect::<Vec<_>>()
        .join("/")
}

/// Everything a batch's context and User-Agent tell. `site` is the host the request came from, whose own pages are
/// no referrer.
pub fn read(context: Option<&Context>, agent: &str, site: &str) -> Visit {
    let machine = machine_of(agent);
    let mut v = Visit {
        browser: machine.browser.into(),
        os: machine.os.into(),
        device: machine.device.into(),
        ..Visit::default()
    };
    let Some(c) = context else { return v };
    let referrer = host_of(&c.referrer);
    v.referrer = if !site.is_empty() && (within(&referrer, site) || within(site, &referrer)) {
        String::new()
    } else {
        referrer
    };
    v.medium = tag(&c.medium, true);
    v.campaign = tag(&c.campaign, false);
    v.term = tag(&c.term, false);
    v.content = tag(&c.content, false);
    let source = tag(&c.source, true);
    v.channel = channel_of(&source, &v.medium, &v.campaign, &v.referrer).into();
    v.source = if source.is_empty() {
        v.referrer.clone()
    } else {
        source
    };
    v.landing = clean_path(&c.landing);
    v.country = zones::country_of(&c.time_zone).into();
    let language = c.language.split(['-', '_']).next().unwrap_or_default();
    if (2..=3).contains(&language.len()) && language.chars().all(|ch| ch.is_ascii_alphabetic()) {
        v.language = language.to_ascii_lowercase();
    }
    v
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
struct Machine {
    browser: &'static str,
    os: &'static str,
    device: &'static str,
}

/// The browser, system and kind of device a User-Agent names. Only families: versions change every month and
/// together they would tell one person from another.
fn machine_of(agent: &str) -> Machine {
    let has = |s: &str| agent.contains(s);
    if !has("Mozilla/") {
        return Machine::default();
    }
    let os = if has("iPhone") || has("iPad") || has("iPod") {
        "iOS"
    } else if has("Android") {
        "Android"
    } else if has("Windows") {
        "Windows"
    } else if has("CrOS") {
        "ChromeOS"
    } else if has("Macintosh") || has("Mac OS X") {
        "macOS"
    } else if has("Linux") || has("X11") {
        "Linux"
    } else {
        ""
    };
    let device = if has("iPad") || has("Tablet") || (has("Android") && !has("Mobile")) {
        "tablet"
    } else if has("iPhone") || has("iPod") || has("Mobile") {
        "phone"
    } else if os.is_empty() {
        ""
    } else {
        "desktop"
    };
    // The ones built on another browser come first: every one of them also says "Chrome" or "Safari".
    const BROWSERS: [(&str, &str); 17] = [
        ("Instagram", "Instagram app"),
        ("FBAN", "Facebook app"),
        ("FBAV", "Facebook app"),
        ("LinkedInApp", "LinkedIn app"),
        ("EdgiOS", "Edge"),
        ("Edg", "Edge"),
        ("OPR/", "Opera"),
        ("OPiOS", "Opera"),
        ("SamsungBrowser", "Samsung Internet"),
        ("UCBrowser", "UC Browser"),
        ("YaBrowser", "Yandex Browser"),
        ("Vivaldi", "Vivaldi"),
        ("FxiOS", "Firefox"),
        ("Firefox/", "Firefox"),
        ("CriOS", "Chrome"),
        ("Chrome/", "Chrome"),
        ("Safari/", "Safari"),
    ];
    let browser = BROWSERS
        .iter()
        .find(|(mark, _)| has(mark))
        .map_or("", |(_, name)| *name);
    Machine {
        browser,
        os,
        device,
    }
}

/// Whether a User-Agent is a program that visits pages by itself: its visits are nobody's.
pub fn is_robot(agent: &str) -> bool {
    let a = agent.to_ascii_lowercase();
    [
        "bot/",
        "bot;",
        "bot ",
        "bot)",
        "crawl",
        "spider",
        "slurp",
        "headlesschrome",
        "lighthouse",
        "pingdom",
        "uptimerobot",
        "facebookexternalhit",
        "phantomjs",
    ]
    .iter()
    .any(|mark| a.contains(mark))
        && !a.contains("cubot")
}

#[cfg(test)]
mod tests {
    use super::*;

    const CHROME: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36";
    const IPHONE: &str = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1";

    #[test]
    fn reads_hosts_and_domains() {
        for (address, host) in [
            (
                "https://www.Google.com/search?q=private+words",
                "google.com",
            ),
            (
                "http://user:pass@shop.example.com:8080/x",
                "shop.example.com",
            ),
            (
                "android-app://com.google.android.gm/",
                "com.google.android.gm",
            ),
            ("not an address", ""),
            ("https://<script>/", ""),
            ("", ""),
        ] {
            assert_eq!(host_of(address), host, "{address}");
        }
        assert_eq!(domain_of("https://www.example.com/shop"), "example.com");
        assert_eq!(domain_of(" Example.com/ "), "example.com");
        assert_eq!(domain_of("com.example.app"), "com.example.app");
        assert!(within("shop.example.com", "example.com") && within("example.com", "example.com"));
        assert!(
            !within("badexample.com", "example.com")
                && !within("example.com.evil.test", "example.com")
        );
    }

    #[test]
    fn names_the_channel_of_a_visit() {
        for (source, medium, campaign, referrer, channel) in [
            ("", "", "", "", "direct"),
            ("", "", "", "google.co.in", "search"),
            ("", "", "", "news.google.com", "search"),
            ("", "", "", "gemini.google.com", "ai"),
            ("", "", "", "mail.google.com", "email"),
            ("", "", "", "com.google.android.gm", "email"),
            ("", "", "", "chatgpt.com", "ai"),
            ("", "", "", "l.instagram.com", "social"),
            ("", "", "", "t.co", "social"),
            ("", "", "", "x.com", "social"),
            ("", "", "", "web.whatsapp.com", "messages"),
            ("", "", "", "t.me", "messages"),
            ("", "", "", "blog.example.org", "referral"),
            // One letter is the name of a site only as the whole name.
            ("", "", "", "x.example.org", "referral"),
            ("google", "cpc", "sale", "google.com", "paid"),
            ("newsletter", "email", "", "", "email"),
            ("instagram", "", "diwali", "", "social"),
            ("flyer", "qr", "diwali", "", "campaign"),
            ("", "", "diwali", "", "campaign"),
            ("partner", "referral", "", "", "referral"),
            ("whatsapp", "", "", "", "messages"),
        ] {
            assert_eq!(
                channel_of(source, medium, campaign, referrer),
                channel,
                "{source} {medium} {campaign} {referrer}"
            );
        }
    }

    #[test]
    fn keeps_no_private_part_of_a_path_or_tag() {
        assert_eq!(clean_path("/reset?token=abc#top"), "/reset");
        assert_eq!(clean_path("https://a.example/x/y?z=1"), "/x/y");
        assert_eq!(clean_path("https://a.example"), "/");
        assert_eq!(clean_path("/u/asha@example.com/edit"), "/u/[email]/edit");
        assert_eq!(clean_path("/u/asha%40example.com"), "/u/[email]");
        assert_eq!(tag("Diwali  2026", false), "Diwali 2026");
        assert_eq!(tag("for asha@example.com", false), "for [email]");
    }

    #[test]
    fn reads_a_visit() {
        let c = Context {
            referrer: "https://www.google.com/".into(),
            source: "Google".into(),
            medium: "CPC".into(),
            campaign: "Diwali Sale".into(),
            landing: "/offers?gclid=1".into(),
            language: "en-IN".into(),
            time_zone: "Asia/Kolkata".into(),
            ..Context::default()
        };
        let v = read(Some(&c), CHROME, "example.com");
        assert_eq!(
            (
                v.channel.as_str(),
                v.source.as_str(),
                v.medium.as_str(),
                v.campaign.as_str()
            ),
            ("paid", "google", "cpc", "Diwali Sale")
        );
        assert_eq!(
            (
                v.referrer.as_str(),
                v.landing.as_str(),
                v.country.as_str(),
                v.language.as_str()
            ),
            ("google.com", "/offers", "IN", "en")
        );
        assert_eq!(
            (v.browser.as_str(), v.os.as_str(), v.device.as_str()),
            ("Chrome", "Windows", "desktop")
        );
        // The site's own pages are no referrer, on any of its subdomains.
        let own = Context {
            referrer: "https://blog.example.com/a".into(),
            language: "?".into(),
            ..Context::default()
        };
        let v = read(Some(&own), "", "example.com");
        assert_eq!(
            (
                v.channel.as_str(),
                v.source.as_str(),
                v.language.as_str(),
                v.browser.as_str()
            ),
            ("direct", "", "", "")
        );
        // Without a context nothing is claimed about where the visit came from.
        assert_eq!(read(None, IPHONE, "").channel, "");
    }

    #[test]
    fn names_browsers_systems_and_devices() {
        for (agent, browser, os, device) in [
            (CHROME, "Chrome", "Windows", "desktop"),
            (IPHONE, "Safari", "iOS", "phone"),
            (
                "Mozilla/5.0 (Linux; Android 16; SM-X700) AppleWebKit/537.36 SamsungBrowser/29.0 Chrome/140.0 Safari/537.36",
                "Samsung Internet",
                "Android",
                "tablet",
            ),
            (
                "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 Chrome/149.0 Mobile Safari/537.36 Instagram 400.0",
                "Instagram app",
                "Android",
                "phone",
            ),
            (
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/149.0 Safari/537.36 Edg/149.0",
                "Edge",
                "macOS",
                "desktop",
            ),
            (
                "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
                "Firefox",
                "Linux",
                "desktop",
            ),
            (
                "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) Chrome/149.0 Safari/537.36",
                "Chrome",
                "ChromeOS",
                "desktop",
            ),
            ("Mozilla/5.0 (Something)", "", "", ""),
            ("okhttp/5.0", "", "", ""),
        ] {
            let m = machine_of(agent);
            assert_eq!(
                (m.browser, m.os, m.device),
                (browser, os, device),
                "{agent}"
            );
        }
    }

    #[test]
    fn knows_robots() {
        assert!(is_robot(
            "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"
        ));
        assert!(is_robot("Mozilla/5.0 HeadlessChrome/149.0 Safari/537.36"));
        assert!(!is_robot(CHROME) && !is_robot(IPHONE));
        assert!(!is_robot(
            "Mozilla/5.0 (Linux; Android 12; CUBOT X50) Mobile"
        ));
    }
}
