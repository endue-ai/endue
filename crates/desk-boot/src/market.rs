//! The desk's markets and the order its apps install at start. The person's themes (ADR 0058), the
//! market folder (ADR 0107), the app market a development build is told of (ADR 0836) and,
//! for a desk that updates itself, the official apps of its own release (ADR 0861): the updater's
//! key, version, origin and transport. A desk without an updater (a development build, or one not
//! installed from a package) has no official source. At start the built-ins install first, then
//! the development apps, then what an update carried for the running version, then the market
//! folder with the official check, so a built-in still wins over an official folder of its id.
//! Once the core is shared, the updater asks it what the desk holds when it downloads a build, and
//! carries those official apps with the build (ADR 0864); the next start takes them from the
//! updater's folder.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Weak};

use desk_core::{Core, SignedMarket};
use desk_update::{Held, HeldApp, Updater};

/// `core` with its themes folder, market folder, app market and, with `updater`, its official
/// source and the updater's folder, where an update carried the official apps the desk held.
pub fn with_markets(core: Core, data: &Path, updater: Option<&Updater>) -> Core {
    let core = core
        .with_themes_dir(data.join("themes"))
        .with_market_dir(data.join("apps"));
    let core = with_app_market(core);
    match updater.map(Updater::official_source) {
        Some(source) => core
            .with_official_apps(
                &source.pubkey,
                &source.version,
                &source.origin,
                source.transport,
            )
            .with_carried_apps(source.updates),
        None => core,
    }
}

/// Tell `updater` what the desk holds: `core`'s own apps, asked when a build downloads. The updater
/// holds the core weakly, so neither keeps the other; once the core is gone it holds nothing.
pub fn tell_held(core: &Arc<Core>, updater: Option<&Updater>) {
    if let Some(updater) = updater {
        updater.hold(Arc::new(CoreHeld(Arc::downgrade(core))));
    }
}

/// The core as the updater's `Held` port.
struct CoreHeld(Weak<Core>);

impl Held for CoreHeld {
    fn held(&self) -> Vec<HeldApp> {
        self.0
            .upgrade()
            .map(|core| core.held_own_apps())
            .unwrap_or_default()
    }
}

/// The apps of a start, in order: the built-ins of `app_dirs`, the development apps of `dev_apps`,
/// what an update carried (landed, not loaded), the market folder's (each official one checked)
/// and the temporary ones.
pub fn install_apps(core: &Core, app_dirs: &[PathBuf], dev_apps: &[PathBuf]) {
    for dir in app_dirs {
        core.install_apps_in(dir, true);
    }
    for dir in dev_apps {
        core.install_app(dir, false);
    }
    core.install_carried_apps();
    core.install_market_apps();
    core.install_temporary_apps();
}

/// `core` with the app market a development build is told of (ADR 0836): the index
/// `DESK_APP_MARKET` names, read only signed when `DESK_APP_MARKET_KEY` gives its key. A release
/// reads neither, so it lists no app market and trusts no key but those it ships.
fn with_app_market(core: Core) -> Core {
    if !cfg!(debug_assertions) {
        return core;
    }
    let Some(index) = desk_env::DESK_APP_MARKET.get().filter(|url| url != "off") else {
        return core;
    };
    let keys = desk_env::DESK_APP_MARKET_KEY.get().unwrap_or_default();
    let core = match SignedMarket::at(&index, &keys) {
        Some(market) => core.with_signed_markets(vec![market]),
        None => core,
    };
    core.with_app_market(Some(index))
}
