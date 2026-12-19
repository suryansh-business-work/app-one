//! What models cost, without anybody typing it in. The Integrations portal reads every model with its price from the
//! provider and says so in events; a price it knows becomes a model rate here, unless somebody typed one of their
//! own. Calls logged before their model had a price are priced when it gets one, so totals and limits are right.

use crate::calls::contains;
use crate::desk::{Desk, obj, refuse};
use crate::intake::{BY, provider_key};
use crate::stats::price;
use crate::util::{now_ms, num, num_or0, text, text_or};
use mongodb::bson::{Bson, doc};
use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::extension::{Draft, Via};
use portal_engine::records::{Actor, RecordView, Records};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::collections::HashMap;

/// The last price Integrations told for every model of an organization, also when its rate is typed by hand.
const KNOWN: &str = "_model_prices";
/// Calls priced again after one new price, the newest first.
const AGAIN: i64 = 5_000;
const PROVIDER: &str = "provider";
const MANUAL: &str = "manual";

pub fn bindings() -> [String; 4] {
    [
        "integrations.ai-models.created",
        "integrations.ai-models.updated",
        "ai.rate-cards.created",
        "ai.rate-cards.updated",
    ]
    .map(str::to_owned)
}

/// A price in USD for a million tokens.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Known {
    #[serde(rename = "_id")]
    id: String,
    org: String,
    model: String,
    provider: String,
    input: f64,
    output: f64,
    at: i64,
}

fn known_id(org: &str, model: &str) -> String {
    format!("{org}|{}", model.trim().to_lowercase())
}

fn rate_of(v: &Map<String, Value>) -> Option<(f64, f64)> {
    num(v, "inputPer1m").zip(num(v, "outputPer1m"))
}

/// The rate of a model, however its name is written.
pub async fn card_of(records: &Records, org: &str, model: &str) -> ApiResult<Option<RecordView>> {
    let cards = records.all(org, "rate-cards", &Map::new()).await?;
    let same = |r: &RecordView| text_or(&r.values, "model").eq_ignore_ascii_case(model.trim());
    Ok(cards.into_iter().find(same))
}

fn card(k: &Known) -> Map<String, Value> {
    obj(json!({
        "model": k.model, "provider": provider_key(&k.provider), "inputPer1m": k.input, "outputPer1m": k.output,
        "priceSource": PROVIDER,
    }))
}

/// A model as Integrations knows it: its price becomes the model's rate.
pub async fn told(records: &Records, ev: &Envelope, v: &Map<String, Value>) -> ApiResult<()> {
    let org = &ev.org_id;
    let (Some(model), Some((input, output))) =
        (text(v, "model"), num(v, "priceIn").zip(num(v, "priceOut")))
    else {
        return Ok(());
    };
    let known = Known {
        id: known_id(org, &model),
        org: org.clone(),
        model,
        provider: text_or(v, "provider"),
        input,
        output,
        at: now_ms(),
    };
    records
        .db
        .collection::<Known>(KNOWN)
        .replace_one(doc! { "_id": &known.id }, &known)
        .upsert(true)
        .await?;
    let by = Actor::person(BY);
    let Some(was) = card_of(records, org, &known.model).await? else {
        return match records
            .create(org, "rate-cards", &card(&known), None, &by)
            .await
        {
            // Two connections told the same model at once: the other one wrote it.
            Err(_) if card_of(records, org, &known.model).await?.is_some() => Ok(()),
            done => done.map(|_| ()),
        };
    };
    if text_or(&was.values, "priceSource") != PROVIDER
        || rate_of(&was.values) == Some((input, output))
    {
        return Ok(());
    }
    let mut values = was.values.clone();
    values.extend(card(&known));
    // Somebody typed a price a moment ago: theirs stays.
    records
        .update(org, "rate-cards", &was.id, &values, was.version, &by)
        .await
        .map(|_| ())
}

/// A model got a price, or another one: the calls of it that had none are priced now.
pub async fn price_again(records: &Records, org: &str, v: &Map<String, Value>) -> ApiResult<()> {
    let (Some(model), Some(rate)) = (text(v, "model"), rate_of(v)) else {
        return Ok(());
    };
    let Bson::RegularExpression(mut same) = contains(&model) else {
        return Ok(());
    };
    same.pattern = format!("^{}$", same.pattern);
    let open = doc! { "orgId": org, "deletedAt": Bson::Null, "values.priced": false, "values.model": same };
    let mut rows = records
        .coll("usage")
        .find(open)
        .sort(doc! { "values.at": -1 })
        .limit(AGAIN)
        .await?;
    while rows.advance().await? {
        let call = RecordView::from_doc(&rows.deserialize_current()?);
        let [tokens_in, tokens_out] = ["tokensIn", "tokensOut"].map(|k| num_or0(&call.values, k));
        let (cost, priced) = price(tokens_in, tokens_out, Some(rate));
        let mut values = call.values.clone();
        values.extend(obj(json!({ "cost": cost, "priced": priced })));
        let by = Actor::person(BY);
        records
            .update(org, "usage", &call.id, &values, call.version, &by)
            .await?;
    }
    Ok(())
}

/// A price a person writes is theirs: the provider's price does not replace it any more.
pub fn before_write(draft: &mut Draft) {
    let person = matches!(draft.via, Via::Api | Via::Workflow | Via::Mcp);
    if draft.module != "rate-cards" || !person {
        return;
    }
    let was = draft.current.as_ref().and_then(|c| rate_of(&c.values));
    if was != rate_of(&draft.values) {
        draft.values.insert("priceSource".into(), MANUAL.into());
    }
}

impl Desk {
    /// The provider's prices by model in lower case, for the price list.
    pub async fn provider_prices(&self) -> ApiResult<HashMap<String, Value>> {
        let rows = self
            .store::<Known>(KNOWN)
            .find(doc! { "org": &self.org })
            .await?;
        let known: Vec<Known> = crate::assistant::read(rows).await?;
        Ok(known
            .into_iter()
            .map(|k| {
                (
                    k.model.to_lowercase(),
                    json!({ "input": k.input, "output": k.output }),
                )
            })
            .collect())
    }

    /// Puts the rate of the address back to what the provider asks; from then on it follows the provider again.
    pub async fn follow_provider(&self) -> ApiResult<RecordView> {
        let rate = self.one("rate-cards", "price").await?;
        let id = known_id(&self.org, &text_or(&rate.values, "model"));
        let known = self
            .store::<Known>(KNOWN)
            .find_one(doc! { "_id": id })
            .await?
            .ok_or_else(|| refuse("The provider did not tell a price for this model."))?;
        self.patch("rate-cards", &rate, card(&known)).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_rate_needs_both_prices() {
        assert_eq!(rate_of(&obj(json!({ "inputPer1m": 1.0 }))), None);
        let both = obj(json!({ "inputPer1m": 1.0, "outputPer1m": 2 }));
        assert_eq!(rate_of(&both), Some((1.0, 2.0)));
        assert_eq!(known_id("acme", " GPT-4o "), "acme|gpt-4o");
    }
}
