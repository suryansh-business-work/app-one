//! Prices that come by themselves from the Integrations portal.

use super::*;

fn model(id: &str, values: Value) -> Envelope {
    let data = json!({ "id": id, "values": values });
    Envelope::new(
        "integrations.ai-models.updated",
        "integrations",
        ORG,
        "system",
        1,
        data,
    )
}

impl World {
    async fn rate(&self, model: &str) -> Value {
        let (_, v) = self.get(&self.admin, "/models").await;
        let rates = v["rates"].as_array().unwrap().iter();
        let found = rates.clone().find(|r| r["values"]["model"] == model);
        found.cloned().unwrap_or_default()
    }

    /// The portal hears its own record events, as RabbitMQ brings them.
    async fn hears_rate(&self, model: &str) {
        let data = json!({ "id": "r", "values": self.rate(model).await["values"] });
        let ev = Envelope::new("ai.rate-cards.updated", "ai", ORG, "system", 1, data);
        self.h.send(ev).await;
    }
}

#[tokio::test]
async fn takes_prices_from_the_provider_and_prices_old_calls() {
    let w = world_with_events().await;
    let call = json!({ "model": "Claude-Haiku-9", "tokensIn": 1_000_000, "tokensOut": 100_000 });
    let (_, before) = w.post(&w.admin, "/calls", call).await;
    assert_eq!(before["values"]["priced"], false);
    let priced =
        json!({ "model": "claude-haiku-9", "provider": "Anthropic", "priceIn": 1, "priceOut": 5 });
    w.h.send(model("a", priced)).await;
    let rate = w.rate("claude-haiku-9").await;
    assert_eq!(
        (&rate["values"]["priceSource"], &rate["values"]["provider"]),
        (&json!("provider"), &json!("anthropic"))
    );
    w.hears_rate("claude-haiku-9").await;
    let path = format!("/m/usage/{}", before["id"].as_str().unwrap());
    let (_, after) = w.get(&w.admin, &path).await;
    assert_eq!(
        (after["values"]["cost"].as_f64(), &after["values"]["priced"]),
        (Some(1.5), &json!(true))
    );

    // Cheaper now, and a model without a price tells nothing.
    w.h.send(model("a", json!({ "model": "claude-haiku-9", "provider": "Anthropic", "priceIn": 0.8, "priceOut": 4 }))).await;
    assert_eq!(
        w.rate("claude-haiku-9").await["values"]["inputPer1m"].as_f64(),
        Some(0.8)
    );
    w.h.send(model("b", json!({ "model": "mystery", "provider": "Own" })))
        .await;
    assert!(w.rate("mystery").await.is_null());
    w.h.drop().await;
}

#[tokio::test]
async fn a_typed_price_stays_until_somebody_follows_the_provider_again() {
    let w = world_with_events().await;
    w.h.send(model(
        "a",
        json!({ "model": "GPT-4o-mini", "provider": "OpenAI", "priceIn": 0.1, "priceOut": 0.4 }),
    ))
    .await;
    let mut rate = w.rate("gpt-4o-mini").await;
    assert_eq!(
        rate["values"]["inputPer1m"].as_f64(),
        Some(0.15),
        "typed here"
    );
    let (_, spend) = w.get(&w.admin, "/models").await;
    assert_eq!(
        spend["providerPrices"]["gpt-4o-mini"]["input"].as_f64(),
        Some(0.1)
    );

    let follow = format!("/rates/{}/provider", rate["id"].as_str().unwrap());
    assert_eq!(
        w.post(&w.asha, &follow, json!({})).await.0,
        StatusCode::FORBIDDEN
    );
    let (s, now) = w.post(&w.admin, &follow, json!({})).await;
    assert_eq!(
        (s, now["values"]["inputPer1m"].as_f64()),
        (StatusCode::OK, Some(0.1)),
        "{now}"
    );

    // Typing another price makes it one's own again, whatever the form sends as its source.
    rate = w.rate("GPT-4o-mini").await;
    let mut values = rate["values"].clone();
    values["inputPer1m"] = json!(0.2);
    let path = format!("/m/rate-cards/{}", rate["id"].as_str().unwrap());
    let body = json!({ "values": values, "version": rate["version"] });
    let (s, own) = w.call(&w.admin, Method::PUT, &path, Some(body)).await;
    assert_eq!(
        (s, &own["values"]["priceSource"]),
        (StatusCode::OK, &json!("manual")),
        "{own}"
    );

    let other = w
        .seed(
            "rate-cards",
            json!({ "model": "own-1", "inputPer1m": 1, "outputPer1m": 1 }),
        )
        .await;
    let (s, e) = w
        .post(&w.admin, &format!("/rates/{other}/provider"), json!({}))
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(
        e["error"]
            .as_str()
            .unwrap()
            .contains("did not tell a price"),
        "{e}"
    );
    w.h.drop().await;
}
