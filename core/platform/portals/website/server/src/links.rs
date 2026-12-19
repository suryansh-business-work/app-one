//! What became of a submission in other portals: the ticket Support opened and the lead the CRM made. They say so in
//! their own events, whose `source` names the submission they were made from. Only the title and where it stands are kept.

use crate::routes::{self, internal, member};
use axum::Json;
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use futures::TryStreamExt;
use mongodb::bson::{Document, doc};
use mongodb::options::UpdateOptions;
use mongodb::{Database, IndexModel};
use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::http::AppState;
use portal_engine::records::Records;
use serde_json::{Value, json};

const LINKS: &str = "_submission_links";
/// The other portals' events, and the value that says where the record stands.
const FROM: [(&str, &str); 2] = [("support.tickets.", "status"), ("crm.leads.", "stage")];
const SOURCE: &str = "website.submissions:";

pub async fn ensure_indexes(db: &Database) -> Result<(), mongodb::error::Error> {
    let keys = doc! { "orgId": 1, "submission": 1 };
    db.collection::<Document>(LINKS)
        .create_index(IndexModel::builder().keys(keys).build())
        .await
        .map(|_| ())
}

pub fn bindings() -> impl Iterator<Item = String> {
    FROM.into_iter().map(|(kind, _)| format!("{kind}*"))
}

/// Keeps or drops the link an event of another portal tells about.
pub async fn keep(records: &Records, ev: &Envelope) -> Result<(), String> {
    let Some((_, state)) = FROM.iter().find(|(k, _)| ev.kind.starts_with(k)) else {
        return Ok(());
    };
    let made_from = ev.data["source"]
        .as_str()
        .and_then(|s| s.strip_prefix(SOURCE));
    let (Some(submission), Some(id)) = (made_from, ev.data["id"].as_str()) else {
        return Ok(());
    };
    let kind = ev.kind.rsplit_once('.').map_or("", |(k, _)| k);
    let coll = records.db.collection::<Document>(LINKS);
    let one = doc! { "_id": format!("{}:{kind}:{id}", ev.org_id) };
    let done = if ev.kind.ends_with(".deleted") {
        coll.delete_one(one).await.map(|_| ())
    } else {
        let set = doc! {
            "orgId": &ev.org_id, "submission": submission, "kind": kind, "record": id,
            "title": ev.data["title"].as_str().unwrap_or_default(),
            "state": ev.data["values"][*state].as_str().unwrap_or_default(),
        };
        coll.update_one(one, doc! { "$set": set })
            .with_options(UpdateOptions::builder().upsert(true).build())
            .await
            .map(|_| ())
    };
    done.map_err(|e| e.to_string())
}

/// The ticket and the lead of one submission.
pub async fn of(records: &Records, org: &str, submission: &str) -> ApiResult<Value> {
    routes::live(
        records,
        org,
        "submissions",
        submission,
        "Submission not found",
    )
    .await?;
    let rows: Vec<Document> = async {
        let coll = records.db.collection::<Document>(LINKS);
        let found = coll.find(doc! { "orgId": org, "submission": submission });
        found.sort(doc! { "_id": 1 }).await?.try_collect().await
    }
    .await
    .map_err(|e: mongodb::error::Error| internal(&e))?;
    let items: Vec<Value> = rows
        .iter()
        .map(|d| {
            let of = |key: &str| d.get_str(key).unwrap_or_default();
            json!({ "kind": of("kind"), "id": of("record"), "title": of("title"), "state": of("state") })
        })
        .collect();
    Ok(json!({ "items": items }))
}

pub async fn route(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    member(&state, &headers, &org).await?;
    Ok(Json(of(&state.records, &org, &id).await?))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::{ORG, world};

    #[tokio::test]
    async fn a_submission_names_the_ticket_and_the_lead_made_from_it() {
        let w = world().await;
        let s = json!({ "name": "Asha", "email": "asha@example.com", "message": "Hello" });
        let id = w.seed("submissions", s).await;
        let path = format!("/submissions/{id}/links");
        let (_, b) = w.get(&path).await;
        assert_eq!(b["items"], json!([]));
        let told = |kind: &str, at: &str, source: &str| {
            let data = json!({ "id": at, "title": format!("About {at}"), "source": source, "values": { "status": "open", "stage": "new" } });
            Envelope::new(kind, "support", ORG, "", 0, data)
        };
        let source = format!("{SOURCE}{id}");
        for ev in [
            told("support.tickets.created", "t1", &source),
            told("support.tickets.updated", "t1", &source),
            told("crm.leads.created", "l1", &source),
            told("crm.leads.created", "l2", "website.applications:x"),
        ] {
            w.h.send(ev).await;
        }
        let (_, b) = w.get(&path).await;
        let lead = json!({ "kind": "crm.leads", "id": "l1", "title": "About l1", "state": "new" });
        assert_eq!(b["items"][0], lead);
        assert_eq!(b["items"][1]["state"], "open");
        w.h.send(told("crm.leads.deleted", "l1", &source)).await;
        let (_, b) = w.get(&path).await;
        assert_eq!(b["items"].as_array().unwrap().len(), 1);
        w.h.drop().await;
    }
}
