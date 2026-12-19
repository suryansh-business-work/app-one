//! Requests to the team (equipment, access, letters, remote days): the person asks and may take it back, the manager
//! gives an opinion, and whoever runs the desk (the organization's owners and admins) closes it.

use crate::notices::{self, Notice};
use crate::rules::{Problems, TeamDecision, same_email, text};
use crate::store::{self, Me, clash, refuse, status_is};
use crate::team;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::events::Envelope;
use portal_engine::extension::{Draft, Via, WriteKind};
use portal_engine::records::{RecordView, Records};
use serde_json::{Map, Value, json};

const MODULE: &str = "requests";
const NOT_FOUND: &str = "Request not found";
pub const EVENTS: [&str; 2] = ["employee.requests.created", "employee.requests.updated"];
/// Written by the manager's answer only.
const ANSWER: [&str; 4] = ["managerDecision", "managerNote", "managerBy", "managerAt"];

/// The rules of every way to write a request: the one who asks never decides, and what is closed stays closed.
pub fn before_write(draft: &mut Draft) -> ApiResult<()> {
    if !matches!(draft.kind, WriteKind::Create | WriteKind::Update) {
        return Ok(());
    }
    let before = draft.current.as_ref().map(|r| r.values.clone());
    let kept = |key: &str| {
        let old = before.as_ref().and_then(|v| v.get(key));
        old.cloned().unwrap_or(Value::Null)
    };
    let asks = same_email(&draft.actor, draft.was("employee"));
    for key in ANSWER {
        // Another request than the one that the manager answered needs another answer.
        let value = if asks { Value::Null } else { kept(key) };
        draft.values.insert(key.into(), value);
    }
    if before.is_none() {
        draft.values.insert("status".into(), json!("open"));
        draft.values.insert("decisionNote".into(), Value::Null);
        return Ok(());
    }
    let was = draft.was("status").to_owned();
    if asks {
        if was != "open" {
            return Err(clash(
                "Your request is already being handled, so you cannot change it",
            ));
        }
        draft.values.insert("status".into(), kept("status"));
        draft
            .values
            .insert("decisionNote".into(), kept("decisionNote"));
        return Ok(());
    }
    let now = draft.text("status");
    if was == "withdrawn" && now != "withdrawn" {
        return Err(clash("The person took this request back"));
    }
    let mut p = Problems::default();
    if now == "withdrawn" && was != "withdrawn" {
        p.fail("status", "Only the person who asked can take it back");
    }
    if now == "declined" && draft.text("decisionNote").trim().is_empty() {
        p.fail("decisionNote", "Say why you decline it");
    }
    p.done()
}

/// A new request of the person, with the same checks as one made on the page.
pub async fn file(me: &Me<'_>, mut values: Map<String, Value>) -> ApiResult<RecordView> {
    values.insert("employee".into(), json!(me.email));
    let mut draft = Draft {
        org: me.org.to_owned(),
        module: MODULE.into(),
        via: Via::Api,
        kind: WriteKind::Create,
        actor: me.email.to_owned(),
        current: None,
        values,
    };
    before_write(&mut draft)?;
    me.records
        .create(me.org, MODULE, &draft.values, None, &me.actor())
        .await
}

pub async fn withdraw(me: &Me<'_>, id: &str) -> ApiResult<RecordView> {
    let r = me.own_record(MODULE, id, NOT_FOUND).await?;
    if !status_is(&r, "open") && !status_is(&r, "in-progress") {
        return Err(refuse("This request is already closed"));
    }
    me.save(MODULE, &r, store::set([("status", json!("withdrawn"))]))
        .await
}

/// A request that still waits for the manager's opinion.
pub fn waits_for_manager(r: &RecordView) -> bool {
    status_is(r, "open") && text(&r.values, "managerDecision").is_none()
}

/// The manager's opinion on a request of someone they answer for. It may change while the request is open.
pub async fn decide(me: &Me<'_>, id: &str, input: &TeamDecision) -> ApiResult<RecordView> {
    let people = team::emails(&team::answers_for(me).await?);
    let r = team::about(me, MODULE, &people)
        .await?
        .into_iter()
        .find(|r| r.id == id)
        .ok_or_else(|| ApiError::not_found(NOT_FOUND))?;
    if !status_is(&r, "open") && !status_is(&r, "in-progress") {
        return Err(refuse("This request is already closed"));
    }
    let (saved, by, decision) = team::answer(me, MODULE, &r, input).await?;
    let title = text(&saved.values, "title").unwrap_or_default();
    let n = Notice {
        kind: "request",
        subject: format!("Your manager {decision} your request: {title}"),
        text: format!(
            "{by} {decision} your request \"{title}\".{}",
            notices::said(&saved.values, "managerNote")
        ),
        link: notices::link("employee", me.org, MODULE),
    };
    let to: Vec<String> = text(&saved.values, "employee").into_iter().collect();
    let key = format!("request:{id}:manager:{}", saved.version);
    notices::tell_after(me, &key, &to, &n).await;
    Ok(saved)
}

/// A new request is told to the manager and the desk; a closed one to the person who asked.
pub async fn on_event(
    records: &Records,
    ev: &Envelope,
    values: &Map<String, Value>,
    decided: bool,
) -> ApiResult<Vec<(Vec<String>, Notice)>> {
    let org = ev.org_id.as_str();
    let title = text(values, "title").unwrap_or_default();
    let asker = text(values, "employee").unwrap_or_default();
    let link = notices::link("employee", org, MODULE);
    if ev.kind == EVENTS[0] {
        let profile = store::profile_of(records, org, &asker).await?;
        let who = profile
            .as_ref()
            .and_then(|p| text(&p.values, "name"))
            .unwrap_or_else(|| asker.clone());
        let managers = match &profile {
            Some(p) => team::deciders(records, org, p).await?,
            None => Vec::new(),
        };
        let mut desk = notices::admins(records, org, &asker).await?;
        desk.retain(|a| !managers.iter().any(|m| same_email(a, m)));
        let n = |link: String| Notice {
            kind: "request",
            subject: format!("{who} asks: {title}"),
            text: format!("{who} sent a request: \"{title}\"."),
            link,
        };
        return Ok(vec![
            (managers, n(notices::link("employee", org, "team"))),
            (desk, n(link)),
        ]);
    }
    let did = match text(values, "status").as_deref() {
        Some("in-progress") => "is being handled",
        Some("done") => "is done",
        Some("declined") => "was declined",
        _ => return Ok(Vec::new()),
    };
    if !decided || same_email(&ev.actor, &asker) {
        return Ok(Vec::new());
    }
    let n = Notice {
        kind: "request",
        subject: format!("Your request {did}: {title}"),
        text: format!(
            "Your request \"{title}\" {did}.{}",
            notices::said(values, "decisionNote")
        ),
        link,
    };
    Ok(vec![(vec![asker], n)])
}
