//! Pure CRM rules besides scoring and stages: duplicate keys, email-template placeholders, email checks, custom
//! fields, the leads dashboard and moving leads between types. Tested here; the routes only read and write.

use portal_engine::values::is_email;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashMap};

/// A trimmed string value, or None when blank.
pub fn text(values: &Map<String, Value>, key: &str) -> Option<String> {
    values
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

// ---- Duplicates ----

/// The last ten digits of a phone number; None when it has fewer than 7 (or more than 15) digits.
pub fn phone_key(raw: &str) -> Option<String> {
    let digits: String = raw.chars().filter(char::is_ascii_digit).collect();
    if !(6..=15).contains(&digits.len()) {
        return None;
    }
    let key: String = digits
        .chars()
        .skip(digits.len().saturating_sub(10))
        .collect();
    (key.len() >= 7).then_some(key)
}

pub fn email_key(raw: &str) -> Option<String> {
    let e = raw.trim().to_lowercase();
    is_email(&e).then_some(e)
}

/// Host without `www.` plus path, lower case, trailing slashes dropped: "https://www.Acme.com/shop/" → "acme.com/shop".
pub fn website_key(raw: &str) -> Option<String> {
    let t = raw.trim();
    let with_scheme = if t.starts_with("http://") || t.starts_with("https://") {
        t.to_owned()
    } else {
        format!("https://{t}")
    };
    let url = url::Url::parse(&with_scheme).ok()?;
    if !matches!(url.scheme(), "http" | "https") {
        return None;
    }
    let host = url.host_str()?.to_lowercase();
    if !host.contains('.') {
        return None;
    }
    let host = host.strip_prefix("www.").unwrap_or(&host).to_owned();
    let path = url.path().trim_end_matches('/').to_lowercase();
    Some(format!("{host}{path}"))
}

/// The lead's contact rows (`contacts`, JSON text): objects, or none when absent or broken.
pub fn contact_rows(values: &Map<String, Value>) -> Vec<Map<String, Value>> {
    text(values, "contacts")
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default()
        .into_iter()
        .filter_map(|r| r.as_object().cloned())
        .collect()
}

/// Identity keys of a lead: `phone:…`, `email:…`, `web:…` (WhatsApp counts as a phone), from the primary fields and
/// every contact row.
pub fn identity_keys(values: &Map<String, Value>) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    let mut push = |kind: &str, key: Option<String>| {
        if let Some(k) = key
            && !out.iter().any(|(a, b)| a == kind && *b == k)
        {
            out.push((kind.to_owned(), k));
        }
    };
    let rows = contact_rows(values);
    for source in std::iter::once(values).chain(rows.iter()) {
        for field in ["phone", "whatsapp"] {
            push("phone", text(source, field).as_deref().and_then(phone_key));
        }
        push(
            "email",
            text(source, "email").as_deref().and_then(email_key),
        );
    }
    push(
        "website",
        text(values, "website").as_deref().and_then(website_key),
    );
    out
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Duplicate {
    pub id: String,
    pub name: String,
    /// phone | email | website
    pub matched: String,
    pub value: String,
}

/// The other leads sharing a phone, email or website with `values` (`exclude`: the lead itself).
pub fn duplicates<'a>(
    values: &Map<String, Value>,
    others: impl IntoIterator<Item = (&'a str, &'a Map<String, Value>)>,
    exclude: Option<&str>,
) -> Vec<Duplicate> {
    let mine = identity_keys(values);
    if mine.is_empty() {
        return Vec::new();
    }
    let mut out = Vec::new();
    for (id, other) in others {
        if Some(id) == exclude {
            continue;
        }
        let theirs = identity_keys(other);
        if let Some((kind, key)) = mine.iter().find(|k| theirs.contains(k)) {
            out.push(Duplicate {
                id: id.to_owned(),
                name: text(other, "name").unwrap_or_default(),
                matched: kind.clone(),
                value: key.clone(),
            });
        }
    }
    out
}

pub fn duplicate_message(d: &Duplicate) -> String {
    let what = match d.matched.as_str() {
        "phone" => "Phone number",
        "email" => "Email",
        _ => "Website",
    };
    format!(
        "{what} {} already belongs to the lead \"{}\". Each phone number, email and website can be on one lead only.",
        d.value, d.name
    )
}

// ---- Email templates ----

/// Every `{{ key }}` placeholder in `text`, in order, once each.
pub fn placeholders(text: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut rest = text;
    while let Some(start) = rest.find("{{") {
        let after = &rest[start + 2..];
        let Some(end) = after.find("}}") else { break };
        let inner = after[..end].trim();
        if !inner.is_empty()
            && !inner.contains(char::is_whitespace)
            && !inner.contains(['{', '}'])
            && !out.iter().any(|k| k == inner)
        {
            out.push(inner.to_owned());
        }
        rest = &after[end + 2..];
    }
    out
}

/// Fills `{{ key }}` from `vars`, up to four passes (a value may hold a placeholder); unfilled ones are removed.
pub fn render(text: &str, vars: &BTreeMap<String, String>) -> String {
    let mut out = text.to_owned();
    for _ in 0..4 {
        let keys = placeholders(&out);
        if keys.is_empty() {
            break;
        }
        let mut next = String::new();
        let mut rest = out.as_str();
        let mut changed = false;
        while let Some(start) = rest.find("{{") {
            next.push_str(&rest[..start]);
            let after = &rest[start + 2..];
            let Some(end) = after.find("}}") else {
                next.push_str(&rest[start..]);
                rest = "";
                break;
            };
            let key = after[..end].trim();
            match vars.get(key) {
                Some(v) => {
                    next.push_str(v);
                    changed = true;
                }
                None => next.push_str(&rest[start..start + 2 + end + 2]),
            }
            rest = &after[end + 2..];
        }
        next.push_str(rest);
        out = next;
        if !changed {
            break;
        }
    }
    // What no value filled is left out rather than shown as code.
    let mut clean = String::new();
    let mut rest = out.as_str();
    while let Some(start) = rest.find("{{") {
        clean.push_str(&rest[..start]);
        let after = &rest[start + 2..];
        match after.find("}}") {
            Some(end) if !after[..end].contains('{') => rest = &after[end + 2..],
            _ => {
                clean.push_str("{{");
                rest = after;
            }
        }
    }
    clean.push_str(rest);
    clean
}

/// The variables every template may use, filled from a lead.
pub const LEAD_VARIABLES: [&str; 12] = [
    "name",
    "first_name",
    "company",
    "email",
    "phone",
    "city",
    "area",
    "website",
    "stage",
    "lead_type",
    "owner",
    "sender_name",
];

/// A lead's values as template variables (custom fields as `custom.<key>`).
pub fn lead_variables(
    values: &Map<String, Value>,
    stage_name: &str,
    type_label: &str,
    sender: &str,
) -> BTreeMap<String, String> {
    let mut vars = BTreeMap::new();
    let mut put = |k: &str, v: Option<String>| {
        if let Some(v) = v {
            vars.insert(k.to_owned(), v);
        }
    };
    let name = text(values, "name");
    put(
        "first_name",
        name.as_ref()
            .and_then(|n| n.split_whitespace().next().map(str::to_owned)),
    );
    put("name", name);
    for k in [
        "company", "email", "phone", "city", "area", "website", "owner",
    ] {
        put(k, text(values, k));
    }
    put(
        "stage",
        Some(stage_name.to_owned()).filter(|s| !s.is_empty()),
    );
    put(
        "lead_type",
        Some(type_label.to_owned()).filter(|s| !s.is_empty()),
    );
    put(
        "sender_name",
        Some(sender.to_owned()).filter(|s| !s.is_empty()),
    );
    for (k, v) in custom_values(values) {
        let shown = match v {
            Value::String(s) => s,
            Value::Bool(b) => {
                if b {
                    "Yes".into()
                } else {
                    "No".into()
                }
            }
            Value::Array(a) => a
                .iter()
                .filter_map(Value::as_str)
                .collect::<Vec<_>>()
                .join(", "),
            Value::Null => continue,
            other => other.to_string(),
        };
        vars.insert(format!("custom.{k}"), shown);
    }
    vars
}

// ---- Custom (dynamic) fields ----

pub const FIELD_KINDS: [&str; 6] = ["text", "textarea", "number", "boolean", "date", "select"];
pub const MAX_CUSTOM_FIELDS: usize = 40;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FieldOption {
    pub value: String,
    pub label: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomField {
    #[serde(default)]
    pub key: String,
    pub label: String,
    pub kind: String,
    #[serde(default)]
    pub options: Vec<FieldOption>,
    #[serde(default)]
    pub multi: bool,
    #[serde(default)]
    pub placeholder: String,
    #[serde(default)]
    pub default_value: String,
    #[serde(default)]
    pub hint: String,
    /// Lead types it shows on; empty means every type.
    #[serde(default)]
    pub lead_types: Vec<String>,
    #[serde(default)]
    pub required: bool,
    #[serde(default = "yes")]
    pub active: bool,
}

const fn yes() -> bool {
    true
}

/// "Budget Band" → "budget_band".
pub fn field_key(label: &str) -> String {
    let mut out = String::new();
    let mut gap = false;
    for c in label.trim().to_lowercase().chars() {
        if c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' {
            if gap && !out.is_empty() {
                out.push('_');
            }
            gap = false;
            out.push(c);
        } else {
            gap = true;
        }
    }
    out.trim_matches('_').chars().take(40).collect()
}

/// Checks and tidies the whole list: keys from labels for new fields (kept for old ones), options cleaned.
/// Errors are keyed `<index>.<field>`, plus `_` for the list.
pub fn clean_fields(
    fields: &[CustomField],
    lead_types: &[String],
) -> Result<Vec<CustomField>, BTreeMap<String, String>> {
    let mut errors = BTreeMap::new();
    if fields.len() > MAX_CUSTOM_FIELDS {
        errors.insert(
            "_".into(),
            format!("Keep it to {MAX_CUSTOM_FIELDS} custom fields."),
        );
    }
    let mut seen: HashMap<String, usize> = HashMap::new();
    let mut out = Vec::new();
    for (i, f) in fields.iter().enumerate() {
        let mut f = f.clone();
        f.label = f.label.trim().to_owned();
        if f.label.is_empty() {
            errors.insert(format!("{i}.label"), "Label is required".into());
        } else if f.label.chars().count() > 80 {
            errors.insert(
                format!("{i}.label"),
                "Keep the label under 80 characters".into(),
            );
        }
        if f.key.is_empty() {
            f.key = field_key(&f.label);
            if f.key.is_empty() && !f.label.is_empty() {
                errors.insert(
                    format!("{i}.label"),
                    "Label must contain letters or numbers.".into(),
                );
            }
        }
        if !f.key.is_empty()
            && let Some(first) = seen.insert(f.key.clone(), i)
        {
            errors.insert(
                format!("{i}.label"),
                format!("Field {} already uses the key \"{}\".", first + 1, f.key),
            );
        }
        if !FIELD_KINDS.contains(&f.kind.as_str()) {
            errors.insert(format!("{i}.kind"), "Pick a field type".into());
        }
        if let Some(bad) = f.lead_types.iter().find(|t| !lead_types.contains(t)) {
            errors.insert(
                format!("{i}.leadTypes"),
                format!("\"{bad}\" is not a lead type."),
            );
        }
        if f.kind == "select" {
            f.options = f
                .options
                .iter()
                .map(|o| FieldOption {
                    value: o.value.trim().to_owned(),
                    label: if o.label.trim().is_empty() {
                        o.value.trim().to_owned()
                    } else {
                        o.label.trim().to_owned()
                    },
                })
                .filter(|o| !o.value.is_empty())
                .collect();
            if f.options.is_empty() {
                errors.insert(
                    format!("{i}.options"),
                    "Add at least one option for a Select field.".into(),
                );
            }
        } else {
            f.options = Vec::new();
            f.multi = false;
        }
        for (k, max) in [
            ("placeholder", &f.placeholder),
            ("defaultValue", &f.default_value),
            ("hint", &f.hint),
        ] {
            if max.chars().count() > 200 {
                errors.insert(format!("{i}.{k}"), "Keep this under 200 characters".into());
            }
        }
        out.push(f);
    }
    if errors.is_empty() {
        Ok(out)
    } else {
        Err(errors)
    }
}

/// The lead's custom field values (`customFields`, JSON text): an object, or empty when absent or broken.
pub fn custom_values(values: &Map<String, Value>) -> Map<String, Value> {
    text(values, "customFields")
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default()
}

/// Checks custom values against the fields of the lead's type; returns them tidy (unknown keys kept as they were,
/// so a field switched off or out of scope loses nothing). Errors are keyed by field key.
pub fn check_custom(
    fields: &[CustomField],
    lead_type: Option<&str>,
    input: &Map<String, Value>,
) -> Result<Map<String, Value>, BTreeMap<String, String>> {
    let mut errors = BTreeMap::new();
    let mut out = input.clone();
    for f in fields.iter().filter(|f| {
        f.active
            && (f.lead_types.is_empty()
                || lead_type.is_some_and(|t| f.lead_types.iter().any(|x| x == t)))
    }) {
        let v = input.get(&f.key).cloned().unwrap_or(Value::Null);
        let blank = match &v {
            Value::Null => true,
            Value::String(s) => s.trim().is_empty(),
            Value::Array(a) => a.is_empty(),
            _ => false,
        };
        if blank {
            out.remove(&f.key);
            if f.required {
                errors.insert(f.key.clone(), format!("{} is required", f.label));
            }
            continue;
        }
        let ok = match f.kind.as_str() {
            "number" => v.as_f64().is_some_and(f64::is_finite),
            "boolean" => v.is_boolean(),
            "date" => v.as_str().is_some_and(portal_engine::values::is_date),
            "select" if f.multi => v.as_array().is_some_and(|a| {
                a.iter().all(|x| {
                    x.as_str()
                        .is_some_and(|s| f.options.iter().any(|o| o.value == s))
                })
            }),
            "select" => v
                .as_str()
                .is_some_and(|s| f.options.iter().any(|o| o.value == s)),
            "textarea" => v.as_str().is_some_and(|s| s.chars().count() <= 5000),
            _ => v.as_str().is_some_and(|s| s.chars().count() <= 500),
        };
        if !ok {
            let message = match f.kind.as_str() {
                "number" => format!("{} must be a number", f.label),
                "boolean" => format!("{} must be yes or no", f.label),
                "date" => format!("{} must be a date", f.label),
                "select" => format!("Pick one of the options for {}", f.label),
                _ => format!("{} is too long", f.label),
            };
            errors.insert(f.key.clone(), message);
        } else if let Value::String(s) = &v {
            out.insert(f.key.clone(), json!(s.trim()));
        }
    }
    if errors.is_empty() {
        Ok(out)
    } else {
        Err(errors)
    }
}

// ---- Email checks ----

const ROLE_ACCOUNTS: [&str; 22] = [
    "admin",
    "billing",
    "contact",
    "enquiries",
    "enquiry",
    "hello",
    "help",
    "hr",
    "info",
    "jobs",
    "marketing",
    "noreply",
    "no-reply",
    "office",
    "orders",
    "sales",
    "support",
    "team",
    "careers",
    "accounts",
    "webmaster",
    "postmaster",
];
const DISPOSABLE: [&str; 14] = [
    "mailinator.com",
    "guerrillamail.com",
    "10minutemail.com",
    "tempmail.com",
    "temp-mail.org",
    "yopmail.com",
    "trashmail.com",
    "getnada.com",
    "sharklasers.com",
    "dispostable.com",
    "maildrop.cc",
    "throwawaymail.com",
    "fakeinbox.com",
    "mintemail.com",
];
const TYPOS: [(&str, &str); 10] = [
    ("gmial.com", "gmail.com"),
    ("gmai.com", "gmail.com"),
    ("gamil.com", "gmail.com"),
    ("gmail.co", "gmail.com"),
    ("gmail.con", "gmail.com"),
    ("hotmial.com", "hotmail.com"),
    ("yahooo.com", "yahoo.com"),
    ("yaho.com", "yahoo.com"),
    ("outlok.com", "outlook.com"),
    ("rediffmal.com", "rediffmail.com"),
];

/// What can be told about an address without asking any server.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmailFacts {
    pub email: String,
    pub valid_format: bool,
    pub domain: String,
    pub disposable: bool,
    pub role_account: bool,
    pub suggestion: Option<String>,
}

pub fn email_facts(raw: &str) -> EmailFacts {
    let email = raw.trim().to_lowercase();
    let valid_format = is_email(&email);
    let (local, domain) = email
        .rsplit_once('@')
        .map_or((String::new(), String::new()), |(l, d)| {
            (l.to_owned(), d.to_owned())
        });
    let suggestion = TYPOS
        .iter()
        .find(|(bad, _)| *bad == domain)
        .map(|(_, good)| format!("{local}@{good}"));
    EmailFacts {
        valid_format,
        disposable: DISPOSABLE.contains(&domain.as_str()),
        role_account: ROLE_ACCOUNTS.contains(&local.as_str()),
        suggestion,
        domain,
        email,
    }
}

/// valid | risky | invalid | unknown, from the facts and whether the domain takes mail (None: could not tell).
pub fn email_status(facts: &EmailFacts, has_mail_server: Option<bool>) -> &'static str {
    if !facts.valid_format {
        return "invalid";
    }
    match has_mail_server {
        Some(false) => "invalid",
        None => "unknown",
        Some(true) if facts.disposable || facts.role_account => "risky",
        Some(true) => "valid",
    }
}

// ---- Moving leads between types ----

/// The custom values a lead of `to` has no field for, as "Label: value" lines, and what stays.
pub fn carry_custom(
    fields: &[CustomField],
    to: &str,
    values: &Map<String, Value>,
) -> (Map<String, Value>, Vec<String>, Vec<String>) {
    let mut kept = Map::new();
    let mut lines = Vec::new();
    let mut labels = Vec::new();
    for (k, v) in custom_values(values) {
        let field = fields.iter().find(|f| f.key == k);
        let fits =
            field.is_some_and(|f| f.lead_types.is_empty() || f.lead_types.iter().any(|t| t == to));
        if fits || field.is_none() {
            kept.insert(k, v);
            continue;
        }
        let label = field.map_or_else(|| k.clone(), |f| f.label.clone());
        let shown = match &v {
            Value::String(s) => s.clone(),
            Value::Bool(true) => "Yes".into(),
            Value::Bool(false) => "No".into(),
            Value::Array(a) => a
                .iter()
                .map(|x| x.as_str().map_or_else(|| x.to_string(), str::to_owned))
                .collect::<Vec<_>>()
                .join(", "),
            other => other.to_string(),
        };
        lines.push(format!("- {label}: {shown}"));
        labels.push(label);
    }
    (kept, lines, labels)
}

/// The note added to a moved lead.
pub fn move_note(
    from: &str,
    to: &str,
    date: &str,
    actor: &str,
    reason: Option<&str>,
    carried: &[String],
) -> String {
    let mut note = format!("Moved from {from} to {to} on {date} by {actor}.");
    if let Some(r) = reason.filter(|r| !r.trim().is_empty()) {
        note.push_str(&format!("\nReason: {}", r.trim()));
    }
    if !carried.is_empty() {
        note.push_str(&format!(
            "\n{from} fields kept here:\n{}",
            carried.join("\n")
        ));
    }
    note
}

// ---- Leads dashboard ----

pub const NONE_KEY: &str = "__none";
pub const OTHER_KEY: &str = "__other";
pub const TOP: usize = 10;

/// The parts of a lead the dashboard reads.
#[derive(Debug, Clone, Default)]
pub struct LeadFacts {
    pub id: String,
    pub name: String,
    pub lead_type: String,
    pub stage: String,
    pub priority: String,
    pub source: String,
    pub city: String,
    pub owner: String,
    pub score: Option<f64>,
    pub qualification: String,
    pub next_follow_up: Option<String>,
    /// YYYY-MM-DD of `createdAt`.
    pub created_day: String,
    pub has_phone: bool,
    pub has_email: bool,
    pub has_social: bool,
    pub has_website: bool,
    /// The assignee's email ("" = unassigned).
    pub assignee: String,
    /// Milliseconds of `createdAt`.
    pub created_ms: i64,
    /// What the lead does or sells.
    pub category: String,
    /// The services offered (the catalogue title, or the own name of an "Other" row).
    pub services: Vec<String>,
    pub has_whatsapp: bool,
}

/// The names of the services in a lead's `profile` (Duncit `crmServiceLabel`: the free-text name of "Other").
pub fn services_of(values: &Map<String, Value>) -> Vec<String> {
    let profile: Value = match values.get("profile") {
        Some(Value::String(s)) => serde_json::from_str(s).unwrap_or(Value::Null),
        Some(v @ Value::Object(_)) => v.clone(),
        _ => Value::Null,
    };
    profile
        .get("services")
        .and_then(Value::as_array)
        .map(|rows| {
            rows.iter()
                .filter_map(|r| {
                    let service = r
                        .get("service")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .trim();
                    let name = if service == "Other" {
                        let own = r
                            .get("customName")
                            .and_then(Value::as_str)
                            .unwrap_or("")
                            .trim();
                        if own.is_empty() { "Other" } else { own }
                    } else {
                        service
                    };
                    (!name.is_empty()).then(|| name.to_owned())
                })
                .collect()
        })
        .unwrap_or_default()
}

fn ms_of(iso: &str) -> i64 {
    mongodb::bson::DateTime::parse_rfc3339_str(iso).map_or(0, |d| d.timestamp_millis())
}

impl LeadFacts {
    pub fn of(id: &str, values: &Map<String, Value>, created_at: &str) -> Self {
        let t = |k: &str| text(values, k).unwrap_or_default();
        Self {
            id: id.to_owned(),
            name: t("name"),
            lead_type: t("leadType"),
            stage: t("stage"),
            priority: t("priority"),
            source: t("leadSource"),
            city: t("city"),
            owner: t("owner"),
            score: values.get("score").and_then(Value::as_f64),
            qualification: t("qualification"),
            next_follow_up: text(values, "nextFollowUp"),
            created_day: created_at.get(..10).unwrap_or_default().to_owned(),
            has_phone: text(values, "phone").is_some() || text(values, "whatsapp").is_some(),
            has_email: text(values, "email").is_some(),
            has_social: text(values, "socialProfile").is_some(),
            has_website: text(values, "website").is_some(),
            assignee: t("assignee"),
            created_ms: ms_of(created_at),
            category: t("category"),
            services: services_of(values),
            has_whatsapp: text(values, "whatsapp").is_some(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Slice {
    pub key: String,
    pub count: usize,
}

/// The top ten named values by count, then one slice for the rest and one for leads with none. `fold`: one key
/// per value whatever its letter case, named by the spelling most leads use.
pub fn top_slices<'a>(values: impl IntoIterator<Item = &'a str>, fold: bool) -> Vec<Slice> {
    let mut spellings: BTreeMap<String, BTreeMap<String, usize>> = BTreeMap::new();
    for v in values {
        let key = if fold { v.to_lowercase() } else { v.to_owned() };
        *spellings
            .entry(key)
            .or_default()
            .entry(v.to_owned())
            .or_default() += 1;
    }
    let blank = spellings.remove("").map_or(0, |m| m.values().sum());
    let mut named: Vec<Slice> = spellings
        .into_values()
        .map(|counts| {
            let mut ranked: Vec<(String, usize)> = counts.into_iter().collect();
            ranked.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
            Slice {
                key: ranked[0].0.clone(),
                count: ranked.iter().map(|r| r.1).sum(),
            }
        })
        .collect();
    named.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.key.cmp(&b.key)));
    let rest: usize = named.iter().skip(TOP).map(|s| s.count).sum();
    named.truncate(TOP);
    if rest > 0 {
        named.push(Slice {
            key: OTHER_KEY.into(),
            count: rest,
        });
    }
    if blank > 0 {
        named.push(Slice {
            key: NONE_KEY.into(),
            count: blank,
        });
    }
    named
}

/// The leads dashboard: totals, per type, per stage (in pipeline order), priorities, sources, cities, quality bands,
/// follow-ups, ages, contact coverage, owners and a 30-day trend. `outcome` answers a stage key's outcome.
#[allow(clippy::too_many_lines, clippy::cast_precision_loss)]
pub fn dashboard(
    leads: &[LeadFacts],
    stages: &[crate::stages::Stage],
    types: &[(String, String)],
    today: &str,
) -> Value {
    use crate::stages::{average, ratio};
    let outcome = |key: &str| {
        stages
            .iter()
            .find(|s| s.key == key)
            .map_or("open", |s| s.outcome.as_str())
    };
    let is_open = |l: &LeadFacts| outcome(&l.stage) == "open";
    let won = leads.iter().filter(|l| outcome(&l.stage) == "won").count();
    let lost = leads.iter().filter(|l| outcome(&l.stage) == "lost").count();
    let open: Vec<&LeadFacts> = leads.iter().filter(|l| is_open(l)).collect();
    let overdue = |l: &LeadFacts| l.next_follow_up.as_deref().is_some_and(|d| d < today);
    let scored: Vec<f64> = leads.iter().filter_map(|l| l.score).collect();

    let by_type: Vec<Value> = types
        .iter()
        .map(|(value, label)| {
            let mine: Vec<&LeadFacts> = leads.iter().filter(|l| &l.lead_type == value).collect();
            let w = mine.iter().filter(|l| outcome(&l.stage) == "won").count();
            let scores: Vec<f64> = mine.iter().filter_map(|l| l.score).collect();
            json!({
                "leadType": value, "label": label, "total": mine.len(),
                "open": mine.iter().filter(|l| is_open(l)).count(), "won": w,
                "lost": mine.iter().filter(|l| outcome(&l.stage) == "lost").count(),
                "conversionRate": ratio(w, mine.len()),
                "avgQualityScore": average(scores.iter().sum(), scores.len()),
            })
        })
        .collect();

    let mut stage_rows: Vec<Value> = stages
        .iter()
        .map(|s| json!({ "key": s.key, "name": s.name, "tone": s.tone, "outcome": s.outcome, "count": leads.iter().filter(|l| l.stage == s.key).count() }))
        .collect();
    for slice in top_slices(
        leads
            .iter()
            .filter(|l| !stages.iter().any(|s| s.key == l.stage))
            .map(|l| l.stage.as_str()),
        false,
    ) {
        let key = if slice.key.is_empty() {
            NONE_KEY.to_owned()
        } else {
            slice.key
        };
        stage_rows.push(json!({ "key": key, "name": key, "tone": "neutral", "outcome": "open", "count": slice.count }));
    }

    let priorities: Vec<Slice> = ["high", "medium", "low"]
        .into_iter()
        .map(|p| Slice {
            key: p.into(),
            count: leads.iter().filter(|l| l.priority == p).count(),
        })
        .chain(
            std::iter::once(Slice {
                key: NONE_KEY.into(),
                count: leads.iter().filter(|l| l.priority.is_empty()).count(),
            })
            .filter(|s| s.count > 0),
        )
        .collect();

    let bands = ["0-19", "20-39", "40-59", "60-79", "80-100"];
    let mut band_counts = [0_usize; 5];
    for s in &scored {
        #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
        let i = ((s / 20.0).floor() as usize).min(4);
        band_counts[i] += 1;
    }
    let mut quality_bands: Vec<Slice> = bands
        .iter()
        .zip(band_counts)
        .map(|(k, c)| Slice {
            key: (*k).into(),
            count: c,
        })
        .collect();
    quality_bands.push(Slice {
        key: "unscored".into(),
        count: leads.len() - scored.len(),
    });

    let follow = |key: &str| -> usize {
        open.iter()
            .filter(|l| match (key, l.next_follow_up.as_deref()) {
                ("overdue", Some(d)) => d < today,
                ("today", Some(d)) => d == today,
                ("upcoming", Some(d)) => d > today,
                ("none", None) => true,
                _ => false,
            })
            .count()
    };
    let age_of = |l: &LeadFacts| {
        portal_engine::calendar::day_number(today)
            .zip(portal_engine::calendar::day_number(&l.created_day))
            .map_or(0, |(a, b)| a - b)
    };
    let ages: Vec<Slice> = [
        ("d0-7", 0, 7),
        ("d8-30", 8, 30),
        ("d31-90", 31, 90),
        ("d90-plus", 91, i64::MAX),
    ]
    .into_iter()
    .map(|(k, lo, hi)| Slice {
        key: k.into(),
        count: leads
            .iter()
            .filter(|l| (lo..=hi).contains(&age_of(l)))
            .count(),
    })
    .collect();

    let mut owners: BTreeMap<String, (usize, usize, usize, usize)> = BTreeMap::new();
    for l in leads.iter().filter(|l| !l.owner.is_empty()) {
        let o = owners.entry(l.owner.clone()).or_default();
        o.0 += 1;
        if is_open(l) {
            o.1 += 1;
            if overdue(l) {
                o.3 += 1;
            }
        }
        if outcome(&l.stage) == "won" {
            o.2 += 1;
        }
    }
    let mut owner_rows: Vec<(String, (usize, usize, usize, usize))> = owners.into_iter().collect();
    owner_rows.sort_by(|a, b| {
        b.1.0
            .cmp(&a.1.0)
            .then(b.1.1.cmp(&a.1.1))
            .then(a.0.cmp(&b.0))
    });
    owner_rows.truncate(TOP);

    let trend: Vec<Value> = (0..30)
        .rev()
        .map(|back| {
            let day = portal_engine::calendar::add_days(today, -back);
            let added: Vec<&LeadFacts> = leads.iter().filter(|l| l.created_day == day).collect();
            json!({ "day": day, "total": added.len(), "won": added.iter().filter(|l| outcome(&l.stage) == "won").count() })
        })
        .collect();

    let follow_ups: Vec<Slice> = ["overdue", "today", "upcoming", "none"]
        .iter()
        .map(|k| Slice {
            key: (*k).into(),
            count: follow(k),
        })
        .collect();
    json!({
        "totals": {
            "total": leads.len(), "open": open.len(), "won": won, "lost": lost,
            "conversionRate": ratio(won, leads.len()), "winRate": ratio(won, won + lost),
            "unassigned": leads.iter().filter(|l| l.owner.is_empty()).count(),
            "highPriority": leads.iter().filter(|l| l.priority == "high").count(),
            "overdueFollowUps": open.iter().filter(|l| overdue(l)).count(),
            "scored": scored.len(),
            "qualified": leads.iter().filter(|l| l.qualification == "qualified").count(),
            "avgQualityScore": average(scored.iter().sum(), scored.len()),
        },
        "byType": by_type,
        "stages": stage_rows,
        "priorities": priorities,
        "sources": top_slices(leads.iter().map(|l| l.source.as_str()), false),
        "cities": top_slices(leads.iter().map(|l| l.city.as_str()), true),
        "qualityBands": quality_bands,
        "followUps": follow_ups,
        "ages": ages,
        "contact": {
            "withPhone": leads.iter().filter(|l| l.has_phone).count(),
            "withEmail": leads.iter().filter(|l| l.has_email).count(),
            "withSocial": leads.iter().filter(|l| l.has_social).count(),
            "withWebsite": leads.iter().filter(|l| l.has_website).count(),
        },
        "owners": owner_rows.into_iter().map(|(o, (t, op, w, od))| json!({ "owner": o, "total": t, "open": op, "won": w, "overdue": od })).collect::<Vec<_>>(),
        "trend": trend,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vals(v: Value) -> Map<String, Value> {
        v.as_object().unwrap().clone()
    }

    #[test]
    fn duplicate_keys_are_normalised() {
        assert_eq!(phone_key("+91 98765-43210").as_deref(), Some("9876543210"));
        assert_eq!(phone_key("12345"), None);
        assert_eq!(phone_key("1234567"), Some("1234567".into()));
        assert_eq!(
            email_key(" Asha@Acme.COM ").as_deref(),
            Some("asha@acme.com")
        );
        assert_eq!(email_key("nope"), None);
        assert_eq!(
            website_key("https://www.Acme.com/Shop/").as_deref(),
            Some("acme.com/shop")
        );
        assert_eq!(website_key("acme.com").as_deref(), Some("acme.com"));
        assert_eq!(website_key("localhost"), None);
        assert_eq!(website_key("ftp://acme.com"), None);
    }

    #[test]
    fn finds_leads_sharing_a_phone_email_or_website() {
        let me = vals(json!({ "name": "New", "phone": "098765 43210", "website": "acme.com" }));
        let a = vals(json!({ "name": "Asha", "whatsapp": "+91 9876543210" }));
        let b = vals(json!({ "name": "Ravi", "website": "https://www.acme.com/" }));
        let c = vals(json!({ "name": "Meera", "email": "m@x.com" }));
        let found = duplicates(
            &me,
            [("a", &a), ("b", &b), ("c", &c), ("me", &me)],
            Some("me"),
        );
        assert_eq!(
            found
                .iter()
                .map(|d| (d.id.as_str(), d.matched.as_str()))
                .collect::<Vec<_>>(),
            [("a", "phone"), ("b", "website")]
        );
        assert_eq!(
            duplicate_message(&found[0]),
            "Phone number 9876543210 already belongs to the lead \"Asha\". Each phone number, email and website can be on one lead only."
        );
        assert!(duplicates(&vals(json!({ "name": "x" })), [("a", &a)], None).is_empty());
    }

    #[test]
    fn placeholders_and_rendering() {
        assert_eq!(
            placeholders("Hi {{ name }}, {{city}} and {{ name }} {{ bad key }}"),
            ["name", "city"]
        );
        let vars: BTreeMap<String, String> = [("name", "Asha"), ("greeting", "Hello {{ name }}")]
            .into_iter()
            .map(|(a, b)| (a.into(), b.into()))
            .collect();
        assert_eq!(
            render("{{greeting}}! From {{ missing }}us.", &vars),
            "Hello Asha! From us."
        );
        assert_eq!(render("no placeholders", &vars), "no placeholders");
        assert_eq!(render("{{ name", &vars), "{{ name");
    }

    #[test]
    fn lead_variables_fill_from_values_and_custom_fields() {
        let v = vals(
            json!({ "name": "Asha Rao", "city": "Pune", "customFields": "{\"budget\":\"10k\",\"vip\":true,\"tags\":[\"a\",\"b\"]}" }),
        );
        let vars = lead_variables(&v, "New", "Business", "Team");
        assert_eq!(vars["first_name"], "Asha");
        assert_eq!(vars["stage"], "New");
        assert_eq!(vars["custom.budget"], "10k");
        assert_eq!(vars["custom.vip"], "Yes");
        assert_eq!(vars["custom.tags"], "a, b");
        assert!(!vars.contains_key("email"));
    }

    fn field(label: &str, kind: &str) -> CustomField {
        CustomField {
            key: String::new(),
            label: label.into(),
            kind: kind.into(),
            options: vec![],
            multi: false,
            placeholder: String::new(),
            default_value: String::new(),
            hint: String::new(),
            lead_types: vec![],
            required: false,
            active: true,
        }
    }

    #[test]
    fn custom_fields_are_checked_and_keyed() {
        let types = vec!["business".to_owned(), "partner".to_owned()];
        let mut sel = field("Budget Band", "select");
        sel.options = vec![
            FieldOption {
                value: " low ".into(),
                label: String::new(),
            },
            FieldOption {
                value: String::new(),
                label: "x".into(),
            },
        ];
        let out = clean_fields(&[sel, field("Size", "number")], &types).unwrap();
        assert_eq!(out[0].key, "budget_band");
        assert_eq!(
            out[0].options,
            vec![FieldOption {
                value: "low".into(),
                label: "low".into()
            }]
        );
        let mut empty_sel = field("Tier", "select");
        empty_sel.lead_types = vec!["alien".into()];
        let errs = clean_fields(
            &[
                field("", "text"),
                field("!!!", "text"),
                empty_sel,
                field("Size", "number"),
                field("size", "colour"),
            ],
            &types,
        )
        .unwrap_err();
        assert_eq!(errs["0.label"], "Label is required");
        assert_eq!(errs["1.label"], "Label must contain letters or numbers.");
        assert_eq!(
            errs["2.options"],
            "Add at least one option for a Select field."
        );
        assert_eq!(errs["2.leadTypes"], "\"alien\" is not a lead type.");
        assert_eq!(errs["4.label"], "Field 4 already uses the key \"size\".");
        assert_eq!(errs["4.kind"], "Pick a field type");
    }

    #[test]
    fn custom_values_follow_their_fields() {
        let mut size = field("Size", "number");
        size.key = "size".into();
        size.required = true;
        let mut tier = field("Tier", "select");
        tier.key = "tier".into();
        tier.options = vec![FieldOption {
            value: "gold".into(),
            label: "Gold".into(),
        }];
        tier.lead_types = vec!["partner".into()];
        let fields = [size, tier];
        let errs =
            check_custom(&fields, Some("partner"), &vals(json!({ "tier": "silver" }))).unwrap_err();
        assert_eq!(errs["size"], "Size is required");
        assert_eq!(errs["tier"], "Pick one of the options for Tier");
        // Out of scope for a business lead: the tier is not checked and kept as it was.
        let ok = check_custom(
            &fields,
            Some("business"),
            &vals(json!({ "size": 12, "tier": "silver", "old": "x" })),
        )
        .unwrap();
        assert_eq!(
            ok,
            vals(json!({ "size": 12, "tier": "silver", "old": "x" }))
        );
        assert_eq!(
            custom_values(&vals(json!({ "customFields": "not json" }))),
            Map::new()
        );
    }

    #[test]
    fn email_checks() {
        let f = email_facts(" Info@Gmial.com ");
        assert_eq!(
            (
                f.email.as_str(),
                f.valid_format,
                f.role_account,
                f.disposable
            ),
            ("info@gmial.com", true, true, false)
        );
        assert_eq!(f.suggestion.as_deref(), Some("info@gmail.com"));
        assert_eq!(email_status(&f, Some(true)), "risky");
        let ok = email_facts("asha@acme.com");
        assert_eq!(email_status(&ok, Some(true)), "valid");
        assert_eq!(email_status(&ok, Some(false)), "invalid");
        assert_eq!(email_status(&ok, None), "unknown");
        assert!(email_facts("x@mailinator.com").disposable);
        assert_eq!(
            email_status(&email_facts("not an email"), Some(true)),
            "invalid"
        );
    }

    #[test]
    fn moving_keeps_what_the_new_type_cannot_show_in_the_notes() {
        let mut tier = field("Tier", "select");
        tier.key = "tier".into();
        tier.lead_types = vec!["partner".into()];
        let mut size = field("Size", "number");
        size.key = "size".into();
        let v = vals(json!({ "customFields": "{\"tier\":\"gold\",\"size\":3,\"gone\":\"x\"}" }));
        let (kept, lines, labels) = carry_custom(&[tier, size], "business", &v);
        assert_eq!(kept, vals(json!({ "size": 3, "gone": "x" })));
        assert_eq!(lines, ["- Tier: gold"]);
        assert_eq!(labels, ["Tier"]);
        assert_eq!(
            move_note(
                "Partner",
                "Business",
                "2026-12-12",
                "asha@acme.com",
                Some(" wrong type "),
                &lines
            ),
            "Moved from Partner to Business on 2026-12-12 by asha@acme.com.\nReason: wrong type\nPartner fields kept here:\n- Tier: gold"
        );
    }

    #[test]
    fn slices() {
        let s = top_slices(["Pune", "pune", "PUNE", "Delhi", ""], true);
        assert_eq!(
            s,
            vec![
                Slice {
                    key: "PUNE".into(),
                    count: 3
                },
                Slice {
                    key: "Delhi".into(),
                    count: 1
                },
                Slice {
                    key: NONE_KEY.into(),
                    count: 1
                }
            ]
        );
        let many: Vec<String> = (0..12).map(|i| format!("s{i:02}")).collect();
        let s = top_slices(many.iter().map(String::as_str), false);
        assert_eq!(s.len(), 11);
        assert_eq!(
            s[10],
            Slice {
                key: OTHER_KEY.into(),
                count: 2
            }
        );
    }

    #[test]
    fn the_dashboard_adds_up() {
        let stages = crate::stages::defaults();
        let lead = |stage: &str, extra: Value| {
            let mut v = vals(json!({ "name": "L", "stage": stage, "leadType": "business" }));
            v.extend(vals(extra));
            LeadFacts::of("x", &v, "2026-12-10T10:00:00Z")
        };
        let leads = vec![
            lead(
                "new",
                json!({ "owner": "asha", "nextFollowUp": "2026-12-01", "priority": "high", "score": 85, "qualification": "qualified", "email": "a@b.co" }),
            ),
            lead("converted", json!({ "owner": "asha", "score": 30 })),
            lead("lost", json!({})),
            lead("retired", json!({ "nextFollowUp": "2026-12-12" })),
        ];
        let d = dashboard(
            &leads,
            &stages,
            &[("business".into(), "Business".into())],
            "2026-12-12",
        );
        assert_eq!(d["totals"]["total"], 4);
        assert_eq!(d["totals"]["open"], 2);
        assert_eq!(
            (d["totals"]["won"].clone(), d["totals"]["lost"].clone()),
            (json!(1), json!(1))
        );
        assert_eq!(d["totals"]["winRate"], 0.5);
        assert_eq!(d["totals"]["conversionRate"], 0.25);
        assert_eq!(d["totals"]["overdueFollowUps"], 1);
        assert_eq!(d["totals"]["unassigned"], 2);
        assert_eq!(d["totals"]["avgQualityScore"], 57.5);
        assert_eq!(d["byType"][0]["won"], 1);
        assert_eq!(d["stages"][0]["count"], 1);
        assert_eq!(
            d["stages"].as_array().unwrap().last().unwrap()["key"],
            "retired"
        );
        assert_eq!(d["qualityBands"][4]["count"], 1);
        assert_eq!(
            d["qualityBands"][5],
            json!({ "key": "unscored", "count": 2 })
        );
        assert_eq!(
            d["followUps"],
            json!([{ "key": "overdue", "count": 1 }, { "key": "today", "count": 1 }, { "key": "upcoming", "count": 0 }, { "key": "none", "count": 0 }])
        );
        assert_eq!(d["ages"][0]["count"], 4);
        assert_eq!(
            d["owners"][0],
            json!({ "owner": "asha", "total": 2, "open": 1, "won": 1, "overdue": 1 })
        );
        assert_eq!(d["trend"].as_array().unwrap().len(), 30);
        assert_eq!(d["trend"][27]["total"], 4);
        assert_eq!(d["contact"]["withEmail"], 1);
    }
}
