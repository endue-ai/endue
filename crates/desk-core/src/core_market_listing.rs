//! market.list (ADR 0107) and how an entry a market lists stands on this desk: available, installed
//! or an update, the version installed and the permissions an install would add; the kind of key
//! that checked it and, for the desk's own release list, its bundle groups (ADR 0863); the endue
//! version it needs when this desk is older, and a market's older version as no update (ADR 0910);
//! the version kept to go back to, and the one gone back from as no update (ADR 0912); how an
//! installed market app is updated, and whether this update installs by itself (ADR 0914); a signed
//! market's notes on the version, as plain text (ADR 0933).

use desk_bridge::{
    MarketEntry, MarketKind, MarketListParams, MarketListResult, MarketListing, MarketSigner,
    MarketState, ThemeMarketState,
};

use crate::core_market_notes::shown_notes;
use crate::core_market_versions::older;
use crate::handler::{Answer, Core, json as answer};
use crate::marketplace::missing;

/// The most groups a listing carries (`MarketListing.groups`).
const MOST_GROUPS: usize = 16;

/// One entry found in a market, with the index it came from: `verified` when that index passed a
/// signed market's check (ADR 0836) or is the endue index. `signer` is the kind of key whose check
/// the code that read it made, never the entry's words; `groups` come only from the release list.
pub(crate) struct Found {
    pub(crate) market: String,
    pub(crate) entry: MarketEntry,
    pub(crate) verified: bool,
    pub(crate) signer: Option<MarketSigner>,
    pub(crate) groups: Option<Vec<String>>,
}

impl Found {
    /// An entry of a market index: in no group.
    pub(crate) fn new(
        market: &str,
        entry: MarketEntry,
        verified: bool,
        signer: Option<MarketSigner>,
    ) -> Self {
        let market = market.to_owned();
        let groups = None;
        Self {
            market,
            entry,
            verified,
            signer,
            groups,
        }
    }

    /// An entry of the desk's own release list, checked with the updater key, in the groups the
    /// verified list names (`ReleaseApp.groups`).
    pub(crate) fn release(market: &str, entry: MarketEntry, groups: Option<&Vec<String>>) -> Self {
        let mut found = Self::new(market, entry, true, Some(MarketSigner::Release));
        found.groups = release_groups(groups);
        found
    }
}

impl Core {
    pub(crate) fn market_list(&self, caller: &str, params: MarketListParams) -> Answer {
        self.check_market(caller, params.scope)?;
        // Removed apps whose seven days ended go for good (ADR 0929).
        self.forget_expired_held();
        let (found, problems) = self.listed_with_official();
        let entries = found.into_iter().map(|f| self.market_listing(f)).collect();
        answer(MarketListResult {
            entries,
            problems,
            // Named at every read until another version installs or it goes back (ADR 0915).
            withdrawn: Some(self.withdrawn_apps()),
        })
    }

    /// How a found entry stands on this desk.
    pub(crate) fn market_listing(&self, found: Found) -> MarketListing {
        let Found {
            market,
            entry,
            verified,
            signer,
            groups,
        } = found;
        let mut entry = entry;
        entry.notes = shown_notes(entry.notes.take(), signer);
        // Groups only ever on the release's own listing.
        let official = signer == Some(MarketSigner::Release);
        let groups = groups.filter(|_| official);
        let needs = self.needs(&entry);
        let asked = entry.permissions.clone().unwrap_or_default();
        let (state, installed, given) =
            if matches!(entry.kind, MarketKind::Theme | MarketKind::DesignSystem) {
                let theme = self.theme_state(&entry);
                (theme.0, theme.1, Vec::new())
            } else {
                let app = self.app(&entry.id);
                let version = app.and_then(|p| p.manifest).map(|m| m.version);
                // An official app left out because its list names another version (ADR 0861).
                let version = version.or_else(|| self.official_update(&entry.id));
                let record = self.market_record(&entry.id);
                // The version app.go_back went back from is no update (ADR 0912).
                let back_from = record.as_ref().and_then(|r| r.back_from.as_deref());
                let state = match (&version, &record) {
                    (None, _) => MarketState::Available,
                    (Some(_), Some(_)) if back_from == Some(entry.version.as_str()) => {
                        MarketState::Installed
                    }
                    (Some(v), Some(r)) if *v == entry.version && r.sha256 == entry.sha256 => {
                        MarketState::Installed
                    }
                    (Some(v), None) if *v == entry.version => MarketState::Installed,
                    // A market's older version is no update; the release's list is followed down.
                    (Some(v), _) if !official && older(&entry.version, v) => MarketState::Installed,
                    _ => MarketState::Update,
                };
                let given = if version.is_some() {
                    record.map(|r| r.permissions).unwrap_or_default()
                } else {
                    Vec::new()
                };
                (state, version, given)
            };
        let added = missing(&asked, &given);
        let previous = (installed.is_some() && !official)
            .then(|| self.previous_version(&entry.id))
            .flatten();
        let mut listing = MarketListing {
            market,
            entry,
            verified,
            signer,
            groups,
            state,
            installed,
            previous,
            updates: None,
            automatic: None,
            needs,
            added,
        };
        // How it is updated, and whether this update may install by itself (ADR 0914).
        self.mark_updates(&mut listing);
        listing
    }

    /// A theme market entry's state, as theme.market.list says it.
    fn theme_state(&self, entry: &MarketEntry) -> (MarketState, Option<String>) {
        let (state, version) = self.market_state(&entry.id, &entry.version, &entry.sha256);
        let state = match state {
            ThemeMarketState::Available => MarketState::Available,
            ThemeMarketState::Installed => MarketState::Installed,
            _ => MarketState::Update,
        };
        (state, version)
    }
}

/// The release list's group ids a listing may carry: each a lowercase id the schema allows, once,
/// at most sixteen; none when no id is left.
fn release_groups(groups: Option<&Vec<String>>) -> Option<Vec<String>> {
    let mut kept: Vec<String> = Vec::new();
    for group in groups.into_iter().flatten() {
        if group_id(group) && !kept.contains(group) && kept.len() < MOST_GROUPS {
            kept.push(group.clone());
        }
    }
    (!kept.is_empty()).then_some(kept)
}

/// `^[a-z][a-z0-9-]{0,47}$`.
fn group_id(id: &str) -> bool {
    let mut chars = id.chars();
    let first = chars.next().is_some_and(|c| c.is_ascii_lowercase());
    let rest = chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    first && rest && id.len() <= 48
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ids(list: &[&str]) -> Option<Vec<String>> {
        Some(list.iter().map(|s| (*s).to_owned()).collect())
    }

    #[test]
    fn keeps_only_group_ids_the_schema_allows_once() {
        let given = ids(&[
            "dev-tools",
            "Dev",
            "dev tools",
            "dev-tools",
            "",
            "9a",
            "a2-b",
        ]);
        assert_eq!(release_groups(given.as_ref()), ids(&["dev-tools", "a2-b"]));
        assert_eq!(release_groups(ids(&["X"]).as_ref()), None);
        assert_eq!(release_groups(None), None);
        let long = "a".repeat(49);
        assert_eq!(release_groups(ids(&[&long]).as_ref()), None);
    }
}
