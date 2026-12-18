//! The public API an organization's live site calls (under /api/public/o/<org>, no sign-in): open jobs and
//! applying for one, job page views, newsletter sign-up and opt-out, the contact form, a published page composed
//! with its header, footer, components and the site's design, and the site's navigation.
//!
//! These are the engine's public routes (`Extension::public_routes`): no write guard and CORS for any origin, so a
//! visitor's browser on the organization's own site calls them directly. None of them reads the session cookie; each
//! write is rate limited per client address (`X-Real-IP`) and per organization: forms 5 a minute per address and 300 per
//! organization, job views 60 and 6000; past that they answer 429.

use crate::routes::{career_settings, internal, merge};
use crate::rules::{self, ApplicationInput, Part, text};
use crate::store::{self, SiteState};
use crate::{Website, content, preview, seo};
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use mongodb::bson::{Bson, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::ratelimit::{Limit, client_ip};
use portal_engine::records::{Actor, RecordView, Records};
use portal_engine::tenancy::ORGS;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::HashMap;
use std::sync::Arc;

/// Public form limits per client address and per organization, per minute (`portal_engine::ratelimit`).
const FORM_LIMIT: Limit = Limit::per_minute(5, 300);
/// Job page views are counted more often.
const VIEW_LIMIT: Limit = Limit::per_minute(60, 6000);

/// Counts one public write of `scope`; 429 once the address or the organization is over its limit.
fn limit(state: &AppState, headers: &HeaderMap, scope: &str, org: &str, l: Limit) -> ApiResult<()> {
    state
        .limiter
        .check(scope, client_ip(headers).as_deref(), org, l)
}

/// Who a public write is made by when the visitor gave no email.
const VISITOR: &str = "visitor@website";

pub fn router(_ext: Arc<Website>) -> Router<AppState> {
    Router::new()
        .route("/public/o/{org}/jobs", get(jobs))
        .route("/public/o/{org}/jobs/{slug}", get(job))
        .route("/public/o/{org}/jobs/{slug}/view", post(viewed))
        .route("/public/o/{org}/jobs/{slug}/apply", post(apply))
        .route("/public/o/{org}/newsletter", post(subscribe))
        .route("/public/o/{org}/newsletter/unsubscribe", post(unsubscribe))
        .route("/public/o/{org}/contact", post(contact))
        .route("/public/o/{org}/sites/{site}/page", get(page))
        .route("/public/o/{org}/sites/{site}/navigation", get(navigation))
        .route(
            "/public/o/{org}/sites/{site}/sitemap.xml",
            get(seo::sitemap),
        )
        .route("/public/o/{org}/sites/{site}/robots.txt", get(seo::robots))
        .route(
            "/public/o/{org}/sites/{site}/collections/{collection}",
            get(content::entries),
        )
        .route(
            "/public/o/{org}/sites/{site}/collections/{collection}/{slug}",
            get(content::entry),
        )
        .route("/public/o/{org}/content/{kind}", get(content::list))
        .route("/public/o/{org}/content/{kind}/{slug}", get(content::item))
        .route("/public/o/{org}/preview/{token}", get(preview::show))
}

/// The organization exists here (its `superadmin.org.upserted` arrived) and is not suspended.
pub async fn open_org(records: &Records, org: &str) -> ApiResult<()> {
    let found = records
        .db
        .collection::<mongodb::bson::Document>(ORGS)
        .find_one(doc! { "_id": org, "status": { "$nin": ["suspended", "deleted", "disabled"] } })
        .await
        .map_err(|e| internal(&e))?;
    found
        .map(|_| ())
        .ok_or_else(|| ApiError::not_found("No such organization."))
}

fn sort_jobs(list: &mut [RecordView]) {
    list.sort_by(|a, b| {
        let order = |r: &RecordView| rules::number(&r.values, "sortOrder").unwrap_or(0.0);
        order(a)
            .total_cmp(&order(b))
            .then_with(|| b.created_at.cmp(&a.created_at))
    });
}

async fn published_jobs(records: &Records, org: &str) -> ApiResult<Vec<RecordView>> {
    let mut list: Vec<RecordView> = records
        .all(org, "jobs", &Map::new())
        .await?
        .into_iter()
        .filter(|j| rules::flag(&j.values, "published"))
        .collect();
    sort_jobs(&mut list);
    Ok(list)
}

async fn job_by_slug(records: &Records, org: &str, slug: &str) -> ApiResult<RecordView> {
    let slug = slug.trim().to_lowercase();
    published_jobs(records, org)
        .await?
        .into_iter()
        .find(|j| text(&j.values, "slug").as_deref() == Some(slug.as_str()))
        .ok_or_else(|| ApiError::not_found("No such job."))
}

/// Applicant counts per job when the settings show them.
async fn applicants(
    records: &Records,
    org: &str,
    show: bool,
) -> ApiResult<Option<HashMap<String, usize>>> {
    if !show {
        return Ok(None);
    }
    let apps = records.all(org, "applications", &Map::new()).await?;
    Ok(Some(
        rules::application_counts(apps.iter().map(|a| &a.values))
            .into_iter()
            .map(|(k, c)| (k, c.applicants))
            .collect(),
    ))
}

/// Live roles in their order; closed and expired ones only when the settings keep them readable.
async fn jobs(State(state): State<AppState>, Path(org): Path<String>) -> ApiResult<Json<Value>> {
    let records = &state.records;
    open_org(records, &org).await?;
    let (settings, _) = career_settings(records, &org).await?;
    let now = rules::now_millis();
    let counts = applicants(records, &org, settings.show_applicant_count).await?;
    let items: Vec<Value> = published_jobs(records, &org)
        .await?
        .iter()
        .filter(|j| {
            settings.show_closed_jobs || rules::status_of(&j.values, now) == rules::JobStatus::Open
        })
        .map(|j| {
            rules::public_job(
                &j.id,
                &j.values,
                &settings,
                counts.as_ref().map(|c| c.get(&j.id).copied().unwrap_or(0)),
                now,
            )
        })
        .collect();
    Ok(Json(json!({
        "items": items,
        "contact": { "hrEmail": settings.hr_email, "hrName": settings.hr_name, "hrPhone": settings.hr_phone, "countryCode": settings.country_code },
    })))
}

/// One published role by its address, closed or expired included.
async fn job(
    State(state): State<AppState>,
    Path((org, slug)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let records = &state.records;
    open_org(records, &org).await?;
    let (settings, _) = career_settings(records, &org).await?;
    let j = job_by_slug(records, &org, &slug).await?;
    let counts = applicants(records, &org, settings.show_applicant_count).await?;
    Ok(Json(rules::public_job(
        &j.id,
        &j.values,
        &settings,
        counts.map(|c| c.get(&j.id).copied().unwrap_or(0)),
        rules::now_millis(),
    )))
}

#[derive(Deserialize, Default)]
struct ViewBody {
    /// The first time in that browser session.
    #[serde(default)]
    first: bool,
}

/// A visitor opened a job page. Counted in place: a view is not an edit, so it makes no version and no event.
async fn viewed(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, slug)): Path<(String, String)>,
    body: Option<Json<ViewBody>>,
) -> ApiResult<Json<Value>> {
    limit(&state, &headers, "website-job-view", &org, VIEW_LIMIT)?;
    let records = &state.records;
    open_org(records, &org).await?;
    let j = job_by_slug(records, &org, &slug).await?;
    let first = body.is_some_and(|b| b.first);
    records
        .coll("jobs")
        .update_one(
            doc! { "_id": &j.id, "orgId": &org, "deletedAt": Bson::Null },
            // A pipeline, not `$inc`: a job never viewed may hold null counters, which `$inc` refuses.
            vec![doc! { "$set": {
                "values.viewCount": { "$add": [{ "$ifNull": ["$values.viewCount", 0] }, 1_i32] },
                "values.uniqueViewCount": { "$add": [{ "$ifNull": ["$values.uniqueViewCount", 0] }, i32::from(first)] },
            } }],
        )
        .await
        .map_err(|e| internal(&e))?;
    Ok(Json(json!({ "ok": true })))
}

async fn apply(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, slug)): Path<(String, String)>,
    Json(input): Json<ApplicationInput>,
) -> ApiResult<Response> {
    limit(&state, &headers, "website-apply", &org, FORM_LIMIT)?;
    let records = &state.records;
    open_org(records, &org).await?;
    let a = input.clean();
    rules::check_application(&a).map_err(ApiError::invalid)?;
    let j = job_by_slug(records, &org, &slug).await?;
    let (settings, _) = career_settings(records, &org).await?;
    rules::can_apply(
        rules::status_of(&j.values, rules::now_millis()),
        &settings,
        &a,
    )
    .map_err(|m| ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, m))?;
    let mut values = Map::new();
    values.insert("name".into(), json!(a.name));
    values.insert("email".into(), json!(a.email));
    values.insert("phone".into(), json!(a.phone));
    values.insert("job".into(), json!(j.id));
    values.insert("role".into(), json!(text(&j.values, "title")));
    values.insert("resumeUrl".into(), json!(a.resume_url));
    values.insert("portfolioUrl".into(), json!(a.portfolio_url));
    values.insert("coverNote".into(), json!(a.cover_note));
    values.insert("status".into(), json!("new"));
    let made = records
        .create(
            &org,
            "applications",
            &values,
            None,
            &Actor::person(&a.email),
        )
        .await?;
    Ok((StatusCode::CREATED, Json(json!({ "ok": true, "id": made.id, "message": "Thanks for applying. We will be in touch." }))).into_response())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SubscribeBody {
    email: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    source: Option<String>,
}

const SOURCES: [&str; 4] = ["website-footer", "website-page", "mobile-web", "other"];

async fn subscriber(records: &Records, org: &str, email: &str) -> ApiResult<Option<RecordView>> {
    Ok(records
        .all(org, "subscribers", &Map::new())
        .await?
        .into_iter()
        .find(|s| text(&s.values, "email").is_some_and(|e| rules::same_email(&e, email))))
}

/// Signs someone up; signing up again after opting out subscribes them again.
async fn subscribe(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(body): Json<SubscribeBody>,
) -> ApiResult<Json<Value>> {
    limit(&state, &headers, "website-newsletter", &org, FORM_LIMIT)?;
    let records = &state.records;
    open_org(records, &org).await?;
    let email = body.email.trim().to_lowercase();
    match subscriber(records, &org, &email).await? {
        Some(s) => {
            if text(&s.values, "status").as_deref() == Some("unsubscribed") {
                let mut set = Map::new();
                set.insert("status".into(), json!("subscribed"));
                set.insert("unsubscribedAt".into(), Value::Null);
                merge(records, &org, "subscribers", &s.id, set, &email).await?;
            }
        }
        None => {
            let source = body
                .source
                .filter(|s| SOURCES.contains(&s.as_str()))
                .unwrap_or_else(|| "website-footer".into());
            let mut values = Map::new();
            values.insert("email".into(), json!(email));
            values.insert("name".into(), json!(body.name.map(|n| n.trim().to_owned())));
            values.insert("signupSource".into(), json!(source));
            values.insert("status".into(), json!("subscribed"));
            records
                .create(&org, "subscribers", &values, None, &Actor::person(&email))
                .await?;
        }
    }
    Ok(Json(
        json!({ "ok": true, "message": "You are subscribed." }),
    ))
}

#[derive(Deserialize)]
struct EmailBody {
    email: String,
}

async fn unsubscribe(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(body): Json<EmailBody>,
) -> ApiResult<Json<Value>> {
    limit(&state, &headers, "website-newsletter", &org, FORM_LIMIT)?;
    let records = &state.records;
    open_org(records, &org).await?;
    let email = body.email.trim().to_lowercase();
    let Some(s) = subscriber(records, &org, &email).await? else {
        return Ok(Json(json!({ "ok": false })));
    };
    if text(&s.values, "status").as_deref() != Some("unsubscribed") {
        let mut set = Map::new();
        set.insert("status".into(), json!("unsubscribed"));
        set.insert("unsubscribedAt".into(), json!(rules::now_rfc3339()));
        merge(records, &org, "subscribers", &s.id, set, &email).await?;
    }
    Ok(Json(json!({ "ok": true })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ContactBody {
    name: String,
    email: String,
    #[serde(default)]
    phone: Option<String>,
    #[serde(default)]
    company: Option<String>,
    #[serde(default)]
    subject: Option<String>,
    #[serde(default)]
    message: Option<String>,
    #[serde(default)]
    form_type: Option<String>,
    #[serde(default)]
    page_url: Option<String>,
}

/// The contact form. Contact, demo and quote requests also become CRM leads (the CRM portal's reaction).
async fn contact(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(body): Json<ContactBody>,
) -> ApiResult<Response> {
    limit(&state, &headers, "website-contact", &org, FORM_LIMIT)?;
    let records = &state.records;
    open_org(records, &org).await?;
    let form = body
        .form_type
        .filter(|f| ["contact", "demo", "quote", "other"].contains(&f.as_str()))
        .unwrap_or_else(|| "contact".into());
    let email = body.email.trim().to_lowercase();
    let mut values = Map::new();
    values.insert("name".into(), json!(body.name.trim()));
    values.insert("email".into(), json!(email));
    values.insert("phone".into(), json!(body.phone));
    values.insert("company".into(), json!(body.company));
    values.insert("subject".into(), json!(body.subject));
    values.insert("message".into(), json!(body.message));
    values.insert("formType".into(), json!(form));
    values.insert("pageUrl".into(), json!(body.page_url));
    values.insert("status".into(), json!("new"));
    let by = if email.is_empty() {
        VISITOR.to_owned()
    } else {
        email
    };
    let made = records
        .create(&org, "submissions", &values, None, &Actor::person(&by))
        .await?;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "ok": true, "id": made.id })),
    )
        .into_response())
}

pub async fn site_by_key(records: &Records, org: &str, key: &str) -> ApiResult<RecordView> {
    records
        .all(org, "sites", &Map::new())
        .await?
        .into_iter()
        .find(|s| {
            text(&s.values, "key").as_deref() == Some(key)
                && s.values.get("active").and_then(Value::as_bool) != Some(false)
        })
        .ok_or_else(|| ApiError::not_found("No such site."))
}

/// Which of the site's header and footer a design is drawn with.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Chrome {
    pub header: bool,
    pub footer: bool,
}

impl Chrome {
    /// What a page's settings say; both unless it turns one off.
    pub fn of_page(page: &Map<String, Value>) -> Self {
        let shows = |key: &str| page.get(key).and_then(Value::as_bool) != Some(false);
        Self {
            header: shows("showHeader"),
            footer: shows("showFooter"),
        }
    }
}

/// `body` as visitors get it on `site`: between the site's published header and footer, with its published components
/// in place and the site's design and code. Also answers that design and code.
pub async fn compose(
    records: &Records,
    org: &str,
    site: Option<&RecordView>,
    body: &Part,
    chrome: Chrome,
) -> ApiResult<(Part, SiteState)> {
    let db = &records.db;
    let Some(site) = site else {
        let s = SiteState::default();
        let out = rules::compose_page(body, None, None, &HashMap::new(), &s.design, &s.code);
        return Ok((out, s));
    };
    let mut of_site = Map::new();
    of_site.insert("site".into(), json!(site.id));
    let fragments = records.all(org, "fragments", &of_site).await?;
    let ids: Vec<String> = fragments.iter().map(|f| f.id.clone()).collect();
    let parts = store::published_parts(db, org, "fragments", &ids).await?;
    let by_key: HashMap<String, Part> = fragments
        .iter()
        .filter_map(|f| Some((text(&f.values, "key")?, parts.get(&f.id)?.clone())))
        .collect();
    let part_of = |field: &str, show: bool| {
        text(&site.values, field)
            .filter(|_| show)
            .and_then(|id| parts.get(&id))
    };
    let s = store::site_state(db, org, &site.id).await?;
    let out = rules::compose_page(
        body,
        part_of("headerFragment", chrome.header),
        part_of("footerFragment", chrome.footer),
        &by_key,
        &s.design,
        &s.code,
    );
    Ok((out, s))
}

#[derive(Deserialize)]
struct PageQuery {
    path: String,
}

/// A published page composed as the live site serves it. A path with no page answers the site's /404 page (when it
/// has one) with `status: 404`.
async fn page(
    State(state): State<AppState>,
    Path((org, key)): Path<(String, String)>,
    Query(q): Query<PageQuery>,
) -> ApiResult<Json<Value>> {
    let records = &state.records;
    open_org(records, &org).await?;
    let site = site_by_key(records, &org, &key).await?;
    let pages: Vec<RecordView> = records
        .all(&org, "pages", &Map::new())
        .await?
        .into_iter()
        .filter(|p| {
            text(&p.values, "site").as_deref() == Some(site.id.as_str())
                && text(&p.values, "status").as_deref() == Some("published")
        })
        .collect();
    let path = q.path.trim().to_lowercase();
    let find = |want: &str| {
        pages.iter().find(|p| {
            text(&p.values, "path").as_deref() == Some(want)
                && text(&p.values, "kind").as_deref().unwrap_or("page") == "page"
        })
    };
    let (found, status) = match find(&path) {
        Some(p) => (p, rules::error_code_of(&path).unwrap_or(200)),
        None => (
            find("/404").ok_or_else(|| ApiError::not_found("No such page."))?,
            404,
        ),
    };
    let d = store::load_or_new(&records.db, &org, "pages", &found.id).await?;
    let (out, s) = compose(
        records,
        &org,
        Some(&site),
        &d.published.part(),
        Chrome::of_page(&found.values),
    )
    .await?;
    let v = &found.values;
    let pick = |own: &str, site_key: &str| text(v, own).or_else(|| text(&site.values, site_key));
    Ok(Json(json!({
        "status": status,
        "title": text(v, "title"),
        "seo": {
            "title": pick("seoTitle", "seoTitle"),
            "description": pick("metaDescription", "seoDescription"),
            "image": pick("ogImageUrl", "ogImageUrl"),
            "canonical": text(v, "canonicalUrl"),
            "noindex": rules::flag(v, "noindex") || rules::flag(&site.values, "hideFromSearch") || status != 200,
            "ogTitle": pick("ogTitle", "ogTitle"),
            "ogDescription": pick("ogDescription", "ogDescription"),
            "twitterCard": text(&site.values, "twitterCard").unwrap_or_else(|| "summary".into()),
            "keywords": pick("keywords", "keywords"),
            "jsonLd": pick("jsonLd", "jsonLd").filter(|j| rules::is_json_or_blank(j)),
            "favicon": text(&site.values, "faviconUrl"),
        },
        "html": out.html,
        "css": out.css,
        "js": out.js,
        "headHtml": format!("{}{}", s.code.head_html, d.head_html),
        "bodyEndHtml": s.code.body_end_html,
        "fontsHref": rules::google_fonts_href(&s.design.fonts),
        "fontUrls": s.design.font_urls,
    })))
}

/// The site's active header and footer links, grouped under their headings, in order.
async fn navigation(
    State(state): State<AppState>,
    Path((org, key)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let records = &state.records;
    open_org(records, &org).await?;
    let site = site_by_key(records, &org, &key).await?;
    let mut items: Vec<RecordView> = records
        .all(&org, "nav-items", &Map::new())
        .await?
        .into_iter()
        .filter(|n| {
            text(&n.values, "site").as_deref() == Some(site.id.as_str())
                && n.values.get("active").and_then(Value::as_bool) != Some(false)
        })
        .filter(|n| text(&n.values, "url").is_some_and(|u| rules::is_nav_url(&u)))
        .collect();
    items.sort_by(|a, b| {
        let order = |r: &RecordView| rules::number(&r.values, "sortOrder").unwrap_or(0.0);
        order(a).total_cmp(&order(b))
    });
    let mut out = json!({ "header": [], "footer": [] });
    for area in ["header", "footer"] {
        let mut groups: Vec<(String, Vec<Value>)> = Vec::new();
        for n in items
            .iter()
            .filter(|n| text(&n.values, "area").as_deref() == Some(area))
        {
            let group = text(&n.values, "group").unwrap_or_default();
            let link = json!({ "label": text(&n.values, "label"), "url": text(&n.values, "url"), "newTab": rules::flag(&n.values, "newTab") });
            match groups.iter_mut().find(|(g, _)| *g == group) {
                Some((_, links)) => links.push(link),
                None => groups.push((group, vec![link])),
            }
        }
        out[area] = Value::from(
            groups
                .into_iter()
                .map(|(g, links)| json!({ "group": g, "links": links }))
                .collect::<Vec<_>>(),
        );
    }
    Ok(Json(out))
}
