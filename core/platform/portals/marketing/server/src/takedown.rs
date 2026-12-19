//! Deleting a published post at its network. This portal asks (`marketing.post-removals.created`), Integrations does it;
//! the post is `removing` until the delivery or the answer says `removed`, or `published` again with the reason.

use crate::common::{conflict, live, refuse, save, tell};
use crate::planner;
use crate::util::text;
use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::records::{RecordView, Records};
use serde_json::{Value, json};

pub const ANSWER: &str = "integrations.post-removal-answers.created";
const ASK: &str = "marketing.post-removals.created";

/// Asks for it. Somebody may ask again while it runs: what is deleted already counts as deleted.
pub async fn ask(records: &Records, org: &str, p: &RecordView, by: &str) -> ApiResult<RecordView> {
    let status = text(&p.values, "status").unwrap_or_default();
    if status == "removed" {
        return Err(conflict("This post is deleted at the network already."));
    }
    if !matches!(status.as_str(), "published" | "removing") {
        return Err(conflict("Only a published post can be deleted there."));
    }
    let rule = planner::rule(&text(&p.values, "network").unwrap_or_default());
    if let Some(r) = rule.filter(|r| !r.removable) {
        return Err(refuse(format!(
            "{} lets nobody delete a post from outside: delete it in its app.",
            r.name
        )));
    }
    let set = json!({ "status": "removing", "error": null });
    let set = set.as_object().cloned().unwrap_or_default();
    let p = save(records, org, "posts", p, set, by).await?;
    let data = json!({
        "id": uuid::Uuid::new_v4().simple().to_string(), "title": p.values.get("title"),
        "values": { "status": "queued", "post": p.id }, "changed": [], "source": null,
    });
    tell(records, org, ASK, by, data).await?;
    Ok(p)
}

/// Integrations answered. The delivery tells the same by reaction, unless it never published the post.
pub async fn on_answer(records: &Records, ev: &Envelope) -> ApiResult<()> {
    let v = &ev.data["values"];
    let Some(id) = v["post"].as_str() else {
        return Ok(());
    };
    let Ok(p) = live(records, &ev.org_id, "posts", id).await else {
        return Ok(());
    };
    if text(&p.values, "status").as_deref() != Some("removing") {
        return Ok(());
    }
    let set = if v["status"] == "completed" {
        json!({ "status": "removed", "error": null })
    } else {
        let why = v["error"].as_str().filter(|e| !e.is_empty());
        let why: String = why
            .unwrap_or("The post could not be deleted.")
            .chars()
            .take(500)
            .collect();
        json!({ "status": "published", "error": why })
    };
    let set = set.as_object().cloned().unwrap_or_default();
    save(records, &ev.org_id, "posts", &p, set, "integrations@events").await?;
    Ok(())
}

/// May a delivery still change this post? One that is deleted at the network stays deleted, whatever comes late.
pub fn settled(was: &str, next: &Value) -> bool {
    was == "removed" && next != "removed"
}
