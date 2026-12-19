//! What a load test measured: figures over the run (`timeline`), each address of the API (`endpoints`), and both over
//! the runs of a project. A CI sends them in the JSON report beside `metrics`; they are kept with the part that sent
//! them, in `run_extra`.
//!
//! ```json
//! { "metrics": { "p95Ms": 320 },
//!   "timeline": { "seconds": [0, 10, 20], "series": { "users": [10, 50, 100], "p95Ms": [120, 180, 320] } },
//!   "endpoints": [{ "name": "GET /orders", "count": 900, "errors": 4, "p50Ms": 40, "p95Ms": 320, "p99Ms": 700 }] }
//! ```

use crate::report::clean_line;
use crate::runs::{self, Pick, brief};
use crate::util::{days_ago, live};
use futures::TryStreamExt;
use mongodb::bson::{Bson, Document, doc};
use portal_engine::error::ApiResult;
use portal_engine::records::{RecordView, Records};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashMap};

const MAX_POINTS: usize = 500;
const MAX_SERIES: usize = 12;
const MAX_ENDPOINTS: usize = 300;
/// Runs looked at for the newest one that measured its addresses.
const LOOKED_AT: i64 = 50;

/// Figures over one run: each series has one value per moment.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Timeline {
    /// Seconds since the start, each later than the one before.
    pub seconds: Vec<f64>,
    pub series: BTreeMap<String, Vec<f64>>,
}

/// One address of an API in one run.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Endpoint {
    pub name: String,
    #[serde(default)]
    pub count: f64,
    #[serde(default)]
    pub errors: f64,
    #[serde(default, rename = "p50Ms")]
    pub p50: Option<f64>,
    #[serde(default, rename = "p95Ms")]
    pub p95: Option<f64>,
    #[serde(default, rename = "p99Ms")]
    pub p99: Option<f64>,
}

impl Timeline {
    pub fn check(mut self) -> Result<Self, String> {
        let n = self.seconds.len();
        if n == 0 || n > MAX_POINTS || self.seconds.windows(2).any(|w| w[0] >= w[1]) {
            return Err(format!(
                "timeline.seconds holds 1 to {MAX_POINTS} moments, each later than the one before."
            ));
        }
        if self.series.is_empty() || self.series.len() > MAX_SERIES {
            return Err(format!(
                "timeline.series holds 1 to {MAX_SERIES} named lists."
            ));
        }
        let mut series = BTreeMap::new();
        for (name, values) in self.series {
            let name = clean_line(&name, 60);
            if name.is_empty() || name.contains(['.', '$']) {
                return Err("A series needs a name without dots, such as p95Ms.".into());
            }
            if values.len() != n {
                return Err(format!(
                    "timeline.series \"{name}\" has {} values for {n} moments.",
                    values.len()
                ));
            }
            series.insert(name, values);
        }
        self.series = series;
        Ok(self)
    }
}

pub fn check_endpoints(list: Vec<Endpoint>) -> Result<Vec<Endpoint>, String> {
    if list.len() > MAX_ENDPOINTS {
        return Err(format!("Send at most {MAX_ENDPOINTS} endpoints."));
    }
    list.into_iter()
        .map(|mut e| {
            // What follows a question mark may hold somebody's data, and would make one address many.
            let name = e.name.split(['?', '#']).next().unwrap_or_default();
            e.name = clean_line(name, 200);
            if e.name.is_empty() {
                return Err("An endpoint needs a name, such as GET /orders.".into());
            }
            let figures = [Some(e.count), Some(e.errors), e.p50, e.p95, e.p99];
            if figures.into_iter().flatten().any(|n| n < 0.0) || e.errors > e.count {
                return Err(format!(
                    "\"{}\" has a figure below 0, or more errors than calls.",
                    e.name
                ));
            }
            Ok(e)
        })
        .collect()
}

fn numbers(d: &Document, key: &str) -> HashMap<String, f64> {
    d.get_document(key)
        .ok()
        .into_iter()
        .flatten()
        .filter_map(|(k, v)| Some((k.clone(), v.as_f64()?)))
        .collect()
}

/// The measured rows of some runs, by the run's key.
async fn measured(
    records: &Records,
    org: &str,
    runs: &[RecordView],
) -> ApiResult<HashMap<String, Document>> {
    let keys: Vec<&str> = runs.iter().map(runs::key).collect();
    let rows: Vec<Document> = runs::extra(records)
        .find(doc! { "orgId": org, "_id": { "$in": keys } })
        .projection(doc! { "metrics": 1, "endpoints": 1 })
        .await?
        .try_collect()
        .await?;
    Ok(rows
        .into_iter()
        .map(|d| (d.get_str("_id").unwrap_or_default().to_owned(), d))
        .collect())
}

/// The figures the runs of the last `days` sent, oldest first, for the runs that sent any.
pub async fn figures(records: &Records, org: &str, pick: &Pick, days: i64) -> ApiResult<Value> {
    live(records, org, "projects", &pick.project).await?;
    let since = doc! { "createdAt": { "$gte": days_ago(days.clamp(1, 365)) } };
    let mut found = runs::newest(records, org, pick, since, 100).await?;
    found.reverse();
    let rows = measured(records, org, &found).await?;
    let items: Vec<Value> = found
        .iter()
        .filter_map(|r| {
            let metrics = numbers(rows.get(runs::key(r))?, "metrics");
            (!metrics.is_empty()).then(|| {
                let b = brief(r);
                json!({ "id": b.id, "title": b.title, "at": b.at, "status": b.status, "metrics": metrics })
            })
        })
        .collect();
    Ok(json!({ "items": items }))
}

fn endpoints(d: &Document) -> Vec<Endpoint> {
    d.get("endpoints")
        .and_then(|b| mongodb::bson::from_bson(b.clone()).ok())
        .unwrap_or_default()
}

/// The addresses of the newest run that measured any, the slowest first, beside the run before it that did.
pub async fn speed(records: &Records, org: &str, pick: &Pick) -> ApiResult<Value> {
    live(records, org, "projects", &pick.project).await?;
    let found = runs::newest(records, org, pick, Document::new(), LOOKED_AT).await?;
    let rows = measured(records, org, &found).await?;
    let mut with = found.iter().filter_map(|r| {
        let list = endpoints(rows.get(runs::key(r))?);
        (!list.is_empty()).then_some((r, list))
    });
    let Some((run, mut now)) = with.next() else {
        return Ok(json!({ "run": null, "before": null, "items": [] }));
    };
    let before = with.next();
    let was: HashMap<&str, &Endpoint> = before
        .iter()
        .flat_map(|(_, list)| list.iter().map(|e| (e.name.as_str(), e)))
        .collect();
    let slow = |e: &Endpoint| e.p95.or(e.p50).unwrap_or(0.0);
    now.sort_by(|a, b| {
        slow(b)
            .total_cmp(&slow(a))
            .then_with(|| a.name.cmp(&b.name))
    });
    let items: Vec<Value> = now
        .iter()
        .map(|e| {
            let mut row = json!(e);
            row["before"] = json!(was.get(e.name.as_str()));
            row
        })
        .collect();
    Ok(
        json!({ "run": brief(run), "before": before.as_ref().map(|(r, _)| brief(r)), "items": items }),
    )
}

/// The timelines and addresses of every part of a run, as `run_extra` keeps them for the page of the run.
pub fn merge(parts: &[Document]) -> (Vec<Bson>, Vec<Bson>) {
    let (mut lines, mut all) = (Vec::new(), Vec::new());
    for p in parts {
        if let Ok(t) = p.get_document("timeline") {
            let mut t = t.clone();
            t.insert("part", p.get_str("name").unwrap_or_default());
            lines.push(Bson::Document(t));
        }
        if let Ok(list) = p.get_array("endpoints") {
            all.extend(list.iter().cloned());
        }
    }
    all.truncate(MAX_ENDPOINTS);
    (lines, all)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(seconds: &[f64], series: &[(&str, &[f64])]) -> Timeline {
        Timeline {
            seconds: seconds.to_vec(),
            series: series
                .iter()
                .map(|(k, v)| ((*k).to_owned(), v.to_vec()))
                .collect(),
        }
    }

    #[test]
    fn a_timeline_has_a_value_for_every_moment() {
        let good = line(&[0.0, 10.0], &[(" users ", &[1.0, 2.0])])
            .check()
            .unwrap();
        assert_eq!(good.series["users"], [1.0, 2.0]);
        let many = vec![("a", &[1.0][..]); 1];
        for (bad, part) in [
            (line(&[], &many), "each later"),
            (line(&[1.0, 1.0], &[("a", &[1.0, 2.0])]), "each later"),
            (line(&[1.0], &[]), "1 to 12"),
            (line(&[1.0], &[("a.b", &[1.0])]), "without dots"),
            (line(&[1.0], &[("a", &[1.0, 2.0])]), "2 values for 1"),
        ] {
            assert!(bad.check().unwrap_err().contains(part), "{part}");
        }
    }

    #[test]
    fn an_endpoint_is_named_without_its_query() {
        let e = |name: &str, count: f64, errors: f64| Endpoint {
            name: name.into(),
            count,
            errors,
            ..Endpoint::default()
        };
        let good = check_endpoints(vec![e("GET /orders?email=a@b.c", 2.0, 1.0)]).unwrap();
        assert_eq!(good[0].name, "GET /orders");
        for bad in [
            vec![e("?x=1", 1.0, 0.0)],
            vec![e("a", 1.0, 2.0)],
            vec![e("a", -1.0, -2.0)],
            vec![e("a", 1.0, 0.0); MAX_ENDPOINTS + 1],
        ] {
            assert!(check_endpoints(bad).is_err());
        }
    }
}
