//! The lead form's shape and rules, pure (README "Leads model"). The lead routes and MCP tools turn what a person
//! or an AI client sends (`LeadInput`) into the `leads` record's values, with the same limits and messages as
//! Duncit's lead forms (`@duncit/forms` crm-leads schemas), so a request the server would refuse is refused with the
//! message the form shows.

use crate::rules::{email_key, phone_key, text};
use portal_engine::values::{is_date, is_email};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;

pub const NAME_MIN: usize = 2;
pub const NAME_MAX: usize = 120;
pub const CONTACT_TEXT_MAX: usize = 80;
pub const PHONE_MAX: usize = 20;
pub const LINK_MAX: usize = 2048;
pub const HANDLE_MAX: usize = 80;
pub const RATE_CARD_MAX: usize = 500;
pub const SOCIAL_LINK_MAX: usize = 20;
pub const SOCIAL_NAME_MAX: usize = 60;
pub const SERVICE_NAME_MAX: usize = 80;
pub const SERVICE_DESCRIPTION_MAX: usize = 500;
pub const CATEGORY_MAX: usize = 120;
pub const TAGS_MAX: usize = 30;
pub const TAG_MAX: usize = 40;
pub const NOTES_MAX: usize = 10_000;
pub const LIST_MAX: usize = 30;
/// The "Other" service needs its own name.
pub const OTHER_SERVICE: &str = "Other";

/// One contact row; row 1 is the primary contact.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(default, rename_all = "camelCase")]
pub struct Contact {
    pub name: String,
    pub role: String,
    /// "+91 98765 43210".
    pub phone: String,
    pub whatsapp: String,
    pub email: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct SocialLink {
    pub name: String,
    pub url: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Service {
    /// A catalogue title, or "Other" with `custom_name`.
    pub service: String,
    pub custom_name: String,
    pub description: String,
}

/// The `profile` JSON: social links, services offered and reach.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Profile {
    pub handle: String,
    pub followers: Option<f64>,
    pub engagement_rate: Option<f64>,
    pub niches: Vec<String>,
    pub profile_links: Vec<String>,
    pub collaboration_types: Vec<String>,
    pub rate_card: String,
    pub community_type: String,
    pub members: Option<f64>,
    pub meetup_frequency: String,
    pub community_link: String,
    pub interests: Vec<String>,
    pub partnership_interests: Vec<String>,
    pub social_links: Vec<SocialLink>,
    pub services: Vec<Service>,
}

/// What the lead form (and the MCP lead tools) send. Every field may be left out.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct LeadInput {
    pub name: String,
    pub company: String,
    pub lead_type: String,
    pub category: String,
    pub contacts: Vec<Contact>,
    pub website: String,
    pub social_profile: String,
    pub city: String,
    pub area: String,
    pub map_link: String,
    pub platform: String,
    pub profile: Profile,
    /// A file value `{ id, … }` from `POST /files`, or null.
    pub photo: Value,
    pub tags: Vec<String>,
    /// Dynamic field values by key.
    pub custom_values: Map<String, Value>,
    /// The status: a stage key ("" = the pipeline's first stage on create).
    pub pipeline_stage: String,
    pub priority: String,
    pub lead_source: String,
    /// A CRM team member's email ("" = unassigned).
    pub assignee: String,
    /// The assignee's name (set by the server from the staff directory).
    pub owner: String,
    pub next_follow_up: String,
    pub value: Option<f64>,
    pub do_not_contact: bool,
    pub lost_reason: String,
    pub notes: String,
}

/// The options of the leads module's select fields a lead may hold.
#[derive(Debug, Clone, Default)]
pub struct Choices {
    pub lead_types: Vec<String>,
    pub priorities: Vec<String>,
    pub sources: Vec<String>,
    pub platforms: Vec<String>,
    pub lost_reasons: Vec<String>,
    pub stages: Vec<String>,
}

pub type Errors = BTreeMap<String, String>;

fn chars(s: &str) -> usize {
    s.chars().count()
}

/// Digits, `+`, `-` and spaces, at most 20 (Duncit's lenient phone), with 7 to 15 digits so it also passes the
/// engine's phone rule when copied to the lead's Phone field.
pub fn valid_phone(raw: &str) -> bool {
    let t = raw.trim();
    if t.is_empty() {
        return true;
    }
    let digits = t.chars().filter(char::is_ascii_digit).count();
    chars(t) <= PHONE_MAX
        && t.chars()
            .all(|c| c.is_ascii_digit() || matches!(c, '+' | '-' | ' '))
        && (7..=15).contains(&digits)
        && t.trim_start_matches('+')
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_digit())
}

/// A web address: `http(s)://…` with a host.
pub fn is_web_url(raw: &str) -> bool {
    url::Url::parse(raw.trim())
        .ok()
        .is_some_and(|u| matches!(u.scheme(), "http" | "https") && u.host_str().is_some())
}

/// A URL-ish website: blank, or starting with `http(s)://` or `www.`.
pub fn urlish(raw: &str) -> bool {
    let t = raw.trim().to_lowercase();
    t.is_empty() || t.starts_with("http://") || t.starts_with("https://") || t.starts_with("www.")
}

/// Free tags: trimmed, lower-cased, de-duplicated, blanks dropped.
pub fn clean_tags(tags: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for t in tags {
        let t = t.trim().to_lowercase();
        if !t.is_empty() && !out.contains(&t) {
            out.push(t);
        }
    }
    out
}

/// A list of short texts: trimmed, de-duplicated (case kept), blanks dropped.
pub fn clean_list(items: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for t in items {
        let t = t.trim().to_owned();
        if !t.is_empty() && !out.iter().any(|x| x.eq_ignore_ascii_case(&t)) {
            out.push(t);
        }
    }
    out
}

/// Blank to None, at least 0.
fn non_negative(n: Option<f64>) -> Option<f64> {
    n.filter(|v| v.is_finite()).map(|v| v.max(0.0))
}

fn whole(n: Option<f64>) -> bool {
    n.is_none_or(|v| v.is_finite() && v.fract() == 0.0 && v >= 0.0)
}

/// A contact row with every value trimmed.
fn trim_contact(c: &Contact) -> Contact {
    Contact {
        name: c.name.trim().to_owned(),
        role: c.role.trim().to_owned(),
        phone: c.phone.trim().to_owned(),
        whatsapp: c.whatsapp.trim().to_owned(),
        email: c.email.trim().to_owned(),
    }
}

fn contact_errors(contacts: &[Contact], errors: &mut Errors) {
    if contacts.is_empty() {
        errors.insert("contacts".into(), "Add at least one contact".into());
    }
    let mut phones: Vec<String> = Vec::new();
    let mut emails: Vec<String> = Vec::new();
    for (i, c) in contacts.iter().enumerate() {
        let at = |f: &str| format!("contacts.{i}.{f}");
        if chars(&c.name) > CONTACT_TEXT_MAX {
            errors.insert(at("name"), "Name is too long".into());
        }
        if chars(&c.role) > CONTACT_TEXT_MAX {
            errors.insert(at("role"), "Role is too long".into());
        }
        if !valid_phone(&c.phone) {
            errors.insert(at("phone"), "Enter a valid number".into());
        }
        if !valid_phone(&c.whatsapp) {
            errors.insert(at("whatsapp"), "Enter a valid number".into());
        }
        if !c.email.is_empty() && !is_email(&c.email.to_lowercase()) {
            errors.insert(at("email"), "Enter a valid email".into());
        }
        if let Some(k) = phone_key(&c.phone) {
            if phones.contains(&k) {
                errors.insert(
                    at("phone"),
                    "This number is already on another contact of this lead".into(),
                );
            }
            phones.push(k);
        }
        if let Some(k) = email_key(&c.email) {
            if emails.contains(&k) {
                errors.insert(
                    at("email"),
                    "This email is already on another contact of this lead".into(),
                );
            }
            emails.push(k);
        }
    }
}

/// Social link rows: blank rows dropped; a named row needs a full link.
fn social_links(rows: &[SocialLink], errors: &mut Errors) -> Vec<SocialLink> {
    let kept: Vec<SocialLink> = rows
        .iter()
        .map(|r| SocialLink {
            name: r.name.trim().to_owned(),
            url: r.url.trim().to_owned(),
        })
        .filter(|r| !(r.name.is_empty() && r.url.is_empty()))
        .collect();
    if kept.len() > SOCIAL_LINK_MAX {
        errors.insert(
            "profile.socialLinks".into(),
            format!("Up to {SOCIAL_LINK_MAX} social links"),
        );
    }
    for (i, r) in kept.iter().enumerate() {
        let at = |f: &str| format!("profile.socialLinks.{i}.{f}");
        if chars(&r.name) > SOCIAL_NAME_MAX {
            errors.insert(
                at("name"),
                format!("Keep the name under {SOCIAL_NAME_MAX} characters"),
            );
        }
        if r.url.is_empty() {
            errors.insert(at("url"), "Add the link for this name".into());
        } else if chars(&r.url) > LINK_MAX {
            errors.insert(at("url"), "This link is too long".into());
        } else if !is_web_url(&r.url) {
            errors.insert(at("url"), "Enter a full link starting with https://".into());
        }
    }
    kept
}

fn services(rows: &[Service], errors: &mut Errors) -> Vec<Service> {
    let kept: Vec<Service> = rows
        .iter()
        .map(|r| Service {
            service: r.service.trim().to_owned(),
            custom_name: r.custom_name.trim().to_owned(),
            description: r.description.trim().to_owned(),
        })
        .collect();
    for (i, r) in kept.iter().enumerate() {
        let at = |f: &str| format!("profile.services.{i}.{f}");
        if r.service.is_empty() {
            errors.insert(at("service"), "Pick a service".into());
        }
        if r.service == OTHER_SERVICE && r.custom_name.is_empty() {
            errors.insert(at("customName"), "Enter a custom service name".into());
        }
        if chars(&r.custom_name) > SERVICE_NAME_MAX {
            errors.insert(at("customName"), "Name is too long".into());
        }
        if chars(&r.description) > SERVICE_DESCRIPTION_MAX {
            errors.insert(at("description"), "Description is too long".into());
        }
    }
    kept
}

fn link_field(value: &str, key: &str, too_long: &str, errors: &mut Errors) {
    if chars(value) > LINK_MAX {
        errors.insert(key.into(), too_long.into());
    } else if !value.is_empty() && !is_web_url(value) && !value.to_lowercase().starts_with("www.") {
        errors.insert(
            key.into(),
            "Enter a full link starting with https://".into(),
        );
    }
}

fn profile(p: &Profile, errors: &mut Errors) -> Profile {
    let handle = p.handle.trim().to_owned();
    if chars(&handle) > HANDLE_MAX {
        errors.insert("profile.handle".into(), "Handle is too long".into());
    }
    if !whole(p.followers) {
        errors.insert(
            "profile.followers".into(),
            "Followers must be a whole number".into(),
        );
    }
    if !whole(p.members) {
        errors.insert(
            "profile.members".into(),
            "Members must be a whole number".into(),
        );
    }
    if p.engagement_rate
        .is_some_and(|v| !v.is_finite() || !(0.0..=100.0).contains(&v))
    {
        errors.insert(
            "profile.engagementRate".into(),
            "Engagement rate must be a number from 0 to 100".into(),
        );
    }
    let rate_card = p.rate_card.trim().to_owned();
    if chars(&rate_card) > RATE_CARD_MAX {
        errors.insert("profile.rateCard".into(), "Rate card is too long".into());
    }
    let community_link = p.community_link.trim().to_owned();
    if chars(&community_link) > LINK_MAX {
        errors.insert("profile.communityLink".into(), "Link is too long".into());
    }
    let profile_links = clean_list(&p.profile_links);
    for (i, l) in profile_links.iter().enumerate() {
        if chars(l) > LINK_MAX || !(is_web_url(l) || l.to_lowercase().starts_with("www.")) {
            errors.insert(
                format!("profile.profileLinks.{i}"),
                "Enter a full link starting with https://".into(),
            );
        }
    }
    for (key, list) in [
        ("niches", &p.niches),
        ("collaborationTypes", &p.collaboration_types),
        ("interests", &p.interests),
        ("partnershipInterests", &p.partnership_interests),
    ] {
        if clean_list(list).len() > LIST_MAX {
            errors.insert(
                format!("profile.{key}"),
                format!("Keep it to {LIST_MAX} entries"),
            );
        }
    }
    Profile {
        handle,
        followers: non_negative(p.followers),
        engagement_rate: p.engagement_rate,
        niches: clean_list(&p.niches),
        profile_links,
        collaboration_types: clean_list(&p.collaboration_types),
        rate_card,
        community_type: p.community_type.trim().to_owned(),
        members: non_negative(p.members),
        meetup_frequency: p.meetup_frequency.trim().to_owned(),
        community_link,
        interests: clean_list(&p.interests),
        partnership_interests: clean_list(&p.partnership_interests),
        social_links: social_links(&p.social_links, errors),
        services: services(&p.services, errors),
    }
}

fn pick(value: &str, options: &[String], key: &str, message: &str, errors: &mut Errors) {
    if !value.is_empty() && !options.iter().any(|o| o == value) {
        errors.insert(key.into(), message.into());
    }
}

/// Checks a whole lead form and tidies it. Errors are keyed by form field (`contacts.0.phone`,
/// `profile.socialLinks.1.url`); the status and priority messages are Duncit's.
pub fn check(input: &LeadInput, c: &Choices) -> Result<LeadInput, Errors> {
    let mut errors = Errors::new();
    let name = input.name.split_whitespace().collect::<Vec<_>>().join(" ");
    let n = chars(&name);
    if n == 0 {
        errors.insert("name".into(), "Lead name is required".into());
    } else if n < NAME_MIN {
        errors.insert("name".into(), "Lead name is too short".into());
    } else if n > NAME_MAX {
        errors.insert("name".into(), "Lead name is too long".into());
    }
    let company = input.company.trim().to_owned();
    if chars(&company) > NAME_MAX {
        errors.insert("company".into(), "Company name is too long".into());
    }
    let category = input.category.trim().to_owned();
    if chars(&category) > CATEGORY_MAX {
        errors.insert("category".into(), "Category is too long".into());
    }
    let lead_type = input.lead_type.trim().to_owned();
    if lead_type.is_empty() {
        errors.insert("leadType".into(), "Pick the lead type".into());
    }
    pick(
        &lead_type,
        &c.lead_types,
        "leadType",
        "Pick one of the lead types",
        &mut errors,
    );
    let contacts: Vec<Contact> = input.contacts.iter().map(trim_contact).collect();
    contact_errors(&contacts, &mut errors);
    let website = input.website.trim().to_owned();
    if chars(&website) > LINK_MAX {
        errors.insert("website".into(), "Website is too long".into());
    } else if !urlish(&website) {
        errors.insert("website".into(), "Enter a valid website".into());
    }
    let social_profile = input.social_profile.trim().to_owned();
    link_field(
        &social_profile,
        "socialProfile",
        "This link is too long",
        &mut errors,
    );
    let map_link = input.map_link.trim().to_owned();
    if chars(&map_link) > LINK_MAX {
        errors.insert("mapLink".into(), "Map link is too long".into());
    }
    let platform = input.platform.trim().to_owned();
    pick(
        &platform,
        &c.platforms,
        "platform",
        "Pick one of the platforms",
        &mut errors,
    );
    let profile = profile(&input.profile, &mut errors);
    let tags = clean_tags(&input.tags);
    if tags.len() > TAGS_MAX {
        errors.insert("tags".into(), format!("Keep it to {TAGS_MAX} tags"));
    } else if tags.iter().any(|t| chars(t) > TAG_MAX) {
        errors.insert(
            "tags".into(),
            format!("Keep each tag under {TAG_MAX} characters"),
        );
    }
    let stage = input.pipeline_stage.trim().to_owned();
    if stage.is_empty() {
        errors.insert("pipelineStage".into(), "Lead status is required".into());
    }
    pick(
        &stage,
        &c.stages,
        "pipelineStage",
        "Pick one of the pipeline's stages.",
        &mut errors,
    );
    let priority = input.priority.trim().to_owned();
    if priority.is_empty() {
        errors.insert("priority".into(), "Priority is required".into());
    }
    pick(
        &priority,
        &c.priorities,
        "priority",
        "Pick high, medium or low",
        &mut errors,
    );
    let source = input.lead_source.trim().to_owned();
    pick(
        &source,
        &c.sources,
        "leadSource",
        "Pick one of the lead sources",
        &mut errors,
    );
    let lost_reason = input.lost_reason.trim().to_owned();
    pick(
        &lost_reason,
        &c.lost_reasons,
        "lostReason",
        "Pick one of the reasons",
        &mut errors,
    );
    let assignee = input.assignee.trim().to_lowercase();
    if !assignee.is_empty() && !is_email(&assignee) {
        errors.insert("assignee".into(), "Pick a member of the CRM team".into());
    }
    let follow_up = input.next_follow_up.trim().to_owned();
    let follow_up = follow_up.get(..10).unwrap_or(&follow_up).to_owned();
    if !follow_up.is_empty() && !is_date(&follow_up) {
        errors.insert("nextFollowUp".into(), "Pick a date".into());
    }
    if input.value.is_some_and(|v| !v.is_finite() || v < 0.0) {
        errors.insert("value".into(), "Expected value cannot be negative".into());
    }
    let notes = input.notes.trim().to_owned();
    if chars(&notes) > NOTES_MAX {
        errors.insert("notes".into(), "Notes are too long".into());
    }
    if !errors.is_empty() {
        return Err(errors);
    }
    Ok(LeadInput {
        name,
        company,
        lead_type,
        category,
        contacts,
        website,
        social_profile,
        city: input.city.trim().to_owned(),
        area: input.area.trim().to_owned(),
        map_link,
        platform,
        profile,
        photo: input.photo.clone(),
        tags,
        custom_values: input.custom_values.clone(),
        pipeline_stage: stage,
        priority,
        lead_source: source,
        assignee,
        owner: input.owner.trim().to_owned(),
        next_follow_up: follow_up,
        value: input.value.map(|v| (v * 100.0).round() / 100.0),
        do_not_contact: input.do_not_contact,
        lost_reason,
        notes,
    })
}

fn opt_text(s: &str) -> Value {
    if s.is_empty() { Value::Null } else { json!(s) }
}

/// The record values of a checked lead (`custom` is the checked custom values; `status` the summary status).
pub fn to_values(l: &LeadInput, custom: &Map<String, Value>, status: &str) -> Map<String, Value> {
    let primary = l.contacts.first().cloned().unwrap_or_default();
    let contacts: Vec<&Contact> = l
        .contacts
        .iter()
        .filter(|c| *c != &Contact::default())
        .collect();
    let profile = serde_json::to_value(&l.profile).unwrap_or(Value::Null);
    let profile_blank = l.profile == Profile::default();
    let mut v = Map::new();
    v.insert("name".into(), json!(l.name));
    v.insert("company".into(), opt_text(&l.company));
    v.insert("leadType".into(), json!(l.lead_type));
    v.insert("category".into(), opt_text(&l.category));
    v.insert(
        "contacts".into(),
        if contacts.is_empty() {
            Value::Null
        } else {
            json!(serde_json::to_string(&contacts).unwrap_or_default())
        },
    );
    v.insert("email".into(), opt_text(&primary.email.to_lowercase()));
    v.insert("phone".into(), opt_text(&primary.phone));
    v.insert("whatsapp".into(), opt_text(&primary.whatsapp));
    v.insert("website".into(), opt_text(&l.website));
    v.insert("socialProfile".into(), opt_text(&l.social_profile));
    v.insert("city".into(), opt_text(&l.city));
    v.insert("area".into(), opt_text(&l.area));
    v.insert("mapLink".into(), opt_text(&l.map_link));
    v.insert("platform".into(), opt_text(&l.platform));
    v.insert(
        "profile".into(),
        if profile_blank {
            Value::Null
        } else {
            json!(profile.to_string())
        },
    );
    v.insert("photo".into(), l.photo.clone());
    v.insert(
        "tags".into(),
        if l.tags.is_empty() {
            Value::Null
        } else {
            json!(l.tags)
        },
    );
    v.insert(
        "customFields".into(),
        if custom.is_empty() {
            Value::Null
        } else {
            json!(Value::Object(custom.clone()).to_string())
        },
    );
    v.insert("pipelineStage".into(), json!(l.pipeline_stage));
    v.insert("stage".into(), json!(status));
    v.insert("priority".into(), json!(l.priority));
    v.insert("leadSource".into(), opt_text(&l.lead_source));
    v.insert("assignee".into(), opt_text(&l.assignee));
    v.insert("owner".into(), opt_text(&l.owner));
    v.insert("nextFollowUp".into(), opt_text(&l.next_follow_up));
    v.insert("value".into(), l.value.map_or(Value::Null, |n| json!(n)));
    v.insert("doNotContact".into(), json!(l.do_not_contact));
    v.insert("lostReason".into(), opt_text(&l.lost_reason));
    v.insert("notes".into(), opt_text(&l.notes));
    v
}

fn json_text<T: for<'de> Deserialize<'de> + Default>(values: &Map<String, Value>, key: &str) -> T {
    text(values, key)
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

/// The lead's profile JSON.
pub fn profile_of(values: &Map<String, Value>) -> Profile {
    json_text(values, "profile")
}

/// The lead's contact rows; a lead saved before contact rows (or by the generic form) gets one row from its Email,
/// Phone and WhatsApp.
pub fn contacts_of(values: &Map<String, Value>) -> Vec<Contact> {
    let rows: Vec<Contact> = json_text(values, "contacts");
    if !rows.is_empty() {
        return rows;
    }
    vec![Contact {
        phone: text(values, "phone").unwrap_or_default(),
        whatsapp: text(values, "whatsapp").unwrap_or_default(),
        email: text(values, "email").unwrap_or_default(),
        ..Contact::default()
    }]
}

/// The form values of a stored lead.
pub fn input_of(values: &Map<String, Value>) -> LeadInput {
    let s = |k: &str| text(values, k).unwrap_or_default();
    LeadInput {
        name: s("name"),
        company: s("company"),
        lead_type: s("leadType"),
        category: s("category"),
        contacts: contacts_of(values),
        website: s("website"),
        social_profile: s("socialProfile"),
        city: s("city"),
        area: s("area"),
        map_link: s("mapLink"),
        platform: s("platform"),
        profile: profile_of(values),
        photo: values.get("photo").cloned().unwrap_or(Value::Null),
        tags: values
            .get("tags")
            .and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .filter_map(|t| t.as_str().map(str::to_owned))
                    .collect()
            })
            .unwrap_or_default(),
        custom_values: crate::rules::custom_values(values),
        pipeline_stage: s("pipelineStage"),
        priority: s("priority"),
        lead_source: s("leadSource"),
        assignee: s("assignee"),
        owner: s("owner"),
        next_follow_up: s("nextFollowUp"),
        value: values.get("value").and_then(Value::as_f64),
        do_not_contact: values.get("doNotContact").and_then(Value::as_bool) == Some(true),
        lost_reason: s("lostReason"),
        notes: s("notes"),
    }
}

/// `base` with the keys of `patch` laid over it (`profile` and `customValues` key by key), for partial updates.
pub fn merge(base: &LeadInput, patch: &Map<String, Value>) -> Result<LeadInput, String> {
    let mut v = serde_json::to_value(base).map_err(|e| e.to_string())?;
    let obj = v.as_object_mut().ok_or("not an object")?;
    for (k, val) in patch {
        match (k.as_str(), val, obj.get_mut(k)) {
            ("profile" | "customValues", Value::Object(p), Some(Value::Object(cur))) => {
                for (pk, pv) in p {
                    cur.insert(pk.clone(), pv.clone());
                }
            }
            _ => {
                obj.insert(k.clone(), val.clone());
            }
        }
    }
    serde_json::from_value(v).map_err(|e| format!("Check the lead's values: {e}"))
}

/// Identity values the duplicate check compares for a form: every contact phone (at least 7 digits) and email,
/// and the website, as lead values (`rules::identity_keys` reads `contacts`).
pub fn identity_values(contacts: &[Contact], website: &str) -> Map<String, Value> {
    let mut v = Map::new();
    v.insert(
        "contacts".into(),
        json!(serde_json::to_string(contacts).unwrap_or_default()),
    );
    if !website.trim().is_empty() {
        v.insert("website".into(), json!(website.trim()));
    }
    v
}

/// Which form field a duplicate points at: the contact row holding that phone or email, else the website.
pub fn duplicate_field(contacts: &[Contact], matched: &str, key: &str) -> String {
    for (i, c) in contacts.iter().enumerate() {
        match matched {
            "phone" => {
                if phone_key(&c.phone).as_deref() == Some(key) {
                    return format!("contacts.{i}.phone");
                }
                if phone_key(&c.whatsapp).as_deref() == Some(key) {
                    return format!("contacts.{i}.whatsapp");
                }
            }
            "email" if email_key(&c.email).as_deref() == Some(key) => {
                return format!("contacts.{i}.email");
            }
            _ => {}
        }
    }
    if matched == "website" {
        "website".into()
    } else {
        "contacts".into()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn choices() -> Choices {
        Choices {
            lead_types: vec!["business".into(), "creator".into()],
            priorities: vec!["high".into(), "medium".into(), "low".into()],
            sources: vec!["website".into()],
            platforms: vec!["instagram".into()],
            lost_reasons: vec!["price".into()],
            stages: vec!["new".into(), "contacted".into()],
        }
    }

    fn good() -> LeadInput {
        LeadInput {
            name: "  Riya   Runs ".into(),
            lead_type: "creator".into(),
            contacts: vec![Contact {
                name: "Riya".into(),
                phone: "+91 98765 43210".into(),
                email: "Riya@Example.com".into(),
                ..Contact::default()
            }],
            pipeline_stage: "new".into(),
            priority: "medium".into(),
            tags: vec!["Fitness".into(), " fitness ".into(), String::new()],
            ..LeadInput::default()
        }
    }

    #[test]
    fn a_good_lead_is_tidied() {
        let out = check(&good(), &choices()).unwrap();
        assert_eq!(out.name, "Riya Runs");
        assert_eq!(out.tags, vec!["fitness"]);
        let v = to_values(&out, &Map::new(), "new");
        assert_eq!(v["email"], "riya@example.com");
        assert_eq!(v["phone"], "+91 98765 43210");
        assert_eq!(v["profile"], Value::Null);
        let back = input_of(&v);
        assert_eq!(back.contacts[0].name, "Riya");
        assert_eq!(back.tags, vec!["fitness"]);
    }

    #[test]
    fn names_status_and_priority_follow_duncit() {
        let mut l = good();
        l.name = "R".into();
        l.pipeline_stage = String::new();
        l.priority = String::new();
        let e = check(&l, &choices()).unwrap_err();
        assert_eq!(e["name"], "Lead name is too short");
        assert_eq!(e["pipelineStage"], "Lead status is required");
        assert_eq!(e["priority"], "Priority is required");
        l.name = "x".repeat(121);
        l.pipeline_stage = "won".into();
        let e = check(&l, &choices()).unwrap_err();
        assert_eq!(e["name"], "Lead name is too long");
        assert_eq!(e["pipelineStage"], "Pick one of the pipeline's stages.");
        l.name = "   ".into();
        assert_eq!(
            check(&l, &choices()).unwrap_err()["name"],
            "Lead name is required"
        );
    }

    #[test]
    fn contacts_are_checked_row_by_row() {
        let mut l = good();
        l.contacts = vec![];
        assert_eq!(
            check(&l, &choices()).unwrap_err()["contacts"],
            "Add at least one contact"
        );
        l.contacts = vec![
            Contact {
                phone: "98765 43210".into(),
                email: "a@x.com".into(),
                ..Contact::default()
            },
            Contact {
                name: "n".repeat(81),
                role: "r".repeat(81),
                phone: "+91-98765-43210".into(),
                whatsapp: "12ab".into(),
                email: "A@X.com".into(),
            },
            Contact {
                email: "nope".into(),
                phone: "123".into(),
                ..Contact::default()
            },
        ];
        let e = check(&l, &choices()).unwrap_err();
        assert_eq!(e["contacts.1.name"], "Name is too long");
        assert_eq!(e["contacts.1.role"], "Role is too long");
        assert_eq!(
            e["contacts.1.phone"],
            "This number is already on another contact of this lead"
        );
        assert_eq!(e["contacts.1.whatsapp"], "Enter a valid number");
        assert_eq!(
            e["contacts.1.email"],
            "This email is already on another contact of this lead"
        );
        assert_eq!(e["contacts.2.email"], "Enter a valid email");
        assert_eq!(e["contacts.2.phone"], "Enter a valid number");
        assert!(valid_phone(""));
        assert!(!valid_phone("+91 98765 43210 1234567"));
    }

    #[test]
    fn links_services_and_reach() {
        let mut l = good();
        l.website = "acme.com".into();
        l.social_profile = "javascript:alert(1)".into();
        l.map_link = "x".repeat(2049);
        l.profile = Profile {
            handle: "h".repeat(81),
            followers: Some(1.5),
            members: Some(-2.0),
            engagement_rate: Some(101.0),
            rate_card: "r".repeat(501),
            social_links: vec![
                SocialLink::default(),
                SocialLink {
                    name: "YouTube".into(),
                    url: String::new(),
                },
                SocialLink {
                    name: "n".repeat(61),
                    url: "ftp://x".into(),
                },
            ],
            services: vec![
                Service::default(),
                Service {
                    service: "Other".into(),
                    description: "d".repeat(501),
                    ..Service::default()
                },
            ],
            profile_links: vec!["nope".into()],
            ..Profile::default()
        };
        let e = check(&l, &choices()).unwrap_err();
        assert_eq!(e["website"], "Enter a valid website");
        assert_eq!(
            e["socialProfile"],
            "Enter a full link starting with https://"
        );
        assert_eq!(e["mapLink"], "Map link is too long");
        assert_eq!(e["profile.handle"], "Handle is too long");
        assert_eq!(e["profile.followers"], "Followers must be a whole number");
        assert_eq!(e["profile.members"], "Members must be a whole number");
        assert_eq!(
            e["profile.engagementRate"],
            "Engagement rate must be a number from 0 to 100"
        );
        assert_eq!(e["profile.rateCard"], "Rate card is too long");
        // The blank social row is dropped, so the named one is row 0.
        assert_eq!(e["profile.socialLinks.0.url"], "Add the link for this name");
        assert_eq!(
            e["profile.socialLinks.1.name"],
            "Keep the name under 60 characters"
        );
        assert_eq!(
            e["profile.socialLinks.1.url"],
            "Enter a full link starting with https://"
        );
        assert_eq!(e["profile.services.0.service"], "Pick a service");
        assert_eq!(
            e["profile.services.1.customName"],
            "Enter a custom service name"
        );
        assert_eq!(
            e["profile.services.1.description"],
            "Description is too long"
        );
        assert_eq!(
            e["profile.profileLinks.0"],
            "Enter a full link starting with https://"
        );
        let many = vec![
            SocialLink {
                name: "x".into(),
                url: "https://x.com".into()
            };
            21
        ];
        let mut l = good();
        l.profile.social_links = many;
        assert_eq!(
            check(&l, &choices()).unwrap_err()["profile.socialLinks"],
            "Up to 20 social links"
        );
    }

    #[test]
    fn choices_dates_and_numbers() {
        let mut l = good();
        l.lead_type = "alien".into();
        l.platform = "myspace".into();
        l.lead_source = "tv".into();
        l.lost_reason = "mood".into();
        l.assignee = "not an email".into();
        l.next_follow_up = "tomorrow".into();
        l.value = Some(-1.0);
        let e = check(&l, &choices()).unwrap_err();
        for k in [
            "leadType",
            "platform",
            "leadSource",
            "lostReason",
            "assignee",
            "nextFollowUp",
            "value",
        ] {
            assert!(e.contains_key(k), "{k}");
        }
        let mut l = good();
        l.next_follow_up = "2026-12-20T00:00:00.000Z".into();
        l.value = Some(10.456);
        l.profile.followers = Some(1200.0);
        let out = check(&l, &choices()).unwrap();
        assert_eq!(out.next_follow_up, "2026-12-20");
        assert_eq!(out.value, Some(10.46));
        let v = to_values(&out, &Map::new(), "new");
        assert_eq!(profile_of(&v).followers, Some(1200.0));
    }

    #[test]
    fn merging_and_legacy_contacts() {
        let mut stored = Map::new();
        stored.insert("name".into(), json!("Old"));
        stored.insert("phone".into(), json!("+91 90000 00000"));
        let base = input_of(&stored);
        assert_eq!(base.contacts[0].phone, "+91 90000 00000");
        let mut patch = Map::new();
        patch.insert("priority".into(), json!("high"));
        patch.insert("profile".into(), json!({ "handle": "@old" }));
        let m = merge(&base, &patch).unwrap();
        assert_eq!(m.priority, "high");
        assert_eq!(m.profile.handle, "@old");
        assert_eq!(m.name, "Old");
        let mut bad = Map::new();
        bad.insert("contacts".into(), json!("nope"));
        assert!(merge(&base, &bad).is_err());
    }

    #[test]
    fn duplicates_point_at_their_row() {
        let rows = vec![
            Contact::default(),
            Contact {
                phone: "+91 98765 43210".into(),
                whatsapp: "+91 90000 11111".into(),
                email: "a@x.com".into(),
                ..Contact::default()
            },
        ];
        assert_eq!(
            duplicate_field(&rows, "phone", "9876543210"),
            "contacts.1.phone"
        );
        assert_eq!(
            duplicate_field(&rows, "phone", "9000011111"),
            "contacts.1.whatsapp"
        );
        assert_eq!(
            duplicate_field(&rows, "email", "a@x.com"),
            "contacts.1.email"
        );
        assert_eq!(duplicate_field(&rows, "website", "x.com"), "website");
        assert_eq!(duplicate_field(&rows, "phone", "1111111111"), "contacts");
        let v = identity_values(&rows, " acme.com ");
        let keys = crate::rules::identity_keys(&v);
        assert!(keys.contains(&("website".into(), "acme.com".into())));
        assert!(keys.contains(&("email".into(), "a@x.com".into())));
        assert!(urlish("www.acme.com") && urlish("") && !urlish("acme.com"));
        assert!(is_web_url("https://acme.com") && !is_web_url("https://"));
    }
}
