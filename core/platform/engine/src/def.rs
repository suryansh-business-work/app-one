//! A portal's definition (`portals/<id>/portal.json`, see the README): modules, fields, KPIs, charts, sections and
//! reactions. `scripts/check-portals.mjs` checks the files in CI; `PortalDef::parse` repeats the checks the server
//! relies on, so a broken definition stops the service at start instead of failing requests later.

use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum FieldType {
    Text,
    Longtext,
    Email,
    Phone,
    Url,
    Number,
    Currency,
    Date,
    Datetime,
    Select,
    Multiselect,
    Tags,
    Boolean,
}

impl FieldType {
    pub fn is_choice(self) -> bool {
        matches!(self, Self::Select | Self::Multiselect)
    }
    pub fn is_list(self) -> bool {
        matches!(self, Self::Multiselect | Self::Tags)
    }
    pub fn is_numeric(self) -> bool {
        matches!(self, Self::Number | Self::Currency)
    }
    pub fn is_text(self) -> bool {
        matches!(
            self,
            Self::Text | Self::Longtext | Self::Email | Self::Phone | Self::Url
        )
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct FieldOption {
    pub value: String,
    pub label: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Field {
    pub key: String,
    pub label: String,
    #[serde(rename = "type")]
    pub kind: FieldType,
    pub help: Option<String>,
    #[serde(default)]
    pub required: bool,
    #[serde(default)]
    pub options: Vec<FieldOption>,
    pub pattern: Option<String>,
    pub pattern_message: Option<String>,
    pub default_value: Option<Value>,
    #[serde(default)]
    pub list: bool,
    #[serde(default)]
    pub search: bool,
    #[serde(default)]
    pub filter: bool,
    pub currency: Option<String>,
    #[serde(skip)]
    pub compiled: Option<Regex>,
}

impl Field {
    pub fn has_option(&self, value: &str) -> bool {
        self.options.iter().any(|o| o.value == value)
    }
    pub fn option_label<'a>(&'a self, value: &'a str) -> &'a str {
        self.options
            .iter()
            .find(|o| o.value == value)
            .map_or(value, |o| o.label.as_str())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Dir {
    Asc,
    Desc,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Sort {
    pub field: String,
    pub dir: Dir,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Module {
    pub id: String,
    pub name: String,
    pub singular: String,
    pub description: String,
    pub title_field: String,
    pub board_field: Option<String>,
    #[serde(default)]
    pub unique: Vec<Vec<String>>,
    pub default_sort: Sort,
    pub fields: Vec<Field>,
}

impl Module {
    pub fn field(&self, key: &str) -> Option<&Field> {
        self.fields.iter().find(|f| f.key == key)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Op {
    Eq,
    Ne,
    In,
    Nin,
    Lte,
    Gte,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Filter {
    pub field: String,
    pub op: Op,
    pub value: Value,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    Number,
    Currency,
    Percent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum KpiKind {
    Count,
    Sum,
    Ratio,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Kpi {
    pub id: String,
    pub label: String,
    pub module: String,
    pub kind: KpiKind,
    pub field: Option<String>,
    #[serde(default, rename = "where")]
    pub filters: Vec<Filter>,
    #[serde(default)]
    pub of: Vec<Filter>,
    pub format: Format,
    pub hint: String,
    #[serde(default)]
    pub featured: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WidgetKind {
    Group,
    Trend,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ChartType {
    Bar,
    Line,
    Doughnut,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Widget {
    pub id: String,
    pub title: String,
    pub module: String,
    pub kind: WidgetKind,
    pub field: String,
    pub sum_field: Option<String>,
    pub chart: ChartType,
    pub description: String,
    #[serde(default)]
    pub featured: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SectionKind {
    Overview,
    Module,
    Members,
    Events,
    Activity,
    /// A page the portal's web app supplies itself (`PortalApp` `custom` prop).
    Custom,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Section {
    pub id: String,
    pub label: String,
    pub kind: SectionKind,
    pub module: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Store {
    Audit,
    Stats,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CondOp {
    Eq,
    Ne,
    In,
    Changed,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Condition {
    pub field: String,
    pub op: CondOp,
    #[serde(default)]
    pub value: Value,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Create,
    Update,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Reaction {
    pub on: String,
    #[serde(default)]
    pub when: Vec<Condition>,
    pub action: Action,
    pub module: String,
    pub set: Map<String, Value>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PortalDef {
    pub id: String,
    pub name: String,
    pub description: String,
    pub modules: Vec<Module>,
    #[serde(default)]
    pub kpis: Vec<Kpi>,
    #[serde(default)]
    pub widgets: Vec<Widget>,
    pub sections: Vec<Section>,
    #[serde(default)]
    pub subscribe: Vec<String>,
    pub store: Option<Store>,
    #[serde(default)]
    pub reactions: Vec<Reaction>,
}

/// Names a record keeps outside its `values`; field keys may not use them.
pub const RESERVED: &[&str] = &[
    "id",
    "orgId",
    "createdAt",
    "updatedAt",
    "createdBy",
    "updatedBy",
    "version",
    "deletedAt",
    "values",
    "source",
];

fn slug_ok(s: &str) -> bool {
    let b = s.as_bytes();
    (2..=31).contains(&b.len())
        && b[0].is_ascii_lowercase()
        && b.iter()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-')
}

fn key_ok(s: &str) -> bool {
    let b = s.as_bytes();
    (1..=31).contains(&b.len())
        && b[0].is_ascii_lowercase()
        && b.iter().all(u8::is_ascii_alphanumeric)
        && !RESERVED.contains(&s)
}

impl PortalDef {
    /// Parses and checks a definition. The error lists every problem found.
    pub fn parse(json: &str) -> Result<Self, String> {
        let mut def: PortalDef =
            serde_json::from_str(json).map_err(|e| format!("portal.json: {e}"))?;
        let mut problems = Vec::new();
        def.check(&mut problems);
        if problems.is_empty() {
            Ok(def)
        } else {
            Err(format!("portal.json ({}): {}", def.id, problems.join("; ")))
        }
    }

    pub fn module(&self, id: &str) -> Option<&Module> {
        self.modules.iter().find(|m| m.id == id)
    }

    fn check(&mut self, p: &mut Vec<String>) {
        if !slug_ok(&self.id) {
            p.push("id must be lowercase-kebab".into());
        }
        if self.modules.is_empty() || self.modules.len() > 4 {
            p.push("use 1 to 4 modules".into());
        }
        for m in &mut self.modules {
            check_module(m, p);
        }
        let ids: Vec<&str> = self.modules.iter().map(|m| m.id.as_str()).collect();
        for (i, id) in ids.iter().enumerate() {
            if ids[..i].contains(id) {
                p.push(format!("duplicate module {id}"));
            }
        }
        for k in &self.kpis {
            let Some(m) = self.module(&k.module) else {
                p.push(format!("kpi {}: unknown module {}", k.id, k.module));
                continue;
            };
            if k.kind == KpiKind::Sum
                && !k
                    .field
                    .as_deref()
                    .and_then(|f| m.field(f))
                    .is_some_and(|f| f.kind.is_numeric())
            {
                p.push(format!("kpi {}: sum needs a number field", k.id));
            }
            for f in k.filters.iter().chain(&k.of) {
                if m.field(&f.field).is_none() {
                    p.push(format!("kpi {}: unknown filter field {}", k.id, f.field));
                }
            }
        }
        for w in &self.widgets {
            let Some(m) = self.module(&w.module) else {
                p.push(format!("widget {}: unknown module {}", w.id, w.module));
                continue;
            };
            let field = m.field(&w.field);
            let ok = match w.kind {
                WidgetKind::Group => field.is_some_and(|f| {
                    f.kind.is_choice() || matches!(f.kind, FieldType::Tags | FieldType::Boolean)
                }),
                WidgetKind::Trend => {
                    w.field == "createdAt"
                        || field.is_some_and(|f| {
                            matches!(f.kind, FieldType::Date | FieldType::Datetime)
                        })
                }
            };
            if !ok {
                p.push(format!("widget {}: field {} does not fit", w.id, w.field));
            }
            if let Some(s) = &w.sum_field
                && !m.field(s).is_some_and(|f| f.kind.is_numeric())
            {
                p.push(format!("widget {}: sumField must be numeric", w.id));
            }
        }
        if self.sections.first().map(|s| s.kind) != Some(SectionKind::Overview) {
            p.push("the first section must be the overview".into());
        }
        for s in &self.sections {
            if s.kind == SectionKind::Module
                && s.module.as_deref().and_then(|m| self.module(m)).is_none()
            {
                p.push(format!("section {}: unknown module", s.id));
            }
        }
        for r in &self.reactions {
            let parts: Vec<&str> = r.on.split('.').collect();
            if parts.len() != 3 || !matches!(parts[2], "created" | "updated" | "deleted") {
                p.push(format!("reaction on {}: bad event name", r.on));
            }
            if parts.first() == Some(&self.id.as_str()) {
                p.push(format!("reaction on {}: own event", r.on));
            }
            let Some(m) = self.module(&r.module) else {
                p.push(format!("reaction on {}: unknown module {}", r.on, r.module));
                continue;
            };
            for key in r.set.keys() {
                if m.field(key).is_none() {
                    p.push(format!("reaction on {}: unknown field {key}", r.on));
                }
            }
        }
    }
}

fn check_module(m: &mut Module, p: &mut Vec<String>) {
    if !slug_ok(&m.id) {
        p.push(format!("module {}: id must be lowercase-kebab", m.id));
    }
    for f in &mut m.fields {
        if !key_ok(&f.key) {
            p.push(format!("{}.{}: bad field key", m.id, f.key));
        }
        if f.kind.is_choice() != !f.options.is_empty() {
            p.push(format!("{}.{}: options go with select fields", m.id, f.key));
        }
        if let Some(src) = &f.pattern {
            match Regex::new(src) {
                Ok(re) => f.compiled = Some(re),
                Err(_) => p.push(format!("{}.{}: bad pattern", m.id, f.key)),
            }
        }
    }
    let keys: Vec<&str> = m.fields.iter().map(|f| f.key.as_str()).collect();
    for (i, k) in keys.iter().enumerate() {
        if keys[..i].contains(k) {
            p.push(format!("{}: duplicate field {k}", m.id));
        }
    }
    if !m
        .field(&m.title_field)
        .is_some_and(|f| f.required && matches!(f.kind, FieldType::Text | FieldType::Email))
    {
        p.push(format!(
            "{}: titleField must be a required text field",
            m.id
        ));
    }
    if let Some(b) = &m.board_field
        && m.field(b).map(|f| f.kind) != Some(FieldType::Select)
    {
        p.push(format!("{}: boardField must be a select field", m.id));
    }
    let sort = &m.default_sort.field;
    if m.field(sort).is_none() && sort != "createdAt" && sort != "updatedAt" {
        p.push(format!("{}: unknown sort field {sort}", m.id));
    }
    for set in &m.unique {
        for k in set {
            if m.field(k).is_none() {
                p.push(format!("{}: unknown unique field {k}", m.id));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testdata::SAMPLE;

    #[test]
    fn parses_a_valid_definition() {
        let def = PortalDef::parse(SAMPLE).unwrap();
        let m = def.module("deals").unwrap();
        assert_eq!(m.field("stage").unwrap().option_label("won"), "Won");
        assert_eq!(m.field("stage").unwrap().option_label("odd"), "odd");
        assert!(m.field("code").unwrap().compiled.is_some());
        assert!(def.module("nope").is_none());
        assert!(
            FieldType::Tags.is_list() && FieldType::Url.is_text() && !FieldType::Date.is_numeric()
        );
    }

    #[test]
    fn reports_broken_references() {
        let broken = SAMPLE
            .replace(r#""titleField": "name""#, r#""titleField": "value""#)
            .replace(r#""boardField": "stage""#, r#""boardField": "name""#)
            .replace(r#""field": "value","#, r#""field": "name","#)
            .replace(r#""pattern": "^[A-Z]{3}$""#, r#""pattern": "(""#)
            .replace(r#""kind": "overview""#, r#""kind": "members""#);
        let err = PortalDef::parse(&broken).unwrap_err();
        for part in [
            "titleField",
            "boardField",
            "sum needs",
            "bad pattern",
            "first section",
        ] {
            assert!(err.contains(part), "{part} missing in {err}");
        }
    }

    #[test]
    fn rejects_unknown_properties_and_reserved_keys() {
        assert!(
            PortalDef::parse(&SAMPLE.replace(
                r#""description": "Sales.""#,
                r#""description": "x", "icon": "y""#
            ))
            .is_err()
        );
        let err = PortalDef::parse(&SAMPLE.replace(r#""key": "code""#, r#""key": "version""#))
            .unwrap_err();
        assert!(err.contains("bad field key"));
    }

    #[test]
    fn checks_reactions() {
        let with = SAMPLE.replace(
            r#""sections":"#,
            r#""reactions": [
               { "on": "crm.deals.created", "action": "create", "module": "deals", "set": { "name": "$title" } },
               { "on": "web.forms", "action": "create", "module": "deals", "set": {} },
               { "on": "web.forms.created", "action": "update", "module": "ghost", "set": {} },
               { "on": "web.forms.created", "action": "create", "module": "deals", "set": { "nope": 1 } }
             ], "sections":"#,
        );
        let err = PortalDef::parse(&with).unwrap_err();
        for part in [
            "own event",
            "bad event name",
            "unknown module ghost",
            "unknown field nope",
        ] {
            assert!(err.contains(part), "{part} missing in {err}");
        }
    }
}
