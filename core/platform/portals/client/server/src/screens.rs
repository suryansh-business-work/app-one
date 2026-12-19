//! Every screen of the client space, as SDUI: `GET /api/o/<org>/client/screens/<route>`. The React portal and the
//! Kotlin app render the same answer, and what a person sees follows their role (the DashApp team gets the forms
//! that change projects, invoices and payments).

use crate::analytics::{self, Insights, Metric};
use crate::fmt::{day, instant, label, number, text, today};
use crate::lists::{invoice_state, payment_tone, project_tone, ticket_tone};
use crate::store::{Viewer, all, live, ref_id, viewer};
use crate::work::{
    ALL_PAYMENT_METHODS, MILESTONE_STATUSES, PAYMENT_METHODS, PAYMENT_STATUSES, PROJECT_STATUSES,
    TICKET_CATEGORIES, TICKET_PRIORITIES, TICKET_STATUSES,
};
use axum::Json;
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use dashapp_sdui::ui::{
    badge, banner, button, card, chart, column, empty, filter, funnel, grid, key_values, kpi, link,
    list, progress, row, search, section, select, submit, tabs, text as txt, text_field, timeline,
};
use dashapp_sdui::{Action, Condition, Node, Screen, check, signal, tone};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::money::money;
use portal_engine::records::{RecordView, Records};
use serde_json::{Value, json};

pub struct Ctx {
    pub org: String,
    pub v: Viewer,
    /// The organization's currency.
    pub cur: String,
    /// Razorpay is set up and switched on (the Tech portal's Payments page).
    pub online: bool,
}

impl Ctx {
    /// "Amount (INR)"
    fn in_currency(&self, label: &str) -> String {
        format!("{label} ({})", self.cur)
    }
    fn api(&self, path: &str) -> String {
        format!("/api/o/{}/client/{path}", self.org)
    }
}

fn all_option(options: &[(&'static str, &'static str)]) -> Vec<(&'static str, &'static str)> {
    let mut o = vec![("", "All")];
    o.extend_from_slice(options);
    o
}

/// A request that clears the form's errors, shows progress and runs `then` when it succeeds.
fn send(method: &str, url: String, body: Value, form: &str, then: Vec<Action>) -> Action {
    Action::request(method, url, Some(body)).with(
        &format!("{form}.busy"),
        Some(&format!("{form}.errors")),
        then,
    )
}

fn form_state(screen: Screen, form: &str, fields: &[(&str, Value)]) -> Screen {
    let s = screen
        .state(&format!("{form}.busy"), false)
        .state(&format!("{form}.errors"), json!({}));
    fields
        .iter()
        .fold(s, |s, (k, v)| s.state(&format!("{form}.{k}"), v.clone()))
}

fn field(form: &str, key: &str, label_text: &str) -> Node {
    text_field(
        &format!("{form}.{key}"),
        label_text,
        &format!("{form}.errors"),
        key,
    )
}

fn date_field(form: &str, key: &str, label_text: &str) -> Node {
    field(form, key, label_text).set("inputType", "date")
}

fn choice(form: &str, key: &str, label_text: &str, options: &[(&str, &str)]) -> Node {
    select(
        &format!("{form}.{key}"),
        label_text,
        options,
        &format!("{form}.errors"),
        key,
    )
}

fn metric_kpi(m: &Metric) -> Node {
    let hint = m.hint();
    kpi(
        m.label,
        m.display.clone(),
        (!hint.is_empty()).then_some(hint),
    )
    .set("tone", m.rating.tone())
}

/// Turns the screen into JSON after checking it; a mistake in a screen is a bug, reported as such.
fn finish(screen: &Screen) -> ApiResult<Json<Value>> {
    let problems = check(screen);
    if problems.is_empty() {
        Ok(Json(screen.json()))
    } else {
        tracing::error!(screen = %screen.id, ?problems, "invalid SDUI screen");
        Err(ApiError::internal(&format!(
            "screen {} is invalid: {}",
            screen.id,
            problems.join("; ")
        )))
    }
}

pub async fn screen(
    State(s): State<AppState>,
    axum::Extension(cl): crate::work::Ext,
    Path((org, route)): Path<(String, String)>,
    headers: HeaderMap,
) -> ApiResult<Json<Value>> {
    let v = viewer(&s, &headers, &org).await?;
    let parts: Vec<&str> = route.trim_matches('/').split('/').collect();
    let online = parts.first() == Some(&"invoice")
        && crate::razorpay::usable(&cl, &s.records.db).await?.is_some();
    let cur = s.records.currency(&org);
    let c = Ctx {
        org,
        v,
        cur,
        online,
    };
    let screen = match parts.as_slice() {
        ["dashboard"] | [""] => dashboard(&s.records, &c).await?,
        ["projects"] => projects(&c),
        ["project", "new"] => new_project(&c)?,
        ["project", id] => project(&s.records, &c, id).await?,
        ["payments"] => payments(&s.records, &c).await?,
        ["invoice", "new"] => new_invoice(&s.records, &c).await?,
        ["invoice", id] => invoice(&s.records, &c, id).await?,
        ["payment", id] => payment(&s.records, &c, id).await?,
        ["support"] => support(&c),
        ["ticket", "new"] => new_ticket(&s.records, &c, None).await?,
        ["ticket", "new", project] => new_ticket(&s.records, &c, Some(project)).await?,
        ["ticket", id] => ticket(&s.records, &c, id).await?,
        ["insights"] => insights(&s.records, &c).await?,
        _ => return Err(ApiError::not_found("This page does not exist.")),
    };
    finish(&screen)
}

// ---------- dashboard ----------

async fn dashboard(r: &Records, c: &Ctx) -> ApiResult<Screen> {
    let projects = all(r, &c.org, "projects", &[]).await?;
    let invoices = all(r, &c.org, "invoices", &[]).await?;
    let tickets = all(r, &c.org, "tickets", &[]).await?;
    let active = projects
        .iter()
        .filter(|p| {
            matches!(
                text(&p.values, "status").as_deref(),
                Some("planning" | "in-progress")
            )
        })
        .count();
    let unpaid: Vec<&RecordView> = invoices
        .iter()
        .filter(|i| {
            matches!(
                text(&i.values, "status").as_deref(),
                Some("issued" | "payment-submitted")
            )
        })
        .collect();
    let outstanding: f64 = unpaid
        .iter()
        .filter_map(|i| number(&i.values, "amount"))
        .sum();
    let overdue: Vec<&&RecordView> = unpaid
        .iter()
        .filter(|i| invoice_state(&i.values).0 == "overdue")
        .collect();
    let overdue_sum: f64 = overdue
        .iter()
        .filter_map(|i| number(&i.values, "amount"))
        .sum();
    let open = tickets
        .iter()
        .filter(|t| {
            matches!(
                text(&t.values, "status").as_deref(),
                Some("open" | "awaiting-client")
            )
        })
        .count();
    let waiting = tickets
        .iter()
        .filter(|t| text(&t.values, "status").as_deref() == Some("awaiting-client"))
        .count();
    let insight = load_insights(r, &c.org).await?;
    let win = insight.sales.iter().find(|m| m.id == "win-rate").cloned();

    let first =
        c.v.name
            .split_whitespace()
            .next()
            .unwrap_or("there")
            .to_owned();
    let mut nodes = vec![
        txt(format!("Welcome back, {first}"), "title"),
        txt(
            "Your projects, payments, support and growth at a glance.",
            "caption",
        ),
    ];
    if !overdue.is_empty() {
        nodes.push(row([
            banner(
                format!(
                    "{} invoice{} overdue: {}.",
                    overdue.len(),
                    if overdue.len() == 1 { " is" } else { "s are" },
                    money(overdue_sum, &c.cur)
                ),
                tone::WARNING,
            )
            .set("grow", true),
            button("Review", "secondary", vec![Action::navigate("payments")]),
        ]));
    }
    if waiting > 0 {
        nodes.push(banner(
            format!(
                "The team is waiting for your reply on {waiting} ticket{}.",
                if waiting == 1 { "" } else { "s" }
            ),
            tone::INFO,
        ));
    }
    let mut kpis = vec![
        kpi(
            "Active projects",
            active.to_string(),
            Some(format!("{} in total", projects.len())),
        )
        .on("onClick", vec![Action::navigate("projects")]),
        kpi(
            "Outstanding",
            money(outstanding, &c.cur),
            Some(format!(
                "{} unpaid invoice{}",
                unpaid.len(),
                if unpaid.len() == 1 { "" } else { "s" }
            )),
        )
        .set(
            "tone",
            if overdue.is_empty() {
                tone::NEUTRAL
            } else {
                tone::WARNING
            },
        )
        .on("onClick", vec![Action::navigate("payments")]),
        kpi(
            "Open tickets",
            open.to_string(),
            Some(if waiting > 0 {
                format!("{waiting} waiting for you")
            } else {
                "With the team".into()
            }),
        )
        .on("onClick", vec![Action::navigate("support")]),
    ];
    if let Some(w) = win {
        kpis.push(metric_kpi(&w).on("onClick", vec![Action::navigate("insights")]));
    }
    nodes.push(grid(200, kpis));
    nodes.push(
        section(
            "Projects",
            [list(
                "dash-projects",
                &c.api("lists/projects"),
                json!({ "status": "in-progress" }),
                "No project is in progress right now.",
                &["project.*"],
            )
            .set("pageSize", 5)],
        )
        .set(
            "actions",
            vec![link("All projects", vec![Action::navigate("projects")])],
        ),
    );
    nodes.push(
        section(
            "Recent tickets",
            [list(
                "dash-tickets",
                &c.api("lists/tickets"),
                json!({}),
                "No tickets yet. Need help? Open one from Support.",
                &["ticket.*"],
            )
            .set("pageSize", 5)],
        )
        .set(
            "actions",
            vec![link("Support", vec![Action::navigate("support")])],
        ),
    );
    Ok(Screen::new("dashboard", "Dashboard", column(nodes))
        .on("invoice.*", vec![Action::Reload])
        .on("insights.changed", vec![Action::Reload]))
}

// ---------- projects ----------

fn projects(c: &Ctx) -> Screen {
    let mut actions = Vec::new();
    if c.v.staff {
        actions.push(button(
            "New project",
            "primary",
            vec![Action::navigate("project/new")],
        ));
    }
    let lst = list(
        "projects",
        &c.api("lists/projects"),
        json!({ "q": signal("projects.q"), "status": signal("projects.status") }),
        "No projects yet. The team adds them here as work starts.",
        &["project.*"],
    )
    .set("search", search("projects.q", "Search projects"))
    .set(
        "filters",
        vec![filter(
            "projects.status",
            "Status",
            &all_option(&PROJECT_STATUSES),
        )],
    );
    Screen::new(
        "projects",
        "Projects",
        column([
            txt("Projects", "title"),
            section("All projects", [lst]).set("actions", actions),
        ]),
    )
    .state("projects.q", "")
    .state("projects.status", "")
}

fn new_project(c: &Ctx) -> ApiResult<Screen> {
    c.v.require_staff()?;
    let f = "project";
    let body = json!({
        "name": signal("project.name"), "summary": signal("project.summary"), "status": signal("project.status"),
        "startDate": signal("project.startDate"), "dueDate": signal("project.dueDate"),
        "manager": signal("project.manager"), "budget": signal("project.budget"),
    });
    let root = column([
        link("← Projects", vec![Action::navigate("projects")]),
        txt("New project", "title"),
        card(
            None,
            [
                field(f, "name", "Name"),
                field(f, "summary", "Summary").set("multiline", true),
                choice(f, "status", "Status", &PROJECT_STATUSES),
                row([
                    date_field(f, "startDate", "Start"),
                    date_field(f, "dueDate", "Due"),
                ])
                .set("wrap", true),
                row([
                    field(f, "manager", "Project manager"),
                    field(f, "budget", &c.in_currency("Budget")).set("inputType", "number"),
                ])
                .set("wrap", true),
                submit(
                    "Create project",
                    "project.busy",
                    Some(Condition::not_empty("project.name")),
                    vec![send(
                        "POST",
                        c.api("projects"),
                        body,
                        f,
                        vec![
                            Action::toast("Project created", tone::SUCCESS),
                            Action::navigate("$event.route"),
                        ],
                    )],
                ),
            ],
        ),
    ]);
    Ok(form_state(
        Screen::new("project-new", "New project", root),
        f,
        &[
            ("name", json!("")),
            ("summary", json!("")),
            ("status", json!("planning")),
            ("startDate", json!(today().to_string())),
            ("dueDate", json!("")),
            ("manager", json!(c.v.name)),
            ("budget", json!("")),
        ],
    ))
}

async fn project(r: &Records, c: &Ctx, id: &str) -> ApiResult<Screen> {
    let p = live(r, &c.org, "projects", id).await?;
    let v = &p.values;
    let status = text(v, "status").unwrap_or_default();
    let pr = number(v, "progress").unwrap_or(0.0);
    let milestones = all(r, &c.org, "milestones", &[("project", json!(id))]).await?;
    let mut items: Vec<(Option<String>, Value)> = milestones
        .iter()
        .map(|m| {
            let st = text(&m.values, "status").unwrap_or_default();
            let due = text(&m.values, "dueDate");
            let mut sub = label(&MILESTONE_STATUSES, &st).to_owned();
            if let Some(d) = &due {
                sub.push_str(&format!(" · due {}", day(d)));
            }
            let mut item = json!({
                "title": text(&m.values, "title").unwrap_or_default(),
                "subtitle": sub,
                "done": st == "done",
                "tone": match st.as_str() { "done" => tone::SUCCESS, "in-progress" => tone::INFO, _ => tone::NEUTRAL },
            });
            if c.v.staff && st != "done" {
                item["actionLabel"] = json!("Mark done");
                item["onClick"] = json!([Action::request("POST", c.api(&format!("milestones/{}/status", m.id)), Some(json!({ "status": "done" })))]);
            }
            (due, item)
        })
        .collect();
    items.sort_by(|a, b| a.0.cmp(&b.0));
    let mut details = vec![
        (
            "Status".to_owned(),
            label(&PROJECT_STATUSES, &status).to_owned(),
        ),
        ("Progress".to_owned(), format!("{pr:.0}%")),
    ];
    for (key, name) in [("startDate", "Start"), ("dueDate", "Due")] {
        if let Some(d) = text(v, key) {
            details.push((name.into(), day(&d)));
        }
    }
    if let Some(m) = text(v, "manager") {
        details.push(("Project manager".into(), m));
    }
    if let Some(b) = number(v, "budget") {
        details.push(("Budget".into(), money(b, &c.cur)));
    }

    let mut milestones_panel = vec![if items.is_empty() {
        empty(
            "No milestones yet",
            "The team lists the project's steps here.",
        )
    } else {
        timeline(items.into_iter().map(|(_, i)| i))
    }];
    let mut updates_panel = vec![list(
        "updates",
        &c.api("lists/updates"),
        json!({ "project": id }),
        "No updates posted yet.",
        &["project.updated"],
    )];
    let mut screen = Screen::new(
        &format!("project-{id}"),
        &text(v, "name").unwrap_or_default(),
        column([]),
    )
    .state("tab", "milestones")
    .on("project.updated", vec![Action::Reload]);
    if c.v.staff {
        milestones_panel.push(card(
            Some("Add a milestone"),
            [
                row([
                    field("ms", "title", "Title").set("grow", true),
                    date_field("ms", "dueDate", "Due"),
                ])
                .set("wrap", true),
                submit(
                    "Add milestone",
                    "ms.busy",
                    Some(Condition::not_empty("ms.title")),
                    vec![send(
                        "POST",
                        c.api(&format!("projects/{id}/milestones")),
                        json!({ "title": signal("ms.title"), "dueDate": signal("ms.dueDate") }),
                        "ms",
                        vec![
                            Action::set("ms.title", ""),
                            Action::set("ms.dueDate", ""),
                            Action::toast("Milestone added", tone::SUCCESS),
                        ],
                    )],
                ),
            ],
        ));
        updates_panel.insert(
            0,
            card(
                Some("Post an update"),
                [
                    field("upd", "title", "Title"),
                    field("upd", "body", "What happened").set("multiline", true),
                    submit(
                        "Post update",
                        "upd.busy",
                        Some(Condition::all(vec![
                            Condition::not_empty("upd.title"),
                            Condition::not_empty("upd.body"),
                        ])),
                        vec![send(
                            "POST",
                            c.api(&format!("projects/{id}/updates")),
                            json!({ "title": signal("upd.title"), "body": signal("upd.body") }),
                            "upd",
                            vec![
                                Action::set("upd.title", ""),
                                Action::set("upd.body", ""),
                                Action::toast("Update posted", tone::SUCCESS),
                            ],
                        )],
                    ),
                ],
            ),
        );
        screen = form_state(
            screen,
            "ms",
            &[("title", json!("")), ("dueDate", json!(""))],
        );
        screen = form_state(screen, "upd", &[("title", json!("")), ("body", json!(""))]);
        screen = form_state(
            screen,
            "proj",
            &[
                ("status", json!(status)),
                ("progress", json!(format!("{pr:.0}"))),
            ],
        );
    }
    let mut nodes = vec![
        link("← Projects", vec![Action::navigate("projects")]),
        row([
            txt(text(v, "name").unwrap_or_default(), "title"),
            badge(label(&PROJECT_STATUSES, &status), project_tone(&status)),
        ]),
        progress(pr / 100.0, Some(format!("{pr:.0}% complete"))),
    ];
    if let Some(sum) = text(v, "summary") {
        nodes.push(txt(sum, "body"));
    }
    nodes.push(key_values(details));
    if c.v.staff {
        nodes.push(card(Some("Status and progress"), [
            row([choice("proj", "status", "Status", &PROJECT_STATUSES), field("proj", "progress", "Progress %").set("inputType", "number")]).set("wrap", true),
            submit("Save", "proj.busy", None, vec![send(
                "POST",
                c.api(&format!("projects/{id}")),
                json!({ "status": signal("proj.status"), "progress": signal("proj.progress") }),
                "proj",
                vec![Action::toast("Project saved", tone::SUCCESS)],
            )]),
        ]));
    }
    nodes.push(tabs(
        "tab",
        &[
            ("milestones", "Milestones"),
            ("updates", "Updates"),
            ("invoices", "Invoices"),
            ("tickets", "Tickets"),
        ],
    ));
    nodes.push(column(milestones_panel).visible_when(Condition::eq("tab", "milestones")));
    nodes.push(column(updates_panel).visible_when(Condition::eq("tab", "updates")));
    nodes.push(
        column([list(
            "project-invoices",
            &c.api("lists/invoices"),
            json!({ "project": id }),
            "No invoices for this project.",
            &["invoice.*"],
        )])
        .visible_when(Condition::eq("tab", "invoices")),
    );
    nodes.push(
        column([
            list(
                "project-tickets",
                &c.api("lists/tickets"),
                json!({ "project": id }),
                "No tickets about this project.",
                &["ticket.*"],
            ),
            button(
                "Ask about this project",
                "secondary",
                vec![Action::navigate(format!("ticket/new/{id}"))],
            ),
        ])
        .visible_when(Condition::eq("tab", "tickets")),
    );
    screen.root = column(nodes);
    Ok(screen)
}

// ---------- payments ----------

async fn payments(r: &Records, c: &Ctx) -> ApiResult<Screen> {
    let invoices = all(r, &c.org, "invoices", &[]).await?;
    let mut outstanding = 0.0;
    let mut overdue = 0.0;
    let mut paid_year = 0.0;
    let year = today().format("%Y").to_string();
    for i in &invoices {
        let amount = number(&i.values, "amount").unwrap_or(0.0);
        match invoice_state(&i.values).0 {
            "issued" | "payment-submitted" => outstanding += amount,
            "overdue" => {
                outstanding += amount;
                overdue += amount;
            }
            "paid" if text(&i.values, "paidOn").is_some_and(|d| d.starts_with(&year)) => {
                paid_year += amount
            }
            _ => {}
        }
    }
    let statuses = [
        ("", "All"),
        ("issued", "Issued"),
        ("overdue", "Overdue"),
        ("payment-submitted", "Payment submitted"),
        ("paid", "Paid"),
        ("cancelled", "Cancelled"),
    ];
    let lst = list(
        "invoices",
        &c.api("lists/invoices"),
        json!({ "q": signal("inv.q"), "status": signal("inv.status") }),
        "No invoices yet.",
        &["invoice.*"],
    )
    .set("search", search("inv.q", "Search invoices"))
    .set("filters", vec![filter("inv.status", "Status", &statuses)]);
    let mut actions = Vec::new();
    if c.v.staff {
        actions.push(button(
            "New invoice",
            "primary",
            vec![Action::navigate("invoice/new")],
        ));
    }
    let root = column([
        txt("Payments", "title"),
        grid(
            200,
            [
                kpi(
                    "Outstanding",
                    money(outstanding, &c.cur),
                    Some("Issued and not yet paid".into()),
                ),
                kpi(
                    "Overdue",
                    money(overdue, &c.cur),
                    Some("Past the due day".into()),
                )
                .set(
                    "tone",
                    if overdue > 0.0 {
                        tone::ERROR
                    } else {
                        tone::NEUTRAL
                    },
                ),
                kpi(&format!("Paid in {year}"), money(paid_year, &c.cur), None),
            ],
        ),
        section("Invoices", [lst]).set("actions", actions),
    ]);
    Ok(Screen::new("payments", "Payments", root)
        .state("inv.q", "")
        .state("inv.status", "")
        .on("invoice.*", vec![Action::Reload]))
}

async fn project_options(r: &Records, org: &str) -> ApiResult<Vec<(String, String)>> {
    let mut o = vec![(String::new(), "None".to_owned())];
    o.extend(
        all(r, org, "projects", &[])
            .await?
            .iter()
            .map(|p| (p.id.clone(), text(&p.values, "name").unwrap_or_default())),
    );
    Ok(o)
}

fn owned_options(o: &[(String, String)]) -> Vec<(&str, &str)> {
    o.iter().map(|(a, b)| (a.as_str(), b.as_str())).collect()
}

async fn new_invoice(r: &Records, c: &Ctx) -> ApiResult<Screen> {
    c.v.require_staff()?;
    let projects = project_options(r, &c.org).await?;
    let f = "invoice";
    let body = json!({
        "title": signal("invoice.title"), "amount": signal("invoice.amount"), "dueDate": signal("invoice.dueDate"),
        "project": signal("invoice.project"), "payUrl": signal("invoice.payUrl"), "notes": signal("invoice.notes"),
        "number": signal("invoice.number"),
    });
    let due = today() + chrono::Duration::days(15);
    let root = column([
        link("← Payments", vec![Action::navigate("payments")]),
        txt("New invoice", "title"),
        card(
            None,
            [
                field(f, "title", "For"),
                row([
                    field(f, "amount", &format!("Amount ({}, with tax)", c.cur))
                        .set("inputType", "number"),
                    date_field(f, "dueDate", "Due"),
                ])
                .set("wrap", true),
                row([
                    choice(f, "project", "Project", &owned_options(&projects)),
                    field(f, "number", "Invoice no. (optional)"),
                ])
                .set("wrap", true),
                field(f, "payUrl", "Payment link (optional)"),
                field(f, "notes", "Notes").set("multiline", true),
                submit(
                    "Issue invoice",
                    "invoice.busy",
                    Some(Condition::all(vec![
                        Condition::not_empty("invoice.title"),
                        Condition::not_empty("invoice.amount"),
                    ])),
                    vec![send(
                        "POST",
                        c.api("invoices"),
                        body,
                        f,
                        vec![
                            Action::toast("Invoice issued", tone::SUCCESS),
                            Action::navigate("$event.route"),
                        ],
                    )],
                ),
            ],
        ),
    ]);
    Ok(form_state(
        Screen::new("invoice-new", "New invoice", root),
        f,
        &[
            ("title", json!("")),
            ("amount", json!("")),
            ("dueDate", json!(due.to_string())),
            ("project", json!("")),
            ("payUrl", json!("")),
            ("notes", json!("")),
            ("number", json!("")),
        ],
    ))
}

async fn invoice(r: &Records, c: &Ctx, id: &str) -> ApiResult<Screen> {
    let inv = live(r, &c.org, "invoices", id).await?;
    let v = &inv.values;
    let (state, word, t) = invoice_state(v);
    let amount = number(v, "amount").unwrap_or(0.0);
    let payable = matches!(state, "issued" | "overdue" | "payment-submitted");
    let mut details = vec![("Amount".to_owned(), money(amount, &c.cur))];
    if let Some(n) = text(v, "number") {
        details.insert(0, ("Invoice no.".into(), n));
    }
    for (key, name) in [
        ("issueDate", "Issued"),
        ("dueDate", "Due"),
        ("paidOn", "Paid on"),
    ] {
        if let Some(d) = text(v, key) {
            details.push((name.into(), day(&d)));
        }
    }
    if let Some(p) = ref_id(v, "project")
        && let Ok(project) = live(r, &c.org, "projects", &p).await
    {
        details.push((
            "Project".into(),
            text(&project.values, "name").unwrap_or_default(),
        ));
    }
    let mut nodes = vec![
        link("← Payments", vec![Action::navigate("payments")]),
        row([
            txt(text(v, "title").unwrap_or_default(), "title"),
            badge(word, t),
        ]),
        key_values(details),
    ];
    if let Some(n) = text(v, "notes") {
        nodes.push(txt(n, "body"));
    }
    let mut screen = Screen::new(
        &format!("invoice-{id}"),
        &text(v, "title").unwrap_or_default(),
        column([]),
    )
    .on("invoice.updated", vec![Action::Reload]);
    if payable && c.online && c.v.manager {
        nodes.push(
            button(
                &format!("Pay {} with Razorpay", money(amount, &c.cur)),
                "primary",
                vec![
                    Action::request("POST", c.api(&format!("invoices/{id}/razorpay")), None).with(
                        "rzp.busy",
                        None,
                        vec![Action::OpenUrl {
                            url: "$event.url".into(),
                        }],
                    ),
                ],
            )
            .set("busy", "rzp.busy"),
        );
        nodes.push(txt("UPI, cards, net banking and wallets, through Razorpay. The invoice is marked paid as soon as Razorpay confirms.", "caption"));
        screen = screen.state("rzp.busy", false);
    } else if payable && let Some(url) = text(v, "payUrl") {
        nodes.push(button(
            "Pay online",
            "primary",
            vec![Action::OpenUrl { url }],
        ));
    }
    if state == "payment-submitted" {
        nodes.push(banner(
            "Your payment is with the team for confirmation.",
            tone::INFO,
        ));
    }
    if payable && c.v.manager {
        nodes.push(card(Some("Report a payment"), [
            txt("Paid by bank transfer, UPI or cheque? Tell us the reference and the team confirms it.", "caption"),
            row([field("pay", "reference", "Reference (UTR or transaction id)").set("grow", true), choice("pay", "method", "Method", &PAYMENT_METHODS)]).set("wrap", true),
            row([field("pay", "amount", &c.in_currency("Amount")).set("inputType", "number"), date_field("pay", "paidOn", "Paid on")]).set("wrap", true),
            submit("Send for confirmation", "pay.busy", Some(Condition::not_empty("pay.reference")), vec![send(
                "POST",
                c.api(&format!("invoices/{id}/payments")),
                json!({ "reference": signal("pay.reference"), "method": signal("pay.method"), "amount": signal("pay.amount"), "paidOn": signal("pay.paidOn") }),
                "pay",
                vec![Action::set("pay.reference", ""), Action::toast("Payment sent to the team for confirmation", tone::SUCCESS)],
            )]),
        ]));
        screen = form_state(
            screen,
            "pay",
            &[
                ("reference", json!("")),
                ("method", json!("upi")),
                ("amount", json!(format!("{amount:.2}"))),
                ("paidOn", json!(today().to_string())),
            ],
        );
    }
    nodes.push(section(
        "Payments",
        [list(
            "invoice-payments",
            &c.api("lists/payments"),
            json!({ "invoice": id }),
            "No payments reported yet.",
            &["invoice.*"],
        )],
    ));
    if c.v.staff && state != "paid" && state != "cancelled" {
        nodes.push(button(
            "Cancel invoice",
            "danger",
            vec![Action::confirm(
                "Cancel this invoice?",
                "The client will no longer be asked to pay it.",
                "Cancel invoice",
                vec![Action::request(
                    "POST",
                    c.api(&format!("invoices/{id}/cancel")),
                    None,
                )],
            )],
        ));
    }
    screen.root = column(nodes);
    Ok(screen)
}

async fn payment(r: &Records, c: &Ctx, id: &str) -> ApiResult<Screen> {
    let p = live(r, &c.org, "payments", id).await?;
    let v = &p.values;
    let status = text(v, "status").unwrap_or_default();
    let invoice_id = ref_id(v, "invoice").unwrap_or_default();
    let method = text(v, "method").unwrap_or_default();
    let mut details = vec![
        (
            "Reference".to_owned(),
            text(v, "reference").unwrap_or_default(),
        ),
        (
            "Amount".to_owned(),
            money(number(v, "amount").unwrap_or(0.0), &c.cur),
        ),
        (
            "Method".to_owned(),
            label(&ALL_PAYMENT_METHODS, &method).to_owned(),
        ),
    ];
    if let Some(d) = text(v, "paidOn") {
        details.push(("Paid on".into(), day(&d)));
    }
    if let Some(by) = text(v, "submittedBy") {
        details.push(("Reported by".into(), by));
    }
    if let Some(n) = text(v, "decisionNote") {
        details.push(("Team note".into(), n));
    }
    let mut nodes = vec![
        link(
            "← Invoice",
            vec![Action::navigate(format!("invoice/{invoice_id}"))],
        ),
        row([
            txt("Payment", "title"),
            badge(label(&PAYMENT_STATUSES, &status), payment_tone(&status)),
        ]),
        key_values(details),
    ];
    let mut screen = Screen::new(&format!("payment-{id}"), "Payment", column([]))
        .on("invoice.updated", vec![Action::Reload]);
    if c.v.staff && status == "submitted" {
        let decide = |d: &str| {
            send(
                "POST",
                c.api(&format!("payments/{id}/decision")),
                json!({ "decision": d, "note": signal("decision.note") }),
                "decision",
                vec![Action::toast(
                    if d == "confirm" {
                        "Payment confirmed"
                    } else {
                        "Payment rejected"
                    },
                    tone::SUCCESS,
                )],
            )
        };
        nodes.push(card(
            Some("Check this payment"),
            [
                field("decision", "note", "Note to the client (optional)"),
                row([
                    submit(
                        "Confirm received",
                        "decision.busy",
                        None,
                        vec![decide("confirm")],
                    ),
                    button(
                        "Reject",
                        "danger",
                        vec![Action::confirm(
                            "Reject this payment?",
                            "The invoice goes back to unpaid.",
                            "Reject",
                            vec![decide("reject")],
                        )],
                    )
                    .set("busy", "decision.busy"),
                ]),
            ],
        ));
        screen = form_state(screen, "decision", &[("note", json!(""))]);
    }
    screen.root = column(nodes);
    Ok(screen)
}

// ---------- support ----------

fn support(c: &Ctx) -> Screen {
    let lst = list(
        "tickets",
        &c.api("lists/tickets"),
        json!({ "q": signal("t.q"), "status": signal("t.status") }),
        "No tickets yet.",
        &["ticket.*"],
    )
    .set("search", search("t.q", "Search tickets"))
    .set(
        "filters",
        vec![filter("t.status", "Status", &all_option(&TICKET_STATUSES))],
    );
    Screen::new(
        "support",
        "Support",
        column([
            txt("Support", "title"),
            section("Tickets", [
                txt("Ask a question, report a problem or request a change. Replies arrive here as a chat.", "caption"),
                lst,
            ])
            .set("actions", vec![button("New ticket", "primary", vec![Action::navigate("ticket/new")])]),
        ]),
    )
    .state("t.q", "")
    .state("t.status", "")
}

async fn new_ticket(r: &Records, c: &Ctx, project: Option<&str>) -> ApiResult<Screen> {
    let projects = project_options(r, &c.org).await?;
    let f = "ticket";
    let root = column([
        link("← Support", vec![Action::navigate("support")]),
        txt("New ticket", "title"),
        card(
            None,
            [
                field(f, "subject", "Subject"),
                row([
                    choice(f, "category", "Category", &TICKET_CATEGORIES),
                    choice(f, "priority", "Priority", &TICKET_PRIORITIES),
                    choice(f, "project", "Project", &owned_options(&projects)),
                ])
                .set("wrap", true),
                field(f, "body", "How can we help?").set("multiline", true),
                submit(
                    "Open ticket",
                    "ticket.busy",
                    Some(Condition::all(vec![
                        Condition::not_empty("ticket.subject"),
                        Condition::not_empty("ticket.body"),
                    ])),
                    vec![send(
                        "POST",
                        c.api("tickets"),
                        json!({
                            "subject": signal("ticket.subject"), "category": signal("ticket.category"), "priority": signal("ticket.priority"),
                            "project": signal("ticket.project"), "body": signal("ticket.body"),
                        }),
                        f,
                        vec![
                            Action::toast(
                                "Ticket opened. The team will reply here.",
                                tone::SUCCESS,
                            ),
                            Action::navigate("$event.route"),
                        ],
                    )],
                ),
            ],
        ),
    ]);
    Ok(form_state(
        Screen::new("ticket-new", "New ticket", root),
        f,
        &[
            ("subject", json!("")),
            ("category", json!("general")),
            ("priority", json!("normal")),
            ("project", json!(project.unwrap_or_default())),
            ("body", json!("")),
        ],
    ))
}

async fn ticket(r: &Records, c: &Ctx, id: &str) -> ApiResult<Screen> {
    let t = live(r, &c.org, "tickets", id).await?;
    let v = &t.values;
    let status = text(v, "status").unwrap_or_default();
    let category = text(v, "category").unwrap_or_default();
    let priority = text(v, "priority").unwrap_or_default();
    let mut details = vec![
        (
            "Category".to_owned(),
            label(&TICKET_CATEGORIES, &category).to_owned(),
        ),
        (
            "Priority".to_owned(),
            label(&TICKET_PRIORITIES, &priority).to_owned(),
        ),
        ("Opened".to_owned(), instant(&t.created_at)),
    ];
    if let Some(by) = text(v, "requester") {
        details.push(("Opened by".into(), by));
    }
    if let Some(p) = ref_id(v, "project")
        && let Ok(project) = live(r, &c.org, "projects", &p).await
    {
        details.push((
            "Project".into(),
            text(&project.values, "name").unwrap_or_default(),
        ));
    }
    let set_status = |s: &str, toast: &str| {
        vec![
            Action::request(
                "POST",
                c.api(&format!("tickets/{id}/status")),
                Some(json!({ "status": s })),
            )
            .with("t.busy", None, vec![Action::toast(toast, tone::SUCCESS)]),
        ]
    };
    let mut buttons = Vec::new();
    match status.as_str() {
        "resolved" | "closed" => buttons.push(
            button("Reopen", "secondary", set_status("open", "Ticket reopened"))
                .set("busy", "t.busy"),
        ),
        _ => buttons.push(
            button(
                "Mark resolved",
                "secondary",
                set_status("resolved", "Marked resolved"),
            )
            .set("busy", "t.busy"),
        ),
    }
    if status != "closed" {
        buttons.push(
            button(
                "Close",
                "text",
                vec![Action::confirm(
                    "Close this ticket?",
                    "You can reopen it later.",
                    "Close ticket",
                    set_status("closed", "Ticket closed"),
                )],
            )
            .set("busy", "t.busy"),
        );
    }
    let number_part = text(v, "number")
        .map(|n| format!("{n} · "))
        .unwrap_or_default();
    let chat = dashapp_sdui::ui::chat(
        &c.api(&format!("tickets/{id}/messages")),
        (status != "closed")
            .then(|| (c.api(&format!("tickets/{id}/messages")), "msg"))
            .as_ref()
            .map(|(u, b)| (u.as_str(), *b)),
        &["ticket.message".into(), "ticket.updated".into()],
    );
    let root = column([
        link("← Support", vec![Action::navigate("support")]),
        row([
            txt(
                format!("{number_part}{}", text(v, "subject").unwrap_or_default()),
                "title",
            ),
            badge(label(&TICKET_STATUSES, &status), ticket_tone(&status)),
        ]),
        key_values(details),
        row(buttons),
        chat,
    ]);
    Ok(Screen::new(
        &format!("ticket-{id}"),
        &text(v, "subject").unwrap_or_default(),
        root,
    )
    .state("msg", "")
    .state("msg.busy", false)
    .state("t.busy", false)
    .on("ticket.updated", vec![Action::Reload]))
}

// ---------- insights ----------

pub async fn load_insights(r: &Records, org: &str) -> ApiResult<Insights> {
    let d = |s: Option<String>| s.as_deref().and_then(crate::fmt::parse_day);
    let deals = all(r, org, "deals", &[])
        .await?
        .iter()
        .map(|x| analytics::Deal {
            value: number(&x.values, "value").unwrap_or(0.0),
            stage: text(&x.values, "stage").unwrap_or_default(),
            probability: number(&x.values, "probability"),
            opened: d(text(&x.values, "openedOn")),
            closed: d(text(&x.values, "closedOn")),
        })
        .collect::<Vec<_>>();
    let leads = all(r, org, "leads", &[])
        .await?
        .iter()
        .map(|x| analytics::Lead {
            stage: text(&x.values, "stage").unwrap_or_default(),
            source: text(&x.values, "leadSource"),
            created: d(text(&x.values, "createdOn")),
        })
        .collect::<Vec<_>>();
    let campaigns = all(r, org, "campaigns", &[])
        .await?
        .iter()
        .map(|x| analytics::Campaign {
            name: text(&x.values, "name").unwrap_or_default(),
            status: text(&x.values, "status").unwrap_or_default(),
            budget: number(&x.values, "budget").unwrap_or(0.0),
            spend: number(&x.values, "spend").unwrap_or(0.0),
            leads: number(&x.values, "leads").unwrap_or(0.0),
            recipients: number(&x.values, "recipients").unwrap_or(0.0),
            opens: number(&x.values, "opens").unwrap_or(0.0),
            clicks: number(&x.values, "clicks").unwrap_or(0.0),
            unsubscribes: number(&x.values, "unsubscribes").unwrap_or(0.0),
        })
        .collect::<Vec<_>>();
    Ok(analytics::compute(
        &deals,
        &leads,
        &campaigns,
        today(),
        &r.currency(org),
    ))
}

const SOURCES: [(&str, &str); 8] = [
    ("website", "Website"),
    ("referral", "Referral"),
    ("social", "Social"),
    ("ads", "Ads"),
    ("event", "Event"),
    ("outbound", "Outbound"),
    ("partner", "Partner"),
    ("other", "Other"),
];

async fn insights(r: &Records, c: &Ctx) -> ApiResult<Screen> {
    let i = load_insights(r, &c.org).await?;
    let mut sales = Vec::new();
    if !i.has_sales_data {
        sales.push(banner(
            "Deals and leads appear here as soon as they are added in your CRM portal.",
            tone::INFO,
        ));
    }
    sales.push(grid(220, i.sales.iter().map(metric_kpi)));
    sales.push(card(
        Some("Won revenue, last 6 months"),
        [chart(
            "bar",
            i.won_by_month.iter().map(|m| m.0.clone()).collect(),
            vec![("Won".into(), i.won_by_month.iter().map(|m| m.1).collect())],
            "currency",
        )
        .set("currency", c.cur.as_str())],
    ));
    sales.push(grid(
        320,
        [
            card(
                Some("Lead funnel, last 90 days"),
                [funnel(i.funnel.clone())],
            ),
            card(
                Some("Leads by source, last 90 days"),
                [chart(
                    "bar",
                    i.sources
                        .iter()
                        .map(|s| label(&SOURCES, &s.source).to_owned())
                        .collect(),
                    vec![
                        (
                            "Leads".into(),
                            i.sources.iter().map(|s| f64::from(s.leads)).collect(),
                        ),
                        (
                            "Converted".into(),
                            i.sources.iter().map(|s| f64::from(s.converted)).collect(),
                        ),
                    ],
                    "number",
                )],
            ),
        ],
    ));
    let mut marketing = Vec::new();
    if !i.has_marketing_data {
        marketing.push(banner(
            "Campaigns appear here as soon as they are added in your Marketing portal.",
            tone::INFO,
        ));
    }
    marketing.push(grid(220, i.marketing.iter().map(metric_kpi)));
    marketing.push(section(
        "Campaigns",
        [list(
            "campaigns",
            &c.api("lists/campaigns"),
            json!({}),
            "No campaigns yet.",
            &["insights.changed"],
        )],
    ));
    let root = column([
        txt("Sales & marketing", "title"),
        txt(
            format!(
                "Measured against common B2B benchmarks. Deals closed and leads created in the last {} days.",
                analytics::WINDOW_DAYS
            ),
            "caption",
        ),
        tabs("ins.tab", &[("sales", "Sales"), ("marketing", "Marketing")]),
        column(sales).visible_when(Condition::eq("ins.tab", "sales")),
        column(marketing).visible_when(Condition::eq("ins.tab", "marketing")),
    ]);
    Ok(Screen::new("insights", "Sales & marketing", root)
        .state("ins.tab", "sales")
        .on("insights.changed", vec![Action::Reload]))
}

/// The app's navigation, with counts that need the person's attention.
pub async fn nav(
    State(s): State<AppState>,
    Path(org): Path<String>,
    headers: HeaderMap,
) -> ApiResult<Json<Value>> {
    viewer(&s, &headers, &org).await?;
    let unpaid = all(&s.records, &org, "invoices", &[("status", json!("issued"))])
        .await?
        .len();
    let waiting = all(
        &s.records,
        &org,
        "tickets",
        &[("status", json!("awaiting-client"))],
    )
    .await?
    .len();
    let n = |x: usize| (x > 0).then_some(x);
    Ok(Json(json!({
        "items": [
            { "id": "dashboard", "label": "Dashboard", "route": "dashboard", "icon": "dashboard" },
            { "id": "projects", "label": "Projects", "route": "projects", "icon": "projects" },
            { "id": "payments", "label": "Payments", "route": "payments", "icon": "payments", "badge": n(unpaid) },
            { "id": "support", "label": "Support", "route": "support", "icon": "support", "badge": n(waiting) },
            { "id": "insights", "label": "Sales & marketing", "route": "insights", "icon": "insights" },
        ],
        "signalsUrl": format!("/api/o/{org}/client/signals"),
    })))
}

#[cfg(test)]
mod unit {
    use super::*;

    fn ctx(staff: bool) -> Ctx {
        Ctx {
            org: "acme".into(),
            cur: "INR".into(),
            online: false,
            v: Viewer {
                email: "a@acme.com".into(),
                name: "Asha Rao".into(),
                staff,
                manager: true,
            },
        }
    }

    #[test]
    fn the_screens_without_records_pass_the_check() {
        for s in [
            projects(&ctx(false)),
            projects(&ctx(true)),
            support(&ctx(false)),
            new_project(&ctx(true)).unwrap(),
        ] {
            assert_eq!(check(&s), Vec::<String>::new(), "{}", s.id);
        }
        assert!(
            new_project(&ctx(false)).is_err(),
            "only the team creates projects"
        );
        assert!(
            projects(&ctx(true))
                .json()
                .to_string()
                .contains("New project")
        );
        assert!(
            !projects(&ctx(false))
                .json()
                .to_string()
                .contains("New project")
        );
    }

    #[test]
    fn creating_a_project_opens_it() {
        let s = new_project(&ctx(true)).unwrap().json().to_string();
        assert!(s.contains("$event.route"), "{s}");
        assert!(s.contains("/api/o/acme/client/projects"));
    }
}
