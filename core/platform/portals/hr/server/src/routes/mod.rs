//! The HR desk's API (under /api, behind the engine's write guard). Every route is for the organization's HR
//! people: owners, admins and managers; members get 403 (their own record lives on the Employee portal).

mod desk;
mod leave;
mod payroll;
mod people;

use crate::Hr;
use axum::Router;
use axum::http::HeaderMap;
use axum::routing::{delete, get, post};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::{AppState, limited};
use portal_engine::records::Actor;
use std::sync::Arc;

pub fn router(ext: Arc<Hr>) -> Router<AppState> {
    Router::new()
        .route("/o/{org}/hr/overview", get(desk::overview))
        .route(
            "/o/{org}/hr/settings",
            get(desk::get_settings).put(desk::put_settings),
        )
        .route("/o/{org}/hr/hire", post(people::hire))
        .route("/o/{org}/hr/employees/{id}/profile", get(people::profile))
        .route("/o/{org}/hr/employees/{id}/job", post(people::job))
        .route(
            "/o/{org}/hr/employees/{id}/personal",
            post(people::personal),
        )
        .route("/o/{org}/hr/employees/{id}/bank", post(people::bank))
        .route(
            "/o/{org}/hr/employees/{id}/bank/reveal",
            post(crate::bank::reveal_employee),
        )
        .route(
            "/o/{org}/hr/bank-requests/{id}/reveal",
            post(crate::bank::reveal_request),
        )
        .route("/o/{org}/hr/employees/{id}/exit", post(people::exit))
        .route(
            "/o/{org}/hr/employees/{id}/exit/cancel",
            post(people::cancel_exit),
        )
        .route("/o/{org}/hr/employees/{id}/rehire", post(people::rehire))
        .route(
            "/o/{org}/hr/employees/{id}/compensation",
            post(people::add_compensation),
        )
        .route(
            "/o/{org}/hr/compensation/{id}",
            delete(people::remove_compensation),
        )
        .route("/o/{org}/hr/leave/balances", get(leave::balances))
        .route("/o/{org}/hr/leave/adjustments", post(leave::adjust))
        .route("/o/{org}/hr/leave/{id}/decision", post(leave::decide))
        .route(
            "/o/{org}/hr/bank-requests/{id}/decision",
            post(leave::bank_decision),
        )
        .route(
            "/o/{org}/hr/payroll/runs",
            get(payroll::runs).post(payroll::create_run),
        )
        .route(
            "/o/{org}/hr/payroll/runs/{id}",
            get(payroll::run).delete(payroll::delete_run),
        )
        .route(
            "/o/{org}/hr/payroll/runs/{id}/recompute",
            post(payroll::recompute),
        )
        .route(
            "/o/{org}/hr/payroll/runs/{id}/approve",
            post(payroll::approve),
        )
        .route(
            "/o/{org}/hr/payroll/runs/{id}/return",
            post(payroll::send_back),
        )
        .route(
            "/o/{org}/hr/payroll/runs/{id}/release",
            post(payroll::release),
        )
        .route(
            "/o/{org}/hr/payroll/lines/{id}/adjustments",
            post(payroll::add_adjustment),
        )
        .route(
            "/o/{org}/hr/payroll/lines/{id}/adjustments/{index}",
            delete(payroll::remove_adjustment),
        )
        .route("/o/{org}/hr/payroll/lines/{id}/hold", post(payroll::hold))
        .route(
            "/o/{org}/hr/payroll/lines/{id}/unhold",
            post(payroll::unhold),
        )
        // The sealer for bank account numbers, for the handlers that seal or reveal them.
        .layer(axum::Extension(ext.sealer.clone()))
}

/// The signed-in HR person (owner, admin or manager of the organization), as the actor of what they change.
pub async fn desk_user(state: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<Actor> {
    let (user, access) = state.org(headers, org).await?;
    if limited(&user, &access) {
        return Err(ApiError::forbidden(
            "Only HR (the organization's owners, admins and managers) can use the HR desk.",
        ));
    }
    Ok(Actor::person(&user.email))
}
