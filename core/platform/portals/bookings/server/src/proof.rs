//! Showing that an email address is yours, without an account: a code of six digits by email, then a proof the page
//! keeps for a while. Only hashes are stored, a code can be tried a few times, and an address gets a few codes an hour.

use crate::change;
use crate::cx::{Cx, HOUR, MINUTE, bad, code, now, taken};
use crate::notices::Letter;
use crate::setup::Setup;
use mongodb::bson::{DateTime, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::links::token_hash;
use portal_engine::values::is_email;

pub const COLL: &str = "_proofs";
const TRIES: i32 = 5;
const PER_HOUR: u64 = 5;

fn digits() -> String {
    let bytes = uuid::Uuid::new_v4().into_bytes();
    let n = bytes[..6].iter().fold(0_u64, |n, b| n << 8 | u64::from(*b));
    format!("{:06}", n % 1_000_000)
}

/// Sends a code to `email`. Answers the ticket it belongs to; whether anybody knows the address is not said.
pub async fn ask(cx: Cx<'_>, setup: &Setup, email: &str) -> ApiResult<String> {
    let email = email.trim().to_lowercase();
    if !is_email(&email) {
        return Err(bad(
            "email",
            "Enter an email address like name@example.com.",
        ));
    }
    let at = DateTime::from_millis;
    let recent = doc! { "orgId": cx.org, "email": &email, "at": { "$gt": at(now() - HOUR) } };
    if cx.coll(COLL).count_documents(recent).await? >= PER_HOUR {
        let wait = "We sent you some codes already. Look in your inbox, or try again in an hour.";
        return Err(ApiError::new(
            axum::http::StatusCode::TOO_MANY_REQUESTS,
            wait,
        ));
    }
    let (ticket, secret) = (code(28), digits());
    change!(cx, |tx| {
        let row = doc! {
            "_id": token_hash(&ticket), "orgId": cx.org, "email": &email, "code": token_hash(&format!("{ticket}{secret}")),
            "tries": 0, "at": at(now()), "until": at(now() + 10 * MINUTE),
        };
        tx.add(COLL, row).await?;
        let letter = Letter {
            kind: "code",
            subject: format!("{secret} is your code for {}", setup.name),
            lines: vec![
                format!("Your code is {secret}. It works for 10 minutes."),
                "If you did not ask for it, you can ignore this message.".into(),
            ],
            secret: true,
            ..Letter::default()
        };
        letter.send(tx, setup, &email, "").await
    })?;
    Ok(ticket)
}

/// Trades the ticket and its code for a proof that works for two hours.
pub async fn verify(cx: Cx<'_>, ticket: &str, given: &str) -> ApiResult<String> {
    let id = token_hash(ticket);
    let fresh = doc! { "_id": &id, "orgId": cx.org, "until": { "$gt": DateTime::now() }, "tries": { "$lt": TRIES }, "code": { "$exists": true } };
    // Counted before it is looked at, so many tries at once do not get more of them.
    let row = cx
        .coll(COLL)
        .find_one_and_update(fresh, doc! { "$inc": { "tries": 1 } })
        .await?;
    let Some(row) = row else {
        return Err(taken("This code has run out. Ask for a new one."));
    };
    let digits: String = given.chars().filter(char::is_ascii_digit).collect();
    if row.get_str("code") != Ok(token_hash(&format!("{ticket}{digits}")).as_str()) {
        return Err(bad("code", "This is not the code we sent."));
    }
    let proof = code(28);
    let until = DateTime::from_millis(now() + 2 * HOUR);
    let set =
        doc! { "$set": { "proof": token_hash(&proof), "until": until }, "$unset": { "code": "" } };
    let won = cx
        .coll(COLL)
        .update_one(doc! { "_id": id, "code": { "$exists": true } }, set)
        .await?;
    if won.matched_count == 0 {
        return Err(taken("This code was used already. Ask for a new one."));
    }
    Ok(proof)
}

/// The address a proof stands for.
pub async fn email(cx: Cx<'_>, proof: &str) -> ApiResult<String> {
    let mine =
        doc! { "orgId": cx.org, "proof": token_hash(proof), "until": { "$gt": DateTime::now() } };
    let row = cx.coll(COLL).find_one(mine).await?;
    let email = row.and_then(|r| r.get_str("email").ok().map(str::to_owned));
    email.ok_or_else(|| bad("email", "Confirm your email address first."))
}
