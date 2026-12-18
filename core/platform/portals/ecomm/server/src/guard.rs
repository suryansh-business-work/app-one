//! The rules of the lists people edit directly: categories, brands, tax rates and shipping rates.

use crate::money;
use crate::settings::percent;
use crate::util::{Values, bad_field, conflict, int, managers_only, opt, plural, s, slugify};
use mongodb::bson::{Bson, doc};
use portal_engine::error::ApiResult;
use portal_engine::extension::{Draft, Via, WriteKind};
use portal_engine::records::Records;
use serde_json::{Value, json};

const CATEGORIES: &str = "categories";
/// Category, sub-category, sub-sub-category.
const LEVELS: usize = 3;

pub async fn check(records: &Records, draft: &mut Draft) -> ApiResult<()> {
    match draft.module.as_str() {
        "tax-rates" | "shipping-rates" => {
            only_managers(records, draft).await?;
            if draft.kind == WriteKind::Delete {
                if draft.module == "tax-rates" {
                    unused(records, draft, "taxRate", "This tax rate").await?;
                }
                return Ok(());
            }
            if draft.module == "tax-rates" {
                percent(&draft.values, "rate").map(|_| ())
            } else {
                shipping(&draft.values)
            }
        }
        CATEGORIES | "brands" => {
            let field = if draft.module == CATEGORIES {
                "category"
            } else {
                "brand"
            };
            if draft.kind == WriteKind::Delete {
                let what = format!("This {field}");
                unused(records, draft, field, &what).await?;
                return match draft.module.as_str() {
                    CATEGORIES => no_children(records, draft).await,
                    _ => Ok(()),
                };
            }
            slug(records, draft).await?;
            if draft.module == CATEGORIES {
                parents(records, draft).await?;
            }
            Ok(())
        }
        _ => Ok(()),
    }
}

/// Members sell and send; what the shop charges is for owners and admins.
async fn only_managers(records: &Records, draft: &Draft) -> ApiResult<()> {
    if matches!(draft.via, Via::Mcp | Via::Reaction) {
        return Ok(());
    }
    let who = records.staff().get(&draft.org, &draft.actor).await?;
    if who.is_some_and(|w| w.role == "member") {
        return Err(managers_only("change tax and shipping rates"));
    }
    Ok(())
}

async fn count(records: &Records, module: &str, filter: mongodb::bson::Document) -> ApiResult<i64> {
    let n = records.coll(module).count_documents(filter).await?;
    Ok(i64::try_from(n).unwrap_or(i64::MAX))
}

/// Refuses to delete what products still use.
async fn unused(records: &Records, draft: &Draft, field: &str, what: &str) -> ApiResult<()> {
    let id = draft.current.as_ref().map_or("", |c| c.id.as_str());
    let filter =
        doc! { "orgId": &draft.org, "deletedAt": Bson::Null, format!("values.{field}"): id };
    let n = count(records, "products", filter).await?;
    if n == 0 {
        return Ok(());
    }
    Err(conflict(format!(
        "{what} is used by {}. Change them first.",
        plural(n, "product", "products")
    )))
}

async fn no_children(records: &Records, draft: &Draft) -> ApiResult<()> {
    let id = draft.current.as_ref().map_or("", |c| c.id.as_str());
    let filter = doc! { "orgId": &draft.org, "deletedAt": Bson::Null, "values.parent": id };
    if count(records, CATEGORIES, filter).await? > 0 {
        return Err(conflict(
            "This category has categories inside it. Move or delete them first.",
        ));
    }
    Ok(())
}

/// Gives a web address from the name, or checks the one asked for. Nobody else in the module may have it.
async fn slug(records: &Records, draft: &mut Draft) -> ApiResult<()> {
    let asked = slugify(s(&draft.values, "slug"));
    let base = if asked.is_empty() {
        slugify(s(&draft.values, "name"))
    } else {
        asked.clone()
    };
    let id = draft.current.as_ref().map_or("", |c| c.id.as_str());
    for n in 1..100 {
        let slug = if n == 1 {
            base.clone()
        } else {
            format!("{base}-{n}")
        };
        let filter = doc! { "orgId": &draft.org, "deletedAt": Bson::Null, "values.slug": &slug, "_id": { "$ne": id } };
        if count(records, &draft.module, filter).await? == 0 {
            draft.values.insert("slug".into(), json!(slug));
            return Ok(());
        }
        if !asked.is_empty() {
            break;
        }
    }
    Err(bad_field("slug", "This web address is already used."))
}

/// A category cannot sit inside itself, and there are at most three levels.
async fn parents(records: &Records, draft: &Draft) -> ApiResult<()> {
    let id = draft.current.as_ref().map_or("", |c| c.id.as_str());
    let mut above = 0;
    let mut next = opt(&draft.values, "parent").map(str::to_owned);
    while let Some(parent) = next {
        if parent == id {
            return Err(bad_field("parent", "A category cannot sit inside itself."));
        }
        above += 1;
        if above >= LEVELS {
            return Err(bad_field("parent", "Use at most three levels."));
        }
        next = records
            .get(&draft.org, CATEGORIES, &parent)
            .await?
            .and_then(|p| opt(&p.values, "parent").map(str::to_owned));
    }
    if id.is_empty() || above == 0 {
        return Ok(());
    }
    // What already sits inside this category moves down with it.
    let mut below = 0;
    let mut level = vec![id.to_owned()];
    while !level.is_empty() && below < LEVELS {
        let filter = doc! { "orgId": &draft.org, "deletedAt": Bson::Null, "values.parent": { "$in": &level } };
        let found = records
            .coll(CATEGORIES)
            .distinct("_id", filter)
            .await?
            .into_iter()
            .filter_map(|i| i.as_str().map(str::to_owned))
            .collect::<Vec<_>>();
        below += usize::from(!found.is_empty());
        level = found;
    }
    if above + below >= LEVELS {
        return Err(bad_field("parent", "Use at most three levels."));
    }
    Ok(())
}

fn shipping(v: &Values) -> ApiResult<()> {
    if money::of(v.get("amount")).is_none() && v.get("amount") != Some(&Value::Null) {
        return Err(bad_field("amount", "Enter an amount."));
    }
    let of = |k: &str| money::of(v.get(k));
    if let (Some(from), Some(to)) = (of("minSubtotal"), of("maxSubtotal"))
        && from > to
    {
        return Err(bad_field(
            "maxSubtotal",
            "Must be at least the amount it starts from.",
        ));
    }
    if int(v, "maxWeight") < 0 {
        return Err(bad_field("maxWeight", "Enter whole grams."));
    }
    Ok(())
}
