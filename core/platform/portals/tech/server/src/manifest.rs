//! Reading the packages a project declares from its `package.json` or `Cargo.toml`. Only the parts that name a
//! dependency are read; a crate from a path, from git or from the workspace has no version here and is left out.

use serde_json::Value;

const MAX: usize = 1_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Declared {
    pub name: String,
    pub range: String,
    pub kind: &'static str,
}

/// The registry a manifest's packages live in, and what it declares.
pub fn read(text: &str) -> Result<(&'static str, Vec<Declared>), &'static str> {
    let (registry, mut all) = match serde_json::from_str::<Value>(text) {
        Ok(json) => ("npm", npm(&json)),
        Err(_) => ("crates", cargo(text)),
    };
    if all.is_empty() {
        return Err("No dependency found. Paste a whole package.json or Cargo.toml.");
    }
    if all.len() > MAX {
        return Err("That is more than 1000 packages.");
    }
    all.sort_by(|a, b| a.name.cmp(&b.name));
    Ok((registry, all))
}

fn add(all: &mut Vec<Declared>, name: &str, range: &str, kind: &'static str) {
    let fits = !name.is_empty() && name.len() <= 200 && !range.is_empty() && range.len() <= 200;
    if fits && !all.iter().any(|d| d.name == name) {
        all.push(Declared {
            name: name.to_owned(),
            range: range.to_owned(),
            kind,
        });
    }
}

fn npm(json: &Value) -> Vec<Declared> {
    let mut all = Vec::new();
    for (key, kind) in [
        ("dependencies", "dependency"),
        ("optionalDependencies", "dependency"),
        ("devDependencies", "dev-dependency"),
        ("peerDependencies", "peer-dependency"),
    ] {
        for (name, range) in json[key].as_object().into_iter().flatten() {
            add(&mut all, name, range.as_str().unwrap_or_default(), kind);
        }
    }
    all
}

/// What is between the first pair of quotes.
fn quoted(text: &str) -> Option<&str> {
    let open = text.find(['"', '\''])?;
    let mark = &text[open..=open];
    let rest = &text[open + 1..];
    rest.find(mark).map(|end| &rest[..end])
}

/// `1.2` in a Cargo.toml lets every compatible version in, which is written `^1.2` everywhere else.
fn cargo_range(version: &str) -> String {
    let v = version.trim();
    if v.starts_with(|c: char| c.is_ascii_digit()) && !v.contains(['*', ',']) {
        format!("^{v}")
    } else {
        v.to_owned()
    }
}

/// A `[table]` of dependencies: their kind, and the crate when the table is about one (`[dependencies.serde]`).
fn table(head: &str) -> Option<(&'static str, Option<String>)> {
    let parts: Vec<&str> = head.split('.').collect();
    let at = parts.iter().position(|p| p.ends_with("dependencies"))?;
    let kind = if parts[at] == "dev-dependencies" {
        "dev-dependency"
    } else {
        "dependency"
    };
    let one = parts.get(at + 1).map(|n| n.trim_matches('"').to_owned());
    Some((kind, one))
}

fn cargo(text: &str) -> Vec<Declared> {
    let mut all = Vec::new();
    let mut at: Option<(&'static str, Option<String>)> = None;
    for line in text.lines().map(str::trim) {
        if let Some(head) = line.strip_prefix('[') {
            at = table(head.split(']').next().unwrap_or_default().trim());
            continue;
        }
        let (Some((kind, one)), Some((key, value))) = (&at, line.split_once('=')) else {
            continue;
        };
        let key = key.trim().trim_matches('"');
        let (name, version) = match one {
            Some(name) if key == "version" => (name.as_str(), quoted(value)),
            Some(_) => continue,
            None => (key, inline(value.trim())),
        };
        if let Some(v) = version {
            add(&mut all, name, &cargo_range(v), kind);
        }
    }
    all
}

/// The version in `"1.2"` or in `{ version = "1.2", … }`.
fn inline(value: &str) -> Option<&str> {
    if !value.starts_with('{') {
        return quoted(value);
    }
    let at = value.find("version")?;
    quoted(&value[at..])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lines(all: &[Declared]) -> Vec<String> {
        all.iter()
            .map(|d| format!("{} {} {}", d.name, d.range, d.kind))
            .collect()
    }

    #[test]
    fn a_package_json_names_each_package_once() {
        let (registry, all) = read(
            r#"{"name":"web","dependencies":{"zod":"^4","bad":5},"devDependencies":{"vite":"8.0.0","zod":"^3"},"peerDependencies":{"react":">=19"}}"#,
        )
        .unwrap();
        assert_eq!(registry, "npm");
        assert_eq!(
            lines(&all),
            [
                "react >=19 peer-dependency",
                "vite 8.0.0 dev-dependency",
                "zod ^4 dependency"
            ]
        );
    }

    #[test]
    fn a_cargo_toml_is_read_table_by_table() {
        let text = r#"
[package]
version = "0.1.0"
[dependencies]
axum = "0.8.9" # web
serde = { version = '1.0', features = ["derive"] }
engine = { path = "../engine" }
shared = { workspace = true }
wild = "1.*"
two = ">=1, <3"
[dependencies.mongodb]
version = "3.1"
features = ["x"]
[target.'cfg(unix)'.dependencies]
nix = "0.31"
[dev-dependencies]
tokio = "1"
"#;
        let (registry, all) = read(text).unwrap();
        assert_eq!(registry, "crates");
        assert_eq!(
            lines(&all),
            [
                "axum ^0.8.9 dependency",
                "mongodb ^3.1 dependency",
                "nix ^0.31 dependency",
                "serde ^1.0 dependency",
                "tokio ^1 dev-dependency",
                "two >=1, <3 dependency",
                "wild 1.* dependency"
            ]
        );
    }

    #[test]
    fn anything_else_is_refused() {
        assert!(read("hello = 1").is_err());
        assert!(read("{}").is_err());
        let many: Vec<String> = (0..=MAX).map(|i| format!("\"p{i}\":\"1\"")).collect();
        let text = format!("{{\"dependencies\":{{{}}}}}", many.join(","));
        assert!(read(&text).unwrap_err().contains("1000"));
    }
}
