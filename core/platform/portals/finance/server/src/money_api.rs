//! The routes of what Finance looks after between its records (under /api, behind the engine's write guard): order
//! refunds, cancellations, reconciliation, the steps of a payment, release requests, payees and their bank accounts,
//! the figures of the dashboards, and who may only read. Any member may look; a decision needs an owner or admin.

use crate::access::{self, Access};
use crate::metrics::{self, OwnMetric};
use crate::orders::{self, Days, OrderRefund};
use crate::payees::{self, AccountCheck, Cycle};
use crate::payments::{self, PlanQuery};
use crate::reconcile::{self, Explain};
use crate::releases::{self, ApproveAll, NewRelease, Proof};
use crate::report::{self, MailReport};
use crate::routes::{Scenario, manager, member, writer};
use crate::rules::{is_day, today};
use crate::steps::{self, Outcome, Verified};
use crate::{alerts, month, pdf};
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::response::Response;
use axum::routing::{delete, get, post, put};
use axum::{Json, Router};
use portal_engine::error::ApiResult;
use portal_engine::http::AppState;
use serde::Deserialize;
use serde_json::Value;

/// The day it is for the person looking; today on the server when they do not say.
#[derive(Deserialize, Default)]
#[serde(default)]
struct Now {
    today: String,
}

impl Now {
    fn day(self) -> String {
        if is_day(&self.today) {
            self.today
        } else {
            today()
        }
    }
}

type Org = Path<String>;
type OrgId = Path<(String, String)>;
type Answer = ApiResult<Json<Value>>;

/// A route that answers a question about the whole organization.
macro_rules! asks {
    ($run:path) => {
        get(
            |State(s): State<AppState>, h: HeaderMap, Path(org): Org| async move {
                member(&s, &h, &org).await?;
                let answer: Answer = $run(&s.records, &org).await.map(Json);
                answer
            },
        )
    };
}

/// A route that answers a question about one record.
macro_rules! asks_of {
    ($run:path) => {
        get(
            |State(s): State<AppState>, h: HeaderMap, Path((org, id)): OrgId| async move {
                member(&s, &h, &org).await?;
                let answer: Answer = $run(&s.records, &org, &id).await.map(Json);
                answer
            },
        )
    };
}

/// A route that answers for the day it is.
macro_rules! asks_today {
    ($run:path) => {
        get(
            |State(s): State<AppState>, h: HeaderMap, Path(org): Org, Query(q): Query<Now>| async move {
                member(&s, &h, &org).await?;
                let answer: Answer = $run(&s.records, &org, &q.day()).await.map(Json);
                answer
            },
        )
    };
}

/// A route that changes something of the organization, for those `$who` lets through.
macro_rules! does {
    ($method:ident, $who:ident, $body:ty, $run:path) => {
        $method(
            |State(s): State<AppState>, h: HeaderMap, Path(org): Org, Json(b): Json<$body>| async move {
                let by = $who(&s, &h, &org).await?;
                let answer: Answer = $run(&s.records, &org, &by, &b).await.map(Json);
                answer
            },
        )
    };
}

/// A route that changes one record, for those `$who` lets through.
macro_rules! does_to {
    ($who:ident, $body:ty, $run:path) => {
        post(
            |State(s): State<AppState>,
             h: HeaderMap,
             Path((org, id)): OrgId,
             Json(b): Json<$body>| async move {
                let by = $who(&s, &h, &org).await?;
                let answer: Answer = $run(&s.records, &org, &by, &id, &b).await.map(Json);
                answer
            },
        )
    };
}

pub fn router() -> Router<AppState> {
    Router::new()
        .merge(money_in())
        .merge(money_out())
        .merge(figures())
}

fn money_in() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/finance/order-refunds", asks_today!(orders::queue))
        .route(
            "/o/{org}/finance/order-refunds/{id}/refund",
            does_to!(manager, OrderRefund, orders::start),
        )
        .route("/o/{org}/finance/cancellations", get(cancellations))
        .route(
            "/o/{org}/finance/payments/{id}/cancellation-plan",
            get(cancellation_plan),
        )
        .route(
            "/o/{org}/finance/payments/{id}/settle",
            does_to!(manager, Outcome, steps::settle),
        )
        .route(
            "/o/{org}/finance/refunds/{id}",
            asks_of!(payments::refund_detail),
        )
        .route("/o/{org}/finance/reconcile", asks!(reconcile::list))
        .route(
            "/o/{org}/finance/reconcile/explain",
            does!(post, manager, Explain, reconcile::explain),
        )
        .route(
            "/o/{org}/finance/failed-payments/{id}/evidence",
            asks_of!(steps::evidence),
        )
        .route(
            "/o/{org}/finance/failed-payments/{id}/verify",
            does_to!(manager, Verified, steps::verify),
        )
}

fn money_out() -> Router<AppState> {
    Router::new()
        .route(
            "/o/{org}/finance/releases",
            does!(post, writer, NewRelease, releases::create),
        )
        .route("/o/{org}/finance/releases/{id}", asks_of!(releases::page))
        .route(
            "/o/{org}/finance/releases/{id}/approve",
            does_to!(manager, ApproveAll, releases::approve_all),
        )
        .route(
            "/o/{org}/finance/payouts/{id}/evidence",
            does_to!(writer, Proof, releases::prove),
        )
        .route("/o/{org}/finance/payees", asks_today!(payees::list))
        .route(
            "/o/{org}/finance/payees/cycle",
            does!(put, manager, Cycle, payees::set_cycle),
        )
        .route("/o/{org}/finance/bank-checks", asks!(payees::checks))
        .route(
            "/o/{org}/finance/withdrawals/{id}/check",
            does_to!(manager, AccountCheck, payees::check_account),
        )
}

fn figures() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/finance/month", asks_today!(month::compare))
        .route(
            "/o/{org}/finance/metrics",
            asks!(metrics::list).merge(does!(put, manager, OwnMetric, metrics::save)),
        )
        .route("/o/{org}/finance/metrics/{id}", delete(metric_remove))
        .route("/o/{org}/finance/profit/pdf", post(profit_pdf))
        .route(
            "/o/{org}/finance/profit-scenarios/{id}/email",
            does_to!(manager, MailReport, report::mail),
        )
        .route("/o/{org}/finance/alert-rules/{id}/test", post(alert_test))
        .route(
            "/o/{org}/finance/access",
            get(access_list).merge(does!(put, manager, Access, access::set)),
        )
}

async fn cancellations(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(org): Org,
    Query(days): Query<Days>,
) -> Answer {
    member(&s, &h, &org).await?;
    orders::cancellations(&s.records, &org, &days)
        .await
        .map(Json)
}

async fn cancellation_plan(
    State(s): State<AppState>,
    h: HeaderMap,
    Path((org, id)): OrgId,
    Query(q): Query<PlanQuery>,
) -> Answer {
    member(&s, &h, &org).await?;
    payments::cancellation_plan(&s.records, &org, &id, &q)
        .await
        .map(Json)
}

async fn metric_remove(State(s): State<AppState>, h: HeaderMap, Path((org, key)): OrgId) -> Answer {
    let by = manager(&s, &h, &org).await?;
    metrics::remove(&s.records, &org, &by, &key).await.map(Json)
}

async fn profit_pdf(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(org): Org,
    Json(scenario): Json<Scenario>,
) -> ApiResult<Response> {
    member(&s, &h, &org).await?;
    let bytes = report::profit_pdf(&s.records, &org, &scenario).await?;
    Ok(pdf::download(&format!("profit-report-{}", today()), bytes))
}

async fn alert_test(State(s): State<AppState>, h: HeaderMap, Path((org, id)): OrgId) -> Answer {
    let by = manager(&s, &h, &org).await?;
    alerts::test(&s.records, &org, &by, &id).await.map(Json)
}

async fn access_list(State(s): State<AppState>, h: HeaderMap, Path(org): Org) -> Answer {
    let email = member(&s, &h, &org).await?;
    access::list(&s.records, &org, &email).await.map(Json)
}
