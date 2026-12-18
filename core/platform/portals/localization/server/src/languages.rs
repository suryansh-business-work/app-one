//! An organization's languages: which ones it added, which are on, the default, and how translating and publishing
//! go. One document per organization in `_l10n_settings`.

use mongodb::Collection;
use mongodb::bson::{self, DateTime, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::i18n::{Language, SOURCE};
use portal_engine::records::Records;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::HashSet;

pub const SETTINGS: &str = "_l10n_settings";
/// The most languages an organization adds.
pub const LANGUAGES_MAX: usize = 40;

/// Languages to pick from: code, English name, own name, written from right to left. Others can be typed in.
const KNOWN: &[(&str, &str, &str, bool)] = &[
    ("af", "Afrikaans", "Afrikaans", false),
    ("sq", "Albanian", "Shqip", false),
    ("am", "Amharic", "አማርኛ", false),
    ("ar", "Arabic", "العربية", true),
    ("hy", "Armenian", "Հայերեն", false),
    ("as", "Assamese", "অসমীয়া", false),
    ("az", "Azerbaijani", "Azərbaycan", false),
    ("eu", "Basque", "Euskara", false),
    ("be", "Belarusian", "Беларуская", false),
    ("bn", "Bengali", "বাংলা", false),
    ("bs", "Bosnian", "Bosanski", false),
    ("bg", "Bulgarian", "Български", false),
    ("my", "Burmese", "မြန်မာ", false),
    ("ca", "Catalan", "Català", false),
    ("zh-CN", "Chinese (Simplified)", "简体中文", false),
    ("zh-TW", "Chinese (Traditional)", "繁體中文", false),
    ("hr", "Croatian", "Hrvatski", false),
    ("cs", "Czech", "Čeština", false),
    ("da", "Danish", "Dansk", false),
    ("nl", "Dutch", "Nederlands", false),
    ("et", "Estonian", "Eesti", false),
    ("fil", "Filipino", "Filipino", false),
    ("fi", "Finnish", "Suomi", false),
    ("fr", "French", "Français", false),
    ("gl", "Galician", "Galego", false),
    ("ka", "Georgian", "ქართული", false),
    ("de", "German", "Deutsch", false),
    ("el", "Greek", "Ελληνικά", false),
    ("gu", "Gujarati", "ગુજરાતી", false),
    ("he", "Hebrew", "עברית", true),
    ("hi", "Hindi", "हिन्दी", false),
    ("hu", "Hungarian", "Magyar", false),
    ("is", "Icelandic", "Íslenska", false),
    ("id", "Indonesian", "Bahasa Indonesia", false),
    ("it", "Italian", "Italiano", false),
    ("ja", "Japanese", "日本語", false),
    ("kn", "Kannada", "ಕನ್ನಡ", false),
    ("kk", "Kazakh", "Қазақ тілі", false),
    ("km", "Khmer", "ខ្មែរ", false),
    ("ko", "Korean", "한국어", false),
    ("lo", "Lao", "ລາວ", false),
    ("lv", "Latvian", "Latviešu", false),
    ("lt", "Lithuanian", "Lietuvių", false),
    ("ms", "Malay", "Bahasa Melayu", false),
    ("ml", "Malayalam", "മലയാളം", false),
    ("mr", "Marathi", "मराठी", false),
    ("mn", "Mongolian", "Монгол", false),
    ("ne", "Nepali", "नेपाली", false),
    ("nb", "Norwegian", "Norsk bokmål", false),
    ("or", "Odia", "ଓଡ଼ିଆ", false),
    ("fa", "Persian", "فارسی", true),
    ("pl", "Polish", "Polski", false),
    ("pt-BR", "Portuguese (Brazil)", "Português (Brasil)", false),
    (
        "pt-PT",
        "Portuguese (Portugal)",
        "Português (Portugal)",
        false,
    ),
    ("pa", "Punjabi", "ਪੰਜਾਬੀ", false),
    ("ro", "Romanian", "Română", false),
    ("ru", "Russian", "Русский", false),
    ("sr", "Serbian", "Српски", false),
    ("si", "Sinhala", "සිංහල", false),
    ("sk", "Slovak", "Slovenčina", false),
    ("sl", "Slovenian", "Slovenščina", false),
    ("es", "Spanish", "Español", false),
    ("sw", "Swahili", "Kiswahili", false),
    ("sv", "Swedish", "Svenska", false),
    ("ta", "Tamil", "தமிழ்", false),
    ("te", "Telugu", "తెలుగు", false),
    ("th", "Thai", "ไทย", false),
    ("tr", "Turkish", "Türkçe", false),
    ("uk", "Ukrainian", "Українська", false),
    ("ur", "Urdu", "اردو", true),
    ("uz", "Uzbek", "Oʻzbek", false),
    ("vi", "Vietnamese", "Tiếng Việt", false),
    ("cy", "Welsh", "Cymraeg", false),
    ("zu", "Zulu", "isiZulu", false),
];

pub fn known() -> Vec<Language> {
    KNOWN
        .iter()
        .map(|(code, name, native, rtl)| Language {
            code: (*code).into(),
            name: (*name).into(),
            native_name: (*native).into(),
            rtl: *rtl,
        })
        .collect()
}

/// A language the organization added.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrgLanguage {
    #[serde(flatten)]
    pub language: Language,
    /// People can choose it; off, it can be translated first.
    #[serde(default)]
    pub on: bool,
}

fn yes() -> bool {
    true
}

/// What people save.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Choice {
    pub languages: Vec<OrgLanguage>,
    pub default: String,
    /// Approved texts reach the portals by themselves.
    #[serde(default = "yes")]
    pub auto_publish: bool,
    /// New texts are translated by AI by themselves, for review.
    #[serde(default)]
    pub auto_translate: bool,
    /// The portals that are translated; empty: all of them.
    #[serde(default)]
    pub portals: Vec<String>,
}

impl Default for Choice {
    fn default() -> Self {
        Self {
            languages: vec![OrgLanguage {
                language: Language::english(),
                on: true,
            }],
            default: SOURCE.into(),
            auto_publish: true,
            auto_translate: false,
            portals: Vec::new(),
        }
    }
}

/// The languages of an organization as they are kept.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    #[serde(flatten)]
    pub choice: Choice,
    /// 0 while the organization never saved any.
    #[serde(default)]
    pub version: i64,
    #[serde(default)]
    pub updated_by: String,
    /// Something approved is not published yet.
    #[serde(default)]
    pub unpublished: bool,
}

impl Settings {
    pub fn language(&self, code: &str) -> Option<&Language> {
        self.choice
            .languages
            .iter()
            .map(|l| &l.language)
            .find(|l| l.code == code)
    }

    /// The languages people can choose.
    pub fn on(&self) -> Vec<&Language> {
        self.choice
            .languages
            .iter()
            .filter(|l| l.on)
            .map(|l| &l.language)
            .collect()
    }

    /// The languages to translate into: all that were added, but English.
    pub fn targets(&self) -> impl Iterator<Item = &Language> {
        self.choice
            .languages
            .iter()
            .map(|l| &l.language)
            .filter(|l| l.code != SOURCE)
    }

    /// Is `portal` translated? What every portal shares always is.
    pub fn covers(&self, portal: &str) -> bool {
        self.choice.portals.is_empty() || self.choice.portals.iter().any(|p| p == portal)
    }
}

pub fn coll(records: &Records) -> Collection<Document> {
    records.db.collection(SETTINGS)
}

pub fn read(row: Document) -> ApiResult<Settings> {
    bson::from_document(row).map_err(|e| ApiError::internal(&e))
}

pub async fn load(records: &Records, org: &str) -> ApiResult<Settings> {
    let row = coll(records).find_one(doc! { "_id": org }).await?;
    row.map_or_else(|| Ok(Settings::default()), read)
}

/// `hi`, `fil`, `pt-BR`, `zh-Hant`, `sr-Latn-RS`
fn good_code(code: &str) -> bool {
    let mut parts = code.split('-');
    let language = parts.next().unwrap_or_default();
    let letters = |s: &str| s.chars().all(|c| c.is_ascii_alphabetic());
    (2..=3).contains(&language.len())
        && language.chars().all(|c| c.is_ascii_lowercase())
        && code.len() <= 15
        && parts.all(|p| {
            matches!(p.len(), 2 | 4)
                && letters(p)
                && p.starts_with(|c: char| c.is_ascii_uppercase())
        })
}

fn field(key: &str, why: impl Into<String>) -> ApiError {
    let mut errors = portal_engine::values::FieldErrors::new();
    errors.insert(key.into(), why.into());
    ApiError::invalid(errors)
}

impl Choice {
    /// Trims and checks what was sent. `portals`: the ones that exist.
    fn checked(mut self, portals: &[String]) -> ApiResult<Self> {
        if self.languages.len() > LANGUAGES_MAX {
            return Err(field(
                "languages",
                format!("Add at most {LANGUAGES_MAX} languages."),
            ));
        }
        let mut seen = HashSet::new();
        for l in &mut self.languages {
            let l = &mut l.language;
            for text in [&mut l.code, &mut l.name, &mut l.native_name] {
                *text = text.trim().to_owned();
            }
            if l.native_name.is_empty() {
                l.native_name.clone_from(&l.name);
            }
            if !good_code(&l.code) {
                return Err(field(
                    "languages",
                    format!(
                        "\"{}\" is not a language code. Use one like hi or pt-BR.",
                        l.code
                    ),
                ));
            }
            if l.name.is_empty()
                || l.name.chars().count() > 60
                || l.native_name.chars().count() > 60
            {
                return Err(field(
                    "languages",
                    format!("Give {} a name of at most 60 characters.", l.code),
                ));
            }
            if !seen.insert(l.code.clone()) {
                return Err(field(
                    "languages",
                    format!("{} is in the list twice.", l.name),
                ));
            }
        }
        if !seen.contains(SOURCE) {
            return Err(field(
                "languages",
                "English stays in the list: it is the language of every text. You can switch it off.",
            ));
        }
        if !self
            .languages
            .iter()
            .any(|l| l.on && l.language.code == self.default)
        {
            return Err(field(
                "default",
                "The default has to be a language that is switched on.",
            ));
        }
        self.portals.sort();
        self.portals.dedup();
        if let Some(bad) = self.portals.iter().find(|p| !portals.contains(p)) {
            return Err(field("portals", format!("There is no portal \"{bad}\".")));
        }
        Ok(self)
    }
}

/// Saves the languages of `org`. `version`: the one that was read (0: never saved).
pub async fn save(
    records: &Records,
    org: &str,
    by: &str,
    choice: Choice,
    version: i64,
    portals: &[String],
) -> ApiResult<Settings> {
    let choice = choice.checked(portals)?;
    let stale = async || -> ApiResult<ApiError> {
        Ok(ApiError::conflict(json!(load(records, org).await?)))
    };
    let next = Settings {
        choice,
        version: version + 1,
        updated_by: by.to_owned(),
        unpublished: true,
    };
    let mut set = bson::to_document(&next).map_err(|e| ApiError::internal(&e))?;
    set.insert("updatedAt", DateTime::now());
    let saved = if version == 0 {
        set.insert("_id", org);
        coll(records).insert_one(set).await.map(|_| true)
    } else {
        coll(records)
            .update_one(
                doc! { "_id": org, "version": version },
                doc! { "$set": set },
            )
            .await
            .map(|r| r.matched_count == 1)
    };
    match saved {
        Ok(true) => Ok(next),
        Ok(false) => Err(stale().await?),
        Err(e) if is_taken(&e) => Err(stale().await?),
        Err(e) => Err(e.into()),
    }
}

/// Is it the error of a second document with the same id?
pub fn is_taken(e: &mongodb::error::Error) -> bool {
    use mongodb::error::{ErrorKind, WriteFailure};
    match &*e.kind {
        ErrorKind::Write(WriteFailure::WriteError(w)) => w.code == 11000,
        ErrorKind::Command(c) => c.code == 11000,
        _ => false,
    }
}

/// The texts of the portals changed: every organization's bundles are looked at again.
pub async fn mark_all(records: &Records) -> ApiResult<()> {
    coll(records)
        .update_many(doc! {}, doc! { "$set": { "unpublished": true } })
        .await?;
    Ok(())
}

/// Something approved waits to be published.
pub async fn mark(records: &Records, org: &str) -> ApiResult<()> {
    coll(records)
        .update_one(
            doc! { "_id": org },
            doc! { "$set": { "unpublished": true } },
        )
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_known_language_can_be_added() {
        let all = known();
        let codes: HashSet<&str> = all.iter().map(|l| l.code.as_str()).collect();
        assert_eq!(codes.len(), all.len());
        for l in &all {
            assert!(good_code(&l.code), "{}", l.code);
            assert!(!l.name.is_empty() && !l.native_name.is_empty());
        }
        assert!(good_code("sr-Latn-RS"));
        for bad in ["", "e", "HI", "hindi", "hi-in", "pt_BR", "hi-"] {
            assert!(!good_code(bad), "{bad}");
        }
    }
}
