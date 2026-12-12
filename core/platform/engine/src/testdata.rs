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
