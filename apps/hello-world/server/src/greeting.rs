//! The greeting rules, shared by GraphQL and MCP. The clients mirror them.

/// Longest name accepted, in characters, after trimming.
pub const MAX_NAME_CHARS: usize = 50;

/// Why a name was refused.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NameError {
    pub message: &'static str,
}

/// Builds the greeting: "Hello, <name>!", or "Hello, World!" when the name is missing or blank.
pub fn greet(name: Option<&str>) -> Result<String, NameError> {
    let name = name.map(str::trim).unwrap_or_default();
    if name.chars().any(char::is_control) {
        return Err(NameError {
            message: "Remove line breaks and other control characters",
        });
    }
    if name.chars().count() > MAX_NAME_CHARS {
        return Err(NameError {
            message: "Use 50 characters or fewer",
        });
    }
    let who = if name.is_empty() { "World" } else { name };
    Ok(format!("Hello, {who}!"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn greets_by_name_after_trimming() {
        assert_eq!(greet(Some("  Asha  ")).unwrap(), "Hello, Asha!");
        assert_eq!(greet(Some("सूर्यांश")).unwrap(), "Hello, सूर्यांश!");
    }

    #[test]
    fn greets_the_world_without_a_name() {
        assert_eq!(greet(None).unwrap(), "Hello, World!");
        assert_eq!(greet(Some("   ")).unwrap(), "Hello, World!");
    }

    #[test]
    fn counts_characters_not_bytes() {
        assert!(greet(Some(&"é".repeat(50))).is_ok());
        assert_eq!(
            greet(Some(&"a".repeat(51))).unwrap_err().message,
            "Use 50 characters or fewer"
        );
    }

    #[test]
    fn refuses_control_characters() {
        assert!(greet(Some("Asha\nRao")).is_err());
        assert!(greet(Some("Asha\u{7}")).is_err());
    }
}
