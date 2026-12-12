//! The request log's figures: how many calls, how many failed, and how long they took (mean and 95th percentile).

use portal_engine::calendar::add_days;
use serde::Serialize;

/// One logged request: its day (`YYYY-MM-DD`), outcome and duration.
#[derive(Debug, Clone)]
pub struct Row {
    pub day: String,
    pub outcome: String,
    pub ms: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Day {
    pub day: String,
    pub total: u64,
    pub failed: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Count {
    pub outcome: String,
    pub count: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub from: String,
    pub to: String,
    pub total: u64,
    pub failed: u64,
    /// failed ÷ total, 0..1; null when there were no requests.
    pub error_rate: Option<f64>,
    pub avg_ms: Option<f64>,
    pub p95_ms: Option<f64>,
    pub by_outcome: Vec<Count>,
    pub per_day: Vec<Day>,
}

pub const OUTCOMES: &[&str] = &["success", "client-error", "server-error", "refused"];

/// The outcome of an HTTP status: 2xx and 3xx succeed, 4xx are the caller's, 5xx the server's.
pub fn outcome(status: u16) -> &'static str {
    match status {
        0..=399 => "success",
        400..=499 => "client-error",
        _ => "server-error",
    }
}

/// The nearest-rank percentile `p` (0–100) of sorted values; None for none.
pub fn percentile(sorted: &[f64], p: f64) -> Option<f64> {
    if sorted.is_empty() {
        return None;
    }
    #[allow(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        clippy::cast_precision_loss
    )]
    let rank = ((p / 100.0) * sorted.len() as f64).ceil() as usize;
    Some(sorted[rank.clamp(1, sorted.len()) - 1])
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

/// The figures for the `days` days that end on `today` (both included).
pub fn summarize(rows: &[Row], today: &str, days: i64) -> Stats {
    let days = days.clamp(1, 90);
    let from = add_days(today, 1 - days);
    let inside: Vec<&Row> = rows
        .iter()
        .filter(|r| r.day.as_str() >= from.as_str() && r.day.as_str() <= today)
        .collect();
    let total = inside.len() as u64;
    let failed = inside.iter().filter(|r| r.outcome != "success").count() as u64;
    let mut ms: Vec<f64> = inside.iter().filter_map(|r| r.ms).collect();
    ms.sort_by(f64::total_cmp);
    #[allow(clippy::cast_precision_loss)]
    let avg_ms = (!ms.is_empty()).then(|| round1(ms.iter().sum::<f64>() / ms.len() as f64));
    #[allow(clippy::cast_precision_loss)]
    let error_rate = (total > 0).then(|| failed as f64 / total as f64);
    let by_outcome = OUTCOMES
        .iter()
        .map(|o| Count {
            outcome: (*o).to_owned(),
            count: inside.iter().filter(|r| r.outcome == *o).count() as u64,
        })
        .collect();
    let per_day = (0..days)
        .map(|i| {
            let day = add_days(&from, i);
            let of_day: Vec<&&Row> = inside.iter().filter(|r| r.day == day).collect();
            Day {
                total: of_day.len() as u64,
                failed: of_day.iter().filter(|r| r.outcome != "success").count() as u64,
                day,
            }
        })
        .collect();
    Stats {
        from,
        to: today.to_owned(),
        total,
        failed,
        error_rate,
        avg_ms,
        p95_ms: percentile(&ms, 95.0),
        by_outcome,
        per_day,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(day: &str, outcome: &str, ms: f64) -> Row {
        Row {
            day: day.into(),
            outcome: outcome.into(),
            ms: Some(ms),
        }
    }

    #[test]
    fn status_codes_map_to_outcomes() {
        assert_eq!(outcome(200), "success");
        assert_eq!(outcome(304), "success");
        assert_eq!(outcome(401), "client-error");
        assert_eq!(outcome(429), "client-error");
        assert_eq!(outcome(500), "server-error");
    }

    #[test]
    fn the_95th_percentile_is_nearest_rank() {
        let v: Vec<f64> = (1..=20).map(f64::from).collect();
        assert_eq!(percentile(&v, 95.0), Some(19.0));
        assert_eq!(percentile(&v, 50.0), Some(10.0));
        assert_eq!(percentile(&[7.0], 95.0), Some(7.0));
        assert_eq!(percentile(&[], 95.0), None);
    }

    #[test]
    fn a_week_of_requests_is_counted_by_day_and_outcome() {
        let rows = vec![
            row("2026-12-12", "success", 10.0),
            row("2026-12-12", "server-error", 50.0),
            row("2026-12-10", "refused", 2.0),
            row("2026-12-06", "success", 30.0),
            // Outside the window.
            row("2026-12-05", "success", 900.0),
            row("2026-12-13", "success", 900.0),
        ];
        let s = summarize(&rows, "2026-12-12", 7);
        assert_eq!(s.from, "2026-12-06");
        assert_eq!(s.total, 4);
        assert_eq!(s.failed, 2);
        assert_eq!(s.error_rate, Some(0.5));
        assert_eq!(s.avg_ms, Some(23.0));
        assert_eq!(s.p95_ms, Some(50.0));
        assert_eq!(s.per_day.len(), 7);
        assert_eq!(
            s.per_day[6],
            Day {
                day: "2026-12-12".into(),
                total: 2,
                failed: 1
            }
        );
        assert_eq!(s.per_day[1].total, 0);
        let refused = s
            .by_outcome
            .iter()
            .find(|c| c.outcome == "refused")
            .unwrap();
        assert_eq!(refused.count, 1);
    }

    #[test]
    fn no_requests_have_no_rates() {
        let s = summarize(&[], "2026-12-12", 0);
        assert_eq!(s.total, 0);
        assert_eq!(s.error_rate, None);
        assert_eq!(s.avg_ms, None);
        assert_eq!(s.p95_ms, None);
        assert_eq!(s.per_day.len(), 1, "at least one day");
    }
}
