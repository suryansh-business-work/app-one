//! The email verifier (Duncit `emailVerification.*`): one address checked now, or a CSV/XLSX file checked by a
//! background job (`email-verify`, waves of 5), each check kept as an `email-checks` record (the newest per address is
//! its status). The mailbox is checked by the provider the organization connected in Integrations (Reacher, ZeroBounce),
//! else by the server's own Reacher (`REACHER_INTERNAL_URL`, `REACHER_HEADER_SECRET`, 60 seconds); without either, the
//! DNS check (does the domain take mail) answers. A malformed address is INVALID without a call.

use crate::Crm;
use crate::checks;
use crate::data::table::{Allow, TableQuery};
use crate::quality::providers::Providers;
use crate::rules::{self, text};
use axum::http::StatusCode;
use base64::Engine as _;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::jobs::{JobCtx, JobKind, JobQuery, NewJob, Step};
use portal_engine::lookups::{EMAIL, Lookup};
use portal_engine::records::{Actor, RecordView, Records};
use portal_engine::sheets::Sheet;
use serde::Serialize;
use serde_json::{Map, Value, json};
use std::sync::Arc;
use std::time::Duration;

pub const MODULE: &str = "email-checks";
pub const KIND: &str = "email-verify";
pub const WAVE: usize = 5;
pub const MAX_FILE_EMAILS: usize = 5000;

/// What one check found.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Checked {
    pub email: String,
    /// valid | risky | invalid | unknown (valid shows as Verified).
    pub status: String,
    pub valid_format: bool,
    pub has_mail_server: Option<bool>,
    pub can_connect_smtp: Option<bool>,
    pub deliverable: Option<bool>,
    pub catch_all: Option<bool>,
    pub full_inbox: Option<bool>,
    pub disabled: Option<bool>,
    pub disposable: bool,
    pub role_account: bool,
    pub suggestion: Option<String>,
    /// provider (the organization's own) | reacher | dns | syntax
    pub method: String,
}

/// Reacher's answer as a check (`is_reachable` safe → valid, risky, invalid, unknown).
pub fn from_reacher(email: &str, v: &Value) -> Checked {
    let facts = rules::email_facts(email);
    let b = |p: &str| v.pointer(p).and_then(Value::as_bool);
    let status = match v["is_reachable"].as_str().unwrap_or("unknown") {
        "safe" => "valid",
        "risky" => "risky",
        "invalid" => "invalid",
        _ => "unknown",
    };
    Checked {
        email: facts.email.clone(),
        status: status.into(),
        valid_format: b("/syntax/is_valid_syntax").unwrap_or(facts.valid_format),
        has_mail_server: b("/mx/accepts_mail"),
        can_connect_smtp: b("/smtp/can_connect_smtp"),
        deliverable: b("/smtp/is_deliverable"),
        catch_all: b("/smtp/is_catch_all"),
        full_inbox: b("/smtp/has_full_inbox"),
        disabled: b("/smtp/is_disabled"),
        disposable: b("/misc/is_disposable").unwrap_or(facts.disposable),
        role_account: b("/misc/is_role_account").unwrap_or(facts.role_account),
        suggestion: v
            .pointer("/syntax/suggestion")
            .and_then(Value::as_str)
            .map(str::to_owned)
            .or(facts.suggestion),
        method: "reacher".into(),
    }
}

/// The organization's provider's answer (`portal_engine::lookups::EMAIL`) as a check.
pub fn from_lookup(email: &str, v: &Value) -> Checked {
    let facts = rules::email_facts(email);
    let b = |k: &str| v[k].as_bool();
    let status = match v["status"].as_str().unwrap_or_default() {
        s @ ("valid" | "risky" | "invalid") => s,
        _ => "unknown",
    };
    Checked {
        email: facts.email.clone(),
        status: status.into(),
        valid_format: b("validFormat").unwrap_or(facts.valid_format),
        has_mail_server: b("hasMailServer"),
        can_connect_smtp: b("canConnectSmtp"),
        deliverable: b("deliverable"),
        catch_all: b("catchAll"),
        full_inbox: b("fullInbox"),
        disabled: b("disabled"),
        disposable: b("disposable").unwrap_or(facts.disposable),
        role_account: b("roleAccount").unwrap_or(facts.role_account),
        suggestion: v["suggestion"]
            .as_str()
            .map(str::to_owned)
            .or(facts.suggestion),
        method: "provider".into(),
    }
}

/// A malformed address: INVALID without asking anyone.
pub fn malformed(email: &str) -> Option<Checked> {
    let f = rules::email_facts(email);
    (!f.valid_format).then(|| Checked {
        email: f.email.clone(),
        status: "invalid".into(),
        valid_format: false,
        has_mail_server: Some(false),
        disposable: f.disposable,
        role_account: f.role_account,
        suggestion: f.suggestion,
        method: "syntax".into(),
        ..Checked::default()
    })
}

async fn reacher(http: &reqwest::Client, p: &Providers, email: &str) -> Result<Value, String> {
    let Some(base) = p.reacher_url.as_deref() else {
        return Err("The email verifier is not set up.".into());
    };
    let mut req = http
        .post(format!("{}/v0/check_email", base.trim_end_matches('/')))
        .json(&json!({ "to_email": email }))
        .timeout(Duration::from_secs(60));
    if let Some(s) = p.reacher_secret.as_deref() {
        req = req.header("x-reacher-secret", s);
    }
    let res = req
        .send()
        .await
        .map_err(|e| format!("The email verifier did not answer ({e})."))?;
    if !res.status().is_success() {
        return Err(format!(
            "The email verifier answered {}.",
            res.status().as_u16()
        ));
    }
    res.json()
        .await
        .map_err(|_| "The email verifier answered something unreadable.".into())
}

/// Checks one address: the organization's provider, else the server's Reacher (the trouble of either is a 502), else
/// the DNS check.
pub async fn check(
    crm: &Crm,
    records: &Records,
    org: &str,
    by: &str,
    email: &str,
) -> ApiResult<Checked> {
    if let Some(m) = malformed(email) {
        return Ok(m);
    }
    let lookups = records.lookups();
    if lookups.available(org).await.contains(EMAIL) {
        return lookups
            .ask(org, Lookup::new(EMAIL, &email.trim().to_lowercase()).by(by))
            .await
            .map(|v| from_lookup(email, &v))
            .map_err(|e| ApiError::new(StatusCode::BAD_GATEWAY, e.message));
    }
    let p = crm.providers();
    if p.reacher_url.is_some() {
        return reacher(&crm.http, &p, &email.trim().to_lowercase())
            .await
            .map(|v| from_reacher(email, &v))
            .map_err(|m| ApiError::new(StatusCode::BAD_GATEWAY, m));
    }
    let f = rules::email_facts(email);
    let mx = checks::has_mail_server(crm, &f.domain).await;
    Ok(Checked {
        status: rules::email_status(&f, mx).into(),
        email: f.email,
        valid_format: true,
        has_mail_server: mx,
        disposable: f.disposable,
        role_account: f.role_account,
        suggestion: f.suggestion,
        method: "dns".into(),
        ..Checked::default()
    })
}

/// Keeps a check: `origin` single or bulk, the job it ran in, and the lead with that email.
pub async fn record(
    records: &Records,
    org: &str,
    by: &str,
    c: &Checked,
    origin: &str,
    job: Option<&str>,
) -> ApiResult<RecordView> {
    let leads = records.all(org, "leads", &Map::new()).await?;
    let lead = leads
        .iter()
        .filter(|l| l.deleted_at.is_none())
        .find(|l| text(&l.values, "email").is_some_and(|x| x.eq_ignore_ascii_case(&c.email)))
        .map(|l| l.id.clone());
    let previous = records
        .all(org, MODULE, &Map::new())
        .await?
        .into_iter()
        .filter(|r| text(&r.values, "email").as_deref() == Some(c.email.as_str()))
        .max_by(|a, b| a.created_at.cmp(&b.created_at))
        .map(|r| r.id);
    let mut values: Map<String, Value> = json!({
        "email": c.email, "status": c.status, "validFormat": c.valid_format, "hasMailServer": c.has_mail_server,
        "canConnectSmtp": c.can_connect_smtp, "deliverable": c.deliverable, "catchAll": c.catch_all,
        "fullInbox": c.full_inbox, "disabled": c.disabled, "disposable": c.disposable, "roleAccount": c.role_account,
        "suggestion": c.suggestion, "origin": origin, "job": job, "lead": lead, "revalidatedFrom": previous,
        "method": c.method,
    })
    .as_object()
    .cloned()
    .unwrap_or_default();
    values.retain(|_, v| !v.is_null());
    records
        .create(org, MODULE, &values, None, &Actor::person(by))
        .await
}

/// The history row of a check.
pub fn row(r: &RecordView) -> Value {
    let v = &r.values;
    json!({
        "id": r.id, "email": v.get("email"), "suggestion": v.get("suggestion"),
        "status": crate::leads::service::ui_status(&text(v, "status").unwrap_or_default()),
        "origin": text(v, "origin").unwrap_or_else(|| "single".into()), "job": text(v, "job").unwrap_or_default(),
        "checkedBy": r.created_by, "checkedAt": r.created_at, "lead": v.get("lead"),
        "validFormat": v.get("validFormat"), "hasMailServer": v.get("hasMailServer"),
        "canConnectSmtp": v.get("canConnectSmtp"), "deliverable": v.get("deliverable"), "catchAll": v.get("catchAll"),
        "fullInbox": v.get("fullInbox"), "disabled": v.get("disabled"), "disposable": v.get("disposable"),
        "roleAccount": v.get("roleAccount"), "method": v.get("method"),
    })
}

pub const ALLOW: Allow = Allow {
    search: &["email", "checkedBy"],
    sort: &["email", "status", "origin", "checkedBy", "checkedAt"],
    filter: &["email", "status", "origin", "job", "checkedAt", "checkedBy"],
    default_sort: &[("checkedAt", true)],
};

pub async fn history(records: &Records, org: &str, q: &TableQuery) -> ApiResult<Value> {
    let rows: Vec<Value> = records
        .all(org, MODULE, &Map::new())
        .await?
        .iter()
        .filter(|r| r.deleted_at.is_none())
        .map(row)
        .collect();
    Ok(crate::data::table::run(rows, q, &ALLOW))
}

// ---- Files ----

fn email_shaped(s: &str) -> bool {
    let t = s.trim();
    t.contains('@') && !t.contains(' ') && t.len() >= 3
}

/// The addresses in a sheet: the first column whose header looks like `e-mail`, else the column with the most
/// email-shaped cells (then the header row counts as data). Lowercased and de-duplicated; malformed values are kept
/// so they are recorded as INVALID.
pub fn extract(sheet: &Sheet) -> Result<Vec<String>, String> {
    let re = regex::Regex::new("(?i)e-?mail").expect("pattern");
    let (col, rows): (usize, Vec<&Vec<String>>) =
        if let Some(i) = sheet.headers.iter().position(|h| re.is_match(h)) {
            (i, sheet.rows.iter().collect())
        } else {
            let width = sheet
                .rows
                .iter()
                .map(Vec::len)
                .chain(std::iter::once(sheet.headers.len()))
                .max()
                .unwrap_or(0);
            let all: Vec<&Vec<String>> = std::iter::once(&sheet.headers)
                .chain(sheet.rows.iter())
                .collect();
            let best = (0..width)
                .map(|c| {
                    (
                        c,
                        all.iter()
                            .filter(|r| r.get(c).is_some_and(|v| email_shaped(v)))
                            .count(),
                    )
                })
                .max_by_key(|(c, n)| (*n, std::cmp::Reverse(*c)));
            match best {
                Some((c, n)) if n > 0 => (c, all),
                _ => return Err("No email column found — add a header named \"email\"".into()),
            }
        };
    let mut out: Vec<String> = Vec::new();
    for r in rows {
        let v = r
            .get(col)
            .map(|v| v.trim().to_lowercase())
            .unwrap_or_default();
        if !v.is_empty() && !out.contains(&v) {
            out.push(v);
        }
    }
    if out.is_empty() {
        return Err("The email column is empty".into());
    }
    if out.len() > MAX_FILE_EMAILS {
        return Err(format!(
            "This file has {} emails — split it into files of up to {MAX_FILE_EMAILS}",
            out.len()
        ));
    }
    Ok(out)
}

/// Reads an uploaded file (base64 of a CSV or XLSX file).
pub fn read_file(name: &str, data: &str) -> Result<Vec<String>, String> {
    let raw = data.split_once("base64,").map_or(data, |(_, d)| d);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(raw.trim())
        .map_err(|_| "Could not read the uploaded file".to_owned())?;
    let sheet = portal_engine::sheets::read(&bytes, name)
        .map_err(|_| "Could not read the uploaded file".to_owned())?;
    if sheet.headers.is_empty() && sheet.rows.is_empty() {
        return Err("The uploaded file has no sheet".into());
    }
    extract(&sheet)
}

fn bad(message: String) -> ApiError {
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, message)
}

/// Starts a bulk check of a file: `{ job, count }`.
pub async fn start_bulk(
    records: &Records,
    org: &str,
    by: &str,
    file_name: &str,
    data: &str,
    url: Option<&str>,
) -> ApiResult<Value> {
    let emails = read_file(file_name, data).map_err(bad)?;
    let count = emails.len();
    let label = format!(
        "Verify {count} emails from {}",
        if file_name.is_empty() {
            "a file"
        } else {
            file_name
        }
    );
    let job = records
        .jobs()
        .start(
            org,
            NewJob::new(KIND, &label, by)
                .params(json!({ "emails": emails, "fileName": file_name }))
                .url(
                    url.filter(|u| u.starts_with('/'))
                        .unwrap_or("/email-verifier"),
                )
                .total(count as u64),
        )
        .await?;
    Ok(json!({ "job": job, "count": count }))
}

/// The person's running bulk checks.
pub async fn running(records: &Records, org: &str, email: &str) -> ApiResult<Value> {
    let (jobs, total) = records
        .jobs()
        .list(
            org,
            email,
            false,
            &JobQuery {
                kind: Some(KIND.into()),
                status: Some("running".into()),
                mine: true,
                page: 1,
                page_size: 20,
                ..JobQuery::default()
            },
        )
        .await?;
    Ok(json!({ "jobs": jobs, "total": total }))
}

pub fn kind(crm: Arc<Crm>) -> JobKind {
    JobKind::new(KIND, move |ctx| step(crm.clone(), ctx)).step_timeout(Duration::from_secs(400))
}

/// One wave of 5: each address checked and kept; when every address of a wave fails the verifier is down and the
/// job stops.
async fn step(crm: Arc<Crm>, ctx: JobCtx) -> Result<Step, String> {
    let emails: Vec<String> =
        serde_json::from_value(ctx.params["emails"].clone()).unwrap_or_default();
    let at = ctx.cursor.as_ref().and_then(Value::as_u64).unwrap_or(0) as usize;
    let wave: Vec<&String> = emails.iter().skip(at).take(WAVE).collect();
    if wave.is_empty() || ctx.cancelled().await {
        return Ok(Step::done());
    }
    let results = futures::future::join_all(
        wave.iter()
            .map(|e| check(&crm, &ctx.records, &ctx.org, &ctx.started_by, e)),
    )
    .await;
    let mut next = if at + wave.len() < emails.len() {
        Step::more(json!(at + wave.len()))
    } else {
        Step::done().result(json!({ "checked": emails.len() }))
    };
    let mut ok = 0;
    let mut failures = 0;
    for (e, r) in wave.iter().zip(results) {
        match r {
            Ok(c) => match record(
                &ctx.records,
                &ctx.org,
                &ctx.started_by,
                &c,
                "bulk",
                Some(&ctx.id),
            )
            .await
            {
                Ok(_) => ok += 1,
                Err(err) => {
                    failures += 1;
                    next = next.failure((*e).clone(), err.message);
                }
            },
            Err(err) => {
                failures += 1;
                next = next.failure((*e).clone(), err.message);
            }
        }
    }
    if ok == 0 && failures == wave.len() {
        return Err(format!(
            "The email verifier is not answering; stopped after {at} of {} addresses.",
            emails.len()
        ));
    }
    Ok(next.succeeded(ok as u64))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sheet(headers: &[&str], rows: &[&[&str]]) -> Sheet {
        Sheet {
            sheet: "CSV".into(),
            headers: headers.iter().map(|s| (*s).to_owned()).collect(),
            rows: rows
                .iter()
                .map(|r| r.iter().map(|s| (*s).to_owned()).collect())
                .collect(),
            total: rows.len(),
            truncated: false,
        }
    }

    #[test]
    fn finds_the_email_column() {
        let s = sheet(
            &["Name", "E-Mail"],
            &[&["A", "A@X.com"], &["B", "a@x.com"], &["C", "nope"]],
        );
        assert_eq!(extract(&s).unwrap(), vec!["a@x.com", "nope"]);
        // No header: the column with the most email-shaped cells, the first row included.
        let s = sheet(&["first@x.com", "1"], &[&["second@x.com", "2"]]);
        assert_eq!(extract(&s).unwrap(), vec!["first@x.com", "second@x.com"]);
        let s = sheet(&["Name"], &[&["A"]]);
        assert!(
            extract(&s)
                .unwrap_err()
                .starts_with("No email column found")
        );
        let s = sheet(&["email"], &[&[""]]);
        assert_eq!(extract(&s).unwrap_err(), "The email column is empty");
        let many: Vec<String> = (0..5001).map(|i| format!("a{i}@x.com")).collect();
        let rows: Vec<Vec<String>> = many.iter().map(|e| vec![e.clone()]).collect();
        let s = Sheet {
            rows,
            ..sheet(&["email"], &[])
        };
        assert_eq!(
            extract(&s).unwrap_err(),
            "This file has 5001 emails — split it into files of up to 5000"
        );
    }

    #[test]
    fn reads_a_base64_file() {
        let csv = base64::engine::general_purpose::STANDARD.encode("email\nx@y.com\n");
        assert_eq!(read_file("a.csv", &csv).unwrap(), vec!["x@y.com"]);
        assert_eq!(
            read_file("a.csv", "%%%").unwrap_err(),
            "Could not read the uploaded file"
        );
    }

    #[test]
    fn maps_reacher() {
        let v = json!({ "is_reachable": "safe", "syntax": { "is_valid_syntax": true }, "mx": { "accepts_mail": true },
            "smtp": { "can_connect_smtp": true, "is_deliverable": true, "is_catch_all": false, "has_full_inbox": false, "is_disabled": false },
            "misc": { "is_disposable": false, "is_role_account": true } });
        let c = from_reacher("Info@Acme.com", &v);
        assert_eq!(c.status, "valid");
        assert_eq!(c.email, "info@acme.com");
        assert_eq!(c.deliverable, Some(true));
        assert!(c.role_account);
        for (r, s) in [
            ("risky", "risky"),
            ("invalid", "invalid"),
            ("unknown", "unknown"),
            ("odd", "unknown"),
        ] {
            assert_eq!(
                from_reacher("a@b.com", &json!({ "is_reachable": r })).status,
                s
            );
        }
        let m = malformed("not-an-email").unwrap();
        assert_eq!(
            (m.status.as_str(), m.method.as_str()),
            ("invalid", "syntax")
        );
        assert!(malformed("a@b.com").is_none());
        assert!(portal_engine::values::is_email("a@b.com"));
    }
}
