//! MCP tools for checklists and attendance (see `mcp.rs`). Goals, trainings, reviews, documents and candidates use the
//! engine's generic record tools, with the same checks (`routes/care.rs`).

use super::NoArgs;
use crate::attendance::{MarkBody, mark_day, read_month};
use crate::checklists::{
    StartInput, TemplateInput, TemplateStep, TickInput, drop_list, drop_template, read_all,
    save_template, start_for, tick_step,
};
use portal_engine::mcp::schemars::JsonSchema;
use portal_engine::mcp::{McpTool, ToolCall};
use serde::Deserialize;

#[derive(Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
struct StartArgs {
    /// The employee's id (an `employees` record).
    employee_id: String,
    /// The template's id (from list_checklists).
    template_id: String,
}

#[derive(Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
struct TickArgs {
    /// The checklist's id (from list_checklists).
    checklist_id: String,
    /// The step's key, such as s1.
    step: String,
    /// true: done; false: not done after all.
    done: bool,
    #[serde(default)]
    note: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
struct ChecklistArgs {
    /// The checklist's id (from list_checklists).
    checklist_id: String,
}

#[derive(Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
struct TemplateArgs {
    /// The template's id (from list_checklists).
    template_id: String,
}

#[derive(Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
struct StepArgs {
    /// What has to be done.
    label: String,
    /// hr, it, manager or employee.
    owner: String,
    /// Days after the joining or last working day; below zero: before it.
    days: i64,
}

#[derive(Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
struct SaveTemplateArgs {
    /// The template to change; a new one without it.
    #[serde(default)]
    template_id: Option<String>,
    name: String,
    /// joining or leaving.
    purpose: String,
    /// Start it by itself when someone is hired or their exit is recorded.
    #[serde(default)]
    auto: bool,
    /// The whole list of steps, in order.
    steps: Vec<StepArgs>,
}

#[derive(Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
struct MonthArgs {
    /// YYYY-MM; this month when left out.
    #[serde(default)]
    month: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
struct MarkArgs {
    /// The work emails of the people to mark.
    employees: Vec<String>,
    /// YYYY-MM-DD, today or earlier.
    day: String,
    /// A value of the attendance-marks list (describe_portal), such as present.
    status: String,
    #[serde(default)]
    note: Option<String>,
}

pub fn tools() -> Vec<McpTool> {
    vec![
        McpTool::read(
            "list_checklists",
            "Onboarding and exit checklists with their steps, who does each, its day and whether it is done, and the templates they are made from.",
            |call: ToolCall, _a: NoArgs| async move { read_all(&call.state.records, &call.org).await },
        ),
        McpTool::write(
            "start_checklist",
            "Starts an onboarding or exit checklist for an employee from a template. An exit checklist needs a recorded last working day.",
            |call: ToolCall, a: StartArgs| async move {
                let input = StartInput {
                    employee_id: a.employee_id,
                    template_id: a.template_id,
                };
                start_for(&call.state.records, &call.org, &call.actor, &input).await
            },
        ),
        McpTool::write(
            "tick_checklist_step",
            "Marks a step of a checklist as done, or as not done. The last step of an exit checklist waits until the person has returned all equipment.",
            |call: ToolCall, a: TickArgs| async move {
                let input = TickInput {
                    done: a.done,
                    note: a.note,
                };
                let st = &call.state.records;
                tick_step(st, &call.org, &call.actor, &a.checklist_id, &a.step, &input).await
            },
        ),
        McpTool::write(
            "delete_checklist",
            "Deletes a person's checklist with its ticks. It also disappears from the Employee portal.",
            |call: ToolCall, a: ChecklistArgs| async move {
                drop_list(&call.state.records, &call.org, &call.actor, &a.checklist_id).await
            },
        )
        .confirmed(),
        McpTool::write(
            "save_checklist_template",
            "Makes a checklist template or replaces one. Checklists that are already started keep their steps.",
            |call: ToolCall, a: SaveTemplateArgs| async move {
                let steps = a.steps.into_iter().map(|x| TemplateStep {
                    label: x.label,
                    owner: x.owner,
                    days: x.days,
                });
                let input = TemplateInput {
                    name: a.name,
                    purpose: a.purpose,
                    auto: a.auto,
                    steps: steps.collect(),
                };
                let id = a.template_id.as_deref();
                save_template(&call.state.records, &call.org, id, &input).await
            },
        ),
        McpTool::write(
            "delete_checklist_template",
            "Removes a checklist template. Checklists made from it stay.",
            |call: ToolCall, a: TemplateArgs| async move {
                drop_template(&call.state.records, &call.org, &a.template_id).await
            },
        )
        .confirmed(),
        McpTool::read(
            "get_attendance_month",
            "A month of attendance: each person's marks by day and the days they are on approved leave, with weekly days off and holidays.",
            |call: ToolCall, a: MonthArgs| async move {
                read_month(&call.state.records, &call.org, &call.actor, a.month).await
            },
        ),
        McpTool::write(
            "mark_attendance",
            "Marks one day for some people, as HR. It replaces what the employee or the time tracker marked.",
            |call: ToolCall, a: MarkArgs| async move {
                let body = MarkBody {
                    employees: a.employees,
                    day: a.day,
                    status: a.status,
                    note: a.note,
                };
                mark_day(&call.state.records, &call.org, &call.actor, &body).await
            },
        ),
    ]
}
