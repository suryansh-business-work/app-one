//! Ready-made dashboards to start from, one per part of a business. They are suggestions in terms of other portals'
//! modules and fields: a figure whose portal is not here, calls it otherwise or may not be opened by this person is
//! left out, and so is a dashboard with no figure left.

use crate::dashboards::Widget;
use crate::metrics::{Metric, Viewer, allow};
use portal_engine::records::Records;
use serde_json::{Value, json};

/// `(title, how it is drawn, what it counts)`. The last one is `portal.module measure[:number] [field[=value]]`,
/// `event <name> [split]` or `figure <key>`.
type Line = (&'static str, &'static str, &'static str);

struct Template {
    key: &'static str,
    name: &'static str,
    description: &'static str,
    lines: &'static [Line],
}

const TEMPLATES: &[Template] = &[
    Template {
        key: "sales",
        name: "Sales",
        description: "New leads, where they come from, and deals won and lost.",
        lines: &[
            ("New leads", "line", "crm.leads created"),
            ("Leads by source", "parts", "crm.leads created leadSource"),
            ("Leads by stage reached", "list", "crm.leads reached stage"),
            ("New deals", "number", "crm.deals created"),
            ("Deals won", "number", "crm.deals reached stage=won"),
            ("Deals lost", "number", "crm.deals reached stage=lost"),
            ("Value won", "line", "crm.deals reached:value stage=won"),
            ("Deals by stage reached", "parts", "crm.deals reached stage"),
        ],
    },
    Template {
        key: "outreach",
        name: "Outreach",
        description: "How much work goes into reaching leads and customers: calls, emails and messages.",
        lines: &[
            ("Calls from the CRM", "line", "crm.calls created"),
            ("CRM calls by result", "parts", "crm.calls reached status"),
            ("Calls", "line", "communications.calls created"),
            (
                "Calls by result",
                "parts",
                "communications.calls reached status",
            ),
            (
                "Average call (seconds)",
                "number",
                "communications.calls average:durationSeconds",
            ),
            (
                "Messages by channel",
                "parts",
                "communications.messages created channel",
            ),
            (
                "Broadcasts by channel",
                "list",
                "crm.broadcast-messages created channel",
            ),
            ("New leads", "number", "crm.leads created"),
            (
                "Leads qualified",
                "number",
                "crm.leads reached stage=qualified",
            ),
        ],
    },
    Template {
        key: "messages",
        name: "Messages",
        description: "Email, WhatsApp, SMS and calls: how many went out, arrived, were read and failed, and their cost.",
        lines: &[
            ("Messages", "line", "communications.messages created"),
            (
                "By channel",
                "parts",
                "communications.messages created channel",
            ),
            (
                "What became of them",
                "list",
                "communications.messages reached status",
            ),
            (
                "Failed",
                "line",
                "communications.messages reached status=failed",
            ),
            (
                "By purpose",
                "parts",
                "communications.messages created category",
            ),
            (
                "Cost by purpose",
                "list",
                "communications.messages reached:cost category",
            ),
            ("Calls", "number", "communications.calls created"),
            (
                "Calls by result",
                "list",
                "communications.calls reached status",
            ),
        ],
    },
    Template {
        key: "support",
        name: "Support",
        description: "Tickets in and out, their priority and channel, and how customers rate the help.",
        lines: &[
            ("New tickets", "line", "support.tickets created"),
            (
                "Resolved",
                "line",
                "support.tickets reached status=resolved",
            ),
            ("By priority", "parts", "support.tickets created priority"),
            ("By channel", "parts", "support.tickets created channel"),
            ("By category", "list", "support.tickets created category"),
            ("Average rating", "number", "support.tickets average:rating"),
            ("Chats", "number", "support.chats created"),
        ],
    },
    Template {
        key: "people",
        name: "People",
        description: "Joining, leaving, leave and hiring.",
        lines: &[
            ("New employees", "number", "hr.employees created"),
            (
                "Became active",
                "number",
                "hr.employees reached status=active",
            ),
            ("Left", "number", "hr.employees reached status=exited"),
            (
                "On notice",
                "number",
                "hr.employees reached status=on-notice",
            ),
            ("Leave requests", "line", "hr.leave created"),
            ("Leave by type", "parts", "hr.leave created leaveType"),
            ("New candidates", "line", "hr.candidates created"),
            (
                "Candidates by stage reached",
                "list",
                "hr.candidates reached stage",
            ),
            (
                "Where candidates come from",
                "parts",
                "hr.candidates created sourcedFrom",
            ),
        ],
    },
    Template {
        key: "legal",
        name: "Legal",
        description: "Policies accepted, contracts on their way and complaints.",
        lines: &[
            ("Policies accepted", "line", "legal.acceptances created"),
            (
                "Accepted where",
                "parts",
                "legal.acceptances created surface",
            ),
            (
                "Contracts by status reached",
                "list",
                "legal.contracts reached status",
            ),
            (
                "Contracts signed",
                "number",
                "legal.contracts reached signingStatus=signed",
            ),
            (
                "Value of new contracts",
                "number",
                "legal.contracts created:value",
            ),
            ("Complaints", "line", "legal.grievances created"),
            (
                "Complaints resolved",
                "number",
                "legal.grievances reached status=resolved",
            ),
        ],
    },
    Template {
        key: "website",
        name: "Website",
        description: "Forms sent, job applications, newsletter sign-ups and where each one ended.",
        lines: &[
            ("Forms sent", "line", "website.submissions created"),
            ("By form", "parts", "website.submissions created formType"),
            (
                "Forms by status reached",
                "list",
                "website.submissions reached status",
            ),
            ("Job applications", "line", "website.applications created"),
            (
                "Applications by status reached",
                "list",
                "website.applications reached status",
            ),
            (
                "Newsletter sign-ups",
                "line",
                "website.subscribers reached status=subscribed",
            ),
            (
                "Unsubscribed",
                "number",
                "website.subscribers reached status=unsubscribed",
            ),
            ("Visits", "number", "figure product-sessions"),
        ],
    },
    Template {
        key: "marketing",
        name: "Marketing",
        description: "Campaigns, who they reached, and new tracked links.",
        lines: &[
            ("New campaigns", "number", "marketing.campaigns created"),
            (
                "Campaigns by channel",
                "parts",
                "marketing.campaigns created channel",
            ),
            (
                "Messages by status reached",
                "list",
                "marketing.campaign-recipients reached status",
            ),
            (
                "Delivered",
                "line",
                "marketing.campaign-recipients reached status=delivered",
            ),
            (
                "Failed",
                "line",
                "marketing.campaign-recipients reached status=failed",
            ),
            (
                "New links by channel",
                "parts",
                "marketing.links created channel",
            ),
        ],
    },
    Template {
        key: "money",
        name: "Payments and spending",
        description: "Payments that worked and failed, how people pay, invoices and expenses by category.",
        lines: &[
            (
                "Payments received",
                "line",
                "finance.payments reached:total status=success",
            ),
            (
                "Failed payments",
                "line",
                "finance.payments reached status=failed",
            ),
            (
                "Payments by result",
                "list",
                "finance.payments reached status",
            ),
            (
                "Payments by method",
                "parts",
                "finance.payments created:total method",
            ),
            (
                "Invoices by status reached",
                "list",
                "finance.invoices reached:amount status",
            ),
            (
                "Expenses by category",
                "parts",
                "finance.expenses created:amount category",
            ),
            (
                "Expenses paid",
                "number",
                "finance.expenses reached:amount status=paid",
            ),
        ],
    },
    Template {
        key: "shop",
        name: "Online shop",
        description: "Orders, their value, where they come from and where they stand.",
        lines: &[
            ("Orders", "line", "ecomm.orders created"),
            ("Order value", "line", "ecomm.orders created:total"),
            ("Average order", "number", "ecomm.orders average:total"),
            ("By channel", "parts", "ecomm.orders created channel"),
            (
                "Orders by status reached",
                "list",
                "ecomm.orders reached status",
            ),
            (
                "Cancelled",
                "number",
                "ecomm.orders reached status=cancelled",
            ),
        ],
    },
    Template {
        key: "apps",
        name: "App and website",
        description: "Sign-ups, purchases and problems as your own app and website report them.",
        lines: &[
            ("Active people", "number", "figure product-active-users"),
            ("Sign-ups", "line", "event sign_up"),
            ("Sign-ups by platform", "parts", "event sign_up platform"),
            ("Purchases", "line", "event purchase"),
            ("Crashes by version", "list", "event app_crash appVersion"),
            ("Errors", "number", "figure product-errors"),
        ],
    },
];

/// Reads a line's figure; None for one that is written wrong (a test holds every line to this).
fn parse(text: &str) -> Option<Metric> {
    let words: Vec<&str> = text.split(' ').collect();
    let split =
        |m: Metric, by: Option<&&str>| match by.map(|b| b.split_once('=').unwrap_or((b, ""))) {
            Some((field, value)) => Metric {
                field: field.into(),
                value: value.into(),
                ..m
            },
            None => m,
        };
    match words[..] {
        ["figure", key] => Some(Metric {
            source: "figures".into(),
            figure: key.into(),
            ..Metric::default()
        }),
        ["event", name, ..] if words.len() < 4 => Some(split(
            Metric {
                source: "events".into(),
                event: name.into(),
                ..Metric::default()
            },
            words.get(2),
        )),
        [place, what, ..] if words.len() < 4 => {
            let (portal, module) = place.split_once('.')?;
            let (measure, number) = what.split_once(':').unwrap_or((what, ""));
            let m = Metric {
                source: "records".into(),
                portal: portal.into(),
                module: module.into(),
                measure: measure.into(),
                number: number.into(),
                ..Metric::default()
            };
            Some(split(m, words.get(2)))
        }
        _ => None,
    }
}

fn widgets(t: &Template) -> impl Iterator<Item = Widget> {
    t.lines.iter().enumerate().filter_map(|(i, line)| {
        let (title, chart, what) = *line;
        Some(Widget {
            id: format!("w{}", i + 1),
            title: title.into(),
            chart: chart.into(),
            metric: parse(what)?,
        })
    })
}

/// The dashboards this person can start from, each with the figures they can read.
pub fn for_viewer(records: &Records, viewer: &Viewer) -> Vec<Value> {
    TEMPLATES
        .iter()
        .filter_map(|t| {
            let usable: Vec<Widget> = widgets(t)
                .filter(|w| allow(records, viewer, &w.metric).is_ok())
                .collect();
            // One figure of three says little about a part of the business.
            (usable.len() >= 3).then(|| {
                json!({ "key": t.key, "name": t.name, "description": t.description, "widgets": usable })
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use portal_engine::testing::definition_events;

    /// Every figure of every template is one this repository's portals really have.
    #[test]
    fn templates_name_fields_that_exist() {
        let portals: Vec<(String, Value)> = definition_events()
            .into_iter()
            .map(|e| (e.source.clone(), e.data))
            .collect();
        let find = |list: &Value, key: &str, id: &str| {
            let all = list.as_array().cloned().unwrap_or_default();
            all.into_iter().find(|x| x[key] == id)
        };
        for t in TEMPLATES {
            assert_eq!(widgets(t).count(), t.lines.len(), "{}", t.key);
            for w in widgets(t).filter(|w| w.metric.source == "records") {
                let m = &w.metric;
                let at = format!("{}: {} {}.{}", t.key, w.title, m.portal, m.module);
                let (_, p) = portals.iter().find(|(id, _)| *id == m.portal).expect(&at);
                let module = find(&p["modules"], "id", &m.module).expect(&at);
                for (key, kinds) in [
                    (&m.number, &["number", "currency"][..]),
                    (&m.field, &["select", "boolean"][..]),
                ] {
                    if key.is_empty() {
                        continue;
                    }
                    let f = find(&module["fields"], "key", key).expect(&at);
                    assert!(kinds.contains(&f["type"].as_str().unwrap()), "{at} {key}");
                    assert_ne!(f["private"], true, "{at} {key}");
                    if key == &m.field && !m.value.is_empty() {
                        assert!(find(&f["options"], "value", &m.value).is_some(), "{at}");
                    }
                }
            }
        }
    }

    #[test]
    fn refuses_lines_it_cannot_read() {
        for bad in ["", "figure", "crm created", "crm.leads created a b"] {
            assert!(parse(bad).is_none(), "{bad}");
        }
        let m = parse("crm.deals reached:value stage=won").unwrap();
        assert_eq!(
            (m.number.as_str(), m.field.as_str(), m.value.as_str()),
            ("value", "stage", "won")
        );
    }
}
