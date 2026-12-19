//! Where a run stands, read from its steps alone: what runs next, what it waits for, and what a step can read. Nothing
//! is kept between wake-ups, so a run goes on after a restart exactly where it was.

use crate::drawing::{Drawing, Edge, Shape};
use crate::kinds;
use crate::store::{
    AGAIN, FAILED, LOOPING, RUNNING, Run, STOPPED, SUCCEEDED, Step, WAITING, iso, now,
};
use serde_json::{Map, Value, json};
use std::collections::HashMap;

/// What a run does next.
#[derive(Debug, Clone, PartialEq)]
pub enum Next {
    /// Run this step.
    Do { node: String, path: String },
    /// A "For each" finished an item: this is the item's result, or why it failed.
    Item {
        key: String,
        result: Result<Value, String>,
    },
    /// A worker has this step now, or had it when the portal stopped.
    Busy(String),
    /// Every open step waits for something.
    Wait,
    /// This step failed and nothing catches it.
    Failed(String),
    /// A "Finish" step was reached.
    Finish(String),
    /// Nothing is left; the last step that gave something.
    Done(Option<String>),
}

pub struct Board<'a> {
    pub drawing: &'a Drawing,
    pub shape: Shape,
    pub steps: HashMap<String, Step>,
}

/// How a step was left, for what comes after it.
enum State {
    Left(String),
    Skipped,
    Open,
}

/// `a[2]/b[0]/` as the loops and items it is in: `("a", 2, "")`, `("b", 0, "a[2]/")`.
fn frames(path: &str) -> Vec<(String, usize, String)> {
    let mut before = String::new();
    let mut out = Vec::new();
    for part in path.split('/').filter(|p| !p.is_empty()) {
        if let Some((id, index)) = part.trim_end_matches(']').split_once('[') {
            out.push((id.to_owned(), index.parse().unwrap_or(0), before.clone()));
        }
        before = format!("{before}{part}/");
    }
    out
}

impl<'a> Board<'a> {
    pub fn new(drawing: &'a Drawing, steps: Vec<Step>) -> Self {
        Self {
            drawing,
            shape: drawing.shape().unwrap_or_default(),
            steps: steps.into_iter().map(|s| (s.key.clone(), s)).collect(),
        }
    }

    pub fn next(&self) -> Next {
        self.level("", None)
    }

    /// Does the connection lead here: yes, no, or not known yet.
    fn arrives(e: &Edge, owner: Option<&str>, states: &HashMap<&str, State>) -> Option<bool> {
        if owner == Some(e.from.as_str()) && e.exit == "each" {
            return Some(true);
        }
        match states.get(e.from.as_str()) {
            Some(State::Left(exit)) => Some(*exit == e.exit),
            Some(State::Skipped) => Some(false),
            _ => None,
        }
    }

    /// Is the step reached, skipped, or not yet known?
    fn reached(
        &self,
        id: &str,
        owner: Option<&str>,
        states: &HashMap<&str, State>,
    ) -> Option<bool> {
        let node = self.drawing.node(id)?;
        if node.kind == "start" {
            return Some(true);
        }
        let arrivals: Vec<Option<bool>> = self
            .drawing
            .entering(id)
            .filter(|e| self.shape.owner.contains_key(&e.from))
            .map(|e| Self::arrives(e, owner, states))
            .collect();
        let any = arrivals.contains(&Some(true));
        let first =
            node.kind == "merge" && kinds::filled("merge", &node.config)["wait"] == json!("any");
        if first && any {
            return Some(true);
        }
        if arrivals.contains(&None) {
            return None;
        }
        Some(any)
    }

    fn level(&self, path: &str, owner: Option<&str>) -> Next {
        let mut states: HashMap<&str, State> = HashMap::new();
        let mut waiting = false;
        let mut last: Option<&Step> = None;
        let here = |id: &&String| self.shape.owner.get(*id).map(Option::as_deref) == Some(owner);
        for id in self.shape.order.iter().filter(here) {
            let key = format!("{path}{id}");
            let Some(step) = self.steps.get(&key) else {
                match self.reached(id, owner, &states) {
                    Some(true) => {
                        return Next::Do {
                            node: id.clone(),
                            path: path.to_owned(),
                        };
                    }
                    Some(false) => states.insert(id, State::Skipped),
                    None => states.insert(id, State::Open),
                };
                continue;
            };
            if let Some(exit) = step.left() {
                states.insert(id, State::Left(exit.to_owned()));
                if last.is_none_or(|l| step.seq > l.seq) && step.kind != "start" {
                    last = Some(step);
                }
                continue;
            }
            match step.status.as_str() {
                SUCCEEDED => return Next::Finish(key),
                FAILED => return Next::Failed(key),
                AGAIN => {
                    return Next::Do {
                        node: id.clone(),
                        path: path.to_owned(),
                    };
                }
                RUNNING => return Next::Busy(key),
                LOOPING => match self.item(step, &key) {
                    Next::Wait => waiting = true,
                    other => return other,
                },
                _ => {
                    debug_assert!([WAITING, STOPPED].contains(&step.status.as_str()));
                    waiting = true;
                }
            }
            states.insert(id, State::Open);
        }
        if waiting {
            Next::Wait
        } else {
            Next::Done(last.map(|s| s.key.clone()))
        }
    }

    /// Where the current item of a "For each" stands.
    fn item(&self, step: &Step, key: &str) -> Next {
        let index = step.output["index"].as_u64().unwrap_or(0);
        let keep_going = step.input["keepGoing"] == json!(true);
        match self.level(&format!("{key}[{index}]/"), Some(&step.node)) {
            Next::Done(last) => Next::Item {
                key: key.to_owned(),
                result: Ok(self.output(last.as_deref())),
            },
            Next::Failed(inner) if keep_going => Next::Item {
                key: key.to_owned(),
                result: Err(self.steps[&inner].error.clone()),
            },
            other => other,
        }
    }

    pub fn output(&self, key: Option<&str>) -> Value {
        key.and_then(|k| self.steps.get(k))
            .map_or(Value::Null, |s| s.output.clone())
    }

    /// What the steps at `path` can read.
    pub fn scope(&self, run: &Run, path: &str) -> Value {
        let mut steps = Map::new();
        let mut vars = Map::new();
        let mut done: Vec<&Step> = self.steps.values().filter(|s| s.left().is_some()).collect();
        done.sort_by_key(|s| s.seq);
        for s in done {
            if path.starts_with(&s.path) {
                steps.insert(s.node.clone(), s.output.clone());
            }
            if let (true, Some(o)) = (s.kind == "set_values", s.output.as_object()) {
                vars.extend(o.clone());
            }
        }
        let mut loops = Map::new();
        let (mut item, mut index) = (Value::Null, Value::Null);
        for (id, i, before) in frames(path) {
            let list = self.steps.get(&format!("{before}{id}"));
            item = list.map_or(Value::Null, |s| s.output["list"][i].clone());
            index = json!(i);
            loops.insert(id, json!({ "item": item, "index": index }));
        }
        let moment = iso(now());
        json!({
            "input": run.inputs, "event": run.event, "steps": steps, "vars": vars,
            "item": item, "index": index, "loops": loops,
            "now": moment, "today": moment.get(..10),
            "run": { "id": run.id, "startedBy": run.started_by, "person": run.person, "trigger": run.trigger,
                "test": run.test, "url": crate::runner::run_url(&run.org_id, &run.id) },
            "workflow": { "id": run.workflow, "name": run.name },
        })
    }

    /// How much text the run's steps hold.
    pub fn size(&self) -> usize {
        self.steps
            .values()
            .map(|s| s.output.to_string().len())
            .sum()
    }

    pub fn last_seq(&self) -> i64 {
        self.steps.values().map(|s| s.seq).max().unwrap_or(0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::drawing::tests::draw;

    fn step(
        key: &str,
        kind: &str,
        status: &str,
        exit: Option<&str>,
        seq: i64,
        output: Value,
    ) -> Step {
        let cut = key.rfind('/').map_or(0, |i| i + 1);
        Step {
            key: key.into(),
            path: key[..cut].into(),
            node: key[cut..].into(),
            kind: kind.into(),
            status: status.into(),
            exit: exit.map(str::to_owned),
            seq,
            output,
            ..Step::default()
        }
    }

    fn start() -> Step {
        step("start", "start", SUCCEEDED, Some("next"), 1, Value::Null)
    }

    fn ran(node: &str, path: &str) -> Next {
        Next::Do {
            node: node.into(),
            path: path.into(),
        }
    }

    #[test]
    fn follows_the_exit_that_was_taken() {
        let m = || json!({});
        let d = draw(
            &[
                ("c", "condition", m()),
                ("a", "notify", m()),
                ("b", "notify", m()),
                ("m", "merge", m()),
                ("z", "notify", m()),
            ],
            &["start>c", "c.yes>a", "c.no>b", "a>m", "b>m", "m>z"],
        );
        let at = |steps: Vec<Step>| Board::new(&d, steps).next();
        assert_eq!(at(vec![]), ran("start", ""));
        assert_eq!(at(vec![start()]), ran("c", ""));
        let c = step("c", "condition", SUCCEEDED, Some("no"), 2, Value::Null);
        assert_eq!(at(vec![start(), c.clone()]), ran("b", ""));
        let b = |status: &str, exit| step("b", "notify", status, exit, 3, json!("B"));
        assert_eq!(at(vec![start(), c.clone(), b(WAITING, None)]), Next::Wait);
        assert_eq!(
            at(vec![start(), c.clone(), b(RUNNING, None)]),
            Next::Busy("b".into())
        );
        assert_eq!(at(vec![start(), c.clone(), b(AGAIN, None)]), ran("b", ""));
        assert_eq!(
            at(vec![start(), c.clone(), b(FAILED, None)]),
            Next::Failed("b".into())
        );
        // The branch that did not run does not hold the merge up.
        let done = vec![start(), c, b(SUCCEEDED, Some("next"))];
        assert_eq!(at(done.clone()), ran("m", ""));
        let mut all = done;
        all.push(step("m", "merge", SUCCEEDED, Some("next"), 4, Value::Null));
        all.push(step("z", "notify", SUCCEEDED, Some("next"), 5, json!("Z")));
        assert_eq!(at(all), Next::Done(Some("z".into())));
    }

    #[test]
    fn merges_wait_for_every_branch_or_the_first() {
        let nodes = |wait: &str| {
            draw(
                &[
                    ("a", "notify", json!({})),
                    ("b", "notify", json!({})),
                    ("m", "merge", json!({ "wait": wait })),
                    ("f", "finish", json!({})),
                ],
                &["start>a", "start>b", "a>m", "b>m", "m>f"],
            )
        };
        let steps = || {
            vec![
                start(),
                step("a", "notify", SUCCEEDED, Some("next"), 2, Value::Null),
                step("b", "notify", WAITING, None, 3, Value::Null),
            ]
        };
        assert_eq!(Board::new(&nodes("all"), steps()).next(), Next::Wait);
        assert_eq!(Board::new(&nodes("any"), steps()).next(), ran("m", ""));
        let mut rest = steps();
        rest.push(step("m", "merge", SUCCEEDED, Some("next"), 4, Value::Null));
        rest.push(step("f", "finish", SUCCEEDED, None, 5, Value::Null));
        assert_eq!(
            Board::new(&nodes("any"), rest).next(),
            Next::Finish("f".into())
        );
    }

    #[test]
    fn goes_through_items() {
        let d = draw(
            &[
                ("l", "loop", json!({})),
                ("x", "set_values", json!({})),
                ("after", "notify", json!({})),
            ],
            &["start>l", "l.each>x", "l.done>after"],
        );
        let mut l = step(
            "l",
            "loop",
            LOOPING,
            None,
            2,
            json!({ "list": ["p", "q"], "index": 1 }),
        );
        let first = step(
            "l[0]/x",
            "set_values",
            SUCCEEDED,
            Some("next"),
            3,
            json!({ "v": 1 }),
        );
        let board = |l: &Step, more: Vec<Step>| {
            let mut all = vec![start(), l.clone(), first.clone()];
            all.extend(more);
            Board::new(&d, all)
        };
        assert_eq!(board(&l, vec![]).next(), ran("x", "l[1]/"));
        let second =
            |status: &str, exit| step("l[1]/x", "set_values", status, exit, 4, json!({ "v": 2 }));
        let done = board(&l, vec![second(SUCCEEDED, Some("next"))]);
        assert_eq!(
            done.next(),
            Next::Item {
                key: "l".into(),
                result: Ok(json!({ "v": 2 }))
            }
        );
        assert_eq!(board(&l, vec![second(WAITING, None)]).next(), Next::Wait);
        assert_eq!(
            board(&l, vec![second(FAILED, None)]).next(),
            Next::Failed("l[1]/x".into())
        );
        l.input = json!({ "keepGoing": true });
        assert!(matches!(
            board(&l, vec![second(FAILED, None)]).next(),
            Next::Item { result: Err(_), .. }
        ));
        // A step sees its own item, the steps around it and the values set so far.
        let run = Run {
            inputs: json!({ "a": 1 }),
            ..Run::default()
        };
        let scope = done.scope(&run, "l[1]/");
        assert_eq!(scope["item"], json!("q"));
        assert_eq!(scope["index"], json!(1));
        assert_eq!(scope["loops"]["l"]["item"], json!("q"));
        assert_eq!(scope["vars"]["v"], json!(2));
        assert_eq!(scope["steps"]["x"], json!({ "v": 2 }));
        assert_eq!(scope["input"]["a"], json!(1));
        assert!(done.scope(&run, "")["steps"].get("x").is_none());
        assert_eq!(done.last_seq(), 4);
        assert!(done.size() > 10);
        assert_eq!(
            frames("a[2]/b[0]/"),
            vec![
                ("a".into(), 2, String::new()),
                ("b".into(), 0, "a[2]/".into())
            ]
        );
    }
}
