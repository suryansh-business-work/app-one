//! Screenshots (DEVICE_API.md, "Screenshots"). They arrive in pieces, are checked, and stay in a bucket of their own that
//! no other portal, event or AI app can reach. The person and those who manage their time see them, and every look at
//! somebody else's is written down for that person to read.

use crate::consent::{self, Consents};
use crate::pair::Caller;
use crate::people::{Grant, Viewer};
use crate::refusal::{Answer, refuse};
use crate::settings::{self, Settings};
use crate::store::{
    DAY, INTERVALS, LOOKS, MINUTE, SHOT_PARTS, SHOT_THUMBS, SHOTS, all, coll, delete_shots, flag,
    images, insert_once, int, key, now, text,
};
use crate::{sync, zone};
use axum::http::{HeaderValue, header};
use axum::response::{IntoResponse, Response};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use futures::{AsyncReadExt, AsyncWriteExt, TryStreamExt};
use mongodb::bson::spec::BinarySubtype;
use mongodb::bson::{Binary, Bson, DateTime, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::files;
use portal_engine::records::Records;
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

/// How much one piece holds.
pub const PART_BYTES: i64 = 200 * 1024;
const MAX_BYTES: i64 = 10 * 1024 * 1024;
const MAX_SIDE: i64 = 16_384;
/// A small picture: at most so many bytes and pixels a side.
const THUMB_BYTES: usize = 64 * 1024;
const THUMB_SIDE: u32 = 640;
const KINDS: [&str; 3] = ["image/jpeg", "image/png", "image/webp"];

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ShotInput {
    client_now: i64,
    id: String,
    session: String,
    taken_at: i64,
    #[serde(default)]
    screen: i64,
    width: i64,
    height: i64,
    size: i64,
    sha256: String,
    #[serde(default)]
    blurred: bool,
    #[serde(default)]
    webcam: bool,
    /// A small picture of the same, as base64.
    #[serde(default)]
    thumb: Option<String>,
}

impl ShotInput {
    fn check(&self, s: &Settings) -> Answer<()> {
        let off = |what: &str| Err(refuse(403, "off", format!("{what} in this organization.")));
        if s.screenshots.per_interval == 0 {
            return off("Screenshots are switched off");
        }
        if self.webcam && !s.webcam.enabled {
            return off("Webcam photos are switched off");
        }
        if s.screenshots.blur && !self.blurred {
            return off("Screenshots have to be blurred");
        }
        let hash = self.sha256.len() == 64 && self.sha256.bytes().all(|b| b.is_ascii_hexdigit());
        if !sync::is_uuid(&self.id) || !hash || !(0..=64).contains(&self.screen) {
            return Err(refuse(
                422,
                "invalid",
                "Not as the app's API wants it: id, sha256 or screen.",
            ));
        }
        if self.size > MAX_BYTES || self.width > MAX_SIDE || self.height > MAX_SIDE {
            return Err(refuse(
                413,
                "too-large",
                "A screenshot has at most 10 MB and 16384 pixels a side.",
            ));
        }
        if self.size < 1 || self.width < 1 || self.height < 1 {
            return Err(refuse(422, "bad-image", "This picture is empty."));
        }
        Ok(())
    }
}

/// The small picture, checked, with its type.
fn little(base64: &str) -> Answer<(Vec<u8>, &'static str)> {
    let bad = || {
        refuse(
            422,
            "bad-image",
            "The small picture has at most 64 KB and 640 pixels a side, as JPEG, PNG or WebP.",
        )
    };
    let bytes = STANDARD.decode(base64).map_err(|_| bad())?;
    let mime = files::sniff(&bytes, "").filter(|m| KINDS.contains(m));
    let fits = files::dimensions(&bytes).is_some_and(|(w, h)| w.max(h) <= THUMB_SIDE);
    match mime {
        Some(mime) if fits && bytes.len() <= THUMB_BYTES => Ok((bytes, mime)),
        _ => Err(bad()),
    }
}

fn pieces(size: i64) -> i64 {
    (size + PART_BYTES - 1) / PART_BYTES
}

/// Which pieces are still missing.
async fn state(records: &Records, shot: &Document) -> Answer<Value> {
    let (id, done) = (text(shot, "_id"), flag(shot, "done"));
    let mut missing = Vec::new();
    if !done {
        let here = doc! { "shot": &id };
        let here: Vec<Document> = coll(&records.db, SHOT_PARTS)
            .find(here)
            .projection(doc! { "n": 1 })
            .await?
            .try_collect()
            .await?;
        missing = (0..pieces(int(shot, "size")))
            .filter(|n| !here.iter().any(|p| int(p, "n") == *n))
            .collect();
    }
    Ok(json!({ "id": text(shot, "id"), "partBytes": PART_BYTES, "missing": missing, "done": done }))
}

async fn find(
    records: &Records,
    org: &str,
    email: &str,
    id: &str,
) -> Result<Option<Document>, mongodb::error::Error> {
    coll(&records.db, SHOTS)
        .find_one(doc! { "_id": key(org, email, id) })
        .await
}

/// `POST /api/device/screenshots`
pub async fn begin(records: &Records, c: &Caller, input: ShotInput) -> Answer<Value> {
    if let Some(known) = find(records, &c.org, c.email(), &input.id).await? {
        return state(records, &known).await;
    }
    let (s, _) = settings::read(records, &c.org).await?;
    input.check(&s)?;
    let thumb = input.thumb.as_deref().map(little).transpose()?;
    consent::current(records, &c.org).await?;
    let at = input.taken_at.saturating_add(sync::shift(input.client_now));
    let consents = Consents::load(records, &c.org, c.email()).await?;
    if let Err((code, why)) = sync::moment(records, c, &consents, &input.session, at).await? {
        return Err(refuse(if code == "consent" { 403 } else { 422 }, code, why));
    }
    let row = doc! {
        "_id": key(&c.org, c.email(), &input.id), "org": &c.org, "email": c.email(), "device": &c.id, "id": &input.id,
        "session": &input.session, "takenAt": at, "day": zone::local(&records.db, c.zone(), at).await?.day,
        "screen": input.screen, "width": input.width, "height": input.height, "size": input.size,
        "sha256": input.sha256.to_lowercase(), "blurred": input.blurred, "webcam": input.webcam,
        "done": false, "createdAt": now(),
    };
    if let Some((bytes, mime)) = thumb {
        let data = Binary {
            subtype: BinarySubtype::Generic,
            bytes,
        };
        let row = doc! { "_id": text(&row, "_id"), "org": &c.org, "mime": mime, "data": data };
        insert_once(&records.db, SHOT_THUMBS, row).await?;
    }
    insert_once(&records.db, SHOTS, row.clone()).await?;
    state(records, &row).await
}

/// `POST /api/device/screenshots/<id>/parts/<n>`
pub async fn part(records: &Records, c: &Caller, id: &str, n: i64, bytes: &[u8]) -> Answer<Value> {
    let gone = || {
        refuse(
            404,
            "not-found",
            "This screenshot is not known. Announce it again.",
        )
    };
    let shot = find(records, &c.org, c.email(), id)
        .await?
        .ok_or_else(gone)?;
    if flag(&shot, "done") {
        return state(records, &shot).await;
    }
    let size = int(&shot, "size");
    if !(0..pieces(size)).contains(&n)
        || bytes.len() as i64 != (size - n * PART_BYTES).min(PART_BYTES)
    {
        return Err(refuse(
            422,
            "invalid",
            "This piece has another size than announced.",
        ));
    }
    let name = text(&shot, "_id");
    let data = Binary {
        subtype: BinarySubtype::Generic,
        bytes: bytes.to_vec(),
    };
    let row = doc! { "shot": &name, "n": n, "data": data, "expireAt": DateTime::from_millis(int(&shot, "createdAt") + DAY) };
    let piece = doc! { "_id": format!("{name}|{n}") };
    coll(&records.db, SHOT_PARTS)
        .replace_one(piece, row)
        .upsert(true)
        .await?;
    let now_at = state(records, &shot).await?;
    if now_at["missing"].as_array().is_some_and(|m| !m.is_empty()) {
        return Ok(now_at);
    }
    finish(records, &shot).await?;
    sync::tell_live(records, c, "screenshot").await;
    Ok(json!({ "id": id, "partBytes": PART_BYTES, "missing": [], "done": true }))
}

/// What is wrong with the bytes of a screenshot, or their type.
fn judge(shot: &Document, bytes: &[u8]) -> Result<&'static str, &'static str> {
    let hash: String = Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    if bytes.len() as i64 != int(shot, "size") || hash != text(shot, "sha256") {
        return Err("This is not the picture that was announced.");
    }
    let mime = files::sniff(bytes, "")
        .filter(|m| KINDS.contains(m))
        .ok_or("This is not a JPEG, PNG or WebP picture.")?;
    match files::dimensions(bytes) {
        Some((w, h)) if i64::from(w.max(h)) <= MAX_SIDE => Ok(mime),
        _ => Err("This picture cannot be read."),
    }
}

/// Puts the pieces together once all are there.
async fn finish(records: &Records, shot: &Document) -> Answer<()> {
    let (db, id) = (&records.db, text(shot, "_id"));
    let parts = all(db, SHOT_PARTS, doc! { "shot": &id }, doc! { "n": 1 }, 100).await?;
    let mut bytes = Vec::new();
    for p in &parts {
        bytes.extend(p.get_binary_generic("data").ok().into_iter().flatten());
    }
    let mime = match judge(shot, &bytes) {
        Ok(mime) => mime,
        Err(why) => {
            delete_shots(db, doc! { "_id": &id }).await?;
            return Err(refuse(422, "bad-image", why));
        }
    };
    // Two last pieces at once: the second finds the picture taken.
    let mine = doc! { "_id": &id, "done": false, "writing": { "$exists": false } };
    let taken = coll(db, SHOTS)
        .update_one(mine, doc! { "$set": { "writing": true } })
        .await?;
    if taken.modified_count == 0 {
        return Ok(());
    }
    let mut up = images(db)
        .open_upload_stream(&id)
        .id(Bson::String(id.clone()))
        .await?;
    let written = async {
        up.write_all(&bytes).await?;
        up.close().await
    };
    let set = match written.await {
        Ok(()) => doc! { "$set": { "done": true, "mime": mime }, "$unset": { "writing": "" } },
        Err(e) => {
            let again = doc! { "$unset": { "writing": "" } };
            coll(db, SHOTS)
                .update_one(doc! { "_id": &id }, again)
                .await?;
            return Err(ApiError::internal(&e).into());
        }
    };
    coll(db, SHOTS).update_one(doc! { "_id": &id }, set).await?;
    coll(db, SHOT_PARTS)
        .delete_many(doc! { "shot": &id })
        .await?;
    Ok(())
}

/// Until when its person may delete a screenshot.
fn deletable_until(s: &Settings, shot: &Document) -> Option<i64> {
    let rule = &s.delete_screenshots;
    rule.allowed
        .then(|| int(shot, "takenAt") + rule.within_minutes * MINUTE)
}

/// How busy the piece was in which a picture was taken, 0 to 100, while it is known.
fn activity(pieces: &[Document], at: i64) -> Option<i64> {
    let piece = pieces
        .iter()
        .find(|p| int(p, "startedAt") <= at && at <= int(p, "endedAt"))?;
    let active = int(piece, "activeMs");
    let all = active + int(piece, "idleMs");
    (all > 0).then(|| (active * 100 + all / 2) / all)
}

/// The screenshots of one day, without their pictures.
pub async fn of_day(
    records: &Records,
    org: &str,
    email: &str,
    day: &str,
    s: &Settings,
) -> ApiResult<Vec<Value>> {
    let filter = doc! { "org": org, "email": email, "day": day, "done": true };
    let rows = all(
        &records.db,
        SHOTS,
        filter,
        doc! { "takenAt": 1, "screen": 1 },
        2000,
    )
    .await?;
    let pieces = doc! { "org": org, "email": email, "day": day };
    let pieces = all(
        &records.db,
        INTERVALS,
        pieces,
        doc! { "startedAt": 1 },
        2000,
    )
    .await?;
    let row = |d: &Document| {
        json!({
            "activity": activity(&pieces, int(d, "takenAt")), "id": text(d, "id"), "session": text(d, "session"), "takenAt": int(d, "takenAt"), "screen": int(d, "screen"),
            "width": int(d, "width"), "height": int(d, "height"), "blurred": flag(d, "blurred"), "webcam": flag(d, "webcam"),
            "deletableUntil": deletable_until(s, d),
        })
    };
    Ok(rows.iter().map(row).collect())
}

/// `POST /api/device/screenshots/<id>/delete`, and the same on the person's own page. One that is gone is fine.
pub async fn delete_own(records: &Records, org: &str, email: &str, id: &str) -> Answer<Value> {
    if let Some(shot) = find(records, org, email, id).await? {
        let (s, _) = settings::read(records, org).await?;
        if deletable_until(&s, &shot).is_none_or(|until| now() > until) {
            return Err(refuse(
                403,
                "not-allowed",
                "This screenshot cannot be deleted (any more). Ask the person who manages your time.",
            ));
        }
        delete_shots(&records.db, doc! { "_id": text(&shot, "_id") }).await?;
    }
    Ok(json!({ "deleted": true }))
}

/// Deletes a screenshot from the portal: the person within the rules, an owner or admin at any time.
pub async fn delete(records: &Records, v: &Viewer, g: &Grant, id: &str) -> ApiResult<Value> {
    if v.all {
        delete_shots(&records.db, doc! { "_id": key(&v.org, &g.email, id) }).await?;
        return Ok(json!({ "deleted": true }));
    }
    if v.email != g.email {
        return Err(ApiError::forbidden(
            "Only the person and the organization's owners and admins can delete screenshots.",
        ));
    }
    let own = delete_own(records, &v.org, &g.email, id).await;
    own.map_err(|r| ApiError::new(r.status, r.message))
}

/// Writes down that somebody looked at another person's `what` (a screenshot, the places of a day).
pub async fn looked(
    records: &Records,
    v: &Viewer,
    g: &Grant,
    what: &str,
    thing: &str,
    of: i64,
) -> ApiResult<()> {
    if v.email == g.email {
        return Ok(());
    }
    let today = zone::local(&records.db, "UTC", now()).await?.day;
    let id = format!("{}|{}|{what}|{thing}|{}|{today}", v.org, g.email, v.email);
    let set = doc! {
        "$set": { "org": &v.org, "email": &g.email, "by": &v.email, "name": &v.name, "what": what, "of": of, "at": now() },
        "$inc": { "times": 1 },
    };
    coll(&records.db, LOOKS)
        .update_one(doc! { "_id": id }, set)
        .upsert(true)
        .await?;
    Ok(())
}

/// Who looked at this person's screenshots and places, newest first.
pub async fn looks(records: &Records, org: &str, email: &str) -> ApiResult<Vec<Value>> {
    let rows = all(
        &records.db,
        LOOKS,
        doc! { "org": org, "email": email },
        doc! { "at": -1, "_id": 1 },
        200,
    )
    .await?;
    let row = |d: &Document| {
        json!({
            "by": text(d, "by"), "name": text(d, "name"), "what": text(d, "what"), "of": int(d, "of"), "at": int(d, "at"),
            "times": int(d, "times"),
        })
    };
    Ok(rows.iter().map(row).collect())
}

/// A screenshot that arrived whole.
async fn whole(records: &Records, org: &str, email: &str, id: &str) -> ApiResult<Document> {
    find(records, org, email, id)
        .await?
        .filter(|d| flag(d, "done"))
        .ok_or_else(|| ApiError::not_found("This screenshot was deleted."))
}

/// The picture of a screenshot for somebody who may see this person's time; `small` for the list.
pub async fn image(
    records: &Records,
    v: &Viewer,
    g: &Grant,
    id: &str,
    small: bool,
) -> ApiResult<Response> {
    let shot = whole(records, &v.org, &g.email, id).await?;
    looked(records, v, g, "screenshot", id, int(&shot, "takenAt")).await?;
    picture(records, &shot, small).await
}

/// `GET /api/device/screenshots/<id>`: one of the person's own, while the organization shows them in the app.
pub async fn own(records: &Records, c: &Caller, id: &str, small: bool) -> Answer<Response> {
    let (s, _) = settings::read(records, &c.org).await?;
    if !s.screenshots.in_app {
        let why = "This organization shows screenshots on your page in the portal, not in the app.";
        return Err(refuse(403, "off", why));
    }
    let shot = whole(records, &c.org, c.email(), id).await?;
    Ok(picture(records, &shot, small).await?)
}

/// The small picture the app made, if one is wanted and there is one.
async fn thumb(records: &Records, shot: &Document, small: bool) -> ApiResult<Option<Document>> {
    if !small {
        return Ok(None);
    }
    let found = doc! { "_id": text(shot, "_id") };
    Ok(coll(&records.db, SHOT_THUMBS).find_one(found).await?)
}

async fn picture(records: &Records, shot: &Document, small: bool) -> ApiResult<Response> {
    let mut bytes = Vec::new();
    let mime = if let Some(t) = thumb(records, shot, small).await? {
        bytes.extend(t.get_binary_generic("data").ok().into_iter().flatten());
        text(&t, "mime")
    } else {
        let mut down = images(&records.db)
            .open_download_stream(Bson::String(text(shot, "_id")))
            .await?;
        down.read_to_end(&mut bytes)
            .await
            .map_err(|e| ApiError::internal(&e))?;
        text(shot, "mime")
    };
    let name = format!(
        "screenshot-{}.{}",
        text(shot, "day"),
        mime.rsplit('/').next().unwrap_or("jpg")
    );
    let value = |s: &str| HeaderValue::from_str(s).map_err(|e| ApiError::internal(&e));
    let headers = [
        (header::CONTENT_TYPE, value(&mime)?),
        (
            header::CONTENT_DISPOSITION,
            value(&files::content_disposition(&mime, &name))?,
        ),
        (
            header::CACHE_CONTROL,
            HeaderValue::from_static("private, no-store"),
        ),
    ];
    Ok((headers, bytes).into_response())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pieces_cover_the_whole_picture() {
        assert_eq!(
            [1, PART_BYTES, PART_BYTES + 1, MAX_BYTES].map(pieces),
            [1, 1, 2, 52]
        );
    }

    #[test]
    fn only_the_announced_picture_is_kept() {
        let gif = b"GIF89a\x01\0\x01\0\0\0\0";
        let hash: String = Sha256::digest(gif)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        let shot = doc! { "size": gif.len() as i64, "sha256": hash };
        assert!(judge(&shot, gif).unwrap_err().contains("JPEG"));
        assert!(judge(&shot, b"other").unwrap_err().contains("announced"));
    }
}
