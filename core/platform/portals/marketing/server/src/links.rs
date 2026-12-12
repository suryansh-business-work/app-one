//! Short links: codes, custom paths, where a destination may point, the tags added on the way out, and what a click
//! records (device, browser, platform), minimised when the visitor asks not to be tracked.

use serde::Serialize;
use std::collections::{BTreeMap, HashMap, HashSet};

pub const CODE_LEN: usize = 8;
const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
pub const MAX_DESTINATION: usize = 2048;
pub const RETENTION_DEFAULT: i64 = 395;
pub const RETENTION_MIN: i64 = 30;
pub const RETENTION_MAX: i64 = 1095;
/// How many rows a breakdown shows.
pub const TOP: usize = 12;

/// An 8-character code from `random` bytes (at least 16): one digit, one capital letter and six more characters,
/// shuffled, so it always matches `^(?=.*\d)(?=.*[A-Z])[A-Za-z\d]{8}$`.
pub fn generate_code(random: &[u8]) -> String {
    let pick = |b: u8, set: &[u8]| set[usize::from(b) % set.len()];
    let mut chars = vec![
        pick(random[0], b"0123456789"),
        pick(random[1], b"ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
    ];
    chars.extend((2..CODE_LEN).map(|i| pick(random[i], ALPHABET)));
    // Fisher-Yates with the remaining bytes.
    for i in (1..chars.len()).rev() {
        let j = usize::from(random[CODE_LEN + i]) % (i + 1);
        chars.swap(i, j);
    }
    String::from_utf8(chars).unwrap_or_default()
}

#[cfg(test)]
pub fn is_generated_code(code: &str) -> bool {
    code.len() == CODE_LEN
        && code.bytes().all(|b| b.is_ascii_alphanumeric())
        && code.bytes().any(|b| b.is_ascii_digit())
        && code.bytes().any(|b| b.is_ascii_uppercase())
}

/// A custom path: 3 to 40 lowercase letters or digits in words joined by single hyphens.
pub fn is_custom_code(code: &str) -> bool {
    (3..=40).contains(&code.len())
        && code.split('-').all(|w| {
            !w.is_empty()
                && w.bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        })
}

pub const CUSTOM_CODE_MESSAGE: &str =
    "Use 3 to 40 lowercase letters, digits and single hyphens for the link path";
pub const TAKEN_MESSAGE: &str = "This link path is already used by another link";

/// "X (Twitter)" → "x_twitter": lowercase, every run of other characters one underscore, none at the ends.
pub fn utm_slug(label: &str) -> String {
    let mut out = String::new();
    for c in label.trim().chars().flat_map(char::to_lowercase) {
        if c.is_ascii_alphanumeric() {
            out.push(c);
        } else if !out.is_empty() && !out.ends_with('_') {
            out.push('_');
        }
    }
    out.trim_end_matches('_').to_owned()
}

pub const SOURCES: &[(&str, &str)] = &[
    ("direct", "Direct link share"),
    ("instagram", "Instagram"),
    ("facebook", "Facebook"),
    ("threads", "Threads"),
    ("whatsapp", "WhatsApp"),
    ("x-twitter", "X (Twitter)"),
    ("linkedin", "LinkedIn"),
    ("youtube", "YouTube"),
    ("telegram", "Telegram"),
    ("email", "Email"),
    ("sms", "SMS"),
    ("google-search", "Google Search"),
    ("google-ads", "Google Ads"),
    ("qr-code", "QR code"),
    ("reddit", "Reddit"),
    ("discord", "Discord"),
    ("influencer", "Influencer"),
    ("affiliate", "Affiliate"),
    ("referral-partner", "Referral partner"),
    ("other", "Other"),
];

pub const MEDIUMS: &[(&str, &str)] = &[
    ("social", "Social"),
    ("organic-social", "Organic social"),
    ("paid-social", "Paid social"),
    ("email", "Email"),
    ("messaging", "Messaging"),
    ("cpc", "CPC"),
    ("display", "Display"),
    ("search", "Search"),
    ("organic-search", "Organic search"),
    ("referral", "Referral"),
    ("affiliate", "Affiliate"),
    ("influencer", "Influencer"),
    ("qr-code", "QR code"),
    ("push-notification", "Push notification"),
    ("sms", "SMS"),
    ("banner", "Banner"),
    ("video", "Video"),
    ("display-ad", "Display ad"),
    ("in-app", "In-app"),
    ("direct", "Direct"),
    ("other", "Other"),
];

/// The utm value of an option: its label as a slug, or the text typed for "Other". None for an unknown option.
pub fn utm_of(options: &[(&str, &str)], value: &str, other: Option<&str>) -> Option<String> {
    if value == "other" {
        return Some(utm_slug(other.unwrap_or_default())).filter(|s| !s.is_empty());
    }
    options
        .iter()
        .find(|(v, _)| *v == value)
        .map(|(_, label)| utm_slug(label))
}

/// Hosts that are part of the organization (its own domains, subdomains included) or the app stores.
pub fn is_first_party(host: &str, own: &[String]) -> bool {
    let host = host.trim_start_matches("www.");
    ["play.google.com", "apps.apple.com"].contains(&host)
        || own.iter().any(|d| {
            let d = d.trim().trim_start_matches("www.").to_lowercase();
            !d.is_empty() && (host == d || host.ends_with(&format!(".{d}")))
        })
}

fn is_public_host(host: &str) -> bool {
    if host == "localhost"
        || !host.contains('.')
        || host.parse::<std::net::IpAddr>().is_ok()
        || host.starts_with('[')
    {
        return false;
    }
    ![
        ".local",
        ".test",
        ".internal",
        ".localhost",
        ".invalid",
        ".example",
    ]
    .iter()
    .any(|t| host.ends_with(t))
}

/// A blocked domain matches the host and its subdomains.
pub fn blocked_by<'a>(host: &str, blocked: &'a [String]) -> Option<&'a str> {
    blocked
        .iter()
        .map(String::as_str)
        .find(|d| host == *d || host.ends_with(&format!(".{d}")))
}

/// Checks a destination: `Ok(external)` when it may be used.
pub fn classify(destination: &str, own: &[String], blocked: &[String]) -> Result<bool, String> {
    let d = destination.trim();
    if d.len() > MAX_DESTINATION {
        return Err("Keep the destination under 2048 characters".into());
    }
    let url = url::Url::parse(d)
        .map_err(|_| "Destination must be a full URL, including https://".to_owned())?;
    if !url.username().is_empty() || url.password().is_some() {
        return Err("A destination cannot carry a username or password".into());
    }
    if !matches!(url.scheme(), "http" | "https") {
        return Err("Destination must be a full URL, including https://".into());
    }
    let host = url.host_str().unwrap_or_default().to_lowercase();
    if let Some(domain) = blocked_by(&host, blocked) {
        return Err(format!(
            "{domain} is on the blocked-domain list — ask an admin to lift it first"
        ));
    }
    if is_first_party(&host, own) {
        return Ok(false);
    }
    if url.scheme() != "https" {
        return Err("An external destination has to be https".into());
    }
    if !is_public_host(&host) {
        return Err(format!("{host} is not reachable on the public internet"));
    }
    Ok(true)
}

/// A domain list entry as a bare lowercase host ("https://www.Example.com/x" → "example.com").
pub fn normalize_domain(entry: &str) -> Option<String> {
    let e = entry.trim().to_lowercase();
    if e.is_empty() {
        return None;
    }
    let host = url::Url::parse(&e)
        .ok()
        .and_then(|u| u.host_str().map(str::to_owned))
        .unwrap_or_else(|| e.split('/').next().unwrap_or_default().to_owned());
    let host = host.trim_start_matches("www.").to_owned();
    (!host.is_empty() && !host.contains(' ')).then_some(host)
}

/// Domains de-duplicated and sorted.
pub fn normalize_domains(entries: &[String]) -> Vec<String> {
    let set: std::collections::BTreeSet<String> =
        entries.iter().filter_map(|e| normalize_domain(e)).collect();
    set.into_iter().collect()
}

/// The destination with utm tags added (tags already in the URL win). Own-site links also carry the code (`dl`) and
/// the click id (`dlc`) so the landing page can tell which click brought the visitor.
pub fn tagged(
    destination: &str,
    utm: &Utm,
    code: &str,
    click: Option<&str>,
    external: bool,
) -> String {
    let Ok(mut url) = url::Url::parse(destination) else {
        return destination.to_owned();
    };
    let present: HashSet<String> = url.query_pairs().map(|(k, _)| k.into_owned()).collect();
    let mut add: Vec<(&str, String)> = vec![
        ("utm_source", utm.source.clone()),
        ("utm_medium", utm.medium.clone()),
    ];
    if let Some(c) = utm.campaign.as_ref().filter(|c| !c.is_empty()) {
        add.push(("utm_campaign", c.clone()));
    }
    if !external {
        add.push(("dl", code.to_owned()));
        if let Some(c) = click {
            add.push(("dlc", c.to_owned()));
        }
    }
    {
        let mut q = url.query_pairs_mut();
        for (k, v) in add {
            if !present.contains(k) && !v.is_empty() {
                q.append_pair(k, &v);
            }
        }
    }
    url.to_string()
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Utm {
    pub source: String,
    pub medium: String,
    pub campaign: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Agent {
    pub device: &'static str,
    pub os: String,
    pub browser: String,
}

fn bot(ua: &str) -> bool {
    let l = ua.to_lowercase();
    [
        "bot",
        "crawler",
        "spider",
        "crawling",
        "facebookexternalhit",
        "whatsapp",
        "slackbot",
        "twitterbot",
        "telegrambot",
        "preview",
        "headless",
    ]
    .iter()
    .any(|w| l.contains(w))
}

/// Device, operating system and browser from a user agent; the first match wins.
pub fn parse_agent(ua: &str) -> Agent {
    if ua.trim().is_empty() {
        return Agent {
            device: "unknown",
            os: "Unknown".into(),
            browser: "Unknown".into(),
        };
    }
    let browsers: [(&[&str], &str); 11] = [
        (&["Instagram"], "Instagram"),
        (&["FBAN", "FBAV", "FB_IAB"], "Facebook"),
        (&[" Line/"], "Line"),
        (&["Barcelona", "Threads"], "Threads"),
        (&["GSA/"], "Google app"),
        (&["Edg/", "EdgA/", "EdgiOS/"], "Edge"),
        (&["OPR/", "Opera"], "Opera"),
        (&["SamsungBrowser"], "Samsung Internet"),
        (&["Firefox/", "FxiOS/"], "Firefox"),
        (&["Chrome/", "CriOS/"], "Chrome"),
        (&["Safari/"], "Safari"),
    ];
    let browser = browsers
        .iter()
        .find(|(keys, _)| keys.iter().any(|k| ua.contains(k)))
        .map_or("Unknown", |(_, name)| name);
    let os = if ua.contains("Windows") {
        "Windows"
    } else if ua.contains("Android") {
        "Android"
    } else if ua.contains("iPhone")
        || ua.contains("iPad")
        || ua.contains("iPod")
        || ua.contains("iOS")
        || ua.contains("FBIOS")
    {
        "iOS"
    } else if ua.contains("Mac OS X") || ua.contains("Macintosh") {
        "macOS"
    } else if ua.contains("CrOS") {
        "ChromeOS"
    } else if ua.contains("Linux") {
        "Linux"
    } else {
        "Unknown"
    };
    let device = if bot(ua) {
        "bot"
    } else if ua.contains("iPad")
        || ua.contains("Tablet")
        || (ua.contains("Android") && !ua.contains("Mobile"))
    {
        "tablet"
    } else if ua.contains("Mobi")
        || ua.contains("iPhone")
        || ua.contains("Android")
        || ua.contains("FBIOS")
    {
        "mobile"
    } else {
        "desktop"
    };
    Agent {
        device,
        os: os.into(),
        browser: browser.into(),
    }
}

/// Where a click came from: the referrer's site, else the in-app browser it opened in, else "Direct".
pub fn platform(referrer: Option<&str>, browser: &str) -> String {
    let host = referrer
        .and_then(|r| url::Url::parse(r).ok())
        .and_then(|u| {
            u.host_str()
                .map(|h| h.trim_start_matches("www.").to_lowercase())
        });
    if let Some(host) = host {
        let known: [(&str, &str); 19] = [
            ("instagram.com", "Instagram"),
            ("facebook.com", "Facebook"),
            ("fb.me", "Facebook"),
            ("threads.net", "Threads"),
            ("whatsapp.com", "WhatsApp"),
            ("wa.me", "WhatsApp"),
            ("t.co", "X"),
            ("twitter.com", "X"),
            ("x.com", "X"),
            ("linkedin.com", "LinkedIn"),
            ("lnkd.in", "LinkedIn"),
            ("youtube", "YouTube"),
            ("youtu.be", "YouTube"),
            ("t.me", "Telegram"),
            ("reddit", "Reddit"),
            ("discord", "Discord"),
            ("google.", "Google"),
            ("bing", "Bing"),
            ("duckduckgo", "DuckDuckGo"),
        ];
        return known
            .iter()
            .find(|(k, _)| host == *k || host.contains(k))
            .map_or(host.clone(), |(_, n)| (*n).to_owned());
    }
    match browser {
        "Instagram" | "Facebook" | "Threads" | "Line" => browser.to_owned(),
        _ => "Direct".to_owned(),
    }
}

/// The privacy signal a click carried: Global Privacy Control, Do Not Track, or none.
pub fn consent_signal(gpc: Option<&str>, dnt: Option<&str>) -> Option<&'static str> {
    if gpc.map(str::trim) == Some("1") {
        Some("gpc")
    } else if dnt.map(str::trim) == Some("1") {
        Some("dnt")
    } else {
        None
    }
}

/// One click as stored (minimised clicks keep only platform, referrer site, device and country).
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Click {
    pub at: i64,
    pub platform: String,
    pub referrer_host: Option<String>,
    pub device: String,
    pub os: String,
    pub browser: String,
    pub country: Option<String>,
    pub city: Option<String>,
    pub ip_hash: Option<String>,
    pub consent: Option<String>,
}

impl Click {
    /// Forgets everything that could tell one visitor from another.
    pub fn minimise(&mut self) {
        self.os = "Not recorded".into();
        self.browser = "Not recorded".into();
        self.city = None;
        self.ip_hash = None;
    }
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub total_clicks: usize,
    pub unique_visitors: usize,
    pub countries: usize,
    pub minimised: usize,
    pub last_click: Option<i64>,
    /// `[day, clicks]` for every day of the period (30 days for all time), oldest first.
    pub daily: Vec<(String, usize)>,
    pub breakdowns: BTreeMap<&'static str, Vec<(String, usize)>>,
}

/// The top `TOP` values by count (then by name); missing values count as "Unknown".
fn top(values: impl Iterator<Item = Option<String>>) -> Vec<(String, usize)> {
    let mut counts: HashMap<String, usize> = HashMap::new();
    for v in values {
        *counts
            .entry(v.unwrap_or_else(|| "Unknown".into()))
            .or_default() += 1;
    }
    let mut rows: Vec<(String, usize)> = counts.into_iter().collect();
    rows.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    rows.truncate(TOP);
    rows
}

/// Click statistics over the last `days` days (0 = all time) up to `now`, days counted in UTC.
pub fn stats(clicks: &[Click], days: i64, now: i64) -> Stats {
    let since = if days > 0 {
        now - days * crate::util::DAY_MS
    } else {
        i64::MIN
    };
    let inside: Vec<&Click> = clicks
        .iter()
        .filter(|c| c.at >= since && c.at <= now)
        .collect();
    let unique: HashSet<&str> = inside.iter().filter_map(|c| c.ip_hash.as_deref()).collect();
    let countries: HashSet<&str> = inside.iter().filter_map(|c| c.country.as_deref()).collect();
    let span = if days > 0 { days } else { 30 };
    let today = now.div_euclid(crate::util::DAY_MS);
    let mut by_day: HashMap<String, usize> = HashMap::new();
    for c in &inside {
        *by_day.entry(crate::util::day_key(c.at, 0)).or_default() += 1;
    }
    let daily = (0..span)
        .rev()
        .map(|back| {
            let key = portal_engine::values::civil_from_days(today - back);
            let n = by_day.get(&key).copied().unwrap_or(0);
            (key, n)
        })
        .collect();
    let mut breakdowns = BTreeMap::new();
    breakdowns.insert(
        "platform",
        top(inside.iter().map(|c| Some(c.platform.clone()))),
    );
    breakdowns.insert(
        "referrer",
        top(inside.iter().map(|c| c.referrer_host.clone())),
    );
    breakdowns.insert("country", top(inside.iter().map(|c| c.country.clone())));
    breakdowns.insert("city", top(inside.iter().map(|c| c.city.clone())));
    breakdowns.insert("device", top(inside.iter().map(|c| Some(c.device.clone()))));
    breakdowns.insert("os", top(inside.iter().map(|c| Some(c.os.clone()))));
    breakdowns.insert(
        "browser",
        top(inside.iter().map(|c| Some(c.browser.clone()))),
    );
    Stats {
        total_clicks: inside.len(),
        unique_visitors: unique.len(),
        countries: countries.len(),
        minimised: inside.iter().filter(|c| c.consent.is_some()).count(),
        last_click: inside.iter().map(|c| c.at).max(),
        daily,
        breakdowns,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generated_codes_have_a_digit_and_a_capital() {
        for seed in 0..200_u8 {
            let bytes: Vec<u8> = (0..32)
                .map(|i| seed.wrapping_mul(31).wrapping_add(i * 7))
                .collect();
            let code = generate_code(&bytes);
            assert!(is_generated_code(&code), "{code}");
        }
    }

    #[test]
    fn custom_codes() {
        for ok in [
            "abc",
            "diwali-sale",
            "lucknow-store-2026",
            "a1b",
            &"x".repeat(40),
        ] {
            assert!(is_custom_code(ok), "{ok}");
        }
        for bad in [
            "ab",
            &"x".repeat(41),
            "Diwali-Sale",
            "diwali--sale",
            "-diwali",
            "diwali-",
            "diwali sale",
            "diwali_sale",
            "a/b",
            "",
        ] {
            assert!(!is_custom_code(bad), "{bad}");
        }
    }

    #[test]
    fn utm_slugs() {
        assert_eq!(utm_slug("X (Twitter)"), "x_twitter");
        assert_eq!(utm_slug("Google Ads"), "google_ads");
        assert_eq!(utm_slug("  Referral Partner  "), "referral_partner");
        assert_eq!(utm_slug("!!!"), "");
        assert_eq!(
            utm_of(SOURCES, "other", Some("Campus Ambassador")).as_deref(),
            Some("campus_ambassador")
        );
        assert_eq!(
            utm_of(MEDIUMS, "other", Some("Print Flyer")).as_deref(),
            Some("print_flyer")
        );
        assert_eq!(
            utm_of(SOURCES, "x-twitter", None).as_deref(),
            Some("x_twitter")
        );
        assert_eq!(SOURCES.len(), 20);
        assert_eq!(MEDIUMS.len(), 21);
    }

    #[test]
    fn destinations() {
        let own = vec!["acme.com".to_owned()];
        assert_eq!(classify("http://shop.acme.com/x", &own, &[]), Ok(false));
        assert_eq!(
            classify("https://play.google.com/store/apps", &own, &[]),
            Ok(false)
        );
        assert_eq!(classify("https://example.org/x", &own, &[]), Ok(true));
        assert!(
            classify("http://example.org", &own, &[])
                .unwrap_err()
                .contains("https")
        );
        assert!(
            classify("https://localhost/x", &own, &[])
                .unwrap_err()
                .contains("public internet")
        );
        assert!(classify("https://10.0.0.1/x", &own, &[]).is_err());
        assert!(
            classify("https://user:pw@example.org", &own, &[])
                .unwrap_err()
                .contains("username")
        );
        assert!(
            classify("not a url", &own, &[])
                .unwrap_err()
                .contains("full URL")
        );
        let blocked = vec!["spam.biz".to_owned()];
        assert!(
            classify("https://a.spam.biz/x", &own, &blocked)
                .unwrap_err()
                .contains("blocked")
        );
        assert!(classify(&format!("https://e.org/{}", "a".repeat(2050)), &own, &[]).is_err());
        assert_eq!(
            normalize_domains(&[
                "https://www.Spam.biz/x".into(),
                "spam.biz".into(),
                "a.io".into()
            ]),
            vec!["a.io", "spam.biz"]
        );
    }

    #[test]
    fn tags_the_destination_and_keeps_existing_tags() {
        let utm = Utm {
            source: "instagram".into(),
            medium: "social".into(),
            campaign: Some("diwali".into()),
        };
        let out = tagged(
            "https://acme.com/?utm_source=partner_site",
            &utm,
            "abc",
            Some("c1"),
            false,
        );
        assert!(out.contains("utm_source=partner_site") && !out.contains("utm_source=instagram"));
        assert!(
            out.contains("utm_medium=social")
                && out.contains("utm_campaign=diwali")
                && out.contains("dl=abc")
                && out.contains("dlc=c1")
        );
        let shop = tagged("https://acme.com/shop?q=bat", &utm, "abc", None, true);
        assert!(shop.starts_with("https://acme.com/shop?q=bat&") && !shop.contains("dl="));
    }

    #[test]
    fn user_agents() {
        let iphone = parse_agent(
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1",
        );
        assert_eq!(
            (iphone.device, iphone.os.as_str(), iphone.browser.as_str()),
            ("mobile", "iOS", "Safari")
        );
        let edge = parse_agent(
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36 Edg/120.0",
        );
        assert_eq!(
            (edge.device, edge.os.as_str(), edge.browser.as_str()),
            ("desktop", "Windows", "Edge")
        );
        assert_eq!(
            parse_agent("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) Safari/604.1").device,
            "tablet"
        );
        assert_eq!(parse_agent("Mozilla/5.0 FBAN/FBIOS").browser, "Facebook");
        assert_eq!(parse_agent("Googlebot/2.1").device, "bot");
        assert_eq!(parse_agent("WhatsApp/2.23").device, "bot");
        let other = parse_agent("Something/1.0");
        assert_eq!(
            (other.device, other.os.as_str(), other.browser.as_str()),
            ("desktop", "Unknown", "Unknown")
        );
        assert_eq!(parse_agent("").device, "unknown");
    }

    #[test]
    fn platforms() {
        assert_eq!(
            platform(Some("https://l.instagram.com/"), "Chrome"),
            "Instagram"
        );
        assert_eq!(
            platform(Some("https://www.google.co.in/"), "Chrome"),
            "Google"
        );
        assert_eq!(
            platform(Some("https://blog.partner.example/post"), "Chrome"),
            "blog.partner.example"
        );
        assert_eq!(platform(None, "Instagram"), "Instagram");
        assert_eq!(platform(Some("not-a-url"), "Chrome"), "Direct");
    }

    #[test]
    fn consent_and_minimising() {
        assert_eq!(consent_signal(Some("1"), Some("1")), Some("gpc"));
        assert_eq!(consent_signal(None, Some("1")), Some("dnt"));
        assert_eq!(consent_signal(None, None), None);
        let mut c = Click {
            os: "iOS".into(),
            browser: "Safari".into(),
            city: Some("Pune".into()),
            ip_hash: Some("h".into()),
            country: Some("IN".into()),
            ..Click::default()
        };
        c.minimise();
        assert_eq!(
            (
                c.os.as_str(),
                c.browser.as_str(),
                c.city,
                c.ip_hash,
                c.country.as_deref()
            ),
            ("Not recorded", "Not recorded", None, None, Some("IN"))
        );
    }

    #[test]
    fn click_stats() {
        let now = crate::util::parse_instant("2026-12-12T12:00:00Z").unwrap();
        let day = crate::util::DAY_MS;
        let click = |at: i64, ip: Option<&str>, country: Option<&str>, platform: &str| Click {
            at,
            platform: platform.into(),
            ip_hash: ip.map(str::to_owned),
            country: country.map(str::to_owned),
            device: "mobile".into(),
            ..Click::default()
        };
        let clicks = vec![
            click(now - 1000, Some("a"), Some("IN"), "Instagram"),
            click(now - day, Some("a"), Some("IN"), "Instagram"),
            click(now - 2 * day, Some("b"), None, "Direct"),
            click(now - 40 * day, Some("c"), Some("US"), "Google"),
        ];
        let s = stats(&clicks, 7, now);
        assert_eq!((s.total_clicks, s.unique_visitors, s.countries), (3, 2, 1));
        assert_eq!(s.daily.len(), 7);
        assert_eq!(s.daily.last().unwrap(), &("2026-12-12".to_owned(), 1));
        assert_eq!(s.breakdowns["platform"][0], ("Instagram".to_owned(), 2));
        assert_eq!(
            s.breakdowns["country"],
            vec![("IN".to_owned(), 2), ("Unknown".to_owned(), 1)]
        );
        let all = stats(&clicks, 0, now);
        assert_eq!((all.total_clicks, all.daily.len()), (4, 30));
        assert_eq!(stats(&[], 7, now).total_clicks, 0);
    }
}
