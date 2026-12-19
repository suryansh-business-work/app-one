//! The storage dashboard: how many files there are and how much space they take, per portal, kind, person and how they came, how that
//! grew, and the largest files. Admins see the organization; everyone else what they may see themselves.

use crate::folders::Tree;
use crate::library::{self, names};
use crate::model::{FileRow, LIBRARY, Viewer};
use crate::rules;
use crate::store;
use futures::TryStreamExt;
use mongodb::bson::{Bson, DateTime, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::Records;
use serde_json::{Value, json};
use std::collections::BTreeMap;

const DAY_MS: i64 = 86_400_000;
/// The time ranges the page offers, in days.
const RANGES: &[i64] = &[7, 30, 90, 365];

fn groups(rows: &[Bson]) -> Vec<(String, i64, i64)> {
    rows.iter()
        .filter_map(Bson::as_document)
        .map(|d| {
            (
                d.get_str("_id").unwrap_or_default().to_owned(),
                d.get_i64("files").unwrap_or(0),
                d.get_i64("bytes").unwrap_or(0),
            )
        })
        .collect()
}

fn group_by(key: impl Into<Bson>, top: i64) -> Vec<Document> {
    vec![
        doc! { "$group": { "_id": key.into(), "files": { "$sum": 1_i64 }, "bytes": { "$sum": "$all" } } },
        doc! { "$sort": { "bytes": -1, "_id": 1 } },
        doc! { "$limit": top },
    ]
}

fn after(stage: Document, mut rest: Vec<Document>) -> Vec<Document> {
    rest.insert(0, stage);
    rest
}

/// The figures of the last `days` days.
pub async fn summary(records: &Records, org: &str, days: i64, who: &Viewer) -> ApiResult<Value> {
    if !RANGES.contains(&days) {
        return Err(ApiError::bad_request("days must be 7, 30, 90 or 365."));
    }
    let now = DateTime::now().timestamp_millis();
    let first_day = (now / DAY_MS - days + 1) * DAY_MS;
    let live = doc! { "$match": { "deletedAt": Bson::Null } };
    let gone = doc! { "$match": { "deletedAt": { "$ne": Bson::Null }, "portal": LIBRARY } };
    let recent = doc! { "$match": { "deletedAt": Bson::Null, "createdAt": { "$gte": DateTime::from_millis(first_day) } } };
    let by_day = doc! { "$dateToString": { "format": "%Y-%m-%d", "date": "$createdAt" } };
    let files = store::files(&records.db);
    let found: Vec<Document> = files
        .aggregate([
            doc! { "$match": { "org": org, "$and": [who.filter()] } },
            // What a file takes, its older versions included.
            doc! { "$set": { "all": { "$add": ["$size", { "$sum": "$versions.size" }] } } },
            doc! { "$facet": {
                "portals": after(live.clone(), group_by("$portal", 100)),
                "kinds": after(live.clone(), group_by("$kind", 10)),
                "people": after(live.clone(), group_by("$owner", 10)),
                "sources": after(live.clone(), group_by("$source", 10)),
                "trash": after(gone, group_by(Bson::Null, 1)),
                "days": after(recent, group_by(by_day, 400)),
            } },
        ])
        .with_type::<Document>()
        .await?
        .try_collect()
        .await?;
    let part = |key: &str| {
        let rows = found.first().and_then(|d| d.get_array(key).ok());
        groups(rows.map_or(&[], Vec::as_slice))
    };
    let portals = part("portals");
    let sum =
        |rows: &[(String, i64, i64)]| rows.iter().fold((0, 0), |(f, b), r| (f + r.1, b + r.2));
    let (all_files, all_bytes) = sum(&portals);
    let library = portals.iter().find(|p| p.0 == LIBRARY);
    let trash = sum(&part("trash"));
    let people = part("people");
    let largest: Vec<FileRow> = files
        .find(doc! { "org": org, "deletedAt": Bson::Null, "$and": [who.filter()] })
        .sort(doc! { "size": -1, "_id": 1 })
        .limit(10)
        .await?
        .try_collect()
        .await?;
    let emails = people
        .iter()
        .map(|p| p.0.clone())
        .chain(largest.iter().map(|f| f.owner.clone()));
    let names = names(records, emails).await?;
    let told: BTreeMap<String, (i64, i64)> = part("days")
        .into_iter()
        .map(|(day, f, b)| (day, (f, b)))
        .collect();
    let growth: Vec<Value> = (0..days)
        .map(|n| {
            let at = DateTime::from_millis(first_day + n * DAY_MS);
            let day: String = crate::model::iso(at)
                .unwrap_or_default()
                .chars()
                .take(10)
                .collect();
            let (f, b) = told.get(&day).copied().unwrap_or_default();
            json!({ "day": day, "files": f, "bytes": b })
        })
        .collect();
    let tree = Tree::load(records, org).await?;
    let limit = rules::load(records, org, "portals")
        .await?
        .number("storageLimitMb")
        * 1_048_576;
    let rows = |all: &[(String, i64, i64)]| -> Vec<Value> {
        all.iter()
            .map(|(k, f, b)| json!({ "key": k, "files": f, "bytes": b }))
            .collect()
    };
    Ok(json!({
        "days": days, "everyone": who.admin, "files": all_files, "bytes": all_bytes,
        "library": { "files": library.map_or(0, |l| l.1), "bytes": library.map_or(0, |l| l.2) },
        "trash": { "files": trash.0, "bytes": trash.1 },
        "used": rules::used(records, org).await?, "limit": limit,
        "portals": rows(&portals), "kinds": rows(&part("kinds")), "people": rows(&people), "names": names,
        "sources": rows(&part("sources")),
        "growth": growth,
        "largest": largest.iter().map(|f| library::shown(f, &tree, who)).collect::<Vec<_>>(),
    }))
}
