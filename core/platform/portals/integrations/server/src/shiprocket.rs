//! Shiprocket, a courier aggregator in India: what carriers ask for a parcel, booking one, its label, where it is and
//! calling it back. `shipping.rs` decides what is booked and keeps what came of it; here is only Shiprocket's API.
//!
//! An API user's email and password are exchanged for a token of ten days. A refused sign-in is never tried again by
//! itself: Shiprocket blocks the user after a few.

use crate::http::{Ctx, json_or_error};
use crate::oauth::value_str;
use crate::shipping::{Booking, Rate, Step, Tracking};
use crate::store::Conn;
use mongodb::bson::DateTime;
use reqwest::Method;
use serde_json::{Value, json};

/// Every price is in rupees.
pub const CURRENCY: &str = "INR";

/// One signed-in user. `token` may be an older one; `renewed` says that it was exchanged for a new one.
pub struct Api<'a> {
    ctx: &'a Ctx,
    conn: &'a Conn,
    pub token: String,
    pub renewed: bool,
}

/// What a booked order is called at Shiprocket.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Order {
    pub order: String,
    pub shipment: String,
}

/// The courier a parcel got.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Courier {
    pub awb: String,
    pub name: String,
}

fn int(v: &str) -> Value {
    v.parse::<i64>().map_or_else(|_| json!(v), |n| json!(n))
}

impl<'a> Api<'a> {
    pub fn new(ctx: &'a Ctx, conn: &'a Conn, token: String) -> Self {
        Self {
            ctx,
            conn,
            token,
            renewed: false,
        }
    }

    fn url(&self, path: &str) -> String {
        let host = if self.conn.cfg("environment") == "sandbox" {
            "api-sandbox"
        } else {
            "apiv2"
        };
        self.ctx
            .url(&format!("https://{host}.shiprocket.in/v1/external{path}"))
    }

    pub async fn login(&mut self) -> Result<(), String> {
        let body =
            json!({ "email": self.conn.cfg("email"), "password": self.conn.secret("password") });
        let res = self
            .ctx
            .http
            .post(self.url("/auth/login"))
            .json(&body)
            .send();
        let v = json_or_error(res.await.map_err(|e| e.to_string())?)
            .await
            .map_err(|e| format!("The sign-in was refused: {e}"))?;
        let token = value_str(&v["token"]);
        if token.is_empty() {
            return Err(
                "The sign-in brought no token: use an API user, not your own login.".into(),
            );
        }
        self.token = token;
        self.renewed = true;
        Ok(())
    }

    /// One call, signed in again once when the token ran out: a refused call did nothing.
    async fn call(
        &mut self,
        method: Method,
        path: &str,
        query: &[(&str, String)],
        body: Option<&Value>,
    ) -> Result<Value, String> {
        if self.token.is_empty() {
            self.login().await?;
        }
        loop {
            let mut req = self
                .ctx
                .http
                .request(method.clone(), self.url(path))
                .bearer_auth(&self.token)
                .query(query);
            if let Some(b) = body {
                req = req.json(b);
            }
            let res = req.send().await.map_err(|e| e.to_string())?;
            if res.status().as_u16() == 401 && !self.renewed {
                self.login().await?;
                continue;
            }
            return json_or_error(res).await;
        }
    }

    /// The places parcels are fetched from: `(name, postcode)`.
    pub async fn pickups(&mut self) -> Result<Vec<(String, String)>, String> {
        let v = self
            .call(Method::GET, "/settings/company/pickup", &[], None)
            .await?;
        Ok(v["data"]["shipping_address"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|a| (value_str(&a["pickup_location"]), value_str(&a["pin_code"])))
            .filter(|(name, _)| !name.is_empty())
            .collect())
    }

    /// The place a parcel is fetched from: the one asked for, the connection's, or the account's first.
    pub async fn pickup(&mut self, asked: &str) -> Result<(String, String), String> {
        let wanted = if asked.is_empty() {
            self.conn.cfg("pickup_location")
        } else {
            asked.to_owned()
        };
        let all = self.pickups().await?;
        let found = all
            .iter()
            .find(|(name, _)| wanted.is_empty() || name.eq_ignore_ascii_case(&wanted));
        found.cloned().ok_or_else(|| {
            if wanted.is_empty() {
                "The account has no pickup address: add one at Shiprocket.".to_owned()
            } else {
                format!("Shiprocket has no pickup address called \"{wanted}\".")
            }
        })
    }

    pub async fn rates(&mut self, b: &Booking, from: &str, to: &str) -> Result<Vec<Rate>, String> {
        let p = &b.parcel;
        let query = [
            ("pickup_postcode", from.to_owned()),
            ("delivery_postcode", to.to_owned()),
            ("weight", p.weight.to_string()),
            ("cod", u8::from(b.cod > 0.0).to_string()),
            ("length", p.length.to_string()),
            ("breadth", p.width.to_string()),
            ("height", p.height.to_string()),
            ("declared_value", b.value.to_string()),
        ];
        let v = match self
            .call(Method::GET, "/courier/serviceability/", &query, None)
            .await
        {
            Ok(v) => v,
            // No courier goes there.
            Err(e) if e.starts_with("404 ") => return Ok(Vec::new()),
            Err(e) => return Err(e),
        };
        let best = [
            "recommended_courier_company_id",
            "shiprocket_recommended_courier_id",
        ]
        .iter()
        .map(|k| value_str(&v["data"][*k]))
        .find(|id| !id.is_empty())
        .unwrap_or_default();
        let number = |v: &Value| v.as_f64().or_else(|| value_str(v).parse().ok());
        let mut all: Vec<Rate> = v["data"]["available_courier_companies"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|c| {
                let id = value_str(&c["courier_company_id"]);
                let price = ["rate", "freight_charge", "total_charge"]
                    .iter()
                    .find_map(|k| number(&c[*k]))?;
                Some(Rate {
                    recommended: id == best,
                    courier: id,
                    name: value_str(&c["courier_name"]),
                    price,
                    days: number(&c["estimated_delivery_days"]),
                    cod: c["cod"] == 1 || c["cod"] == true,
                })
            })
            .collect();
        all.sort_by(|a, b| {
            b.recommended
                .cmp(&a.recommended)
                .then(a.price.total_cmp(&b.price))
        });
        Ok(all)
    }

    /// The order a first try may have made although its answer never arrived.
    pub async fn find(&mut self, number: &str) -> Result<Option<Order>, String> {
        let query = [("search", number.to_owned())];
        let v = self.call(Method::GET, "/orders", &query, None).await?;
        Ok(v["data"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|o| value_str(&o["channel_order_id"]) == number)
            .map(|o| {
                let first = match &o["shipments"] {
                    Value::Array(a) => a.first().cloned().unwrap_or_default(),
                    one => one.clone(),
                };
                Order {
                    order: value_str(&o["id"]),
                    shipment: value_str(&first["id"]),
                }
            }))
    }

    pub async fn create(
        &mut self,
        number: &str,
        pickup: &str,
        b: &Booking,
    ) -> Result<Order, String> {
        let digits: String = b.to.phone.chars().filter(char::is_ascii_digit).collect();
        let phone = &digits[digits.len().saturating_sub(10)..];
        let (first, last) = b.to.name.split_once(' ').unwrap_or((&b.to.name, "."));
        let items: Vec<Value> = b
            .items
            .iter()
            .map(|i| {
                json!({ "name": i.name, "sku": i.sku, "units": i.quantity, "selling_price": i.price, "tax": i.tax,
                "hsn": i.hsn })
            })
            .collect();
        let body = json!({
            "order_id": number, "order_date": b.date, "pickup_location": pickup,
            "billing_customer_name": first, "billing_last_name": last, "billing_address": b.to.line1,
            "billing_address_2": b.to.line2, "billing_city": b.to.city, "billing_pincode": b.to.postcode,
            "billing_state": b.to.state, "billing_country": b.to.country, "billing_email": b.to.email,
            "billing_phone": phone, "shipping_is_billing": true, "order_items": items,
            "payment_method": if b.cod > 0.0 { "COD" } else { "Prepaid" },
            "sub_total": if b.cod > 0.0 { b.cod } else { b.value },
            "length": b.parcel.length, "breadth": b.parcel.width, "height": b.parcel.height, "weight": b.parcel.weight,
        });
        let v = self
            .call(Method::POST, "/orders/create/adhoc", &[], Some(&body))
            .await?;
        let made = Order {
            order: value_str(&v["order_id"]),
            shipment: value_str(&v["shipment_id"]),
        };
        if made.order.is_empty() || made.shipment.is_empty() {
            let why = crate::http::provider_message(&v).unwrap_or_else(|| "no order id".into());
            return Err(format!("Shiprocket did not take the order: {why}"));
        }
        Ok(made)
    }

    /// Gives the parcel to a courier: the chosen one, or the one Shiprocket recommends. This is what costs money.
    pub async fn assign(&mut self, shipment: &str, courier: &str) -> Result<Courier, String> {
        let mut body = json!({ "shipment_id": int(shipment) });
        if !courier.is_empty() {
            body["courier_id"] = int(courier);
        }
        let asked = self
            .call(Method::POST, "/courier/assign/awb", &[], Some(&body))
            .await;
        let v = match asked {
            Ok(v) => v,
            // An earlier try may have got one although its answer never arrived.
            Err(e) => return self.assigned(shipment).await.ok_or(e),
        };
        let d = &v["response"]["data"];
        let awb = value_str(&d["awb_code"]);
        if awb.is_empty() || v["awb_assign_status"] == 0 {
            let why = [&d["awb_assign_error"], &v["message"]]
                .into_iter()
                .map(value_str)
                .find(|t| !t.is_empty())
                .unwrap_or_else(|| "no tracking number came back".into());
            let why = format!("No courier took the parcel: {why}");
            return self.assigned(shipment).await.ok_or(why);
        }
        Ok(Courier {
            awb,
            name: value_str(&d["courier_name"]),
        })
    }

    async fn assigned(&mut self, shipment: &str) -> Option<Courier> {
        let path = format!("/shipments/{}", crate::storage::encode(shipment));
        let v = self.call(Method::GET, &path, &[], None).await.ok()?;
        let awb = value_str(&v["data"]["awb"]);
        (!awb.is_empty()).then(|| Courier {
            awb,
            name: value_str(&v["data"]["courier"]),
        })
    }

    /// Asks the courier to fetch the parcel, and says when it comes.
    pub async fn fetch(&mut self, shipment: &str) -> Result<String, String> {
        let body = json!({ "shipment_id": [int(shipment)] });
        let v = self
            .call(Method::POST, "/courier/generate/pickup", &[], Some(&body))
            .await?;
        Ok(value_str(&v["response"]["pickup_scheduled_date"]))
    }

    pub async fn label(&mut self, shipment: &str) -> Result<String, String> {
        let body = json!({ "shipment_id": [int(shipment)] });
        let v = self
            .call(Method::POST, "/courier/generate/label", &[], Some(&body))
            .await?;
        let url = value_str(&v["label_url"]);
        if url.starts_with("https://") {
            return Ok(url);
        }
        // It answers 200 without an address and puts the reason in `response`.
        let why = [&v["response"], &v["message"]]
            .into_iter()
            .filter_map(Value::as_str)
            .find(|t| !t.is_empty())
            .unwrap_or("it gave no reason");
        Err(format!("Shiprocket made no label: {why}"))
    }

    pub async fn cancel(&mut self, order: &str) -> Result<(), String> {
        let body = json!({ "ids": [int(order)] });
        self.call(Method::POST, "/orders/cancel", &[], Some(&body))
            .await
            .map(|_| ())
    }

    /// Answers a delivery that failed: the courier tries again, or brings the parcel back.
    pub async fn undelivered(&mut self, awb: &str, back: bool, words: &str) -> Result<(), String> {
        let path = format!("/ndr/{}/action", crate::storage::encode(awb));
        let action = if back { "return" } else { "re-attempt" };
        let body = json!({ "action": action, "comments": words });
        self.call(Method::POST, &path, &[], Some(&body))
            .await
            .map(|_| ())
    }

    pub async fn track(&mut self, awb: &str, shipment: &str) -> Result<Tracking, String> {
        let path = if awb.is_empty() {
            format!(
                "/courier/track/shipment/{}",
                crate::storage::encode(shipment)
            )
        } else {
            format!("/courier/track/awb/{}", crate::storage::encode(awb))
        };
        let v = self.call(Method::GET, &path, &[], None).await?;
        let t = &v["tracking_data"];
        let steps: Vec<Step> = t["shipment_track_activities"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|a| Step {
                at: local(&value_str(&a["date"])),
                text: [&a["sr-status-label"], &a["activity"], &a["status"]]
                    .into_iter()
                    .map(value_str)
                    .find(|x| !x.is_empty() && x != "NA")
                    .unwrap_or_default(),
                place: value_str(&a["location"]),
            })
            .collect();
        let now = value_str(&t["shipment_track"][0]["current_status"]);
        let text = if now.is_empty() {
            steps.first().map(|s| s.text.clone()).unwrap_or_default()
        } else {
            now
        };
        let eta = [&t["etd"], &t["shipment_track"][0]["edd"]]
            .into_iter()
            .map(value_str)
            .find(|e| !e.is_empty())
            .unwrap_or_default();
        Ok(Tracking {
            status: status(&text),
            text,
            eta: local(&eta),
            steps,
        })
    }
}

/// Shiprocket's times are India's, without saying so: "2026-09-19 14:05:11".
fn local(t: &str) -> String {
    let t = t.trim();
    let whole = match t.len() {
        10 => format!("{t}T00:00:00+05:30"),
        _ => format!("{}+05:30", t.replacen(' ', "T", 1)),
    };
    DateTime::parse_rfc3339_str(whole)
        .ok()
        .and_then(|at| at.try_to_rfc3339_string().ok())
        .unwrap_or_default()
}

/// Where a parcel is, from Shiprocket's many labels; the first rule that fits counts. A label nobody knows changes
/// nothing.
fn status(label: &str) -> Option<&'static str> {
    let s = label.trim().to_uppercase().replace('_', " ");
    let has = |words: &[&str]| words.iter().any(|w| s.contains(w));
    Some(if has(&["RTO DELIVERED"]) {
        "returned"
    } else if s.starts_with("RTO") || has(&["RETURN TO ORIGIN"]) {
        "returning"
    } else if has(&[
        "UNDELIVERED",
        "NDR",
        "DELIVERY FAILED",
        "DELIVERY ATTEMPTED",
    ]) {
        "failed-delivery"
    } else if has(&["LOST", "UNTRACEABLE", "DESTROYED", "DISPOSED"]) {
        "lost"
    } else if has(&["CANCELED", "CANCELLED"]) && !has(&["REQUEST"]) {
        "cancelled"
    } else if has(&["OUT FOR DELIVERY"]) {
        "out-for-delivery"
    } else if has(&["DELIVERED"]) {
        "delivered"
    } else if has(&["PICKED UP"]) {
        "picked-up"
    } else if has(&[
        "IN TRANSIT",
        "SHIPPED",
        "DISPATCHED",
        "REACHED",
        "DELAYED",
        "MISROUTED",
        "IN FLIGHT",
    ]) {
        "in-transit"
    } else if has(&["PICKUP", "MANIFEST", "AWB ASSIGNED"]) {
        "booked"
    } else {
        return None;
    })
}

/// Signs in and looks at the pickup addresses: the one the connection names has to be there.
pub async fn test(ctx: &Ctx, conn: &Conn) -> Result<String, String> {
    let mut api = Api::new(ctx, conn, String::new());
    api.login().await?;
    let (place, postcode) = api.pickup("").await?;
    Ok(format!(
        "Signed in; parcels are fetched at {place} ({postcode})."
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_say_where_a_parcel_is() {
        for (label, want) in [
            ("RTO DELIVERED", Some("returned")),
            ("RTO_IN_TRANSIT", Some("returning")),
            ("Undelivered", Some("failed-delivery")),
            ("Lost", Some("lost")),
            ("Canceled", Some("cancelled")),
            ("CANCELLATION REQUESTED", None),
            ("Out For Delivery", Some("out-for-delivery")),
            ("Delivered", Some("delivered")),
            ("PICKED UP", Some("picked-up")),
            ("Reached At Destination Hub", Some("in-transit")),
            ("PICKUP SCHEDULED", Some("booked")),
            ("AWB ASSIGNED", Some("booked")),
            ("Something new", None),
            ("", None),
        ] {
            assert_eq!(status(label), want, "{label}");
        }
    }

    #[test]
    fn times_are_indias() {
        assert_eq!(local("2026-09-19 14:05:11"), "2026-09-19T08:35:11Z");
        assert_eq!(local("2026-09-19"), "2026-09-18T18:30:00Z");
        assert_eq!(local("soon"), "");
        assert_eq!(local(""), "");
    }
}
