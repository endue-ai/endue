//! How an installed market app is updated (ADR 0914): app.set_updates keeps automatic, ask or
//! pinned with its market record, and market.list says which update may install without asking.
//! The rule lives here, next to the install it allows; the runtime only waits until the app is not
//! in use.

use std::path::Path;

use desk_bridge::{
    AppInfo, AppSetUpdatesParams, AppSetUpdatesResult, ErrorCode, MarketKind, MarketListing,
    MarketSigner, MarketState, MarketUpdates,
};

use crate::core_market_versions::older;
use crate::handler::{Answer, Core, error, json};
use crate::marketplace::Record;

impl Core {
    pub(crate) fn app_set_updates(&self, caller: &str, params: AppSetUpdatesParams) -> Answer {
        self.check_market(caller, params.scope)?;
        let id = params.app;
        let Some(mut record) = self.market_record(&id).filter(|_| self.app(&id).is_some()) else {
            let why = format!("{id} was not installed from a market");
            return Err(error(ErrorCode::NotFound, why));
        };
        if record.official.is_some() {
            let why = format!("{id} is an official app: it follows the desk's release list");
            return Err(error(ErrorCode::PermissionDenied, why));
        }
        // Automatic is the default, so the record says only another choice.
        record.updates = Some(params.updates).filter(|u| *u != MarketUpdates::Automatic);
        self.keep_record(&id, &record)?;
        json(AppSetUpdatesResult {
            app: id,
            updates: params.updates,
        })
    }

    /// Say on the listing of an installed market app how it is updated, and whether this update
    /// may install without asking. Only for an app: never an official app, a theme, a view or a
    /// pack, whose apps' windows the desk does not check.
    pub(crate) fn mark_updates(&self, listing: &mut MarketListing) {
        let app = listing.entry.kind == MarketKind::App;
        if listing.installed.is_none() || listing.signer == Some(MarketSigner::Release) || !app {
            return;
        }
        let Some(record) = self.market_record(&listing.entry.id) else {
            return;
        };
        if record.official.is_some() {
            return;
        }
        let updates = record.updates.unwrap_or(MarketUpdates::Automatic);
        listing.updates = Some(updates);
        let automatic = updates == MarketUpdates::Automatic && changes_nothing(listing, &record);
        listing.automatic = automatic.then_some(true);
    }

    /// Install `dir` told as updated when it replaces an installed version, else as installed.
    pub(crate) fn install_again_or_first(&self, dir: &Path, again: bool) -> AppInfo {
        if again {
            self.install_app_again(dir)
        } else {
            self.install_app(dir, false)
        }
    }
}

/// Whether the update `listing` offers changes nothing the person must judge: a signed market's key
/// checked it, it comes from the market and publisher of the installed version, its version is
/// higher, it asks nothing new, this desk can run it and the installed version was not withdrawn.
fn changes_nothing(listing: &MarketListing, record: &Record) -> bool {
    let installed = listing.installed.as_deref().unwrap_or_default();
    listing.state == MarketState::Update
        && listing.verified
        && listing.signer == Some(MarketSigner::Market)
        && record.market == listing.market
        && record.withdrawn.is_none()
        && record.publisher.as_deref() == Some(listing.entry.publisher.as_str())
        && older(installed, &listing.entry.version)
        && listing.added.is_empty()
        && listing.needs.is_none()
}
