//! The campaigns a lead was part of: the CRM's own broadcasts and the Marketing portal's campaigns. Marketing's are
//! the CRM's own copy of `marketing.campaign-recipients.*` events (no call into Marketing), so the ones sent before
//! the copy began are not there. A recipient belongs to a lead when Marketing names the lead; one without a lead
//! belongs to the leads that have its email address or phone number.

use super::social::{self, vs};
use super::{broadcasts, service};
use crate::rules::text;
use crate::store;
use futures::TryStreamExt;
use mongodb::bson::{DateTime, Document, doc};
use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::records::{RecordView, Records};
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;

/// One document per person a Marketing campaign went to.
pub const RECIPIENTS: &str = "crm_marketing_recipients";
pub const EVENTS: &str = "marketing.campaign-recipients.*";
/// The most Marketing messages read for one lead.
const SCAN_MAX: i64 = 1000;
/// What is kept of a recipient, as Marketing sends it.
const KEPT: [&str; 10] = [
    "campaign",
    "campaignName",
    "channel",
    "lead",
    "status",
    "reason",
    "queuedAt",
    "sentAt",
    "deliveredAt",
    "unsubscribedAt",
];

pub async fn ensure_indexes(db: &mongodb::Database) -> Result<(), mongodb::error::Error> {
    for key in ["lead", "email", "phone"] {
        store::coll(db, RECIPIENTS)
            .create_index(
                mongodb::IndexModel::builder()
                    .keys(doc! { "org": 1, key: 1 })
                    .build(),
            )
            .await?;
    }
    Ok(())
}

/// Keeps the CRM's copy of a campaign's recipient up to date. Other events are ignored.
pub async fn on_event(records: &Records, ev: &Envelope) -> Result<(), String> {
    let Some(what) = ev.kind.strip_prefix("marketing.campaign-recipients.") else {
        return Ok(());
    };
    let Some(id) = ev.data.get("id").and_then(Value::as_str) else {
        return Ok(());
    };
    let c = store::coll(&records.db, RECIPIENTS);
    let key = doc! { "_id": format!("{}:{id}", ev.org_id) };
    if what == "deleted" {
        c.delete_one(key).await.map_err(|e| e.to_string())?;
        return Ok(());
    }
    let empty = Map::new();
    let v = ev.data["values"].as_object().unwrap_or(&empty);
    let mut set = doc! {
        "org": &ev.org_id, "source": id, "email": vs(v, "email").to_lowercase(),
        "phone": social::phone_tail(&vs(v, "phone")).unwrap_or_default(), "recipient": recipient(v),
        "openedAt": vs(v, "openedAt"), "clickedAt": vs(v, "clickedAt"),
        "opens": v.get("opens").and_then(Value::as_f64).unwrap_or(0.0),
        "clicks": v.get("clicks").and_then(Value::as_f64).unwrap_or(0.0),
        "updatedAt": DateTime::now(),
    };
    for k in KEPT {
        set.insert(k, vs(v, k));
    }
    let first = doc! { "createdAt": if ev.occurred_at.is_empty() { store::now_iso() } else { ev.occurred_at.clone() } };
    c.update_one(key, doc! { "$set": set, "$setOnInsert": first })
        .upsert(true)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn recipient(v: &Map<String, Value>) -> String {
    let (first, second) = if vs(v, "channel") == "whatsapp" {
        ("phone", "email")
    } else {
        ("email", "phone")
    };
    let r = vs(v, first);
    if r.is_empty() { vs(v, second) } else { r }
}

/// What the lead page's Campaigns tab asks for: one channel (or every one) and a page.
#[derive(Debug, Clone, Default, serde::Deserialize, schemars::JsonSchema)]
#[serde(default, rename_all = "camelCase")]
pub struct CampaignQuery {
    /// email, whatsapp, sms, … or empty for every channel.
    pub channel: String,
    /// Page, from 1.
    pub page: usize,
    /// 1 to 50 (default 10).
    pub page_size: usize,
}

/// One message of a campaign to the lead, in the words the page shows.
struct Message {
    /// The furthest it got: queued, failed, sent, delivered, opened or clicked.
    event: &'static str,
    /// When it was sent (or queued), and the last thing that happened to it.
    sent: String,
    last: String,
    shown: Value,
}

struct Campaign {
    id: String,
    /// `crm` (a broadcast) or `marketing`.
    source: &'static str,
    name: String,
    channel: String,
    status: Option<String>,
    deleted: bool,
    /// `replied` or `opted-out`.
    outcome: Option<String>,
    messages: Vec<Message>,
}

impl Campaign {
    fn last(&self) -> String {
        self.messages
            .iter()
            .map(|m| m.last.clone())
            .max()
            .unwrap_or_default()
    }
}

/// The messages of one campaign each, keyed by the campaign's id.
fn grouped<T>(list: Vec<T>, campaign: impl Fn(&T) -> String) -> BTreeMap<String, Vec<T>> {
    let mut out: BTreeMap<String, Vec<T>> = BTreeMap::new();
    for m in list {
        out.entry(campaign(&m)).or_default().push(m);
    }
    out.remove("");
    out
}

fn broadcast_message(m: &RecordView) -> Message {
    let status = text(&m.values, "status").unwrap_or_else(|| "queued".into());
    let event = match status.as_str() {
        "sent" => "sent",
        "delivered" => "delivered",
        "read" => "opened",
        "failed" | "skipped" => "failed",
        _ => "queued",
    };
    let at = text(&m.values, "sentAt").unwrap_or_else(|| m.created_at.clone());
    Message {
        event,
        sent: at.clone(),
        last: at.clone(),
        shown: json!({
            "id": m.id, "event": event, "status": status, "channel": text(&m.values, "channel"),
            "recipient": text(&m.values, "recipient"), "subject": text(&m.values, "subject"),
            "error": text(&m.values, "error"), "at": at,
        }),
    }
}

/// The broadcasts with a message to this lead.
async fn from_broadcasts(records: &Records, org: &str, id: &str) -> ApiResult<Vec<Campaign>> {
    let mut by_lead = Map::new();
    by_lead.insert("lead".into(), json!(id));
    let messages = records.all(org, "broadcast-messages", &by_lead).await?;
    // The lead's reply or opt-out on each broadcast.
    let mut outcomes: BTreeMap<String, String> = store::coll(&records.db, broadcasts::OUTCOMES)
        .find(doc! { "org": org, "lead": id })
        .await?
        .try_collect::<Vec<Document>>()
        .await?
        .iter()
        .map(|d| (stored(d, "broadcast"), stored(d, "outcome")))
        .collect();
    let mut out = Vec::new();
    for (b, list) in grouped(messages, |m| {
        text(&m.values, "broadcast").unwrap_or_default()
    }) {
        let c = records.get(org, "broadcasts", &b).await?;
        let of = |k: &str| c.as_ref().and_then(|c| text(&c.values, k));
        out.push(Campaign {
            source: "crm",
            name: of("name").unwrap_or_else(|| "Deleted broadcast".into()),
            channel: of("channel")
                .or_else(|| list.first().and_then(|m| text(&m.values, "channel")))
                .unwrap_or_else(|| "email".into()),
            status: of("status"),
            deleted: c.as_ref().is_none_or(|c| c.deleted_at.is_some()),
            outcome: outcomes.remove(&b),
            messages: list.iter().rev().map(broadcast_message).collect(),
            id: b,
        });
    }
    Ok(out)
}

fn stored(d: &Document, k: &str) -> String {
    d.get_str(k).unwrap_or_default().to_owned()
}

fn marketing_message(d: &Document) -> Message {
    let at = |k: &str| d.get_str(k).ok().filter(|v| !v.is_empty());
    let status = stored(d, "status");
    let sent = at("sentAt")
        .or_else(|| at("queuedAt"))
        .or_else(|| at("createdAt"))
        .unwrap_or_default();
    let (event, when) = if let Some(t) = at("clickedAt") {
        ("clicked", t)
    } else if let Some(t) = at("openedAt") {
        ("opened", t)
    } else {
        match status.as_str() {
            "delivered" => ("delivered", at("deliveredAt").unwrap_or(sent)),
            "sent" => ("sent", sent),
            "failed" | "skipped" | "cancelled" => ("failed", sent),
            _ => ("queued", sent),
        }
    };
    let count = |k: &str| d.get_f64(k).unwrap_or(0.0);
    Message {
        event,
        sent: sent.to_owned(),
        last: at("unsubscribedAt").unwrap_or(when).max(when).to_owned(),
        shown: json!({
            "id": stored(d, "source"), "event": event, "status": status, "channel": stored(d, "channel"),
            "recipient": stored(d, "recipient"), "subject": Value::Null, "error": at("reason"), "at": when,
            "opens": count("opens"), "clicks": count("clicks"),
        }),
    }
}

/// The Marketing campaigns that went to this lead.
async fn from_marketing(
    records: &Records,
    org: &str,
    lead: &RecordView,
) -> ApiResult<Vec<Campaign>> {
    let keys = social::keys_of(&lead.id, &lead.values);
    let list: Vec<Document> = store::coll(&records.db, RECIPIENTS)
        .find(doc! { "org": org, "$or": [
            { "lead": &lead.id },
            { "lead": "", "email": { "$in": keys.emails } },
            { "lead": "", "phone": { "$in": keys.phones } },
        ] })
        .sort(doc! { "createdAt": -1 })
        .limit(SCAN_MAX)
        .await?
        .try_collect()
        .await?;
    Ok(grouped(list, |d| stored(d, "campaign"))
        .into_iter()
        .map(|(id, list)| Campaign {
            id,
            source: "marketing",
            name: Some(stored(&list[0], "campaignName"))
                .filter(|n| !n.is_empty())
                .unwrap_or_else(|| "Marketing campaign".into()),
            channel: stored(&list[0], "channel"),
            status: None,
            deleted: false,
            outcome: list
                .iter()
                .any(|d| !stored(d, "unsubscribedAt").is_empty())
                .then(|| "opted-out".to_owned()),
            messages: list.iter().map(marketing_message).collect(),
        })
        .collect())
}

/// When the lead first reached a won stage.
async fn won_at(records: &Records, org: &str, lead: &RecordView) -> ApiResult<Option<i64>> {
    let pipelines = store::pipelines_of(&records.db, org).await?;
    let stages = service::stages_for(&pipelines, lead);
    Ok(store::history(&records.db, org, Some(&lead.id))
        .await?
        .into_iter()
        .find(|t| stages.iter().any(|s| s.outcome == "won" && s.key == t.to))
        .map(|t| t.at))
}

/// The campaigns the lead was part of, the CRM's broadcasts and Marketing's campaigns together: a summary over every
/// one (campaigns, sent, delivered, opened, clicked, failed, replied, unsubscribed, conversions and revenue, the last
/// one's time and the count on each channel), then one page of them, newest first, optionally on one channel, each
/// with its messages and the lead's reply or opt-out. A conversion is a campaign after which the lead reached a won
/// stage; its revenue is the lead's value. Clicks are tracked by Marketing only: `clicked` is null for a lead with
/// broadcasts alone.
pub async fn of_lead(
    records: &Records,
    org: &str,
    id: &str,
    q: &CampaignQuery,
) -> ApiResult<Value> {
    let l = service::lead(records, org, id).await?;
    let mut all = from_broadcasts(records, org, id).await?;
    all.extend(from_marketing(records, org, &l).await?);
    all.sort_by_key(|c| std::cmp::Reverse(c.last()));
    let won = won_at(records, org, &l).await?;

    let mut totals: BTreeMap<&str, usize> = BTreeMap::new();
    let mut by_channel: BTreeMap<String, usize> = BTreeMap::new();
    let mut conversions = 0usize;
    let mut items = Vec::new();
    for c in &all {
        *by_channel.entry(c.channel.clone()).or_default() += 1;
        let mut counts: BTreeMap<&str, usize> = BTreeMap::new();
        for m in &c.messages {
            *counts.entry(m.event).or_default() += 1;
            *totals.entry(m.event).or_default() += 1;
        }
        let first = c.messages.iter().map(|m| m.sent.as_str()).min();
        let converted = won.is_some_and(|w| store::ms_of(first.unwrap_or_default()) <= w);
        conversions += usize::from(converted);
        items.push(json!({
            "id": c.id, "source": c.source, "name": c.name, "channel": c.channel, "status": c.status,
            "deleted": c.deleted, "counts": counts, "outcome": c.outcome, "converted": converted, "lastAt": c.last(),
            "events": c.messages.iter().map(|m| &m.shown).collect::<Vec<_>>(),
        }));
    }
    let sum = |keys: &[&str]| keys.iter().filter_map(|k| totals.get(k)).sum::<usize>();
    let ended = |o: &str| {
        all.iter()
            .filter(|c| c.outcome.as_deref() == Some(o))
            .count()
    };
    let tracked = all.iter().any(|c| c.source == "marketing");
    let value = l.values.get("value").and_then(Value::as_f64).unwrap_or(0.0);
    let channel = q.channel.trim().to_lowercase();
    items.retain(|i| channel.is_empty() || i["channel"].as_str() == Some(channel.as_str()));
    let size = if q.page_size == 0 {
        10
    } else {
        q.page_size.clamp(1, 50)
    };
    let page = q.page.max(1);
    let total = items.len();
    Ok(json!({
        "items": items.into_iter().skip((page - 1) * size).take(size).collect::<Vec<_>>(),
        "total": total,
        "page": page,
        "pageSize": size,
        "summary": {
            "campaigns": all.len(), "messages": all.iter().map(|c| c.messages.len()).sum::<usize>(),
            "sent": sum(&["sent", "delivered", "opened", "clicked"]),
            "delivered": sum(&["delivered", "opened", "clicked"]),
            "opened": sum(&["opened", "clicked"]),
            "clicked": tracked.then(|| sum(&["clicked"])),
            "failed": sum(&["failed"]), "queued": sum(&["queued"]),
            "replied": ended("replied"), "unsubscribed": ended("opted-out"),
            "conversions": conversions, "revenue": if conversions > 0 { value } else { 0.0 },
            "lastAt": all.first().map(Campaign::last),
            "byChannel": by_channel.into_iter().map(|(channel, count)| json!({ "channel": channel, "count": count })).collect::<Vec<_>>(),
        },
    }))
}
