//! A lead-research candidate's rules (Duncit `leadResearch.candidate.ts`, `cleanCandidate`): what a candidate may
//! carry, the identity keys it is matched on (`social:`, `phone:`, `email:`, `web:`), the lead values it becomes and
//! the duplicates it has in the CRM. Pure: the service reads and writes.

use crate::leads::model::valid_phone;
use crate::quality::engine::Decision;
use crate::rules::{self, Duplicate, text};
use portal_engine::values::is_email;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

pub const MAX_PER_CALL: usize = 50;
pub const MAX_PHONES: usize = 5;
pub const MAX_EMAILS: usize = 5;
pub const MAX_SOURCES: usize = 10;
pub const MAX_SOURCE_TEXT: usize = 2000;
pub const MAX_NOTE: usize = 300;
pub const NAME_MIN: usize = 2;
pub const NAME_MAX: usize = 120;
pub const PLACE_MAX: usize = 80;
pub const DESCRIPTION_MAX: usize = 1000;

/// A page the candidate was found on.
#[derive(Debug, Clone, Default, Deserialize, Serialize, JsonSchema, PartialEq)]
#[serde(default)]
pub struct Source {
    /// maps, social, web or manual.
    pub kind: String,
    /// The public http(s) link.
    pub url: String,
    /// The page's title.
    pub title: String,
    /// What the page says (at most 2000 characters are kept).
    pub text: String,
}

/// A candidate as a person, an agent or a discovery sends it.
#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
#[serde(default, rename_all = "camelCase")]
pub struct Input {
    /// The business or person's name, 2 to 120 characters.
    pub name: String,
    /// One of the CRM's lead types (default: the first).
    #[serde(alias = "lead_type")]
    pub lead_type: String,
    /// The company, when it differs from the name.
    pub company: String,
    pub city: String,
    /// Area or locality.
    pub area: String,
    pub address: String,
    pub category: String,
    /// What they do and why they fit (at most 1000 characters).
    pub description: String,
    /// Up to 5 phone numbers.
    pub phones: Vec<String>,
    /// Up to 5 email addresses.
    pub emails: Vec<String>,
    /// An http(s) link.
    pub website: String,
    /// A social profile link, or a handle (`@name`, read as an Instagram handle).
    #[serde(alias = "social_profile", alias = "social", alias = "instagram")]
    pub social_profile: String,
    /// Where it was found: up to 10 pages. An agent's candidate needs at least one.
    pub sources: Vec<Source>,
    /// Evidence for the scoring model's items, checked with the evidence rules.
    #[serde(alias = "items")]
    pub evidence: Vec<Decision>,
}

/// A candidate that passed the rules.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Clean {
    pub name: String,
    pub lead_type: String,
    pub company: String,
    pub city: String,
    pub area: String,
    pub address: String,
    pub category: String,
    pub description: String,
    pub phones: Vec<String>,
    pub emails: Vec<String>,
    pub website: String,
    pub social_profile: String,
    pub sources: Vec<Source>,
}

fn clip(s: &str, max: usize) -> String {
    s.trim().chars().take(max).collect()
}

pub fn is_http(s: &str) -> bool {
    let s = s.trim();
    (s.starts_with("https://") || s.starts_with("http://"))
        && s.len() > 10
        && !s.contains(char::is_whitespace)
}

/// A bare handle (`@name` or `name`): letters, digits, dots and underscores, 1 to 30.
fn handle_of(raw: &str) -> Option<String> {
    let h = raw.trim().trim_start_matches('@');
    (!h.is_empty()
        && h.chars().count() <= 30
        && h.chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_'))
    .then(|| h.to_lowercase())
}

/// The social profile as a link: a link stays, a handle becomes its Instagram link; None when it is neither.
pub fn social_link(raw: &str) -> Option<String> {
    let t = raw.trim();
    if t.is_empty() {
        return None;
    }
    if is_http(t) {
        return Some(t.to_owned());
    }
    handle_of(t).map(|h| format!("https://www.instagram.com/{h}/"))
}

/// The key a social profile is matched on: the handle of a known network's link, else host and path.
pub fn social_key(raw: &str) -> Option<String> {
    let t = raw.trim();
    if t.is_empty() {
        return None;
    }
    if !t.contains('/') {
        return handle_of(t);
    }
    let url = url::Url::parse(t).ok()?;
    let host = url.host_str()?.to_lowercase();
    let host = host.strip_prefix("www.").unwrap_or(&host).to_owned();
    let first = url
        .path_segments()
        .and_then(|mut s| s.find(|p| !p.is_empty()))
        .map(str::to_lowercase);
    let known = [
        "instagram.com",
        "facebook.com",
        "x.com",
        "twitter.com",
        "tiktok.com",
        "youtube.com",
        "linkedin.com",
        "threads.net",
    ];
    match first {
        Some(p) if known.contains(&host.as_str()) => Some(p.trim_start_matches('@').to_owned()),
        Some(_) => rules::website_key(t),
        None => None,
    }
}

/// Checks one candidate; `agent` (an MCP or discovery candidate) must name where it was found. Every problem is
/// answered, prefixed with the candidate's place in the list.
pub fn clean(
    input: &Input,
    index: usize,
    types: &[(String, String)],
    agent: bool,
) -> Result<Clean, Vec<String>> {
    let mut problems = Vec::new();
    let name = input.name.split_whitespace().collect::<Vec<_>>().join(" ");
    let len = name.chars().count();
    if !(NAME_MIN..=NAME_MAX).contains(&len) {
        problems.push(format!(
            "a name of {NAME_MIN} to {NAME_MAX} characters is required"
        ));
    }
    let lead_type = if input.lead_type.trim().is_empty() {
        types.first().map(|(v, _)| v.clone()).unwrap_or_default()
    } else {
        input.lead_type.trim().to_owned()
    };
    if !types.iter().any(|(v, _)| *v == lead_type) {
        problems.push(format!(
            "\"{lead_type}\" is not one of the CRM's lead types"
        ));
    }
    let mut phones: Vec<String> = Vec::new();
    for p in input
        .phones
        .iter()
        .map(|p| p.trim())
        .filter(|p| !p.is_empty())
    {
        if !valid_phone(p) || rules::phone_key(p).is_none() {
            problems.push(format!("the phone \"{p}\" is not a phone number"));
        } else if !phones
            .iter()
            .any(|x| rules::phone_key(x) == rules::phone_key(p))
        {
            phones.push(p.to_owned());
        }
    }
    if phones.len() > MAX_PHONES {
        problems.push(format!("give at most {MAX_PHONES} phone numbers"));
    }
    let mut emails: Vec<String> = Vec::new();
    for e in input
        .emails
        .iter()
        .map(|e| e.trim().to_lowercase())
        .filter(|e| !e.is_empty())
    {
        if !is_email(&e) {
            problems.push(format!("the email \"{e}\" is not an email address"));
        } else if !emails.contains(&e) {
            emails.push(e);
        }
    }
    if emails.len() > MAX_EMAILS {
        problems.push(format!("give at most {MAX_EMAILS} email addresses"));
    }
    let website = input.website.trim().to_owned();
    if !website.is_empty() && !is_http(&website) {
        problems.push("the website must be an http(s) link".to_owned());
    }
    let social = input.social_profile.trim();
    let social_profile = if social.is_empty() {
        String::new()
    } else if let Some(l) = social_link(social) {
        l
    } else {
        problems.push("the social profile must be a link or a handle like @name".to_owned());
        String::new()
    };
    if input.sources.len() > MAX_SOURCES {
        problems.push(format!("give at most {MAX_SOURCES} sources"));
    }
    let mut sources = Vec::new();
    for s in input.sources.iter().take(MAX_SOURCES) {
        if !is_http(&s.url) {
            problems.push(format!(
                "the source \"{}\" must be an http(s) link",
                s.url.trim()
            ));
            continue;
        }
        let kind = match s.kind.trim() {
            k @ ("maps" | "social" | "web" | "manual") => k.to_owned(),
            _ => "web".to_owned(),
        };
        sources.push(Source {
            kind,
            url: s.url.trim().to_owned(),
            title: clip(&s.title, 200),
            text: clip(&s.text, MAX_SOURCE_TEXT),
        });
    }
    if agent && sources.is_empty() {
        problems.push(
            "at least one public source link (where this lead was found) is required".to_owned(),
        );
    }
    if social_profile.is_empty() && website.is_empty() && phones.is_empty() && emails.is_empty() {
        problems.push(
            "at least one way to verify it is required: a social profile, website, phone or email"
                .to_owned(),
        );
    }
    for (field, value, max) in [
        ("city", &input.city, PLACE_MAX),
        ("area", &input.area, PLACE_MAX),
        ("category", &input.category, PLACE_MAX),
        ("address", &input.address, 200),
        ("company", &input.company, NAME_MAX),
        ("description", &input.description, DESCRIPTION_MAX),
    ] {
        if value.trim().chars().count() > max {
            problems.push(format!("keep the {field} under {max} characters"));
        }
    }
    if !problems.is_empty() {
        let who = if name.is_empty() {
            format!("Candidate {}", index + 1)
        } else {
            format!("Candidate {} ({name})", index + 1)
        };
        return Err(problems
            .into_iter()
            .map(|p| format!("{who}: {p}."))
            .collect());
    }
    Ok(Clean {
        name,
        lead_type,
        company: clip(&input.company, NAME_MAX),
        city: clip(&input.city, PLACE_MAX),
        area: clip(&input.area, PLACE_MAX),
        address: clip(&input.address, 200),
        category: clip(&input.category, PLACE_MAX),
        description: clip(&input.description, DESCRIPTION_MAX),
        phones,
        emails,
        website,
        social_profile,
        sources,
    })
}

/// The keys a candidate is matched on: `social:`, `phone:`, `email:`, `web:`.
pub fn keys(c: &Clean) -> Vec<String> {
    let mut out = Vec::new();
    let mut push = |k: String| {
        if !out.contains(&k) {
            out.push(k);
        }
    };
    if let Some(k) = social_key(&c.social_profile) {
        push(format!("social:{k}"));
    }
    for p in &c.phones {
        if let Some(k) = rules::phone_key(p) {
            push(format!("phone:{k}"));
        }
    }
    for e in &c.emails {
        if let Some(k) = rules::email_key(e) {
            push(format!("email:{k}"));
        }
    }
    if let Some(k) = rules::website_key(&c.website) {
        push(format!("web:{k}"));
    }
    out
}

/// The contact rows of a lead made from the candidate: phones and emails paired in order.
pub fn contacts(c: &Clean) -> Vec<Value> {
    let n = c.phones.len().max(c.emails.len());
    (0..n)
        .map(|i| {
            json!({
                "name": "", "role": "", "phone": c.phones.get(i).cloned().unwrap_or_default(), "whatsapp": "",
                "email": c.emails.get(i).cloned().unwrap_or_default(),
            })
        })
        .collect()
}

/// The values the checks and the duplicate search read, shaped like a lead's.
pub fn lead_values(c: &Clean) -> Map<String, Value> {
    let mut v = Map::new();
    let mut put = |k: &str, s: &str| {
        if !s.is_empty() {
            v.insert(k.into(), json!(s));
        }
    };
    put("name", &c.name);
    put("company", &c.company);
    put("leadType", &c.lead_type);
    put("city", &c.city);
    put("area", &c.area);
    put("category", &c.category);
    put("website", &c.website);
    put("socialProfile", &c.social_profile);
    put("email", c.emails.first().map_or("", String::as_str));
    put("phone", c.phones.first().map_or("", String::as_str));
    if !c.phones.is_empty() || !c.emails.is_empty() {
        v.insert(
            "contacts".into(),
            json!(Value::Array(contacts(c)).to_string()),
        );
    }
    v
}

/// The candidate's duplicates among the leads: a shared phone, email or website, or the same social profile.
pub fn duplicates<'a>(
    c: &Clean,
    leads: impl IntoIterator<Item = (&'a str, &'a Map<String, Value>)>,
) -> Vec<Duplicate> {
    let values = lead_values(c);
    let mine_social = social_key(&c.social_profile);
    let mut out = Vec::new();
    for (id, other) in leads {
        let mut found = rules::duplicates(&values, std::iter::once((id, other)), None);
        if found.is_empty()
            && let (Some(mine), Some(theirs)) = (
                mine_social.as_deref(),
                text(other, "socialProfile").as_deref().and_then(social_key),
            )
            && mine == theirs
        {
            found.push(Duplicate {
                id: id.to_owned(),
                name: text(other, "name").unwrap_or_default(),
                matched: "social".into(),
                value: theirs,
            });
        }
        out.extend(found);
    }
    out
}

/// "Already in the CRM: <name> (<match>)."
pub fn duplicate_line(d: &Duplicate) -> String {
    format!("Already in the CRM: {} ({}).", d.name, d.matched)
}

/// Normalised for the evidence-quote check: lowercase, single spaces.
pub fn normalise(s: &str) -> String {
    s.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

/// An AI evidence quote is kept only when it is 8 to 160 characters and appears word for word in the source.
pub fn quote_ok(quote: &str, source: &str) -> bool {
    let q = normalise(quote);
    let n = q.chars().count();
    (8..=160).contains(&n) && normalise(source).contains(&q)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn types() -> Vec<(String, String)> {
        vec![
            ("business".into(), "Business".into()),
            ("creator".into(), "Creator".into()),
        ]
    }

    fn input() -> Input {
        Input {
            name: "  Blue   Cafe ".into(),
            phones: vec!["+91 98765 43210".into(), "98765-43210".into()],
            emails: vec!["Hello@BlueCafe.in".into()],
            website: "https://bluecafe.in".into(),
            social_profile: "@BlueCafe".into(),
            sources: vec![Source {
                kind: "maps".into(),
                url: "https://maps.example/blue".into(),
                title: "Blue Cafe".into(),
                text: "x".repeat(3000),
            }],
            ..Input::default()
        }
    }

    #[test]
    fn cleans_a_candidate() {
        let c = clean(&input(), 0, &types(), true).unwrap();
        assert_eq!(c.name, "Blue Cafe");
        assert_eq!(c.lead_type, "business");
        assert_eq!(c.phones.len(), 1, "the same number twice is kept once");
        assert_eq!(c.emails, vec!["hello@bluecafe.in"]);
        assert_eq!(c.social_profile, "https://www.instagram.com/bluecafe/");
        assert_eq!(c.sources[0].text.chars().count(), MAX_SOURCE_TEXT);
        assert_eq!(
            keys(&c),
            vec![
                "social:bluecafe",
                "phone:9876543210",
                "email:hello@bluecafe.in",
                "web:bluecafe.in"
            ]
        );
    }

    #[test]
    fn refuses_with_every_problem() {
        let bad = Input {
            name: "B".into(),
            lead_type: "venue".into(),
            phones: vec!["12".into()],
            emails: vec!["nope".into()],
            website: "bluecafe.in".into(),
            ..Input::default()
        };
        let p = clean(&bad, 2, &types(), true).unwrap_err();
        assert!(p.iter().all(|x| x.starts_with("Candidate 3 (B): ")));
        let all = p.join(" ");
        for want in [
            "a name of 2 to 120 characters is required",
            "\"venue\" is not one of the CRM's lead types",
            "the phone \"12\" is not a phone number",
            "the email \"nope\" is not an email address",
            "the website must be an http(s) link",
            "at least one public source link",
        ] {
            assert!(all.contains(want), "{want} in {all}");
        }
    }

    #[test]
    fn needs_a_way_to_verify_and_limits() {
        let none = Input {
            name: "Blue Cafe".into(),
            ..Input::default()
        };
        let p = clean(&none, 0, &types(), false).unwrap_err();
        assert!(p[0].contains("at least one way to verify it is required"));
        let many = Input {
            name: "Blue Cafe".into(),
            emails: (0..6).map(|i| format!("a{i}@x.com")).collect(),
            ..Input::default()
        };
        let p = clean(&many, 0, &types(), false).unwrap_err();
        assert!(p[0].contains("at most 5 email addresses"));
        // A person's candidate needs no source.
        let manual = Input {
            name: "Blue Cafe".into(),
            emails: vec!["a@x.com".into()],
            ..Input::default()
        };
        assert!(clean(&manual, 0, &types(), false).is_ok());
    }

    #[test]
    fn social_keys() {
        assert_eq!(social_key("@Blue.Cafe").as_deref(), Some("blue.cafe"));
        assert_eq!(
            social_key("https://instagram.com/bluecafe/").as_deref(),
            Some("bluecafe")
        );
        assert_eq!(
            social_key("https://social.example/bluecafe").as_deref(),
            Some("social.example/bluecafe")
        );
        assert_eq!(social_link("not a handle!"), None);
    }

    #[test]
    fn finds_duplicates_on_social_too() {
        let c = clean(&input(), 0, &types(), false).unwrap();
        let by_phone = json!({ "name": "Old Blue", "phone": "9876543210" });
        let by_social =
            json!({ "name": "Insta Blue", "socialProfile": "https://instagram.com/bluecafe" });
        let other = json!({ "name": "Other", "phone": "1112223334" });
        let leads = [
            ("1".to_owned(), by_phone.as_object().unwrap().clone()),
            ("2".to_owned(), by_social.as_object().unwrap().clone()),
            ("3".to_owned(), other.as_object().unwrap().clone()),
        ];
        let d = duplicates(&c, leads.iter().map(|(i, v)| (i.as_str(), v)));
        assert_eq!(d.len(), 2);
        assert_eq!(d[0].matched, "phone");
        assert_eq!(d[1].matched, "social");
        assert_eq!(
            duplicate_line(&d[1]),
            "Already in the CRM: Insta Blue (social)."
        );
    }

    #[test]
    fn evidence_quotes_must_be_verbatim() {
        let page = "Blue Cafe —  open   daily from 8am. Live music on Fridays.";
        assert!(quote_ok("open daily from 8am", page));
        assert!(quote_ok("LIVE MUSIC on fridays", page));
        assert!(!quote_ok("open", page), "too short");
        assert!(!quote_ok("closed on Mondays", page), "not on the page");
        assert!(!quote_ok(&"a".repeat(161), &"a".repeat(200)), "too long");
    }

    #[test]
    fn lead_values_pair_contacts() {
        let mut i = input();
        i.emails.push("b@bluecafe.in".into());
        let c = clean(&i, 0, &types(), false).unwrap();
        let v = lead_values(&c);
        assert_eq!(v["email"], "hello@bluecafe.in");
        let rows: Value = serde_json::from_str(v["contacts"].as_str().unwrap()).unwrap();
        assert_eq!(rows.as_array().unwrap().len(), 2);
        assert_eq!(rows[1]["phone"], "");
        assert_eq!(rows[1]["email"], "b@bluecafe.in");
    }
}
