//! What may be uploaded, per place people upload from (`upload-rules`: portals, the mobile app, the website) and the
//! crop presets (`crop-presets`). Both are records, so every change is an event other portals can follow
//! (`uploads.upload-rules.updated`). This portal holds its own uploads to them: people to `portals`, upload links to
//! `website`.

use crate::model::{KINDS, format_of, kind_of, promised};
use crate::store;
use futures::TryStreamExt;
use mongodb::bson::{DateTime, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::{Actor, Outcome, RecordView, Records};
use portal_engine::values::FieldErrors;
use serde_json::{Map, Value, json};

pub const RULES: &str = "upload-rules";
pub const PRESETS: &str = "crop-presets";
pub const SURFACES: &[(&str, &str)] = &[
    ("portals", "Portals"),
    ("mobile", "Mobile app"),
    ("website", "Website and upload links"),
];
const SEEDS: &str = "seeds";
const MAX_PRESETS: usize = 50;

/// The shapes every organization starts with: name, width, height.
const FIRST_PRESETS: &[(&str, i64, i64)] = &[
    ("Wide 16:9", 1920, 1080),
    ("Tall 9:16", 1080, 1920),
    ("Banner", 1600, 800),
    ("Square", 1080, 1080),
    ("Product", 1200, 1200),
    ("Photo 4:3", 1600, 1200),
    ("Profile picture", 720, 720),
];

/// The most an organization may allow, in MB: a whole file passes through the server and the database.
pub fn ceiling_mb(kind: &str) -> i64 {
    match kind {
        "image" | "document" => 50,
        "audio" => 100,
        _ => 200,
    }
}

/// How a kind is named in an answer: one of them, and many.
fn words(kind: &str) -> (&'static str, &'static str) {
    match kind {
        "image" => ("image", "Images"),
        "video" => ("video", "Videos"),
        "audio" => ("audio file", "Audio files"),
        "archive" => ("archive", "Archives"),
        _ => ("document", "Documents"),
    }
}

/// `1.5 MB`, as people read a size.
#[allow(clippy::cast_precision_loss)]
pub fn size_text(bytes: i64) -> String {
    let b = bytes as f64;
    let tidy = |n: f64| format!("{n:.1}").trim_end_matches(".0").to_owned();
    if b >= 1_048_576.0 * 1024.0 {
        format!("{} GB", tidy(b / 1_073_741_824.0))
    } else if b >= 1_048_576.0 {
        format!("{} MB", tidy(b / 1_048_576.0))
    } else if b >= 1024.0 {
        format!("{} KB", tidy(b / 1024.0))
    } else {
        format!("{bytes} bytes")
    }
}

/// The rules of one surface: the saved ones, or what the definition starts with.
#[derive(Debug, Clone)]
pub struct Rules {
    pub surface: String,
    pub values: Map<String, Value>,
    /// The record they are saved in (None: nobody saved any yet).
    pub saved: Option<(String, i64)>,
}

impl Rules {
    pub fn number(&self, key: &str) -> i64 {
        let v = self.values.get(key);
        #[allow(clippy::cast_possible_truncation)]
        v.and_then(|v| v.as_i64().or_else(|| v.as_f64().map(|f| f as i64)))
            .unwrap_or(0)
    }

    pub fn max_bytes(&self, kind: &str) -> i64 {
        self.number(&format!("{kind}MaxMb")).min(ceiling_mb(kind)) * 1_048_576
    }

    pub fn formats(&self, kind: &str) -> Vec<&str> {
        self.values
            .get(&format!("{kind}Formats"))
            .and_then(Value::as_array)
            .map(|a| a.iter().filter_map(Value::as_str).collect())
            .unwrap_or_default()
    }

    /// May a file of this type, size and (for a picture) width and height be kept?
    pub fn check(&self, mime: &str, size: i64, sides: Option<(u32, u32)>) -> Result<(), String> {
        let kind = kind_of(mime);
        let (one, many) = words(kind);
        let allowed = self.formats(kind);
        if allowed.is_empty() {
            return Err(format!("{many} are not taken here."));
        }
        let format = format_of(mime).unwrap_or("?");
        if !allowed.contains(&format) {
            return Err(format!(
                "{} files are not taken here. Allowed for {}: {}.",
                format.to_uppercase(),
                many.to_lowercase(),
                allowed.join(", ").to_uppercase()
            ));
        }
        let max = self.max_bytes(kind);
        if size > max {
            let most = size_text(max);
            let is = Some(size_text(size))
                .filter(|s| *s != most)
                .unwrap_or_else(|| format!("just over {most}"));
            return Err(format!(
                "This {one} is {is}; the largest taken here is {most}."
            ));
        }
        let side = self.number("maxSide");
        if let Some((w, h)) = sides
            && side > 0
            && i64::from(w.max(h)) > side
        {
            return Err(format!(
                "This picture is {w} × {h} pixels; the longest side may be {side}. Make it smaller first."
            ));
        }
        Ok(())
    }

    /// An early answer from what a file is called and how large it says it is, before any byte is sent.
    pub fn check_promise(&self, name: &str, size: i64) -> Result<(), String> {
        match promised(name) {
            Some(mime) => self.check(mime, size, None),
            None => {
                let most = KINDS.iter().map(|k| self.max_bytes(k)).max().unwrap_or(0);
                if size > most {
                    return Err(format!(
                        "This file is {}; the largest taken here is {}.",
                        size_text(size),
                        size_text(most)
                    ));
                }
                Ok(())
            }
        }
    }

    pub fn view(&self) -> Value {
        json!({
            "surface": self.surface, "values": self.values,
            "id": self.saved.as_ref().map(|s| &s.0), "version": self.saved.as_ref().map_or(0, |s| s.1),
        })
    }
}

fn surface_label(surface: &str) -> Option<&'static str> {
    SURFACES.iter().find(|s| s.0 == surface).map(|s| s.1)
}

/// Every surface's rules and the crop presets, for the pages and the browser's own checks.
pub async fn view(records: &Records, org: &str) -> ApiResult<Value> {
    let mut surfaces = Vec::new();
    for (surface, label) in SURFACES {
        let mut v = load(records, org, surface).await?.view();
        v["label"] = json!(label);
        surfaces.push(v);
    }
    let ceilings = Map::from_iter(
        KINDS
            .iter()
            .map(|k| ((*k).to_owned(), json!(ceiling_mb(k)))),
    );
    Ok(
        json!({ "surfaces": surfaces, "ceilings": ceilings, "presets": presets(records, org).await? }),
    )
}

async fn saved(records: &Records, org: &str, surface: &str) -> ApiResult<Option<RecordView>> {
    let matching = Map::from_iter([("surface".to_owned(), json!(surface))]);
    Ok(records.all(org, RULES, &matching).await?.into_iter().next())
}

/// The rules of a surface in an organization.
pub async fn load(records: &Records, org: &str, surface: &str) -> ApiResult<Rules> {
    let label =
        surface_label(surface).ok_or_else(|| ApiError::not_found("There are no such rules."))?;
    let mut values = Map::new();
    for f in &records.module(RULES)?.fields {
        values.insert(f.key.clone(), f.default_value.clone().unwrap_or_default());
    }
    values.insert("title".into(), json!(label));
    values.insert("surface".into(), json!(surface));
    let found = saved(records, org, surface).await?;
    let saved = found.map(|r| {
        values.extend(r.values);
        (r.id, r.version)
    });
    Ok(Rules {
        surface: surface.to_owned(),
        values,
        saved,
    })
}

fn problems(v: &Map<String, Value>) -> FieldErrors {
    let mut errors = FieldErrors::new();
    let mut between = |key: String, low: i64, high: i64, unit: &str| {
        let n = v.get(&key).and_then(Value::as_f64);
        #[allow(clippy::cast_precision_loss)]
        if n.is_none_or(|n| n.fract() != 0.0 || n < low as f64 || n > high as f64) {
            errors.insert(
                key,
                format!("Enter a whole number from {low} to {high}{unit}."),
            );
        }
    };
    for kind in KINDS {
        between(format!("{kind}MaxMb"), 1, ceiling_mb(kind), " MB");
    }
    between("imageQuality".into(), 10, 100, "");
    between("shrinkTo".into(), 320, 8192, " pixels");
    between("maxSide".into(), 320, 20_000, " pixels");
    between("keepVersions".into(), 0, 20, "");
    between("trashDays".into(), 1, 365, " days");
    between("storageLimitMb".into(), 0, 1_000_000, " MB");
    if !KINDS.iter().any(|k| {
        v.get(&format!("{k}Formats"))
            .and_then(Value::as_array)
            .is_some_and(|a| !a.is_empty())
    }) {
        errors.insert("imageFormats".into(), "Allow at least one format.".into());
    }
    errors
}

/// Saves the rules of a surface (admins). `changes` holds the fields to change; `version` the version they were
/// read at (0: not saved before).
pub async fn save(
    records: &Records,
    org: &str,
    surface: &str,
    changes: &Map<String, Value>,
    version: Option<i64>,
    by: &str,
) -> ApiResult<Rules> {
    let now = load(records, org, surface).await?;
    let mut values = now.values.clone();
    for (k, v) in changes {
        if k != "surface" && k != "title" {
            values.insert(k.clone(), v.clone());
        }
    }
    let errors = problems(&values);
    if !errors.is_empty() {
        return Err(ApiError::invalid(errors));
    }
    let actor = Actor::person(by);
    match &now.saved {
        None => {
            records.create(org, RULES, &values, None, &actor).await?;
        }
        Some((id, at)) => {
            let version = version.unwrap_or(*at);
            match records
                .update(org, RULES, id, &values, version, &actor)
                .await?
            {
                Outcome::Done(_) => {}
                Outcome::NotFound => return Err(ApiError::not_found("These rules are gone.")),
                Outcome::Conflict(r) => {
                    return Err(ApiError::conflict(
                        json!({ "version": r.version, "values": r.values }),
                    ));
                }
            }
        }
    }
    load(records, org, surface).await
}

/// Is there room for `more` bytes next to what the organization's library holds?
pub async fn room(records: &Records, org: &str, more: i64) -> ApiResult<()> {
    let limit = load(records, org, "portals")
        .await?
        .number("storageLimitMb")
        * 1_048_576;
    if limit > 0 && used(records, org).await? + more > limit {
        return Err(ApiError::bad_request(format!(
            "The library is full: it may hold {}. Delete files for good or ask an admin to raise the limit.",
            size_text(limit)
        )));
    }
    Ok(())
}

/// The bytes the library holds, the trash and older versions included.
pub async fn used(records: &Records, org: &str) -> ApiResult<i64> {
    let rows: Vec<Document> = store::files(&records.db)
        .aggregate([
            doc! { "$match": { "org": org, "portal": crate::model::LIBRARY } },
            doc! { "$group": { "_id": null, "bytes": { "$sum": { "$add": ["$size", { "$sum": "$versions.size" }] } } } },
        ])
        .with_type::<Document>()
        .await?
        .try_collect()
        .await?;
    Ok(rows
        .first()
        .and_then(|d| d.get_i64("bytes").ok())
        .unwrap_or(0))
}

// Crop presets

async fn presets(records: &Records, org: &str) -> ApiResult<Vec<Value>> {
    let mut all = records.all(org, PRESETS, &Map::new()).await?;
    all.sort_by_key(|r| r.values["name"].as_str().unwrap_or_default().to_lowercase());
    Ok(all
        .into_iter()
        .map(|r| {
            let v = &r.values;
            json!({ "id": r.id, "version": r.version, "name": v["name"], "width": v["width"], "height": v["height"],
                "active": v.get("active").is_none_or(|a| a != &json!(false)) })
        })
        .collect())
}

/// A crop preset as people enter it.
#[derive(Debug, Clone, serde::Deserialize)]
pub struct PresetInput {
    pub name: String,
    pub width: i64,
    pub height: i64,
    pub active: bool,
}

/// Creates (`id` None) or changes a crop preset (admins).
pub async fn save_preset(
    records: &Records,
    org: &str,
    id: Option<&str>,
    input: &PresetInput,
    by: &str,
) -> ApiResult<Value> {
    let mut errors = FieldErrors::new();
    for (key, n) in [("width", input.width), ("height", input.height)] {
        if !(16..=8192).contains(&n) {
            errors.insert(
                key.into(),
                "Enter a whole number from 16 to 8192 pixels.".into(),
            );
        }
    }
    if !errors.is_empty() {
        return Err(ApiError::invalid(errors));
    }
    let values = Map::from_iter([
        ("name".to_owned(), json!(input.name)),
        ("width".to_owned(), json!(input.width)),
        ("height".to_owned(), json!(input.height)),
        ("active".to_owned(), json!(input.active)),
    ]);
    let actor = Actor::person(by);
    let gone = || ApiError::not_found("This crop preset does not exist.");
    let r = match id {
        None => {
            if records.all(org, PRESETS, &Map::new()).await?.len() >= MAX_PRESETS {
                return Err(ApiError::bad_request(format!(
                    "Keep at most {MAX_PRESETS} crop presets."
                )));
            }
            records.create(org, PRESETS, &values, None, &actor).await?
        }
        Some(id) => {
            let now = records.get(org, PRESETS, id).await?.ok_or_else(gone)?;
            match records
                .update(org, PRESETS, id, &values, now.version, &actor)
                .await?
            {
                Outcome::Done(r) => r,
                _ => return Err(gone()),
            }
        }
    };
    Ok(json!({ "id": r.id, "version": r.version, "values": r.values }))
}

pub async fn delete_preset(records: &Records, org: &str, id: &str, by: &str) -> ApiResult<()> {
    match records
        .set_deleted(org, PRESETS, id, true, None, &Actor::person(by))
        .await?
    {
        Outcome::Done(_) => Ok(()),
        _ => Err(ApiError::not_found("This crop preset does not exist.")),
    }
}

/// Gives an organization its first rules and presets, once. Answers whether this was the first time.
pub async fn seed(records: &Records, org: &str) -> ApiResult<bool> {
    let seeds = store::coll(&records.db, SEEDS);
    if seeds.find_one(doc! { "_id": org }).await?.is_some() {
        return Ok(false);
    }
    let by = "system@uploads";
    for (surface, _) in SURFACES {
        if saved(records, org, surface).await?.is_none() {
            save(records, org, surface, &Map::new(), None, by).await?;
        }
    }
    if records.all(org, PRESETS, &Map::new()).await?.is_empty() {
        for (name, width, height) in FIRST_PRESETS {
            let input = PresetInput {
                name: (*name).to_owned(),
                width: *width,
                height: *height,
                active: true,
            };
            save_preset(records, org, None, &input, by).await?;
        }
    }
    // Two replicas starting together both come here; the second finds the first one's marker.
    seeds
        .update_one(
            doc! { "_id": org },
            doc! { "$set": { "at": DateTime::now() } },
        )
        .upsert(true)
        .await?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rules(changes: Value) -> Rules {
        let mut values = json!({
            "imageMaxMb": 1, "imageFormats": ["jpg", "png"], "documentMaxMb": 2, "documentFormats": ["pdf"],
            "videoMaxMb": 500, "videoFormats": [], "maxSide": 4000,
        });
        for (k, v) in changes.as_object().unwrap() {
            values[k] = v.clone();
        }
        Rules {
            surface: "portals".into(),
            values: values.as_object().unwrap().clone(),
            saved: None,
        }
    }

    #[test]
    fn files_are_held_to_format_size_and_side() {
        let r = rules(json!({}));
        assert_eq!(r.check("image/png", 1000, Some((4000, 10))), Ok(()));
        assert_eq!(
            r.check("image/png", 1_572_864, None).unwrap_err(),
            "This image is 1.5 MB; the largest taken here is 1 MB."
        );
        assert_eq!(
            r.check("image/gif", 10, None).unwrap_err(),
            "GIF files are not taken here. Allowed for images: JPG, PNG."
        );
        assert_eq!(
            r.check("video/mp4", 10, None).unwrap_err(),
            "Videos are not taken here."
        );
        assert_eq!(
            r.check("image/jpeg", 10, Some((10, 4001))).unwrap_err(),
            "This picture is 10 × 4001 pixels; the longest side may be 4000. Make it smaller first."
        );
        assert_eq!(
            r.max_bytes("video"),
            200 * 1_048_576,
            "never over the ceiling"
        );
    }

    #[test]
    fn a_name_answers_early() {
        let r = rules(json!({}));
        assert!(r.check_promise("a.pdf", 10).is_ok());
        assert!(r.check_promise("a.gif", 10).is_err());
        assert!(
            r.check_promise("noname", 10).is_ok(),
            "the bytes will decide"
        );
        assert!(r.check_promise("noname", 300 * 1_048_576).is_err());
    }

    #[test]
    fn sizes_read_well() {
        assert_eq!(size_text(12), "12 bytes");
        assert_eq!(size_text(2048), "2 KB");
        assert_eq!(size_text(1_572_864), "1.5 MB");
        assert_eq!(size_text(3 * 1_073_741_824), "3 GB");
    }
}
