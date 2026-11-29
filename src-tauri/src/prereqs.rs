use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrerequisiteStatus {
    pub uv_ok: bool,
    pub uv_version: Option<String>,
    pub python_ok: bool,
    pub python_version: Option<String>,
    pub litert_ok: bool,
    pub litert_version: Option<String>,
    pub missing_tier: Option<u8>,
    pub all_satisfied: bool,
}

pub fn parse_python_version(version: &str) -> Option<(u64, u64)> {
    let start = version.find(|character: char| character.is_ascii_digit())?;
    let mut parts = version[start..].split_whitespace().next()?.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next()?.parse().ok()?;
    Some((major, minor))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn python_version_must_be_at_least_3_10() {
        assert!(parse_python_version("Python 3.10.14").is_some_and(|v| v >= (3, 10)));
        assert!(parse_python_version("Python 3.9.19").is_some_and(|v| v < (3, 10)));
    }
}
