//! Finance for an AI assistant (MCP): the same steps a person takes in the portal, with the same checks. Only owners
//! and admins may call them, every change needs a reason, and what moves money or leaves the organization also needs
//! the user's yes (`confirm`). Full account numbers are never given or taken here.

use crate::history::{self, HistoryQuery};
use crate::invoices::{self, InvoiceInput, PaidInput};
use crate::ledger::{self, LedgerQuery};
use crate::payments::{self, LogQuery, RefundRequest, RefundStep};
use crate::routes::{self, Close, Decision, Paid, Release, Scenario, Settle, one, view};
use crate::rules::{LedgerInput, ReleaseReview, TransferInput, WithdrawalDecision, today};
use crate::salaries::{self, RunPaid, SalaryStep};
use portal_engine::error::ApiResult;
use portal_engine::mcp::{McpTool, ToolCall};
use portal_engine::seal::Sealer;
use schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct Nothing {}

/// One record.
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct Id {
    /// The record's id.
    id: String,
}

/// One record and what to do with it.
#[derive(Deserialize, JsonSchema)]
struct With<T> {
    /// The record's id.
    id: String,
    #[serde(flatten)]
    what: T,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct EditInvoice {
    id: String,
    /// The version you read; a newer one is never overwritten.
    version: i64,
    invoice: InvoiceInput,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct IssueInvoice {
    id: String,
    /// `YYYY-MM-DD`; empty for the draft's day, or today.
    #[serde(default)]
    issue_date: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct SendInvoice {
    id: String,
    /// Another address than the customer's own.
    #[serde(default)]
    to: String,
    /// Your own words at the top of the email.
    #[serde(default)]
    message: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct CancelInvoice {
    id: String,
    /// Why; it is kept on the invoice.
    because: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct MatchInvoice {
    /// The invoice's id.
    id: String,
    /// The payment's id.
    payment: String,
    /// 0 for as much as fits.
    #[serde(default)]
    amount: f64,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct Search {
    /// A payment id, order id, invoice number, bank reference or email address, exactly as written.
    q: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct SendMoney {
    /// The same id again sends nothing new.
    request_id: String,
    /// A verified account, from `payout_accounts`.
    account_id: String,
    recipient: String,
    #[serde(default)]
    recipient_email: String,
    /// Like "2500.50".
    amount: String,
    /// salary, refund, reimbursement, adjustment or other.
    category: String,
    /// What the money is for.
    purpose: String,
    /// imps or neft; empty for the account's own way.
    #[serde(default)]
    method: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct DecideWithdrawal {
    id: String,
    /// approve, partial or reject.
    decision: String,
    /// Like "2500.50", for a partial approval.
    #[serde(default)]
    approved_amount: String,
    /// Why, for less than was asked or a rejection; the payee reads it.
    #[serde(default)]
    because: String,
    /// Pay although nobody verified the account.
    #[serde(default)]
    acknowledge_unverified_account: bool,
}

/// The day it is for the user, `YYYY-MM-DD`; empty for today.
#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct Day {
    #[serde(default)]
    today: String,
}

impl Day {
    fn or_today(&self) -> String {
        if crate::rules::is_day(&self.today) {
            self.today.clone()
        } else {
            today()
        }
    }
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct DeleteExpense {
    id: String,
    /// The version you read; a newer one is never deleted.
    version: i64,
}

pub fn all(sealer: &Sealer) -> Vec<McpTool> {
    let mut out = reads();
    out.extend(spend_tools());
    out.extend(invoice_tools());
    out.extend(money_tools(sealer));
    out
}

fn reads() -> Vec<McpTool> {
    vec![
        McpTool::read(
            "invoice_detail",
            "One invoice: lines, tax, what was paid and is still due, its payments, emails and links.",
            |c: ToolCall, a: Id| async move { invoices::detail(&c.state.records, &c.org, &a.id).await },
        ),
        McpTool::read(
            "payments_for_invoice",
            "Payments with money left that could pay an invoice, the same customer's first.",
            |c: ToolCall, a: Id| async move {
                invoices::candidates(&c.state.records, &c.org, &a.id).await
            },
        ),
        McpTool::read(
            "payment_detail",
            "One payment and its story: invoices it pays, refunds, cases and emails.",
            |c: ToolCall, a: Id| async move { payments::detail(&c.state.records, &c.org, &a.id).await },
        ),
        McpTool::read(
            "payment_totals",
            "What came in, went back, waits and failed, for the payments you choose by day, status or method.",
            |c: ToolCall, q: LogQuery| async move {
                payments::summary(&c.state.records, &c.org, &q).await
            },
        ),
        McpTool::read(
            "find_payment",
            "Finds money by a payment id, order id, invoice number, bank reference or email, and tells its story.",
            |c: ToolCall, a: Search| async move {
                payments::trace(&c.state.records, &c.org, &a.q).await
            },
        ),
        McpTool::read(
            "finance_history",
            "Who changed what on Finance records, with the values before and after, newest first.",
            |c: ToolCall, q: HistoryQuery| async move {
                history::list(&c.state.records, &c.org, &q).await
            },
        ),
        McpTool::read(
            "invoice_settings",
            "The organization's document settings: numbering, tax rates (their ids go on invoice lines), terms, reminders.",
            |c: ToolCall, _: Nothing| async move {
                crate::api::settings_answer(&c.state.records, &c.org).await
            },
        ),
        McpTool::read(
            "payroll_run_detail",
            "One payroll run with each salary: the amount, whether it is held, paid or failed, and the bank reference.",
            |c: ToolCall, a: Id| async move {
                salaries::page(&c.state.records, &c.org, &a.id, true).await
            },
        ),
        McpTool::read(
            "payments_due",
            "Approved releases and withdrawals nobody paid yet, by the day they are to be paid.",
            |c: ToolCall, d: Day| async move {
                routes::due_of(&c.state.records, &c.org, &d.or_today()).await
            },
        ),
        McpTool::read(
            "expense_claim_totals",
            "How many employee claims wait, are to be paid, were paid this month and were turned down, with amounts.",
            |c: ToolCall, d: Day| async move {
                routes::claims_summary(&c.state.records, &c.org, &d.or_today()).await
            },
        ),
        McpTool::read(
            "ledger_expenses",
            "One page of the expense ledger by words, category, method, status, who paid, days or a missing bill, with totals.",
            |c: ToolCall, q: LedgerQuery| async move {
                ledger::page(&c.state.records, &c.org, &q).await
            },
        ),
        McpTool::read(
            "expense_dashboard",
            "Where the chosen expenses went: by category, project, person and status, and this month against the last.",
            |c: ToolCall, q: LedgerQuery| async move {
                routes::ledger_figures(&c.state.records, &c.org, &q).await
            },
        ),
        McpTool::read(
            "payout_accounts",
            "The verified accounts money can be sent to. Account numbers show their last four digits only.",
            |c: ToolCall, _: Nothing| async move { routes::accounts_of(&c.state.records, &c.org).await },
        ),
    ]
}

fn spend_tools() -> Vec<McpTool> {
    vec![
        McpTool::write(
            "add_expense",
            "Adds a company expense to the ledger. Category and payment method are keys from Expense settings.",
            |c: ToolCall, i: LedgerInput| async move {
                routes::do_ledger_create(&c.state.records, &c.org, &c.actor.email, &i).await
            },
        ),
        McpTool::write(
            "delete_expense",
            "Deletes an expense from the ledger.",
            |c: ToolCall, a: DeleteExpense| async move {
                let by = &c.actor.email;
                ledger::delete(&c.state.records, &c.org, by, true, &a.id, a.version).await
            },
        )
        .confirmed(),
        McpTool::write(
            "save_profit_scenario",
            "Works out the profit of up to 20 offerings and keeps it as a scenario with a name.",
            |c: ToolCall, s: Scenario| async move {
                routes::do_profit_save(&c.state.records, &c.org, &c.actor.email, None, &s).await
            },
        ),
    ]
}

fn invoice_tools() -> Vec<McpTool> {
    vec![
        McpTool::write(
            "draft_invoice",
            "Makes a draft invoice from lines. The server works out tax and totals; a draft has no number yet.",
            |c: ToolCall, i: InvoiceInput| async move {
                invoices::create(&c.state.records, &c.org, &c.actor.email, &i).await
            },
        ),
        McpTool::write(
            "edit_invoice",
            "Replaces what a draft invoice says. An issued invoice cannot change.",
            |c: ToolCall, a: EditInvoice| async move {
                let by = &c.actor.email;
                invoices::edit(&c.state.records, &c.org, by, &a.id, a.version, &a.invoice).await
            },
        ),
        McpTool::write(
            "copy_invoice",
            "Makes a new draft with the customer and lines of an invoice.",
            |c: ToolCall, a: Id| async move {
                invoices::duplicate(&c.state.records, &c.org, &c.actor.email, &a.id).await
            },
        ),
        McpTool::write(
            "issue_invoice",
            "Gives a draft its number. After this it cannot change, only be cancelled.",
            |c: ToolCall, a: IssueInvoice| async move {
                let by = &c.actor.email;
                invoices::issue(&c.state.records, &c.org, by, &a.id, &a.issue_date).await
            },
        )
        .confirmed(),
        McpTool::write(
            "send_invoice",
            "Emails an issued invoice to the customer, with a link to see and download it.",
            |c: ToolCall, a: SendInvoice| async move {
                let by = &c.actor.email;
                invoices::send(&c.state.records, &c.org, by, &a.id, &a.to, &a.message).await
            },
        )
        .confirmed(),
        McpTool::write(
            "remind_invoice",
            "Emails the customer a reminder of an unpaid invoice.",
            |c: ToolCall, a: Id| async move {
                invoices::remind(&c.state.records, &c.org, &c.actor.email, &a.id).await
            },
        )
        .confirmed(),
        McpTool::write(
            "cancel_invoice",
            "Cancels an issued invoice nobody paid. It keeps its number.",
            |c: ToolCall, a: CancelInvoice| async move {
                let by = &c.actor.email;
                invoices::cancel(&c.state.records, &c.org, by, &a.id, &a.because).await
            },
        )
        .confirmed(),
        McpTool::write(
            "record_invoice_payment",
            "Records money a customer paid on an invoice.",
            |c: ToolCall, a: With<PaidInput>| async move {
                let by = &c.actor.email;
                let (invoice, payment) =
                    invoices::record_payment(&c.state.records, &c.org, by, &a.id, &a.what).await?;
                Ok(json!({ "invoice": invoice, "payment": payment }))
            },
        )
        .confirmed(),
        McpTool::write(
            "match_payment",
            "Matches a payment already received to an invoice.",
            |c: ToolCall, a: MatchInvoice| async move {
                let by = &c.actor.email;
                let r = &c.state.records;
                invoices::match_payment(r, &c.org, by, &a.id, &a.payment, a.amount).await
            },
        ),
        McpTool::write(
            "unmatch_payment",
            "Takes a payment off an invoice; the money stays on the payment.",
            |c: ToolCall, a: MatchInvoice| async move {
                let by = &c.actor.email;
                invoices::unmatch(&c.state.records, &c.org, by, &a.id, &a.payment).await
            },
        ),
    ]
}

/// A tool for one of the portal's decisions: its route's core, with the record's id and the decision as arguments.
macro_rules! decision {
    ($name:literal, $input:ty, $run:path, $about:literal) => {
        McpTool::write($name, $about, |c: ToolCall, a: With<$input>| async move {
            $run(&c.state.records, &c.org, &c.actor.email, &a.id, &a.what).await
        })
        .confirmed()
    };
}

async fn refund(
    records: &portal_engine::records::Records,
    org: &str,
    by: &str,
    id: &str,
    r: &RefundRequest,
) -> ApiResult<Value> {
    let (payment, refund) = payments::refund(records, org, by, id, r).await?;
    Ok(json!({ "payment": payment, "refund": refund }))
}

async fn refund_step(
    records: &portal_engine::records::Records,
    org: &str,
    by: &str,
    id: &str,
    s: &RefundStep,
) -> ApiResult<Value> {
    Ok(view(&payments::refund_step(records, org, by, id, s).await?))
}

fn money_tools(sealer: &Sealer) -> Vec<McpTool> {
    let sealer = sealer.clone();
    vec![
        decision!("refund_payment", RefundRequest, refund, "Asks for a refund on a payment (`id` is the payment's)."),
        decision!("update_refund", RefundStep, refund_step, "Says what happened to a refund: processing, refunded, failed or dropped."),
        McpTool::write(
            "send_receipt",
            "Emails the customer a receipt of a payment.",
            |c: ToolCall, a: Id| async move {
                let p = one(&c.state.records, &c.org, "payments", &a.id).await?;
                let by = &c.actor.email;
                let sent = payments::send_receipt(&c.state.records, &c.org, by, &p).await?;
                Ok(json!({ "sent": sent }))
            },
        )
        .confirmed(),
        decision!("review_failed_payment", Decision, routes::do_failed_review, "Approves or rejects a customer's failed-payment case (decision: approved or rejected)."),
        decision!("review_expense_claim", Decision, routes::do_expense_review, "Approves or rejects an employee's expense claim (decision: approved or rejected)."),
        decision!("pay_expense_claim", Paid, routes::do_expense_paid, "Marks an approved expense claim paid (paidOn, reference)."),
        decision!("review_payout", ReleaseReview, routes::do_release_review, "Approves or rejects a payment release (status: approved or rejected; approvalType: full or partial)."),
        decision!("settle_payout", Settle, routes::do_release_paid, "Marks an approved payment release paid (with its bank reference) or failed (outcome: failed), or a failed one to pay again (outcome: retry)."),
        McpTool::write(
            "decide_withdrawal",
            "Approves, partly approves or rejects a withdrawal request.",
            |c: ToolCall, a: DecideWithdrawal| async move {
                let d = WithdrawalDecision {
                    decision: a.decision,
                    approved_amount: a.approved_amount,
                    reason: a.because,
                    acknowledge_unverified_account: a.acknowledge_unverified_account,
                };
                let by = &c.actor.email;
                routes::do_withdrawal_decide(&c.state.records, &c.org, by, &a.id, &d).await
            },
        )
        .confirmed(),
        decision!("settle_withdrawal", Settle, routes::do_withdrawal_settle, "Records what the bank did with an approved withdrawal (outcome: processing, paid or failed; processing on a failed one sends it again)."),
        McpTool::write(
            "send_money",
            "Queues a transfer to a verified account.",
            move |c: ToolCall, m: SendMoney| {
                let sealer = sealer.clone();
                async move {
                    let input = TransferInput {
                        request_id: m.request_id,
                        account_id: m.account_id,
                        recipient: m.recipient,
                        recipient_email: m.recipient_email,
                        amount: m.amount,
                        category: m.category,
                        reason: m.purpose,
                        method: m.method,
                        ..TransferInput::default()
                    };
                    if input.account_id.trim().is_empty() {
                        return Err(routes::one_error(
                            "accountId",
                            "Choose a verified account. A new account is typed in by a person in the portal.",
                        ));
                    }
                    let by = &c.actor.email;
                    routes::do_transfer_create(&c.state.records, &sealer, &c.org, by, &input).await
                }
            },
        )
        .confirmed(),
        decision!("settle_transfer", Settle, routes::do_transfer_settle, "Records what the bank did with a transfer (outcome: processing, paid, failed or reversed; processing on a failed one sends it again)."),
        decision!("release_payroll", Release, routes::do_payroll_release, "Releases a payroll run HR approved (payOn: the pay day)."),
        decision!("update_salaries", SalaryStep, salaries::step, "Says what happened to salaries of a released payroll run (`id` is the run's, `ids` the salaries')."),
        decision!("mark_payroll_paid", RunPaid, salaries::run_paid, "Marks a whole released run paid, when HR sent no single salaries."),
        decision!("return_payroll", Release, routes::do_payroll_return, "Sends a payroll run back to HR with what to fix (note)."),
        decision!("close_rental", Close, routes::do_rental_close, "Closes a rental (outcome: returned, damaged or released) and works out the deposit."),
    ]
}
