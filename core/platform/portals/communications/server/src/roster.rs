//! The people of a campaign: read from a pasted list or a CSV (a line each, with or without column names), and kept
//! in a collection of their own, so a list of thousands never travels with the campaign's record or its events.

use crate::compose::{self, Columns};
use crate::routes;
use mongodb::Collection;
use mongodb::IndexModel;
use mongodb::bson::{Bson, DateTime, Document, doc};
use mongodb::options::IndexOptions;
use portal_engine::error::ApiResult;
use portal_engine::records::Records;
use serde::Serialize;
use std::collections::{BTreeMap, HashSet};

const PEOPLE: &str = "_campaign_people";
/// Most people one campaign writes to.
pub const PEOPLE_MAX: usize = 10_000;
const COLUMNS_MAX: usize = 20;
const VALUE_MAX: usize = 300;
/// Someone taken longer ago than this, and not written to, is taken again.
const TAKEN_MS: i64 = 5 * 60_000;
/// The names a column with the address or number usually has.
const EMAIL_NAMES: [&str; 6] = [
    "email",
    "email_address",
    "e_mail",
    "mail",
    "recipient",
    "to",
];
const PHONE_NAMES: [&str; 9] = [
    "phone",
    "phone_number",
    "mobile",
    "mobile_number",
    "whatsapp",
    "whatsapp_number",
    "number",
    "recipient",
    "to",
];

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Person {
    pub to: String,
    pub values: Columns,
}

/// What a list holds.
#[derive(Debug, Default, PartialEq)]
pub struct Roster {
    pub people: Vec<Person>,
    /// The lines that name nobody who can be written to.
    pub wrong: Vec<String>,
    pub twice: usize,
}

/// The cells of a CSV: quotes keep separators and line breaks, two quotes are one.
fn cells(raw: &str, separator: char) -> Vec<Vec<String>> {
    let (mut rows, mut row, mut cell, mut quoted) = (vec![], vec![], String::new(), false);
    let mut chars = raw.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' if quoted && chars.peek() == Some(&'"') => {
                chars.next();
                cell.push('"');
            }
            '"' if quoted => quoted = false,
            '"' if cell.trim().is_empty() => {
                cell.clear();
                quoted = true;
            }
            '\n' if !quoted => {
                row.push(std::mem::take(&mut cell));
                rows.push(std::mem::take(&mut row));
            }
            '\r' if !quoted => {}
            c if c == separator && !quoted => row.push(std::mem::take(&mut cell)),
            c => cell.push(c),
        }
    }
    row.push(cell);
    rows.push(row);
    for cell in rows.iter_mut().flatten() {
        *cell = cell.trim().to_owned();
    }
    rows.retain(|r| r.iter().any(|c| !c.is_empty()));
    rows
}

/// A column's name as a variable writes it: `First name` is `first_name`.
fn column(raw: &str) -> String {
    let mut out = String::new();
    for c in raw.trim().to_lowercase().chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c);
        } else if !out.is_empty() && !out.ends_with('_') {
            out.push('_');
        }
    }
    out.trim_end_matches('_').chars().take(40).collect()
}

/// One person's values by column; the first name is worked out when the list only has the whole name.
fn values(names: &[String], cells: &[String], skip: usize) -> Columns {
    let mut out: Columns = names
        .iter()
        .zip(cells)
        .enumerate()
        .filter(|(i, (name, cell))| *i != skip && !name.is_empty() && !cell.is_empty())
        .map(|(_, (name, cell))| (name.clone(), cell.chars().take(VALUE_MAX).collect()))
        .collect();
    let whole = ["name", "full_name"].into_iter().find_map(|k| out.get(k));
    let first = whole.and_then(|w| w.split_whitespace().next().map(str::to_owned));
    if let Some(first) = first {
        out.entry("first_name".into()).or_insert(first);
    }
    out
}

/// Reads a list. Its first line holds the column names unless somebody who can be written to stands in it.
pub fn read(channel: &str, raw: &str) -> Roster {
    let raw = raw.trim_start_matches('\u{feff}');
    let first = raw.lines().find(|l| !l.trim().is_empty()).unwrap_or("");
    let count = |c: char| first.matches(c).count();
    let separator = ['\t', ';', ',']
        .into_iter()
        .max_by_key(|c| count(*c))
        .unwrap_or(',');
    let rows = cells(raw, separator);
    let mut out = Roster::default();
    let mut seen = HashSet::new();
    let mut add =
        |out: &mut Roster, to: &str, line: &str, values: Columns| match compose::person_key(
            channel, to,
        ) {
            None => out.wrong.push(line.chars().take(80).collect()),
            Some(key) if seen.insert(key.clone()) => out.people.push(Person {
                to: to.to_owned(),
                values,
            }),
            Some(_) => out.twice += 1,
        };
    let usable = |cell: &String| compose::person_key(channel, cell).is_some();
    let header = rows
        .first()
        .is_some_and(|r| rows.len() > 1 && !r.iter().any(usable));
    if !header {
        for cell in rows.iter().flatten().filter(|c| !c.is_empty()) {
            add(&mut out, cell, cell, Columns::new());
        }
        return out;
    }
    let mut names: Vec<String> = rows[0].iter().map(|n| column(n)).collect();
    names.truncate(COLUMNS_MAX);
    let known: &[&str] = if channel == "email" {
        &EMAIL_NAMES
    } else {
        &PHONE_NAMES
    };
    let at = known
        .iter()
        .find_map(|k| names.iter().position(|n| n == k))
        .or_else(|| rows[1].iter().position(usable))
        .unwrap_or(0);
    for row in &rows[1..] {
        let to = row.get(at).map_or("", String::as_str);
        let line = if to.is_empty() {
            row.join(", ")
        } else {
            to.to_owned()
        };
        add(&mut out, to, &line, values(&names, row, at));
    }
    out
}

fn coll(records: &Records) -> Collection<Document> {
    records.db.collection(PEOPLE)
}

fn person(d: &Document) -> Person {
    let values = d.get_document("values").cloned().unwrap_or_default();
    Person {
        to: d.get_str("to").unwrap_or_default().to_owned(),
        values: values
            .iter()
            .filter_map(|(k, v)| Some((k.clone(), v.as_str()?.to_owned())))
            .collect(),
    }
}

/// Keeps the people: after those already there (`more`), or instead of them. Answers how many were on it twice.
pub async fn save(
    records: &Records,
    org: &str,
    campaign: &str,
    channel: &str,
    roster: &Roster,
    more: bool,
) -> ApiResult<usize> {
    let all = if more {
        everyone(records, org, campaign).await?
    } else {
        remove(records, org, campaign).await?;
        vec![]
    };
    let known: HashSet<String> = all
        .iter()
        .filter_map(|p| compose::person_key(channel, &p.to))
        .collect();
    let mut n = last(records, org, campaign).await?;
    let mut docs = Vec::new();
    let mut twice = 0;
    for p in &roster.people {
        if compose::person_key(channel, &p.to).is_some_and(|k| known.contains(&k)) {
            twice += 1;
            continue;
        }
        n += 1;
        let values: Document = p
            .values
            .iter()
            .map(|(k, v)| (k.clone(), Bson::String(v.clone())))
            .collect();
        docs.push(doc! {
            "_id": format!("{campaign}:{n}"), "orgId": org, "campaign": campaign, "n": n, "to": &p.to,
            "values": values, "run": 0_i64, "takenAt": Bson::Null,
        });
    }
    if !docs.is_empty() {
        coll(records).insert_many(docs).await?;
    }
    Ok(twice)
}

async fn last(records: &Records, org: &str, campaign: &str) -> ApiResult<i64> {
    let d = coll(records)
        .find_one(doc! { "orgId": org, "campaign": campaign })
        .sort(doc! { "n": -1 })
        .await?;
    Ok(d.and_then(|d| d.get_i64("n").ok()).unwrap_or(0))
}

pub async fn everyone(records: &Records, org: &str, campaign: &str) -> ApiResult<Vec<Person>> {
    let mut rows = coll(records)
        .find(doc! { "orgId": org, "campaign": campaign })
        .sort(doc! { "n": 1 })
        .await?;
    let mut out = Vec::new();
    while rows.advance().await? {
        out.push(person(&rows.deserialize_current()?));
    }
    Ok(out)
}

pub async fn remove(records: &Records, org: &str, campaign: &str) -> ApiResult<()> {
    coll(records)
        .delete_many(doc! { "orgId": org, "campaign": campaign })
        .await?;
    Ok(())
}

/// How many people still wait for this run's message.
pub async fn left(records: &Records, org: &str, campaign: &str, run: i64) -> ApiResult<u64> {
    let filter = doc! { "orgId": org, "campaign": campaign, "run": { "$lt": run } };
    Ok(coll(records).count_documents(filter).await?)
}

/// The next person this run has not written to, for one sender alone: the number that names them, and who it is.
pub async fn take(
    records: &Records,
    org: &str,
    campaign: &str,
    run: i64,
) -> ApiResult<Option<(i64, Person)>> {
    let stale = DateTime::from_millis(routes::now_ms() - TAKEN_MS);
    let taken = coll(records)
        .find_one_and_update(
            doc! {
                "orgId": org, "campaign": campaign, "run": { "$lt": run },
                "$or": [{ "takenAt": Bson::Null }, { "takenAt": { "$lt": stale } }],
            },
            doc! { "$set": { "takenAt": DateTime::now() } },
        )
        .sort(doc! { "n": 1 })
        .await?;
    Ok(taken.map(|d| (d.get_i64("n").unwrap_or(0), person(&d))))
}

/// Gives someone back: written to in this run (`done`), or still waiting.
pub async fn put_back(
    records: &Records,
    campaign: &str,
    n: i64,
    done: Option<i64>,
) -> ApiResult<()> {
    let mut set = doc! { "takenAt": Bson::Null };
    if let Some(run) = done {
        set.insert("run", run);
    }
    coll(records)
        .update_one(
            doc! { "_id": format!("{campaign}:{n}") },
            doc! { "$set": set },
        )
        .await?;
    Ok(())
}

/// The columns of a list, with how many people have a value in each.
pub fn columns(people: &[Person]) -> BTreeMap<&str, usize> {
    let mut out = BTreeMap::new();
    for key in people.iter().flat_map(|p| p.values.keys()) {
        *out.entry(key.as_str()).or_default() += 1;
    }
    out
}

pub async fn ensure_indexes(records: &Records) -> Result<(), String> {
    let index = |keys: Document, unique: bool| {
        let options = IndexOptions::builder().unique(unique).build();
        IndexModel::builder().keys(keys).options(options).build()
    };
    coll(records)
        .create_indexes([
            index(doc! { "orgId": 1, "campaign": 1, "n": 1 }, true),
            index(doc! { "orgId": 1, "campaign": 1, "run": 1, "n": 1 }, false),
        ])
        .await
        .map_err(|e| e.to_string())?;
    records
        .coll("messages")
        .create_index(index(
            doc! { "orgId": 1, "values.campaign": 1, "createdAt": -1 },
            false,
        ))
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn to(r: &Roster) -> Vec<&str> {
        r.people.iter().map(|p| p.to.as_str()).collect()
    }

    #[test]
    fn reads_a_plain_list() {
        let r = read("email", "a@x.com, b@x.com\nA@x.com\nnobody\n\n");
        assert_eq!(to(&r), ["a@x.com", "b@x.com"]);
        assert_eq!((r.wrong, r.twice), (vec!["nobody".to_owned()], 1));
        assert_eq!(read("email", " \n"), Roster::default());
        // One line that is nobody is a mistake, not a header.
        assert_eq!(read("sms", "phone").wrong, ["phone"]);
    }

    #[test]
    fn reads_a_sheet_with_column_names() {
        let csv = "\u{feff}Full name;Mobile Number;City;Note\r\n\"Asha; Rao\";+91 98765 43210;Pune;\"said \"\"hi\"\"\r\nthere\"\r\nRavi;12;;x\r\n;;Goa;\r\n";
        let r = read("whatsapp", csv);
        assert_eq!(to(&r), ["+91 98765 43210"]);
        assert_eq!(r.wrong, ["12", ", , Goa, "]);
        let v = &r.people[0].values;
        assert_eq!(v["full_name"], "Asha; Rao");
        assert_eq!(v["first_name"], "Asha;");
        assert_eq!(v["note"], "said \"hi\"\r\nthere");
        assert!(!v.contains_key("mobile_number"));
        // Nothing tells which column it is: the one with an address in the first row.
        let r = read("email", "Who\tWhere\nAsha\ta@x.com");
        assert_eq!(to(&r), ["a@x.com"]);
        assert_eq!(columns(&r.people), BTreeMap::from([("who", 1)]));
        assert_eq!(column(" City / Town! "), "city_town");
    }
}
