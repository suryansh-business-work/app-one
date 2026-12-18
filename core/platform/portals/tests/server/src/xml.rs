//! A small, strict reader of the XML test tools write. It knows elements, attributes, text, CDATA, comments and the
//! five standard entities with numeric ones, and nothing else: a document type (`<!DOCTYPE`, the only place entities
//! can be declared) is refused, so a report can neither name an outside file nor grow while it is read. It reads the
//! text once, front to back, and never opens anything.

/// Elements inside each other: real reports have a handful.
pub const MAX_DEPTH: usize = 64;

#[derive(Debug, PartialEq)]
pub enum Event {
    /// An opening tag; a self-closing one is followed by its own `End`.
    Start {
        name: String,
        attrs: Vec<(String, String)>,
    },
    Text(String),
    End {
        name: String,
    },
}

pub struct Reader<'a> {
    rest: &'a str,
    open: Vec<String>,
    /// The end of a self-closing tag, still to be answered.
    closing: bool,
    seen_root: bool,
}

/// The name without its namespace prefix.
fn local(name: &str) -> &str {
    name.rsplit(':').next().unwrap_or(name)
}

/// The character of a standard or numeric entity.
fn entity(name: &str) -> Option<char> {
    match name {
        "lt" => Some('<'),
        "gt" => Some('>'),
        "amp" => Some('&'),
        "quot" => Some('"'),
        "apos" => Some('\''),
        _ => {
            let n = name.strip_prefix('#')?;
            let code = match n.strip_prefix(['x', 'X']) {
                Some(hex) => u32::from_str_radix(hex, 16).ok()?,
                None => n.parse().ok()?,
            };
            char::from_u32(code)
        }
    }
}

/// Text with its entities resolved. One the standard does not know, and a lone &, stay as they were written.
pub fn unescape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(at) = rest.find('&') {
        out.push_str(&rest[..at]);
        rest = &rest[at + 1..];
        let end = rest
            .char_indices()
            .take(12)
            .find(|(_, c)| *c == ';')
            .map(|(i, _)| i);
        if let Some((c, end)) = end.and_then(|end| Some((entity(&rest[..end])?, end))) {
            out.push(c);
            rest = &rest[end + 1..];
        } else {
            out.push('&');
        }
    }
    out.push_str(rest);
    out
}

impl<'a> Reader<'a> {
    pub fn new(text: &'a str) -> Self {
        Self {
            rest: text.trim_start_matches('\u{feff}'),
            open: Vec::new(),
            closing: false,
            seen_root: false,
        }
    }

    /// Skips to after `end`, answering what was before it.
    fn until(&mut self, end: &str, what: &str) -> Result<&'a str, String> {
        let at = self
            .rest
            .find(end)
            .ok_or_else(|| format!("The XML ends inside {what}."))?;
        let before = &self.rest[..at];
        self.rest = &self.rest[at + end.len()..];
        Ok(before)
    }

    /// The next event, or None at the end of the document.
    pub fn next(&mut self) -> Result<Option<Event>, String> {
        if std::mem::take(&mut self.closing) {
            return Ok(self.open.pop().map(|name| Event::End { name }));
        }
        loop {
            if self.rest.is_empty() {
                return match self.open.last() {
                    Some(name) => Err(format!("The XML ends before </{name}>.")),
                    None if self.seen_root => Ok(None),
                    None => Err("There is no XML in this report.".into()),
                };
            }
            let Some(tag) = self.rest.strip_prefix('<') else {
                let at = self.rest.find('<').unwrap_or(self.rest.len());
                let text = &self.rest[..at];
                self.rest = &self.rest[at..];
                if !self.open.is_empty() {
                    return Ok(Some(Event::Text(unescape(text))));
                }
                if text.trim().is_empty() {
                    continue;
                }
                return Err("There is text outside the XML.".into());
            };
            self.rest = tag;
            if let Some(r) = tag.strip_prefix("!--") {
                self.rest = r;
                self.until("-->", "a comment")?;
            } else if let Some(r) = tag.strip_prefix("![CDATA[") {
                self.rest = r;
                let text = self.until("]]>", "a CDATA block")?;
                return Ok(Some(Event::Text(text.to_owned())));
            } else if tag.starts_with('?') {
                self.until("?>", "a processing instruction")?;
            } else if tag.starts_with('!') {
                return Err(
                    "A report with a document type (<!DOCTYPE …>) is refused. Send plain JUnit XML."
                        .into(),
                );
            } else if let Some(r) = tag.strip_prefix('/') {
                self.rest = r;
                let name = local(self.until(">", "a closing tag")?.trim()).to_owned();
                return match self.open.pop() {
                    Some(open) if open == name => Ok(Some(Event::End { name })),
                    Some(open) => Err(format!("</{name}> closes <{open}>.")),
                    None => Err(format!("</{name}> closes nothing.")),
                };
            } else {
                return self.start().map(Some);
            }
        }
    }

    fn start(&mut self) -> Result<Event, String> {
        if self.open.len() >= MAX_DEPTH {
            return Err("The XML is nested too deeply.".into());
        }
        if self.open.is_empty() && self.seen_root {
            return Err("The XML has more than one root element.".into());
        }
        let cut = || "The XML ends inside a tag.".to_owned();
        let end = self
            .rest
            .find(|c: char| c.is_whitespace() || c == '>' || c == '/')
            .ok_or_else(cut)?;
        let name = local(&self.rest[..end]).to_owned();
        if name.is_empty() {
            return Err("The XML has a tag without a name.".into());
        }
        self.rest = &self.rest[end..];
        let mut attrs = Vec::new();
        loop {
            self.rest = self.rest.trim_start();
            if let Some(r) = self.rest.strip_prefix("/>") {
                self.rest = r;
                self.closing = true;
                break;
            }
            if let Some(r) = self.rest.strip_prefix('>') {
                self.rest = r;
                break;
            }
            let eq = self.rest.find(['=', '>', '<']).ok_or_else(cut)?;
            let key = local(self.rest[..eq].trim());
            if !self.rest[eq..].starts_with('=') || key.is_empty() {
                return Err(format!("<{name}> has an attribute without a value."));
            }
            self.rest = self.rest[eq + 1..].trim_start();
            let quote = self.rest.chars().next().ok_or_else(cut)?;
            if quote != '"' && quote != '\'' {
                return Err(format!("The {key} of <{name}> is not in quotes."));
            }
            self.rest = &self.rest[1..];
            let end = self.rest.find(quote).ok_or_else(cut)?;
            attrs.push((key.to_owned(), unescape(&self.rest[..end])));
            self.rest = &self.rest[end + 1..];
        }
        self.seen_root = true;
        self.open.push(name.clone());
        Ok(Event::Start { name, attrs })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn all(text: &str) -> Result<Vec<Event>, String> {
        let mut r = Reader::new(text);
        let mut out = Vec::new();
        while let Some(e) = r.next()? {
            out.push(e);
        }
        Ok(out)
    }

    fn start(name: &str, attrs: &[(&str, &str)]) -> Event {
        Event::Start {
            name: name.into(),
            attrs: attrs
                .iter()
                .map(|(k, v)| ((*k).into(), (*v).into()))
                .collect(),
        }
    }

    fn end(name: &str) -> Event {
        Event::End { name: name.into() }
    }

    #[test]
    fn reads_elements_attributes_text_and_cdata() {
        let events = all(
            "\u{feff}<?xml version=\"1.0\"?>\n<!-- hi --><a x='1 &lt; 2' ns:y=\"b\"><b/>t &amp; u<![CDATA[<raw> &amp;]]></a>\n",
        )
        .unwrap();
        assert_eq!(
            events,
            vec![
                start("a", &[("x", "1 < 2"), ("y", "b")]),
                start("b", &[]),
                end("b"),
                Event::Text("t & u".into()),
                Event::Text("<raw> &amp;".into()),
                end("a"),
            ]
        );
    }

    #[test]
    fn entities_are_the_standard_ones_only() {
        assert_eq!(
            unescape("&lt;&gt;&quot;&apos;&#65;&#x42;&#X43;"),
            "<>\"'ABC"
        );
        let odd = "a & b &file; &#xD800; &#99999999999; &";
        assert_eq!(unescape(odd), odd);
        assert_eq!(unescape("दो & दो"), "दो & दो");
    }

    #[test]
    fn a_document_type_is_refused_so_nothing_can_be_declared() {
        let xxe = r#"<?xml version="1.0"?><!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>"#;
        assert!(all(xxe).unwrap_err().contains("DOCTYPE"));
        let laughs = r#"<!DOCTYPE l [<!ENTITY a "ha"><!ENTITY b "&a;&a;">]><l>&b;</l>"#;
        assert!(all(laughs).is_err());
        assert!(all("<a><!ELEMENT b></a>").is_err());
    }

    #[test]
    fn damaged_xml_says_what_is_wrong() {
        for (text, part) in [
            ("", "no XML"),
            ("   ", "no XML"),
            ("hello", "outside"),
            ("<a>", "before </a>"),
            ("<a></b>", "</b> closes <a>"),
            ("</a>", "closes nothing"),
            ("<a x>", "without a value"),
            ("<a x=1>", "not in quotes"),
            ("<a x=\"1", "inside a tag"),
            ("<a x=", "inside a tag"),
            ("<a x", "inside a tag"),
            ("<a", "inside a tag"),
            ("< >", "without a name"),
            ("<a/><b/>", "more than one root"),
            ("<!-- a", "inside a comment"),
            ("<a><![CDATA[x</a>", "CDATA"),
            ("<?xml", "processing"),
        ] {
            let e = all(text).unwrap_err();
            assert!(e.contains(part), "{text}: {e}");
        }
        let deep = "<a>".repeat(MAX_DEPTH + 1);
        assert!(all(&deep).unwrap_err().contains("nested too deeply"));
    }
}
