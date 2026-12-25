//! Semantic versions (semver.org 2.0.0), as app manifests and market entries carry them
//! (`specs/app/v0/app.schema.json#/$defs/Version`): parsed strictly, ordered by precedence (a
//! pre-release below its release, numeric identifiers below text ones, build metadata left out of
//! the order), and the next patch. Pure.

use std::cmp::Ordering;
use std::fmt;

/// One parsed version; `text` is what it was parsed from, build metadata and all.
#[derive(Debug, Clone)]
pub(crate) struct Version {
    core: [u64; 3],
    pre: Vec<Label>,
    text: String,
}

/// One dot-separated pre-release identifier.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Label {
    Number(u64),
    Text(String),
}

impl Version {
    /// `text` as a version, or `None` when it is not SemVer.
    pub(crate) fn parse(text: &str) -> Option<Self> {
        let (rest, build) = match text.split_once('+') {
            Some((rest, build)) => (rest, Some(build)),
            None => (text, None),
        };
        if build.is_some_and(|build| !build.split('.').all(identifier)) {
            return None;
        }
        let (numbers, pre) = match rest.split_once('-') {
            Some((numbers, pre)) => (numbers, Some(pre)),
            None => (rest, None),
        };
        let mut core = [0u64; 3];
        let mut parts = numbers.split('.');
        for slot in &mut core {
            *slot = number(parts.next()?)?;
        }
        if parts.next().is_some() {
            return None;
        }
        let pre = match pre {
            None => Vec::new(),
            Some(pre) => pre.split('.').map(label).collect::<Option<Vec<_>>>()?,
        };
        Some(Self {
            core,
            pre,
            text: text.to_owned(),
        })
    }

    /// The release it is or leads to: `major.minor.patch`, without pre-release or build.
    pub(crate) fn release(&self) -> Self {
        let [major, minor, patch] = self.core;
        Self {
            core: self.core,
            pre: Vec::new(),
            text: format!("{major}.{minor}.{patch}"),
        }
    }

    /// The next patch: `major.minor.(patch + 1)`, without pre-release or build.
    pub(crate) fn next_patch(&self) -> Self {
        let [major, minor, patch] = self.core;
        let core = [major, minor, patch.saturating_add(1)];
        Self {
            core,
            pre: Vec::new(),
            text: format!("{major}.{minor}.{}", core[2]),
        }
    }
}

/// An identifier: ASCII letters, digits and hyphens, not empty.
fn identifier(part: &str) -> bool {
    !part.is_empty() && part.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

/// A numeric identifier: digits, without a leading zero, that fit in a u64.
fn number(part: &str) -> Option<u64> {
    let digits = !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit());
    if !digits || (part.len() > 1 && part.starts_with('0')) {
        return None;
    }
    part.parse().ok()
}

fn label(part: &str) -> Option<Label> {
    if !identifier(part) {
        return None;
    }
    if part.bytes().all(|b| b.is_ascii_digit()) {
        return number(part).map(Label::Number);
    }
    Some(Label::Text(part.to_owned()))
}

impl PartialEq for Version {
    fn eq(&self, other: &Self) -> bool {
        self.cmp(other) == Ordering::Equal
    }
}

impl Eq for Version {}

impl PartialOrd for Version {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for Version {
    /// semver.org §11: the three numbers, then a pre-release below none, identifier by identifier,
    /// numbers below text, a shorter list below a longer one it begins.
    fn cmp(&self, other: &Self) -> Ordering {
        self.core
            .cmp(&other.core)
            .then_with(|| match (self.pre.is_empty(), other.pre.is_empty()) {
                (true, true) => Ordering::Equal,
                (true, false) => Ordering::Greater,
                (false, true) => Ordering::Less,
                (false, false) => self.pre.cmp(&other.pre),
            })
    }
}

impl PartialOrd for Label {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for Label {
    fn cmp(&self, other: &Self) -> Ordering {
        match (self, other) {
            (Label::Number(a), Label::Number(b)) => a.cmp(b),
            (Label::Number(_), Label::Text(_)) => Ordering::Less,
            (Label::Text(_), Label::Number(_)) => Ordering::Greater,
            (Label::Text(a), Label::Text(b)) => a.cmp(b),
        }
    }
}

impl fmt::Display for Version {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.text)
    }
}

#[cfg(test)]
mod tests {
    use super::Version;

    fn v(text: &str) -> Version {
        Version::parse(text).unwrap_or_else(|| panic!("{text} is SemVer"))
    }

    #[test]
    fn versions_are_ordered_by_precedence() {
        // semver.org's own example, then numbers that are not compared as text.
        let rising = [
            "1.0.0-alpha",
            "1.0.0-alpha.1",
            "1.0.0-alpha.beta",
            "1.0.0-beta",
            "1.0.0-beta.2",
            "1.0.0-beta.11",
            "1.0.0-rc.1",
            "1.0.0",
            "1.0.1",
            "1.9.0",
            "1.10.0",
            "2.0.0",
            "10.0.0",
        ];
        for pair in rising.windows(2) {
            assert!(v(pair[0]) < v(pair[1]), "{} < {}", pair[0], pair[1]);
            assert!(v(pair[1]) > v(pair[0]), "{} > {}", pair[1], pair[0]);
        }
        assert!(v("0.9.0") < v("0.10.0"));
        assert!(v("0.1.12") > v("0.1.2"));
    }

    #[test]
    fn build_metadata_is_left_out_of_the_order() {
        assert_eq!(v("1.0.0+a"), v("1.0.0+b"));
        assert_eq!(v("1.0.0+a"), v("1.0.0"));
        assert!(v("1.0.0-rc.1+build.5") < v("1.0.0"));
        assert_eq!(v("1.0.0-rc.1+x").to_string(), "1.0.0-rc.1+x");
    }

    #[test]
    fn what_is_not_semver_is_refused() {
        for text in [
            "",
            "1",
            "1.0",
            "1.0.0.0",
            "01.0.0",
            "1.00.0",
            "v1.0.0",
            " 1.0.0",
            "1.0.0 ",
            "1.0.0-",
            "1.0.0+",
            "1.0.0-01",
            "1.0.0-a..b",
            "1.0.0-a/b",
            "../local.other",
            "0.1.0/../../x",
            "latest",
            "1.0.0-한글",
            "99999999999999999999.0.0",
        ] {
            assert!(Version::parse(text).is_none(), "{text:?}");
        }
        for text in [
            "0.0.0",
            "1.0.0-0",
            "1.0.0-0a",
            "1.0.0-x-y.1",
            "1.0.0+001",
            "1.2.3-rc.1+exp.sha.5114f85",
        ] {
            assert!(Version::parse(text).is_some(), "{text:?}");
        }
    }

    #[test]
    fn the_next_patch_is_past_the_version_and_drops_its_labels() {
        assert_eq!(v("0.1.0").next_patch().to_string(), "0.1.1");
        assert_eq!(v("0.1.9").next_patch().to_string(), "0.1.10");
        assert_eq!(v("1.0.2-beta.1").next_patch().to_string(), "1.0.3");
        assert_eq!(v("1.2.3+build").next_patch().to_string(), "1.2.4");
        for text in ["0.1.0", "1.0.2-beta.1", "1.2.3+build"] {
            assert!(v(text).next_patch() > v(text), "{text}");
        }
    }
}
