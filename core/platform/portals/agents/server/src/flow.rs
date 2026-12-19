//! What a bot is drawn as, the checks it passes before it goes live, and what each step does. Nothing here reads the
//! database or sends: the live engine (`engine.rs`) and the test run ([`simulate`]) walk the same steps.
//!
//! A graph is `{ "nodes": [{ "id", "kind", "x", "y", "config": {…} }], "edges": [{ "from", "exit", "to" }] }`: each
//! step has named exits (`next`, `yes`/`no`, `option:0`…, `route:0`…, `label:0`…, `other`, `timeout`, `failed`) and
//! each exit leads to at most one step. An exit that leads nowhere ends the run.

use portal_engine::values::{is_email, parse_date};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};

/// The most steps one run takes in a row before it is stopped as a loop.
pub const MAX_STEPS: usize = 100;
pub const MAX_NODES: usize = 100;
pub const MAX_ROUTES: usize = 10;
pub const MAX_WAIT_HOURS: f64 = 720.0;
/// How long a step waits for an answer when it does not say.
pub const WAIT_HOURS: f64 = 24.0;
pub const MAX_DELAY: f64 = 10_000.0;
/// How often a question is asked again when it does not say.
pub const RETRIES: i64 = 1;

/// What WhatsApp accepts.
pub const TEXT_MAX: usize = 4096;
pub const CAPTION_MAX: usize = 1024;
pub const BUTTONS_MAX: usize = 3;
pub const BUTTON_TITLE: usize = 20;
pub const ROWS_MAX: usize = 10;
pub const ROW_TITLE: usize = 24;
pub const ROW_ABOUT: usize = 72;
/// Free text is allowed this long after the person's last message; later only an approved template is.
pub const WINDOW_MS: i64 = 24 * 60 * 60 * 1000;
const WINDOW_MINUTES: f64 = 24.0 * 60.0;

pub const KINDS: [&str; 16] = [
    "trigger",
    "message",
    "buttons",
    "list",
    "question",
    "media",
    "template",
    "keywords",
    "condition",
    "set_variable",
    "delay",
    "ai_answer",
    "ai_sort",
    "tag",
    "handover",
    "end",
];
pub const ANSWERS: [&str; 6] = ["text", "number", "email", "phone", "date", "file"];
pub const MEDIA: [&str; 4] = ["image", "video", "audio", "document"];
pub const CONDITION_OPS: [&str; 6] = [
    "contains",
    "equals",
    "starts_with",
    "matches",
    "is_empty",
    "not_empty",
];
/// The variables every run has; the others are the answers it saves.
pub const BUILT_IN: [&str; 6] = [
    "message",
    "contact.name",
    "contact.phone",
    "number",
    "bot",
    "business",
];

pub type Vars = BTreeMap<String, String>;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Node {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub kind: String,
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
    #[serde(default)]
    pub config: Map<String, Value>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Edge {
    #[serde(default)]
    pub from: String,
    #[serde(default)]
    pub exit: String,
    #[serde(default)]
    pub to: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Graph {
    #[serde(default)]
    pub nodes: Vec<Node>,
    #[serde(default)]
    pub edges: Vec<Edge>,
}

impl Graph {
    /// A graph from its stored JSON text; an empty graph for blank or broken text.
    pub fn parse(text: &str) -> Self {
        serde_json::from_str(text).unwrap_or_default()
    }

    pub fn text(&self) -> String {
        serde_json::to_string(self).unwrap_or_default()
    }

    pub fn node(&self, id: &str) -> Option<&Node> {
        self.nodes.iter().find(|n| n.id == id)
    }

    pub fn trigger(&self) -> Option<&Node> {
        self.nodes.iter().find(|n| n.kind == "trigger")
    }

    pub fn next(&self, from: &str, exit: &str) -> Option<&Node> {
        self.edges
            .iter()
            .find(|e| e.from == from && e.exit == exit)
            .and_then(|e| self.node(&e.to))
    }

    /// Whether everything this bot sends first is an approved template, so it may write to someone whose last
    /// message is more than a day old (or who never wrote).
    pub fn opens_with_template(&self) -> bool {
        let Some(start) = self.trigger() else {
            return false;
        };
        let mut seen = HashSet::from([start.id.as_str()]);
        let mut queue = VecDeque::from([start]);
        let mut templates = 0;
        while let Some(node) = queue.pop_front() {
            match node.kind.as_str() {
                "template" => {
                    templates += 1;
                    continue;
                }
                "message" | "buttons" | "list" | "question" | "media" | "ai_answer" => {
                    return false;
                }
                "handover" if !s(&node.config, "text").is_empty() => return false,
                _ => {}
            }
            for e in self.edges.iter().filter(|e| e.from == node.id) {
                if let Some(to) = self.node(&e.to)
                    && seen.insert(to.id.as_str())
                {
                    queue.push_back(to);
                }
            }
        }
        templates > 0
    }
}

pub fn s(config: &Map<String, Value>, key: &str) -> String {
    config
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or_default()
        .to_owned()
}

fn n(config: &Map<String, Value>, key: &str) -> Option<f64> {
    match config.get(key) {
        Some(Value::Number(x)) => x.as_f64(),
        Some(Value::String(t)) => t.trim().parse().ok(),
        _ => None,
    }
}

fn blank(config: &Map<String, Value>, key: &str) -> bool {
    match config.get(key) {
        None | Some(Value::Null) => true,
        Some(Value::String(t)) => t.trim().is_empty(),
        _ => false,
    }
}

/// The lines of a text setting, without the empty ones.
pub fn lines(config: &Map<String, Value>, key: &str) -> Vec<String> {
    s(config, key)
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .map(str::to_owned)
        .collect()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Choice {
    pub id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
}

/// The choices of a buttons or list step: one a line, "Title | description". Their ids name the step, so a press on
/// an older question is not taken for an answer to this one.
pub fn choices(node: &Node) -> Vec<Choice> {
    lines(&node.config, "options")
        .iter()
        .enumerate()
        .map(|(i, l)| {
            let (title, about) = l.split_once('|').unwrap_or((l, ""));
            Choice {
                id: format!("{}:{i}", node.id),
                title: title.trim().to_owned(),
                description: about.trim().to_owned(),
            }
        })
        .collect()
}

/// A variable name: a letter or underscore, then up to 63 letters, digits or underscores.
pub fn valid_variable(name: &str) -> bool {
    let mut chars = name.chars();
    matches!(chars.next(), Some(c) if c.is_ascii_alphabetic() || c == '_')
        && name.len() <= 64
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

pub fn waits_for_reply(kind: &str) -> bool {
    matches!(kind, "buttons" | "list" | "question")
}

/// The exits a step has, in the order the builder lists them.
pub fn exits_of(node: &Node) -> Vec<String> {
    let numbered = |name: &str, count: usize, after: &[&str]| {
        (0..count)
            .map(|i| format!("{name}:{i}"))
            .chain(after.iter().map(|a| (*a).to_owned()))
            .collect()
    };
    match node.kind.as_str() {
        "condition" => vec!["yes".into(), "no".into()],
        "question" => vec!["next".into(), "other".into(), "timeout".into()],
        "buttons" | "list" => numbered("option", choices(node).len(), &["other", "timeout"]),
        "keywords" => numbered("route", lines(&node.config, "routes").len(), &["other"]),
        "ai_sort" => numbered("label", lines(&node.config, "labels").len(), &["other"]),
        "ai_answer" => vec!["next".into(), "failed".into()],
        "handover" | "end" => Vec::new(),
        _ => vec!["next".into()],
    }
}

/// One thing wrong with a bot; `node` is the step it is about, None for the bot as a whole.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Issue {
    pub node: Option<String>,
    pub message: String,
}

fn issue(node: Option<&str>, message: impl Into<String>) -> Issue {
    Issue {
        node: node.map(str::to_owned),
        message: message.into(),
    }
}

pub fn is_https(url: &str) -> bool {
    url.len() <= 2000
        && !url.contains(char::is_whitespace)
        && url.strip_prefix("https://").is_some_and(|rest| {
            rest.split(['/', '?', '#'])
                .next()
                .is_some_and(|h| !h.is_empty())
        })
}

fn check_choices(node: &Node, out: &mut Vec<String>) {
    let list = node.kind == "list";
    let (most, title) = if list {
        (ROWS_MAX, ROW_TITLE)
    } else {
        (BUTTONS_MAX, BUTTON_TITLE)
    };
    let all = choices(node);
    if all.is_empty() || all.len() > most {
        out.push(format!("Add 1 to {most} options, one a line"));
    }
    if all
        .iter()
        .any(|c| c.title.is_empty() || c.title.chars().count() > title)
    {
        out.push(format!("An option has at most {title} characters"));
    }
    if all
        .iter()
        .any(|c| c.description.chars().count() > ROW_ABOUT)
    {
        out.push(format!(
            "The text after | has at most {ROW_ABOUT} characters"
        ));
    }
    let mut seen = HashSet::new();
    if !all.iter().all(|c| seen.insert(c.title.to_lowercase())) {
        out.push("Two options are the same".into());
    }
    if list && s(&node.config, "button").chars().count() > BUTTON_TITLE {
        out.push(format!(
            "The list's button has at most {BUTTON_TITLE} characters"
        ));
    }
}

/// What is wrong with one step's settings.
fn check_node(node: &Node) -> Vec<String> {
    let c = &node.config;
    let mut out: Vec<String> = Vec::new();
    let text = |key: &str, max: usize, ask: &str, out: &mut Vec<String>| {
        let t = s(c, key);
        if t.is_empty() {
            out.push(ask.into());
        } else if t.chars().count() > max {
            out.push(format!("Keep the text under {max} characters"));
        }
    };
    if waits_for_reply(&node.kind) {
        text("text", CAPTION_MAX, "Write the question", &mut out);
        if !blank(c, "timeoutHours")
            && !n(c, "timeoutHours").is_some_and(|h| (1.0..=MAX_WAIT_HOURS).contains(&h))
        {
            out.push("Wait 1 to 720 hours for the answer".into());
        }
        if !blank(c, "retries")
            && !n(c, "retries").is_some_and(|r| r.fract() == 0.0 && (0.0..=5.0).contains(&r))
        {
            out.push("Ask again 0 to 5 times".into());
        }
        if !blank(c, "saveAs") && !valid_variable(&s(c, "saveAs")) {
            out.push("Name the answer with letters, numbers and underscores".into());
        }
    }
    match node.kind.as_str() {
        "message" => text("text", TEXT_MAX, "Write the message", &mut out),
        "buttons" | "list" => check_choices(node, &mut out),
        "question" => {
            if !ANSWERS.contains(&s(c, "answer").as_str()) {
                out.push("Pick what kind of answer it takes".into());
            }
            if blank(c, "saveAs") {
                out.push("Name the answer, so later steps can use it".into());
            }
        }
        "media" => {
            if !MEDIA.contains(&s(c, "mediaType").as_str()) {
                out.push("Pick the kind of file".into());
            }
            // A saved answer may hold the whole address; the live engine checks it again when it is filled in.
            let url = s(c, "url");
            let filled = placeholders(&url).iter().fold(url.clone(), |u, _| {
                match (u.find("{{"), u.find("}}")) {
                    (Some(a), Some(b)) if a < b => format!("{}x{}", &u[..a], &u[b + 2..]),
                    _ => u,
                }
            });
            if !url.starts_with("{{") && !is_https(&filled) {
                out.push("Enter the file's https:// address".into());
            }
            if s(c, "caption").chars().count() > CAPTION_MAX {
                out.push(format!("Keep the text under {CAPTION_MAX} characters"));
            }
        }
        "template" if s(c, "template").is_empty() => {
            out.push("Enter the approved template's name".into());
        }
        "keywords" => {
            let routes = lines(c, "routes");
            if routes.is_empty() || routes.len() > MAX_ROUTES {
                out.push("Add 1 to 10 lines of words".into());
            }
        }
        "condition" => {
            if s(c, "variable").is_empty() {
                out.push("Pick the variable to check".into());
            }
            let op = s(c, "operator");
            if !CONDITION_OPS.contains(&op.as_str()) {
                out.push("Pick how to compare".into());
            } else if !op.ends_with("empty") && blank(c, "value") {
                out.push("Enter the value to compare with".into());
            }
        }
        "set_variable" if !valid_variable(&s(c, "name")) => {
            out.push("Name the variable with letters, numbers and underscores".into());
        }
        "delay" => {
            if !n(c, "amount").is_some_and(|a| a.fract() == 0.0 && (1.0..=MAX_DELAY).contains(&a)) {
                out.push("Wait for a whole number from 1 to 10000".into());
            }
            if unit_minutes(&s(c, "unit")).is_none() {
                out.push("Pick a unit".into());
            }
        }
        "ai_answer" => {
            text(
                "instruction",
                TEXT_MAX,
                "Tell the model how to answer",
                &mut out,
            );
            if !blank(c, "saveAs") && !valid_variable(&s(c, "saveAs")) {
                out.push("Name the answer with letters, numbers and underscores".into());
            }
            if c.get("send") == Some(&Value::Bool(false)) && blank(c, "saveAs") {
                out.push("Send the answer or save it".into());
            }
        }
        "ai_sort" => {
            let labels = lines(c, "labels");
            if !(2..=MAX_ROUTES).contains(&labels.len()) {
                out.push("Add 2 to 10 labels, one a line".into());
            }
            if !blank(c, "saveAs") && !valid_variable(&s(c, "saveAs")) {
                out.push("Name the answer with letters, numbers and underscores".into());
            }
        }
        "tag" => {
            let tag = s(c, "tag");
            if tag.is_empty() || tag.chars().count() > 40 || tag.contains(',') {
                out.push("Enter one tag of at most 40 characters".into());
            }
        }
        "handover" => {
            if !blank(c, "hours") && !n(c, "hours").is_some_and(|h| (0.0..=168.0).contains(&h)) {
                out.push("Keep the bot quiet for 0 to 168 hours".into());
            }
            if s(c, "text").chars().count() > TEXT_MAX {
                out.push(format!("Keep the text under {TEXT_MAX} characters"));
            }
        }
        _ => {}
    }
    out
}

/// The texts of a step that may hold `{{ variables }}`.
const TEMPLATED: [&str; 9] = [
    "text",
    "retryText",
    "caption",
    "params",
    "value",
    "instruction",
    "note",
    "url",
    "tag",
];

/// The names between `{{` and `}}`.
pub fn placeholders(text: &str) -> Vec<String> {
    text.split("{{")
        .skip(1)
        .filter_map(|p| p.split_once("}}"))
        .map(|(name, _)| name.trim().to_owned())
        .collect()
}

fn check_variables(graph: &Graph, out: &mut Vec<Issue>) {
    let mut known: HashSet<String> = BUILT_IN.iter().map(|v| (*v).to_owned()).collect();
    for node in &graph.nodes {
        known.insert(s(&node.config, "saveAs"));
        if node.kind == "set_variable" {
            known.insert(s(&node.config, "name"));
        }
    }
    for node in &graph.nodes {
        let mut used: Vec<String> = TEMPLATED
            .iter()
            .flat_map(|k| placeholders(&s(&node.config, k)))
            .collect();
        if node.kind == "condition" {
            used.push(s(&node.config, "variable"));
        }
        let mut told = HashSet::new();
        for name in used {
            if !name.is_empty() && !known.contains(&name) && told.insert(name.clone()) {
                out.push(issue(
                    Some(&node.id),
                    format!("Nothing fills \"{name}\" in this bot"),
                ));
            }
        }
    }
}

/// Steps that send free text a day or more after the person's last message, at the latest they can run.
fn check_window(graph: &Graph, start: &Node, out: &mut Vec<Issue>) {
    let mut latest: HashMap<&str, f64> = HashMap::from([(start.id.as_str(), 0.0)]);
    let mut queue = VecDeque::from([start]);
    while let Some(node) = queue.pop_front() {
        let at = latest[node.id.as_str()];
        for e in graph.edges.iter().filter(|e| e.from == node.id) {
            let Some(to) = graph.node(&e.to) else {
                continue;
            };
            let spent = match (node.kind.as_str(), e.exit.as_str()) {
                (k, "timeout") if waits_for_reply(k) => {
                    at + n(&node.config, "timeoutHours").unwrap_or(WAIT_HOURS) * 60.0
                }
                (k, _) if waits_for_reply(k) => 0.0,
                ("delay", _) => {
                    at + n(&node.config, "amount").unwrap_or_default()
                        * unit_minutes(&s(&node.config, "unit")).unwrap_or_default()
                }
                _ => at,
            }
            .min(WINDOW_MINUTES);
            if latest.get(to.id.as_str()).is_none_or(|was| spent > *was) {
                latest.insert(&to.id, spent);
                queue.push_back(to);
            }
        }
    }
    for node in &graph.nodes {
        let speaks = matches!(
            node.kind.as_str(),
            "message" | "buttons" | "list" | "question" | "media"
        ) || (node.kind == "ai_answer"
            && node.config.get("send") != Some(&Value::Bool(false)))
            || (node.kind == "handover" && !s(&node.config, "text").is_empty());
        if speaks
            && latest
                .get(node.id.as_str())
                .is_some_and(|m| *m >= WINDOW_MINUTES)
        {
            out.push(issue(
                Some(&node.id),
                "This can come a day or more after the person's last message. WhatsApp only allows a template then",
            ));
        }
    }
}

/// Steps that lead back to themselves without ever waiting for the person.
fn check_loops(graph: &Graph, out: &mut Vec<Issue>) {
    for node in graph.nodes.iter().filter(|n| !waits_for_reply(&n.kind)) {
        let mut seen: HashSet<&str> = HashSet::new();
        let mut queue = VecDeque::from([node.id.as_str()]);
        while let Some(id) = queue.pop_front() {
            for e in graph.edges.iter().filter(|e| e.from == id) {
                if e.to == node.id {
                    out.push(issue(
                        Some(&node.id),
                        "This step comes back to itself without waiting for an answer",
                    ));
                    return;
                }
                let moves = graph
                    .node(&e.to)
                    .is_some_and(|to| !waits_for_reply(&to.kind));
                if moves && seen.insert(&e.to) {
                    queue.push_back(&e.to);
                }
            }
        }
    }
}

/// Everything that keeps a drawn bot from going live; empty when it may run.
pub fn validate(graph: &Graph) -> Vec<Issue> {
    let mut out = Vec::new();
    if graph.nodes.len() > MAX_NODES {
        out.push(issue(None, format!("A bot has at most {MAX_NODES} steps")));
    }
    let triggers: Vec<&Node> = graph.nodes.iter().filter(|n| n.kind == "trigger").collect();
    if triggers.len() != 1 {
        out.push(issue(None, "A bot has exactly one start"));
    }
    let mut seen = HashSet::new();
    for node in &graph.nodes {
        if node.id.is_empty()
            || node.id.len() > 64
            || node.id.contains(':')
            || !seen.insert(node.id.as_str())
        {
            out.push(issue(None, "Every step needs its own id"));
            continue;
        }
        if !KINDS.contains(&node.kind.as_str()) {
            out.push(issue(Some(&node.id), "This kind of step does not exist"));
            continue;
        }
        for m in check_node(node) {
            out.push(issue(Some(&node.id), m));
        }
    }
    let mut taken: HashSet<(&str, &str)> = HashSet::new();
    for e in &graph.edges {
        let Some(from) = graph.node(&e.from).filter(|_| graph.node(&e.to).is_some()) else {
            out.push(issue(
                graph.node(&e.from).map(|f| f.id.as_str()),
                "An arrow points at a step that no longer exists",
            ));
            continue;
        };
        if !exits_of(from).contains(&e.exit) {
            out.push(issue(
                Some(&e.from),
                "An arrow leaves from an exit this step does not have",
            ));
        }
        if !taken.insert((e.from.as_str(), e.exit.as_str())) {
            out.push(issue(Some(&e.from), "One exit leads to two steps"));
        }
    }
    check_variables(graph, &mut out);
    if let [start] = triggers.as_slice() {
        if graph.next(&start.id, "next").is_none() {
            out.push(issue(Some(&start.id), "Connect the start to a first step"));
        }
        let mut reached: HashSet<&str> = HashSet::from([start.id.as_str()]);
        let mut queue = VecDeque::from([start.id.as_str()]);
        while let Some(id) = queue.pop_front() {
            for e in graph.edges.iter().filter(|e| e.from == id) {
                if graph.node(&e.to).is_some() && reached.insert(e.to.as_str()) {
                    queue.push_back(e.to.as_str());
                }
            }
        }
        for node in &graph.nodes {
            if !reached.contains(node.id.as_str()) && !node.id.is_empty() {
                out.push(issue(
                    Some(&node.id),
                    "This step is not connected to the bot",
                ));
            }
        }
        check_loops(graph, &mut out);
        check_window(graph, start, &mut out);
    }
    out
}

// ---- Texts and words ----

/// `{{ name }}` filled in from `vars`. A name with no value becomes nothing (`keep`: stays as written, so a test run
/// shows it).
pub fn render(template: &str, vars: &Vars, keep: bool) -> String {
    let mut out = String::new();
    let mut rest = template;
    while let Some(start) = rest.find("{{") {
        out.push_str(&rest[..start]);
        let after = &rest[start + 2..];
        let Some(end) = after.find("}}") else {
            out.push_str(&rest[start..]);
            return out;
        };
        match vars.get(after[..end].trim()) {
            Some(v) => out.push_str(v),
            None if keep => out.push_str(&rest[start..start + end + 4]),
            None => {}
        }
        rest = &after[end + 2..];
    }
    out.push_str(rest);
    out
}

pub fn cut(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        text.to_owned()
    } else {
        let mut t: String = text.chars().take(max - 1).collect();
        t.push('…');
        t
    }
}

/// A condition step's test, without regard to letter case.
pub fn condition(op: &str, value: &str, target: &str) -> bool {
    let v = value.trim().to_lowercase();
    let t = target.trim().to_lowercase();
    match op {
        "contains" => v.contains(&t),
        "equals" => v == t,
        "starts_with" => v.starts_with(&t),
        "matches" => t
            .split(['|', ','])
            .map(str::trim)
            .filter(|x| !x.is_empty())
            .any(|x| v == x),
        "is_empty" => v.is_empty(),
        "not_empty" => !v.is_empty(),
        _ => false,
    }
}

/// The words of a message joined by one space, lower case, without punctuation. Marks inside a word (Hindi vowel
/// signs) stay.
pub fn words(text: &str) -> String {
    text.to_lowercase()
        .split(|c: char| c.is_whitespace() || c.is_ascii_punctuation() || "।؟،…“”‘’¿¡".contains(c))
        .filter(|w| !w.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

/// How well a message matches some trigger words: the length of the longest one found, and whether it is the whole
/// message. `exact` only takes a whole message.
pub fn keyword_score<'a>(
    keywords: impl Iterator<Item = &'a str>,
    message: &str,
    exact: bool,
) -> Option<(bool, usize)> {
    let said = words(message);
    let padded = format!(" {said} ");
    keywords
        .map(words)
        .filter(|k| !k.is_empty())
        .filter_map(|k| {
            if k == said {
                Some((true, k.len()))
            } else if !exact && padded.contains(&format!(" {k} ")) {
                Some((false, k.len()))
            } else {
                None
            }
        })
        .max()
}

/// The first line of words (comma separated) that a message names.
pub fn route(routes: &[String], message: &str) -> Option<usize> {
    routes
        .iter()
        .position(|r| keyword_score(r.split(','), message, false).is_some())
}

/// A phone number in E.164. With `strict` it must be written with its country code (`+91…` or `0091…`); a provider's
/// digits get the `+` they lack.
pub fn phone(text: &str, strict: bool) -> Option<String> {
    let t = text.trim();
    if t.chars()
        .any(|c| !(c.is_ascii_digit() || "+-(). ".contains(c)))
    {
        return None;
    }
    let mut digits: String = t.chars().filter(char::is_ascii_digit).collect();
    if !t.starts_with('+') {
        match digits.strip_prefix("00") {
            Some(rest) => digits = rest.to_owned(),
            None if strict => return None,
            None => {}
        }
    }
    ((8..=15).contains(&digits.len()) && !digits.starts_with('0')).then(|| format!("+{digits}"))
}

fn unit_minutes(unit: &str) -> Option<f64> {
    match unit {
        "minutes" => Some(1.0),
        "hours" => Some(60.0),
        "days" => Some(1440.0),
        _ => None,
    }
}

// ---- Steps ----

/// One message a step sends.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Out {
    pub kind: &'static str,
    pub body: String,
    pub template: String,
    pub choices: Vec<Choice>,
    /// The text on a list's button.
    pub button: String,
    pub media_url: String,
    pub media_type: String,
}

impl Out {
    pub fn text(body: &str) -> Self {
        Self {
            kind: "text",
            body: cut(body, TEXT_MAX),
            ..Self::default()
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Effect {
    Send(Out),
    Tag { add: bool, tag: String },
}

/// What the model is asked.
#[derive(Debug, Clone, PartialEq)]
pub enum AiNeed {
    Answer { instruction: String },
    Sort { labels: Vec<String> },
}

#[derive(Debug, Clone, PartialEq)]
pub enum Next {
    /// Leave by this exit.
    Go(String),
    /// Wait for the person, at most this long (ms).
    Reply(i64),
    /// Go on by itself after this long (ms).
    Delay(i64),
    Ai(AiNeed),
    /// Give the chat to a person: the note and the hours the bot stays quiet (None: as the bot is set).
    Handover {
        note: String,
        hours: Option<f64>,
    },
    End,
}

#[allow(clippy::cast_possible_truncation)]
fn ms(minutes: f64) -> i64 {
    (minutes * 60_000.0) as i64
}

/// What a step does when the run reaches it. `keep` leaves unknown variables as written (a test run).
pub fn enter(node: &Node, vars: &mut Vars, keep: bool) -> (Vec<Effect>, Next) {
    let c = &node.config;
    let text = |key: &str| render(&s(c, key), vars, keep);
    let next = || Next::Go("next".into());
    let wait = || {
        Next::Reply(ms(n(c, "timeoutHours")
            .unwrap_or(WAIT_HOURS)
            .clamp(1.0, MAX_WAIT_HOURS)
            * 60.0))
    };
    match node.kind.as_str() {
        "message" => (vec![Effect::Send(Out::text(&text("text")))], next()),
        "question" => (vec![Effect::Send(Out::text(&text("text")))], wait()),
        "buttons" => (
            vec![Effect::Send(Out {
                kind: "buttons",
                body: cut(&text("text"), CAPTION_MAX),
                choices: choices(node)
                    .into_iter()
                    .map(|c| Choice {
                        description: String::new(),
                        ..c
                    })
                    .collect(),
                ..Out::default()
            })],
            wait(),
        ),
        "list" => (
            vec![Effect::Send(Out {
                kind: "list",
                body: cut(&text("text"), CAPTION_MAX),
                choices: choices(node),
                button: Some(s(c, "button"))
                    .filter(|b| !b.is_empty())
                    .unwrap_or_else(|| "Choose".into()),
                ..Out::default()
            })],
            wait(),
        ),
        "media" => (
            vec![Effect::Send(Out {
                kind: "media",
                body: cut(&text("caption"), CAPTION_MAX),
                media_url: text("url"),
                media_type: s(c, "mediaType"),
                ..Out::default()
            })],
            next(),
        ),
        "template" => {
            // Each line fills one parameter, so a value is one line and never empty.
            let params: Vec<String> = lines(c, "params")
                .iter()
                .map(|p| {
                    let one = render(p, vars, keep)
                        .split_whitespace()
                        .collect::<Vec<_>>()
                        .join(" ");
                    if one.is_empty() { "-".into() } else { one }
                })
                .collect();
            (
                vec![Effect::Send(Out {
                    kind: "template",
                    template: s(c, "template"),
                    body: params.join("\n"),
                    media_url: render(&s(c, "url"), vars, keep),
                    ..Out::default()
                })],
                next(),
            )
        }
        "keywords" => {
            let message = vars.get("message").cloned().unwrap_or_default();
            let exit = route(&lines(c, "routes"), &message)
                .map_or_else(|| "other".to_owned(), |i| format!("route:{i}"));
            (vec![], Next::Go(exit))
        }
        "condition" => {
            let value = vars.get(&s(c, "variable")).cloned().unwrap_or_default();
            let yes = condition(&s(c, "operator"), &value, &text("value"));
            (vec![], Next::Go(if yes { "yes" } else { "no" }.into()))
        }
        "set_variable" => {
            let value = text("value");
            vars.insert(s(c, "name"), cut(&value, TEXT_MAX));
            (vec![], next())
        }
        "delay" => (
            vec![],
            Next::Delay(ms(
                n(c, "amount").unwrap_or(1.0) * unit_minutes(&s(c, "unit")).unwrap_or(1.0)
            )),
        ),
        "ai_answer" => (
            vec![],
            Next::Ai(AiNeed::Answer {
                instruction: text("instruction"),
            }),
        ),
        "ai_sort" => (
            vec![],
            Next::Ai(AiNeed::Sort {
                labels: lines(c, "labels"),
            }),
        ),
        "tag" => {
            let tag: String = text("tag").replace(',', " ").chars().take(40).collect();
            let tag = tag.trim().to_owned();
            let add = s(c, "action") != "remove";
            let effects = if tag.is_empty() {
                vec![]
            } else {
                vec![Effect::Tag { add, tag }]
            };
            (effects, next())
        }
        "handover" => {
            let said = text("text");
            let effects = if said.is_empty() {
                vec![]
            } else {
                vec![Effect::Send(Out::text(&said))]
            };
            (
                effects,
                Next::Handover {
                    note: text("note"),
                    hours: n(c, "hours"),
                },
            )
        }
        "end" => (vec![], Next::End),
        // The trigger.
        _ => (vec![], next()),
    }
}

/// What the model answered: the message to send and the exit.
pub fn after_ai(node: &Node, answer: &str, vars: &mut Vars) -> (Vec<Effect>, String) {
    let c = &node.config;
    let name = s(c, "saveAs");
    if node.kind == "ai_sort" {
        let labels = lines(c, "labels");
        let said = words(answer);
        let hit = labels
            .iter()
            .position(|l| words(l) == said)
            .or_else(|| route(&labels, answer));
        let label = hit.map_or("other", |i| labels[i].as_str()).to_owned();
        if !name.is_empty() {
            vars.insert(name, label);
        }
        return (
            vec![],
            hit.map_or_else(|| "other".into(), |i| format!("label:{i}")),
        );
    }
    let text = cut(answer.trim(), TEXT_MAX);
    if !name.is_empty() {
        vars.insert(name, text.clone());
    }
    let effects = if c.get("send") == Some(&Value::Bool(false)) {
        vec![]
    } else {
        vec![Effect::Send(Out::text(&text))]
    };
    (effects, "next".into())
}

/// A person's answer to a waiting step.
#[derive(Debug, Clone, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Reply {
    pub text: String,
    /// The pressed button or list row.
    pub reply_id: String,
    /// The address of a file they sent, or what is known of it.
    pub file: String,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Heard {
    Go(String),
    /// Not an answer: ask once more with these messages.
    Again(Vec<Out>),
}

fn answer_of(kind: &str, reply: &Reply) -> Option<String> {
    let t = reply.text.trim();
    match kind {
        "file" => Some(reply.file.clone()).filter(|f| !f.is_empty()),
        "number" => {
            let plain: String = t.chars().filter(|c| !matches!(c, ',' | ' ')).collect();
            plain
                .parse::<f64>()
                .ok()
                .filter(|x| x.is_finite())
                .map(|_| plain)
        }
        "email" => Some(t.to_lowercase()).filter(|e| is_email(e)),
        "phone" => phone(t, false).map(|e| {
            if t.starts_with('+') || t.starts_with("00") {
                e
            } else {
                e.trim_start_matches('+').to_owned()
            }
        }),
        "date" => {
            let parts: Vec<&str> = t.split(['-', '/', '.']).map(str::trim).collect();
            let iso = match parts.as_slice() {
                [y, m, d] if y.len() == 4 => format!("{y}-{m:0>2}-{d:0>2}"),
                [d, m, y] if y.len() == 4 => format!("{y}-{m:0>2}-{d:0>2}"),
                _ => return None,
            };
            parse_date(&iso).map(|_| iso)
        }
        _ => Some(t.to_owned()).filter(|t| !t.is_empty()),
    }
}

fn hint(kind: &str) -> &'static str {
    match kind {
        "file" => "Please send a file.",
        "number" => "Please answer with a number.",
        "email" => "Please send an email address, like name@example.com.",
        "phone" => "Please send a phone number.",
        "date" => "Please send a date, like 25/12/2026.",
        "buttons" | "list" => "Please choose one of the options.",
        _ => "Please write your answer.",
    }
}

/// What a waiting step makes of the person's answer. `tries` is how often it was asked again already.
pub fn hear(node: &Node, reply: &Reply, tries: i64, vars: &mut Vars, keep: bool) -> Heard {
    let c = &node.config;
    let name = s(c, "saveAs");
    let kind;
    if node.kind == "question" {
        kind = s(c, "answer");
        if let Some(a) = answer_of(&kind, reply) {
            vars.insert(name, cut(&a, TEXT_MAX));
            return Heard::Go("next".into());
        }
    } else {
        kind = node.kind.clone();
        let all = choices(node);
        let said = words(&reply.text);
        let hit = all
            .iter()
            .position(|c| c.id == reply.reply_id)
            .or_else(|| {
                all.iter()
                    .position(|c| !said.is_empty() && words(&c.title) == said)
            })
            .or_else(|| {
                said.parse::<usize>()
                    .ok()
                    .filter(|i| (1..=all.len()).contains(i))
                    .map(|i| i - 1)
            });
        if let Some(i) = hit {
            if !name.is_empty() {
                vars.insert(name, all[i].title.clone());
            }
            return Heard::Go(format!("option:{i}"));
        }
    }
    #[allow(clippy::cast_possible_truncation)]
    let retries = n(c, "retries").map_or(RETRIES, |r| r as i64);
    if tries >= retries {
        return Heard::Go("other".into());
    }
    let said = render(&s(c, "retryText"), vars, keep);
    let said = if said.is_empty() {
        hint(&kind).to_owned()
    } else {
        said
    };
    let mut out = vec![Out::text(&said)];
    if node.kind != "question" {
        for e in enter(node, vars, keep).0 {
            if let Effect::Send(o) = e {
                out = vec![Out {
                    body: cut(&format!("{said}\n\n{}", o.body), CAPTION_MAX),
                    ..o
                }];
            }
        }
    }
    Heard::Again(out)
}

// ---- A test run ----

/// What a test run starts from.
#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
#[schemars(crate = "schemars")]
pub struct TestInput {
    /// The contact's name.
    pub name: String,
    /// The contact's phone number.
    pub phone: String,
    /// The first message.
    pub text: String,
    /// The answers the contact gives, in order, when the bot waits for one.
    pub replies: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Step {
    pub node: String,
    pub kind: String,
    pub exit: Option<String>,
    pub notes: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct TestRun {
    /// completed, waiting, handover or failed.
    pub status: &'static str,
    pub steps: Vec<Step>,
    pub vars: Vars,
    pub error: Option<String>,
}

/// What a message says, in one line of text.
pub fn describe(o: &Out) -> String {
    let titles = o
        .choices
        .iter()
        .map(|c| format!("[{}]", c.title))
        .collect::<Vec<_>>()
        .join(" ");
    match o.kind {
        "template" => format!("Template {}: {}", o.template, o.body.replace('\n', ", ")),
        "media" => format!("{} {} {}", o.media_type, o.media_url, o.body)
            .trim()
            .to_owned(),
        _ => format!("{} {titles}", o.body).trim().to_owned(),
    }
}

fn notes_of(effects: &[Effect]) -> Vec<String> {
    effects
        .iter()
        .map(|e| match e {
            Effect::Send(o) => format!("Sends: {}", describe(o)),
            Effect::Tag { add: true, tag } => format!("Adds the tag {tag}"),
            Effect::Tag { tag, .. } => format!("Takes away the tag {tag}"),
        })
        .collect()
}

/// Walks a bot without sending anything or calling a model: an AI step writes a marked placeholder (a sorting step
/// takes the first label the message names), a delay is skipped and a question takes the next sample answer.
pub fn simulate(graph: &Graph, input: &TestInput, mut vars: Vars) -> TestRun {
    vars.insert("message".into(), input.text.clone());
    vars.insert("contact.name".into(), input.name.clone());
    vars.insert("contact.phone".into(), input.phone.clone());
    let mut replies = input.replies.iter();
    let mut steps: Vec<Step> = Vec::new();
    let mut at = graph.trigger();
    if at.is_none() {
        return TestRun {
            status: "failed",
            steps,
            vars,
            error: Some("A bot has exactly one start".into()),
        };
    }
    while let Some(node) = at {
        if steps.len() >= MAX_STEPS {
            return TestRun {
                status: "failed",
                steps,
                vars,
                error: Some(format!(
                    "Stopped after {MAX_STEPS} steps: the bot goes round in a loop"
                )),
            };
        }
        let (effects, next) = enter(node, &mut vars, true);
        let mut notes = notes_of(&effects);
        let mut status = None;
        let exit = match next {
            Next::Go(exit) => Some(exit),
            Next::Delay(_) => {
                notes.push(format!(
                    "Waits {} {} (skipped in a test)",
                    n(&node.config, "amount").unwrap_or(1.0),
                    s(&node.config, "unit")
                ));
                Some("next".to_owned())
            }
            Next::Ai(AiNeed::Answer { instruction }) => {
                let (e, exit) = after_ai(node, &format!("[AI answer: {instruction}]"), &mut vars);
                notes.push("A test does not ask the model".into());
                notes.extend(notes_of(&e));
                Some(exit)
            }
            Next::Ai(AiNeed::Sort { labels }) => {
                let message = vars.get("message").cloned().unwrap_or_default();
                let guess = route(&labels, &message).map_or("other", |i| labels[i].as_str());
                notes.push(format!("A test does not ask the model; takes \"{guess}\""));
                Some(after_ai(node, guess, &mut vars).1)
            }
            Next::Reply(_) => {
                let mut tries = 0;
                loop {
                    let Some(r) = replies.next() else {
                        notes.push("Waits for an answer".into());
                        status = Some("waiting");
                        break None;
                    };
                    notes.push(format!("They answer: {r}"));
                    vars.insert("message".into(), r.clone());
                    let reply = Reply {
                        text: r.clone(),
                        file: if is_https(r) {
                            r.clone()
                        } else {
                            String::new()
                        },
                        ..Reply::default()
                    };
                    match hear(node, &reply, tries, &mut vars, true) {
                        Heard::Go(exit) => break Some(exit),
                        Heard::Again(outs) => {
                            tries += 1;
                            notes.extend(outs.iter().map(|o| format!("Sends: {}", describe(o))));
                        }
                    }
                }
            }
            Next::Handover { note, .. } => {
                notes.push(
                    format!("Gives the chat to a person {note}")
                        .trim()
                        .to_owned(),
                );
                status = Some("handover");
                None
            }
            Next::End => None,
        };
        steps.push(Step {
            node: node.id.clone(),
            kind: node.kind.clone(),
            exit: exit.clone(),
            notes,
        });
        if let Some(status) = status {
            return TestRun {
                status,
                steps,
                vars,
                error: None,
            };
        }
        at = exit.and_then(|e| graph.next(&node.id, &e));
    }
    TestRun {
        status: "completed",
        steps,
        vars,
        error: None,
    }
}

/// What a new bot starts with: a welcome with three buttons and a way to a person.
pub fn starter() -> Graph {
    let node = |id: &str, kind: &str, x: f64, y: f64, config: Value| Node {
        id: id.into(),
        kind: kind.into(),
        x,
        y,
        config: config.as_object().cloned().unwrap_or_default(),
    };
    let edge = |from: &str, exit: &str, to: &str| Edge {
        from: from.into(),
        exit: exit.into(),
        to: to.into(),
    };
    Graph {
        nodes: vec![
            node("start", "trigger", 40.0, 40.0, serde_json::json!({})),
            node(
                "menu",
                "buttons",
                300.0,
                40.0,
                serde_json::json!({ "text": "Hello {{ contact.name }}! How can we help?", "options": "Ask a question\nTalk to a person" }),
            ),
            node(
                "ask",
                "question",
                580.0,
                20.0,
                serde_json::json!({ "text": "Sure, what would you like to know?", "answer": "text", "saveAs": "question" }),
            ),
            node(
                "person",
                "handover",
                860.0,
                160.0,
                serde_json::json!({ "text": "Thank you. A person will answer you here soon.", "note": "{{ question }}" }),
            ),
        ],
        edges: vec![
            edge("start", "next", "menu"),
            edge("menu", "option:0", "ask"),
            edge("menu", "option:1", "person"),
            edge("menu", "other", "person"),
            edge("ask", "next", "person"),
        ],
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn graph(nodes: Value, edges: Value) -> Graph {
        let edges: Vec<Value> = edges
            .as_array()
            .unwrap()
            .iter()
            .map(|e| json!({ "from": e[0], "exit": e[1], "to": e[2] }))
            .collect();
        let nodes: Vec<Value> = nodes
            .as_array()
            .unwrap()
            .iter()
            .map(|n| json!({ "id": n[0], "kind": n[1], "config": n[2] }))
            .collect();
        Graph::parse(&json!({ "nodes": nodes, "edges": edges }).to_string())
    }

    fn one(kind: &str, config: Value) -> Node {
        Node {
            id: "n".into(),
            kind: kind.into(),
            config: config.as_object().unwrap().clone(),
            ..Node::default()
        }
    }

    fn messages(g: &Graph) -> Vec<String> {
        validate(g).into_iter().map(|i| i.message).collect()
    }

    fn vars(all: &[(&str, &str)]) -> Vars {
        all.iter()
            .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
            .collect()
    }

    fn says(text: &str) -> Reply {
        Reply {
            text: text.into(),
            ..Reply::default()
        }
    }

    #[test]
    fn the_starter_is_ready_to_go_live() {
        assert_eq!(validate(&starter()), []);
        assert!(!starter().opens_with_template());
    }

    #[test]
    fn a_graph_reads_back_and_broken_text_is_empty() {
        let g = starter();
        assert_eq!(Graph::parse(&g.text()), g);
        assert_eq!(Graph::parse("{nope"), Graph::default());
    }

    #[test]
    fn every_step_is_checked() {
        for (kind, config, want) in [
            ("message", json!({}), "Write the message"),
            (
                "message",
                json!({ "text": "x".repeat(4097) }),
                "Keep the text under 4096 characters",
            ),
            ("buttons", json!({ "options": "A" }), "Write the question"),
            (
                "buttons",
                json!({ "text": "t", "options": "" }),
                "Add 1 to 3 options, one a line",
            ),
            (
                "buttons",
                json!({ "text": "t", "options": "A\nB\nC\nD" }),
                "Add 1 to 3 options, one a line",
            ),
            (
                "buttons",
                json!({ "text": "t", "options": "A title of over twenty" }),
                "An option has at most 20 characters",
            ),
            (
                "buttons",
                json!({ "text": "t", "options": "Yes\nyes" }),
                "Two options are the same",
            ),
            (
                "list",
                json!({ "text": "t", "options": format!("A | {}", "x".repeat(73)) }),
                "The text after | has at most 72 characters",
            ),
            (
                "list",
                json!({ "text": "t", "options": "A", "button": "x".repeat(21) }),
                "The list's button has at most 20 characters",
            ),
            (
                "question",
                json!({ "text": "t", "answer": "poem", "saveAs": "a" }),
                "Pick what kind of answer it takes",
            ),
            (
                "question",
                json!({ "text": "t", "answer": "text" }),
                "Name the answer, so later steps can use it",
            ),
            (
                "question",
                json!({ "text": "t", "answer": "text", "saveAs": "a b" }),
                "Name the answer with letters, numbers and underscores",
            ),
            (
                "question",
                json!({ "text": "t", "answer": "text", "saveAs": "a", "timeoutHours": 800 }),
                "Wait 1 to 720 hours for the answer",
            ),
            (
                "question",
                json!({ "text": "t", "answer": "text", "saveAs": "a", "retries": "9" }),
                "Ask again 0 to 5 times",
            ),
            (
                "media",
                json!({ "url": "https://x.test/a.png" }),
                "Pick the kind of file",
            ),
            (
                "media",
                json!({ "mediaType": "image", "url": "http://x.test" }),
                "Enter the file's https:// address",
            ),
            (
                "media",
                json!({ "mediaType": "image", "url": "https://x.test", "caption": "x".repeat(1025) }),
                "Keep the text under 1024 characters",
            ),
            ("template", json!({}), "Enter the approved template's name"),
            ("keywords", json!({}), "Add 1 to 10 lines of words"),
            ("condition", json!({}), "Pick the variable to check"),
            ("condition", json!({}), "Pick how to compare"),
            (
                "condition",
                json!({ "variable": "message", "operator": "equals" }),
                "Enter the value to compare with",
            ),
            (
                "set_variable",
                json!({ "name": "1a" }),
                "Name the variable with letters, numbers and underscores",
            ),
            (
                "delay",
                json!({ "amount": 1.5 }),
                "Wait for a whole number from 1 to 10000",
            ),
            ("delay", json!({ "amount": 1 }), "Pick a unit"),
            ("ai_answer", json!({}), "Tell the model how to answer"),
            (
                "ai_answer",
                json!({ "instruction": "i", "send": false }),
                "Send the answer or save it",
            ),
            (
                "ai_answer",
                json!({ "instruction": "i", "saveAs": "-" }),
                "Name the answer with letters, numbers and underscores",
            ),
            (
                "ai_sort",
                json!({ "labels": "a" }),
                "Add 2 to 10 labels, one a line",
            ),
            (
                "ai_sort",
                json!({ "labels": "a\nb", "saveAs": "-" }),
                "Name the answer with letters, numbers and underscores",
            ),
            (
                "tag",
                json!({ "tag": "a,b" }),
                "Enter one tag of at most 40 characters",
            ),
            (
                "handover",
                json!({ "hours": 200 }),
                "Keep the bot quiet for 0 to 168 hours",
            ),
            (
                "handover",
                json!({ "text": "x".repeat(5000) }),
                "Keep the text under 4096 characters",
            ),
        ] {
            assert!(
                check_node(&one(kind, config.clone())).contains(&want.to_owned()),
                "{kind} {config}: {:?}",
                check_node(&one(kind, config.clone()))
            );
        }
        for kind in KINDS {
            let _ = check_node(&one(kind, json!({})));
        }
    }

    #[test]
    fn the_drawing_is_checked() {
        assert_eq!(messages(&Graph::default()), ["A bot has exactly one start"]);
        let g = graph(
            json!([["a", "trigger", {}], ["b", "message", { "text": "hi {{ who }}" }], ["c", "end", {}], ["d", "dance", {}], ["b", "end", {}], ["x:1", "end", {}]]),
            json!([
                ["a", "next", "b"],
                ["a", "next", "d"],
                ["b", "yes", "d"],
                ["b", "next", "gone"],
                ["gone", "next", "a"]
            ]),
        );
        let all = messages(&g);
        for want in [
            "Every step needs its own id",
            "This kind of step does not exist",
            "An arrow points at a step that no longer exists",
            "An arrow leaves from an exit this step does not have",
            "One exit leads to two steps",
            "Nothing fills \"who\" in this bot",
            "This step is not connected to the bot",
        ] {
            assert!(all.contains(&want.to_owned()), "{want}: {all:?}");
        }
        let lonely = graph(json!([["a", "trigger", {}]]), json!([]));
        assert_eq!(messages(&lonely), ["Connect the start to a first step"]);
        let many = Graph {
            nodes: (0..=MAX_NODES)
                .map(|i| Node {
                    id: i.to_string(),
                    ..one("end", json!({}))
                })
                .collect(),
            edges: vec![],
        };
        assert!(messages(&many).contains(&"A bot has at most 100 steps".to_owned()));
    }

    #[test]
    fn a_loop_must_wait_for_the_person() {
        let nodes = json!([["a", "trigger", {}], ["b", "message", { "text": "hi" }], ["c", "message", { "text": "again" }]]);
        let g = graph(
            nodes,
            json!([["a", "next", "b"], ["b", "next", "c"], ["c", "next", "b"]]),
        );
        assert_eq!(
            messages(&g),
            ["This step comes back to itself without waiting for an answer"]
        );
        let g = graph(
            json!([["a", "trigger", {}], ["b", "message", { "text": "hi" }], ["q", "question", { "text": "?", "answer": "text", "saveAs": "x" }]]),
            json!([["a", "next", "b"], ["b", "next", "q"], ["q", "next", "b"]]),
        );
        assert_eq!(messages(&g), Vec::<String>::new());
    }

    #[test]
    fn free_text_a_day_later_is_refused() {
        let day = |kind: &str, config: Value, last: Value| {
            graph(
                json!([
                    ["a", "trigger", {}],
                    ["b", kind, config],
                    ["c", last[0], last[1]]
                ]),
                json!([
                    ["a", "next", "b"],
                    ["b", if kind == "delay" { "next" } else { "timeout" }, "c"]
                ]),
            )
        };
        let late = "This can come a day or more after the person's last message. WhatsApp only allows a template then";
        let text = json!(["message", { "text": "still there?" }]);
        let two_days = json!({ "amount": 2, "unit": "days" });
        assert_eq!(
            messages(&day("delay", two_days.clone(), text.clone())),
            [late]
        );
        assert_eq!(
            messages(&day(
                "delay",
                json!({ "amount": 5, "unit": "hours" }),
                text.clone()
            )),
            Vec::<String>::new()
        );
        assert_eq!(
            messages(&day(
                "delay",
                two_days,
                json!(["template", { "template": "reminder" }])
            )),
            Vec::<String>::new()
        );
        let ask = json!({ "text": "?", "answer": "text", "saveAs": "x" });
        assert_eq!(messages(&day("question", ask, text.clone())), [late]);
        let ask = json!({ "text": "?", "answer": "text", "saveAs": "x", "timeoutHours": 2 });
        assert_eq!(messages(&day("question", ask, text)), Vec::<String>::new());
    }

    #[test]
    fn only_templates_may_open_a_closed_chat() {
        let first = |kind: &str, config: Value| {
            graph(
                json!([["a", "trigger", {}], ["t", "tag", { "tag": "x" }], ["b", kind, config]]),
                json!([["a", "next", "t"], ["t", "next", "b"]]),
            )
            .opens_with_template()
        };
        assert!(first("template", json!({ "template": "hello" })));
        assert!(!first("message", json!({ "text": "hello" })));
        assert!(!first("handover", json!({ "text": "hello" })));
        assert!(!first("end", json!({})));
        assert!(!Graph::default().opens_with_template());
    }

    #[test]
    fn texts_fill_in_and_words_match() {
        let v = vars(&[("name", "Asha")]);
        assert_eq!(render("Hi {{ name }}{{gone}}!", &v, false), "Hi Asha!");
        assert_eq!(
            render("Hi {{ name }} {{gone}} {{", &v, true),
            "Hi Asha {{gone}} {{"
        );
        assert_eq!(words("Hello,  WORLD! नमस्ते।"), "hello world नमस्ते");
        let k = ["order", "order status"];
        assert_eq!(
            keyword_score(k.into_iter(), "My order status?", false),
            Some((false, 12))
        );
        assert_eq!(keyword_score(k.into_iter(), "ORDER", true), Some((true, 5)));
        assert_eq!(keyword_score(k.into_iter(), "my order", true), None);
        assert_eq!(keyword_score(k.into_iter(), "reorder", false), None);
        assert_eq!(keyword_score([""].into_iter(), "", false), None);
        for (op, value, target, want) in [
            ("contains", "A big dog", "BIG", true),
            ("equals", " Yes ", "yes", true),
            ("starts_with", "hello", "he", true),
            ("matches", "b", "a, b|c", true),
            ("matches", "d", "a, b|c", false),
            ("is_empty", " ", "", true),
            ("not_empty", "x", "", true),
            ("wat", "x", "x", false),
        ] {
            assert_eq!(condition(op, value, target), want, "{op}");
        }
    }

    #[test]
    fn phones_become_e164() {
        for (text, strict, want) in [
            ("+91 98765-43210", true, Some("+919876543210")),
            ("0091 98765 43210", true, Some("+919876543210")),
            ("98765 43210", true, None),
            ("919876543210", false, Some("+919876543210")),
            ("+1", true, None),
            ("call me", false, None),
            ("+0123456789", true, None),
        ] {
            assert_eq!(phone(text, strict).as_deref(), want, "{text}");
        }
    }

    #[test]
    fn steps_do_what_they_say() {
        let mut v = vars(&[("message", "I want a refund"), ("name", "Asha\nRao")]);
        let sent = |node: &Node, v: &mut Vars| match enter(node, v, false).0.as_slice() {
            [Effect::Send(o)] => o.clone(),
            other => panic!("{other:?}"),
        };
        let o = sent(
            &one(
                "list",
                json!({ "text": "Pick", "options": "One | first\nTwo" }),
            ),
            &mut v,
        );
        assert_eq!((o.kind, o.button.as_str()), ("list", "Choose"));
        assert_eq!(o.choices[0].description, "first");
        assert_eq!(o.choices[1].id, "n:1");
        let o = sent(
            &one(
                "buttons",
                json!({ "text": "Pick", "options": "One | first" }),
            ),
            &mut v,
        );
        assert_eq!(o.choices[0].description, "");
        let o = sent(
            &one(
                "template",
                json!({ "template": "hi", "params": "{{ name }}\n{{ gone }}" }),
            ),
            &mut v,
        );
        assert_eq!(o.body, "Asha Rao\n-");
        let o = sent(
            &one(
                "media",
                json!({ "mediaType": "image", "url": "https://x.test/a.png", "caption": "Hi" }),
            ),
            &mut v,
        );
        assert_eq!(describe(&o), "image https://x.test/a.png Hi");
        let go = |node: &Node, v: &mut Vars| enter(node, v, false).1;
        assert_eq!(
            go(
                &one("keywords", json!({ "routes": "price, cost\nrefund" })),
                &mut v
            ),
            Next::Go("route:1".into())
        );
        assert_eq!(
            go(&one("keywords", json!({ "routes": "price" })), &mut v),
            Next::Go("other".into())
        );
        assert_eq!(
            go(
                &one(
                    "condition",
                    json!({ "variable": "message", "operator": "contains", "value": "REFUND" })
                ),
                &mut v
            ),
            Next::Go("yes".into())
        );
        assert_eq!(
            go(
                &one(
                    "condition",
                    json!({ "variable": "gone", "operator": "not_empty" })
                ),
                &mut v
            ),
            Next::Go("no".into())
        );
        assert_eq!(
            go(
                &one("delay", json!({ "amount": 2, "unit": "hours" })),
                &mut v
            ),
            Next::Delay(7_200_000)
        );
        assert_eq!(
            go(
                &one("question", json!({ "text": "?", "timeoutHours": 2 })),
                &mut v
            ),
            Next::Reply(7_200_000)
        );
        go(
            &one(
                "set_variable",
                json!({ "name": "x", "value": "{{ message }}!" }),
            ),
            &mut v,
        );
        assert_eq!(v["x"], "I want a refund!");
        assert_eq!(
            enter(
                &one("tag", json!({ "tag": "a,{{ x }}", "action": "remove" })),
                &mut v,
                false
            )
            .0,
            [Effect::Tag {
                add: false,
                tag: "a I want a refund!".into()
            }]
        );
        assert_eq!(
            enter(&one("tag", json!({ "tag": "{{ gone }}" })), &mut v, false).0,
            []
        );
        assert_eq!(
            enter(
                &one("handover", json!({ "note": "{{ x }}", "hours": 3 })),
                &mut v,
                false
            ),
            (
                vec![],
                Next::Handover {
                    note: "I want a refund!".into(),
                    hours: Some(3.0)
                }
            )
        );
    }

    #[test]
    fn answers_are_checked_and_asked_again() {
        let mut v = Vars::new();
        for (kind, said, want) in [
            ("text", " Asha ", Some("Asha")),
            ("text", " ", None),
            ("number", "1,250.5", Some("1250.5")),
            ("number", "ten", None),
            ("email", "Asha@X.com", Some("asha@x.com")),
            ("email", "asha", None),
            ("phone", "+91 98765 43210", Some("+919876543210")),
            ("phone", "98765 43210", Some("9876543210")),
            ("phone", "no", None),
            ("date", "5/2/2026", Some("2026-02-05")),
            ("date", "2026-2-5", Some("2026-02-05")),
            ("date", "31/2/2026", None),
            ("date", "tomorrow", None),
            ("file", "here", None),
        ] {
            let q = one(
                "question",
                json!({ "text": "?", "answer": kind, "saveAs": "a" }),
            );
            let got = hear(&q, &says(said), 0, &mut v, false);
            match want {
                Some(w) => {
                    assert_eq!(got, Heard::Go("next".into()), "{kind} {said}");
                    assert_eq!(v["a"], w);
                }
                None => assert_eq!(
                    got,
                    Heard::Again(vec![Out::text(hint(kind))]),
                    "{kind} {said}"
                ),
            }
            if want.is_none() {
                assert_eq!(
                    hear(&q, &says(said), 1, &mut v, false),
                    Heard::Go("other".into())
                );
            }
        }
        let file = Reply {
            file: "https://x.test/a.pdf".into(),
            ..Reply::default()
        };
        let q = one(
            "question",
            json!({ "text": "?", "answer": "file", "saveAs": "a" }),
        );
        assert_eq!(hear(&q, &file, 0, &mut v, false), Heard::Go("next".into()));
        assert_eq!(v["a"], "https://x.test/a.pdf");
    }

    #[test]
    fn a_choice_is_a_press_its_title_or_its_place() {
        let mut v = Vars::new();
        let b = one(
            "buttons",
            json!({ "text": "Pick", "options": "Yes, please\nNo", "saveAs": "a", "retryText": "Tap one." }),
        );
        let press = Reply {
            text: "anything".into(),
            reply_id: "n:1".into(),
            ..Reply::default()
        };
        assert_eq!(
            hear(&b, &press, 0, &mut v, false),
            Heard::Go("option:1".into())
        );
        assert_eq!(v["a"], "No");
        assert_eq!(
            hear(&b, &says("YES please!"), 0, &mut v, false),
            Heard::Go("option:0".into())
        );
        assert_eq!(
            hear(&b, &says("2"), 0, &mut v, false),
            Heard::Go("option:1".into())
        );
        let Heard::Again(again) = hear(&b, &says("what?"), 0, &mut v, false) else {
            panic!("asks again");
        };
        assert_eq!(again[0].body, "Tap one.\n\nPick");
        assert_eq!(again[0].choices.len(), 2);
        assert_eq!(
            hear(&b, &says("3"), 1, &mut v, false),
            Heard::Go("other".into())
        );
    }

    #[test]
    fn the_model_answers_or_sorts() {
        let mut v = Vars::new();
        let a = one(
            "ai_answer",
            json!({ "instruction": "Be kind", "saveAs": "reply" }),
        );
        assert_eq!(
            after_ai(&a, " Hello! ", &mut v),
            (vec![Effect::Send(Out::text("Hello!"))], "next".into())
        );
        assert_eq!(v["reply"], "Hello!");
        let quiet = one("ai_answer", json!({ "send": false, "saveAs": "reply" }));
        assert_eq!(after_ai(&quiet, "x", &mut v).0, []);
        let sort = one(
            "ai_sort",
            json!({ "labels": "Sales\nSupport", "saveAs": "team" }),
        );
        assert_eq!(after_ai(&sort, "support.", &mut v).1, "label:1");
        assert_eq!(v["team"], "Support");
        assert_eq!(after_ai(&sort, "The label is Sales", &mut v).1, "label:0");
        assert_eq!(after_ai(&sort, "dunno", &mut v).1, "other");
        assert_eq!(v["team"], "other");
    }

    #[test]
    fn a_test_run_walks_the_bot() {
        let input = TestInput {
            name: "Asha".into(),
            text: "hi".into(),
            replies: vec!["1".into(), "Opening hours?".into()],
            ..TestInput::default()
        };
        let run = simulate(&starter(), &input, Vars::new());
        assert_eq!(run.status, "handover");
        assert_eq!(run.vars["question"], "Opening hours?");
        assert_eq!(
            run.steps[1].notes,
            [
                "Sends: Hello Asha! How can we help? [Ask a question] [Talk to a person]",
                "They answer: 1"
            ]
        );
        let run = simulate(&starter(), &TestInput::default(), Vars::new());
        assert_eq!(run.status, "waiting");
        assert_eq!(
            simulate(&Graph::default(), &input, Vars::new()).status,
            "failed"
        );

        let g = graph(
            json!([["a", "trigger", {}], ["d", "delay", { "amount": 2, "unit": "hours" }], ["s", "ai_sort", { "labels": "Sales\nSupport" }],
                ["i", "ai_answer", { "instruction": "Help {{ who }}" }], ["t", "tag", { "tag": "vip" }], ["u", "tag", { "tag": "new", "action": "remove" }],
                ["p", "template", { "template": "bye", "params": "a\nb" }], ["b", "buttons", { "text": "ok?", "options": "Yes" }], ["e", "end", {}]]),
            json!([
                ["a", "next", "d"],
                ["d", "next", "s"],
                ["s", "label:1", "i"],
                ["i", "next", "t"],
                ["t", "next", "u"],
                ["u", "next", "p"],
                ["p", "next", "b"],
                ["b", "other", "e"]
            ]),
        );
        let input = TestInput {
            text: "I need support".into(),
            replies: vec!["huh".into(), "what".into()],
            ..TestInput::default()
        };
        let run = simulate(&g, &input, Vars::new());
        assert_eq!(run.status, "completed", "{run:?}");
        let notes: Vec<&str> = run
            .steps
            .iter()
            .flat_map(|s| s.notes.iter().map(String::as_str))
            .collect();
        for want in [
            "Waits 2 hours (skipped in a test)",
            "A test does not ask the model; takes \"Support\"",
            "Sends: [AI answer: Help {{ who }}]",
            "Adds the tag vip",
            "Takes away the tag new",
            "Sends: Template bye: a, b",
        ] {
            assert!(notes.contains(&want), "{want}: {notes:?}");
        }

        let round = graph(
            json!([["a", "trigger", {}], ["b", "message", { "text": "hi" }]]),
            json!([["a", "next", "b"], ["b", "next", "b"]]),
        );
        let run = simulate(&round, &input, Vars::new());
        assert_eq!(run.status, "failed");
        assert!(run.error.unwrap().contains("loop"));
    }
}
