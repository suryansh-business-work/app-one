//! What Intel knows about the other portals: their definitions, read as data. An event carries every field of a
//! record, private ones too, and does not say whose record it is. So a record enters the index only when its module
//! is known here, only with the fields that are not private, and with its owner. A definition that does not parse,
//! an unknown module or a newer field is left out until this portal is built with it.

use crate::rules;
use portal_engine::catalog::catalog;
use portal_engine::def::{Field, Module, PortalDef};
use std::collections::HashMap;
use std::sync::OnceLock;

/// The portal and module id of the library's notes in the index.
pub const INTEL: &str = "intel";
pub const NOTES: &str = "notes";
/// The policy of a note: it has no definition that could change.
pub const NOTE_POLICY: &str = "notes-1";
/// Raise it when `rules::scrub` or `rules::sensitive` learns something: the index is then written again.
const RULES: u32 = 1;

macro_rules! definitions {
    ($($id:literal),+ $(,)?) => {
        &[$(($id, include_str!(concat!("../../../", $id, "/portal.json")))),+]
    };
}

const DEFINITIONS: &[(&str, &str)] = definitions![
    "admin",
    "agents",
    "ai",
    "analytics",
    "client",
    "communications",
    "crm",
    "developers",
    "ecomm",
    "employee",
    "finance",
    "hr",
    "integrations",
    "legal",
    "localization",
    "logs",
    "marketing",
    "mcp",
    "support",
    "tech",
    "tests",
    "uploads",
    "website",
    "workflows",
];

/// Portals whose records are the platform's own working, not the business.
const SKIP_PORTALS: &[&str] = &["integrations", "localization", "logs", "mcp", "uploads"];

/// Modules that hold secrets, pay, bank accounts, message traffic or copies of other records.
const SKIP_MODULES: &[&str] = &[
    "admin/app-settings",
    "admin/email-validations",
    "admin/upload-settings",
    "agents/messages",
    "agents/numbers",
    "ai/checks",
    "ai/flow-runs",
    "ai/limit-alerts",
    "ai/prompts",
    "ai/usage",
    "analytics/deliveries",
    "analytics/mail-subscribers",
    "analytics/test-runs",
    "communications/call-events",
    "communications/fragments",
    "communications/messages",
    "communications/otp-logs",
    "communications/preference-changes",
    "communications/slack-messages",
    "crm/broadcast-messages",
    "crm/email-assets",
    "crm/email-checks",
    "crm/lead-research",
    "crm/option-list-values",
    "crm/option-lists",
    "developers/api-clients",
    "developers/api-keys",
    "developers/api-requests",
    "developers/integration-logs",
    "developers/webhooks",
    "employee/bank-changes",
    "employee/payslips",
    "finance/alert-messages",
    "finance/payroll",
    "finance/settings",
    "finance/transfers",
    "finance/withdrawals",
    "hr/bank-requests",
    "hr/compensation",
    "hr/employee-history",
    "hr/payroll-lines",
    "hr/payroll-runs",
    "hr/settings",
    "marketing/campaign-recipients",
    "marketing/customer-notifications",
    "marketing/enrollments",
    "marketing/push-devices",
    "support/learning-activity",
    "support/mailboxes",
    "support/outbox",
    "support/settings",
    "tech/deletion-requests",
    "tech/login-verifications",
    "tech/runtime-errors",
    "tests/case-results",
    "website/career-settings",
    "website/subscribers",
    "workflows/messages",
];

/// Pages that open one record from the address: the section, then `/<id>` or `?<name>=<id>`. A record of any other
/// module opens the page its module is listed on.
const OPENS: &[(&str, &str)] = &[
    ("crm/leads", "leads/"),
    ("hr/employees", "people?employee="),
    ("marketing/campaigns", "campaigns?campaign="),
    ("support/callbacks", "callbacks?callback="),
    ("support/chats", "live-chat?chat="),
    ("support/problems", "problems?problem="),
    ("support/tickets", "tickets?ticket="),
    ("website/applications", "applications?application="),
    ("website/jobs", "careers?job="),
    ("website/sites", "sites?site="),
    ("website/submissions", "submissions?submission="),
];

/// One kind of record Intel may keep.
#[derive(Debug, Clone)]
pub struct Kind {
    pub portal: String,
    pub portal_name: String,
    pub module: String,
    /// "Deals" and "Deal".
    pub name: String,
    pub singular: String,
    pub title_field: String,
    /// The email field that says whose record it is.
    pub owner: Option<String>,
    /// The portal's section that lists them ("" when none does).
    pub section: String,
    /// The fields that may be read, in the order of the definition.
    pub fields: Vec<Field>,
    /// Changes when the fields, the owner or the rules change: passages of an older policy are not shown.
    pub policy: String,
}

impl Kind {
    /// What a passage is searchable as besides its own words: "CRM Deals Deal".
    pub fn where_text(&self) -> String {
        format!("{} {} {}", self.portal_name, self.name, self.singular)
    }
}

/// A portal as a source of answers.
#[derive(Debug, Clone)]
pub struct Source {
    pub id: String,
    pub name: String,
    pub kinds: Vec<Kind>,
    /// Modules Intel never reads, by name.
    pub left_out: Vec<String>,
}

#[derive(Debug, Default)]
pub struct Known {
    pub sources: Vec<Source>,
    by_id: HashMap<String, (usize, usize)>,
}

/// FNV-1a: the same on every machine and version.
fn hash(text: &str) -> String {
    let h = text.bytes().fold(0xcbf2_9ce4_8422_2325_u64, |h, b| {
        (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3)
    });
    format!("{h:016x}")
}

fn kind_of(def: &PortalDef, module: &Module) -> Kind {
    let fields: Vec<Field> = module
        .fields
        .iter()
        .filter(|f| !f.private && !rules::sensitive(&f.key, &f.label))
        .cloned()
        .collect();
    let keys: Vec<&str> = fields.iter().map(|f| f.key.as_str()).collect();
    let policy = hash(&format!(
        "{RULES}|{}|{}|{}|{}|{}",
        def.id,
        module.id,
        module.owner.as_deref().unwrap_or("-"),
        module.title_field,
        keys.join(",")
    ));
    Kind {
        portal: def.id.clone(),
        portal_name: def.name.clone(),
        module: module.id.clone(),
        name: module.name.clone(),
        singular: module.singular.clone(),
        title_field: module.title_field.clone(),
        owner: module.owner.clone(),
        section: def
            .sections
            .iter()
            .find(|s| s.module.as_deref() == Some(module.id.as_str()) && s.id != "overview")
            .map(|s| s.id.clone())
            .unwrap_or_default(),
        fields,
        policy,
    }
}

impl Known {
    /// Reads definitions. One that does not parse is logged and left out: nothing of that portal is kept or shown.
    pub fn read(definitions: &[(&str, &str)]) -> Self {
        let mut known = Self::default();
        for (id, json) in definitions {
            if SKIP_PORTALS.contains(id) {
                continue;
            }
            let def = match PortalDef::parse(json) {
                Ok(def) if def.id == *id => def,
                Ok(def) => {
                    tracing::error!(portal = id, found = %def.id, "a definition has another portal's id; left out of Intel");
                    continue;
                }
                Err(e) => {
                    tracing::error!(portal = id, error = %e, "a definition does not parse; left out of Intel");
                    continue;
                }
            };
            let mut source = Source {
                id: def.id.clone(),
                name: def.name.clone(),
                kinds: Vec::new(),
                left_out: Vec::new(),
            };
            for m in &def.modules {
                let path = format!("{}/{}", def.id, m.id);
                if def.admin_only(&m.id) || SKIP_MODULES.contains(&path.as_str()) {
                    source.left_out.push(m.name.clone());
                    continue;
                }
                known
                    .by_id
                    .insert(path, (known.sources.len(), source.kinds.len()));
                source.kinds.push(kind_of(&def, m));
            }
            known.sources.push(source);
        }
        known
    }

    pub fn kind(&self, portal: &str, module: &str) -> Option<&Kind> {
        let (s, k) = self.by_id.get(&format!("{portal}/{module}"))?;
        self.sources.get(*s)?.kinds.get(*k)
    }

    pub fn source(&self, portal: &str) -> Option<&Source> {
        self.sources.iter().find(|s| s.id == portal)
    }
}

/// The definitions this build came with.
pub fn known() -> &'static Known {
    static KNOWN: OnceLock<Known> = OnceLock::new();
    KNOWN.get_or_init(|| Known::read(DEFINITIONS))
}

/// "CRM" for `crm`; the library for `intel`.
pub fn portal_name(id: &str) -> String {
    if id == INTEL {
        return "Library".into();
    }
    known()
        .source(id)
        .map(|s| s.name.clone())
        .or_else(|| catalog().app(id).map(|a| a.name.clone()))
        .unwrap_or_else(|| id.to_owned())
}

/// Where a record opens, under its portal's address: "/o/acme/leads/<id>". None when no page of the portal lists it.
pub fn opens(org: &str, portal: &str, module: &str, record: &str) -> Option<String> {
    let path = format!("{portal}/{module}");
    if let Some((_, page)) = OPENS.iter().find(|(m, _)| *m == path) {
        let record: String = record
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
            .collect();
        return Some(format!("/o/{org}/{page}{record}"));
    }
    let section = &known().kind(portal, module)?.section;
    (!section.is_empty()).then(|| format!("/o/{org}/{section}"))
}

/// "Deal" for a record of `crm/deals`.
pub fn singular(portal: &str, module: &str) -> String {
    if portal == INTEL {
        return "Note".into();
    }
    known()
        .kind(portal, module)
        .map_or_else(|| module.to_owned(), |k| k.singular.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_every_portal() {
        let mut have: Vec<String> = DEFINITIONS.iter().map(|(id, _)| (*id).to_owned()).collect();
        have.push(INTEL.into());
        have.sort();
        let mut want = catalog().ids();
        want.sort();
        assert_eq!(
            have, want,
            "a portal was added or removed: change DEFINITIONS in known.rs"
        );
        assert_eq!(
            known().sources.len(),
            DEFINITIONS.len() - SKIP_PORTALS.len(),
            "a portal.json does not parse"
        );
    }

    #[test]
    fn keeps_private_fields_and_secret_modules_out() {
        for k in known().sources.iter().flat_map(|s| &s.kinds) {
            assert!(
                k.fields
                    .iter()
                    .all(|f| !f.private && !rules::sensitive(&f.key, &f.label)),
                "{}/{}",
                k.portal,
                k.module
            );
        }
        for (p, m) in [
            ("hr", "compensation"),
            ("developers", "api-keys"),
            ("communications", "otp-logs"),
            ("logs", "telemetry"),
            ("integrations", "deliveries"),
            ("tech", "env-keys"),
            ("crm", "nothing"),
        ] {
            assert!(known().kind(p, m).is_none(), "{p}/{m}");
        }
        let hr = known().kind("hr", "employees").expect("employees");
        assert!(
            hr.fields
                .iter()
                .all(|f| f.key != "pan" && f.key != "address")
        );
        let claims = known().kind("employee", "expense-claims").expect("claims");
        assert_eq!(claims.owner.as_deref(), Some("employee"));
        assert_eq!(singular("crm", "deals"), "Deal");
        assert_eq!(singular("crm", "nope"), "nope");
        assert_eq!(singular("intel", "notes"), "Note");
    }

    #[test]
    fn opens_the_page_of_a_record() {
        let open = |p: &str, m: &str| opens("acme", p, m, "r1&x=1");
        assert_eq!(open("crm", "leads").unwrap(), "/o/acme/leads/r1x1");
        assert_eq!(
            open("support", "tickets").unwrap(),
            "/o/acme/tickets?ticket=r1x1"
        );
        assert_eq!(open("crm", "deals").unwrap(), "/o/acme/deals");
        assert_eq!(open("crm", "nothing"), None);
        assert_eq!(open("intel", "notes"), None);
        // Every page named above is still a section of its portal.
        for (path, page) in OPENS {
            let (portal, module) = path.split_once('/').unwrap();
            let json = DEFINITIONS.iter().find(|(id, _)| *id == portal).unwrap().1;
            let def = PortalDef::parse(json).unwrap();
            let section = page.split(['/', '?']).next().unwrap();
            assert!(def.sections.iter().any(|s| s.id == section), "{page}");
            assert!(def.modules.iter().any(|m| m.id == module), "{path}");
        }
    }

    #[test]
    fn fails_closed() {
        let crm = DEFINITIONS.iter().find(|(id, _)| *id == "crm").unwrap().1;
        let broken = Known::read(&[("crm", "{"), ("hr", crm)]);
        assert!(broken.sources.is_empty());
        assert!(broken.kind("crm", "deals").is_none());
        assert_eq!(portal_name("intel"), "Library");
        assert_eq!(portal_name("crm"), "CRM");
        assert_eq!(portal_name("logs"), "Logs");
        assert_eq!(portal_name("nope"), "nope");
        assert_eq!(hash("a"), hash("a"));
        assert_ne!(hash("a"), hash("b"));
    }
}
