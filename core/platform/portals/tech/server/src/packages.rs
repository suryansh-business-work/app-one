//! Package updates: how far a declared npm range is from the newest published version. A range that already
//! resolves to the newest version has nothing to upgrade, whatever floor it names (`>=5` against 9.4.0); only ranges
//! that cannot reach it are graded major, minor or patch.

use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum UpdateType {
    Major,
    Minor,
    Patch,
    UpToDate,
    Internal,
    Unknown,
}

impl UpdateType {
    pub fn value(self) -> &'static str {
        match self {
            Self::Major => "major",
            Self::Minor => "minor",
            Self::Patch => "patch",
            Self::UpToDate => "up-to-date",
            Self::Internal => "internal",
            Self::Unknown => "unknown",
        }
    }

    pub fn outdated(self) -> bool {
        matches!(self, Self::Major | Self::Minor | Self::Patch)
    }
}

/// Ranges that resolve inside the repository: a registry has never heard of them.
const LOCAL: [&str; 5] = ["workspace:", "file:", "link:", "portal:", "catalog:"];
/// Ranges that resolve somewhere else: an alias, a git host, a tarball URL.
const REMOTE: [&str; 8] = [
    "npm:",
    "git:",
    "github:",
    "gitlab:",
    "bitbucket:",
    "http:",
    "https:",
    "git+",
];

fn is_local(range: &str) -> bool {
    LOCAL.iter().any(|p| range.starts_with(p))
}

/// True when the npm registry is what could answer for this range.
pub fn is_registry_range(range: &str) -> bool {
    !is_local(range) && !REMOTE.iter().any(|p| range.starts_with(p))
}

type Triple = (u64, u64, u64);

/// The first version-looking token in a range (`^1.2.3`, `>=4.0 <5`, `~2.1`), missing parts as 0.
fn first_version(range: &str) -> Option<Triple> {
    let start = range.find(|c: char| c.is_ascii_digit())?;
    let token: String = range[start..]
        .chars()
        .take_while(|c| c.is_ascii_digit() || *c == '.')
        .collect();
    let mut parts = token
        .split('.')
        .filter(|p| !p.is_empty())
        .map(|p| p.parse::<u64>().unwrap_or(0));
    Some((
        parts.next()?,
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    ))
}

/// A published version: numbers and whether it is a release (a prerelease sorts before its release).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
struct Version {
    major: u64,
    minor: u64,
    patch: u64,
    release: u8,
}

fn parse_version(raw: &str) -> Option<Version> {
    let v = raw.trim().trim_start_matches(['v', '=']);
    let (core, pre) = match v.split_once('-') {
        Some((c, p)) => (c, Some(p)),
        None => (v.split('+').next().unwrap_or(v), None),
    };
    let nums: Vec<&str> = core.split('.').collect();
    if nums.len() != 3 {
        return None;
    }
    let n: Vec<u64> = nums
        .iter()
        .map(|p| p.parse::<u64>().ok())
        .collect::<Option<_>>()?;
    Some(Version {
        major: n[0],
        minor: n[1],
        patch: n[2],
        release: u8::from(pre.is_none()),
    })
}

/// A partial version in a range: `1`, `1.2`, `1.2.3`, with `x` / `*` wildcards; None parts are wild.
#[derive(Debug, Clone, Copy)]
struct Partial {
    major: Option<u64>,
    minor: Option<u64>,
    patch: Option<u64>,
}

fn parse_partial(raw: &str) -> Option<Partial> {
    let v = raw.trim().trim_start_matches(['v', '=']);
    let core = v.split(['-', '+']).next().unwrap_or(v);
    if core.is_empty() || core == "*" || core.eq_ignore_ascii_case("x") {
        return Some(Partial {
            major: None,
            minor: None,
            patch: None,
        });
    }
    let parts: Vec<&str> = core.split('.').collect();
    if parts.len() > 3 {
        return None;
    }
    let mut out = [None, None, None];
    for (i, p) in parts.iter().enumerate() {
        if *p == "*" || p.eq_ignore_ascii_case("x") {
            break;
        }
        out[i] = Some(p.parse::<u64>().ok()?);
    }
    Some(Partial {
        major: out[0],
        minor: out[1],
        patch: out[2],
    })
}

/// One bound: `(version, inclusive)`; lower bounds compare `>`/`>=`, upper `<`/`<=`.
#[derive(Debug, Clone, Copy, Default)]
struct Interval {
    low: Option<(Version, bool)>,
    high: Option<(Version, bool)>,
}

fn v(major: u64, minor: u64, patch: u64) -> Version {
    Version {
        major,
        minor,
        patch,
        release: 1,
    }
}

/// The lowest prerelease of a version (`X.Y.Z-0`): an exclusive upper bound there shuts out X.Y.Z's prereleases.
fn pre0(major: u64, minor: u64, patch: u64) -> Version {
    Version {
        major,
        minor,
        patch,
        release: 0,
    }
}

impl Interval {
    fn above(&mut self, at: Version, inclusive: bool) {
        self.low = Some((at, inclusive));
    }
    fn below(&mut self, at: Version, inclusive: bool) {
        self.high = Some((at, inclusive));
    }
    fn contains(&self, x: Version) -> bool {
        let low_ok = self
            .low
            .is_none_or(|(at, inc)| if inc { x >= at } else { x > at });
        let high_ok = self
            .high
            .is_none_or(|(at, inc)| if inc { x <= at } else { x < at });
        low_ok && high_ok
    }
}

/// One comparator (`^1.2`, `>=5`, `~4.1.77`, `1.x`) as the interval node-semver gives it.
fn comparator(raw: &str) -> Option<Interval> {
    let mut i = Interval::default();
    let ops = [">=", "<=", "~>", ">", "<", "^", "~", "="];
    let op = ops
        .iter()
        .find(|o| raw.starts_with(**o))
        .copied()
        .unwrap_or("");
    let p = parse_partial(&raw[op.len()..])?;
    let (ma, mi, pa) = (p.major, p.minor, p.patch);
    let full = |m: u64| v(m, mi.unwrap_or(0), pa.unwrap_or(0));
    match (op, ma) {
        (_, None) => {
            if op == "<" || op == ">" {
                // `<*` and `>*` match nothing.
                i.below(pre0(0, 0, 0), false);
            }
        }
        ("^", Some(m)) => {
            i.above(full(m), true);
            let top = if m > 0 || mi.is_none() {
                pre0(m + 1, 0, 0)
            } else if mi.unwrap_or(0) > 0 || pa.is_none() {
                pre0(0, mi.unwrap_or(0) + 1, 0)
            } else {
                pre0(0, 0, pa.unwrap_or(0) + 1)
            };
            i.below(top, false);
        }
        ("~" | "~>", Some(m)) => {
            i.above(full(m), true);
            i.below(
                if mi.is_none() {
                    pre0(m + 1, 0, 0)
                } else {
                    pre0(m, mi.unwrap_or(0) + 1, 0)
                },
                false,
            );
        }
        (">", Some(m)) => match (mi, pa) {
            (None, _) => i.above(v(m + 1, 0, 0), true),
            (Some(n), None) => i.above(v(m, n + 1, 0), true),
            (Some(n), Some(p)) => i.above(v(m, n, p), false),
        },
        (">=", Some(m)) => i.above(full(m), true),
        // `<2.0.0` lets 2.0.0's prereleases in; `<2` and `<2.0` (that is `<2.0.0-0`) do not.
        ("<", Some(m)) => match (mi, pa) {
            (Some(n), Some(p)) => i.below(v(m, n, p), false),
            _ => i.below(pre0(m, mi.unwrap_or(0), pa.unwrap_or(0)), false),
        },
        ("<=", Some(m)) => match (mi, pa) {
            (None, _) => i.below(pre0(m + 1, 0, 0), false),
            (Some(n), None) => i.below(pre0(m, n + 1, 0), false),
            (Some(n), Some(p)) => i.below(v(m, n, p), true),
        },
        (_, Some(m)) => match (mi, pa) {
            (None, _) => {
                i.above(v(m, 0, 0), true);
                i.below(pre0(m + 1, 0, 0), false);
            }
            (Some(n), None) => {
                i.above(v(m, n, 0), true);
                i.below(pre0(m, n + 1, 0), false);
            }
            (Some(n), Some(p)) => {
                i.above(v(m, n, p), true);
                i.below(v(m, n, p), true);
            }
        },
    }
    Some(i)
}

/// `>= 5` and `> 4.1` written with a space after the operator, joined up, then split on whitespace.
fn tokens(set: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut pending: Option<String> = None;
    for word in set.split_whitespace() {
        if let Some(op) = pending.take() {
            out.push(format!("{op}{word}"));
        } else if matches!(word, ">" | ">=" | "<" | "<=" | "=" | "^" | "~" | "~>") {
            pending = Some(word.to_owned());
        } else {
            out.push(word.to_owned());
        }
    }
    out
}

/// Does installing `range` today resolve to `version`? (node-semver's `satisfies`, prereleases included.)
pub fn satisfies(version: &str, range: &str) -> bool {
    let Some(x) = parse_version(version) else {
        return false;
    };
    range.split("||").any(|set| {
        let set = set.trim();
        if let Some((a, b)) = set.split_once(" - ") {
            // Hyphen range: `1.2 - 2.3.4` is `>=1.2.0 <=2.3.4`; a partial top is `<` the next one up.
            let (Some(lo), Some(hi)) = (
                comparator(&format!(">={}", a.trim())),
                comparator(&format!("<={}", b.trim())),
            ) else {
                return false;
            };
            return lo.contains(x) && hi.contains(x);
        }
        let parts = tokens(set);
        if parts.is_empty() {
            return true;
        }
        parts
            .iter()
            .all(|c| comparator(c).is_some_and(|i| i.contains(x)))
    })
}

fn compare(declared: Triple, latest: Triple) -> UpdateType {
    use std::cmp::Ordering::{Greater, Less};
    match (
        latest.0.cmp(&declared.0),
        latest.1.cmp(&declared.1),
        latest.2.cmp(&declared.2),
    ) {
        (Greater, _, _) => UpdateType::Major,
        (Less, _, _) => UpdateType::UpToDate,
        (_, Greater, _) => UpdateType::Minor,
        (_, Less, _) => UpdateType::UpToDate,
        (_, _, Greater) => UpdateType::Patch,
        _ => UpdateType::UpToDate,
    }
}

/// The grade one declared range gets against the newest published version.
pub fn update_type(range: &str, latest: Option<&str>) -> UpdateType {
    let range = range.trim();
    if is_local(range) {
        return UpdateType::Internal;
    }
    let Some(latest) = latest.map(str::trim).filter(|l| !l.is_empty()) else {
        return UpdateType::Unknown;
    };
    if satisfies(latest, range) {
        return UpdateType::UpToDate;
    }
    match (first_version(range), first_version(latest)) {
        (Some(d), Some(l)) if parse_version(latest).is_some() => compare(d, l),
        _ => UpdateType::Unknown,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use UpdateType::*;

    #[test]
    fn a_range_that_already_resolves_to_latest_is_up_to_date() {
        assert!(satisfies("9.4.0", ">=5"));
        assert_eq!(update_type(">=5", Some("9.4.0")), UpToDate);
        assert_eq!(update_type("> 4.1", Some("19.2.8")), UpToDate);
        assert_eq!(update_type(">=3", Some("4.2.12")), UpToDate);
        assert_eq!(update_type("^9.0.6", Some("9.1.0")), UpToDate);
        assert_eq!(update_type("~4.1.77", Some("4.1.78")), UpToDate);
        assert_eq!(update_type("^19.2.8", Some("19.2.8")), UpToDate);
        assert_eq!(update_type("^0.21.0", Some("0.21.2")), UpToDate);
    }

    #[test]
    fn ranges_that_cannot_reach_latest_are_graded() {
        assert_eq!(update_type("^16.14.2", Some("17.0.2")), Major);
        assert_eq!(update_type(">=5 <6", Some("9.4.0")), Major);
        assert_eq!(update_type("^0.21.0", Some("0.22.0")), Minor);
        assert_eq!(update_type("~4.16.0", Some("4.27.0")), Minor);
        assert_eq!(update_type("19.1.0", Some("19.2.8")), Minor);
        assert_eq!(update_type("15.12.1", Some("15.12.4")), Patch);
    }

    #[test]
    fn a_manifest_ahead_of_the_registry_is_never_an_upgrade() {
        assert_eq!(update_type("20.0.0", Some("18.4.0")), UpToDate);
        assert_eq!(update_type("19.3.0", Some("19.2.8")), UpToDate);
        assert_eq!(update_type("19.2.9", Some("19.2.8")), UpToDate);
    }

    #[test]
    fn internal_and_unknown() {
        assert_eq!(update_type("workspace:*", Some("1.0.0")), Internal);
        assert_eq!(update_type("file:../../packages/utils", None), Internal);
        assert_eq!(update_type("^1.2.3", None), Unknown);
        assert_eq!(update_type("nightly", Some("1.2.3")), Unknown);
        assert_eq!(update_type("^1.2.3", Some("nightly")), Unknown);
        assert!(is_registry_range("^1.2.3"));
        assert!(!is_registry_range("workspace:*"));
        assert!(!is_registry_range("github:acme/thing"));
        assert!(!is_registry_range("https://example.com/pkg.tgz"));
    }

    #[test]
    fn npm_range_forms() {
        assert!(satisfies("1.9.9", "^1.2"));
        assert!(!satisfies("2.0.0", "^1.2"));
        assert!(satisfies("0.0.3", "^0.0.3"));
        assert!(!satisfies("0.0.4", "^0.0.3"));
        assert!(satisfies("1.2.9", "~1.2"));
        assert!(!satisfies("1.3.0", "~1.2"));
        assert!(satisfies("1.5.0", "1.x"));
        assert!(satisfies("3.0.0", "*"));
        assert!(satisfies("2.3.4", "1.2 - 2.3.4"));
        assert!(!satisfies("2.3.5", "1.2 - 2.3.4"));
        assert!(satisfies("2.0.0", "^1.0.0 || ^2.0.0"));
        assert!(!satisfies("2.0.0-beta.1", "<2"));
        assert!(satisfies("2.0.0-beta.1", "<2.0.0"));
        assert!(satisfies("1.3.5", "<=1.3"));
        assert!(!satisfies("1.4.0", "<=1.3"));
        assert!(satisfies("1.3.0", ">1.2"));
        assert!(!satisfies("1.2.9", ">1.2"));
    }
}
