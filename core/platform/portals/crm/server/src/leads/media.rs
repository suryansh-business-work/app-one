//! A lead's "Logos & Images" (Duncit's `leadMedia` module): two groups, Logos (at most 10) and Images (at most 50),
//! on the engine's image groups (`/api/o/:org/media/leads/:id…`). Uploads past a group's cap are refused, names are
//! 1 to 120 characters, and a lead's images go when the lead is deleted. The MCP tools add an image from an uploaded
//! file or from a public link, rename it, move it to the other group and delete it.

use crate::leads::{service, web};
use mongodb::bson::doc;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::files;
use portal_engine::media::{MEDIA, MediaSpec};
use portal_engine::records::Records;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::BTreeMap;

pub const LOGO: &str = "logo";
pub const IMAGE: &str = "image";
pub const LOGO_MAX: u32 = 10;
pub const IMAGE_MAX: u32 = 50;
pub const NAME_MAX: usize = 120;
pub const SIZE_MB: u32 = 8;

/// The leads module's image groups (`Extension::media`).
pub fn spec() -> MediaSpec {
    MediaSpec::new(service::MODULE)
        .group(LOGO, "Logos", LOGO_MAX)
        .group(IMAGE, "Images", IMAGE_MAX)
        .max_size_mb(SIZE_MB)
}

fn field_error(field: &str, message: &str) -> ApiError {
    let mut f = BTreeMap::new();
    f.insert(field.to_owned(), message.to_owned());
    service::invalid(f)
}

/// Duncit's rename rule: "Give the image a name", "Keep the name under 120 characters".
pub fn check_name(name: &str) -> ApiResult<String> {
    let n = name.trim();
    if n.is_empty() {
        return Err(field_error("name", "Give the image a name"));
    }
    if n.chars().count() > NAME_MAX {
        return Err(field_error(
            "name",
            &format!("Keep the name under {NAME_MAX} characters"),
        ));
    }
    Ok(n.to_owned())
}

fn check_group(group: &str) -> ApiResult<&'static str> {
    match group.trim().to_lowercase().as_str() {
        "logo" | "logos" => Ok(LOGO),
        "image" | "images" => Ok(IMAGE),
        _ => Err(field_error("group", "Pick Logos or Images.")),
    }
}

/// The lead's groups with their images.
pub async fn list(records: &Records, org: &str, lead: &str) -> ApiResult<Value> {
    service::lead(records, org, lead).await?;
    let groups = records.media().list(org, service::MODULE, lead).await?;
    Ok(json!({ "groups": groups }))
}

/// An image to add: an uploaded file (`POST /api/o/:org/files`) or a public link.
#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
#[serde(default, rename_all = "camelCase")]
pub struct AddMedia {
    /// The lead's id.
    pub lead: String,
    /// "logo" or "image".
    pub group: String,
    /// A file already uploaded to the organization (its id).
    pub file_id: Option<String>,
    /// Or a public http(s) link to a PNG, JPEG, GIF or WebP image.
    pub url: Option<String>,
    /// The image's name (the file's name when left out).
    pub name: Option<String>,
}

fn name_from_url(u: &url::Url) -> String {
    u.path_segments()
        .and_then(|mut s| s.next_back().map(str::to_owned))
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "image".into())
}

/// Adds an image to a lead's group (refused once the group is full).
pub async fn add(records: &Records, org: &str, a: &AddMedia, by: &str) -> ApiResult<Value> {
    service::lead(records, org, &a.lead).await?;
    let group = check_group(&a.group)?;
    let name = match a.name.as_deref() {
        Some(n) => Some(check_name(n)?),
        None => None,
    };
    let file_id = match (
        a.file_id.as_deref().filter(|f| !f.is_empty()),
        a.url.as_deref().filter(|u| !u.trim().is_empty()),
    ) {
        (Some(f), _) => f.to_owned(),
        (None, Some(link)) => {
            let u = url::Url::parse(link.trim())
                .map_err(|_| field_error("url", "Enter a valid image link."))?;
            let got = web::fetch(&web::client(), u.as_str()).await?;
            if got.status >= 400 {
                return Err(field_error(
                    "url",
                    &format!("The link answered HTTP {}.", got.status),
                ));
            }
            if got.body.len() > (SIZE_MB as usize) * 1024 * 1024 - 1 {
                return Err(field_error(
                    "url",
                    &format!("The image is over {SIZE_MB} MB. Compress it and try again."),
                ));
            }
            let file_name = files::clean_name(&name_from_url(&u));
            let mime = files::sniff(&got.body, &file_name)
                .filter(|m| m.starts_with("image/"))
                .ok_or_else(|| field_error("url", "This file type is not supported here."))?;
            files::store(&records.db, org, by, &file_name, mime, &got.body)
                .await?
                .id
        }
        (None, None) => {
            return Err(field_error(
                "fileId",
                "Upload a file or give a link to the image.",
            ));
        }
    };
    let item = records
        .media()
        .attach(
            org,
            service::MODULE,
            &a.lead,
            group,
            &file_id,
            name.as_deref(),
            by,
        )
        .await?;
    Ok(json!(item))
}

/// A rename or a move to the other group.
#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
#[serde(default, rename_all = "camelCase")]
pub struct UpdateMedia {
    /// The lead's id.
    pub lead: String,
    /// The image's id.
    pub id: String,
    /// A new name (1 to 120 characters).
    pub name: Option<String>,
    /// Move it to "logo" or "image".
    pub group: Option<String>,
}

pub async fn update(records: &Records, org: &str, u: &UpdateMedia) -> ApiResult<Value> {
    service::lead(records, org, &u.lead).await?;
    let name = match u.name.as_deref() {
        Some(n) => Some(check_name(n)?),
        None => None,
    };
    let group = match u.group.as_deref() {
        Some(g) => Some(check_group(g)?),
        None => None,
    };
    let item = records
        .media()
        .update(org, service::MODULE, &u.lead, &u.id, name.as_deref(), group)
        .await?;
    Ok(json!(item))
}

pub async fn remove(records: &Records, org: &str, lead: &str, id: &str) -> ApiResult<Value> {
    service::lead(records, org, lead).await?;
    records
        .media()
        .remove(org, service::MODULE, lead, id)
        .await?;
    Ok(json!({ "ok": true }))
}

/// How many images the lead has (the tab's count).
pub async fn count(records: &Records, org: &str, lead: &str) -> ApiResult<u64> {
    Ok(records
        .db
        .collection::<mongodb::bson::Document>(MEDIA)
        .count_documents(doc! { "orgId": org, "module": service::MODULE, "record": lead })
        .await?)
}

/// A deleted lead's images go with it (their files once nothing else uses them).
pub async fn forget(records: &Records, org: &str, lead: &str) -> ApiResult<()> {
    records
        .db
        .collection::<mongodb::bson::Document>(MEDIA)
        .delete_many(doc! { "orgId": org, "module": service::MODULE, "record": lead })
        .await?;
    Ok(())
}

#[cfg(test)]
mod unit {
    use super::*;

    #[test]
    fn names_and_groups_follow_duncits_rules() {
        assert_eq!(
            check_name("  ").unwrap_err().message,
            "Give the image a name"
        );
        assert_eq!(
            check_name(&"a".repeat(121)).unwrap_err().message,
            "Keep the name under 120 characters"
        );
        assert_eq!(check_name(" Front ").unwrap(), "Front");
        assert_eq!(check_group("Logos").unwrap(), LOGO);
        assert_eq!(check_group("IMAGE").unwrap(), IMAGE);
        assert!(check_group("video").is_err());
        assert_eq!(
            name_from_url(&url::Url::parse("https://a.in/x/logo.png").unwrap()),
            "logo.png"
        );
        assert_eq!(
            name_from_url(&url::Url::parse("https://a.in/").unwrap()),
            "image"
        );
    }
}
