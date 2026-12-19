//! How a business does next to the ones it competes with: six scores from 0 to 100, each from figures somebody or a
//! search gave, and one overall number. A part without figures has no score and counts for nothing; it is never zero.

use crate::util::{DAY_MS, round1};
use portal_engine::mcp::schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub const DIMENSIONS: [(&str, &str); 6] = [
    ("reach", "Reach"),
    ("engagement", "Engagement"),
    ("activity", "Activity"),
    ("growth", "Growth"),
    ("reputation", "Reputation"),
    ("web", "Web presence"),
];

/// How much each part counts, 0 to 10.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(default, deny_unknown_fields)]
pub struct Weights {
    pub reach: i64,
    pub engagement: i64,
    pub activity: i64,
    pub growth: i64,
    pub reputation: i64,
    pub web: i64,
}

impl Default for Weights {
    fn default() -> Self {
        Self {
            reach: 5,
            engagement: 5,
            activity: 3,
            growth: 4,
            reputation: 4,
            web: 2,
        }
    }
}

impl Weights {
    pub fn all(&self) -> [i64; 6] {
        [
            self.reach,
            self.engagement,
            self.activity,
            self.growth,
            self.reputation,
            self.web,
        ]
    }
}

/// What is known about one business, over all its accounts.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Facts {
    pub followers: Option<f64>,
    /// Interactions of a usual post as a percentage of followers.
    pub engagement: Option<f64>,
    pub posts_per_week: Option<f64>,
    /// Followers now against about 30 days ago, in percent.
    pub growth: Option<f64>,
    pub rating: Option<f64>,
    pub reviews: Option<f64>,
    /// Pages a web search shows for its website.
    pub pages: Option<f64>,
}

impl Facts {
    pub fn json(&self) -> Value {
        json!({
            "followers": self.followers, "engagement": self.engagement, "postsPerWeek": self.posts_per_week,
            "growth": self.growth, "rating": self.rating, "reviews": self.reviews, "pages": self.pages,
        })
    }
}

fn bound(n: f64) -> f64 {
    round1(n.clamp(0.0, 100.0))
}

/// A share of the biggest on a log scale: ten times smaller costs a fixed part, not nine tenths.
fn log_share(n: f64, biggest: f64) -> f64 {
    if n <= 0.0 {
        return 0.0;
    }
    bound(100.0 * (1.0 + n).ln() / (1.0 + biggest.max(n)).ln())
}

/// The six scores of one business. `biggest` are the largest followers and page counts among all of them.
pub fn parts(f: &Facts, biggest: (f64, f64)) -> [Option<f64>; 6] {
    [
        f.followers.map(|n| log_share(n, biggest.0)),
        // 2.5% is a good account (63), 6% an excellent one (91).
        f.engagement
            .map(|e| bound(100.0 * (1.0 - (-e.max(0.0) / 2.5).exp()))),
        // A post a day is full marks.
        f.posts_per_week.map(|p| bound(p / 7.0 * 100.0)),
        // Standing still is 50; 5% a month up is 100, 5% down is 0.
        f.growth.map(|g| bound(50.0 + g * 10.0)),
        // Few ratings pull toward 4 stars; 3 stars and less is 0, 5 stars is 100.
        f.rating.map(|r| {
            let n = f.reviews.unwrap_or(0.0).max(0.0);
            let fair = (r * n + 4.0 * 20.0) / (n + 20.0);
            bound((fair - 3.0) * 50.0)
        }),
        f.pages.map(|n| log_share(n, biggest.1)),
    ]
}

/// The weighted mean of the parts that have a score; none when no part has one.
pub fn overall(parts: &[Option<f64>; 6], weights: &Weights) -> Option<f64> {
    let (mut sum, mut weight) = (0.0, 0.0);
    for (p, w) in parts.iter().zip(weights.all()) {
        #[allow(clippy::cast_precision_loss)]
        let w = w.max(0) as f64;
        if let Some(p) = p {
            sum += p * w;
            weight += w;
        }
    }
    (weight > 0.0).then(|| round1(sum / weight))
}

/// Growth in percent from dated follower counts: the newest against the one closest to 30 days before it, when that
/// is at least a week older.
pub fn growth(points: &[(i64, f64)]) -> Option<f64> {
    let last = points.iter().max_by_key(|p| p.0)?;
    let target = last.0 - 30 * DAY_MS;
    let first = points
        .iter()
        .filter(|p| last.0 - p.0 >= 7 * DAY_MS && p.1 > 0.0)
        .min_by_key(|p| (p.0 - target).abs())?;
    Some(round1((last.1 - first.1) / first.1 * 100.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scores_come_only_from_what_is_known() {
        let nothing = parts(&Facts::default(), (0.0, 0.0));
        assert_eq!(nothing, [None; 6]);
        assert_eq!(overall(&nothing, &Weights::default()), None);

        let f = Facts {
            followers: Some(1_000.0),
            engagement: Some(2.5),
            posts_per_week: Some(3.5),
            growth: Some(5.0),
            rating: Some(5.0),
            reviews: Some(0.0),
            pages: Some(0.0),
        };
        let p = parts(&f, (100_000.0, 20.0));
        assert_eq!(p[0], Some(60.0));
        assert_eq!(p[1], Some(63.2));
        assert_eq!(p[2], Some(50.0));
        assert_eq!(p[3], Some(100.0));
        // No ratings yet says nothing about five stars.
        assert_eq!(p[4], Some(50.0));
        assert_eq!(p[5], Some(0.0));
        assert_eq!(f.json()["followers"], 1_000.0);
    }

    #[test]
    fn a_missing_part_leaves_its_weight_to_the_others() {
        let w = Weights {
            reach: 5,
            engagement: 5,
            ..Weights::default()
        };
        let only = [Some(80.0), None, None, None, None, None];
        assert_eq!(overall(&only, &w), Some(80.0));
        let two = [Some(80.0), Some(40.0), None, None, None, None];
        assert_eq!(overall(&two, &w), Some(60.0));
        let off = Weights { reach: 0, ..w };
        assert_eq!(overall(&only, &off), None);
    }

    #[test]
    fn growth_needs_a_week_between_two_counts() {
        let day = |d: i64| d * DAY_MS;
        assert_eq!(growth(&[]), None);
        assert_eq!(growth(&[(day(1), 100.0), (day(5), 120.0)]), None);
        assert_eq!(growth(&[(day(1), 0.0), (day(20), 120.0)]), None);
        assert_eq!(
            growth(&[(day(1), 50.0), (day(30), 100.0), (day(60), 110.0)]),
            Some(10.0)
        );
        assert_eq!(growth(&[(day(50), 100.0), (day(60), 90.0)]), Some(-10.0));
    }
}
