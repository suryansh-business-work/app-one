//! The choices leads hold (source, lost reason, platform, category, the community and collaboration entries and the
//! dynamic select fields): how many leads hold each one, and changing one for another on every lead that has it. An
//! entry leads still hold cannot be deleted from its option list, nor an option from a dynamic field, without saying
//! what those leads get instead; renaming an entry renames it on its leads. The change runs in the background, a
//! batch a step, and touches nothing else on a lead.

use super::{service, settings};
use crate::data::{clash, invalid_one, options};
use crate::rules::{CustomField, FieldOption};
use portal_engine::error::ApiResult;
use portal_engine::jobs::{JobCtx, NewJob, Step};
use portal_engine::records::{Actor, Outcome, RecordView, Records};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashSet};

/// The job kind that changes one choice for another on leads.
pub const JOB: &str = "lead-choices";
const BATCH: usize = 100;
/// The reports' limit on the leads read at once.
const LEADS: usize = 50_000;
/// Select fields of the module itself; their options are the organization's own lists (Settings).
const MODULE_FIELDS: [&str; 3] = ["leadSource", "lostReason", "platform"];
/// Profile entries of the lead form and the option list each reads.
const PROFILE_FIELDS: [(&str, &str, &str); 3] = [
    (
        "collaborationTypes",
        "Collaboration type",
        options::COLLABORATIONS,
    ),
    ("communityType", "Community type", options::COMMUNITY_TYPES),
    ("meetupFrequency", "Meetup frequency", options::FREQUENCIES),
];
const CUSTOM: &str = "custom.";

/// One thing a lead picks from a list.
#[derive(Debug, Clone, PartialEq)]
pub struct Choice {
    /// `leadSource`, `category`, `communityType`, … or `custom.<key>` for a dynamic field.
    pub id: String,
    pub label: String,
    /// The managed option list (Data › Option lists) it reads, when it does.
    pub list: Option<String>,
    pub options: Vec<FieldOption>,
}

/// One change: every lead with `from` in `field` gets `to`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Move {
    /// What to change, by id (crm_lead_choices): `leadSource`, `lostReason`, `platform`, `category`,
    /// `collaborationTypes`, `communityType`, `meetupFrequency` or `custom.<key>`.
    pub field: String,
    /// The value leads have now.
    pub from: String,
    /// The value they get instead: one of the field's options.
    pub to: String,
}

fn named(names: Vec<String>) -> Vec<FieldOption> {
    names
        .into_iter()
        .map(|n| FieldOption {
            value: n.clone(),
            label: n,
        })
        .collect()
}

/// Everything a lead picks from a list, with the options offered now.
pub async fn all(records: &Records, org: &str) -> ApiResult<Vec<Choice>> {
    let def = records.def_for(org);
    let module = def.module(service::MODULE);
    let mut out: Vec<Choice> = module
        .into_iter()
        .flat_map(|m| &m.fields)
        .filter(|f| MODULE_FIELDS.contains(&f.key.as_str()))
        .map(|f| Choice {
            id: f.key.clone(),
            label: f.label.clone(),
            list: None,
            options: records
                .offered(org, service::MODULE, &f.key)
                .into_iter()
                .map(|(value, label)| FieldOption { value, label })
                .collect(),
        })
        .collect();
    let lists =
        std::iter::once(("category", "Category", options::CATEGORIES)).chain(PROFILE_FIELDS);
    for (id, label, list) in lists {
        out.push(Choice {
            id: id.into(),
            label: label.into(),
            list: Some(list.into()),
            options: named(options::names(records, org, list).await?),
        });
    }
    let (fields, _) = settings::fields(records, org).await?;
    out.extend(
        fields
            .into_iter()
            .filter(|f| f.kind == "select")
            .map(of_field),
    );
    Ok(out)
}

fn of_field(f: CustomField) -> Choice {
    Choice {
        id: format!("{CUSTOM}{}", f.key),
        label: f.label,
        list: (!f.option_list.is_empty()).then_some(f.option_list),
        options: f.options,
    }
}

/// Where a lead keeps the choice: the JSON text field it is in (none for a plain value) and its key there.
fn place(id: &str) -> (Option<&'static str>, &str) {
    if let Some(key) = id.strip_prefix(CUSTOM) {
        return (Some("customFields"), key);
    }
    if PROFILE_FIELDS.iter().any(|(p, _, _)| *p == id) {
        return (Some("profile"), id);
    }
    (None, id)
}

fn inside(values: &Map<String, Value>, blob: &str) -> Map<String, Value> {
    values
        .get(blob)
        .and_then(Value::as_str)
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or_default()
}

/// What the lead has for the choice: none, one or several values.
pub fn held(values: &Map<String, Value>, id: &str) -> Vec<String> {
    let (blob, key) = place(id);
    let found = match blob {
        Some(b) => inside(values, b).remove(key),
        None => values.get(key).cloned(),
    };
    match found {
        Some(Value::String(s)) if !s.is_empty() => vec![s],
        Some(Value::Array(a)) => a
            .iter()
            .filter_map(Value::as_str)
            .map(str::to_owned)
            .collect(),
        _ => Vec::new(),
    }
}

/// Puts `to` where the lead has `from`; whether it had it. A list never ends with the same entry twice.
pub fn replace(values: &mut Map<String, Value>, m: &Move) -> bool {
    let (blob, key) = place(&m.field);
    let Some(b) = blob else {
        return swap(values, key, m);
    };
    let mut held = inside(values, b);
    let changed = swap(&mut held, key, m);
    if changed {
        values.insert(b.into(), json!(Value::Object(held).to_string()));
    }
    changed
}

fn swap(values: &mut Map<String, Value>, key: &str, m: &Move) -> bool {
    match values.get_mut(key) {
        Some(Value::String(s)) if *s == m.from => {
            s.clone_from(&m.to);
            true
        }
        Some(Value::Array(a)) if a.iter().any(|x| *x == m.from) => {
            let mut seen = HashSet::new();
            let next = a
                .iter()
                .map(|x| if *x == m.from { json!(m.to) } else { x.clone() })
                .filter(|x| seen.insert(x.to_string()))
                .collect();
            *a = next;
            true
        }
        _ => false,
    }
}

async fn leads(records: &Records, org: &str) -> ApiResult<Vec<RecordView>> {
    service::every_lead(records, org, LEADS).await
}

/// How many leads hold each value of these choices, by choice and value.
async fn counts(
    records: &Records,
    org: &str,
    ids: &[String],
) -> ApiResult<BTreeMap<String, BTreeMap<String, usize>>> {
    let mut out: BTreeMap<String, BTreeMap<String, usize>> = BTreeMap::new();
    if ids.is_empty() {
        return Ok(out);
    }
    for l in leads(records, org).await? {
        for id in ids {
            for v in held(&l.values, id) {
                *out.entry(id.clone()).or_default().entry(v).or_default() += 1;
            }
        }
    }
    Ok(out)
}

/// `GET crm/choices`: every choice, its options now and the values leads hold with how many hold each, the ones no
/// longer offered last.
pub async fn view(records: &Records, org: &str) -> ApiResult<Value> {
    let all = all(records, org).await?;
    let ids: Vec<String> = all.iter().map(|c| c.id.clone()).collect();
    let counts = counts(records, org, &ids).await?;
    let none = BTreeMap::new();
    let fields: Vec<Value> = all
        .iter()
        .map(|c| {
            let used = counts.get(&c.id).unwrap_or(&none);
            let mut held: Vec<Value> = c
                .options
                .iter()
                .filter_map(|o| {
                    used.get(&o.value).map(|n| {
                        json!({ "value": o.value, "label": o.label, "leads": n, "offered": true })
                    })
                })
                .collect();
            held.extend(
                used.iter()
                    .filter(|(v, _)| !c.options.iter().any(|o| o.value == **v))
                    .map(|(v, n)| {
                        let label = label_of(records, org, &c.id, v);
                        json!({ "value": v, "label": label, "leads": n, "offered": false })
                    }),
            );
            json!({ "id": c.id, "label": c.label, "list": c.list, "options": c.options, "held": held })
        })
        .collect();
    Ok(json!({ "fields": fields }))
}

/// The name of a value that is no longer offered (a hidden option keeps its own).
fn label_of(records: &Records, org: &str, id: &str, value: &str) -> String {
    service::labelled(records, org, id)
        .into_iter()
        .find(|(v, _)| v == value)
        .map_or_else(|| value.to_owned(), |(_, l)| l)
}

/// The choices that read this option list.
async fn on_list(records: &Records, org: &str, list: &str) -> ApiResult<Vec<Choice>> {
    Ok(all(records, org)
        .await?
        .into_iter()
        .filter(|c| c.list.as_deref() == Some(list))
        .collect())
}

/// How many leads hold each entry of this option list.
pub async fn on_list_counts(
    records: &Records,
    org: &str,
    list: &str,
) -> ApiResult<BTreeMap<String, usize>> {
    let ids: Vec<String> = on_list(records, org, list)
        .await?
        .into_iter()
        .map(|c| c.id)
        .collect();
    let mut out = BTreeMap::new();
    if ids.is_empty() {
        return Ok(out);
    }
    for l in leads(records, org).await? {
        let names: HashSet<String> = ids.iter().flat_map(|id| held(&l.values, id)).collect();
        for n in names {
            *out.entry(n).or_default() += 1;
        }
    }
    Ok(out)
}

/// Gives the leads with entry `from` of an option list the entry `to`; the job, or null when no lead has it.
pub async fn move_entry(
    records: &Records,
    org: &str,
    list: &str,
    from: &str,
    to: &str,
    by: &str,
) -> ApiResult<Value> {
    let moves = on_list(records, org, list)
        .await?
        .into_iter()
        .map(|c| Move {
            field: c.id,
            from: from.into(),
            to: to.into(),
        })
        .collect();
    start(records, org, moves, by).await
}

/// "3 leads use "Cafe"."
pub fn in_use(n: usize, name: &str) -> String {
    let (leads, use_) = if n == 1 {
        ("lead", "uses")
    } else {
        ("leads", "use")
    };
    format!("{n} {leads} {use_} \"{name}\".")
}

/// `POST crm/choices/replace`: changes one value for another on every lead that has it.
pub async fn start_replace(records: &Records, org: &str, m: Move, by: &str) -> ApiResult<Value> {
    let Some(c) = all(records, org)
        .await?
        .into_iter()
        .find(|c| c.id == m.field)
    else {
        return Err(invalid_one("field", "Pick what to change on the leads."));
    };
    if m.from.is_empty() {
        return Err(invalid_one("from", "Pick the value the leads have now."));
    }
    if !c.options.iter().any(|o| o.value == m.to) {
        return Err(invalid_one("to", "Pick the value they get instead."));
    }
    if m.from == m.to {
        return Err(invalid_one("to", "Pick a different value."));
    }
    let job = start(records, org, vec![m], by).await?;
    if job.is_null() {
        return Err(invalid_one("from", "No lead has this value."));
    }
    Ok(job)
}

/// The leads that still hold a value one of the moves takes away, by id.
async fn waiting(records: &Records, org: &str, moves: &[Move]) -> ApiResult<Vec<RecordView>> {
    let mut out: Vec<RecordView> = leads(records, org)
        .await?
        .into_iter()
        .filter(|l| {
            moves
                .iter()
                .any(|m| held(&l.values, &m.field).contains(&m.from))
        })
        .collect();
    out.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(out)
}

async fn start(records: &Records, org: &str, moves: Vec<Move>, by: &str) -> ApiResult<Value> {
    let n = waiting(records, org, &moves).await?.len();
    let Some(first) = moves.first().filter(|_| n > 0) else {
        return Ok(Value::Null);
    };
    let label = format!("Change \"{}\" to \"{}\" on leads", first.from, first.to);
    let job = NewJob::new(JOB, &label, by)
        .params(json!({ "moves": moves }))
        .url("/leads")
        .total(n as u64);
    Ok(json!(records.jobs().start(org, job).await?))
}

/// One batch. The cursor is the last lead looked at, so a lead that cannot be changed is tried once.
pub async fn step(ctx: JobCtx) -> Result<Step, String> {
    let moves: Vec<Move> =
        serde_json::from_value(ctx.params["moves"].clone()).map_err(|e| e.to_string())?;
    let after = ctx
        .cursor
        .as_ref()
        .and_then(Value::as_str)
        .unwrap_or_default();
    let rest: Vec<RecordView> = waiting(&ctx.records, &ctx.org, &moves)
        .await
        .map_err(|e| e.message)?
        .into_iter()
        .filter(|l| l.id.as_str() > after)
        .collect();
    let batch = &rest[..rest.len().min(BATCH)];
    let (mut ok, mut failures) = (0, Vec::new());
    for l in batch {
        if ctx.cancelled().await {
            break;
        }
        match change(&ctx.records, &ctx.org, l, &moves, &ctx.actor()).await {
            Ok(()) => ok += 1,
            Err(message) => failures.push((l.id.clone(), message)),
        }
    }
    let step = match batch.last() {
        Some(last) if rest.len() > BATCH => Step::more(json!(last.id)),
        _ => Step::done(),
    };
    Ok(failures
        .into_iter()
        .fold(step.succeeded(ok), |s, (id, message)| {
            s.failure(id, message)
        }))
}

async fn change(
    records: &Records,
    org: &str,
    lead: &RecordView,
    moves: &[Move],
    actor: &Actor,
) -> Result<(), String> {
    let mut values = lead.values.clone();
    for m in moves {
        replace(&mut values, m);
    }
    match records
        .update(org, service::MODULE, &lead.id, &values, lead.version, actor)
        .await
        .map_err(|e| e.message)?
    {
        Outcome::NotFound | Outcome::Done(_) => Ok(()),
        Outcome::Conflict(_) => Err("Someone changed this lead at the same time.".into()),
    }
}

/// Refuses dynamic fields that lost an option leads still hold.
pub async fn check_options_kept(
    records: &Records,
    org: &str,
    old: &[CustomField],
    new: &[CustomField],
) -> ApiResult<()> {
    let lost: Vec<(String, &str, &FieldOption)> = old
        .iter()
        .filter_map(|o| new.iter().find(|n| n.key == o.key).map(|n| (o, n)))
        .filter(|(o, n)| o.kind == "select" && n.kind == "select")
        .flat_map(|(o, n)| {
            o.options
                .iter()
                .filter(|x| !n.options.iter().any(|y| y.value == x.value))
                .map(|x| (format!("{CUSTOM}{}", o.key), o.label.as_str(), x))
        })
        .collect();
    let ids: Vec<String> = lost.iter().map(|(id, _, _)| id.clone()).collect();
    let counts = counts(records, org, &ids).await?;
    for (id, field, option) in lost {
        if let Some(n) = counts.get(&id).and_then(|c| c.get(&option.value)) {
            return Err(clash(&format!(
                "{} Give those leads another \"{field}\" on Tools › Move leads, then remove it.",
                in_use(*n, &option.label)
            )));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mv(field: &str, from: &str, to: &str) -> Move {
        Move {
            field: field.into(),
            from: from.into(),
            to: to.into(),
        }
    }

    #[test]
    fn reads_and_replaces_plain_listed_and_custom_choices() {
        let mut v = json!({
            "leadSource": "referral",
            "category": "Cafe",
            "profile": json!({ "collaborationTypes": ["Barter", "Paid Post"], "communityType": "Book Club" }).to_string(),
            "customFields": json!({ "band": "a", "days": ["mon"] }).to_string(),
        })
        .as_object()
        .unwrap()
        .clone();
        assert_eq!(held(&v, "leadSource"), ["referral"]);
        assert_eq!(held(&v, "collaborationTypes"), ["Barter", "Paid Post"]);
        assert_eq!(held(&v, "custom.days"), ["mon"]);
        assert!(held(&v, "platform").is_empty());
        assert!(held(&v, "custom.other").is_empty());

        assert!(replace(&mut v, &mv("leadSource", "referral", "event")));
        assert!(!replace(&mut v, &mv("leadSource", "referral", "event")));
        assert_eq!(v["leadSource"], "event");
        // Two entries that become one are kept once.
        assert!(replace(
            &mut v,
            &mv("collaborationTypes", "Barter", "Paid Post")
        ));
        assert_eq!(held(&v, "collaborationTypes"), ["Paid Post"]);
        assert_eq!(held(&v, "communityType"), ["Book Club"]);
        assert!(replace(&mut v, &mv("custom.band", "a", "b")));
        assert!(!replace(&mut v, &mv("custom.band", "a", "b")));
        assert_eq!(held(&v, "custom.band"), ["b"]);
        assert_eq!(held(&v, "custom.days"), ["mon"]);
    }

    #[test]
    fn counts_in_words() {
        assert_eq!(in_use(1, "Cafe"), "1 lead uses \"Cafe\".");
        assert_eq!(in_use(3, "Cafe"), "3 leads use \"Cafe\".");
    }
}
