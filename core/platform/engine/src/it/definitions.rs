//! What portals tell of themselves and what a listening portal keeps of it (`definitions`).

use super::*;
use crate::def::PortalDef;
use crate::definitions::{self, STORE, snapshot};
use crate::extension::Extension;
use crate::testdata::{OWNED, SAMPLE};
use crate::testing::{definition_event, definition_events};
use futures::TryStreamExt;
use mongodb::bson::DateTime;

struct Listener;
impl Extension for Listener {
    fn definitions(&self) -> bool {
        true
    }
}

async fn listener() -> Harness {
    Harness::with_ext(SAMPLE, false, true, Some(Arc::new(Listener))).await
}

async fn queued(h: &Harness) -> Vec<Envelope> {
    let mut rows: Vec<Envelope> = h
        .records
        .db
        .collection::<Document>(events::OUTBOX)
        .find(doc! {})
        .await
        .unwrap()
        .try_collect::<Vec<_>>()
        .await
        .unwrap()
        .iter()
        .map(|d| serde_json::from_str(d.get_str("body").unwrap()).unwrap())
        .collect();
    rows.sort_by(|a, b| a.kind.cmp(&b.kind));
    rows
}

/// The employee portal of the tests as it was `at`, after `change`.
fn employee(at: i64, change: impl Fn(&mut Value)) -> Envelope {
    let mut ev = snapshot(&PortalDef::parse(OWNED).unwrap(), at);
    change(&mut ev.data);
    ev
}

fn private_amount(h: &Harness) -> bool {
    let book = h.records.definitions();
    let claims = book.module("employee", "claims").expect("claims");
    claims.field("amount").expect("amount").private
}

#[tokio::test]
async fn every_portal_tells_and_answers() {
    let h = Harness::new(SAMPLE, false, true).await;
    definitions::start(&h.records).await.unwrap();
    let sent = queued(&h).await;
    assert_eq!(sent.len(), 1, "a portal that does not listen does not ask");
    assert_eq!(sent[0].kind, "crm.definition.snapshot");
    assert_eq!(
        (sent[0].source.as_str(), sent[0].org_id.as_str()),
        ("crm", "")
    );
    assert!(events::check_sender(&sent[0], "crm.definition.snapshot").is_ok());
    // A portal that started later asks: the same answer again.
    let keys = events::bindings(&h.records);
    assert!(keys.contains(&"*.definition-requests.created".to_owned()));
    assert!(!keys.contains(&"*.definition.snapshot".to_owned()));
    let ask = Envelope::new(
        "intel.definition-requests.created",
        "intel",
        "",
        "",
        0,
        json!({}),
    );
    h.send(ask).await;
    let sent = queued(&h).await;
    assert_eq!(sent.len(), 2);
    assert_eq!(sent[0].data, sent[1].data);
    // What others say is nothing to a portal that does not listen.
    h.send(employee(1, |_| {})).await;
    assert!(h.records.definitions().portals.is_empty());
    let kept = h.records.db.collection::<Document>(STORE);
    assert_eq!(kept.count_documents(doc! {}).await.unwrap(), 0);
    h.drop().await;

    let h = listener().await;
    definitions::start(&h.records).await.unwrap();
    let sent = queued(&h).await;
    let kinds: Vec<&str> = sent.iter().map(|e| e.kind.as_str()).collect();
    assert_eq!(
        kinds,
        ["crm.definition-requests.created", "crm.definition.snapshot"]
    );
    assert!(events::bindings(&h.records).contains(&"*.definition.snapshot".to_owned()));
    for own in sent {
        h.send(own).await; // its own events come back to it
    }
    assert!(h.records.definitions().portals.is_empty());
    assert_eq!(queued(&h).await.len(), 2);
    h.drop().await;
}

#[tokio::test]
async fn the_newest_definition_wins() {
    let h = listener().await;
    assert!(h.records.definitions().portal("employee").is_none());
    h.send(employee(1000, |_| {})).await;
    assert!(!private_amount(&h));
    let hide = |d: &mut Value| d["modules"][0]["fields"][2]["private"] = json!(true);
    h.send(employee(2000, hide)).await;
    assert!(private_amount(&h));
    // An older replica answers late.
    h.send(employee(1000, |_| {})).await;
    assert!(private_amount(&h));
    // The same one again changes nothing, what was worked out stays.
    let before = h.records.definitions();
    h.send(employee(2000, hide)).await;
    assert!(Arc::ptr_eq(&before, &h.records.definitions()));
    // A clock that runs ahead does not lock later definitions out.
    h.send(employee(i64::MAX, hide)).await;
    tokio::time::sleep(std::time::Duration::from_millis(5)).await;
    let now = DateTime::now().timestamp_millis();
    h.send(employee(now, |_| {})).await;
    assert!(!private_amount(&h));

    // A restart knows what was heard, before any portal answers.
    let cfg = (*h.state.cfg).clone();
    let def = PortalDef::parse(SAMPLE).unwrap();
    let forever = std::future::pending::<()>();
    let (records, _) = crate::connect(def, &cfg, Some(Arc::new(Listener)), forever)
        .await
        .unwrap();
    let book = records.unwrap().definitions();
    assert!(book.module("employee", "claims").is_some());
    h.drop().await;
}

#[tokio::test]
async fn only_a_portal_itself_says_what_it_is_made_of() {
    let h = listener().await;
    h.send(employee(1000, |_| {})).await;
    let before = h.records.definitions();
    let refused: [(&str, Envelope); 6] = [
        ("another portal", {
            let mut ev = employee(2000, |_| {});
            ev.source = "hr".into();
            ev.kind = "hr.definition.snapshot".into();
            ev
        }),
        ("no time", employee(2000, |d| d["since"] = Value::Null)),
        ("no modules", employee(2000, |d| d["modules"] = json!([]))),
        (
            "no fields",
            employee(2000, |d| d["modules"][0]["fields"] = Value::Null),
        ),
        ("no name", employee(2000, |d| d["name"] = json!(""))),
        ("twice", {
            employee(2000, |d| {
                let m = d["modules"][0].clone();
                d["modules"].as_array_mut().unwrap().push(m);
            })
        }),
    ];
    for (why, ev) in refused {
        let body = serde_json::to_vec(&ev).unwrap();
        let heard = events::handle_bytes(&h.records, &ev.kind, &body).await;
        assert!(heard.is_err(), "{why}");
    }
    // Under another's name an event does not even get that far (and RabbitMQ refuses it before).
    let mut ev = employee(2000, |_| {});
    ev.source = "hr".into();
    let body = serde_json::to_vec(&ev).unwrap();
    let heard = events::handle_bytes(&h.records, &ev.kind, &body).await;
    assert!(heard.unwrap_err().contains("may not send"));
    h.send(ev).await; // even without that check it is nobody's definition
    assert!(Arc::ptr_eq(&before, &h.records.definitions()));
    h.drop().await;
}

/// What every portal of this repository tells arrives whole: a private field stays private, nothing is lost.
#[tokio::test]
async fn every_definition_of_the_repository_arrives() {
    let h = listener().await;
    h.hear_definitions().await;
    let book = h.records.definitions();
    assert!(book.portal("crm").is_none(), "its own");
    for ev in definition_events() {
        if ev.source == "crm" {
            continue;
        }
        let p = book.portal(&ev.source).expect(&ev.source);
        assert_eq!(json!(p)["modules"], ev.data["modules"], "{}", ev.source);
    }
    let values = json!({ "name": "Riya", "pan": "ABCDE1234F", "newer": 1 });
    let shown = book.shareable("hr", "employees", values.as_object().unwrap());
    assert_eq!(Value::Object(shown), json!({ "name": "Riya" }));
    assert!(
        definition_event("hr").data["modules"]
            .as_array()
            .unwrap()
            .len()
            > 5
    );
    h.drop().await;
}
