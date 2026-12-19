//! The rules of the lists people edit directly: categories, brands, filters, shop pages, tax rates, shipping rates,
//! gift card designs and occasions.

use crate::giftcards;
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
                    unused(records, draft, "values.taxRate", "This tax rate").await?;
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
                unused(records, draft, &format!("values.{field}"), &what).await?;
                not_collected(records, draft, field, &what).await?;
                return match draft.module.as_str() {
                    CATEGORIES => no_children(records, draft).await,
                    _ => Ok(()),
                };
            }
            slug(records, draft, "name").await?;
            if draft.module == CATEGORIES {
                parents(records, draft).await?;
            }
            Ok(())
        }
        "filters" if draft.kind == WriteKind::Delete => {
            unused(records, draft, "detail.facets.filter", "This filter").await
        }
        "filters" => {
            let choices = draft.values.get("choices").and_then(Value::as_array);
            let fine = choices.is_some_and(|c| (1..=100).contains(&c.len()));
            if !fine {
                return Err(bad_field("choices", "Add 1 to 100 values."));
            }
            slug(records, draft, "name").await
        }
        giftcards::DESIGNS if draft.kind != WriteKind::Delete => colour(&draft.values),
        "occasions" if draft.kind != WriteKind::Delete => {
            colour(&draft.values)?;
            let (from, until) = (opt(&draft.values, "from"), opt(&draft.values, "until"));
            if from.zip(until).is_some_and(|(from, until)| from > until) {
                return Err(bad_field("until", "Must be on or after the first day."));
            }
            Ok(())
        }
        "pages" if draft.kind != WriteKind::Delete => slug(records, draft, "title").await,
        _ => Ok(()),
    }
}

/// A colour as a page can use it, or none.
fn colour(v: &Values) -> ApiResult<()> {
    let fine = opt(v, "colour").is_none_or(|c| {
        c.len() == 7 && c.starts_with('#') && c[1..].bytes().all(|b| b.is_ascii_hexdigit())
    });
    if fine {
        Ok(())
    } else {
        Err(bad_field("colour", "Write it like #C2410C."))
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
    let filter = doc! { "orgId": &draft.org, "deletedAt": Bson::Null, field: id };
    let n = count(records, "products", filter).await?;
    if n == 0 {
        return Ok(());
    }
    Err(conflict(format!(
        "{what} is used by {}. Change them first.",
        plural(n, "product", "products")
    )))
}

/// Refuses to delete what finds the products of a collection.
async fn not_collected(records: &Records, draft: &Draft, field: &str, what: &str) -> ApiResult<()> {
    let id = draft.current.as_ref().map_or("", |c| c.id.as_str());
    let filter =
        doc! { "orgId": &draft.org, "deletedAt": Bson::Null, format!("values.{field}"): id };
    if count(records, "collections", filter).await? > 0 {
        return Err(conflict(format!(
            "{what} is a rule of a collection. Change the collection first."
        )));
    }
    Ok(())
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

async fn slug(records: &Records, draft: &mut Draft, name: &str) -> ApiResult<()> {
    let id = draft.current.as_ref().map_or("", |c| c.id.as_str());
    free_slug(
        records,
        &draft.org,
        &draft.module,
        id,
        &mut draft.values,
        name,
    )
    .await
}

/// Gives a web address from the `name` field, or checks the one asked for. Nobody else in the module may have it.
pub async fn free_slug(
    records: &Records,
    org: &str,
    module: &str,
    id: &str,
    values: &mut Values,
    name: &str,
) -> ApiResult<()> {
    let asked = slugify(s(values, "slug"));
    let base = if asked.is_empty() {
        Some(slugify(s(values, name)))
            .filter(|n| !n.is_empty())
            .unwrap_or_else(|| module.trim_end_matches('s').to_owned())
    } else {
        asked.clone()
    };
    for n in 1..100 {
        let slug = if n == 1 {
            base.clone()
        } else {
            format!("{base}-{n}")
        };
        let filter = doc! { "orgId": org, "deletedAt": Bson::Null, "values.slug": &slug, "_id": { "$ne": id } };
        if count(records, module, filter).await? == 0 {
            values.insert("slug".into(), json!(slug));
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
