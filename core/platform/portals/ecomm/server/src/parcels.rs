//! Parcels a courier fetches. This portal never talks to a courier: it asks with an event
//! (`ecomm.shipping-requests.created`) and the Integrations portal, which has the courier's account, answers with one and
//! sends news until the parcel is delivered.
//!
//! An order has one parcel, kept under the order's own id, so two clicks or two people cannot book it twice. News takes
//! an order only forward: booked is packed, on its way is shipped, delivered is delivered.

pub mod desk;
mod shape;

use crate::in_tx;
use crate::money;
use crate::notices;
use crate::orders::steps::Cancel;
use crate::orders::{Detail, MISSING, MODULE, steps};
use crate::own;
use crate::settings::Settings;
use crate::tx::{self, Save, Stored, Tx};
use crate::util::{Values, conflict, millis, new_id, now_ms, s, yes};
use mongodb::bson::{DateTime, Document, doc};
use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::records::{Actor, Records};
use schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{Value, json};
use shape::{After, Dealt, Parcel, Then, Waiting, chosen, rank, size_of, title};
pub use shape::{Measure, Tell};

pub const COLL: &str = "_shop_parcels";
pub const ANSWERS: &str = "integrations.shipping-answers.created";
pub const NEWS: [&str; 2] = [
    "integrations.shipments.created",
    "integrations.shipments.updated",
];
/// What this portal's own event is called, and how an answer names it.
const ASK: &str = "shipping-requests";
/// Who writes the courier's news on an order.
const COURIER: &str = "courier@ecomm";
/// How long an answer can take. Integrations refuses what waited longer than 15 minutes.
const PATIENCE: i64 = 20 * 60_000;
/// Until the same thing can be asked again.
const SOON: i64 = 2 * 60_000;
const NO_ANSWER: &str =
    "No answer came. Check that Integrations has a courier that works, and try again.";

#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct Book {
    /// The `courier` of one of the prices; left out, the one that is recommended.
    pub courier: Option<String>,
}

/// What can be asked about a parcel that is booked.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Act {
    Label,
    Track,
    Cancel,
    /// Another try for a parcel that could not be delivered.
    Retry,
    /// Nobody is there: it comes back to the shop.
    Return,
}

impl Act {
    /// As Integrations is asked for it.
    fn kind(self) -> &'static str {
        match self {
            Self::Label => "label",
            Self::Track => "track",
            Self::Cancel => "cancel",
            Self::Retry => "retry",
            Self::Return => "return",
        }
    }
}

impl Parcel {
    /// The parcel of an order, or a new one that nobody asked anything about.
    async fn of(tx: &mut Tx<'_>, o: &Stored) -> ApiResult<Self> {
        let filter = doc! { "_id": o.id(), "orgId": tx.org };
        match tx.find_one(COLL, filter).await? {
            Some(d) => own::read(d),
            None => Ok(Self {
                id: o.id().to_owned(),
                org_id: tx.org.to_owned(),
                number: s(o.values(), "number").to_owned(),
                ..Self::default()
            }),
        }
    }

    async fn save(&self, tx: &mut Tx<'_>) -> ApiResult<()> {
        let mut d = own::write(self)?;
        d.insert("updatedAt", DateTime::now());
        let filter = doc! { "_id": &self.id, "orgId": &self.org_id };
        let mut set = d.clone();
        set.remove("_id");
        if tx.update(COLL, filter, doc! { "$set": set }).await? {
            Ok(())
        } else {
            tx.insert(COLL, d).await
        }
    }

    /// With a courier, or just being booked there.
    fn live(&self) -> bool {
        let asked = self.status == "asked" && self.waits(PATIENCE).is_some();
        asked || (1..9).contains(&rank(&self.status))
    }

    /// The parcel may be booked: it is not yet, or no longer.
    fn free(&self) -> ApiResult<()> {
        if self.live() || rank(&self.status) == 9 {
            Err(conflict("This order already has a parcel at the courier."))
        } else {
            Ok(())
        }
    }

    /// Refuses while the courier still thinks about what it was asked last.
    fn answered_last(&self) -> ApiResult<()> {
        if self.waits(SOON).is_some() {
            Err(conflict("The courier has not answered yet. Wait a moment."))
        } else {
            Ok(())
        }
    }

    /// The order waits for the courier to give the parcel back, to be cancelled.
    fn cancelling(&self) -> bool {
        let wanted = matches!(&self.then, Some(t) if matches!(t.after, After::Cancel(_)));
        wanted && self.waits(PATIENCE).is_some()
    }

    /// What follows now that the courier answered, and whether it said yes.
    fn next(&self) -> Option<(Then, bool)> {
        let then = self.then.clone()?;
        let silent = self.waiting.is_none();
        match &then.after {
            After::Cancel(_) if self.status == "cancelled" => Some((then, true)),
            After::Book if silent && self.error.is_empty() => Some((then, true)),
            _ => silent.then_some((then, false)),
        }
    }

    /// Asks Integrations for `kind`, with what it needs.
    async fn ask(&mut self, tx: &mut Tx<'_>, kind: &str, mut with: Value) -> ApiResult<()> {
        for (k, v) in [
            ("status", "queued"),
            ("kind", kind),
            ("order", self.number.as_str()),
        ] {
            with[k] = json!(v);
        }
        let id = new_id();
        self.error.clear();
        tx.ask(ASK, &id, &with).await?;
        self.waiting = Some(Waiting {
            id,
            kind: kind.to_owned(),
            at: now_ms(),
        });
        self.save(tx).await
    }
}

/* ------------------------------ what is sent ------------------------------- */

/// Whether an order can be given to a courier now, or why not.
fn ready(o: &Stored, d: &Detail, settings: &Settings) -> ApiResult<()> {
    let v = o.values();
    let why = if !settings.shipping.on {
        "Turn on booking couriers in the shop settings first."
    } else if d.test {
        "A test order is not sent."
    } else if !["pending", "paid", "packed"].contains(&s(v, "status")) {
        "The order was already sent or cancelled."
    } else if d.due(false) > 0 && !yes(v, "payOnDelivery") {
        "The order is not paid yet."
    } else {
        return Ok(());
    };
    Err(conflict(why))
}

fn first<'a>(a: &'a str, b: &'a str) -> &'a str {
    if a.is_empty() { b } else { a }
}

/// Whom the parcel goes to, or what is missing.
fn receiver(v: &Values, d: &Detail) -> ApiResult<Value> {
    let a = &d.delivery;
    let name = first(&a.name, s(v, "customerName"));
    let phone = first(&a.phone, s(v, "phone"));
    let digits = phone.chars().filter(char::is_ascii_digit).count();
    let code = a.postal_code.trim();
    let missing: Vec<&str> = [
        ("a name", name.is_empty()),
        ("a phone number with at least 10 digits", digits < 10),
        ("the address", a.line1.is_empty()),
        ("the city", a.city.is_empty()),
        ("the state", a.region.is_empty()),
        ("the postal code", !(3..=10).contains(&code.len())),
    ]
    .into_iter()
    .filter(|(_, no)| *no)
    .map(|(what, _)| what)
    .collect();
    if !missing.is_empty() {
        let missing = missing.join(", ");
        return Err(conflict(format!(
            "The courier needs {missing}. Change the customer's details first."
        )));
    }
    Ok(json!({
        "name": name, "phone": phone, "email": s(v, "email"), "line1": a.line1, "line2": a.line2, "city": a.city,
        "state": a.region, "postcode": code, "country": a.country,
    }))
}

/// What the courier collects at the door, minor units.
fn to_collect(o: &Stored, d: &Detail) -> i64 {
    if yes(o.values(), "payOnDelivery") {
        d.due(false)
    } else {
        0
    }
}

/* ------------------------------ what staff do ------------------------------ */

/// Asks the couriers what they want for an order's parcel. The answer comes a moment later.
pub async fn rates(
    records: &Records,
    org: &str,
    id: &str,
    input: &Measure,
    actor: &Actor,
) -> ApiResult<Stored> {
    ask_prices(records, org, id, input, None, actor).await
}

/// [`rates`], and what follows by itself.
async fn ask_prices(
    records: &Records,
    org: &str,
    id: &str,
    input: &Measure,
    after: Option<After>,
    actor: &Actor,
) -> ApiResult<Stored> {
    let settings = Settings::of(records, org).await?;
    let o = tx::read(records, org, MODULE, id, MISSING).await?;
    let usual = size_of(records, org, &o.detail()?, &settings.shipping).await?;
    let size = input.over(usual)?;
    in_tx!(records, org, actor, |tx| {
        let o = tx.live(MODULE, id, MISSING).await?;
        let d: Detail = o.detail()?;
        ready(&o, &d, &settings)?;
        let to = receiver(o.values(), &d)?;
        let mut p = Parcel::of(tx, &o).await?;
        p.free()?;
        (p.rates, p.size, p.version) = (None, size, o.view.version);
        p.then = after.clone().map(|after| Then {
            after,
            by: actor.email.clone(),
        });
        let mut with = size.asked();
        with["toPostcode"] = to["postcode"].clone();
        with["fromPostcode"] = json!(settings.shipping.from);
        with["pickup"] = json!(settings.shipping.pickup);
        with["cod"] = money::major(to_collect(&o, &d));
        with["value"] = money::major(d.total);
        p.ask(tx, "rates", with).await?;
        Ok(o)
    })
}

/// Books the parcel with the size its prices were asked for. Once: until it is cancelled, the order cannot be booked again.
pub async fn book(
    records: &Records,
    org: &str,
    id: &str,
    input: &Book,
    actor: &Actor,
) -> ApiResult<Stored> {
    let settings = Settings::of(records, org).await?;
    let ours = records.currency(org);
    in_tx!(records, org, actor, |tx| {
        let o = tx.live(MODULE, id, MISSING).await?;
        let mut d: Detail = o.detail()?;
        ready(&o, &d, &settings)?;
        let to = receiver(o.values(), &d)?;
        let mut p = Parcel::of(tx, &o).await?;
        p.free()?;
        let Some(prices) = p.prices(o.view.version) else {
            return Err(conflict(
                "Ask for the couriers' prices first. Old ones do not count, or ones from before the order changed.",
            ));
        };
        if !prices.currency.eq_ignore_ascii_case(&ours) {
            return Err(conflict(format!(
                "The courier counts in {}, but the shop sells in {ours}.",
                prices.currency
            )));
        }
        let cod = to_collect(&o, &d);
        let rate = chosen(prices, input.courier.as_deref(), cod > 0)?.clone();
        let items: Vec<Value> = d
            .lines
            .iter()
            .map(|l| {
                json!({
                    "name": l.title(), "sku": l.sku, "hsn": l.tax_code, "quantity": l.quantity,
                    "price": money::major(l.price), "tax": money::major(l.tax_rate),
                })
            })
            .collect();
        let mut with = p.size.asked();
        for (k, v) in [
            ("to", to),
            ("items", json!(items)),
            ("cod", money::major(cod)),
            ("value", money::major(d.total)),
            ("orderDate", json!(o.view.created_at)),
            ("courier", json!(rate.courier)),
            ("pickup", json!(settings.shipping.pickup)),
        ] {
            with[k] = v;
        }
        p.forget("asked");
        p.then = None;
        p.courier.clone_from(&rate.name);
        (p.price, p.currency) = (Some(rate.price), ours.clone());
        p.ask(tx, "book", with).await?;
        // The order is written too: somebody who cancels it in this moment has to look again.
        d.event(tx, "parcel", "Asked a courier", &rate.name);
        tx.save(MODULE, &o, o.values(), Some(&d), Save::Figure)
            .await
    })
}

/// Asks for a new label, where the parcel is, to call it back, or what to do with one that could not be delivered.
pub async fn act(
    records: &Records,
    org: &str,
    id: &str,
    what: Act,
    tell: &Tell,
    actor: &Actor,
) -> ApiResult<Stored> {
    let tell = tell.checked()?;
    let answers = matches!(what, Act::Retry | Act::Return);
    in_tx!(records, org, actor, |tx| {
        let o = tx.live(MODULE, id, MISSING).await?;
        let mut p = Parcel::of(tx, &o).await?;
        match rank(&p.status) {
            0 => return Err(conflict("This order has no parcel at a courier.")),
            9 => return Err(conflict("This parcel has come to its end.")),
            n if n > 1 && what == Act::Cancel => {
                return Err(conflict(
                    "The courier already has the parcel: it cannot be called back here.",
                ));
            }
            _ if answers && p.status != "failed-delivery" => {
                return Err(conflict(
                    "The courier only asks this about a parcel that could not be delivered.",
                ));
            }
            _ => {}
        }
        p.answered_last()?;
        p.then = None;
        if !answers {
            p.ask(tx, what.kind(), json!({})).await?;
            return Ok(o);
        }
        p.dealt = Some(Dealt {
            how: what.kind().to_owned(),
            note: tell.note.clone(),
            by: actor.email.clone(),
            at: now_ms(),
        });
        let with = json!({ "awb": p.awb, "note": tell.note, "date": tell.date });
        p.ask(tx, what.kind(), with).await?;
        let text = if what == Act::Retry {
            "Asked the courier to try again"
        } else {
            "Asked the courier to bring it back"
        };
        said(tx, &o, text, &tell.note).await
    })
}

/// Writes about its parcel on an order's timeline.
async fn said(tx: &mut Tx<'_>, o: &Stored, text: &str, note: &str) -> ApiResult<Stored> {
    let mut d: Detail = o.detail()?;
    d.event(tx, "parcel", text, note);
    tx.save(MODULE, o, o.values(), Some(&d), Save::Figure).await
}

/// Takes a parcel off the list of those that need somebody: the shop did what was to do.
pub async fn settle(
    records: &Records,
    org: &str,
    id: &str,
    tell: &Tell,
    actor: &Actor,
) -> ApiResult<Stored> {
    let tell = tell.checked()?;
    in_tx!(records, org, actor, |tx| {
        let o = tx.live(MODULE, id, MISSING).await?;
        let mut p = Parcel::of(tx, &o).await?;
        if p.status.is_empty() {
            return Err(conflict("This order has no parcel at a courier."));
        }
        p.dealt = Some(Dealt {
            how: "done".into(),
            note: tell.note.clone(),
            by: actor.email.clone(),
            at: now_ms(),
        });
        p.save(tx).await?;
        said(tx, &o, "The parcel was dealt with", &tell.note).await
    })
}

/// Before an order is cancelled: asks the courier to give its parcel back, when one waits for the courier. True when
/// the order has to wait for the answer.
pub async fn call_back(tx: &mut Tx<'_>, o: &Stored, input: &Cancel) -> ApiResult<bool> {
    let mut p = Parcel::of(tx, o).await?;
    if !p.live() {
        if p.then.take().is_some() {
            p.save(tx).await?;
        }
        return Ok(false);
    }
    if p.status == "asked" {
        return Err(conflict(
            "A courier is being booked at this moment. Wait for the answer, then cancel.",
        ));
    }
    if rank(&p.status) > 1 {
        return Err(conflict(
            "The courier already has the parcel. Make a return when it is back.",
        ));
    }
    p.answered_last()?;
    let input = Cancel {
        version: None,
        ..input.clone()
    };
    p.then = Some(Then {
        after: After::Cancel(input),
        by: tx.actor.email.clone(),
    });
    p.ask(tx, Act::Cancel.kind(), json!({})).await?;
    Ok(true)
}

/// Refuses when an order's parcel is with a courier, or is being booked there.
pub async fn none_on_its_way(tx: &mut Tx<'_>, order: &str) -> ApiResult<()> {
    let filter = doc! { "_id": order, "orgId": tx.org };
    let there = match tx.find_one(COLL, filter).await? {
        Some(d) => own::read::<Parcel>(d)?.live(),
        None => false,
    };
    if there {
        let why = "The order has a parcel at the courier. Cancel the parcel first.";
        return Err(conflict(why));
    }
    Ok(())
}

/* ------------------------------- what is heard ----------------------------- */

/// Answers and news from Integrations. Each may come more than once, late or in another order.
pub async fn on_event(records: &Records, ev: &Envelope) -> Result<(), String> {
    let Some(v) = ev.data.get("values").and_then(Value::as_object) else {
        return Ok(());
    };
    let portal = &records.def.id;
    let request = if ev.kind == ANSWERS {
        let source = ev.data.get("source").and_then(Value::as_str);
        let id = source.and_then(|s| s.strip_prefix(&format!("{portal}.{ASK}:")));
        if id.is_none() {
            return Ok(());
        }
        id
    } else if NEWS.contains(&ev.kind.as_str()) && s(v, "portal") == portal {
        None
    } else {
        return Ok(());
    };
    hear(records, ev, request, v).await.map_err(|e| e.message)
}

async fn hear(
    records: &Records,
    ev: &Envelope,
    request: Option<&str>,
    v: &Values,
) -> ApiResult<()> {
    let org = ev.org_id.as_str();
    let settings = Settings::of(records, org).await?;
    let at = millis(&ev.occurred_at).unwrap_or_else(now_ms);
    let by = Actor {
        email: COURIER.into(),
        hops: ev.hops + 1,
    };
    let next: ApiResult<Option<(String, Then)>> = in_tx!(records, org, &by, |tx| {
        let filter = doc! { "orgId": org, "number": s(v, "order") };
        let Some(d) = tx.find_one(COLL, filter).await? else {
            return Ok(None);
        };
        let old: Parcel = own::read(d)?;
        let mut p = old.clone();
        match request {
            Some(id) => p.answered(id, v, at),
            None => p.take(v, at),
        }
        let next = p.next();
        if let Some((then, false)) = &next {
            p.then = None;
            if then.after == After::Book {
                p.turn("failed", now_ms());
            } else {
                stays(tx, &p.id, &p.error, &settings).await?;
            }
        }
        if p != old {
            p.save(tx).await?;
        }
        if p.status != old.status {
            tell(tx, &p, &old, &settings).await?;
        }
        Ok(next.filter(|n| n.1).map(|n| (p.id, n.0)))
    });
    let Some((id, then)) = next? else {
        return Ok(());
    };
    let who = Actor {
        email: then.by,
        hops: ev.hops + 1,
    };
    let done = match &then.after {
        After::Cancel(input) => steps::cancel(records, org, &id, input, &who).await,
        After::Book => book(records, org, &id, &Book::default(), &who).await,
    };
    match done {
        // Heard again later: what follows is still written on the parcel.
        Err(e) if e.status.is_server_error() => Err(e),
        Err(e) => in_tx!(records, org, &by, |tx| {
            let o = tx.live(MODULE, &id, MISSING).await?;
            let mut p = Parcel::of(tx, &o).await?;
            p.then = None;
            p.error.clone_from(&e.message);
            if then.after == After::Book {
                p.turn("failed", now_ms());
            } else {
                stays(tx, &id, &e.message, &settings).await?;
            }
            p.save(tx).await
        }),
        Ok(_) => Ok(()),
    }
}

/// The order somebody wanted to cancel goes on: says why on its timeline, and to the team.
async fn stays(tx: &mut Tx<'_>, id: &str, why: &str, settings: &Settings) -> ApiResult<()> {
    let Some(o) = tx.maybe(MODULE, id).await? else {
        return Ok(());
    };
    let saved = said(tx, &o, "The order could not be cancelled", why).await?;
    let number = s(saved.values(), "number");
    let subject = format!("Order {number} could not be cancelled");
    notices::team(tx, settings, subject, vec![why.to_owned()], &saved).await
}

/// The order's own courier and tracking, as its parcel has them now.
fn track(tx: &Tx<'_>, values: &mut Values, p: &Parcel, old: &Parcel) {
    let gone = rank(&p.status) == 0;
    if gone && (old.awb.is_empty() || s(values, "trackingNumber") != old.awb) {
        return;
    }
    let known = tx.records.choices(tx.org, MODULE, "courier");
    let same = known
        .iter()
        .find(|(_, label)| label.eq_ignore_ascii_case(&p.courier));
    for (k, t) in [
        ("courier", same.map_or("", |(value, _)| value.as_str())),
        ("trackingNumber", p.awb.as_str()),
        ("trackingUrl", p.tracking_url.as_str()),
    ] {
        let t = Some(t).filter(|t| !t.is_empty());
        values.insert(k.into(), json!(t));
    }
}

/// Brings an order up to date with its parcel: its tracking, its status when that is a step forward, and its timeline.
async fn tell(tx: &mut Tx<'_>, p: &Parcel, old: &Parcel, settings: &Settings) -> ApiResult<()> {
    let Some(o) = tx.maybe(MODULE, &p.id).await? else {
        return Ok(());
    };
    let mut d: Detail = o.detail()?;
    let mut values = o.values().clone();
    let status = s(o.values(), "status").to_owned();
    if status != "cancelled" {
        track(tx, &mut values, p, old);
    }
    let to = match p.status.as_str() {
        "booked" => "packed",
        "delivered" => "delivered",
        other if rank(other) > 0 => "shipped",
        _ => "",
    };
    let owed = d.due(false) > 0 && !yes(&values, "payOnDelivery");
    let words = p.words();
    let saved = if steps::ahead(&status, to) && !owed {
        steps::forward(tx, &o, values, to, &words, settings).await?
    } else {
        d.event(tx, "parcel", title(&p.status), &words);
        let how = if &values == o.values() {
            Save::Figure
        } else {
            Save::Change
        };
        tx.save(MODULE, &o, &values, Some(&d), how).await?
    };
    if ["failed-delivery", "returning", "returned", "lost"].contains(&p.status.as_str()) {
        let subject = format!("Parcel of order {}: {}", p.number, title(&p.status));
        notices::team(tx, settings, subject, vec![words], &saved).await?;
    }
    Ok(())
}

/* ------------------------------- what is shown ----------------------------- */

async fn kept(records: &Records, org: &str, order: &str) -> ApiResult<Parcel> {
    let found = records
        .db
        .collection::<Document>(COLL)
        .find_one(doc! { "_id": order, "orgId": org })
        .await?;
    found.map_or_else(|| Ok(Parcel::default()), own::read)
}

/// The parcel as the order's page and the tools show it, with what can be done now.
pub async fn view(
    records: &Records,
    org: &str,
    o: &Stored,
    d: &Detail,
    settings: &Settings,
) -> ApiResult<Value> {
    let p = kept(records, org, o.id()).await?;
    let may = p.free().is_ok() && ready(o, d, settings).is_ok();
    let size = if may && p.version != o.view.version {
        size_of(records, org, d, &settings.shipping).await?
    } else {
        p.size
    };
    let waiting = p.waits(PATIENCE);
    let late = p.waiting.is_some() && waiting.is_none();
    let error = if late { NO_ANSWER } else { p.error.as_str() };
    let status = if late && p.status == "asked" {
        "failed"
    } else {
        p.status.as_str()
    };
    let prices = p.prices(o.view.version).filter(|_| may);
    let on = rank(status);
    let open = (1..9).contains(&on);
    Ok(json!({
        "on": settings.shipping.on, "status": status, "text": p.text, "courier": p.courier, "awb": p.awb,
        "trackingUrl": p.tracking_url, "labelUrl": p.label_url, "pickupAt": p.pickup_at, "eta": p.eta, "price": p.price,
        "currency": p.currency, "steps": p.steps, "error": error, "waiting": waiting, "size": size,
        "collect": money::major(to_collect(o, d)), "prices": prices, "cancelling": p.cancelling(), "dealt": p.dealt,
        "can": {
            "rates": may, "book": prices.is_some_and(|r| !r.rates.is_empty()), "label": open, "track": open,
            "cancel": on == 1, "answer": status == "failed-delivery",
        },
    }))
}

/// What a shopper sees of the parcel, nothing before it is booked; and whether the order may still be cancelled.
pub async fn for_shopper(records: &Records, org: &str, o: &Stored) -> ApiResult<(Value, bool)> {
    let p = kept(records, org, o.id()).await?;
    let cancelling = p.cancelling();
    let shown = if rank(&p.status) == 0 {
        Value::Null
    } else {
        json!({
            "status": p.status, "courier": p.courier, "eta": p.eta, "steps": p.steps, "cancelling": cancelling,
        })
    };
    let called = rank(&p.status) == 1 && p.waits(SOON).is_none();
    let may = match s(o.values(), "status") {
        "pending" | "paid" => called || !p.live(),
        // Booking packs it; what the shop packed itself only the shop cancels.
        "packed" => called,
        _ => false,
    };
    Ok((shown, may && !cancelling))
}
