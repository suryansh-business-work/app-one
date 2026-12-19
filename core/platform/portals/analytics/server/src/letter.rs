//! How every analytics mail looks: whose it is, what it is about, the figures with their change in words and not by
//! color alone, and one button to the page they came from. Plain tables and inline styles, because that is what mail
//! programs show the same everywhere. Every text is escaped here.

use portal_engine::mail::{button, escape};

/// A figure as the reader sees it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Row {
    pub label: String,
    pub value: String,
    /// "+12% against the period before", empty when there is nothing to compare.
    pub change: String,
    /// Whether the change is good news; None says neither.
    pub good: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Part {
    Text(String),
    /// A heading with its figures.
    Figures(String, Vec<Row>),
    /// A few sentences by the AI, marked as such.
    Summary(String),
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Letter {
    /// The organization's name, above the title.
    pub from: String,
    pub title: String,
    pub parts: Vec<Part>,
    /// The button's words and address.
    pub open: Option<(String, String)>,
    /// Why the reader gets this.
    pub why: String,
}

const CELL: &str = "padding:8px 0;border-bottom:1px solid #e4e7eb;vertical-align:top";

fn row(r: &Row) -> String {
    let color = match r.good {
        Some(true) => "#1b6e3c",
        Some(false) => "#a61b1b",
        None => "#52606d",
    };
    let word = match r.good {
        Some(true) => ", better",
        Some(false) => ", worse",
        None => "",
    };
    let change = if r.change.is_empty() {
        String::new()
    } else {
        format!(
            "<br><span style=\"font-size:12px;color:{color}\">{}{word}</span>",
            escape(&r.change)
        )
    };
    format!(
        "<tr><td style=\"{CELL}\">{}</td><td align=\"right\" style=\"{CELL}\"><strong>{}</strong>{change}</td></tr>",
        escape(&r.label),
        escape(&r.value)
    )
}

fn paragraphs(text: &str, style: &str) -> String {
    text.split('\n')
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .map(|l| format!("<p style=\"{style}\">{}</p>", escape(l)))
        .collect()
}

fn part(p: &Part) -> String {
    match p {
        Part::Text(t) => paragraphs(t, "margin:0 0 12px"),
        Part::Summary(t) => format!(
            "<div style=\"margin:0 0 16px;padding:12px 16px;background:#f5f7fa;border-left:4px solid #52606d\">\
             <p style=\"margin:0 0 6px;font-size:12px;color:#52606d\">Summary written by AI from the figures below</p>{}</div>",
            paragraphs(t, "margin:0 0 6px")
        ),
        Part::Figures(title, rows) => {
            let heading = if title.is_empty() {
                String::new()
            } else {
                format!(
                    "<h2 style=\"margin:20px 0 4px;font-size:16px\">{}</h2>",
                    escape(title)
                )
            };
            format!(
                "{heading}<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"border-collapse:collapse\">{}</table>",
                rows.iter().map(row).collect::<String>()
            )
        }
    }
}

impl Letter {
    /// The mail's body: it begins with a tag, which is how it is known to be HTML.
    pub fn html(&self) -> String {
        let from = if self.from.is_empty() {
            String::new()
        } else {
            format!(
                "<p style=\"margin:0 0 4px;font-size:12px;color:#52606d\">{}</p>",
                escape(&self.from)
            )
        };
        let open = self
            .open
            .as_ref()
            .filter(|(_, url)| url.starts_with("http"))
            .map_or(String::new(), |(label, url)| button(label, url));
        format!(
            "<div style=\"max-width:600px;margin:0 auto;padding:16px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1f2933\">\
             {from}<h1 style=\"margin:0 0 16px;font-size:20px\">{}</h1>{}{open}\
             <p style=\"margin:20px 0 0;font-size:12px;color:#52606d\">{}</p></div>",
            escape(&self.title),
            self.parts.iter().map(part).collect::<String>(),
            escape(&self.why)
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_figures_with_their_change_in_words() {
        let html = Letter {
            from: "Acme & Sons".into(),
            title: "Report: <Money>".into(),
            parts: vec![
                Part::Summary("Revenue rose.".into()),
                Part::Text("For the board\n\nHello".into()),
                Part::Figures(
                    "Revenue".into(),
                    vec![
                        Row {
                            label: "Collected".into(),
                            value: "₹1,200".into(),
                            change: "+20%".into(),
                            good: Some(true),
                        },
                        Row {
                            label: "Refund rate".into(),
                            value: "—".into(),
                            ..Row::default()
                        },
                    ],
                ),
            ],
            open: Some((
                "Open".into(),
                "https://analytics.example.test/o/acme?a=1&b=2".into(),
            )),
            why: "Because.".into(),
        }
        .html();
        assert!(html.starts_with("<div") && html.contains("</div>"));
        assert!(html.contains("Acme &amp; Sons") && html.contains("Report: &lt;Money&gt;"));
        assert!(html.contains("+20%, better</span>"));
        assert!(html.contains("Summary written by AI"));
        assert!(html.contains("<p style=\"margin:0 0 12px\">Hello</p>"));
        assert!(html.contains("href=\"https://analytics.example.test/o/acme?a=1&amp;b=2\""));
        // No change, no words about it; no address, no button.
        assert_eq!(html.matches("<br>").count(), 1);
        let bare = Letter {
            open: Some(("Open".into(), "/o/acme".into())),
            ..Letter::default()
        }
        .html();
        assert!(!bare.contains("href"));
    }
}
