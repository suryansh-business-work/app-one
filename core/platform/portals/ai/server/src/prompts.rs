//! Prompt text: the `{{ name }}` placeholders a prompt takes and the text it becomes once they are filled in.

use std::collections::{BTreeMap, HashSet};

/// The placeholder names in a prompt, each once, in the order they first appear. A name is letters, digits and
/// underscores; anything else between braces is ordinary text.
pub fn extract_variables(prompt: &str) -> Vec<String> {
    let mut seen = HashSet::new();
    placeholders(prompt, "")
        .into_iter()
        .filter_map(|(_, _, name)| seen.insert(name.clone()).then_some(name))
        .collect()
}

/// `(start, end, name)` of every well-formed placeholder; `more` holds characters a name may have besides letters,
/// digits and underscores.
fn placeholders(prompt: &str, more: &str) -> Vec<(usize, usize, String)> {
    let mut out = Vec::new();
    let mut from = 0;
    while let Some(i) = prompt[from..].find("{{") {
        let start = from + i;
        let Some(j) = prompt[start + 2..].find("}}") else {
            break;
        };
        let end = start + 2 + j + 2;
        let name = prompt[start + 2..end - 2].trim();
        if !name.is_empty()
            && name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || more.contains(c))
        {
            out.push((start, end, name.to_owned()));
            from = end;
        } else {
            from = start + 2;
        }
    }
    out
}

/// The prompt with every placeholder that has a value filled in. One without a value is left as written so a
/// missing value is plain to see in the preview.
pub fn render(prompt: &str, vars: &BTreeMap<String, String>) -> String {
    fill(prompt, "", |name| vars.get(name))
}

/// The text with every placeholder filled in that `value` knows. A name may also hold the characters of `more`.
pub fn fill<'a>(prompt: &str, more: &str, value: impl Fn(&str) -> Option<&'a String>) -> String {
    let mut out = String::with_capacity(prompt.len());
    let mut last = 0;
    for (start, end, name) in placeholders(prompt, more) {
        out.push_str(&prompt[last..start]);
        match value(&name) {
            Some(v) => out.push_str(v),
            None => out.push_str(&prompt[start..end]),
        }
        last = end;
    }
    out.push_str(&prompt[last..]);
    out
}

/// The placeholders a prompt takes that `vars` gives no value for.
pub fn missing(prompt: &str, vars: &BTreeMap<String, String>) -> Vec<String> {
    extract_variables(prompt)
        .into_iter()
        .filter(|v| !vars.contains_key(v))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_each_placeholder_once_in_order() {
        assert_eq!(
            extract_variables("Hi {{name}}, {{ city }} and {{name}} again"),
            vec!["name", "city"]
        );
        assert_eq!(
            extract_variables("{{ not valid }} {{}} {{ok_1}}"),
            vec!["ok_1"]
        );
        assert!(extract_variables("no placeholders").is_empty());
    }

    #[test]
    fn fills_in_known_values_and_leaves_unknown_ones() {
        let vars = BTreeMap::from([("name".to_owned(), "Asha".to_owned())]);
        assert_eq!(
            render("Hi {{ name }}, from {{city}}", &vars),
            "Hi Asha, from {{city}}"
        );
        assert_eq!(missing("Hi {{ name }}, from {{city}}", &vars), vec!["city"]);
        assert_eq!(render("{{ unclosed", &vars), "{{ unclosed");
    }
}
