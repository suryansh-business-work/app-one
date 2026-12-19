//! Customers who send friends. A friend joins with the code of a customer when the account is new; the customer is
//! rewarded once, when the first order of that friend that is large enough was delivered and paid.

use crate::customers::{self, Detail as Customer};
use crate::money;
use crate::notices::{Letter, page_url, shop_name};
use crate::orders::Detail;
use crate::own::{self, Find, read, rows, whole};
use crate::settings::{Reward, Settings};
use crate::tx::{Save, Stored, Tx};
use crate::util::{Values, int, iso, new_id, opt, random_code, s};
use crate::{activity, credit, in_tx};
use mongodb::bson::{Bson, DateTime, Document, doc};
use portal_engine::error::ApiResult;
use portal_engine::records::{Actor, Records};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub const COLL: &str = "_shop_referrals";
const STATUSES: [&str; 3] = ["joined", "rewarded", "refused"];
const MESSAGE: &str = "I shop at {shop}. Use my code {code} when you sign in: {link}";

/// One friend who came with a code.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Referral {
    #[serde(rename = "_id")]
    id: String,
    org_id: String,
    referrer: String,
    referrer_name: String,
    friend: String,
    friend_name: String,
    /// One of [`STATUSES`].
    status: String,
    /// The order that counted, and what its products cost in minor units.
    order: Option<String>,
    value: i64,
    /// The store credit given, minor units, or the coupon.
    amount: i64,
    coupon: Option<String>,
    /// Why there was no reward.
    why: Option<String>,
    created_at: DateTime,
    done_at: Option<DateTime>,
}

impl Referral {
    fn json(&self) -> Value {
        json!({
            "id": self.id, "referrer": self.referrer, "referrerName": self.referrer_name,
            "friend": self.friend, "friendName": self.friend_name, "status": self.status, "order": self.order,
            "value": money::major(self.value), "amount": money::major(self.amount), "coupon": self.coupon,
            "why": self.why, "createdAt": iso(self.created_at), "doneAt": self.done_at.map(iso),
        })
    }
}

/// Notes who sent a new customer. A code nobody has, one's own code, or an account that already ordered changes
/// nothing: signing in never fails because of it.
pub async fn join(
    tx: &mut Tx<'_>,
    settings: &Settings,
    friend: Stored,
    code: &str,
) -> ApiResult<Stored> {
    let code = code.trim().to_uppercase();
    if !settings.referrals.on || code.is_empty() || code.len() > 20 {
        return Ok(friend);
    }
    let theirs =
        doc! { "orgId": tx.org, "deletedAt": mongodb::bson::Bson::Null, "detail.code": &code };
    let Some(by) = tx
        .find_one(customers::MODULE, theirs)
        .await?
        .map(Stored::new)
    else {
        return Ok(friend);
    };
    let before = doc! { "orgId": tx.org, "friend": friend.id() };
    if by.id() == friend.id()
        || int(friend.values(), "orders") > 0
        || tx.find_one(COLL, before).await?.is_some()
    {
        return Ok(friend);
    }
    let name = |c: &Stored| s(c.values(), "name").to_owned();
    let r = Referral {
        id: new_id(),
        org_id: tx.org.to_owned(),
        referrer: by.id().to_owned(),
        referrer_name: name(&by),
        friend: friend.id().to_owned(),
        friend_name: name(&friend),
        status: "joined".into(),
        order: None,
        value: 0,
        amount: 0,
        coupon: None,
        why: None,
        created_at: DateTime::now(),
        done_at: None,
    };
    tx.insert(COLL, own::write(&r)?).await?;
    Ok(friend)
}

/// Why a customer gets nothing for a friend.
fn refused(by: Option<&Stored>, friend: Option<&Stored>) -> Option<&'static str> {
    let Some(by) = by else {
        return Some("The customer is no longer there");
    };
    let phone = |c: &Stored| -> String {
        let digits = s(c.values(), "phone").chars().filter(char::is_ascii_digit);
        digits.collect()
    };
    let mine = phone(by);
    let same = !mine.is_empty() && friend.is_some_and(|f| phone(f) == mine);
    same.then_some("Both have the same phone number")
}

/// Rewards who sent the customer of this delivered and paid order.
pub async fn reward(
    tx: &mut Tx<'_>,
    values: &Values,
    d: &Detail,
    settings: &Settings,
) -> ApiResult<()> {
    let r = &settings.referrals;
    let worth = d.subtotal - d.discount;
    let Some(friend) = opt(values, "customer").filter(|_| r.on && worth >= r.min_order) else {
        return Ok(());
    };
    let waiting = doc! { "orgId": tx.org, "friend": friend, "status": "joined" };
    let Some(found) = tx.find_one(COLL, waiting.clone()).await? else {
        return Ok(());
    };
    let found: Referral = read(found)?;
    let by = tx.maybe(customers::MODULE, &found.referrer).await?;
    let who = tx.maybe(customers::MODULE, friend).await?;
    let why = refused(by.as_ref(), who.as_ref());
    let coupon = (r.reward == Reward::Coupon && why.is_none()).then(|| r.coupon.clone());
    let amount = if why.is_none() && coupon.is_none() {
        r.amount
    } else {
        0
    };
    let status = if why.is_some() { "refused" } else { "rewarded" };
    let set = doc! {
        "status": status, "why": why, "order": s(values, "number"), "value": worth,
        "amount": amount, "coupon": &coupon, "doneAt": DateTime::now(),
    };
    if !tx.update(COLL, waiting, doc! { "$set": set }).await? {
        return Ok(());
    }
    let Some(by) = by.filter(|_| why.is_none()) else {
        return Ok(());
    };
    let what = if let Some(code) = &coupon {
        format!("Your thank-you is the code {code}. Use it on your next order.")
    } else {
        let why = credit::Why {
            kind: "referral",
            order: opt(values, "number"),
            note: "A friend bought something",
        };
        credit::give(tx, by.id(), amount, &why, credit::until(settings)).await?;
        let shown = money::shown(amount, &tx.records.currency(tx.org));
        format!("Your thank-you is {shown} of store credit. It is already in your account.")
    };
    // A coupon is only told here, so it is always told.
    if coupon.is_none() && !settings.page.emails {
        return Ok(());
    }
    let letter = Letter {
        kind: "referral",
        subject: "A friend you sent bought something".into(),
        name: s(by.values(), "name").to_owned(),
        lines: vec!["Thank you for telling a friend about us.".into(), what],
        button: settings
            .page
            .on
            .then(|| ("Open the shop", page_url(tx.org, ""))),
        ..Letter::default()
    };
    letter.send(tx, settings, s(by.values(), "email")).await
}

/// The customer's own code, made the first time it is needed.
async fn code_of(records: &Records, org: &str, c: &Stored) -> ApiResult<String> {
    if let Some(code) = c.detail::<Customer>()?.code {
        return Ok(code);
    }
    let by = Actor::person(credit::CLOCK);
    in_tx!(records, org, &by, |tx| {
        let c = tx
            .live(customers::MODULE, c.id(), customers::MISSING)
            .await?;
        let mut d: Customer = c.detail()?;
        if let Some(code) = d.code {
            return Ok(code);
        }
        let code = random_code(8);
        d.code = Some(code.clone());
        let values = c.values().clone();
        tx.save(customers::MODULE, &c, &values, Some(&d), Save::Figure)
            .await?;
        Ok(code)
    })
}

/// What a customer sees of it: their code, what to send to friends, and what it brought. Friends are only counted.
pub async fn mine(
    records: &Records,
    org: &str,
    settings: &Settings,
    c: &Stored,
) -> ApiResult<Value> {
    let r = &settings.referrals;
    if !r.on {
        return Ok(Value::Null);
    }
    let code = code_of(records, org, c).await?;
    let link = page_url(org, &format!("?ref={code}"));
    let message = if r.message.is_empty() {
        MESSAGE
    } else {
        &r.message
    };
    let message = message
        .replace("{shop}", &shop_name(records, org, settings).await?)
        .replace("{code}", &code)
        .replace("{link}", &link);
    let sent = doc! { "$match": { "orgId": org, "referrer": c.id() } };
    let by_status = doc! { "$group": { "_id": "$status", "n": { "$sum": 1_i64 }, "amount": { "$sum": "$amount" } } };
    let found = rows(records, COLL, vec![sent, by_status]).await?;
    let rewarded = found.iter().find(|d| d.get_str("_id") == Ok("rewarded"));
    let joined: i64 = found.iter().map(|d| whole(d, "n")).sum();
    // The friend's own welcome, until the first order.
    let came = doc! { "orgId": org, "friend": c.id(), "status": "joined" };
    let came = records
        .db
        .collection::<Document>(COLL)
        .count_documents(came)
        .await?
        > 0;
    let welcome = came && int(c.values(), "orders") == 0 && !r.friend_coupon.is_empty();
    Ok(json!({
        "code": code, "link": link, "message": message,
        "reward": if r.reward == Reward::Credit { money::major(r.amount) } else { Value::Null },
        "minOrder": money::major(r.min_order),
        "joined": joined, "bought": rewarded.map_or(0, |d| whole(d, "n")),
        "earned": money::major(rewarded.map_or(0, |d| whole(d, "amount"))),
        "welcome": welcome.then_some(&r.friend_coupon),
    }))
}

/// Who sent whom, what came of it and who sends the most.
pub async fn report(records: &Records, org: &str, q: &Find) -> ApiResult<Value> {
    let mut filter = doc! { "orgId": org };
    if let Some(status) = q.status(&STATUSES)? {
        filter.insert("status", status);
    }
    if !q.customer.is_empty() {
        filter.insert("referrer", &q.customer);
    }
    q.words(&mut filter, &["referrerName", "friendName", "order"]);
    let newest = doc! { "createdAt": -1, "_id": 1 };
    let (items, total) = q.of::<Referral>(records, COLL, filter, newest).await?;
    let here = doc! { "$match": { "orgId": org } };
    let sums = rows(records, COLL, vec![
        here.clone(),
        doc! { "$group": { "_id": "$status", "n": { "$sum": 1_i64 }, "amount": { "$sum": "$amount" }, "value": { "$sum": "$value" } } },
    ])
    .await?;
    let of = |status: &str, k: &str| {
        let found = sums.iter().find(|d| d.get_str("_id") == Ok(status));
        found.map_or(0, |d| whole(d, k))
    };
    let friends: i64 = sums.iter().map(|d| whole(d, "n")).sum();
    let bought = friends - of("joined", "n");
    let one =
        |status: &str| doc! { "$sum": { "$cond": [{ "$eq": ["$status", status] }, 1_i64, 0_i64] } };
    let top = rows(records, COLL, vec![
        here,
        doc! { "$sort": { "createdAt": -1 } },
        doc! { "$group": {
            "_id": "$referrer", "name": { "$first": "$referrerName" }, "friends": { "$sum": 1_i64 },
            "rewarded": one("rewarded"), "value": { "$sum": "$value" }, "amount": { "$sum": "$amount" },
        } },
        doc! { "$sort": { "friends": -1, "value": -1, "_id": 1 } },
        doc! { "$limit": 10 },
    ])
    .await?;
    let here = doc! { "orgId": org };
    let joined = doc! { "n": { "$sum": 1_i64 } };
    let joined = activity::months(records, COLL, here.clone(), "createdAt", joined).await?;
    let done = doc! { "n": { "$sum": 1_i64 }, "amount": { "$sum": "$amount" } };
    let done = activity::months(records, COLL, here, "doneAt", done).await?;
    let months = joined.iter().zip(&done).map(|((month, j), (_, d))| {
        json!({ "month": month, "joined": whole(j, "n"), "bought": whole(d, "n"), "given": money::major(whole(d, "amount")) })
    });
    let coded =
        doc! { "orgId": org, "deletedAt": Bson::Null, "detail.code": { "$type": "string" } };
    let coded = records
        .coll(customers::MODULE)
        .count_documents(coded)
        .await?;
    let coded = i64::try_from(coded).unwrap_or(i64::MAX);
    let senders = doc! { "$group": { "_id": "$referrer" } };
    let senders = vec![
        doc! { "$match": { "orgId": org } },
        senders,
        doc! { "$count": "n" },
    ];
    let senders = rows(records, COLL, senders).await?;
    let senders = senders.first().map_or(0, |d| whole(d, "n"));
    Ok(json!({
        "months": months.collect::<Vec<_>>(), "codes": coded, "idle": (coded - senders).max(0),
        "waiting": of("joined", "n"), "rewarded": of("rewarded", "n"),
        "items": items.iter().map(Referral::json).collect::<Vec<_>>(), "total": total,
        "friends": friends, "bought": bought, "refused": of("refused", "n"),
        // Percent in hundredths, from whole numbers.
        "conversion": money::major(money::mul_div(bought, 10_000, friends.max(1))),
        "value": money::major(of("rewarded", "value") + of("refused", "value")),
        "given": money::major(of("rewarded", "amount")),
        "top": top.iter().map(|d| json!({
            "customer": d.get_str("_id").unwrap_or_default(), "name": d.get_str("name").unwrap_or_default(),
            "friends": whole(d, "friends"), "rewarded": whole(d, "rewarded"),
            "value": money::major(whole(d, "value")), "amount": money::major(whole(d, "amount")),
        })).collect::<Vec<_>>(),
        "on": Settings::of(records, org).await?.referrals.on,
    }))
}
