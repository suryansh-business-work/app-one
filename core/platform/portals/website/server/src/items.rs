//! What a site's collections hold, in one shape whatever the record is: blog posts, newsroom items, solutions, products,
//! job posts and the entries written for one site. The content API, the live blocks and the collection pages read it.

use crate::public::open_jobs;
use crate::rules::{self, text};
use crate::{careers, mail};
use portal_engine::error::ApiResult;
use portal_engine::money::money;
use portal_engine::records::{RecordView, Records};
use serde_json::{Map, Value, json};
use std::collections::HashMap;
use std::fmt::Write as _;

/// Solutions belong to the organization, not to a site's collections; their pages are at this address.
const SOLUTIONS: &str = "/solutions";

/// A choice's name as the organization writes it.
pub fn label(records: &Records, org: &str, module: &str, field: &str, value: &str) -> String {
    records
        .choices(org, module, field)
        .into_iter()
        .find(|(v, _)| v == value)
        .map_or_else(|| value.to_owned(), |(_, l)| l)
}

pub fn tags(values: &Map<String, Value>) -> Vec<&str> {
    values
        .get("tags")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default()
}

pub fn summary_of(v: &Map<String, Value>) -> Option<String> {
    text(v, "excerpt").or_else(|| text(v, "summary"))
}

/// An item as the live site shows it; `full` adds the text and the search settings.
pub fn public_item(
    records: &Records,
    org: &str,
    module: &str,
    r: &RecordView,
    full: bool,
) -> Value {
    let v = &r.values;
    let image = text(v, "imageUrl").or_else(|| text(v, "coverImageUrl"));
    let mut out = json!({
        "id": r.id,
        "title": text(v, "title"),
        "slug": text(v, "slug"),
        "summary": summary_of(v),
        "image": image,
        "publishDate": text(v, "publishDate"),
        "updatedAt": r.updated_at,
        "tags": tags(v),
        "comingSoon": rules::flag(v, "comingSoon"),
    });
    for key in ["author", "outlet", "mediaContact"] {
        if let Some(value) = text(v, key) {
            out[key] = json!(value);
        }
    }
    for key in ["kind", "audience", "category"] {
        if let Some(value) = text(v, key) {
            out[format!("{key}Label")] = json!(label(records, org, module, key, &value));
            out[key] = json!(value);
        }
    }
    for (name, url, to) in [
        ("ctaLabel", "ctaUrl", "button"),
        ("secondLabel", "secondUrl", "secondButton"),
    ] {
        if let Some(url) = text(v, url) {
            let name = text(v, name).unwrap_or_else(|| "Read more".into());
            out[to] = json!({ "label": name, "url": url });
        }
    }
    if module == "products" {
        let currency = records.currency(org);
        out["price"] = json!(rules::number(v, "price"));
        out["currency"] = json!(currency);
        out["priceText"] = json!(rules::number(v, "price").map(|p| money(p, &currency)));
        out["priceNote"] = json!(text(v, "priceNote"));
        out["features"] = json!(
            text(v, "features")
                .map(|f| rules::lines_of(&f))
                .unwrap_or_default()
        );
    }
    if let Some(extra) = text(v, "customFields") {
        // One per line, as "Client: Acme".
        let fields: Map<String, Value> = extra
            .lines()
            .filter_map(|l| l.split_once(':'))
            .map(|(k, x)| (k.trim().to_owned(), json!(x.trim())))
            .collect();
        out["fields"] = Value::Object(fields);
    }
    if full {
        out["html"] = json!(rules::body_html(&text(v, "body").unwrap_or_default()));
        out["seo"] = json!({
            "title": text(v, "seoTitle").or_else(|| text(v, "title")),
            "description": text(v, "seoDescription").or_else(|| summary_of(v)),
            "image": text(v, "ogImageUrl").or(image),
            "canonical": text(v, "canonicalUrl"),
            "noindex": rules::flag(v, "noindex"),
        });
    }
    out
}

/// What a job page says besides its text, in the order it is read.
fn job_facts(records: &Records, org: &str, v: &Map<String, Value>) -> Vec<(&'static str, String)> {
    let mut out = Vec::new();
    let named = |key: &str| text(v, key).map(|x| label(records, org, "jobs", key, &x));
    let whole = |key: &str| rules::number(v, key).map(|n| format!("{n:.0}"));
    let mut put = |name: &'static str, value: Option<String>| out.extend(value.map(|v| (name, v)));
    put("Department", text(v, "department"));
    put("Location", text(v, "location"));
    put("Type", named("employmentType"));
    put("Work", named("workMode"));
    put(
        "Experience",
        match (whole("experienceMin"), whole("experienceMax")) {
            (Some(a), Some(b)) if a != b => Some(format!("{a} to {b} years")),
            (Some(a), None) => Some(format!("{a} years or more")),
            (Some(a), Some(_)) => Some(format!("{a} years")),
            (None, Some(b)) => Some(format!("Up to {b} years")),
            (None, None) => None,
        },
    );
    put("Education", text(v, "education"));
    put("Openings", whole("openings"));
    if rules::flag(v, "showSalary") {
        let currency = text(v, "salaryCurrency").unwrap_or_else(|| records.currency(org));
        let amount = |key: &str| rules::number(v, key).map(|n| money(n, &currency));
        let range = match (amount("salaryMin"), amount("salaryMax")) {
            (Some(a), Some(b)) if a != b => Some(format!("{a} to {b}")),
            (a, b) => a.or(b),
        };
        let each = text(v, "salaryPeriod").unwrap_or_else(|| "month".into());
        put("Salary", range.map(|r| format!("{r} a {each}")));
    }
    put("Apply by", text(v, "applyBy").map(|d| rules::long_day(&d)));
    out
}

const JOB_PARTS: [(&str, &str); 5] = [
    ("responsibilities", "What you will do"),
    ("requirements", "What we look for"),
    ("niceToHave", "Good to have"),
    ("skills", "Skills"),
    ("benefits", "What you get"),
];

/// A job post in the shape of the other items.
fn job_item(
    records: &Records,
    org: &str,
    r: &RecordView,
    picture: Option<&String>,
    full: bool,
) -> Value {
    let v = &r.values;
    let day: String = r.created_at.chars().take(10).collect();
    let facts = job_facts(records, org, v);
    let by_name: Map<String, Value> = facts
        .iter()
        .map(|(k, x)| ((*k).to_owned(), json!(x)))
        .collect();
    let standing = rules::status_of(v, rules::now_millis());
    let mut out = json!({
        "id": r.id,
        "title": text(v, "title"),
        "slug": text(v, "slug"),
        "summary": text(v, "summary"),
        "image": picture,
        "publishDate": day,
        "updatedAt": r.updated_at,
        "tags": [],
        "comingSoon": false,
        "category": text(v, "department"),
        "categoryLabel": text(v, "department"),
        "fields": by_name,
        "facts": facts,
        "open": standing == rules::JobStatus::Open,
        "job": text(v, "slug"),
        "location": text(v, "location"),
    });
    if full {
        let mut html = rules::body_html(&text(v, "description").unwrap_or_default());
        for (key, title) in JOB_PARTS {
            let lines = text(v, key)
                .map(|t| rules::lines_of(&t))
                .unwrap_or_default();
            if lines.is_empty() {
                continue;
            }
            let _ = write!(html, "<h2>{title}</h2><ul>");
            for l in lines {
                let _ = write!(html, "<li>{}</li>", portal_engine::mail::escape(&l));
            }
            html.push_str("</ul>");
        }
        out["html"] = json!(html);
        out["applyBy"] = json!(text(v, "applyBy"));
        out["employmentType"] = json!(text(v, "employmentType"));
        out["workMode"] = json!(text(v, "workMode"));
        out["seo"] = json!({
            "title": text(v, "seoTitle").or_else(|| text(v, "title")),
            "description": text(v, "seoDescription").or_else(|| text(v, "summary")),
            "image": picture,
            "canonical": null,
            "noindex": false,
        });
    }
    out
}

/// The published records of `module`: solutions, products and videos in their order, everything else newest first.
pub async fn published(
    records: &Records,
    org: &str,
    module: &str,
    mut matching: Map<String, Value>,
) -> ApiResult<Vec<RecordView>> {
    matching.insert("status".into(), json!("published"));
    let mut list = records.all(org, module, &matching).await?;
    if matches!(module, "solutions" | "products" | "videos") {
        let order = |r: &RecordView| rules::number(&r.values, "sortOrder").unwrap_or(f64::MAX);
        list.sort_by(|a, b| order(a).total_cmp(&order(b)));
    } else {
        newest_first(&mut list, |r| r);
    }
    Ok(list)
}

fn newest_first<T>(list: &mut [T], record: impl Fn(&T) -> &RecordView) {
    let date = |r: &RecordView| text(&r.values, "publishDate").unwrap_or_default();
    list.sort_by(|a, b| {
        let (a, b) = (record(a), record(b));
        date(b)
            .cmp(&date(a))
            .then_with(|| b.created_at.cmp(&a.created_at))
    });
}

/// Where a site shows a collection; none when it does not.
pub fn base_of(site: &Map<String, Value>, collection: &str) -> Option<String> {
    let (_, field, default) = rules::COLLECTIONS
        .into_iter()
        .find(|(c, _, _)| *c == collection)?;
    rules::publishes(site, collection)
        .then(|| text(site, field).unwrap_or_else(|| default.to_owned()))
}

/// The items of one collection and what it takes to show them.
pub struct Shelf {
    list: Vec<(RecordView, &'static str)>,
    /// Where the items live on the site; none when no page shows them.
    base: Option<String>,
    pictures: HashMap<String, String>,
}

impl Shelf {
    /// Everything visitors may see of `collection` on `site`: its own entries and what the organization publishes
    /// there. `solutions` works too.
    pub async fn open(
        records: &Records,
        org: &str,
        site: Option<&RecordView>,
        collection: &str,
    ) -> ApiResult<Self> {
        let (module, base) = match collection {
            "blog" => ("posts", None),
            "newsroom" => ("press-releases", None),
            "products" => ("products", None),
            "solutions" => ("solutions", Some(SOLUTIONS.to_owned())),
            _ => ("", None),
        };
        let base = base.or_else(|| site.and_then(|s| base_of(&s.values, collection)));
        let mut pictures = HashMap::new();
        let mut list: Vec<(RecordView, &'static str)> = Vec::new();
        if let Some(site) = site.filter(|_| collection != "solutions") {
            let mut own = Map::new();
            own.insert("site".into(), json!(site.id));
            own.insert("collection".into(), json!(collection));
            let found = published(records, org, "entries", own).await?;
            list.extend(found.into_iter().map(|r| (r, "entries")));
        }
        if collection == "careers" {
            pictures = careers::pictures(records, org).await?;
            let jobs = open_jobs(records, org).await?;
            list.extend(jobs.into_iter().map(|r| (r, "jobs")));
        } else if !module.is_empty() {
            let found = published(records, org, module, Map::new()).await?;
            let mixed = !list.is_empty();
            list.extend(found.into_iter().map(|r| (r, module)));
            if mixed && module != "products" {
                newest_first(&mut list, |(r, _)| r);
            }
        }
        Ok(Self {
            list,
            base,
            pictures,
        })
    }

    fn show(
        &self,
        records: &Records,
        org: &str,
        at: &(RecordView, &'static str),
        full: bool,
    ) -> Value {
        let (r, module) = at;
        let mut out = if *module == "jobs" {
            job_item(records, org, r, self.pictures.get(&r.id), full)
        } else {
            public_item(records, org, module, r, full)
        };
        let slug = text(&r.values, "slug").unwrap_or_default();
        out["module"] = json!(module);
        out["path"] = json!(self.base.as_ref().map(|b| match *module {
            "solutions" => {
                let group = text(&r.values, "category").unwrap_or_default();
                format!("{b}/{group}/{slug}")
            }
            _ => format!("{}/{slug}", b.trim_end_matches('/')),
        }));
        out
    }

    /// Every item, without its text.
    pub fn all(&self, records: &Records, org: &str) -> Vec<Value> {
        self.list
            .iter()
            .map(|x| self.show(records, org, x, false))
            .collect()
    }

    /// One item with everything; the first when `slug` is none.
    pub fn one(&self, records: &Records, org: &str, slug: Option<&str>) -> Option<Value> {
        self.list
            .iter()
            .find(|(r, _)| slug.is_none_or(|s| text(&r.values, "slug").as_deref() == Some(s)))
            .map(|x| self.show(records, org, x, true))
    }
}

/// What search engines read about one item (schema.org), as JSON.
pub async fn structured(records: &Records, org: &str, item: &Value) -> ApiResult<String> {
    let name = mail::org_name(records, org).await?;
    let maker = json!({ "@type": "Organization", "name": name });
    let mut out = match item["module"].as_str().unwrap_or_default() {
        "jobs" => json!({
            "@type": "JobPosting",
            "title": item["title"],
            "description": item["html"],
            "datePosted": item["publishDate"],
            "validThrough": item["applyBy"],
            "employmentType": item["employmentType"].as_str().map(|t| t.replace('-', "_").to_uppercase()),
            "hiringOrganization": maker,
            "jobLocation": {
                "@type": "Place",
                "address": { "@type": "PostalAddress", "addressLocality": item["location"] },
            },
            "jobLocationType": (item["workMode"] == "remote").then_some("TELECOMMUTE"),
        }),
        "products" | "solutions" => json!({
            "@type": "Product",
            "name": item["title"],
            "description": item["summary"],
            "image": item["image"],
            "brand": maker,
            "offers": item["price"].as_f64().map(|p| json!({
                "@type": "Offer", "price": p, "priceCurrency": item["currency"],
            })),
        }),
        _ => json!({
            "@type": "Article",
            "headline": item["title"],
            "description": item["summary"],
            "image": item["image"],
            "datePublished": item["publishDate"],
            "dateModified": item["updatedAt"],
            "author": item["author"].as_str().map(|a| json!({ "@type": "Person", "name": a })),
            "publisher": maker,
        }),
    };
    out["@context"] = json!("https://schema.org");
    if let Some(o) = out.as_object_mut() {
        o.retain(|_, v| !v.is_null());
    }
    Ok(out.to_string())
}
