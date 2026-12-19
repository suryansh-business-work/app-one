//! A workflow's drawing: its steps, the connections between them, what a run asks for, how it starts and its limits.
//! `check.rs` finds everything that would stop a run, so only a sound drawing goes live.

use crate::kinds;
use crate::values::{self, Rule};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, BTreeSet, HashMap};

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Node {
    pub id: String,
    pub kind: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
    #[serde(default)]
    pub config: Map<String, Value>,
}

impl Node {
    pub fn name(&self) -> String {
        if self.title.trim().is_empty() {
            kinds::kind(&self.kind).map_or_else(|| self.kind.clone(), |k| k.label.clone())
        } else {
            self.title.trim().to_owned()
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Edge {
    pub from: String,
    pub exit: String,
    pub to: String,
}

/// A value a run asks for before it starts.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Input {
    pub key: String,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub kind: String,
    #[serde(default)]
    pub required: bool,
    #[serde(default)]
    pub default: Value,
    #[serde(default)]
    pub options: Vec<String>,
    #[serde(default)]
    pub help: String,
}

/// Starts a run when an event of any portal arrives and its values meet the rules.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct EventStart {
    /// `crm.leads.created`.
    pub event: String,
    /// `all` or `any` of the rules.
    #[serde(default, rename = "match")]
    pub mode: String,
    #[serde(default)]
    pub rules: Vec<Rule>,
    /// At most one run per record.
    #[serde(default)]
    pub once: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Starts {
    /// Who may run it by hand: `everyone` (default), `admins` or `nobody`.
    #[serde(default)]
    pub by_hand: String,
    #[serde(default)]
    pub events: Vec<EventStart>,
}

/// 0 = the organization's own limit.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Limits {
    #[serde(default)]
    pub max_steps: i64,
    #[serde(default)]
    pub max_tokens: i64,
    #[serde(default)]
    pub runs_per_day: i64,
    /// Runs at the same time.
    #[serde(default)]
    pub at_once: i64,
    /// `queue` (default) or `skip`, when that many already run.
    #[serde(default)]
    pub when_busy: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Drawing {
    #[serde(default)]
    pub nodes: Vec<Node>,
    #[serde(default)]
    pub edges: Vec<Edge>,
    #[serde(default)]
    pub inputs: Vec<Input>,
    #[serde(default)]
    pub starts: Starts,
    #[serde(default)]
    pub limits: Limits,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Issue {
    /// The step, or "" for the workflow itself.
    pub node: String,
    /// `error` stops it going live; `warning` does not.
    pub level: &'static str,
    pub message: String,
}

pub fn issue(node: &str, message: impl Into<String>) -> Issue {
    Issue {
        node: node.into(),
        level: "error",
        message: message.into(),
    }
}

/// The order steps can run in, and the innermost `For each` every step belongs to.
#[derive(Debug, Clone, Default)]
pub struct Shape {
    pub order: Vec<String>,
    pub owner: HashMap<String, Option<String>>,
}

impl Drawing {
    /// A new workflow: only its start.
    pub fn blank() -> Self {
        Self {
            nodes: vec![Node {
                id: "start".into(),
                kind: "start".into(),
                x: 60.0,
                y: 80.0,
                ..Node::default()
            }],
            ..Self::default()
        }
    }

    pub fn node(&self, id: &str) -> Option<&Node> {
        self.nodes.iter().find(|n| n.id == id)
    }

    pub fn entering<'a>(&'a self, id: &'a str) -> impl Iterator<Item = &'a Edge> {
        self.edges.iter().filter(move |e| e.to == id)
    }

    pub fn out_of<'a>(&'a self, id: &'a str) -> impl Iterator<Item = &'a Edge> {
        self.edges.iter().filter(move |e| e.from == id)
    }

    pub fn start(&self) -> Option<&Node> {
        self.nodes.iter().find(|n| n.kind == "start")
    }

    /// Every step that can be reached from the start.
    fn reached(&self) -> BTreeSet<&str> {
        let mut reached = BTreeSet::new();
        let mut todo: Vec<&str> = self.start().map(|n| n.id.as_str()).into_iter().collect();
        while let Some(id) = todo.pop() {
            if reached.insert(id) {
                todo.extend(self.out_of(id).map(|e| e.to.as_str()));
            }
        }
        reached
    }

    /// The loop a connection leads into: the one whose "each item" exit it leaves, else the one its step is in.
    fn owner_after(&self, e: &Edge, shape: &Shape) -> Option<String> {
        if e.exit == "each" && self.node(&e.from).is_some_and(|n| n.kind == "loop") {
            return Some(e.from.clone());
        }
        shape.owner.get(&e.from).cloned().flatten()
    }

    /// The order and loops of the steps reached from the start, or the steps that make a circle or cross a loop.
    pub fn shape(&self) -> Result<Shape, Vec<Issue>> {
        let reached = self.reached();
        let edges: Vec<&Edge> = self
            .edges
            .iter()
            .filter(|e| reached.contains(e.from.as_str()))
            .collect();
        let mut left: Vec<&str> = self
            .nodes
            .iter()
            .map(|n| n.id.as_str())
            .filter(|id| reached.contains(id))
            .collect();
        let mut shape = Shape::default();
        let mut problems = Vec::new();
        while !left.is_empty() {
            let (ready, waiting): (Vec<&str>, Vec<&str>) = left.iter().partition(|id| {
                edges
                    .iter()
                    .all(|e| e.to != **id || shape.owner.contains_key(&e.from))
            });
            if ready.is_empty() {
                problems.extend(waiting.iter().map(|id| {
                    issue(
                        id,
                        "It is part of a circle. Use \"For each\" to repeat steps.",
                    )
                }));
                break;
            }
            for id in ready {
                let owners: BTreeSet<Option<String>> = edges
                    .iter()
                    .filter(|e| e.to == id)
                    .map(|e| self.owner_after(e, &shape))
                    .collect();
                if owners.len() > 1 {
                    problems.push(issue(
                        id,
                        "It is reached both from inside and from outside a \"For each\". Connect what comes after the loop to its \"done\" exit.",
                    ));
                }
                let owner = owners.into_iter().next().flatten();
                shape.order.push(id.to_owned());
                shape.owner.insert(id.to_owned(), owner);
            }
            left = waiting;
        }
        if problems.is_empty() {
            Ok(shape)
        } else {
            Err(problems)
        }
    }

    /// Drops what cannot be saved as it is (connections to steps that are gone, twice the same one).
    pub fn cleaned(mut self) -> Self {
        let ids: BTreeSet<String> = self.nodes.iter().map(|n| n.id.clone()).collect();
        let mut seen = BTreeSet::new();
        self.edges.retain(|e| {
            ids.contains(&e.from)
                && ids.contains(&e.to)
                && e.from != e.to
                && seen.insert((e.from.clone(), e.exit.clone(), e.to.clone()))
        });
        self
    }

    /// Lays the steps out in columns, in the order they run.
    pub fn tidy(&mut self) {
        let mut column: HashMap<String, usize> = HashMap::new();
        let mut order = self.shape().map(|s| s.order).unwrap_or_default();
        for id in &order {
            let before = self.entering(id).filter_map(|e| column.get(&e.from)).max();
            let here = before.map_or(0, |d| d + 1);
            column.insert(id.clone(), here);
        }
        let last = column.values().max().copied().unwrap_or(0) + 1;
        let loose: Vec<String> = self
            .nodes
            .iter()
            .map(|n| n.id.clone())
            .filter(|id| !column.contains_key(id))
            .collect();
        order.extend(loose);
        let mut rows: HashMap<usize, u32> = HashMap::new();
        for id in order {
            let col = column.get(&id).copied().unwrap_or(last);
            let row = rows.entry(col).or_default();
            if let Some(n) = self.nodes.iter_mut().find(|n| n.id == id) {
                n.x = 60.0 + f64::from(u32::try_from(col).unwrap_or(0)) * 270.0;
                n.y = 80.0 + f64::from(*row) * 130.0;
                *row += 1;
            }
        }
    }
}

/// One input from what was given: its value, or what to ask for instead.
fn read_input(kind: &str, options: &[String], v: &Value) -> Result<Value, &'static str> {
    let t = values::text_of(v).trim().to_owned();
    match kind {
        "number" if v.is_number() => Ok(v.clone()),
        "number" => match values::render("{{v | number}}", &json!({ "v": t })) {
            Value::Null => Err("Enter a number."),
            n => Ok(n),
        },
        "boolean" => Ok(json!(values::compare(v, "is_true", &Value::Null))),
        "date" if portal_engine::values::parse_date(&t).is_none() => {
            Err("Enter a date (YYYY-MM-DD).")
        }
        "email" if !portal_engine::values::is_email(&t) => Err("Enter an email address."),
        "select" if !options.contains(&t) => Err("Pick one of the choices."),
        _ if v.is_string() => Ok(json!(t)),
        _ => Ok(v.clone()),
    }
}

/// The run's inputs from what was filled in, or what is wrong with them by key.
pub fn read_inputs(
    d: &Drawing,
    given: &Map<String, Value>,
) -> Result<Map<String, Value>, BTreeMap<String, String>> {
    let mut out = Map::new();
    let mut wrong = BTreeMap::new();
    for i in &d.inputs {
        let v = given
            .get(&i.key)
            .filter(|v| !values::is_empty(v))
            .unwrap_or(&i.default);
        if values::is_empty(v) {
            if i.required {
                wrong.insert(i.key.clone(), "This is needed.".to_owned());
            }
            out.insert(i.key.clone(), Value::Null);
            continue;
        }
        match read_input(&i.kind, &i.options, v) {
            Ok(v) => {
                out.insert(i.key.clone(), v);
            }
            Err(why) => {
                wrong.insert(i.key.clone(), why.to_owned());
            }
        }
    }
    if wrong.is_empty() {
        Ok(out)
    } else {
        Err(wrong)
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;

    /// A drawing from a short notation: steps `(id, kind, config)` and connections `from.exit>to`.
    pub fn draw(nodes: &[(&str, &str, Value)], edges: &[&str]) -> Drawing {
        let mut d = Drawing::blank();
        for (id, kind, config) in nodes {
            d.nodes.push(Node {
                id: (*id).into(),
                kind: (*kind).into(),
                config: config.as_object().cloned().unwrap_or_default(),
                ..Node::default()
            });
        }
        for e in edges {
            let (from, to) = e.split_once('>').unwrap();
            let (from, exit) = from.split_once('.').unwrap_or((from, "next"));
            d.edges.push(Edge {
                from: from.into(),
                exit: exit.into(),
                to: to.into(),
            });
        }
        d
    }

    #[test]
    fn knows_its_loops() {
        let d = draw(
            &[
                ("loop", "loop", json!({})),
                ("body", "merge", json!({})),
                ("inner", "loop", json!({})),
                ("deep", "merge", json!({})),
                ("after", "merge", json!({})),
            ],
            &[
                "start>loop",
                "loop.each>body",
                "body>inner",
                "inner.each>deep",
                "loop.done>after",
            ],
        );
        let s = d.shape().unwrap();
        assert_eq!(s.owner["deep"].as_deref(), Some("inner"));
        assert_eq!(s.owner["inner"].as_deref(), Some("loop"));
        assert_eq!(s.owner["after"], None);
        assert_eq!(s.order.len(), 6);
    }

    #[test]
    fn reads_inputs() {
        let mut d = Drawing::blank();
        d.inputs = serde_json::from_value(json!([
            { "key": "name", "kind": "text", "required": true }, { "key": "n", "kind": "number", "default": 3 },
            { "key": "b", "kind": "boolean" }, { "key": "d", "kind": "date" }, { "key": "e", "kind": "email" },
            { "key": "s", "kind": "select", "options": ["x", "y"] }, { "key": "l", "kind": "longtext" }]))
        .unwrap();
        let read = |v: Value| read_inputs(&d, v.as_object().unwrap());
        let ok = read(
            json!({ "name": " Asha ", "b": "yes", "d": "2026-01-02", "e": "a@b.co", "s": "x", "l": [1] }),
        )
        .unwrap();
        assert_eq!(
            Value::Object(ok),
            json!({ "name": "Asha", "n": 3, "b": true, "d": "2026-01-02", "e": "a@b.co", "s": "x", "l": [1] })
        );
        assert_eq!(
            read(json!({ "name": "a", "n": "4.5" })).unwrap()["n"],
            json!(4.5)
        );
        let wrong = read(json!({ "n": "x", "d": "x", "e": "x", "s": "z" })).unwrap_err();
        assert_eq!(wrong.len(), 5);
    }

    #[test]
    fn cleans_and_tidies() {
        let m = || json!({});
        let mut d = draw(
            &[
                ("a", "merge", m()),
                ("b", "merge", m()),
                ("c", "merge", m()),
            ],
            &["start>a", "start>a", "start>b", "a>a", "a>gone"],
        )
        .cleaned();
        assert_eq!(d.edges.len(), 2);
        d.tidy();
        let at = |id: &str| d.node(id).map(|n| (n.x, n.y)).unwrap();
        assert_eq!(at("start"), (60.0, 80.0));
        assert_eq!(at("a"), (330.0, 80.0));
        assert_eq!(at("b"), (330.0, 210.0));
        assert_eq!(at("c"), (600.0, 80.0));
        assert_eq!(d.node("a").unwrap().name(), "Merge");
    }
}
