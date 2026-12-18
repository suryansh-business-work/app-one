//! The library's folders: names in a tree. Every member may make one; whoever made it, or an admin, renames, moves or
//! deletes it. Deleting a folder moves what is in it one folder up: nothing is lost with a folder.

use crate::model::{LIBRARY, Viewer, iso};
use crate::store;
use futures::TryStreamExt;
use mongodb::bson::{Bson, DateTime, Document, doc};
use mongodb::error::{ErrorKind, WriteFailure};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::Records;
use portal_engine::values::FieldErrors;
use serde_json::{Value, json};

pub const FOLDERS: &str = "folders";
const MAX_FOLDERS: usize = 2000;
const MAX_DEPTH: usize = 10;
const NAME_MAX: usize = 80;

#[derive(Debug, Clone)]
pub struct Folder {
    pub id: String,
    pub name: String,
    pub parent: Option<String>,
    pub by: String,
    pub at: Option<String>,
}

impl Folder {
    fn from_doc(d: &Document) -> Option<Self> {
        Some(Self {
            id: d.get_str("_id").ok()?.to_owned(),
            name: d.get_str("name").ok()?.to_owned(),
            parent: d.get_str("parent").ok().map(str::to_owned),
            by: d.get_str("createdBy").unwrap_or_default().to_owned(),
            at: d.get_datetime("createdAt").ok().copied().and_then(iso),
        })
    }

    pub fn view(&self) -> Value {
        json!({ "id": self.id, "name": self.name, "parent": self.parent, "createdBy": self.by, "createdAt": self.at })
    }
}

/// Every folder of an organization.
pub struct Tree(Vec<Folder>);

impl Tree {
    pub async fn load(records: &Records, org: &str) -> ApiResult<Self> {
        let rows: Vec<Document> = store::coll(&records.db, FOLDERS)
            .find(doc! { "org": org })
            .sort(doc! { "key": 1 })
            .await?
            .try_collect()
            .await?;
        Ok(Self(rows.iter().filter_map(Folder::from_doc).collect()))
    }

    pub fn all(&self) -> &[Folder] {
        &self.0
    }

    pub fn get(&self, id: &str) -> Option<&Folder> {
        self.0.iter().find(|f| f.id == id)
    }

    /// From the top folder down to this one.
    pub fn path(&self, id: &str) -> Vec<&Folder> {
        let mut out = Vec::new();
        let mut at = self.get(id);
        while let Some(f) = at {
            out.push(f);
            if out.len() > MAX_DEPTH {
                break;
            }
            at = f.parent.as_deref().and_then(|p| self.get(p));
        }
        out.reverse();
        out
    }

    /// `Brand / Logos`, or None at the top.
    pub fn path_text(&self, id: Option<&str>) -> Option<String> {
        let path = self.path(id?);
        (!path.is_empty()).then(|| {
            path.iter()
                .map(|f| f.name.as_str())
                .collect::<Vec<_>>()
                .join(" / ")
        })
    }

    /// This folder and every folder in it.
    fn with_children(&self, id: &str) -> Vec<String> {
        let mut out = vec![id.to_owned()];
        let mut at = 0;
        while at < out.len() {
            let parent = out[at].clone();
            for f in &self.0 {
                if f.parent.as_deref() == Some(&parent) && !out.contains(&f.id) {
                    out.push(f.id.clone());
                }
            }
            at += 1;
        }
        out
    }

    /// How many levels of folders sit under this one.
    fn height(&self, id: &str) -> usize {
        self.with_children(id)
            .iter()
            .map(|c| self.path(c).len())
            .max()
            .unwrap_or(0)
            .saturating_sub(self.path(id).len())
    }

    /// A folder to put something in: None is the top.
    pub fn target(&self, id: Option<&str>) -> ApiResult<Option<String>> {
        match id.filter(|i| !i.is_empty()) {
            None => Ok(None),
            Some(id) => self
                .get(id)
                .map(|f| Some(f.id.clone()))
                .ok_or_else(|| ApiError::not_found("This folder does not exist.")),
        }
    }
}

/// A 422 about one field.
pub fn field(key: &str, message: impl Into<String>) -> ApiError {
    ApiError::invalid(FieldErrors::from([(key.to_owned(), message.into())]))
}

fn name_of(raw: &str) -> ApiResult<String> {
    let name = raw.trim();
    if name.is_empty() {
        return Err(field("name", "Enter a name."));
    }
    if name.chars().count() > NAME_MAX {
        return Err(field("name", format!("Use at most {NAME_MAX} characters.")));
    }
    if name
        .chars()
        .any(|c| c.is_control() || c == '/' || c == '\\')
    {
        return Err(field("name", "A folder's name cannot contain / or \\."));
    }
    Ok(name.to_owned())
}

/// Two folders beside each other cannot have one name (a unique index sees to it).
fn taken(e: mongodb::error::Error) -> ApiError {
    match &*e.kind {
        ErrorKind::Write(WriteFailure::WriteError(w)) if w.code == 11000 => {
            field("name", "There is already a folder with this name here.")
        }
        _ => e.into(),
    }
}

fn too_deep() -> ApiError {
    field("parent", format!("Folders go at most {MAX_DEPTH} deep."))
}

pub async fn create(
    records: &Records,
    org: &str,
    name: &str,
    parent: Option<&str>,
    by: &str,
) -> ApiResult<Folder> {
    let name = name_of(name)?;
    let tree = Tree::load(records, org).await?;
    if tree.0.len() >= MAX_FOLDERS {
        return Err(ApiError::bad_request(format!(
            "Keep at most {MAX_FOLDERS} folders."
        )));
    }
    let parent = tree.target(parent)?;
    if parent
        .as_deref()
        .is_some_and(|p| tree.path(p).len() >= MAX_DEPTH)
    {
        return Err(too_deep());
    }
    let now = DateTime::now();
    let id = store::new_id();
    store::coll(&records.db, FOLDERS)
        .insert_one(doc! {
            "_id": &id, "org": org, "name": &name, "key": name.to_lowercase(), "parent": &parent,
            "createdBy": by, "createdAt": now, "updatedAt": now,
        })
        .await
        .map_err(taken)?;
    Ok(Folder {
        id,
        name,
        parent,
        by: by.to_owned(),
        at: iso(now),
    })
}

async fn changeable(
    records: &Records,
    org: &str,
    id: &str,
    who: &Viewer,
) -> ApiResult<(Tree, Folder)> {
    let tree = Tree::load(records, org).await?;
    let folder = tree
        .get(id)
        .cloned()
        .ok_or_else(|| ApiError::not_found("This folder does not exist."))?;
    if !who.admin && folder.by != who.email {
        return Err(ApiError::forbidden(
            "Only the person who made this folder or an admin can change it.",
        ));
    }
    Ok((tree, folder))
}

/// Renames a folder, moves it, or both. `parent`: None keeps its place, Some(None) is the top.
pub async fn change(
    records: &Records,
    org: &str,
    id: &str,
    name: Option<&str>,
    parent: Option<Option<&str>>,
    who: &Viewer,
) -> ApiResult<Folder> {
    let (tree, mut folder) = changeable(records, org, id, who).await?;
    if let Some(name) = name {
        folder.name = name_of(name)?;
    }
    if let Some(parent) = parent {
        let parent = tree.target(parent)?;
        if let Some(p) = &parent {
            if tree.with_children(id).contains(p) {
                return Err(field("parent", "A folder cannot go inside itself."));
            }
            if tree.path(p).len() + 1 + tree.height(id) > MAX_DEPTH {
                return Err(too_deep());
            }
        }
        folder.parent = parent;
    }
    store::coll(&records.db, FOLDERS)
        .update_one(
            doc! { "_id": id, "org": org },
            doc! { "$set": {
                "name": &folder.name, "key": folder.name.to_lowercase(), "parent": &folder.parent,
                "updatedAt": DateTime::now(),
            } },
        )
        .await
        .map_err(taken)?;
    Ok(folder)
}

/// Deletes a folder; its files and folders move one folder up. Answers how many files moved.
pub async fn delete(records: &Records, org: &str, id: &str, who: &Viewer) -> ApiResult<u64> {
    let (tree, folder) = changeable(records, org, id, who).await?;
    let beside = |name: &str| {
        tree.0.iter().any(|f| {
            f.parent == folder.parent
                && f.id != folder.id
                && f.name.to_lowercase() == name.to_lowercase()
        })
    };
    if let Some(f) = tree
        .0
        .iter()
        .find(|f| f.parent.as_deref() == Some(id) && beside(&f.name))
    {
        return Err(ApiError::bad_request(format!(
            "\"{}\" cannot move up: there is already a folder with this name there. Rename one of them first.",
            f.name
        )));
    }
    let up = folder.parent.clone().map_or(Bson::Null, Bson::String);
    let db = &records.db;
    // First the folder itself: a folder in it may carry its name.
    store::coll(db, FOLDERS)
        .delete_one(doc! { "_id": id, "org": org })
        .await?;
    store::coll(db, FOLDERS)
        .update_many(
            doc! { "org": org, "parent": id },
            doc! { "$set": { "parent": up.clone() } },
        )
        .await?;
    let moved = store::files(db)
        .update_many(
            doc! { "org": org, "portal": LIBRARY, "folder": id },
            doc! { "$set": { "folder": up } },
        )
        .await?;
    Ok(moved.modified_count)
}
