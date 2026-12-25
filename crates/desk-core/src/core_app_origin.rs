//! Where each installed app came from, and when and why its version came (ADR 0930). app.list says
//! `origin` for every app: the registry's holder tells the installer's and the official check's
//! apart, a market record a market's (an official app's record names its release), the local apps
//! folder a made one, and the market folder a pack's nested apps; anything else is a developer's.
//! It says `installed` for a market or official app whose record kept when and why, and for a made
//! app by when its manifest was saved.

use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;

use desk_bridge::{AppInfo, AppInstallReason, AppInstallWhy, AppInstalled, AppOrigin};

use crate::apps::Origin;
use crate::handler::Core;
use crate::time::rfc3339;

/// The caller the desk's own runtime calls as.
const RUNTIME: &str = "desk";

/// Why app.install runs, as the record keeps it: eris or automatic only when the runtime says so,
/// person otherwise.
pub(crate) fn install_why(caller: &str, asked: Option<AppInstallReason>) -> AppInstallWhy {
    match asked {
        Some(AppInstallReason::Eris) if caller == RUNTIME => AppInstallWhy::Eris,
        Some(AppInstallReason::Automatic) if caller == RUNTIME => AppInstallWhy::Automatic,
        _ => AppInstallWhy::Person,
    }
}

impl Core {
    /// `info` with where it came from and, when the desk knows, when and why its version came.
    pub(crate) fn with_origin(&self, mut info: AppInfo) -> AppInfo {
        let holder = self.registry().holder(&info.id).map(|(origin, _)| origin);
        let record = self.market_record(&info.id);
        let made = self.local_folder_of(&info.id);
        let origin = match holder {
            Some(Origin::Installer) => AppOrigin::Base,
            Some(Origin::Official) => AppOrigin::Official,
            _ if record.as_ref().is_some_and(|r| r.official.is_some()) => AppOrigin::Official,
            _ if record.is_some() => AppOrigin::Market,
            _ if made.is_some() => AppOrigin::Made,
            _ if self.in_market_folder(&info) => AppOrigin::Market,
            _ => AppOrigin::Developer,
        };
        info.installed = match origin {
            AppOrigin::Market | AppOrigin::Official => record.and_then(|r| {
                let at = r.at?;
                Some(AppInstalled {
                    at: rfc3339(at),
                    why: r.why,
                })
            }),
            AppOrigin::Made => made.and_then(|dir| saved_at(&dir)),
            AppOrigin::Base | AppOrigin::Developer => None,
        };
        info.origin = Some(origin);
        info
    }

    /// Whether `info`'s folder is inside the market folder: a pack's nested app.
    fn in_market_folder(&self, info: &AppInfo) -> bool {
        let (Ok(market), Some(folder)) = (self.market_dir(), info.folder.as_ref()) else {
            return false;
        };
        Path::new(folder).starts_with(market)
    }
}

/// When the app in `dir` was saved: its manifest's last change.
fn saved_at(dir: &Path) -> Option<AppInstalled> {
    let changed = fs::metadata(dir.join("app.json")).ok()?.modified().ok()?;
    let secs = changed.duration_since(UNIX_EPOCH).ok()?.as_secs();
    Some(AppInstalled {
        at: rfc3339(secs),
        why: None,
    })
}
