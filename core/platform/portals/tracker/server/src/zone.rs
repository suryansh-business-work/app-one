//! Calendar days and times of day in a person's time zone. MongoDB knows the zones and their history, so a whole batch
//! is worked out in one query.

use futures::TryStreamExt;
use mongodb::Database;
use mongodb::bson::{DateTime, Document, doc};
use mongodb::error::Error;

/// A moment as the clock on the wall shows it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Local {
    /// `YYYY-MM-DD`
    pub day: String,
    /// Minutes since midnight.
    pub minute: i64,
    /// When this day begins and the next one does.
    pub starts_at: i64,
    pub ends_at: i64,
}

impl Local {
    pub fn hour(&self) -> i64 {
        self.minute / 60
    }
}

/// `at` (milliseconds) in `zone`, in the same order.
pub async fn locals(db: &Database, zone: &str, at: &[i64]) -> Result<Vec<Local>, Error> {
    if at.is_empty() {
        return Ok(Vec::new());
    }
    #[allow(clippy::cast_possible_wrap)]
    let rows: Vec<Document> = at
        .iter()
        .enumerate()
        .map(|(i, ms)| doc! { "i": i as i64, "at": DateTime::from_millis(*ms) })
        .collect();
    let start = doc! { "$dateTrunc": { "date": "$at", "unit": "day", "timezone": zone } };
    let parts = doc! { "$dateToParts": { "date": "$at", "timezone": zone } };
    let pipeline = [
        doc! { "$documents": rows },
        doc! { "$set": { "start": start, "parts": parts } },
        doc! { "$project": {
            "i": 1, "start": 1,
            "day": { "$dateToString": { "date": "$at", "format": "%Y-%m-%d", "timezone": zone } },
            "minute": { "$add": [{ "$multiply": ["$parts.hour", 60] }, "$parts.minute"] },
            "end": { "$dateAdd": { "startDate": "$start", "unit": "day", "amount": 1, "timezone": zone } },
        } },
        doc! { "$sort": { "i": 1 } },
    ];
    let found: Vec<Document> = db.aggregate(pipeline).await?.try_collect().await?;
    let ms = |d: &Document, k: &str| d.get_datetime(k).map_or(0, |t| t.timestamp_millis());
    Ok(found
        .iter()
        .map(|d| Local {
            day: crate::store::text(d, "day"),
            minute: crate::store::int(d, "minute"),
            starts_at: ms(d, "start"),
            ends_at: ms(d, "end"),
        })
        .collect())
}

pub async fn local(db: &Database, zone: &str, at: i64) -> Result<Local, Error> {
    Ok(locals(db, zone, &[at]).await?.pop().unwrap_or_default())
}

/// Is it a time zone the database knows? Only names like `Europe/Lisbon` and `UTC`, no bare offsets.
pub async fn known(db: &Database, zone: &str) -> Result<bool, Error> {
    let shape = zone.len() <= 64
        && zone.starts_with(|c: char| c.is_ascii_alphabetic())
        && zone
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "/_+-".contains(c));
    if !shape {
        return Ok(false);
    }
    match local(db, zone, 0).await {
        Ok(_) => Ok(true),
        Err(e)
            if e.to_string().to_lowercase().contains("time zone")
                || e.to_string().contains("timezone") =>
        {
            Ok(false)
        }
        Err(e) => Err(e),
    }
}

/// The first of these that is a time zone, else UTC.
pub async fn first_known(db: &Database, zones: &[&str]) -> Result<String, Error> {
    for z in zones {
        if !z.is_empty() && known(db, z).await? {
            return Ok((*z).to_owned());
        }
    }
    Ok("UTC".into())
}

/// The organization's own time zone (Admin's app settings), empty while it has none.
pub async fn of_org(db: &Database, org: &str) -> Result<String, Error> {
    let row = db
        .collection::<Document>(portal_engine::i18n::FORMATS)
        .find_one(doc! { "_id": org })
        .await?;
    Ok(row
        .map(|r| crate::store::text(&r, "timeZone"))
        .unwrap_or_default())
}
