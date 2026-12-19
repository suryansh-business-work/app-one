//! What people change or take out of the tracking itself, told to the rest of the platform: the Logs portal keeps it as
//! the audit trail. Records tell their own changes; keys, settings, targets, exports and deletions are not records.

use mongodb::bson::Document;
use portal_engine::events::{Envelope, OUTBOX};
use portal_engine::records::Records;
use serde_json::{Value, json};

/// Queues `analytics.<what>` by `by`. The change already happened, so a queue that fails is logged, not answered.
pub async fn publish(
    records: &Records,
    org: &str,
    by: &str,
    what: &str,
    (id, title): (&str, &str),
    values: Value,
) {
    if !records.events {
        return;
    }
    let portal = &records.def.id;
    let data = json!({ "id": id, "title": title, "values": values });
    let ev = Envelope::new(&format!("{portal}.{what}"), portal, org, by, 0, data);
    let queued = records
        .db
        .collection::<Document>(OUTBOX)
        .insert_one(ev.outbox_doc())
        .await;
    match queued {
        Ok(_) => records.outbox_ready.notify_one(),
        Err(e) => tracing::error!(error = %e, org, what, "audit event not queued"),
    }
}
