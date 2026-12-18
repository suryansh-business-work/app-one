//! The rules of a translation: it keeps every `{{name}}` of the English text, brings no HTML and has the plural forms
//! it needs. And changing one word of a text for the organization's own ("Lead" to "Enquiry").

use portal_engine::i18n::TEXT_MAX;
use serde_json::Value;
use std::collections::BTreeSet;

/// The plural forms a language may have (CLDR); every language has `other`.
pub const FORMS: [&str; 6] = ["zero", "one", "two", "few", "many", "other"];

fn is_name(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

/// The parts of a text between placeholders: `(true, "{{name}}")` is one, `(false, " leads")` is words.
fn parts(text: &str) -> Vec<(bool, &str)> {
    let mut out = Vec::new();
    let mut rest = text;
    while let Some(start) = rest.find('{') {
        let (before, at) = rest.split_at(start);
        let opening = if at.starts_with("{{") { 2 } else { 1 };
        let closing = if opening == 2 { "}}" } else { "}" };
        let inside = &at[opening..];
        let end = inside.find(closing).filter(|e| {
            !inside[..*e].trim().is_empty() && inside[..*e].trim().chars().all(is_name)
        });
        if let Some(end) = end {
            if !before.is_empty() {
                out.push((false, before));
            }
            let len = opening * 2 + end;
            out.push((true, &at[..len]));
            rest = &at[len..];
        } else {
            let len = start + opening;
            out.push((false, &rest[..len]));
            rest = &rest[len..];
        }
    }
    if !rest.is_empty() {
        out.push((false, rest));
    }
    out
}

/// The placeholders of a text, as they are written without spaces: `{{name}}`.
pub fn names(text: &str) -> BTreeSet<String> {
    parts(text)
        .into_iter()
        .filter(|(is, _)| *is)
        .map(|(_, p)| p.split_whitespace().collect())
        .collect()
}

/// Does the text hold something a browser would read as HTML?
fn has_tag(text: &str) -> bool {
    text.split('<')
        .skip(1)
        .any(|s| s.starts_with(|c: char| c.is_ascii_alphabetic() || "/!?".contains(c)))
}

fn check_form(english: &str, form: &str, text: &str) -> Result<(), String> {
    if text.trim().is_empty() {
        return Err("Write the translation.".into());
    }
    if text.chars().count() > TEXT_MAX {
        return Err(format!("Use at most {TEXT_MAX} characters."));
    }
    if has_tag(text) && !has_tag(english) {
        return Err("A translation is plain text: HTML is not allowed.".into());
    }
    let (want, got) = (names(english), names(text));
    if let Some(extra) = got.difference(&want).next() {
        return Err(format!("{extra} is not in the English text."));
    }
    // "One lead" may leave the number out; the general form may not.
    let missing = want
        .difference(&got)
        .find(|n| form == "other" || n.as_str() != "{{count}}");
    missing.map_or(Ok(()), |n| Err(format!("Keep {n} in the translation.")))
}

/// Checks a translation (a text, or its plural forms where `counts`) and answers it trimmed.
pub fn check(english: &str, counts: bool, value: &Value) -> Result<Value, String> {
    match value {
        Value::String(text) => {
            check_form(english, "other", text)?;
            Ok(Value::String(text.trim().to_owned()))
        }
        Value::Object(forms) if counts => {
            let mut out = serde_json::Map::new();
            for (form, text) in forms {
                if !FORMS.contains(&form.as_str()) {
                    return Err(format!("\"{form}\" is not a plural form."));
                }
                let text = text.as_str().ok_or("Every plural form is a text.")?;
                if form != "other" && text.trim().is_empty() {
                    continue;
                }
                check_form(english, form, text).map_err(|e| format!("{form}: {e}"))?;
                out.insert(form.clone(), Value::String(text.trim().to_owned()));
            }
            if !out.contains_key("other") {
                return Err("The plural form \"other\" is needed: it is used for every number without one of its own.".into());
            }
            Ok(Value::Object(out))
        }
        Value::Object(_) => Err("This text does not count anything: send one translation.".into()),
        _ => Err("Send the translation as text.".into()),
    }
}

/// How a translation reads in general: the text, or its `other` form.
pub fn reads(value: &Value) -> &str {
    value
        .as_str()
        .or_else(|| value.get("other").and_then(Value::as_str))
        .unwrap_or_default()
}

/// Where `term` stands in `text` as whole words, whatever its case: byte ranges.
fn find_all(text: &str, term: &str) -> Vec<(usize, usize)> {
    let term: Vec<char> = term.chars().flat_map(char::to_lowercase).collect();
    let mut out = Vec::new();
    if term.is_empty() {
        return out;
    }
    let chars: Vec<(usize, char)> = text.char_indices().collect();
    let mut i = 0;
    while i < chars.len() {
        let starts = i == 0 || !is_name(chars[i - 1].1);
        let same = starts
            && i + term.len() <= chars.len()
            && term
                .iter()
                .zip(&chars[i..])
                .all(|(t, (_, c))| c.to_lowercase().eq(std::iter::once(*t)));
        if same && chars.get(i + term.len()).is_none_or(|(_, c)| !is_name(*c)) {
            let end = chars.get(i + term.len()).map_or(text.len(), |(b, _)| *b);
            out.push((chars[i].0, end));
            i += term.len();
        } else {
            i += 1;
        }
    }
    out
}

pub fn contains(text: &str, term: &str) -> bool {
    !find_all(text, term.trim()).is_empty()
}

/// A word changed for another, with the plurals of both.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Rename {
    pub from: String,
    pub to: String,
    pub from_many: String,
    pub to_many: String,
}

/// The usual English plural: `Lead` → `Leads`, `Enquiry` → `Enquiries`, `Box` → `Boxes`.
pub fn plural(word: &str) -> String {
    let lower = word.to_lowercase();
    let before_y = lower.chars().rev().nth(1);
    if lower.ends_with('y') && before_y.is_some_and(|c| !"aeiou".contains(c)) {
        return format!("{}ies", &word[..word.len() - 1]);
    }
    if ["s", "x", "z", "ch", "sh"]
        .iter()
        .any(|e| lower.ends_with(e))
    {
        return format!("{word}es");
    }
    format!("{word}s")
}

/// `to` with the first letter as large as the one it stands for: "new lead" → "new enquiry". "VIP" stays.
fn like(found: &str, to: &str) -> String {
    let first_upper = |s: &str| s.chars().next().is_some_and(char::is_uppercase);
    let letters = found.chars().filter(|c| c.is_alphabetic()).count();
    if letters > 1 && !found.chars().any(char::is_lowercase) {
        return to.to_uppercase();
    }
    let mut rest = to.chars();
    let Some(first) = rest.next() else {
        return String::new();
    };
    let rest = rest.as_str();
    if first_upper(found) {
        return first.to_uppercase().chain(rest.chars()).collect();
    }
    if first_upper(rest) {
        return to.to_owned();
    }
    first.to_lowercase().chain(rest.chars()).collect()
}

/// "a" or "an" before `next`, when `before` ends with one of them.
fn article(before: &mut String, next: &str) {
    let word = before.trim_end();
    if word.len() == before.len() {
        return;
    }
    let spaces = before[word.len()..].to_owned();
    let last = word
        .rsplit(|c: char| !is_name(c))
        .next()
        .unwrap_or_default();
    if !["a", "an"].contains(&last.to_lowercase().as_str()) {
        return;
    }
    let vowel = next
        .chars()
        .next()
        .is_some_and(|c| "aeiou".contains(c.to_ascii_lowercase()));
    let right = match (last.starts_with('A'), vowel) {
        (false, false) => "a",
        (false, true) => "an",
        (true, false) => "A",
        (true, true) => "An",
    };
    let keep = word.len() - last.len();
    before.truncate(keep);
    before.push_str(right);
    before.push_str(&spaces);
}

impl Rename {
    /// Plurals left empty are made the usual way. An error for people when a word is missing or too long.
    pub fn new(from: &str, to: &str, from_many: &str, to_many: &str) -> Result<Self, String> {
        let many = |given: &str, word: &str| {
            let given = given.trim();
            if given.is_empty() {
                plural(word)
            } else {
                given.to_owned()
            }
        };
        let (from, to) = (from.trim(), to.trim());
        if from.is_empty() || to.is_empty() {
            return Err("Write the word to change and the one to use.".into());
        }
        let it = Self {
            from: from.to_owned(),
            to: to.to_owned(),
            from_many: many(from_many, from),
            to_many: many(to_many, to),
        };
        for w in [&it.from, &it.to, &it.from_many, &it.to_many] {
            if w.chars().count() > 60 {
                return Err("Use words of at most 60 characters.".into());
            }
            if w.contains(['{', '}', '<', '>']) {
                return Err("Use words only, without { } < >.".into());
            }
        }
        Ok(it)
    }

    fn words(&self, text: &str) -> String {
        let mut found: Vec<(usize, usize, &str)> = Vec::new();
        for (from, to) in [(&self.from_many, &self.to_many), (&self.from, &self.to)] {
            for (a, b) in find_all(text, from) {
                if !found.iter().any(|(x, y, _)| a < *y && *x < b) {
                    found.push((a, b, to));
                }
            }
        }
        found.sort_unstable();
        let mut out = String::new();
        let mut at = 0;
        for (a, b, to) in found {
            out.push_str(&text[at..a]);
            let new = like(&text[a..b], to);
            article(&mut out, &new);
            out.push_str(&new);
            at = b;
        }
        out.push_str(&text[at..]);
        out
    }

    /// The text with the word changed; None when the word is not in it. Placeholders stay as they are.
    pub fn apply(&self, text: &str) -> Option<String> {
        let new: String = parts(text)
            .into_iter()
            .map(|(is, p)| if is { p.to_owned() } else { self.words(p) })
            .collect();
        (new != text).then_some(new)
    }

    /// [`Rename::apply`] on a text or on every plural form.
    pub fn apply_value(&self, value: &Value) -> Option<Value> {
        match value {
            Value::String(s) => self.apply(s).map(Value::String),
            Value::Object(forms) => {
                let new: serde_json::Map<String, Value> = forms
                    .iter()
                    .map(|(k, v)| (k.clone(), self.apply_value(v).unwrap_or_else(|| v.clone())))
                    .collect();
                (new != *forms).then_some(Value::Object(new))
            }
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn refused(english: &str, counts: bool, value: Value) -> String {
        check(english, counts, &value).unwrap_err()
    }

    #[test]
    fn a_translation_keeps_the_placeholders() {
        let english = "Deleted {{name}} from {list}, {{ count }} left";
        assert_eq!(
            names(english),
            BTreeSet::from(["{{name}}".into(), "{list}".into(), "{{count}}".into()])
        );
        assert!(names("{ } {{}} {a b} {").is_empty());
        let good = json!(" {{count}} बचे, {{name}} हटाया ({list}) ");
        assert_eq!(
            check(english, false, &good).unwrap(),
            json!("{{count}} बचे, {{name}} हटाया ({list})")
        );
        assert_eq!(
            refused(english, false, json!("{{name}} {list}")),
            "Keep {{count}} in the translation."
        );
        assert_eq!(
            refused("Save", false, json!("सहेजें {{x}}")),
            "{{x}} is not in the English text."
        );
    }

    #[test]
    fn a_translation_is_plain_text() {
        assert!(refused("Save", false, json!("<b>सहेजें</b>")).contains("HTML"));
        assert!(refused("Save", false, json!("x<img src=x>")).contains("HTML"));
        assert!(check("a < b", false, &json!("a < c")).is_ok());
        assert!(check("Use <b> tags", false, &json!("<b> लिखें")).is_ok());
        assert!(refused("Save", false, json!("  ")).contains("Write"));
        assert!(refused("Save", false, json!("x".repeat(TEXT_MAX + 1))).contains("at most"));
        assert!(refused("Save", false, json!(3)).contains("as text"));
    }

    #[test]
    fn plural_forms_are_checked_one_by_one() {
        let english = "{{count}} leads";
        let forms = json!({ "one": "एक लीड", "few": " ", "other": "{{count}} लीड" });
        assert_eq!(
            check(english, true, &forms).unwrap(),
            json!({ "one": "एक लीड", "other": "{{count}} लीड" })
        );
        assert!(check(english, true, &json!("{{count}} लीड")).is_ok());
        assert!(refused(english, false, forms).contains("does not count"));
        assert!(refused(english, true, json!({ "one": "एक" })).contains("other"));
        assert!(
            refused(english, true, json!({ "some": "x", "other": "{{count}}" }))
                .contains("not a plural")
        );
        assert!(refused(english, true, json!({ "other": 2 })).contains("is a text"));
        assert!(
            refused(english, true, json!({ "other": "सब" })).starts_with("other: Keep {{count}}")
        );
        assert_eq!(reads(&json!({ "one": "a", "other": "b" })), "b");
        assert_eq!(reads(&json!("c")), "c");
    }

    #[test]
    fn a_word_changes_with_its_plural_case_and_article() {
        let r = Rename::new("Lead", "enquiry", "", "").unwrap();
        assert_eq!(
            (r.from_many.as_str(), r.to_many.as_str()),
            ("Leads", "enquiries")
        );
        for (text, new) in [
            ("Leads", "Enquiries"),
            ("Add a lead", "Add an enquiry"),
            (
                "A lead of {{lead}} leads",
                "An enquiry of {{lead}} enquiries",
            ),
            ("LEADS and Lead-sources", "ENQUIRIES and Enquiry-sources"),
        ] {
            assert_eq!(r.apply(text).as_deref(), Some(new), "{text}");
        }
        for same in ["Leader", "Mislead", "{{lead}}", "Deals"] {
            assert_eq!(r.apply(same), None, "{same}");
        }
        let back = Rename::new("enquiry", "Lead", "", "").unwrap();
        assert_eq!(back.apply("An enquiry").as_deref(), Some("A lead"));
        let vip = Rename::new("top client", "VIP", "", "VIPs").unwrap();
        assert_eq!(
            vip.apply("the top client, top clients").as_deref(),
            Some("the VIP, VIPs")
        );
        assert_eq!(
            r.apply_value(&json!({ "one": "{{count}} lead", "other": "{{count}} leads" })),
            Some(json!({ "one": "{{count}} enquiry", "other": "{{count}} enquiries" }))
        );
        assert_eq!(r.apply_value(&json!({ "other": "x" })), None);
        assert_eq!(r.apply_value(&json!(1)), None);
    }

    #[test]
    fn refuses_words_that_are_not_words() {
        assert!(Rename::new(" ", "x", "", "").is_err());
        assert!(Rename::new("Lead", "{{x}}", "", "").is_err());
        assert!(Rename::new("Lead", &"x".repeat(61), "", "").is_err());
        assert_eq!(plural("Day"), "Days");
        assert_eq!(plural("Batch"), "Batches");
        assert!(contains("Sign in to WhatsApp.", " whatsapp "));
        assert!(!contains("anything", ""));
    }
}
