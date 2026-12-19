//! Which of the lead form's built-in details show for which lead types: a dentist's patients have no followers and a
//! running club has no rate card. A group shows for the lead types an admin picks (or for every type), and always on
//! a lead that already has something in it, so nothing a lead holds is ever out of sight.

use crate::leads::service;
use crate::store;
use portal_engine::error::ApiResult;
use portal_engine::records::Records;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::BTreeMap;

const KIND: &str = "lead-form";

/// Where a group shows.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct Shown {
    /// On every lead type, those added later included.
    pub every: bool,
    /// On these lead types only; none (and not `every`) hides the group.
    pub lead_types: Vec<String>,
}

/// A group of the form's built-in details.
pub struct Group {
    pub id: &'static str,
    pub label: &'static str,
    /// What is in it, as the form names it.
    pub details: &'static [&'static str],
    every: bool,
    lead_types: &'static [&'static str],
}

pub const GROUPS: [Group; 4] = [
    Group {
        id: "online",
        label: "Platform and handle",
        details: &["Primary platform", "Handle"],
        every: false,
        lead_types: &["creator", "community"],
    },
    Group {
        id: "creator",
        label: "Reach and collaboration",
        details: &[
            "Followers",
            "Engagement rate",
            "Niches",
            "Profile links",
            "Collaboration types",
            "Rate card",
        ],
        every: false,
        lead_types: &["creator"],
    },
    Group {
        id: "community",
        label: "Community",
        details: &[
            "Community type",
            "Community link",
            "Members",
            "Meetup frequency",
            "Interests",
            "Partnership interests",
        ],
        every: false,
        lead_types: &["community"],
    },
    Group {
        id: "services",
        label: "Services offered",
        details: &["Services from the catalogue"],
        every: true,
        lead_types: &[],
    },
];

pub type Groups = BTreeMap<String, Shown>;

/// Where every group shows for the organization, and the revision (0 until an admin changes something).
pub async fn groups(records: &Records, org: &str) -> ApiResult<(Groups, i64)> {
    let (data, revision) = store::setting(&records.db, org, KIND).await?;
    let saved: Groups = data
        .and_then(|d| serde_json::from_value(d).ok())
        .unwrap_or_default();
    Ok((with_defaults(&saved), revision))
}

fn with_defaults(saved: &Groups) -> Groups {
    GROUPS
        .iter()
        .map(|g| {
            let usual = || Shown {
                every: g.every,
                lead_types: g.lead_types.iter().map(|t| (*t).to_owned()).collect(),
            };
            (
                g.id.to_owned(),
                saved.get(g.id).cloned().unwrap_or_else(usual),
            )
        })
        .collect()
}

/// The setting as its screen reads it.
pub async fn read(records: &Records, org: &str) -> ApiResult<Value> {
    let (all, revision) = groups(records, org).await?;
    Ok(answer(&all, revision))
}

fn answer(all: &Groups, revision: i64) -> Value {
    let rows: Vec<Value> = GROUPS
        .iter()
        .map(|g| {
            let s = all.get(g.id).cloned().unwrap_or_default();
            json!({ "id": g.id, "label": g.label, "details": g.details, "every": s.every, "leadTypes": s.lead_types })
        })
        .collect();
    json!({ "groups": rows, "revision": revision })
}

/// Checks the groups sent; the ones left out stay as they are.
fn clean(
    input: &Groups,
    now: &Groups,
    lead_types: &[String],
) -> Result<Groups, BTreeMap<String, String>> {
    let mut errors = BTreeMap::new();
    let mut out = now.clone();
    for (id, s) in input {
        if !GROUPS.iter().any(|g| g.id == id) {
            errors.insert(id.clone(), "The lead form has no such group.".to_owned());
            continue;
        }
        let mut types: Vec<String> = Vec::new();
        // A type the organization no longer has drops out by itself.
        for t in &s.lead_types {
            if lead_types.contains(t) && !types.contains(t) {
                types.push(t.clone());
            }
        }
        out.insert(
            id.clone(),
            Shown {
                every: s.every,
                lead_types: if s.every { Vec::new() } else { types },
            },
        );
    }
    if errors.is_empty() {
        Ok(out)
    } else {
        Err(errors)
    }
}

/// Saves where groups show (the ones left out stay as they are); a stale revision is refused.
pub async fn save(
    records: &Records,
    org: &str,
    input: &Groups,
    revision: i64,
    by: &str,
) -> ApiResult<Value> {
    let (now, _) = groups(records, org).await?;
    let types: Vec<String> = crate::data::lead_types(records, org)
        .into_iter()
        .map(|(v, _)| v)
        .collect();
    let next = clean(input, &now, &types).map_err(service::invalid)?;
    let revision = store::save_setting(&records.db, org, KIND, &json!(next), revision, by).await?;
    Ok(answer(&next, revision))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shown(every: bool, types: &[&str]) -> Shown {
        Shown {
            every,
            lead_types: types.iter().map(|t| (*t).to_owned()).collect(),
        }
    }

    #[test]
    fn groups_start_with_their_usual_types_and_keep_what_was_saved() {
        let all = with_defaults(&Groups::from([("creator".into(), shown(false, &[]))]));
        assert_eq!(all["creator"], shown(false, &[]));
        assert_eq!(all["community"], shown(false, &["community"]));
        assert_eq!(all["services"], shown(true, &[]));
        assert_eq!(all.len(), GROUPS.len());
    }

    #[test]
    fn saving_checks_the_group_and_drops_types_that_are_gone() {
        let now = with_defaults(&Groups::new());
        let types = vec!["patient".to_owned(), "creator".to_owned()];
        let input = Groups::from([
            (
                "creator".into(),
                shown(false, &["patient", "alien", "patient"]),
            ),
            ("online".into(), shown(true, &["patient"])),
        ]);
        let out = clean(&input, &now, &types).unwrap();
        assert_eq!(out["creator"], shown(false, &["patient"]));
        assert_eq!(out["online"], shown(true, &[]));
        assert_eq!(out["community"], now["community"]);
        let errs = clean(
            &Groups::from([("budget".into(), shown(true, &[]))]),
            &now,
            &types,
        )
        .unwrap_err();
        assert_eq!(errs["budget"], "The lead form has no such group.");
    }
}
