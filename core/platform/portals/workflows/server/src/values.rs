//! What a step reads: `{{references}}` to the run's inputs, its event and earlier steps, with a few pipes
//! (`{{steps.find.items | count}}`), and the rules conditions are made of.

use portal_engine::calendar;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

/// The pipes a reference may go through, as the builder and the AI read them.
pub const PIPES: [&str; 13] = [
    "count",
    "first",
    "last",
    "join",
    "lines",
    "json",
    "upper",
    "lower",
    "trim",
    "number",
    "date",
    "plus_days",
    "default",
];

pub const OPERATORS: [&str; 16] = [
    "equals",
    "not_equals",
    "contains",
    "not_contains",
    "starts_with",
    "ends_with",
    "one_of",
    "is_empty",
    "not_empty",
    "gt",
    "gte",
    "lt",
    "lte",
    "is_true",
    "is_false",
    "changed",
];

/// `left <op> right`. In a condition step `left` is a value (usually a reference); on an event it is a field.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Rule {
    #[serde(default)]
    pub left: String,
    #[serde(default)]
    pub op: String,
    #[serde(default)]
    pub right: String,
}

/// A value as text: text as it is, nothing as "", anything else as JSON.
pub fn text_of(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        other => other.to_string(),
    }
}

pub fn is_empty(v: &Value) -> bool {
    match v {
        Value::Null => true,
        Value::String(s) => s.trim().is_empty(),
        Value::Array(a) => a.is_empty(),
        Value::Object(o) => o.is_empty(),
        _ => false,
    }
}

fn number_of(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => s.trim().parse().ok(),
        _ => None,
    }
}

fn number(n: f64) -> Value {
    #[allow(clippy::cast_possible_truncation)]
    if n.fract() == 0.0 && n.abs() < 9e15 {
        json!(n as i64)
    } else {
        json!(n)
    }
}

/// The parts of `steps.find.items[0].name`.
fn parts(path: &str) -> Vec<&str> {
    path.split(['.', '[', ']'])
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .collect()
}

/// The value at `path` inside `from`, if there is one.
pub fn at<'a>(from: &'a Value, path: &str) -> Option<&'a Value> {
    parts(path).into_iter().try_fold(from, |v, part| match v {
        Value::Object(o) => o.get(part),
        Value::Array(a) => part.parse::<usize>().ok().and_then(|i| a.get(i)),
        _ => None,
    })
}

fn pipe(name: &str, arg: &str, v: Value) -> Value {
    match name {
        "count" => match &v {
            Value::Array(a) => json!(a.len()),
            Value::Object(o) => json!(o.len()),
            Value::Null => json!(0),
            other => json!(text_of(other).chars().count()),
        },
        "first" => v
            .as_array()
            .map_or(v.clone(), |a| a.first().cloned().unwrap_or(Value::Null)),
        "last" => v
            .as_array()
            .map_or(v.clone(), |a| a.last().cloned().unwrap_or(Value::Null)),
        "join" | "lines" => {
            let by = match (name, arg) {
                ("lines", _) => "\n",
                (_, "") => ", ",
                (_, other) => other,
            };
            v.as_array().map_or(v.clone(), |a| {
                json!(a.iter().map(text_of).collect::<Vec<_>>().join(by))
            })
        }
        "json" => json!(v.to_string()),
        "upper" => json!(text_of(&v).to_uppercase()),
        "lower" => json!(text_of(&v).to_lowercase()),
        "trim" => json!(text_of(&v).trim()),
        "number" => number_of(&v).map_or(Value::Null, number),
        "date" => json!(text_of(&v).chars().take(10).collect::<String>()),
        // `{{today | plus_days: 2}}`; a time of day stays.
        "plus_days" => {
            let t = text_of(&v);
            match (t.get(..10), arg.parse::<i64>()) {
                (Some(day), Ok(n)) if calendar::day_number(day).is_some() => {
                    json!(format!("{}{}", calendar::add_days(day, n), &t[10..]))
                }
                _ => v,
            }
        }
        "default" if is_empty(&v) => json!(arg),
        _ => v,
    }
}

/// The value of one reference, without its braces: `input.email | default: nobody`.
fn resolve(expr: &str, scope: &Value) -> Value {
    let mut pipes = expr.split('|');
    let path = pipes.next().unwrap_or_default().trim();
    let start = at(scope, path).cloned().unwrap_or(Value::Null);
    pipes.fold(start, |v, p| {
        let (name, arg) = p.split_once(':').unwrap_or((p, ""));
        pipe(name.trim(), arg.trim().trim_matches(['"', '\'']), v)
    })
}

/// The references written in a text, without their braces.
pub fn references(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = text;
    while let Some(start) = rest.find("{{") {
        let after = &rest[start + 2..];
        let Some(end) = after.find("}}") else { break };
        out.push(after[..end].trim().to_owned());
        rest = &after[end + 2..];
    }
    out
}

/// A text with its references filled in. A text that is exactly one reference keeps the value's own type (a list, a
/// number); a reference to nothing is empty.
pub fn render(template: &str, scope: &Value) -> Value {
    let trimmed = template.trim();
    if let Some(inner) = trimmed
        .strip_prefix("{{")
        .and_then(|t| t.strip_suffix("}}"))
        && !inner.contains("{{")
        && !inner.contains("}}")
    {
        return resolve(inner, scope);
    }
    let mut out = String::new();
    let mut rest = template;
    while let Some(start) = rest.find("{{") {
        let after = &rest[start + 2..];
        let Some(end) = after.find("}}") else { break };
        out.push_str(&rest[..start]);
        out.push_str(&text_of(&resolve(&after[..end], scope)));
        rest = &after[end + 2..];
    }
    out.push_str(rest);
    json!(out)
}

/// [`render`] for every text inside a value.
pub fn render_deep(v: &Value, scope: &Value) -> Value {
    match v {
        Value::String(s) => render(s, scope),
        Value::Array(a) => Value::Array(a.iter().map(|x| render_deep(x, scope)).collect()),
        Value::Object(o) => Value::Object(
            o.iter()
                .map(|(k, x)| (k.clone(), render_deep(x, scope)))
                .collect::<Map<_, _>>(),
        ),
        other => other.clone(),
    }
}

fn truthy(v: &Value) -> bool {
    match v {
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().is_some_and(|x| x != 0.0),
        Value::String(s) => matches!(
            s.trim().to_lowercase().as_str(),
            "true" | "yes" | "1" | "on"
        ),
        _ => false,
    }
}

/// Numbers compare as numbers, dates and anything else as text.
fn order(a: &Value, b: &Value) -> std::cmp::Ordering {
    match (number_of(a), number_of(b)) {
        (Some(x), Some(y)) => x.total_cmp(&y),
        _ => text_of(a).to_lowercase().cmp(&text_of(b).to_lowercase()),
    }
}

pub fn compare(left: &Value, op: &str, right: &Value) -> bool {
    use std::cmp::Ordering::{Equal, Greater, Less};
    let lower = |v: &Value| text_of(v).trim().to_lowercase();
    let same = |a: &Value, b: &Value| order(a, b) == Equal || lower(a) == lower(b);
    let holds = |v: &Value, part: &Value| match v {
        Value::Array(a) => a.iter().any(|x| same(x, part)),
        other => lower(other).contains(&lower(part)),
    };
    match op {
        "equals" => same(left, right),
        "not_equals" => !same(left, right),
        "contains" => holds(left, right),
        "not_contains" => !holds(left, right),
        "starts_with" => lower(left).starts_with(&lower(right)),
        "ends_with" => lower(left).ends_with(&lower(right)),
        "one_of" => match right {
            Value::Array(a) => a.iter().any(|x| same(left, x)),
            other => text_of(other)
                .split([',', '\n'])
                .any(|x| same(left, &json!(x.trim()))),
        },
        "is_empty" => is_empty(left),
        "not_empty" => !is_empty(left),
        "is_true" => truthy(left),
        "is_false" => !truthy(left),
        // Nothing is neither more nor less than anything.
        _ if is_empty(left) || is_empty(right) => false,
        "gt" => order(left, right) == Greater,
        "gte" => order(left, right) != Less,
        "lt" => order(left, right) == Less,
        "lte" => order(left, right) != Greater,
        _ => false,
    }
}

fn all_or_any(any: bool, mut results: impl Iterator<Item = bool>) -> bool {
    if any {
        results.any(|x| x)
    } else {
        results.all(|x| x)
    }
}

/// A rule with its values filled in, as a person reads it: `42 gte 10`.
pub fn rule_text(r: &Rule, scope: &Value) -> String {
    let short = |t: &str| crate::store::short(&text_of(&render(t, scope)), 80);
    format!(
        "{} {} {}",
        short(&r.left),
        r.op.replace('_', " "),
        short(&r.right)
    )
    .trim()
    .to_owned()
}
/// Do the rules hold (every one, or any one)?
pub fn rules_hold(rules: &[Rule], any: bool, scope: &Value) -> bool {
    all_or_any(
        any,
        rules
            .iter()
            .map(|r| compare(&render(&r.left, scope), &r.op, &render(&r.right, scope))),
    )
}

/// Does an event's data (`{ values, changed, … }`) meet the rules? `left` names a field of its values.
pub fn event_matches(rules: &[Rule], any: bool, data: &Value) -> bool {
    if rules.is_empty() {
        return true;
    }
    let changed = |field: &str| {
        data["changed"]
            .as_array()
            .is_some_and(|c| c.iter().any(|k| k.as_str() == Some(field)))
    };
    all_or_any(
        any,
        rules.iter().map(|r| {
            let left = at(&data["values"], &r.left).unwrap_or(&Value::Null);
            if r.op == "changed" {
                changed(&r.left)
            } else {
                compare(left, &r.op, &json!(r.right))
            }
        }),
    )
}

/// Sorts a list by a field of its items ("" = the items themselves).
pub fn sort_by_field(list: &mut [Value], field: &str, desc: bool) {
    let key = |v: &Value| at(v, field).cloned().unwrap_or(Value::Null);
    list.sort_by(|a, b| {
        let o = order(&key(a), &key(b));
        if desc { o.reverse() } else { o }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scope() -> Value {
        json!({ "input": { "name": "Asha", "n": 4, "empty": "" },
            "steps": { "find-1": { "items": [{ "id": "a", "v": 2 }, { "id": "b", "v": 10 }] } }, "tags": ["x", "y"] })
    }

    #[test]
    fn fills_in_references() {
        let s = scope();
        assert_eq!(render("Hi {{ input.name }}!", &s), json!("Hi Asha!"));
        assert_eq!(render("{{input.n}}", &s), json!(4));
        assert_eq!(render("{{steps.find-1.items[1].id}}", &s), json!("b"));
        assert_eq!(
            render("{{steps.find-1.items.0.v}} of {{input.n}}", &s),
            json!("2 of 4")
        );
        assert_eq!(render("{{nope.x}}", &s), Value::Null);
        assert_eq!(render("a {{nope.x}} b", &s), json!("a  b"));
        assert_eq!(render("{{input.name}} {{input.n}}", &s), json!("Asha 4"));
        assert_eq!(render("open {{input.name", &s), json!("open {{input.name"));
        assert_eq!(
            render_deep(&json!({ "a": ["{{input.n}}", 1], "b": true }), &s),
            json!({ "a": [4, 1], "b": true })
        );
        assert_eq!(
            references("{{ a.b }} x {{c|count}} {{"),
            vec!["a.b", "c|count"]
        );
    }

    #[test]
    fn pipes_change_values() {
        let s = scope();
        for (t, want) in [
            ("{{tags | count}}", json!(2)),
            ("{{input | count}}", json!(3)),
            ("{{nope | count}}", json!(0)),
            ("{{input.name | count}}", json!(4)),
            ("{{tags | first}}", json!("x")),
            ("{{tags | last}}", json!("y")),
            ("{{input.n | first}}", json!(4)),
            ("{{input.n | last}}", json!(4)),
            ("{{tags | join}}", json!("x, y")),
            ("{{tags | join: ' / '}}", json!("x / y")),
            ("{{tags | lines}}", json!("x\ny")),
            ("{{input.n | join}}", json!(4)),
            ("{{tags | json}}", json!("[\"x\",\"y\"]")),
            ("{{input.name | upper}}", json!("ASHA")),
            ("{{input.name | lower | trim}}", json!("asha")),
            ("{{input.empty | default: none}}", json!("none")),
            ("{{input.name | default: none}}", json!("Asha")),
            ("{{input.name | number}}", Value::Null),
            ("{{input.n | number}}", json!(4)),
            ("{{input.name | unknown}}", json!("Asha")),
            ("{{input.name | plus_days: 2}}", json!("Asha")),
        ] {
            assert_eq!(render(t, &s), want, "{t}");
        }
        assert_eq!(
            render("{{d | date}}", &json!({ "d": "2026-12-18T10:00:00Z" })),
            json!("2026-12-18")
        );
        assert_eq!(
            render(
                "{{d | plus_days: 14}}",
                &json!({ "d": "2026-12-18T10:00:00Z" })
            ),
            json!("2027-01-01T10:00:00Z")
        );
        assert_eq!(render("{{d|number}}", &json!({ "d": "1.5" })), json!(1.5));
    }

    #[test]
    fn compares() {
        for (l, op, r, want) in [
            (json!("Won"), "equals", json!("won"), true),
            (json!("4.0"), "equals", json!(4), true),
            (json!("a"), "not_equals", json!("b"), true),
            (json!(["x", "y"]), "contains", json!("Y"), true),
            (json!("hello"), "contains", json!("ELL"), true),
            (json!("hello"), "not_contains", json!("z"), true),
            (json!("hello"), "starts_with", json!("he"), true),
            (json!("hello"), "ends_with", json!("lo"), true),
            (json!("b"), "one_of", json!("a, b"), true),
            (json!("b"), "one_of", json!(["a", "b"]), true),
            (json!("c"), "one_of", json!("a, b"), false),
            (json!({}), "is_empty", Value::Null, true),
            (json!([1]), "not_empty", Value::Null, true),
            (json!("yes"), "is_true", Value::Null, true),
            (json!(0), "is_false", Value::Null, true),
            (Value::Null, "is_false", Value::Null, true),
            (json!(10), "gt", json!("9"), true),
            (json!(9), "gte", json!(9), true),
            (json!("2026-01-02"), "lt", json!("2026-02-01"), true),
            (json!(3), "lte", json!(2), false),
            (Value::Null, "lt", json!(2), false),
            (json!(1), "wat", json!(2), false),
        ] {
            assert_eq!(compare(&l, op, &r), want, "{l} {op} {r}");
        }
    }

    #[test]
    fn rules_and_events() {
        let r = |left: &str, op: &str, right: &str| Rule {
            left: left.into(),
            op: op.into(),
            right: right.into(),
        };
        let s = scope();
        let rules = [
            r("{{input.n}}", "gt", "3"),
            r("{{input.name}}", "equals", "Ravi"),
        ];
        assert!(!rules_hold(&rules, false, &s));
        assert!(rules_hold(&rules, true, &s));
        let data = json!({ "values": { "stage": "won", "value": 900 }, "changed": ["stage"] });
        assert!(event_matches(&[], false, &data));
        assert!(event_matches(
            &[
                r("stage", "changed", ""),
                r("stage", "equals", "won"),
                r("value", "gte", "500")
            ],
            false,
            &data
        ));
        assert!(!event_matches(&[r("value", "changed", "")], false, &data));
        assert!(!event_matches(&[r("missing", "equals", "x")], false, &data));
    }

    #[test]
    fn sorts() {
        let mut list = vec![json!({ "v": 10 }), json!({ "v": 9 }), json!({})];
        sort_by_field(&mut list, "v", true);
        assert_eq!(list[0], json!({ "v": 10 }));
        let mut plain = vec![json!("b"), json!("A")];
        sort_by_field(&mut plain, "", false);
        assert_eq!(plain[0], json!("A"));
    }
}
