//! Leads from the website contact form: model, input validation and MongoDB access.

use futures::TryStreamExt;
use mongodb::bson::{DateTime, Document, doc, oid::ObjectId};
use mongodb::options::{IndexOptions, ReturnDocument};
use mongodb::{Collection, Database, IndexModel};
use serde::{Deserialize, Serialize};
use validator::Validate;

pub const COLLECTION: &str = "leads";
pub const STATUSES: [&str; 4] = ["new", "contacted", "qualified", "closed"];
pub const MAX_PAGE: i64 = 100;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Lead {
    #[serde(rename = "_id")]
    pub id: ObjectId,
    pub name: String,
    pub email: String,
    pub company: Option<String>,
    pub message: String,
    pub status: String,
    pub source: String,
    #[serde(rename = "createdAt")]
    pub created_at: DateTime,
    #[serde(rename = "updatedAt")]
    pub updated_at: DateTime,
    pub version: i64,
}

/// A lead as MCP tools and logs see it: plain JSON with ISO dates.
#[derive(Debug, Serialize, PartialEq)]
pub struct LeadView {
    pub id: String,
    pub name: String,
    pub email: String,
    pub company: Option<String>,
    pub message: String,
    pub status: String,
    pub source: String,
    pub created_at: String,
    pub updated_at: String,
    pub version: i64,
}

impl From<Lead> for LeadView {
    fn from(l: Lead) -> Self {
        Self {
            id: l.id.to_hex(),
            name: l.name,
            email: l.email,
            company: l.company,
            message: l.message,
            status: l.status,
            source: l.source,
            created_at: iso(l.created_at),
            updated_at: iso(l.updated_at),
            version: l.version,
        }
    }
}

fn iso(d: DateTime) -> String {
    d.try_to_rfc3339_string().unwrap_or_default()
}

/// Contact form input after trimming. Unknown fields are refused by the GraphQL input type.
#[derive(Debug, Clone, Validate, PartialEq)]
pub struct NewLead {
    #[validate(length(min = 2, max = 100, message = "Enter your name (2 to 100 characters)."))]
    pub name: String,
    #[validate(
        email(message = "Enter a valid email address."),
        length(max = 254, message = "Email is too long.")
    )]
    pub email: String,
    #[validate(length(max = 120, message = "Company must be 120 characters or fewer."))]
    pub company: Option<String>,
    #[validate(length(
        min = 10,
        max = 4000,
        message = "Write a message of 10 to 4000 characters."
    ))]
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FieldError {
    pub field: String,
    pub message: String,
}

impl NewLead {
    /// Trims the raw values, then validates them. Returns one error per invalid field, sorted by field name.
    pub fn parse(
        name: &str,
        email: &str,
        company: Option<&str>,
        message: &str,
    ) -> Result<Self, Vec<FieldError>> {
        let lead = Self {
            name: name.trim().to_owned(),
            email: email.trim().to_lowercase(),
            company: company
                .map(str::trim)
                .filter(|c| !c.is_empty())
                .map(str::to_owned),
            message: message.trim().to_owned(),
        };
        match lead.validate() {
            Ok(()) => Ok(lead),
            Err(errors) => {
                let mut out: Vec<FieldError> = errors
                    .field_errors()
                    .into_iter()
                    .map(|(field, errs)| FieldError {
                        field: field.to_string(),
                        message: errs
                            .first()
                            .and_then(|e| e.message.as_ref())
                            .map(ToString::to_string)
                            // Every rule above sets a message.
                            .unwrap_or_default(),
                    })
                    .collect();
                out.sort_by(|a, b| a.field.cmp(&b.field));
                Err(out)
            }
        }
    }
}

pub fn is_status(s: &str) -> bool {
    STATUSES.contains(&s)
}

/// Clamps a requested page size to 1..=MAX_PAGE, defaulting to 20.
pub fn page_size(requested: Option<i64>) -> i64 {
    requested.unwrap_or(20).clamp(1, MAX_PAGE)
}

#[derive(Debug, PartialEq)]
pub enum UpdateOutcome {
    Updated(Box<Lead>),
    NotFound,
    Conflict { current_version: i64 },
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Stats {
    pub total: u64,
    pub by_status: Vec<(String, u64)>,
    pub last_7_days: u64,
}

#[derive(Clone)]
pub struct LeadRepo {
    col: Collection<Lead>,
}

impl LeadRepo {
    pub fn new(db: &Database) -> Self {
        Self {
            col: db.collection(COLLECTION),
        }
    }

    /// Creates the collection with JSON Schema validation (or updates the validator) and its indexes.
    pub async fn ensure_schema(db: &Database) -> mongodb::error::Result<()> {
        let validator = doc! { "$jsonSchema": {
            "bsonType": "object",
            "required": ["name", "email", "message", "status", "source", "createdAt", "updatedAt", "version"],
            "properties": {
                "name": { "bsonType": "string", "minLength": 2, "maxLength": 100 },
                "email": { "bsonType": "string", "maxLength": 254 },
                "company": { "bsonType": ["string", "null"], "maxLength": 120 },
                "message": { "bsonType": "string", "minLength": 10, "maxLength": 4000 },
                "status": { "enum": STATUSES.to_vec() },
                "source": { "bsonType": "string" },
                "createdAt": { "bsonType": "date" },
                "updatedAt": { "bsonType": "date" },
                "version": { "bsonType": "long", "minimum": 1 }
            }
        }};
        let exists = db
            .list_collection_names()
            .await?
            .iter()
            .any(|n| n == COLLECTION);
        if exists {
            db.run_command(doc! { "collMod": COLLECTION, "validator": validator })
                .await?;
        } else {
            db.create_collection(COLLECTION)
                .validator(validator)
                .await?;
        }
        let col = db.collection::<Document>(COLLECTION);
        col.create_index(
            IndexModel::builder()
                .keys(doc! { "status": 1, "_id": -1 })
                .build(),
        )
        .await?;
        col.create_index(
            IndexModel::builder()
                .keys(doc! { "email": 1, "createdAt": -1 })
                .options(
                    IndexOptions::builder()
                        .name("email_recent".to_owned())
                        .build(),
                )
                .build(),
        )
        .await?;
        Ok(())
    }

    pub async fn insert(&self, input: NewLead, source: &str) -> mongodb::error::Result<ObjectId> {
        let now = DateTime::now();
        let lead = Lead {
            id: ObjectId::new(),
            name: input.name,
            email: input.email,
            company: input.company,
            message: input.message,
            status: "new".to_owned(),
            source: source.to_owned(),
            created_at: now,
            updated_at: now,
            version: 1,
        };
        self.col.insert_one(&lead).await?;
        Ok(lead.id)
    }

    /// Newest first. `after` is the id of the last lead on the previous page.
    pub async fn list(
        &self,
        status: Option<&str>,
        limit: i64,
        after: Option<ObjectId>,
    ) -> mongodb::error::Result<Vec<Lead>> {
        let mut filter = Document::new();
        if let Some(s) = status {
            filter.insert("status", s);
        }
        if let Some(id) = after {
            filter.insert("_id", doc! { "$lt": id });
        }
        self.col
            .find(filter)
            .sort(doc! { "_id": -1 })
            .limit(limit)
            .await?
            .try_collect()
            .await
    }

    pub async fn get(&self, id: ObjectId) -> mongodb::error::Result<Option<Lead>> {
        self.col.find_one(doc! { "_id": id }).await
    }

    /// Changes the status only if the stored version still matches (optimistic concurrency).
    pub async fn update_status(
        &self,
        id: ObjectId,
        status: &str,
        expected_version: i64,
    ) -> mongodb::error::Result<UpdateOutcome> {
        let updated = self
            .col
            .find_one_and_update(
                doc! { "_id": id, "version": expected_version },
                doc! { "$set": { "status": status, "updatedAt": DateTime::now() }, "$inc": { "version": 1_i64 } },
            )
            .return_document(ReturnDocument::After)
            .await?;
        if let Some(lead) = updated {
            return Ok(UpdateOutcome::Updated(Box::new(lead)));
        }
        Ok(match self.get(id).await? {
            Some(current) => UpdateOutcome::Conflict {
                current_version: current.version,
            },
            None => UpdateOutcome::NotFound,
        })
    }

    pub async fn stats(&self) -> mongodb::error::Result<Stats> {
        let mut by_status = Vec::with_capacity(STATUSES.len());
        let mut total = 0;
        for s in STATUSES {
            let n = self.col.count_documents(doc! { "status": s }).await?;
            total += n;
            by_status.push((s.to_owned(), n));
        }
        let week_ago =
            DateTime::from_millis(DateTime::now().timestamp_millis() - 7 * 24 * 60 * 60 * 1000);
        let last_7_days = self
            .col
            .count_documents(doc! { "createdAt": { "$gte": week_ago } })
            .await?;
        Ok(Stats {
            total,
            by_status,
            last_7_days,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_trims_and_normalizes() {
        let lead = NewLead::parse(
            "  Asha  ",
            " Asha@Example.COM ",
            Some("   "),
            "  Hello there, team!  ",
        )
        .unwrap();
        assert_eq!(lead.name, "Asha");
        assert_eq!(lead.email, "asha@example.com");
        assert_eq!(lead.company, None);
        assert_eq!(lead.message, "Hello there, team!");
    }

    #[test]
    fn parse_reports_each_invalid_field() {
        let errs =
            NewLead::parse("A", "not-an-email", Some(&"x".repeat(121)), "short").unwrap_err();
        let fields: Vec<_> = errs.iter().map(|e| e.field.as_str()).collect();
        assert_eq!(fields, ["company", "email", "message", "name"]);
        assert!(errs.iter().all(|e| !e.message.is_empty()));
    }

    #[test]
    fn statuses_and_page_size() {
        assert!(is_status("qualified"));
        assert!(!is_status("$where"));
        assert_eq!(page_size(None), 20);
        assert_eq!(page_size(Some(0)), 1);
        assert_eq!(page_size(Some(500)), MAX_PAGE);
    }

    #[test]
    fn view_uses_hex_id_and_iso_dates() {
        let now = DateTime::from_millis(0);
        let lead = Lead {
            id: ObjectId::new(),
            name: "Asha".into(),
            email: "a@b.co".into(),
            company: None,
            message: "Hello there".into(),
            status: "new".into(),
            source: "website".into(),
            created_at: now,
            updated_at: now,
            version: 1,
        };
        let hex = lead.id.to_hex();
        let view = LeadView::from(lead);
        assert_eq!(view.id, hex);
        assert_eq!(view.created_at, "1970-01-01T00:00:00Z");
    }
}
