//! Which version of a market entry a desk offers (ADR 0910): a market's entry older than the copy
//! installed is not an update, and one whose `engines.desk` asks for a later endue than this desk is
//! neither offered nor installed. Market versions compare by SemVer precedence; the desk's own
//! version meets a floor by its release numbers, so a candidate or a canary counts as the release it
//! leads to, and a development build (0.0.0, or no SemVer) meets every floor.

use desk_bridge::{BridgeError, ErrorCode, MarketEngines, MarketEntry, ThemeMarketState};

use crate::apps::semver::Version;
use crate::handler::{Core, error};

/// Whether `listed` is older than `installed`, both SemVer; false when either is not.
pub(crate) fn older(listed: &str, installed: &str) -> bool {
    match (Version::parse(listed), Version::parse(installed)) {
        (Some(listed), Some(installed)) => listed < installed,
        _ => false,
    }
}

/// The endue version `engines` asks for (`>=x.y.z`) when the desk at `desk` is older; none when the
/// desk meets it, is a development build, or the floor is not one it can read.
pub(crate) fn needs(engines: Option<&MarketEngines>, desk: &str) -> Option<String> {
    let floor = engines?.desk.as_deref()?.strip_prefix(">=")?;
    let wanted = Version::parse(floor)?;
    let desk = Version::parse(desk.trim().trim_start_matches('v'))?.release();
    let development = desk == Version::parse("0.0.0")?;
    (!development && desk < wanted.release()).then(|| floor.to_owned())
}

impl Core {
    /// The endue version `entry` needs when this desk is older (`MarketListing.needs`).
    pub(crate) fn needs(&self, entry: &MarketEntry) -> Option<String> {
        needs(entry.engines.as_ref(), &self.about.version())
    }

    /// How a theme listed at `listed` stands here, and the version installed; older is no update.
    pub(crate) fn market_state(
        &self,
        id: &str,
        listed: &str,
        sha: &str,
    ) -> (ThemeMarketState, Option<String>) {
        let app = self.app(id);
        let Some(version) = app.and_then(|p| p.manifest).map(|m| m.version) else {
            return (ThemeMarketState::Available, None);
        };
        let state = match self.unchanged(id) {
            Some(record) if record.sha256 == sha => ThemeMarketState::Installed,
            Some(_) if older(listed, &version) => ThemeMarketState::Installed,
            Some(_) => ThemeMarketState::Update,
            None => ThemeMarketState::Edited,
        };
        (state, Some(version))
    }

    /// app.install of a market's `entry`: refused when this desk is older than it asks, or when a
    /// later version of it is installed (ADR 0910). Official entries never come here.
    pub(crate) fn may_install(&self, entry: &MarketEntry) -> Result<(), BridgeError> {
        let (id, version) = (&entry.id, &entry.version);
        if let Some(floor) = self.needs(entry) {
            let desk = self.about.version();
            let why = format!("{id} {version} needs endue {floor} or later; this desk is {desk}");
            return Err(error(ErrorCode::Unsupported, why));
        }
        let installed = self.app(id).and_then(|app| app.manifest).map(|m| m.version);
        match installed {
            Some(installed) if older(version, &installed) => {
                let why = format!(
                    "{id} {installed} is installed, newer than the {version} its market lists"
                );
                Err(error(ErrorCode::AlreadyExists, why))
            }
            _ => Ok(()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn floor(text: &str) -> Option<MarketEngines> {
        Some(MarketEngines {
            desk: Some(text.to_owned()),
        })
    }

    #[test]
    fn orders_market_versions_by_semver_precedence() {
        assert!(older("1.2.0", "1.3.0"));
        assert!(older("1.3.0-beta.1", "1.3.0"));
        assert!(older("1.3.0-beta.2", "1.3.0-beta.10"));
        assert!(older("0.9.9", "1.0.0"));
        assert!(!older("1.3.0", "1.3.0"));
        assert!(!older("1.3.0+build.2", "1.3.0"));
        assert!(!older("1.4.0", "1.3.0"));
        assert!(!older("1.2", "1.3.0"), "not SemVer");
        assert!(!older("1.2.0", "latest"), "not SemVer");
    }

    #[test]
    fn a_desk_meets_a_floor_by_its_release_numbers() {
        let at = |desk: &str, wanted: &str| needs(floor(wanted).as_ref(), desk);
        assert_eq!(at("0.6.0", ">=0.7.0").as_deref(), Some("0.7.0"));
        assert_eq!(at("0.6.9", ">=0.7.0").as_deref(), Some("0.7.0"));
        assert_eq!(at("0.7.0", ">=0.7.0"), None);
        assert_eq!(at("0.7.0-rc.3", ">=0.7.0"), None);
        assert_eq!(at("0.7.0-pre.140", ">=0.7.0"), None);
        assert_eq!(at("0.7.0-rc.3", ">=0.7.1").as_deref(), Some("0.7.1"));
        assert_eq!(at("v0.6.0", ">=0.7.0").as_deref(), Some("0.7.0"));
        assert_eq!(at("1.0.0", ">=0.7.0"), None);
        assert_eq!(at("10.0.0", ">=9.99.99"), None, "numbers, not text");
    }

    #[test]
    fn a_development_build_meets_every_floor_and_an_unread_floor_asks_nothing() {
        let at = |desk: &str, wanted: &str| needs(floor(wanted).as_ref(), desk);
        assert_eq!(at("0.0.0", ">=99.0.0"), None);
        assert_eq!(at("local", ">=99.0.0"), None);
        assert_eq!(at("", ">=99.0.0"), None);
        assert_eq!(at("0.6.0", "0.7.0"), None, "no >=");
        assert_eq!(at("0.6.0", ">=0.7"), None, "not SemVer");
        assert_eq!(needs(None, "0.6.0"), None);
        assert_eq!(needs(Some(&MarketEngines { desk: None }), "0.6.0"), None);
    }
}
