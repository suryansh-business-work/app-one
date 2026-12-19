//! Tracking rules: exceptions to the organization's tracking settings, for one platform, version, person, screen, page,
//! event or element, for as long as they are needed.
//!
//! Who is tracked is settled from the widest rule to the narrowest: everyone, a platform, a version, a person. A
//! narrower rule overrides a wider one. Between rules of the same width leaving out wins, then the smallest part.
//! What is tracked (a screen, page, event or element) can only be narrowed, never widened. The lists of the settings
//! themselves always hold.

use crate::ingest::{self, PLATFORMS, StoredEvent};
use crate::period::{DAY_MS, iso, parse_instant};
use crate::settings::Settings;
use crate::store;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::values::FieldErrors;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub const MAX_RULES: usize = 100;
/// A rule that follows one person in full ends within this many days.
pub const FOLLOW_DAYS: i64 = 30;
const MIN_REASON: usize = 3;
const MAX_REASON: usize = 300;
const MAX_MATCH: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, Default)]
#[serde(rename_all = "kebab-case")]
pub enum Scope {
    #[default]
    Everyone,
    Platform,
    Version,
    Person,
    Screen,
    Page,
    Event,
    Element,
}

impl Scope {
    /// Says who is tracked; the others say what.
    fn of_people(self) -> bool {
        self <= Self::Person
    }

    fn noun(self) -> &'static str {
        match self {
            Self::Everyone => "everyone",
            Self::Platform => "platform",
            Self::Version => "version",
            Self::Person => "person",
            Self::Screen => "screen",
            Self::Page => "page",
            Self::Event => "event",
            Self::Element => "element",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "kebab-case")]
pub enum Action {
    /// Nothing of it is stored.
    #[default]
    LeaveOut,
    /// Only a part of the visitors, `percent`.
    Sample,
    /// All of it, whatever a wider rule or the sample says.
    Track,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Rule {
    pub id: String,
    pub scope: Scope,
    /// What it is about: a platform, a version (`1.4.2`, `1.4.*`, `<2.0`), a person's id, a screen (`Checkout*`), a
    /// path, an event name, or an element's id or label. Empty for everyone.
    #[serde(rename = "match")]
    pub about: String,
    /// Only on this platform; empty for every platform.
    pub platform: String,
    pub action: Action,
    /// The part of the visitors a sample keeps, 1 to 99.
    pub percent: Option<i64>,
    pub enabled: bool,
    /// ISO instants; None from now on, and without an end.
    pub starts_at: Option<String>,
    pub ends_at: Option<String>,
    pub reason: String,
    pub updated_by: String,
    pub updated_at: String,
}

/// What a rule does at a moment.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum State {
    Off,
    Waiting,
    Active,
    Ended,
}

impl State {
    pub fn key(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::Waiting => "waiting",
            Self::Active => "active",
            Self::Ended => "ended",
        }
    }
}

/// Who or what is asked about: an event as it arrives, or a question on the page.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Subject {
    pub platform: String,
    pub version: String,
    pub person: String,
    pub device: String,
    pub screen: String,
    pub page: String,
    pub event: String,
    /// The element's id and label.
    #[serde(skip)]
    pub element: (String, String),
}

impl Subject {
    pub fn of(e: &StoredEvent) -> Self {
        Self {
            platform: e.platform.clone(),
            version: e.app_version.clone(),
            person: e.user_id.clone().unwrap_or_default(),
            device: e.device_id.clone(),
            screen: e.screen_name.clone(),
            page: e.path.clone(),
            event: e.event_name.clone(),
            element: (e.element_id.clone(), e.element_name.clone()),
        }
    }
}

/// What is stored of a subject, and the rules that decided it, the widest first.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Verdict {
    pub tracked: bool,
    pub percent: i64,
    pub because: Vec<String>,
}

fn numbers(v: &str) -> Vec<u64> {
    v.trim()
        .split(['.', '-', '+'])
        .map_while(|p| p.parse().ok())
        .collect()
}

/// `1.10` is after `1.9`, and `2` is the same as `2.0`.
fn compare(a: &str, b: &str) -> std::cmp::Ordering {
    let (a, b) = (numbers(a), numbers(b));
    (0..a.len().max(b.len()))
        .map(|i| a.get(i).unwrap_or(&0).cmp(b.get(i).unwrap_or(&0)))
        .find(|o| o.is_ne())
        .unwrap_or(std::cmp::Ordering::Equal)
}

const COMPARISONS: [&str; 4] = [">=", "<=", ">", "<"];

fn version_fits(pattern: &str, version: &str) -> bool {
    if version.is_empty() {
        return false;
    }
    for (i, sign) in COMPARISONS.iter().enumerate() {
        if let Some(of) = pattern.strip_prefix(sign) {
            let o = compare(version, of);
            return match i {
                0 => o.is_ge(),
                1 => o.is_le(),
                2 => o.is_gt(),
                _ => o.is_lt(),
            };
        }
    }
    match pattern.strip_suffix(".*") {
        Some(head) => version
            .strip_prefix(head)
            .is_some_and(|rest| rest.is_empty() || rest.starts_with('.')),
        None => pattern == version,
    }
}

fn is_version_pattern(p: &str) -> bool {
    let bare = COMPARISONS
        .iter()
        .find_map(|s| p.strip_prefix(s))
        .unwrap_or_else(|| p.strip_suffix(".*").unwrap_or(p))
        .trim();
    bare.starts_with(|c: char| c.is_ascii_digit())
        && bare
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || ".-+_".contains(c))
}

/// Whether `path` is `at` or a page under it.
pub fn under(at: &str, path: &str) -> bool {
    !path.is_empty()
        && path
            .strip_prefix(at.trim_end_matches('/'))
            .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
}

impl Rule {
    pub fn state(&self, now: i64) -> State {
        let at = |s: &Option<String>| s.as_deref().and_then(parse_instant);
        if !self.enabled {
            State::Off
        } else if at(&self.ends_at).is_some_and(|e| e <= now) {
            State::Ended
        } else if at(&self.starts_at).is_some_and(|s| s > now) {
            State::Waiting
        } else {
            State::Active
        }
    }

    fn fits(&self, s: &Subject) -> bool {
        if !self.platform.is_empty() && self.platform != s.platform {
            return false;
        }
        let about = self.about.as_str();
        match self.scope {
            Scope::Everyone => true,
            Scope::Platform => about == s.platform,
            Scope::Version => version_fits(about, &s.version),
            Scope::Person => {
                about == s.person
                    || about
                        .strip_prefix("d:")
                        .is_some_and(|d| !d.is_empty() && d == s.device)
            }
            Scope::Screen => match about.strip_suffix('*') {
                Some(head) => !s.screen.is_empty() && s.screen.starts_with(head),
                None => about == s.screen,
            },
            Scope::Page => under(about, &s.page),
            Scope::Event => about == s.event,
            Scope::Element => about == s.element.0 || about == s.element.1,
        }
    }

    /// "Version <2.0 on ios: left out".
    pub fn line(&self) -> String {
        let mut who = match self.scope {
            Scope::Everyone => "Everyone".to_owned(),
            s => {
                let noun = s.noun();
                format!("{}{} {}", noun[..1].to_uppercase(), &noun[1..], self.about)
            }
        };
        if !self.platform.is_empty() {
            who = format!("{who} on {}", self.platform);
        }
        let what = match self.action {
            Action::LeaveOut => "left out".to_owned(),
            Action::Sample => format!("{}% of the visitors", self.percent.unwrap_or(100)),
            Action::Track => "tracked in full".to_owned(),
        };
        format!("{who}: {what}")
    }

    /// Trims and checks a rule somebody wrote.
    pub fn checked(mut self, now: i64) -> Result<Self, FieldErrors> {
        let mut e = FieldErrors::new();
        let mut wrong = |key: &str, why: String| {
            e.entry(key.to_owned()).or_insert(why);
        };
        for s in [&mut self.about, &mut self.platform, &mut self.reason] {
            *s = s.trim().to_owned();
        }
        let about = self.about.as_str();
        if self.scope == Scope::Everyone {
            self.about.clear();
        } else if about.is_empty() || about.chars().count() > MAX_MATCH {
            wrong("match", format!("Name the {}.", self.scope.noun()));
        } else {
            match self.scope {
                Scope::Platform if !PLATFORMS.contains(&about) => {
                    wrong("match", "Choose a platform.".into());
                }
                Scope::Version if !is_version_pattern(about) => {
                    wrong("match", "Write a version like 1.4.2, 1.4.* or <2.0.".into());
                }
                Scope::Screen if about == "*" => {
                    wrong("match", "Name the screen, or how its name starts.".into());
                }
                Scope::Page if !about.starts_with('/') => {
                    wrong("match", "Start the path with /, like /admin.".into());
                }
                Scope::Event if !ingest::is_event_name(about) => {
                    wrong(
                        "match",
                        "Write the event’s name in snake_case, like sign_up.".into(),
                    );
                }
                _ => {}
            }
        }
        if !self.platform.is_empty() {
            if matches!(self.scope, Scope::Everyone | Scope::Platform) {
                self.platform.clear();
            } else if !PLATFORMS.contains(&self.platform.as_str()) {
                wrong("platform", "Choose a platform.".into());
            }
        }
        match self.action {
            Action::Sample if self.scope == Scope::Person => {
                wrong("action", "One person is left out or tracked.".into());
            }
            Action::Sample if !self.percent.is_some_and(|p| (1..=99).contains(&p)) => {
                wrong("percent", "Use 1 to 99 percent.".into());
            }
            Action::Track if self.scope == Scope::Everyone || !self.scope.of_people() => {
                wrong(
                    "action",
                    "Tracking in full is for a platform, a version or a person.".into(),
                );
            }
            _ => {}
        }
        if self.action != Action::Sample {
            self.percent = None;
        }
        let mut at = |key: &str, v: &mut Option<String>| {
            let typed = v.take().filter(|s| !s.trim().is_empty())?;
            let read = parse_instant(&typed);
            match read {
                Some(ms) => *v = Some(iso(ms)),
                None => wrong(key, "Choose a date and time.".into()),
            }
            read
        };
        let starts = at("startsAt", &mut self.starts_at);
        let ends = at("endsAt", &mut self.ends_at);
        if let Some(end) = ends {
            if end <= now {
                wrong("endsAt", "Choose a moment that is still to come.".into());
            } else if starts.is_some_and(|s| s >= end) {
                wrong("endsAt", "It ends after it starts.".into());
            }
        }
        if self.scope == Scope::Person
            && self.action == Action::Track
            && ends.is_none_or(|end| end > now + FOLLOW_DAYS * DAY_MS)
        {
            wrong(
                "endsAt",
                format!("Following one person ends within {FOLLOW_DAYS} days."),
            );
        }
        if !(MIN_REASON..=MAX_REASON).contains(&self.reason.chars().count()) {
            wrong(
                "reason",
                format!("Say why, in {MIN_REASON} to {MAX_REASON} characters."),
            );
        }
        if e.is_empty() { Ok(self) } else { Err(e) }
    }

    /// For the page: the rule with what it does now.
    pub fn shown(&self, now: i64) -> Value {
        let mut v = serde_json::to_value(self).unwrap_or_default();
        v["state"] = json!(self.state(now).key());
        v
    }
}

/// What of `s` is stored at `now`.
pub fn decide(settings: &Settings, rules: &[Rule], s: &Subject, now: i64) -> Verdict {
    let mut v = Verdict {
        tracked: settings.collecting,
        percent: settings.sample_percent,
        because: Vec::new(),
    };
    if !settings.collecting {
        v.because.push("Tracking is switched off.".into());
        return v;
    }
    if settings.sample_percent < 100 {
        v.because.push(format!(
            "The settings track {}% of the visitors.",
            settings.sample_percent
        ));
    }
    let active: Vec<&Rule> = rules
        .iter()
        .filter(|r| r.state(now) == State::Active && r.fits(s))
        .collect();
    for scope in [
        Scope::Everyone,
        Scope::Platform,
        Scope::Version,
        Scope::Person,
    ] {
        let of: Vec<&&Rule> = active.iter().filter(|r| r.scope == scope).collect();
        let Some(strongest) = of.iter().min_by_key(|r| match r.action {
            Action::LeaveOut => 0,
            Action::Sample => r.percent.unwrap_or(100),
            Action::Track => 100,
        }) else {
            continue;
        };
        v.tracked = strongest.action != Action::LeaveOut;
        v.percent = strongest.percent.unwrap_or(100);
        v.because.push(strongest.line());
    }
    if settings.excluded_events.contains(&s.event)
        || settings.excluded_paths.iter().any(|p| under(p, &s.page))
    {
        v.tracked = false;
        v.because
            .push("The settings leave this event or page out.".into());
    }
    for r in active.iter().filter(|r| !r.scope.of_people()) {
        match r.action {
            Action::Sample => v.percent = v.percent.min(r.percent.unwrap_or(100)),
            _ => v.tracked = false,
        }
        v.because.push(r.line());
    }
    v
}

/// Puts a rule somebody wrote into the list: a new one, or in the place of the one it changes.
pub fn put(rules: &mut Vec<Rule>, rule: Rule, by: &str, now: i64) -> ApiResult<Rule> {
    let mut rule = rule.checked(now).map_err(ApiError::invalid)?;
    rule.updated_by = by.to_owned();
    rule.updated_at = iso(now);
    if rule.id.is_empty() {
        if rules.len() >= MAX_RULES {
            return Err(ApiError::bad_request(format!(
                "There are {MAX_RULES} rules already. Delete the ones that ended first."
            )));
        }
        rule.id = store::uuid_like();
        rules.push(rule.clone());
    } else {
        *rules
            .iter_mut()
            .find(|r| r.id == rule.id)
            .ok_or_else(gone)? = rule.clone();
    }
    Ok(rule)
}

pub fn take(rules: &mut Vec<Rule>, id: &str) -> ApiResult<Rule> {
    let at = rules.iter().position(|r| r.id == id).ok_or_else(gone)?;
    Ok(rules.remove(at))
}

fn gone() -> ApiError {
    ApiError::not_found("This rule is gone. Reload the page.")
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_797_076_800_000; // 2026-12-12T12:00:00Z

    fn rule(scope: Scope, about: &str, action: Action) -> Rule {
        Rule {
            id: format!("{scope:?}{about}"),
            scope,
            about: about.into(),
            action,
            percent: (action == Action::Sample).then_some(20),
            enabled: true,
            reason: "because".into(),
            ..Rule::default()
        }
    }

    fn phone() -> Subject {
        Subject {
            platform: "ios".into(),
            version: "1.10.0".into(),
            person: "u-1".into(),
            device: "dev-1".into(),
            screen: "Checkout / Pay".into(),
            page: "/shop/pay".into(),
            event: "element_click".into(),
            element: ("pay-now".into(), "Pay".into()),
        }
    }

    fn verdict(rules: &[Rule]) -> (bool, i64) {
        let v = decide(&Settings::default(), rules, &phone(), NOW);
        (v.tracked, v.percent)
    }

    #[test]
    fn versions_are_compared_by_their_numbers() {
        for (pattern, version, fits) in [
            ("1.4.2", "1.4.2", true),
            ("1.4.2", "1.4.20", false),
            ("1.4.*", "1.4.9", true),
            ("1.4.*", "1.4", true),
            ("1.4.*", "1.40.1", false),
            ("<1.10", "1.9.5", true),
            ("<1.10", "1.10.0", false),
            ("<=1.10", "1.10.0", true),
            (">1.9", "1.10", true),
            (">=2", "2.0.0-beta", true),
            (">=2", "", false),
        ] {
            assert_eq!(
                version_fits(pattern, version),
                fits,
                "{pattern} on {version}"
            );
        }
        for bad in ["latest", "<", "1.4 or 1.5", "*"] {
            assert!(!is_version_pattern(bad), "{bad}");
        }
    }

    #[test]
    fn a_narrower_rule_overrides_a_wider_one_and_leaving_out_wins_a_tie() {
        let off = rule(Scope::Platform, "ios", Action::LeaveOut);
        assert_eq!(verdict(std::slice::from_ref(&off)), (false, 100));
        let some = rule(Scope::Version, "1.10.*", Action::Sample);
        assert_eq!(verdict(&[off.clone(), some.clone()]), (true, 20));
        let follow = rule(Scope::Person, "u-1", Action::Track);
        assert_eq!(verdict(&[follow.clone(), off.clone(), some]), (true, 100));
        let device = rule(Scope::Person, "d:dev-1", Action::LeaveOut);
        assert_eq!(verdict(&[follow, device]), (false, 100));
        // Another platform's, one that is off, one that ended and one that waits do nothing.
        let mut others = [off.clone(), off.clone(), off.clone(), off];
        others[0].about = "android".into();
        others[1].enabled = false;
        others[2].ends_at = Some(iso(NOW - 1));
        others[3].starts_at = Some(iso(NOW + 1));
        assert_eq!(verdict(&others), (true, 100));
        assert_eq!(
            others.map(|r| r.state(NOW).key()),
            ["active", "off", "ended", "waiting"]
        );
    }

    #[test]
    fn what_is_tracked_is_only_ever_narrowed() {
        let follow = rule(Scope::Person, "u-1", Action::Track);
        for (scope, about) in [
            (Scope::Screen, "Checkout*"),
            (Scope::Page, "/shop/"),
            (Scope::Event, "element_click"),
            (Scope::Element, "Pay"),
            (Scope::Element, "pay-now"),
        ] {
            let left = rule(scope, about, Action::LeaveOut);
            assert_eq!(
                verdict(&[follow.clone(), left.clone()]),
                (false, 100),
                "{about}"
            );
            let mut elsewhere = left;
            elsewhere.platform = "web".into();
            assert_eq!(verdict(&[elsewhere]), (true, 100));
        }
        let part = rule(Scope::Screen, "Checkout / Pay", Action::Sample);
        assert_eq!(verdict(&[follow, part]), (true, 20));
        assert_eq!(
            verdict(&[rule(Scope::Screen, "Home", Action::LeaveOut)]),
            (true, 100)
        );
        // The settings' own lists hold for everybody.
        let s = Settings {
            excluded_paths: vec!["/shop".into()],
            sample_percent: 40,
            ..Settings::default()
        };
        let v = decide(&s, &[], &phone(), NOW);
        assert_eq!((v.tracked, v.percent, v.because.len()), (false, 40, 2));
        let off = Settings {
            collecting: false,
            ..Settings::default()
        };
        assert!(!decide(&off, &[], &phone(), NOW).tracked);
    }

    fn problems(r: Rule) -> Vec<String> {
        r.checked(NOW)
            .err()
            .map(|e| e.into_keys().collect())
            .unwrap_or_default()
    }

    #[test]
    fn a_rule_is_checked_for_what_it_is_about() {
        for (scope, bad) in [
            (Scope::Platform, "fridge"),
            (Scope::Version, "latest"),
            (Scope::Screen, "*"),
            (Scope::Page, "admin"),
            (Scope::Event, "Sign up"),
            (Scope::Element, " "),
        ] {
            assert_eq!(
                problems(rule(scope, bad, Action::LeaveOut)),
                ["match"],
                "{bad}"
            );
        }
        assert_eq!(
            problems(rule(Scope::Person, "u-1", Action::Sample)),
            ["action"]
        );
        assert_eq!(
            problems(rule(Scope::Everyone, "", Action::Track)),
            ["action"]
        );
        assert_eq!(
            problems(rule(Scope::Event, "sign_up", Action::Track)),
            ["action"]
        );
        let mut r = rule(Scope::Screen, "Home", Action::Sample);
        r.percent = Some(100);
        r.platform = "fridge".into();
        r.reason = "x".into();
        r.starts_at = Some("soon".into());
        r.ends_at = Some(iso(NOW - 5));
        let mut wrong = problems(r);
        wrong.sort();
        assert_eq!(
            wrong,
            ["endsAt", "percent", "platform", "reason", "startsAt"]
        );
        let mut r = rule(Scope::Screen, "Home", Action::LeaveOut);
        r.starts_at = Some(iso(NOW + 9));
        r.ends_at = Some(iso(NOW + 5));
        assert_eq!(problems(r), ["endsAt"]);
    }

    #[test]
    fn following_one_person_ends_by_itself() {
        let mut r = rule(Scope::Person, "u-1", Action::Track);
        assert_eq!(problems(r.clone()), ["endsAt"]);
        r.ends_at = Some(iso(NOW + (FOLLOW_DAYS + 1) * DAY_MS));
        assert_eq!(problems(r.clone()), ["endsAt"]);
        r.ends_at = Some(iso(NOW + FOLLOW_DAYS * DAY_MS));
        r.percent = Some(5);
        let ok = r.checked(NOW).unwrap();
        assert_eq!(ok.percent, None);
        assert_eq!(ok.line(), "Person u-1: tracked in full");
        // What cannot narrow anything is dropped.
        let mut all = rule(Scope::Everyone, "x", Action::Sample);
        all.platform = "web".into();
        all.ends_at = Some(" ".into());
        let all = all.checked(NOW).unwrap();
        assert_eq!(
            (all.about.as_str(), all.platform.as_str(), &all.ends_at),
            ("", "", &None)
        );
        assert_eq!(all.line(), "Everyone: 20% of the visitors");
    }

    #[test]
    fn the_list_takes_new_rules_and_changes_old_ones() {
        let mut list = Vec::new();
        let mut r = rule(Scope::Event, "scroll", Action::LeaveOut);
        r.id = String::new();
        let made = put(&mut list, r.clone(), "olga@acme.com", NOW).unwrap();
        assert_eq!(
            (made.id.len(), made.updated_by.as_str()),
            (32, "olga@acme.com")
        );
        let mut changed = made.clone();
        changed.platform = "web".into();
        put(&mut list, changed, "max@acme.com", NOW).unwrap();
        assert_eq!((list.len(), list[0].platform.as_str()), (1, "web"));
        assert_eq!(list[0].line(), "Event scroll on web: left out");
        assert_eq!(list[0].shown(NOW)["state"], "active");
        let mut unknown = made.clone();
        unknown.id = "nobody".into();
        assert!(put(&mut list, unknown, "", NOW).is_err());
        assert!(take(&mut list, "nobody").is_err());
        take(&mut list, &made.id).unwrap();
        assert!(list.is_empty());
        let mut full = vec![made; MAX_RULES];
        assert!(put(&mut full, r, "", NOW).is_err());
    }
}
