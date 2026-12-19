//! What a website campaign brought: counters per day and version, which version does better and whether that is more
//! than luck, the people who left their address, and whether the script is on the website at all.

use super::{WebCampaign, all, safety, versions, view};
use crate::common;
use crate::store::{self, Kept, Row};
use crate::util::{DAY_MS, day_key, instant, now_ms, percent};
use futures::TryStreamExt;
use mongodb::bson::{Document, doc};
use portal_engine::error::ApiResult;
use portal_engine::records::Records;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// Counters per campaign, version and day; per page with an empty day.
pub const STATS: &str = "_web_stats";
/// Which version a visitor saw, for counting people; gone after half a year.
pub const PEOPLE: &str = "_web_people";
pub const LEADS: &str = "_web_leads";
/// The counters' name of the script itself (errors, and when it last asked what to show).
pub const SITE: &str = "site";
/// People each version needs before one is called better.
const ENOUGH: i64 = 100;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Lead {
    pub campaign: String,
    pub campaign_name: String,
    pub variant: String,
    pub name: String,
    pub email: String,
    pub phone: String,
    /// What they wrote.
    pub message: String,
    /// The path they were on.
    pub page: String,
    /// What they agreed to, word for word.
    pub consent: String,
    /// The `contacts` record.
    pub contact: String,
    /// Somebody of the team dealt with it.
    pub handled: bool,
    /// How often they sent it.
    pub times: i64,
}

impl Kept for Lead {
    const COLL: &'static str = LEADS;
    const GONE: &'static str = "This lead no longer exists.";
}

pub async fn leads(records: &Records, org: &str, campaign: &str) -> ApiResult<Value> {
    let mut f = Document::new();
    if !campaign.is_empty() {
        f.insert("data.campaign", campaign);
    }
    let rows: Vec<Row<Lead>> = store::find(records, org, f).await?;
    Ok(json!({ "items": rows.iter().map(Row::json).collect::<Vec<_>>() }))
}

/// Leads that came in since `at` and nobody dealt with.
pub async fn new_leads(records: &Records, org: &str, at: i64) -> ApiResult<Vec<Row<Lead>>> {
    let f = doc! { "data.handled": false, "at": { "$gte": at } };
    store::find(records, org, f).await
}

/// Leads from before `at` that nobody dealt with.
pub async fn waiting_leads(records: &Records, org: &str, at: i64) -> ApiResult<usize> {
    let f = doc! { "data.handled": false, "at": { "$lt": at } };
    Ok(store::find::<Lead>(records, org, f).await?.len())
}

/// How often a campaign was shown, ever.
pub async fn views(records: &Records, org: &str, id: &str) -> ApiResult<i64> {
    let days = counters(records, org, doc! { "campaign": id }).await?;
    Ok(days.iter().filter_map(|d| d.get_i64("view").ok()).sum())
}

pub async fn handle(records: &Records, org: &str, id: &str, done: bool) -> ApiResult<Value> {
    let mut row = store::get::<Lead>(records, org, id).await?;
    row.data.handled = done;
    Ok(store::put(records, &row).await?.json())
}

/// Tells the other portals (`marketing.website-leads.created`, `.updated` when the same person sent it again,
/// `.deleted`). Only what somebody needs to answer the person leaves: not what they agreed to or where they were counted.
pub async fn tell(records: &Records, row: &Row<Lead>, what: &str) -> ApiResult<()> {
    let l = &row.data;
    let title = if l.name.is_empty() { &l.email } else { &l.name };
    let values = if what == "deleted" {
        json!({})
    } else {
        json!({
            "name": l.name, "email": l.email, "phone": l.phone, "message": l.message,
            "campaign": l.campaign, "campaignName": l.campaign_name, "page": l.page,
        })
    };
    let data =
        json!({ "id": row.id, "title": title, "values": values, "changed": [], "source": null });
    let kind = format!("marketing.website-leads.{what}");
    common::tell(records, &row.org, &kind, "website@marketing", data).await
}

/// Deletes what a person sent; the contact is a record of its own.
pub async fn forget_lead(records: &Records, org: &str, id: &str) -> ApiResult<Value> {
    let row = store::get::<Lead>(records, org, id).await?;
    store::remove(records, org, LEADS, doc! { "_id": id }).await?;
    tell(records, &row, "deleted").await?;
    Ok(json!({ "removed": row.data.email }))
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
struct Count {
    views: i64,
    people: i64,
    clicks: i64,
    closes: i64,
    leads: i64,
}

impl Count {
    fn add(&mut self, d: &Document) {
        let n = |k: &str| d.get_i64(k).unwrap_or(0);
        self.views += n("view");
        self.people += n("people");
        self.clicks += n("click");
        self.closes += n("close");
        self.leads += n("submit");
    }

    /// People who saw it; views where the browser asked not to be told apart.
    fn base(&self) -> i64 {
        if self.people > 0 {
            self.people
        } else {
            self.views
        }
    }

    /// What it is there for: a click on the button or a form sent.
    fn done(&self) -> i64 {
        (self.clicks + self.leads).min(self.base())
    }

    fn json(&self) -> Value {
        json!({
            "views": self.views, "people": self.people, "clicks": self.clicks, "closes": self.closes, "leads": self.leads,
            "rate": percent(self.done(), self.base()), "closeRate": percent(self.closes.min(self.base()), self.base()),
        })
    }
}

/// Whether the rates of two versions differ by more than luck (two proportions, 95%).
#[allow(clippy::cast_precision_loss)]
fn differ(a: &Count, b: &Count) -> bool {
    let (na, nb) = (a.base() as f64, b.base() as f64);
    if a.base() < ENOUGH || b.base() < ENOUGH {
        return false;
    }
    let (pa, pb) = (a.done() as f64 / na, b.done() as f64 / nb);
    let p = (a.done() + b.done()) as f64 / (na + nb);
    let spread = (p * (1.0 - p) * (1.0 / na + 1.0 / nb)).sqrt();
    spread > 0.0 && ((pa - pb) / spread).abs() >= 1.96
}

async fn counters(records: &Records, org: &str, filter: Document) -> ApiResult<Vec<Document>> {
    let mut f = filter;
    f.insert("orgId", org);
    Ok(records
        .db
        .collection::<Document>(STATS)
        .find(f)
        .await?
        .try_collect()
        .await?)
}

/// Every campaign, the newest first, with its figures in short.
pub async fn list(records: &Records, org: &str) -> ApiResult<Value> {
    let rows = all(records, org).await?;
    let counts = counters(records, org, doc! { "day": { "$ne": "" } }).await?;
    let now = now_ms();
    let items: Vec<Value> = rows
        .iter()
        .map(|r| {
            let mut c = Count::default();
            for d in &counts {
                if d.get_str("campaign").is_ok_and(|id| id == r.id) {
                    c.add(d);
                }
            }
            let mut v = view(r, &rows, now);
            v["figures"] = c.json();
            v
        })
        .collect();
    Ok(json!({ "items": items }))
}

/// One campaign with its figures over the last `days`, version by version and page by page.
pub async fn detail(records: &Records, org: &str, id: &str, days: i64) -> ApiResult<Value> {
    let row = store::get::<WebCampaign>(records, org, id).await?;
    let now = now_ms();
    let offset = crate::api_planner::clock(records, org).await?;
    let keys: Vec<String> = (0..days.clamp(1, 365))
        .rev()
        .map(|d| day_key(now - d * DAY_MS, offset))
        .collect();
    let mut total = Count::default();
    let mut per: Vec<Count> = vec![Count::default(); row.data.variants.len()];
    let mut daily: Vec<Count> = vec![Count::default(); keys.len()];
    let mut pages = Vec::new();
    for d in &counters(records, org, doc! { "campaign": id }).await? {
        let t = |k: &str| d.get_str(k).unwrap_or_default();
        if t("day").is_empty() {
            let mut c = Count::default();
            c.add(d);
            let mut v = c.json();
            v["page"] = json!(t("page"));
            pages.push((c.views, v));
        }
        if let Some(at) = keys.iter().position(|k| k == t("day")) {
            total.add(d);
            daily[at].add(d);
            if let Some(i) = row.data.variants.iter().position(|v| v.id == t("variant")) {
                per[i].add(d);
            }
        }
    }
    pages.sort_by_key(|(views, _)| -views);
    let rate = |i: usize| percent(per[i].done(), per[i].base());
    let mut order: Vec<usize> = (0..per.len()).collect();
    order.sort_by(|a, b| rate(*b).total_cmp(&rate(*a)));
    let leader = match order[..] {
        [a, b, ..] if rate(a) > rate(b) => Some((a, differ(&per[a], &per[b]))),
        _ => None,
    };
    let variants: Vec<Value> = row
        .data
        .variants
        .iter()
        .zip(&per)
        .map(|(v, c)| {
            let mut j = c.json();
            j["id"] = json!(v.id);
            j["title"] = json!(if v.title.is_empty() {
                &v.text
            } else {
                &v.title
            });
            j
        })
        .collect();
    let history: Vec<Value> = versions(records, org, id)
        .await?
        .iter()
        .map(|v| json!({ "id": v.id, "by": v.by, "at": instant(v.at), "name": v.data.was.name }))
        .collect();
    let series = |of: fn(&Count) -> i64| daily.iter().map(of).collect::<Vec<_>>();
    Ok(json!({
        "campaign": view(&row, &all(records, org).await?, now), "total": total.json(), "variants": variants,
        "leader": leader.map(|(i, _)| &row.data.variants[i].id), "sure": leader.is_some_and(|(_, sure)| sure), "enough": ENOUGH,
        "days": keys, "viewsByDay": series(|c| c.views), "clicksByDay": series(|c| c.clicks), "leadsByDay": series(|c| c.leads),
        "pages": pages.into_iter().take(50).map(|(_, v)| v).collect::<Vec<_>>(), "versions": history,
    }))
}

/// Whether everything is off, when the website last asked what to show, and what went wrong there in a week.
pub async fn health(records: &Records, org: &str) -> ApiResult<Value> {
    let mut v = json!(safety(records, org).await?);
    let now = now_ms();
    let site = counters(records, org, doc! { "campaign": SITE }).await?;
    let seen = site.iter().find(|d| d.contains_key("host"));
    let since = day_key(now - 7 * DAY_MS, 0);
    let errors: i64 = site
        .iter()
        .filter(|d| d.get_str("day").unwrap_or_default() >= since.as_str())
        .filter_map(|d| d.get_i64("error").ok())
        .sum();
    v["errors"] = json!(errors);
    v["seenAt"] = json!(seen.and_then(|d| d.get_i64("at").ok()).map(instant));
    v["seenOn"] = json!(seen.and_then(|d| d.get_str("host").ok()));
    let rows = all(records, org).await?;
    let live = rows.iter().filter(|r| r.data.state(now) == "live");
    v["live"] = json!(live.count());
    Ok(v)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_version_is_better_only_with_enough_people() {
        let c = |people: i64, clicks: i64| Count {
            views: people * 2,
            people,
            clicks,
            ..Count::default()
        };
        assert!(!differ(&c(50, 40), &c(50, 1)));
        assert!(!differ(&c(200, 20), &c(200, 18)));
        assert!(differ(&c(200, 50), &c(200, 10)));
        assert!(!differ(&c(200, 0), &c(200, 0)));
        // Without visitor ids the views stand in, and nobody does more than they saw.
        let blind = Count {
            views: 10,
            clicks: 12,
            ..Count::default()
        };
        assert_eq!(blind.json()["rate"], 100.0);
    }
}
