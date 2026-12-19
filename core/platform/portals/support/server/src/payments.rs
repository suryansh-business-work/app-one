//! The payment a ticket is about. An agent writes its reference on the ticket: a payment's or a refund's from Finance,
//! or an order number from the shop. From then on their events keep its status on the ticket. When the money is back
//! the customer is told and the ticket is resolved.

use crate::SYSTEM;
use crate::routes::{self, field_error, live, number_of, person, save, set_status};
use crate::rules::{self, text};
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::routing::put;
use axum::{Json, Router};
use mongodb::bson::{Bson, doc};
use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::http::AppState;
use portal_engine::records::{RecordView, Records};
use serde::Deserialize;
use serde_json::{Map, Value, json};

/// What Finance and the shop say about money.
pub const EVENTS: [&str; 6] = [
    "finance.payments.created",
    "finance.payments.updated",
    "finance.refunds.created",
    "finance.refunds.updated",
    "ecomm.orders.created",
    "ecomm.orders.updated",
];

/// The references an event is about and the status a ticket shows for it.
fn read(kind: &str, v: &Value) -> Option<(Vec<String>, &'static str)> {
    let is = |k: &str| v[k].as_str().unwrap_or_default();
    let (keys, status): (&[&str], &str) = if kind.starts_with("finance.payments.") {
        (
            &[
                "reference",
                "gatewayPaymentId",
                "gatewayOrderId",
                "bankReference",
            ],
            match is("status") {
                "pending" => "pending",
                "success" => "paid",
                "failed" => "failed",
                "partially-refunded" => "partly-refunded",
                "refunded" => "refunded",
                _ => return None,
            },
        )
    } else if kind.starts_with("finance.refunds.") {
        (
            &["reference", "gatewayRefundId"],
            match is("status") {
                "requested" | "processing" => "refund-processing",
                "refunded" => "refunded",
                "failed" | "dropped" => "refund-failed",
                _ => return None,
            },
        )
    } else {
        (
            &["number", "reference"],
            match is("paymentStatus") {
                "unpaid" => "pending",
                "partly-paid" | "paid" => "paid",
                "partly-refunded" => "partly-refunded",
                "refunded" => "refunded",
                _ => return None,
            },
        )
    };
    let refs: Vec<String> = keys
        .iter()
        .map(|k| is(k).trim().to_lowercase())
        .filter(|r| !r.is_empty())
        .collect();
    (!refs.is_empty()).then_some((refs, status))
}

pub fn label(status: &str) -> &str {
    match status {
        "pending" => "waiting for payment",
        "failed" => "payment failed",
        "refund-processing" => "refund on its way",
        "refund-failed" => "refund failed",
        "partly-refunded" => "partly refunded",
        other => other,
    }
}

/// The organization's tickets about one of `refs` (lower case).
async fn about(records: &Records, org: &str, refs: &[String]) -> ApiResult<Vec<RecordView>> {
    let mut rows = records
        .coll("tickets")
        .find(doc! {
            "orgId": org, "deletedAt": Bson::Null, "values.paymentRef": { "$type": "string" },
            "$expr": { "$in": [{ "$toLower": "$values.paymentRef" }, refs] },
        })
        .limit(50)
        .await?;
    let mut found = Vec::new();
    while rows.advance().await? {
        found.push(RecordView::from_doc(&rows.deserialize_current()?));
    }
    Ok(found)
}

/// Puts what an event says on every ticket about that payment.
pub async fn take(records: &Records, ev: &Envelope) -> ApiResult<()> {
    let Some((refs, status)) = read(&ev.kind, &ev.data["values"]) else {
        return Ok(());
    };
    let org = &ev.org_id;
    for ticket in about(records, org, &refs).await? {
        if text(&ticket.values, "paymentStatus").as_deref() == Some(status) {
            continue;
        }
        let reference = text(&ticket.values, "paymentRef").unwrap_or_default();
        let set = routes::obj(json!({ "paymentStatus": status }));
        let ticket = save(records, org, "tickets", &ticket, set, SYSTEM).await?;
        let line = format!("{reference}: {}.", label(status));
        routes::system_note(records, org, &ticket.id, line, SYSTEM).await?;
        let now = text(&ticket.values, "status").unwrap_or_default();
        if status != "refunded" || rules::is_done(&now) {
            continue;
        }
        let body = format!(
            "The refund for {reference} is done. It can take a few days to show in your account. Your ticket number is {}.",
            number_of(&ticket)
        );
        routes::tell_customer(records, org, &ticket, "Refunded", &body, SYSTEM).await?;
        set_status(records, org, &ticket.id, "resolved", SYSTEM).await?;
    }
    Ok(())
}

/// Says which payment or order a ticket is about; an empty reference takes it off.
pub async fn link(
    records: &Records,
    org: &str,
    id: &str,
    reference: &str,
    by: &str,
) -> ApiResult<RecordView> {
    let ticket = live(records, org, "tickets", id).await?;
    let reference = reference.trim();
    if reference.chars().count() > 120 {
        return Err(field_error("reference", "Use at most 120 characters"));
    }
    let before = text(&ticket.values, "paymentRef").unwrap_or_default();
    if before == reference {
        return Ok(ticket);
    }
    let mut set = Map::new();
    set.insert(
        "paymentRef".into(),
        if reference.is_empty() {
            Value::Null
        } else {
            json!(reference)
        },
    );
    set.insert("paymentStatus".into(), Value::Null);
    let saved = save(records, org, "tickets", &ticket, set, by).await?;
    let line = if reference.is_empty() {
        format!("No longer about payment {before}.")
    } else {
        format!("About payment {reference}.")
    };
    routes::system_note(records, org, id, line, by).await?;
    Ok(saved)
}

#[derive(Deserialize)]
struct LinkInput {
    reference: String,
}

async fn link_route(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(input): Json<LinkInput>,
) -> ApiResult<Json<Value>> {
    let (email, _) = person(&state, &headers, &org).await?;
    let saved = link(&state.records, &org, &id, &input.reference, &email).await?;
    Ok(Json(
        routes::ticket_answer(&state.records, &org, saved).await?,
    ))
}

pub fn router() -> Router<AppState> {
    Router::new().route("/o/{org}/support/tickets/{id}/payment", put(link_route))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn said(kind: &str, v: &Value) -> Option<(String, &'static str)> {
        read(kind, v).map(|(r, s)| (r.join(","), s))
    }

    #[test]
    fn events_say_which_payment_and_how_it_stands() {
        for (status, want) in [
            ("pending", "pending"),
            ("success", "paid"),
            ("failed", "failed"),
            ("partially-refunded", "partly-refunded"),
            ("refunded", "refunded"),
        ] {
            let v = json!({ "reference": "PAY-1", "gatewayPaymentId": "pay_X", "status": status });
            let want = Some(("pay-1,pay_x".into(), want));
            assert_eq!(said("finance.payments.updated", &v), want);
        }
        for (status, want) in [
            ("requested", "refund-processing"),
            ("processing", "refund-processing"),
            ("refunded", "refunded"),
            ("failed", "refund-failed"),
            ("dropped", "refund-failed"),
        ] {
            let v = json!({ "reference": "RF-1", "status": status });
            let want = Some(("rf-1".into(), want));
            assert_eq!(said("finance.refunds.created", &v), want);
        }
        for (status, want) in [
            ("unpaid", "pending"),
            ("partly-paid", "paid"),
            ("paid", "paid"),
            ("partly-refunded", "partly-refunded"),
            ("refunded", "refunded"),
        ] {
            let v = json!({ "number": "1001", "paymentStatus": status });
            let want = Some(("1001".into(), want));
            assert_eq!(said("ecomm.orders.updated", &v), want);
        }
        for kind in EVENTS {
            assert_eq!(said(kind, &json!({ "reference": "A" })), None);
        }
        let blank = json!({ "reference": " ", "status": "success" });
        assert_eq!(said("finance.payments.updated", &blank), None);
    }

    #[test]
    fn every_status_reads_as_words() {
        for s in [
            "pending",
            "paid",
            "failed",
            "refund-processing",
            "refund-failed",
            "partly-refunded",
            "refunded",
        ] {
            assert!(!label(s).contains('-'), "{s}");
        }
    }
}
