//! Where each component of a site is used: as the site's header or footer, on pages and inside other components.
//! The components list shows it, and a component that is in use keeps its key and cannot be deleted.

use crate::rules::{self, text};
use crate::store;
use portal_engine::error::ApiResult;
use portal_engine::records::{RecordView, Records};
use serde::Serialize;
use serde_json::{Map, Value, json};
use std::collections::HashMap;

/// One place a component is used.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Use {
    /// `header`, `footer`, `page` or `component`.
    pub kind: &'static str,
    pub id: String,
    pub title: String,
    /// Visitors see it there now (not only in a draft).
    pub live: bool,
}

fn of_site_filter(site: &str) -> Map<String, Value> {
    let mut m = Map::new();
    m.insert("site".into(), json!(site));
    m
}

/// The uses of every component of `site`, by the component's record id. A component nobody uses is left out.
pub async fn of_site(
    records: &Records,
    org: &str,
    site: &str,
) -> ApiResult<HashMap<String, Vec<Use>>> {
    let fragments = records.all(org, "fragments", &of_site_filter(site)).await?;
    let pages = records.all(org, "pages", &of_site_filter(site)).await?;
    let id_of: HashMap<String, String> = fragments
        .iter()
        .filter_map(|f| Some((text(&f.values, "key")?, f.id.clone())))
        .collect();
    let mut out: HashMap<String, Vec<Use>> = HashMap::new();
    for s in records.all(org, "sites", &Map::new()).await? {
        for (field, kind) in [("headerFragment", "header"), ("footerFragment", "footer")] {
            if let Some(id) = text(&s.values, field) {
                out.entry(id).or_default().push(Use {
                    kind,
                    id: s.id.clone(),
                    title: text(&s.values, "name").unwrap_or_default(),
                    live: s.values.get("active").and_then(Value::as_bool) != Some(false),
                });
            }
        }
    }
    for (module, kind, title, list) in [
        ("pages", "page", "title", &pages),
        ("fragments", "component", "name", &fragments),
    ] {
        let ids: Vec<String> = list.iter().map(|r| r.id.clone()).collect();
        let docs = store::designs(&records.db, org, module, &ids).await?;
        let record: HashMap<&str, &RecordView> = list.iter().map(|r| (r.id.as_str(), r)).collect();
        for d in docs {
            let Some(r) = record.get(d.owner.as_str()) else {
                continue;
            };
            let live = rules::components_in(&d.published.html);
            let mut keys = rules::components_in(&d.draft.html);
            keys.extend(live.iter().cloned());
            for key in keys {
                if let Some(id) = id_of.get(&key) {
                    out.entry(id.clone()).or_default().push(Use {
                        kind,
                        id: r.id.clone(),
                        title: text(&r.values, title).unwrap_or_default(),
                        live: live.contains(&key),
                    });
                }
            }
        }
    }
    for uses in out.values_mut() {
        uses.sort_by(|a, b| (a.kind, &a.title).cmp(&(b.kind, &b.title)));
    }
    Ok(out)
}

/// "the page “Home”", "the header of “Main”, the page “About” and 3 more".
pub fn sentence(uses: &[Use]) -> String {
    let name = |u: &Use| match u.kind {
        "header" | "footer" => format!("the {} of “{}”", u.kind, u.title),
        _ => format!("the {} “{}”", u.kind, u.title),
    };
    let shown: Vec<String> = uses.iter().take(2).map(name).collect();
    let more = uses.len().saturating_sub(2);
    if more > 0 {
        format!("{} and {more} more", shown.join(", "))
    } else {
        shown.join(" and ")
    }
}

#[cfg(test)]
mod unit {
    use super::*;

    #[test]
    fn says_where_a_component_is() {
        let of = |kind, title: &str| Use {
            kind,
            id: "1".into(),
            title: title.into(),
            live: true,
        };
        assert_eq!(sentence(&[of("page", "Home")]), "the page “Home”");
        assert_eq!(
            sentence(&[of("header", "Main"), of("component", "Offer")]),
            "the header of “Main” and the component “Offer”"
        );
        assert_eq!(
            sentence(&[
                of("page", "A"),
                of("page", "B"),
                of("page", "C"),
                of("page", "D")
            ]),
            "the page “A”, the page “B” and 2 more"
        );
    }
}
