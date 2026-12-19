//! Who may change whose access. These rules hold for the pages and the MCP tools alike: nobody changes their own
//! access, only an owner changes an owner or makes one, and an organization always keeps an owner.

use portal_engine::error::{ApiError, ApiResult};
use portal_engine::tenancy::Member;
use portal_engine::values::FieldErrors;

/// How much say a person has in an organization.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Rank {
    /// The DashApp team.
    Platform,
    Owner,
    Admin,
    Member,
}

impl Rank {
    pub fn of_role(role: &str) -> Self {
        match role {
            "owner" => Self::Owner,
            "admin" => Self::Admin,
            _ => Self::Member,
        }
    }

    pub fn manages(self) -> bool {
        self != Self::Member
    }

    /// May they change an owner, or make one?
    fn over_owners(self) -> bool {
        matches!(self, Self::Platform | Self::Owner)
    }
}

/// What a change of access does.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    /// Someone new joins.
    Invite,
    /// A member gets another role or other portals.
    Access,
    /// A member leaves for good.
    Remove,
    /// A member is locked out for a while; what they had is kept.
    Suspend,
    /// A suspended member gets back what they had.
    Restore,
}

impl Action {
    pub fn parse(raw: &str) -> Option<Self> {
        Some(match raw {
            "invite" => Self::Invite,
            "access" => Self::Access,
            "remove" => Self::Remove,
            "suspend" => Self::Suspend,
            "restore" => Self::Restore,
            _ => return None,
        })
    }

    pub fn key(self) -> &'static str {
        match self {
            Self::Invite => "invite",
            Self::Access => "access",
            Self::Remove => "remove",
            Self::Suspend => "suspend",
            Self::Restore => "restore",
        }
    }

    /// The person is no member once it is done.
    pub fn takes_away(self) -> bool {
        matches!(self, Self::Remove | Self::Suspend)
    }
}

/// Refuses a change of `target` by someone who may not make it. `from` is the role they have now, `to` the one they
/// get (`None`: no member).
pub fn may_change(
    rank: Rank,
    by: &str,
    target: &str,
    from: Option<&str>,
    to: Option<&str>,
) -> ApiResult<()> {
    if !rank.manages() {
        return Err(ApiError::forbidden(
            "Only organization owners and admins can do this.",
        ));
    }
    if by.trim().eq_ignore_ascii_case(target.trim()) {
        return Err(ApiError::forbidden(
            "You cannot change your own access. Another owner or admin has to do it.",
        ));
    }
    if from == Some("owner") && !rank.over_owners() {
        return Err(ApiError::forbidden("Only an owner can change an owner."));
    }
    if to == Some("owner") && !rank.over_owners() {
        return Err(ApiError::forbidden(
            "Only an owner can make someone an owner.",
        ));
    }
    Ok(())
}

/// A change that is waiting to be applied: who, and the role they get (`None`: no member).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Pending {
    pub email: String,
    pub to: Option<String>,
}

/// Would the organization still have an owner after `target` gets `to`? Changes that wait count as if they were done
/// when they take an owner away; an owner who still waits to become one does not count.
pub fn keeps_an_owner(
    members: &[Member],
    waiting: &[Pending],
    target: &str,
    to: Option<&str>,
) -> bool {
    let owner_now = |email: &str| {
        members
            .iter()
            .any(|m| m.email == email && m.role == "owner")
    };
    if !owner_now(target) || to == Some("owner") {
        return true;
    }
    members.iter().any(|m| {
        m.role == "owner"
            && m.email != target
            && !waiting
                .iter()
                .any(|w| w.email == m.email && w.to.as_deref() != Some("owner"))
    })
}

/// The portals a role opens, checked against `catalog`, sorted and without repeats. Owners and admins open every
/// portal, so none are kept for them.
pub fn clean_portals(
    role: &str,
    portals: &[String],
    catalog: &[String],
) -> Result<Vec<String>, FieldErrors> {
    let mut errors = FieldErrors::new();
    if !["owner", "admin", "member"].contains(&role) {
        errors.insert("role".into(), "Choose owner, admin or member.".into());
        return Err(errors);
    }
    if role != "member" {
        return Ok(Vec::new());
    }
    let mut out: Vec<String> = portals.iter().map(|p| p.trim().to_lowercase()).collect();
    out.retain(|p| !p.is_empty());
    out.sort();
    out.dedup();
    if let Some(unknown) = out.iter().find(|p| !catalog.contains(p)) {
        errors.insert(
            "portals".into(),
            format!("There is no portal \"{unknown}\"."),
        );
    } else if out.is_empty() {
        errors.insert("portals".into(), "Choose at least one portal.".into());
    }
    if errors.is_empty() {
        Ok(out)
    } else {
        Err(errors)
    }
}

pub const REASON_MIN: usize = 3;
pub const REASON_MAX: usize = 500;

/// The trimmed reason, 3 to 500 characters.
pub fn reason(raw: &str) -> Result<String, FieldErrors> {
    let text = raw.trim();
    let n = text.chars().count();
    if (REASON_MIN..=REASON_MAX).contains(&n) {
        return Ok(text.to_owned());
    }
    let message = if n < REASON_MIN {
        "Say why, in a few words."
    } else {
        "Use at most 500 characters."
    };
    Err(FieldErrors::from([(
        "reason".to_owned(),
        message.to_owned(),
    )]))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn person(email: &str, role: &str) -> Member {
        Member {
            email: email.into(),
            role: role.into(),
            portals: vec![],
        }
    }

    #[test]
    fn ranks_decide_who_may_change_whom() {
        let may =
            |rank, from, to| may_change(rank, "me@acme.com", "you@acme.com", from, to).is_ok();
        assert!(may(Rank::Owner, Some("owner"), None));
        assert!(may(Rank::Platform, None, Some("owner")));
        assert!(may(Rank::Admin, Some("admin"), Some("member")));
        assert!(!may(Rank::Admin, Some("owner"), Some("member")));
        assert!(!may(Rank::Admin, Some("member"), Some("owner")));
        assert!(!may(Rank::Member, None, Some("member")));
        for rank in [Rank::Platform, Rank::Owner, Rank::Admin] {
            let own = may_change(
                rank,
                "Me@acme.com",
                "me@ACME.com",
                Some("admin"),
                Some("admin"),
            );
            assert!(own.is_err(), "nobody changes their own access");
        }
        assert_eq!(Rank::of_role("owner"), Rank::Owner);
        assert_eq!(Rank::of_role("admin"), Rank::Admin);
        assert_eq!(Rank::of_role("guest"), Rank::Member);
    }

    #[test]
    fn an_owner_always_stays() {
        let members = [
            person("a@x.co", "owner"),
            person("b@x.co", "owner"),
            person("c@x.co", "admin"),
        ];
        assert!(keeps_an_owner(&members, &[], "a@x.co", None));
        assert!(keeps_an_owner(&members, &[], "c@x.co", None));
        assert!(keeps_an_owner(&members[1..], &[], "b@x.co", Some("owner")));
        assert!(!keeps_an_owner(&members[1..], &[], "b@x.co", Some("admin")));
        let b_leaves = [Pending {
            email: "b@x.co".into(),
            to: None,
        }];
        assert!(!keeps_an_owner(&members, &b_leaves, "a@x.co", None));
        let c_becomes = [Pending {
            email: "c@x.co".into(),
            to: Some("owner".into()),
        }];
        assert!(
            !keeps_an_owner(&members[1..], &c_becomes, "b@x.co", None),
            "someone who only waits to be an owner does not count"
        );
    }

    #[test]
    fn portals_are_checked_and_sorted() {
        let catalog = ["admin".to_owned(), "crm".to_owned()];
        let clean = |role: &str, portals: &[&str]| {
            let portals: Vec<String> = portals.iter().map(|p| (*p).to_owned()).collect();
            clean_portals(role, &portals, &catalog)
        };
        assert_eq!(
            clean("member", &["crm", " Admin ", "crm", ""]).unwrap(),
            ["admin", "crm"]
        );
        assert!(clean("owner", &["crm"]).unwrap().is_empty());
        assert!(clean("member", &[]).unwrap_err().contains_key("portals"));
        assert!(clean("member", &["tv"]).unwrap_err()["portals"].contains("tv"));
        assert!(clean("boss", &["crm"]).unwrap_err().contains_key("role"));
    }

    #[test]
    fn a_reason_is_a_few_words() {
        assert_eq!(reason("  left the team ").unwrap(), "left the team");
        assert!(reason(" a ").is_err());
        assert!(reason(&"x".repeat(501)).is_err());
    }

    #[test]
    fn actions_have_keys() {
        for a in [
            Action::Invite,
            Action::Access,
            Action::Remove,
            Action::Suspend,
            Action::Restore,
        ] {
            assert_eq!(Action::parse(a.key()), Some(a));
        }
        assert_eq!(Action::parse("promote"), None);
        assert!(Action::Remove.takes_away() && !Action::Invite.takes_away());
    }
}
