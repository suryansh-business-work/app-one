//! Integration tests: lead storage, JSON Schema validation and failure paths.
mod common;

use common::{BROKEN_URI, database, mongo_uri, unique_db_name};
use dashapp_server::leads::{LeadRepo, NewLead, UpdateOutcome};
use mongodb::bson::{DateTime, doc, oid::ObjectId};

fn lead(email: &str) -> NewLead {
    NewLead::parse("Asha", email, Some("Acme"), "Hello there, team!").unwrap()
}

#[tokio::test]
async fn ensure_schema_creates_then_updates_and_enforces_shape() {
    let db = database(&mongo_uri(), &unique_db_name()).await;
    LeadRepo::ensure_schema(&db).await.unwrap(); // creates
    LeadRepo::ensure_schema(&db).await.unwrap(); // collMod on an existing collection
    let indexes = db
        .collection::<mongodb::bson::Document>("leads")
        .list_index_names()
        .await
        .unwrap();
    assert!(
        indexes.contains(&"status_1__id_-1".to_owned()),
        "{indexes:?}"
    );
    assert!(indexes.contains(&"email_recent".to_owned()));
    // The database itself refuses documents the API would never write.
    let bad = doc! { "name": "A", "email": "x", "message": "short", "status": "won", "source": "x",
    "createdAt": DateTime::now(), "updatedAt": DateTime::now(), "version": 1_i64 };
    assert!(db.collection("leads").insert_one(bad).await.is_err());
    db.drop().await.unwrap();
}

#[tokio::test]
async fn insert_list_get_update_stats() {
    let db = database(&mongo_uri(), &unique_db_name()).await;
    LeadRepo::ensure_schema(&db).await.unwrap();
    let repo = LeadRepo::new(&db);
    let a = repo.insert(lead("a@example.com"), "website").await.unwrap();
    let b = repo.insert(lead("b@example.com"), "website").await.unwrap();

    let all = repo.list(None, 10, None).await.unwrap();
    assert_eq!(all.iter().map(|l| l.id).collect::<Vec<_>>(), [b, a]);
    assert_eq!(repo.list(None, 10, Some(b)).await.unwrap()[0].id, a);
    assert!(repo.get(ObjectId::new()).await.unwrap().is_none());

    match repo.update_status(a, "qualified", 1).await.unwrap() {
        UpdateOutcome::Updated(l) => assert_eq!((l.status.as_str(), l.version), ("qualified", 2)),
        other => panic!("{other:?}"),
    }
    assert_eq!(
        repo.update_status(a, "closed", 1).await.unwrap(),
        UpdateOutcome::Conflict { current_version: 2 }
    );
    assert_eq!(
        repo.update_status(ObjectId::new(), "closed", 1)
            .await
            .unwrap(),
        UpdateOutcome::NotFound
    );
    assert_eq!(
        repo.list(Some("qualified"), 10, None).await.unwrap().len(),
        1
    );

    let stats = repo.stats().await.unwrap();
    assert_eq!(stats.total, 2);
    assert_eq!(stats.last_7_days, 2);
    assert_eq!(
        stats.by_status,
        vec![
            ("new".into(), 1),
            ("contacted".into(), 0),
            ("qualified".into(), 1),
            ("closed".into(), 0)
        ]
    );
    db.drop().await.unwrap();
}

#[tokio::test]
async fn every_operation_reports_database_errors() {
    let db = database(BROKEN_URI, "broken").await;
    let repo = LeadRepo::new(&db);
    let id = ObjectId::new();
    assert!(LeadRepo::ensure_schema(&db).await.is_err());
    assert!(repo.insert(lead("a@example.com"), "website").await.is_err());
    assert!(repo.list(Some("new"), 1, Some(id)).await.is_err());
    assert!(repo.get(id).await.is_err());
    assert!(repo.update_status(id, "closed", 1).await.is_err());
    assert!(repo.stats().await.is_err());
}
