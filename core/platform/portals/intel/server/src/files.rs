//! Files given with a question. Only their text is kept, as one more entry of the index: only the person who asked may
//! be quoted it, no search finds it, and it goes with its question.

use crate::index::{self, Entry};
use crate::known::{FILE_POLICY, FILES, INTEL};
use crate::reach::Reach;
use crate::rules;
use mongodb::Database;
use mongodb::bson::{Bson, DateTime, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::values::FieldErrors;
use serde::Deserialize;
use serde_json::{Value, json};

const MAX_FILES: usize = 5;
/// Characters of all files of one question together.
const MAX_CHARS: usize = 40_000;

#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct FileInput {
    /// The file's name, like offer.pdf.
    pub name: String,
    /// Its text. All files of a question together have at most 40000 characters.
    pub text: String,
}

/// The files with clean names and texts, or what is wrong with them.
pub fn checked(files: &[FileInput]) -> ApiResult<Vec<FileInput>> {
    let clean: Vec<FileInput> = files
        .iter()
        .map(|f| FileInput {
            name: rules::title_of(&f.name, 120),
            text: f.text.trim().to_owned(),
        })
        .collect();
    let chars: usize = clean.iter().map(|f| f.text.chars().count()).sum();
    let wrong = if clean.len() > MAX_FILES {
        "Add at most 5 files to a question."
    } else if clean.iter().any(|f| f.name.is_empty() || f.text.is_empty()) {
        "A file needs a name and a text."
    } else if chars > MAX_CHARS {
        "The files of a question have at most 40,000 characters together."
    } else {
        return Ok(clean);
    };
    let mut errors = FieldErrors::new();
    errors.insert("files".into(), wrong.into());
    Err(ApiError::invalid(errors))
}

/// Puts the files into the index; `{ id, name }` of each for the question.
pub async fn add(db: &Database, reach: &Reach, files: Vec<FileInput>) -> ApiResult<Vec<Document>> {
    let mut kept = Vec::new();
    for f in files {
        let entry = Entry {
            org: reach.org.clone(),
            portal: INTEL.into(),
            module: FILES.into(),
            record: uuid::Uuid::new_v4().simple().to_string(),
            title: rules::scrub(&f.name),
            only: Some(reach.email.clone()),
            policy: FILE_POLICY.into(),
            fields: vec![(
                "body".into(),
                "File".into(),
                rules::scrub(&rules::plain(&f.text)),
            )],
            at: DateTime::now().timestamp_millis(),
            ..Entry::default()
        };
        index::put(db, &entry).await?;
        let id = index::doc_id(&entry.org, INTEL, FILES, &entry.record);
        kept.push(doc! { "id": id, "name": entry.title });
    }
    Ok(kept)
}

/// The files of a stored question: `(id in the index, name)`.
fn of(message: &Document) -> Vec<(String, String)> {
    let text = |f: &Document, k: &str| f.get_str(k).unwrap_or_default().to_owned();
    message
        .get_array("files")
        .map(|a| {
            a.iter()
                .filter_map(Bson::as_document)
                .map(|f| (text(f, "id"), text(f, "name")))
                .collect()
        })
        .unwrap_or_default()
}

pub fn ids(message: &Document) -> Vec<String> {
    of(message).into_iter().map(|(id, _)| id).collect()
}

/// As the pages show them: the name and the record that opens.
pub fn json_of(message: &Document) -> Value {
    let one = |(id, name): (String, String)| json!({ "name": name, "record": id.rsplit('|').next().unwrap_or_default() });
    json!(of(message).into_iter().map(one).collect::<Vec<_>>())
}

/// Deletes files for good, by their ids in the index.
pub async fn forget(db: &Database, gone: &[String]) -> ApiResult<()> {
    if !gone.is_empty() {
        index::docs(db)
            .delete_many(doc! { "_id": { "$in": gone } })
            .await?;
        index::passages(db)
            .delete_many(doc! { "doc": { "$in": gone } })
            .await?;
    }
    Ok(())
}
