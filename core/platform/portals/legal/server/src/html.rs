//! Legal wording is plain text (older records, imports) or the rich text editor's HTML. This reads either as the
//! same list of blocks, for the PDF and for counting what a person actually reads.

/// A stretch of text in one weight.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Run {
    pub text: String,
    pub bold: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Kind {
    Heading,
    Text,
    /// A list item with its marker: "•" or "3.".
    Item(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Block {
    pub kind: Kind,
    pub runs: Vec<Run>,
}

impl Block {
    pub fn plain(&self) -> String {
        self.runs.iter().map(|r| r.text.as_str()).collect()
    }
}

/// Whether the wording came from the rich text editor: it opens with one of the tags the editor writes.
pub fn is_html(content: &str) -> bool {
    let start = content.trim_start().to_ascii_lowercase();
    ["<p", "<h", "<ul", "<ol", "<div", "<blockquote", "<table"]
        .iter()
        .any(|t| {
            start.strip_prefix(t).is_some_and(|rest| {
                rest.starts_with(|c: char| c == '>' || c.is_whitespace() || c.is_ascii_digit())
            })
        })
}

fn decode(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find('&') {
        out.push_str(&rest[..at]);
        rest = &rest[at + 1..];
        let name = rest.split_once(';').map(|(n, _)| n).filter(|n| n.len() < 8);
        let found = match name.unwrap_or_default() {
            "nbsp" => Some(' '),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "amp" => Some('&'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            other => other.strip_prefix('#').and_then(|n| {
                n.strip_prefix(['x', 'X'])
                    .map_or_else(|| n.parse().ok(), |h| u32::from_str_radix(h, 16).ok())
                    .and_then(char::from_u32)
            }),
        };
        match (found, name) {
            (Some(c), Some(n)) => {
                out.push(c);
                rest = &rest[n.len() + 1..];
            }
            _ => out.push('&'),
        }
    }
    out.push_str(rest);
    out
}

struct Reader {
    out: Vec<Block>,
    kind: Kind,
    runs: Vec<Run>,
    bold: usize,
    /// The lists being read: `Some(n)` counts a numbered one, `None` is a bulleted one.
    lists: Vec<Option<usize>>,
}

impl Reader {
    /// Ends the block being read; empty ones are dropped.
    fn close(&mut self, next: Kind) {
        if let Some(first) = self.runs.first_mut() {
            first.text = first.text.trim_start().to_owned();
        }
        if let Some(last) = self.runs.last_mut() {
            last.text = last.text.trim_end().to_owned();
        }
        let runs: Vec<Run> = std::mem::take(&mut self.runs)
            .into_iter()
            .filter(|r| !r.text.is_empty())
            .collect();
        let kind = std::mem::replace(&mut self.kind, next);
        if !runs.is_empty() {
            self.out.push(Block { kind, runs });
        }
    }

    fn text(&mut self, raw: &str) {
        let text = decode(raw);
        let mut words = text.split_whitespace().collect::<Vec<_>>().join(" ");
        let spaced = self.runs.last().is_none_or(|r| r.text.ends_with(' '));
        if text.starts_with(char::is_whitespace) && !spaced {
            words.insert(0, ' ');
        }
        if text.ends_with(char::is_whitespace) && !words.is_empty() && !words.ends_with(' ') {
            words.push(' ');
        }
        if words.is_empty() {
            return;
        }
        let bold = self.bold > 0 || self.kind == Kind::Heading;
        match self.runs.last_mut() {
            Some(last) if last.bold == bold => last.text.push_str(&words),
            _ => self.runs.push(Run { text: words, bold }),
        }
    }

    fn tag(&mut self, tag: &str) {
        let closing = tag.starts_with('/');
        let name: String = tag
            .trim_start_matches('/')
            .chars()
            .take_while(char::is_ascii_alphanumeric)
            .collect::<String>()
            .to_ascii_lowercase();
        match (name.as_str(), closing) {
            ("strong" | "b", false) => self.bold += 1,
            ("strong" | "b", true) => self.bold = self.bold.saturating_sub(1),
            ("h1" | "h2" | "h3" | "h4" | "h5" | "h6", false) => self.close(Kind::Heading),
            ("ul", false) => self.lists.push(None),
            ("ol", false) => self.lists.push(Some(0)),
            ("ul" | "ol", true) => {
                self.lists.pop();
                self.close(Kind::Text);
            }
            ("li", false) => {
                let marker = match self.lists.last_mut() {
                    Some(Some(n)) => {
                        *n += 1;
                        format!("{n}.")
                    }
                    _ => "•".to_owned(),
                };
                self.close(Kind::Item(marker));
            }
            // The editor wraps an item's text in a paragraph: that one stays part of the item.
            ("p" | "div", false) if matches!(self.kind, Kind::Item(_)) && self.runs.is_empty() => {}
            ("br" | "p" | "div" | "blockquote" | "tr", _)
            | ("h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "li", true) => self.close(Kind::Text),
            ("td" | "th", true) => self.text(" "),
            _ => {}
        }
    }
}

/// The wording as blocks, in order.
pub fn blocks(content: &str) -> Vec<Block> {
    if !is_html(content) {
        return content
            .lines()
            .map(|l| Block {
                kind: Kind::Text,
                runs: vec![Run {
                    text: l.trim_end().to_owned(),
                    bold: false,
                }],
            })
            .collect();
    }
    let mut r = Reader {
        out: Vec::new(),
        kind: Kind::Text,
        runs: Vec::new(),
        bold: 0,
        lists: Vec::new(),
    };
    let mut rest = content;
    while let Some((before, after)) = rest.split_once('<') {
        r.text(before);
        // A tag nobody closed ends the text.
        let (tag, next) = after.split_once('>').unwrap_or(("", ""));
        r.tag(tag);
        rest = next;
    }
    r.text(rest);
    r.close(Kind::Text);
    r.out
}

/// What a person reads, without tags.
pub fn plain(content: &str) -> String {
    blocks(content)
        .iter()
        .map(Block::plain)
        .collect::<Vec<_>>()
        .join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_plain_text_line_by_line() {
        let b = blocks("Clause 1\n\nA < B & C");
        assert_eq!(
            b.iter().map(Block::plain).collect::<Vec<_>>(),
            ["Clause 1", "", "A < B & C"]
        );
        assert!(!is_html("<hello> is not a tag the editor writes"));
        assert!(!is_html("a <p>b</p>"));
        assert!(is_html(" <h2>Terms</h2>"));
    }

    #[test]
    fn reads_the_editors_html() {
        let b = blocks(
            "<h2>Terms</h2><p>We <strong>must</strong> pay&nbsp;&#8377;5 &amp; tax &bogus; &</p>\
             <ol><li><p>First</p></li><li>Second<br>line</li></ol><ul><li>Dot</li></ul>\
             <table><tr><td>a</td><td>b</td></tr></table><p></p>tail<broken",
        );
        assert_eq!(b[0].kind, Kind::Heading);
        assert!(b[0].runs[0].bold);
        assert_eq!(b[1].plain(), "We must pay ₹5 & tax &bogus; &");
        assert_eq!(
            b[1].runs.iter().map(|r| r.bold).collect::<Vec<_>>(),
            [false, true, false]
        );
        assert_eq!(b[2].kind, Kind::Item("1.".into()));
        assert_eq!(b[2].plain(), "First");
        assert_eq!(b[3].kind, Kind::Item("2.".into()));
        assert_eq!(b[4].plain(), "line");
        assert_eq!(b[5].kind, Kind::Item("•".into()));
        assert_eq!(b[6].plain(), "a b");
        assert_eq!(b[7].plain(), "tail");
        assert_eq!(b.len(), 8);
        assert_eq!(plain("<p>One</p><p>Two</p>"), "One\nTwo");
        assert_eq!(decode("&#x41;&#bad;"), "A&#bad;");
    }
}
