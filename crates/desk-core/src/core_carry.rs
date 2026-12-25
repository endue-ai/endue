//! The first start after an update (ADR 0864): what the update carried for the running version, in
//! that build's folder of the updates folder, read offline. The carry-in only prepares what the
//! official check reads; it loads nothing and grants nothing.
//!
//! 1. The carried `release.json` passes every check a kept list passes (`Lookup::reread`: the
//!    updater key's signature, the running version, each listed app's checks), read under the
//!    place the updater read it at when that is one of this desk's places, else under the first.
//! 2. The list becomes the kept list of the running version, whatever `held.json` says: an
//!    official app whose bundle did not change needs nothing more to load offline.
//! 3. `held.json` reads and is the running version's; without it nothing lands.
//! 4. Each carried bundle lands as an official install lands one (`land_official`), without a
//!    review, when the list names it by that file name, its bytes have the listed size and sha256,
//!    `held.json` names the id, every permission the list asks for it is one `held.json` says it
//!    held, the installer does not carry the id, nothing else holds it, and the bundle is one the
//!    official check takes. Anything else is refused for good, with one log line.
//! 5. When nothing is left to try again (the disk), the carried files go.
//!
//! The official check of the market folder that follows loads each landed app and grants it the
//! list's permissions, as for any official app.

use std::io;
use std::path::PathBuf;

use desk_bridge::Permission;
use desk_update::carry::{Carried, HeldList};
use desk_update::official::{Kept, Official};

use crate::core_official::{OfficialSource, entry};
use crate::core_official_land::verified;
use crate::handler::Core;
use crate::marketplace::{describe, missing};

/// Why a carried bundle did not land.
enum NotLanded {
    /// For good: it is not landed at any start.
    Refused(String),
    /// For now: the disk. The carried files stay for the next start.
    Again(String),
}

use NotLanded::{Again, Refused};

impl Core {
    /// Read what an update carried from the updates folder `updates`, at start. Without an official
    /// source it does nothing.
    pub fn with_carried_apps(mut self, updates: PathBuf) -> Self {
        if let Some(source) = self.market.official.as_mut() {
            source.updates = Some(updates);
        }
        self
    }

    /// Take what the update carried for the running version: after the installer's and the
    /// development apps, before the market folder's apps and their official check. Reads nothing
    /// from the network.
    pub fn install_carried_apps(&self) {
        let Some(source) = self.market.official.as_ref() else {
            return;
        };
        let (Some(updates), Some(_)) = (source.updates.as_ref(), self.market.dir.as_ref()) else {
            return;
        };
        let version = &source.version;
        let carried = match Carried::at(updates, version) {
            Ok(Some(carried)) => carried,
            Ok(None) => return,
            Err(why) => {
                eprintln!("endue: what the update to {version} carried cannot be read: {why}");
                return;
            }
        };
        let list = match carried_list(source, &carried) {
            Ok(list) => list,
            Err(why) => {
                eprintln!("endue: the update to {version} carried no list that passes: {why}");
                return;
            }
        };
        if let Err(why) = self.keep_list(source, list.kept()) {
            eprintln!(
                "endue: the list the update to {version} carried cannot be kept ({why}); it is tried again at the next start"
            );
            return;
        }
        let held = match carried.held() {
            Ok(held) if held.version == *version => held,
            Ok(held) => {
                let other = held.version;
                eprintln!("endue: the update to {version} carried held.json of {other}");
                return;
            }
            Err(why) => {
                eprintln!("endue: the update to {version} carried no held.json that reads: {why}");
                return;
            }
        };
        if self.take_bundles(&list, &held, &carried)
            && let Err(why) = carried.remove()
        {
            let folder = carried.folder().display();
            eprintln!("endue: the carried files in {folder} cannot be removed: {why}");
        }
    }

    /// Land each carried bundle that may land. True when none is left to try again.
    fn take_bundles(&self, list: &Official, held: &HeldList, carried: &Carried) -> bool {
        let names = match carried.bundles() {
            Ok(names) => names,
            Err(why) if why.kind() == io::ErrorKind::InvalidData => {
                eprintln!("endue: no app the update carried is installed: {why}");
                return true;
            }
            Err(why) => {
                eprintln!(
                    "endue: the apps the update carried cannot be read ({why}); they are tried again at the next start"
                );
                return false;
            }
        };
        let mut done = true;
        for name in names {
            match self.take_bundle(list, held, carried, &name) {
                Ok(id) => eprintln!("endue: {id} is installed as the update carried it"),
                Err(Refused(why)) => {
                    eprintln!("endue: the carried {name} is not installed: {why}");
                }
                Err(Again(why)) => {
                    eprintln!(
                        "endue: the carried {name} is not installed yet: {why}; it is tried again at the next start"
                    );
                    done = false;
                }
            }
        }
        done
    }

    /// Land the carried bundle `name` when every condition holds; answers its id.
    fn take_bundle(
        &self,
        list: &Official,
        held: &HeldList,
        carried: &Carried,
        name: &str,
    ) -> Result<String, NotLanded> {
        let version = list.version();
        let named = list
            .apps()
            .iter()
            .find(|(id, app)| name == format!("{id}-{}.desk-app", app.sha256));
        let Some((id, app)) = named else {
            let why = format!("the list of {version} names no bundle by that id and digest");
            return Err(Refused(why));
        };
        let entry = entry(id, app, version).map_err(Refused)?;
        let Some(had) = held.apps.iter().find(|h| h.id == *id) else {
            return Err(Refused(format!("held.json does not name {id}")));
        };
        if self.registry().installer_holds(id) {
            let why = format!("the installer carries {id}, and the installer's is kept");
            return Err(Refused(why));
        }
        let mut given: Vec<Permission> = Vec::new();
        for permission in &had.permissions {
            let read = serde_json::from_value(permission.clone()).map_err(|e| {
                Refused(format!(
                    "held.json names for {id} a permission this desk cannot read ({e})"
                ))
            })?;
            given.push(read);
        }
        let asked = entry.permissions.clone().unwrap_or_default();
        let wider = missing(&asked, &given);
        if !wider.is_empty() {
            let named: Vec<String> = wider.iter().map(describe).collect();
            return Err(Refused(format!(
                "the list of {version} asks for {id} what it did not hold before ({}); market.list offers it",
                named.join(", ")
            )));
        }
        let bytes = carried
            .bundle(name, app.size)
            .map_err(|why| match why.kind() {
                io::ErrorKind::InvalidData => Refused(why.to_string()),
                _ => Again(format!("it cannot be read: {why}")),
            })?;
        let size = u64::try_from(bytes.len()).unwrap_or(u64::MAX);
        if size != app.size || desk_update::verify::sha256_hex(&bytes) != app.sha256 {
            let why = format!("it is not the bundle the list of {version} names for {id}");
            return Err(Refused(why));
        }
        let verified = verified(&entry, &bytes).map_err(Refused)?;
        let target = self.market_dir().map_err(|e| Again(e.message))?.join(id);
        self.id_free_for_official(id, id, &target)
            .map_err(|e| Refused(e.message))?;
        let release = desk_bridge::AppInstallWhy::Release;
        let landed = self.land_official(list, &entry, &verified, &bytes, &target, release);
        landed.map_err(|unlanded| match unlanded.bundle {
            true => Refused(unlanded.error.message),
            false => Again(unlanded.error.message),
        })?;
        Ok(id.clone())
    }
}

/// The carried list, read again with every check a kept list passes, under the place the updater
/// read it at when this desk reads its list there, else under the first place it does.
fn carried_list(source: &OfficialSource, carried: &Carried) -> Result<Official, String> {
    let lookup = source.lookup();
    let places = lookup.places().map_err(|why| why.to_string())?;
    let kept = carried.list().map_err(|why| why.to_string())?;
    let url = if places.contains(&kept.url) {
        kept.url
    } else {
        places
            .into_iter()
            .next()
            .ok_or("this desk reads its list nowhere")?
    };
    let kept = Kept { url, ..kept };
    lookup.reread(&kept).map_err(|why| why.to_string())
}
