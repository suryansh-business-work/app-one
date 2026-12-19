//! Ready-made workflows to start from. They use only well-known fields of other portals, so they work for any business.

use crate::drawing::Drawing;
use serde::{Deserialize, Serialize};
use std::sync::LazyLock;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Template {
    pub id: String,
    pub name: String,
    pub description: String,
    pub goal: String,
    pub category: String,
    /// What has to be connected or filled in before it goes live.
    pub needs: Vec<String>,
    pub drawing: Drawing,
}

pub static TEMPLATES: LazyLock<Vec<Template>> = LazyLock::new(|| {
    let mut all: Vec<Template> = serde_json::from_str(include_str!("templates.json"))
        .expect("templates.json is checked by a test");
    for t in &mut all {
        t.drawing.tidy();
    }
    all
});

pub fn find(id: &str) -> Option<&'static Template> {
    TEMPLATES.iter().find(|t| t.id == id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::known;
    use crate::values::text_of;

    #[test]
    fn every_template_is_ready_to_go_live() {
        assert!(TEMPLATES.len() >= 6);
        for t in TEMPLATES.iter() {
            assert_eq!(crate::check::check(&t.drawing, &[]), vec![], "{}", t.id);
            assert!(
                !t.description.is_empty() && !t.needs.is_empty() && !t.goal.is_empty(),
                "{}",
                t.id
            );
            // Fields and events that exist.
            for n in t.drawing.nodes.iter().filter(|n| n.kind == "change_record") {
                let of = |k: &str| text_of(&n.config[k]);
                let m = known::module(&of("portal"), &of("module")).expect(&t.id);
                assert!(m.writable, "{}", t.id);
                for row in n.config["values"].as_array().unwrap() {
                    let key = text_of(&row["key"]);
                    assert!(m.fields.iter().any(|f| f.key == key), "{}: {key}", t.id);
                }
                if of("action") == "create" {
                    let given = n.config["values"].to_string();
                    for f in m.fields.iter().filter(|f| f.required) {
                        assert!(
                            given.contains(&format!("\"{}\"", f.key)),
                            "{}: {} is needed",
                            t.id,
                            f.key
                        );
                    }
                }
            }
            for e in &t.drawing.starts.events {
                let mut p = e.event.split('.');
                let m = known::module(p.next().unwrap(), p.next().unwrap()).expect(&t.id);
                for r in &e.rules {
                    assert!(
                        m.fields.iter().any(|f| f.key == r.left),
                        "{}: {}",
                        t.id,
                        r.left
                    );
                }
            }
            let text = serde_json::to_string(&t.drawing).unwrap();
            for part in text.split("event.values.").skip(1) {
                let key: String = part
                    .chars()
                    .take_while(char::is_ascii_alphanumeric)
                    .collect();
                let e = &t.drawing.starts.events[0].event;
                let mut p = e.split('.');
                let m = known::module(p.next().unwrap(), p.next().unwrap()).unwrap();
                assert!(
                    m.fields.iter().any(|f| f.key == key),
                    "{}: {e} has no {key}",
                    t.id
                );
            }
        }
        assert!(find("nope").is_none());
    }
}
