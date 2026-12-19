//! Asking HR to pay the salary into another account. The number is sealed for HR; here only its tail is kept.

use crate::Employee;
use crate::notices::{self, Notice};
use crate::rules::{self, BankInput, text};
use crate::store::{self, Me, clash, refuse, status_is};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::RecordView;
use portal_engine::seal;
use serde_json::json;

pub async fn ask(me: &Me<'_>, ext: &Employee, input: &BankInput) -> ApiResult<RecordView> {
    let mut values = rules::check_bank(input).map_err(ApiError::invalid)?;
    let profile = me
        .working("Your employment has ended, so your bank details are read-only")
        .await?;
    let made = me
        .alone("bank", async {
            let waiting = me
                .mine("bank-changes")
                .await?
                .iter()
                .any(|r| status_is(r, "pending"));
            if waiting {
                return Err(clash("You already have a bank change waiting for HR"));
            }
            let number = text(&values, "accountNumber").unwrap_or_default();
            let ifsc = text(&values, "ifsc").unwrap_or_default();
            if rules::same_account(&profile.values, &number, &ifsc) {
                return Err(refuse("This is already your salary account"));
            }
            let employee = text(&profile.values, "email").unwrap_or_else(|| me.email.to_owned());
            // The record, its events and the audit log carry the masked number and one only HR can open.
            let sealed = ext
                .transit
                .seal_text(&number, &seal::bank_transit_place(me.org, &employee))
                .map_err(|e| ApiError::internal(&format!("bank change: {e}")))?;
            values.extend(store::set([
                ("accountNumber", json!(seal::mask(&number))),
                ("accountSealed", json!(sealed)),
                ("employee", json!(employee)),
                ("employeeName", json!(text(&profile.values, "name"))),
                ("status", json!("pending")),
            ]));
            me.records
                .create(me.org, "bank-changes", &values, None, &me.actor())
                .await
        })
        .await?;
    tell_hr(me, &made, "asked to change their salary account", "asked").await?;
    Ok(made)
}

/// Takes back a change HR has not decided yet.
pub async fn withdraw(me: &Me<'_>, id: &str) -> ApiResult<RecordView> {
    let change = me
        .own_record("bank-changes", id, "Bank account change not found")
        .await?;
    if !status_is(&change, "pending") {
        return Err(clash("This change is already closed"));
    }
    let saved = me
        .save(
            "bank-changes",
            &change,
            store::set([("status", json!("withdrawn"))]),
        )
        .await?;
    tell_hr(
        me,
        &saved,
        "withdrew their salary account change. Do not approve it",
        "withdrawn",
    )
    .await?;
    Ok(saved)
}

async fn tell_hr(me: &Me<'_>, change: &RecordView, did: &str, key: &str) -> ApiResult<()> {
    let who = notices::name_of(&change.values, "employeeName", "employee");
    let n = Notice {
        kind: "bank",
        subject: format!("{who}: salary account change {key}"),
        text: format!("{who} {did}."),
        link: notices::link("hr", me.org, "bank-requests"),
    };
    let admins = notices::admins(me.records, me.org, me.email).await?;
    notices::tell_after(me, &format!("bank:{}:{key}", change.id), &admins, &n).await;
    Ok(())
}
