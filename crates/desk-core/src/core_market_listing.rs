//! How an entry a market lists stands on this desk (ADR 0107): available, installed or an update,
//! the version installed and the permissions an install would add.

use desk_bridge::{MarketEntry, MarketKind, MarketListing, MarketState, ThemeMarketState};

use crate::core_marketplace::Found;
use crate::handler::Core;
use crate::marketplace::missing;

impl Core {
    /// How a found entry stands on this desk.
    pub(crate) fn market_listing(&self, found: Found) -> MarketListing {
        let Found {
            market,
            entry,
            verified,
            ..
        } = found;
        let asked = entry.permissions.clone().unwrap_or_default();
        let (state, installed, given) =
            if matches!(entry.kind, MarketKind::Theme | MarketKind::DesignSystem) {
                let theme = self.theme_state(&entry);
                (theme.0, theme.1, Vec::new())
            } else {
                let app = self.app(&entry.id);
                let version = app.and_then(|p| p.manifest).map(|m| m.version);
                let record = self.market_record(&entry.id);
                let state = match (&version, &record) {
                    (None, _) => MarketState::Available,
                    (Some(v), Some(r)) if *v == entry.version && r.sha256 == entry.sha256 => {
                        MarketState::Installed
                    }
                    (Some(v), None) if *v == entry.version => MarketState::Installed,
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
        MarketListing {
            market,
            entry,
            verified,
            state,
            installed,
            added,
        }
    }

    /// A theme market entry's state, as theme.market.list says it.
    fn theme_state(&self, entry: &MarketEntry) -> (MarketState, Option<String>) {
        let (state, version) = self.market_state(&entry.id, &entry.sha256);
        let state = match state {
            ThemeMarketState::Available => MarketState::Available,
            ThemeMarketState::Installed => MarketState::Installed,
            _ => MarketState::Update,
        };
        (state, version)
    }
}
