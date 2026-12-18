//! Publishing: the approved texts of an organization go to the portals by event, one bundle per portal and language
//! (`localization.texts-<portal>.snapshot`), next to its languages (`localization.languages.snapshot`). Each portal
//! serves its own copy (`engine/src/i18n.rs`).
//!
//! What was sent is kept in `_l10n_bundles`, so a portal that starts gets the same again, also while something newer
//! waits to be published.

use crate::Localization;
use crate::catalog::{Catalog, SHARED, id_of};
use crate::languages::{self, Settings};
use crate::store::{self, Translation};
use futures::TryStreamExt;
use mongodb::Collection;
use mongodb::bson::{DateTime, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::events::{Envelope, OUTBOX};
use portal_engine::i18n::{Bundle, LANGUAGES_EVENT, PEOPLE, PEOPLE_EVENT, SOURCE, texts_event};
use portal_engine::records::{Actor, Records};
use serde_json::{Value, json};
use std::collections::{BTreeSet, HashMap};

const BUNDLES: &str = "_l10n_bundles";
const ME: &str = "localization";
/// People per event.
const PEOPLE_CHUNK: usize = 2000;

fn coll(records: &Records) -> Collection<Document> {
    records.db.collection(BUNDLES)
}

/// Queues an event under an id made from what it says: the same news never reaches a portal twice.
async fn tell(records: &Records, kind: &str, org: &str, id: String, data: Value) -> ApiResult<()> {
    if !records.events {
        return Ok(());
    }
    let mut ev = Envelope::new(kind, ME, org, "", 0, data);
    ev.id = id;
    let sent = records
        .db
        .collection::<Document>(OUTBOX)
        .insert_one(ev.outbox_doc())
        .await;
    match sent {
        Err(e) if !languages::is_taken(&e) => return Err(e.into()),
        _ => {}
    }
    records.outbox_ready.notify_one();
    Ok(())
}

pub async fn tell_languages(records: &Records, org: &str, s: &Settings) -> ApiResult<()> {
    let data = json!({
        "title": "Languages", "version": s.version, "default": s.choice.default, "languages": s.on(),
    });
    let id = format!("languages-{org}-{}", s.version);
    tell(records, LANGUAGES_EVENT, org, id, data).await
}

async fn tell_texts(
    records: &Records,
    org: &str,
    portal: &str,
    locale: &str,
    version: i64,
    body: &str,
) -> ApiResult<()> {
    let bundle: Bundle = serde_json::from_str(body).map_err(|e| ApiError::internal(&e))?;
    let data = json!({
        "title": format!("Texts ({locale})"), "version": version, "locale": locale,
        "texts": bundle.texts, "places": bundle.places,
    });
    let id = format!("texts-{org}-{portal}-{locale}-{version}");
    tell(records, &texts_event(portal), org, id, data).await
}

/// What one portal shows in one language: the approved translations of its own texts and of the shared ones.
fn bundle(catalog: &Catalog, rows: &[Translation], portal: &str) -> Bundle {
    let mut out = Bundle::default();
    let mut own = Vec::new();
    for t in rows {
        let (Some(live), Some(entry)) = (&t.live, catalog.entry(&t.text)) else {
            continue;
        };
        if t.place.is_empty() {
            if entry.in_portal(portal) || entry.in_portal(SHARED) {
                out.texts.insert(entry.text.clone(), live.clone());
            }
            continue;
        }
        match t.place.split_once('/') {
            None if t.place == portal => own.push((entry.text.clone(), live.clone())),
            Some((p, place)) if p == portal => {
                out.places
                    .entry(place.to_owned())
                    .or_default()
                    .insert(entry.text.clone(), live.clone());
            }
            _ => {}
        }
    }
    // A portal's own wording wins over the one for everywhere.
    out.texts.extend(own);
    out
}

/// What a publishing changed.
#[derive(Debug, Default, PartialEq, Eq, serde::Serialize)]
pub struct Published {
    pub portals: usize,
    pub languages: Vec<String>,
    pub texts: usize,
}

/// Sends everything approved that the portals do not have yet, and keeps a line in `releases`.
pub async fn publish(
    ext: &Localization,
    records: &Records,
    org: &str,
    by: &str,
    note: &str,
    automatic: bool,
) -> ApiResult<Published> {
    let settings = languages::load(records, org).await?;
    if settings.version == 0 {
        return Err(ApiError::bad_request("Save the languages first."));
    }
    // Before reading: what is approved from here on goes with the next one.
    languages::coll(records)
        .update_one(
            doc! { "_id": org },
            doc! { "$set": { "unpublished": false } },
        )
        .await?;
    match send(ext, records, org, &settings).await {
        Ok(done) => {
            if done.texts > 0 {
                let Value::Object(values) = json!({
                    "title": if done.texts == 1 { "1 text".to_owned() } else { format!("{} texts", done.texts) },
                    "languages": done.languages, "portals": done.portals, "texts": done.texts,
                    "how": if automatic { "automatic" } else { "hand" }, "note": note,
                }) else {
                    unreachable!("an object")
                };
                records
                    .create(org, "releases", &values, None, &Actor::person(by))
                    .await?;
            }
            Ok(done)
        }
        Err(e) => {
            languages::mark(records, org).await?;
            Err(e)
        }
    }
}

async fn send(
    ext: &Localization,
    records: &Records,
    org: &str,
    settings: &Settings,
) -> ApiResult<Published> {
    let catalog = ext.catalog.get(records, org).await?;
    let sent: Vec<Document> = coll(records)
        .find(doc! { "orgId": org })
        .await?
        .try_collect()
        .await?;
    let mut locales: Vec<&str> = settings.on().iter().map(|l| l.code.as_str()).collect();
    if !locales.contains(&SOURCE) {
        // The organization's own words stand in for a missing translation.
        locales.push(SOURCE);
    }
    let mut done = Published::default();
    let mut portals = BTreeSet::new();
    for locale in locales {
        let rows = store::of_locale(records, org, locale).await?;
        let mut texts = BTreeSet::new();
        for portal in catalog.portal_ids() {
            let new = if settings.covers(&portal) {
                bundle(&catalog, &rows, &portal)
            } else {
                Bundle::default()
            };
            let before = sent.iter().find(|r| {
                r.get_str("portal") == Ok(portal.as_str()) && r.get_str("locale") == Ok(locale)
            });
            let old: Bundle = before
                .and_then(|b| serde_json::from_str(b.get_str("body").ok()?).ok())
                .unwrap_or_default();
            if new == old {
                continue;
            }
            let version = before.map_or(0, |b| b.get_i64("version").unwrap_or(0)) + 1;
            let body = serde_json::to_string(&new).map_err(|e| ApiError::internal(&e))?;
            coll(records)
                .update_one(
                    doc! { "_id": format!("{org}|{portal}|{locale}") },
                    doc! { "$set": {
                        "orgId": org, "portal": &portal, "locale": locale, "version": version, "body": &body,
                        "at": DateTime::now(),
                    } },
                )
                .upsert(true)
                .await?;
            tell_texts(records, org, &portal, locale, version, &body).await?;
            texts.extend(changes(&old, &new));
            portals.insert(portal);
        }
        if !texts.is_empty() {
            done.languages.push(locale.to_owned());
            done.texts += texts.len();
        }
    }
    done.portals = portals.len();
    Ok(done)
}

/// Every text of a bundle with its place.
fn flat(b: &Bundle) -> HashMap<(&str, &str), &Value> {
    let everywhere = b.texts.iter().map(|(t, v)| (("", t.as_str()), v));
    let special = b.places.iter().flat_map(|(p, texts)| {
        texts
            .iter()
            .map(move |(t, v)| ((p.as_str(), t.as_str()), v))
    });
    everywhere.chain(special).collect()
}

/// The texts that read differently in `new`.
fn changes(old: &Bundle, new: &Bundle) -> Vec<(String, String)> {
    let (old, new) = (flat(old), flat(new));
    let other = new.iter().filter(|(k, v)| old.get(*k) != Some(v));
    let gone = old.iter().filter(|(k, _)| !new.contains_key(*k));
    other
        .chain(gone)
        .map(|((place, text), _)| ((*place).to_owned(), (*text).to_owned()))
        .collect()
}

/// The schedule: publishes for every organization that has something approved waiting and wants it by itself.
pub async fn due(ext: &Localization, records: &Records) -> Result<(), String> {
    let rows: Vec<Document> = languages::coll(records)
        .find(doc! { "unpublished": true, "autoPublish": true })
        .await
        .map_err(|e| e.to_string())?
        .try_collect()
        .await
        .map_err(|e| e.to_string())?;
    for row in rows {
        let org = row.get_str("_id").unwrap_or_default();
        let by = row.get_str("updatedBy").unwrap_or_default();
        if let Err(e) = publish(ext, records, org, by, "", true).await {
            tracing::warn!(org, error = %e.message, "publishing the texts failed");
        }
    }
    Ok(())
}

/// A portal started: it gets what every organization published for it, and the language each person chose.
pub async fn answer(records: &Records, portal: &str) -> ApiResult<()> {
    let mut offered: HashMap<String, Settings> = HashMap::new();
    let mut rows = languages::coll(records).find(doc! {}).await?;
    while let Some(row) = rows.try_next().await? {
        let org = row.get_str("_id").unwrap_or_default().to_owned();
        let settings = languages::read(row)?;
        tell_languages(records, &org, &settings).await?;
        offered.insert(org, settings);
    }
    let mut rows = coll(records).find(doc! { "portal": portal }).await?;
    while let Some(r) = rows.try_next().await? {
        let of = |k: &str| r.get_str(k).unwrap_or_default();
        let (org, locale) = (of("orgId"), of("locale"));
        let offers = |s: &Settings| locale == SOURCE || s.on().iter().any(|l| l.code == locale);
        if offered.get(org).is_some_and(offers) {
            let version = r.get_i64("version").unwrap_or(0);
            tell_texts(records, org, portal, locale, version, of("body")).await?;
        }
    }
    tell_people(records).await
}

async fn tell_people(records: &Records) -> ApiResult<()> {
    let rows: Vec<Document> = records
        .db
        .collection::<Document>(PEOPLE)
        .find(doc! {})
        .sort(doc! { "_id": 1 })
        .await?
        .try_collect()
        .await?;
    let people: Vec<Value> = rows
        .iter()
        .map(|r| {
            let of = |k: &str| r.get_str(k).unwrap_or_default();
            json!({ "email": of("_id"), "language": of("language"), "at": of("at") })
        })
        .collect();
    for chunk in people.chunks(PEOPLE_CHUNK) {
        let id = format!("people-{}", id_of(&json!(chunk).to_string()));
        let data = json!({ "title": "Languages people chose", "people": chunk });
        tell(records, PEOPLE_EVENT, "", id, data).await?;
    }
    Ok(())
}
