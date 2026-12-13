//! Shared test fixtures.

/// A small, valid CRM definition used across the unit tests.
pub const SAMPLE: &str = r#"{
      "id": "crm", "name": "CRM", "description": "Sales.",
      "modules": [{
        "id": "deals", "name": "Deals", "singular": "Deal", "description": "Open deals.",
        "titleField": "name", "boardField": "stage", "unique": [["name"]],
        "defaultSort": { "field": "createdAt", "dir": "desc" },
        "fields": [
          { "key": "name", "label": "Name", "type": "text", "required": true, "list": true, "search": true },
          { "key": "stage", "label": "Stage", "type": "select", "required": true, "defaultValue": "new", "filter": true,
            "options": [{ "value": "new", "label": "New" }, { "value": "won", "label": "Won" }] },
          { "key": "value", "label": "Value", "type": "currency", "currency": "INR" },
          { "key": "code", "label": "Code", "type": "text", "pattern": "^[A-Z]{3}$", "patternMessage": "Three capitals" }
        ]
      }],
      "kpis": [{ "id": "won", "label": "Won", "module": "deals", "kind": "sum", "field": "value",
                 "where": [{ "field": "stage", "op": "eq", "value": "won" }], "format": "currency", "hint": "Won value", "featured": true }],
      "widgets": [{ "id": "by-stage", "title": "By stage", "module": "deals", "kind": "group", "field": "stage", "chart": "bar", "description": "Deals per stage." }],
      "sections": [{ "id": "overview", "label": "Overview", "kind": "overview" }, { "id": "deals", "label": "Deals", "kind": "module", "module": "deals" }]
    }"#;

/// A definition with links between records (`ref`, including one to its own module) and attachments (`file`).
/// Its id is a catalog id (hr) so members can be given access to it.
pub const LINKED: &str = r#"{
      "id": "hr", "name": "HR", "description": "Teams and the people in them.",
      "modules": [{
        "id": "teams", "name": "Teams", "singular": "Team", "description": "Teams.",
        "titleField": "name", "unique": [["name"]],
        "defaultSort": { "field": "createdAt", "dir": "desc" },
        "fields": [
          { "key": "name", "label": "Name", "type": "text", "required": true, "list": true, "search": true },
          { "key": "logo", "label": "Logo", "type": "file", "accept": ["image/*"], "maxSizeMb": 1, "list": true }
        ]
      }, {
        "id": "employees", "name": "Employees", "singular": "Employee", "description": "People.",
        "titleField": "name", "boardField": "status", "unique": [["email"]],
        "defaultSort": { "field": "createdAt", "dir": "desc" },
        "fields": [
          { "key": "name", "label": "Name", "type": "text", "required": true, "list": true, "search": true },
          { "key": "email", "label": "Email", "type": "email", "required": true },
          { "key": "status", "label": "Status", "type": "select", "required": true, "defaultValue": "active", "filter": true,
            "options": [{ "value": "active", "label": "Active" }, { "value": "left", "label": "Left" }] },
          { "key": "team", "label": "Team", "type": "ref", "module": "teams", "required": true, "filter": true, "list": true },
          { "key": "manager", "label": "Manager", "type": "ref", "module": "employees", "filter": true },
          { "key": "documents", "label": "Documents", "type": "file", "multiple": true, "accept": ["application/pdf", "image/*"] }
        ]
      }],
      "kpis": [{ "id": "people", "label": "People", "module": "employees", "kind": "count", "format": "number", "hint": "Everyone", "featured": true }],
      "widgets": [{ "id": "by-team", "title": "By team", "module": "employees", "kind": "group", "field": "team", "chart": "bar", "description": "People per team." }],
      "sections": [{ "id": "overview", "label": "Overview", "kind": "overview" },
                   { "id": "teams", "label": "Teams", "kind": "module", "module": "teams" },
                   { "id": "employees", "label": "Employees", "kind": "module", "module": "employees" }]
    }"#;

/// A module whose records belong to one person each (`owner`), in a catalog portal (employee).
pub const OWNED: &str = r#"{
      "id": "employee", "name": "Employee", "description": "Self-service.",
      "modules": [{
        "id": "claims", "name": "Claims", "singular": "Claim", "description": "Money to pay back.",
        "titleField": "title", "owner": "employee", "defaultSort": { "field": "createdAt", "dir": "desc" },
        "fields": [
          { "key": "title", "label": "Title", "type": "text", "required": true, "list": true, "search": true },
          { "key": "employee", "label": "Employee", "type": "email", "required": true, "list": true },
          { "key": "amount", "label": "Amount", "type": "currency", "currency": "INR" }
        ]
      }],
      "kpis": [{ "id": "claimed", "label": "Claimed", "module": "claims", "kind": "sum", "field": "amount", "format": "currency", "hint": "All claims", "featured": true }],
      "widgets": [],
      "sections": [{ "id": "overview", "label": "Overview", "kind": "overview" }, { "id": "claims", "label": "Claims", "kind": "module", "module": "claims", "group": "Money" }]
    }"#;
