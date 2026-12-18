//! Coverage as CI has it: an lcov file (`lcov.info`), Istanbul's `coverage-summary.json` (Jest, Vitest, nyc), or the
//! percentages themselves: `{ "lines": 87.5, "branches": 70, "functions": 91 }`.

use crate::report::{MAX_NAME, clean_line};
use serde::Serialize;
use serde_json::{Map, Value};

/// Files kept per run: the ones with the most uncovered lines.
pub const MAX_FILES: usize = 500;
/// Files read from one upload.
const MAX_READ: usize = 50_000;

#[derive(Debug, Clone, Copy, Default, PartialEq)]
struct Count {
    found: u64,
    hit: u64,
}

impl Count {
    /// Covered, in percent with two decimals; None when there is nothing to cover.
    fn pct(self) -> Option<f64> {
        #[allow(clippy::cast_precision_loss)]
        (self.found > 0).then(|| round(self.hit.min(self.found) as f64 * 100.0 / self.found as f64))
    }

    fn add(&mut self, found: u64, hit: u64) {
        self.found = self.found.saturating_add(found);
        self.hit = self.hit.saturating_add(hit);
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct FileCoverage {
    pub file: String,
    pub lines: Option<f64>,
    pub uncovered: u64,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Coverage {
    pub lines: Option<f64>,
    pub branches: Option<f64>,
    pub functions: Option<f64>,
    pub files: Vec<FileCoverage>,
}

/// Two decimals.
pub fn round(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

fn worst_first(mut files: Vec<FileCoverage>) -> Vec<FileCoverage> {
    files.sort_by(|a, b| {
        b.uncovered
            .cmp(&a.uncovered)
            .then_with(|| a.file.cmp(&b.file))
    });
    files.truncate(MAX_FILES);
    files
}

fn lcov(text: &str) -> Result<Coverage, String> {
    let (mut lines, mut branches, mut functions) =
        (Count::default(), Count::default(), Count::default());
    let mut files = Vec::new();
    let mut name = String::new();
    // Counted from the DA lines, for writers that leave out the LF and LH totals.
    let (mut counted, mut stated) = (Count::default(), Count::default());
    let mut any = false;
    for line in text.lines() {
        let line = line.trim();
        if line == "end_of_record" {
            let file = if stated.found > 0 { stated } else { counted };
            lines.add(file.found, file.hit);
            if files.len() < MAX_READ {
                files.push(FileCoverage {
                    file: std::mem::take(&mut name),
                    lines: file.pct(),
                    uncovered: file.found.saturating_sub(file.hit),
                });
            }
            (counted, stated) = (Count::default(), Count::default());
            any = true;
            continue;
        }
        let Some((key, value)) = line.split_once(':') else {
            continue;
        };
        let n = || value.trim().parse::<u64>().unwrap_or(0);
        match key {
            "SF" => name = clean_line(value, MAX_NAME),
            "DA" => {
                let times = value.split(',').nth(1).map_or("0", str::trim);
                counted.add(1, u64::from(times != "0" && !times.starts_with('-')));
            }
            "LF" => stated.found = n(),
            "LH" => stated.hit = n(),
            "BRF" => branches.add(n(), 0),
            "BRH" => branches.add(0, n()),
            "FNF" => functions.add(n(), 0),
            "FNH" => functions.add(0, n()),
            _ => {}
        }
    }
    if !any {
        return Err("This is not an lcov file: it has no end_of_record line.".into());
    }
    Ok(Coverage {
        lines: lines.pct(),
        branches: branches.pct(),
        functions: functions.pct(),
        files: worst_first(files),
    })
}

/// A percentage: a number from 0 to 100, or Istanbul's `{ total, covered, pct }`.
fn percent(v: Option<&Value>, name: &str) -> Result<Option<f64>, String> {
    let n = match v {
        None | Some(Value::Null) => return Ok(None),
        Some(Value::Object(o)) => match o.get("pct") {
            // Istanbul writes "Unknown" when there is nothing to cover.
            Some(Value::String(_)) => return Ok(None),
            Some(n) => n,
            None => &Value::Null,
        },
        Some(n) => n,
    };
    n.as_f64()
        .filter(|n| (0.0..=100.0).contains(n))
        .map(|n| Some(round(n)))
        .ok_or_else(|| format!("The {name} coverage must be a number from 0 to 100."))
}

fn json(text: &str) -> Result<Coverage, String> {
    let map: Map<String, Value> =
        serde_json::from_str(text).map_err(|e| format!("This JSON is not coverage: {e}"))?;
    let total = match map.get("total") {
        Some(Value::Object(t)) => t,
        _ => &map,
    };
    let files = map
        .iter()
        .filter(|(k, v)| *k != "total" && v.get("lines").is_some_and(Value::is_object))
        .take(MAX_READ)
        .map(|(k, v)| {
            let n = |key: &str| v["lines"][key].as_u64().unwrap_or(0);
            FileCoverage {
                file: clean_line(k, MAX_NAME),
                lines: percent(v.get("lines"), "lines").ok().flatten(),
                uncovered: n("total").saturating_sub(n("covered")),
            }
        })
        .collect();
    let out = Coverage {
        lines: percent(total.get("lines"), "lines")?,
        branches: percent(total.get("branches"), "branches")?,
        functions: percent(total.get("functions"), "functions")?,
        files: worst_first(files),
    };
    if out.lines.is_none() && out.branches.is_none() && out.functions.is_none() {
        return Err("Send lines, branches or functions as a percentage.".into());
    }
    Ok(out)
}

pub fn read(bytes: &[u8]) -> Result<Coverage, String> {
    let text = std::str::from_utf8(bytes).map_err(|_| "The coverage is not UTF-8 text.")?;
    let text = text.trim_start_matches('\u{feff}').trim_start();
    if text.is_empty() {
        return Err("The coverage is empty.".into());
    }
    if text.starts_with('{') {
        json(text)
    } else {
        lcov(text)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lcov_adds_up_every_file() {
        let c = read(
            b"TN:\nSF:src/a.ts\nFNF:2\nFNH:1\nDA:1,5\nDA:2,0\nLF:10\nLH:5\nBRF:4\nBRH:1\nend_of_record\nSF:src/b.ts\nDA:1,1\nDA:2,0\nDA:3,2\nbroken\nend_of_record\nSF:src/empty.ts\nend_of_record\n",
        )
        .unwrap();
        assert_eq!(c.lines, Some(53.85));
        assert_eq!((c.branches, c.functions), (Some(25.0), Some(50.0)));
        assert_eq!(
            (c.files[0].file.as_str(), c.files[0].uncovered),
            ("src/a.ts", 5)
        );
        assert_eq!(c.files[1].lines, Some(66.67));
        assert_eq!(c.files[2].lines, None);
        assert!(
            read(b"SF:a\nLF:1")
                .unwrap_err()
                .contains("no end_of_record")
        );
    }

    #[test]
    fn istanbul_and_plain_percentages() {
        let c = read(
            br#"{"total":{"lines":{"total":10,"covered":9,"pct":90},"branches":{"pct":"Unknown"},"functions":{"pct":75.555}},
                "/src/a.ts":{"lines":{"total":10,"covered":9,"pct":90}},"/src/b.ts":{"lines":{"total":4,"covered":0,"pct":0}}}"#,
        )
        .unwrap();
        assert_eq!((c.lines, c.branches), (Some(90.0), None));
        assert!(c.functions.is_some_and(|f| (f - 75.56).abs() < 0.02));
        assert_eq!(c.files.len(), 2);
        assert_eq!(c.files[0].file, "/src/b.ts");
        let c = read(br#"{"lines": 87.5}"#).unwrap();
        assert_eq!(c.lines, Some(87.5));
        assert!(c.files.is_empty());
        for (text, part) in [
            ("", "empty"),
            ("{", "not coverage"),
            ("{}", "percentage"),
            (r#"{"lines": 101}"#, "0 to 100"),
            (r#"{"lines": {}}"#, "0 to 100"),
            (r#"{"lines": "many"}"#, "0 to 100"),
        ] {
            assert!(read(text.as_bytes()).unwrap_err().contains(part), "{text}");
        }
        assert!(read(&[0xff]).is_err());
    }
}
