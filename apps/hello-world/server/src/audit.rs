//! The `mcp_audit` collection: one entry per MCP tool call (tool and outcome, never the arguments).

use mongodb::bson::{DateTime, Document, doc};
use mongodb::options::IndexOptions;
use mongodb::{Database, IndexModel};
use std::time::Duration;

pub const COLLECTION: &str = "mcp_audit";
/// Audit entries are deleted after 90 days.
pub const RETENTION: Duration = Duration::from_secs(90 * 24 * 60 * 60);

fn validator() -> Document {
    doc! {
        "$jsonSchema": {
            "bsonType": "object",
            "required": ["tool", "outcome", "at"],
            "additionalProperties": false,
            "properties": {
                "_id": { "bsonType": "objectId" },
                "tool": { "bsonType": "string", "maxLength": 64 },
                "outcome": { "bsonType": "string", "maxLength": 32 },
                "at": { "bsonType": "date" },
            },
        }
    }
}

/// Creates the collection with its validator (or updates the validator) and the TTL index. Safe to run on every start.
pub async fn ensure_schema(db: &Database) -> mongodb::error::Result<()> {
    let exists = db
        .list_collection_names()
        .await?
        .iter()
        .any(|n| n == COLLECTION);
    if exists {
        db.run_command(doc! { "collMod": COLLECTION, "validator": validator() })
            .await?;
    } else {
        db.create_collection(COLLECTION)
            .validator(validator())
            .await?;
    }
    db.collection::<Document>(COLLECTION)
        .create_index(
            IndexModel::builder()
                .keys(doc! { "at": 1 })
                .options(
                    IndexOptions::builder()
                        .name("at_ttl".to_owned())
                        .expire_after(RETENTION)
                        .build(),
                )
                .build(),
        )
        .await?;
    Ok(())
}

/// Records one tool call. A failed write is logged, never shown to the MCP client.
pub async fn record(db: &Database, tool: &str, outcome: &str) {
    let entry = doc! { "tool": tool, "outcome": outcome, "at": DateTime::now() };
    if let Err(e) = db.collection(COLLECTION).insert_one(entry).await {
        tracing::error!(error = %e, tool, "writing MCP audit entry failed");
    }
}
