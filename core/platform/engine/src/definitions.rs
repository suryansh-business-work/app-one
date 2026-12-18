//! What portals know of each other (README "Definitions of other portals"). Every portal tells what it is made of when
//! it starts (`<portal>.definition.snapshot`): its modules, their fields with types and `private` flags, whose the
//! records are and where they open. A portal whose extension asks for them ([`Extension::definitions`]) keeps what it
//! hears in its own database and reads it with [`Records::definitions`], so no portal is built with another's
//! `portal.json`. It asks once at start (`<portal>.definition-requests.created`) and every portal answers again.
//!
//! What was not heard is unknown, and unknown means private: [`Book::shareable`] lets only fields through that their
//! own portal called not private.
//!
//! [`Extension::definitions`]: crate::extension::Extension::definitions

use crate::def::{FieldOption, FieldType, PortalDef};
use crate::events::{Envelope, OUTBOX};
use crate::records::Records;
use futures::TryStreamExt;
use mongodb::bson::{DateTime, Document, doc};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::any::Any;
use std::sync::{Arc, OnceLock, PoisonError, RwLock};

/// `<portal>.definition.snapshot`
pub const SUFFIX: &str = ".definition.snapshot";
const REQUESTS: &str = "definition-requests";
/// The definitions a portal heard, by portal, in its own database.
pub const STORE: &str = "_definitions";
/// More than any portal may have (`def.rs`), so that only nonsense is refused.
const MODULES_MAX: usize = 200;

fn yes() -> bool {
    true
}

/// A field, as much of it as others need.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FieldInfo {
    pub key: String,
    pub label: String,
    #[serde(rename = "type")]
    pub kind: FieldType,
    /// Never leaves its portal's own pages. So it is when the portal does not say.
    #[serde(default = "yes")]
    pub private: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub options: Vec<FieldOption>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub currency: Option<String>,
    /// `ref`: the module of the same portal it links to.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub module: Option<String>,
}

impl FieldInfo {
    pub fn option_label<'a>(&'a self, value: &'a str) -> &'a str {
        let option = self.options.iter().find(|o| o.value == value);
        option.map_or(value, |o| o.label.as_str())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModuleInfo {
    pub id: String,
    pub name: String,
    pub singular: String,
    pub title_field: String,
    /// The email field that says whose record it is.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub owner: Option<String>,
    /// Only the platform team opens it. So it is when the portal does not say.
    #[serde(default = "yes")]
    pub admin_only: bool,
    /// The section that lists its records: `/o/<organization>/<section>`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub section: Option<String>,
    /// Those this build can read: a field of a type it does not know is left out, so it counts as private.
    #[serde(deserialize_with = "readable")]
    pub fields: Vec<FieldInfo>,
}

impl ModuleInfo {
    pub fn field(&self, key: &str) -> Option<&FieldInfo> {
        self.fields.iter().find(|f| f.key == key)
    }
}

fn readable<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Vec<FieldInfo>, D::Error> {
    let all = Vec::<Value>::deserialize(d)?;
    Ok(all
        .into_iter()
        .filter_map(|f| serde_json::from_value(f).ok())
        .collect())
}

/// A portal as it describes itself.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PortalInfo {
    pub id: String,
    pub name: String,
    pub modules: Vec<ModuleInfo>,
}

impl PortalInfo {
    pub fn of(def: &PortalDef) -> Self {
        let modules = def.modules.iter().map(|m| ModuleInfo {
            id: m.id.clone(),
            name: m.name.clone(),
            singular: m.singular.clone(),
            title_field: m.title_field.clone(),
            owner: m.owner.clone(),
            admin_only: def.admin_only(&m.id),
            section: def
                .sections
                .iter()
                .find(|s| s.module.as_deref() == Some(m.id.as_str()) && s.id != "overview")
                .map(|s| s.id.clone()),
            fields: m
                .fields
                .iter()
                .map(|f| FieldInfo {
                    key: f.key.clone(),
                    label: f.label.clone(),
                    kind: f.kind,
                    private: f.private,
                    options: f.options.clone(),
                    currency: f.currency.clone(),
                    module: f.module.clone(),
                })
                .collect(),
        });
        Self {
            id: def.id.clone(),
            name: def.name.clone(),
            modules: modules.collect(),
        }
    }

    pub fn module(&self, id: &str) -> Option<&ModuleInfo> {
        self.modules.iter().find(|m| m.id == id)
    }

    fn check(&self, source: &str) -> Result<(), String> {
        if self.id != source {
            return Err(format!("{source} may not describe {}", self.id));
        }
        if self.name.trim().is_empty() || !(1..=MODULES_MAX).contains(&self.modules.len()) {
            return Err(format!("{source}: a definition needs a name and modules"));
        }
        for (i, m) in self.modules.iter().enumerate() {
            let twice = self.modules[..i].iter().any(|o| o.id == m.id);
            let keys_twice = m
                .fields
                .iter()
                .enumerate()
                .any(|(i, f)| m.fields[..i].iter().any(|o| o.key == f.key));
            if twice || keys_twice || m.id.is_empty() || m.title_field.is_empty() {
                return Err(format!("{source}: the module {} is not valid", m.id));
            }
        }
        Ok(())
    }

    fn hash(&self) -> String {
        let text = serde_json::to_string(self).unwrap_or_default();
        let digest = Sha256::digest(text.as_bytes());
        digest.iter().take(8).map(|b| format!("{b:02x}")).collect()
    }
}

/// Every definition heard so far.
#[derive(Default)]
pub struct Book {
    pub portals: Vec<PortalInfo>,
    /// Portals with the hashes of what they said: whether a book that was read again is another one.
    hashes: Vec<(String, String)>,
    made: OnceLock<Arc<dyn Any + Send + Sync>>,
}

impl Book {
    pub fn portal(&self, id: &str) -> Option<&PortalInfo> {
        self.portals.iter().find(|p| p.id == id)
    }

    pub fn module(&self, portal: &str, module: &str) -> Option<&ModuleInfo> {
        self.portal(portal)?.module(module)
    }

    /// The values of a record of `portal.module` that may be shown outside that portal: only fields it described and
    /// did not call private, and without the tokens of personal links in their texts. File events
    /// ([`crate::file_events`]) are the engine's own and hold nothing private.
    pub fn shareable(
        &self,
        portal: &str,
        module: &str,
        values: &Map<String, Value>,
    ) -> Map<String, Value> {
        let Some(p) = self.portal(portal) else {
            return Map::new();
        };
        let shown = |key: &String| match p.module(module) {
            Some(m) => m.field(key).is_some_and(|f| !f.private),
            None => module == "files" && crate::file_events::KEYS.contains(&key.as_str()),
        };
        values
            .iter()
            .filter(|(k, _)| shown(k))
            .map(|(k, v)| {
                let mut v = v.clone();
                crate::links::hide_links(&mut v);
                (k.clone(), v)
            })
            .collect()
    }

    /// Whether the title of a record of `portal.module` may be shown outside that portal.
    pub fn title_shareable(&self, portal: &str, module: &str) -> bool {
        match self.portal(portal).map(|p| p.module(module)) {
            Some(Some(m)) => m.field(&m.title_field).is_some_and(|f| !f.private),
            Some(None) => module == "files",
            None => false,
        }
    }

    /// What an extension works out from the definitions, made once per book. One type per portal.
    pub fn made<T: Send + Sync + 'static>(&self, make: impl Fn(&[PortalInfo]) -> T) -> Arc<T> {
        let kept = self.made.get_or_init(|| Arc::new(make(&self.portals)));
        let kept = kept.clone().downcast::<T>();
        kept.unwrap_or_else(|_| Arc::new(make(&self.portals)))
    }
}

/// The book in memory, shared by every clone of [`Records`].
#[derive(Default)]
pub(crate) struct Shelf {
    book: RwLock<Arc<Book>>,
    /// One reads from the database at a time, so that an older reading never replaces a newer one.
    reading: tokio::sync::Mutex<()>,
}

impl Records {
    /// What the other portals said they are made of. Empty until they did, and in a portal whose extension does not
    /// ask for it.
    pub fn definitions(&self) -> Arc<Book> {
        self.shelf
            .book
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }
}

/// When this process started telling what it is. An older replica that answers late does not replace a newer one.
fn since() -> i64 {
    static SINCE: OnceLock<i64> = OnceLock::new();
    *SINCE.get_or_init(|| DateTime::now().timestamp_millis())
}

/// The event with which the portal `def` describes itself.
pub(crate) fn snapshot(def: &PortalDef, since: i64) -> Envelope {
    let info = PortalInfo::of(def);
    let mut data = json!(info);
    data["hash"] = json!(info.hash());
    data["since"] = json!(since);
    Envelope::new(&format!("{}{SUFFIX}", def.id), &def.id, "", "", 0, data)
}

async fn queue(records: &Records, ev: &Envelope) -> Result<(), String> {
    records
        .db
        .collection::<Document>(OUTBOX)
        .insert_one(ev.outbox_doc())
        .await
        .map_err(|e| e.to_string())?;
    records.outbox_ready.notify_one();
    Ok(())
}

/// At start, with events on: tells what this portal is, and asks the others when the extension wants to know.
pub(crate) async fn start(records: &Records) -> Result<(), String> {
    queue(records, &snapshot(&records.def, since())).await?;
    if records.hooks.definitions {
        let id = &records.def.id;
        let kind = format!("{id}.{REQUESTS}.created");
        queue(records, &Envelope::new(&kind, id, "", "", 0, json!({}))).await?;
    }
    Ok(())
}

pub(crate) fn bindings(records: &Records) -> Vec<String> {
    let mut keys = vec![format!("*.{REQUESTS}.created")];
    if records.hooks.definitions {
        keys.push(format!("*{SUFFIX}"));
    }
    keys
}

pub(crate) async fn on_event(records: &Records, ev: &Envelope) -> Result<(), String> {
    if ev.source == records.def.id {
        return Ok(());
    }
    if ev.kind == format!("{}.{REQUESTS}.created", ev.source) {
        return if records.events {
            queue(records, &snapshot(&records.def, since())).await
        } else {
            Ok(())
        };
    }
    if records.hooks.definitions && ev.kind == format!("{}{SUFFIX}", ev.source) {
        keep(records, ev).await?;
        load(records).await.map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Keeps a definition unless a newer one of that portal is already here.
pub(crate) async fn keep(records: &Records, ev: &Envelope) -> Result<(), String> {
    let info: PortalInfo = serde_json::from_value(ev.data.clone())
        .map_err(|e| format!("the definition of {}: {e}", ev.source))?;
    info.check(&ev.source)?;
    let now = DateTime::now();
    // A clock that runs ahead must not keep later definitions out.
    let since = ev.data["since"]
        .as_i64()
        .ok_or_else(|| format!("the definition of {} does not say since when", ev.source))?
        .min(now.timestamp_millis());
    let body = serde_json::to_string(&info).map_err(|e| e.to_string())?;
    let written = records
        .db
        .collection::<Document>(STORE)
        .update_one(
            doc! { "_id": &info.id, "since": { "$lte": since } },
            doc! { "$set": { "since": since, "hash": info.hash(), "body": body, "at": now } },
        )
        .upsert(true)
        .await;
    match written {
        Ok(_) => Ok(()),
        Err(e) if crate::tenancy::is_duplicate(&e) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

/// Reads the definitions from the database: at start, when one changed, and every minute for what another replica
/// heard (`setup::watch`).
pub(crate) async fn load(records: &Records) -> Result<(), mongodb::error::Error> {
    if !records.hooks.definitions {
        return Ok(());
    }
    let _one = records.shelf.reading.lock().await;
    let rows: Vec<Document> = records
        .db
        .collection::<Document>(STORE)
        .find(doc! {})
        .sort(doc! { "_id": 1 })
        .await?
        .try_collect()
        .await?;
    let mut book = Book::default();
    for d in &rows {
        // One an earlier build kept and this one cannot read is unknown until its portal tells again.
        let body = d.get_str("body").unwrap_or_default();
        if let Ok(info) = serde_json::from_str::<PortalInfo>(body) {
            let hash = d.get_str("hash").unwrap_or_default();
            book.hashes.push((info.id.clone(), hash.to_owned()));
            book.portals.push(info);
        }
    }
    let mut kept = records
        .shelf
        .book
        .write()
        .unwrap_or_else(PoisonError::into_inner);
    if kept.hashes != book.hashes {
        *kept = Arc::new(book);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn info() -> PortalInfo {
        PortalInfo::of(&PortalDef::parse(crate::testdata::OWNED).unwrap())
    }

    #[test]
    fn says_what_others_need_and_no_more() {
        let v = json!(info());
        let m = &v["modules"][0];
        assert_eq!(
            (&v["id"], &v["name"]),
            (&json!("employee"), &json!("Employee"))
        );
        assert_eq!(
            (&m["owner"], &m["section"]),
            (&json!("employee"), &json!("claims"))
        );
        assert_eq!(m["adminOnly"], false);
        assert_eq!(
            m["fields"][2],
            json!({ "key": "amount", "label": "Amount", "type": "currency", "private": false, "currency": "INR" })
        );
        assert!(v.get("kpis").is_none() && m.get("description").is_none());
        assert_eq!(info().hash(), info().hash());
    }

    #[test]
    fn what_a_portal_does_not_say_is_private() {
        let mut v = json!(info());
        let m = &mut v["modules"][0];
        m.as_object_mut().unwrap().remove("adminOnly");
        m["fields"][0].as_object_mut().unwrap().remove("private");
        m["fields"][1]["type"] = json!("hologram"); // of a newer engine
        let p: PortalInfo = serde_json::from_value(v).unwrap();
        assert!(p.modules[0].admin_only && p.modules[0].fields[0].private);
        assert!(p.modules[0].field("employee").is_none());
        let book = Book {
            portals: vec![p],
            ..Book::default()
        };
        let values = json!({ "title": "x", "employee": "a@x.co", "amount": 5, "later": 1 });
        let values = values.as_object().unwrap();
        let shown = book.shareable("employee", "claims", values);
        assert_eq!(Value::Object(shown), json!({ "amount": 5 }));
        assert!(book.shareable("employee", "other", values).is_empty());
        assert!(book.shareable("hr", "claims", values).is_empty());
        assert!(
            !book.title_shareable("employee", "claims"),
            "a private field"
        );
        assert!(!book.title_shareable("hr", "files"));
        let file = json!({ "name": "a.pdf", "url": "https://x", "secret": 1 });
        let file = file.as_object().unwrap();
        assert_eq!(book.shareable("employee", "files", file).len(), 2);
        assert!(book.shareable("hr", "files", file).is_empty());
        assert!(book.title_shareable("employee", "files"));
    }

    #[test]
    fn refuses_what_is_no_definition() {
        assert!(info().check("employee").is_ok());
        assert!(info().check("hr").unwrap_err().contains("may not describe"));
        let broken = |change: fn(&mut PortalInfo)| {
            let mut p = info();
            change(&mut p);
            p.check("employee").is_err()
        };
        assert!(broken(|p| p.modules.clear()));
        assert!(broken(|p| p.name = " ".into()));
        assert!(broken(|p| p.modules.push(p.modules[0].clone())));
        assert!(broken(|p| {
            let f = p.modules[0].fields[0].clone();
            p.modules[0].fields.push(f);
        }));
        assert!(broken(|p| p.modules[0].title_field.clear()));
    }

    #[test]
    fn works_things_out_once_per_book() {
        let book = Book::default();
        let a = book.made(<[PortalInfo]>::len);
        let b = book.made(|_| 7_usize);
        assert!(Arc::ptr_eq(&a, &b));
        assert_eq!(*book.made(|_| "another type"), "another type");
    }
}
