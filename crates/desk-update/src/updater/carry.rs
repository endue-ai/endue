//! The apps step of a download (ADR 0864): what the chosen build carries of the apps the desk holds,
//! read from the `release.json` the check already read and verified, and the bundles fetched into
//! the build's folder by size and digest. Nothing is fetched for an updater nobody told what the
//! desk holds, a build that lists no apps, or a desk that holds none of them.

use std::fs;

use crate::carry::{APPS, CARRIED, Plan, keep_list, write_whole};
use crate::error::UpdateError;
use crate::manifest;
use crate::official::Lookup;
use crate::status::Chosen;

use super::{Updater, lock};

impl Updater {
    /// What `chosen` carries, asking the desk what it holds now; None when it carries nothing.
    pub(super) fn carry_plan(&self, chosen: &Chosen) -> Result<Option<Plan>, UpdateError> {
        let Some(port) = lock(&self.inner.held).clone() else {
            return Ok(None);
        };
        let kept = lock(&self.inner.list)
            .clone()
            .filter(|kept| kept.url == chosen.release);
        let Some(kept) = kept else {
            return Err(UpdateError::Nothing(format!(
                "the release manifest of {} is no longer at hand: check again",
                chosen.version
            )));
        };
        let listed = manifest::release(&kept.bytes)?
            .desk
            .apps
            .unwrap_or_default();
        if listed.is_empty() {
            return Ok(None);
        }
        let held = port.held();
        if !held.iter().any(|app| listed.contains_key(&app.id)) {
            return Ok(None);
        }
        let config = &self.inner.config;
        let list = Lookup::new(&config.pubkey, &chosen.version)
            .at(&config.base)
            .reread(&kept)
            .map_err(|e| e.about(format!("the official apps of {}", chosen.version)))?;
        Ok(Plan::of(list, &held))
    }

    /// Fetch the bundles `plan` names into `chosen`'s folder, then keep its list and `held.json`.
    /// `progress` hears the bytes received counted from the end of the artifact.
    pub(super) fn carry(
        &self,
        chosen: &Chosen,
        plan: &Plan,
        progress: &mut dyn FnMut(u64),
    ) -> Result<(), UpdateError> {
        let taken = |name: &str| chosen.file == name || chosen.file == format!("{name}.partial");
        if CARRIED.iter().any(|name| taken(name)) {
            return Err(UpdateError::Manifest(format!(
                "the artifact of {} is named {}, which the apps it carries take",
                chosen.version, chosen.file
            )));
        }
        let disk = |e: std::io::Error| {
            UpdateError::Disk(format!("the official apps could not be kept on disk: {e}"))
        };
        let folder = self.inner.stage.folder(&chosen.version);
        let apps = folder.join(APPS);
        if !plan.fetch.is_empty() {
            fs::create_dir_all(&apps).map_err(disk)?;
        }
        let mut offset = chosen.size;
        for id in &plan.fetch {
            let about = |e: UpdateError| e.about(format!("the official app {id}"));
            let transport = &*self.inner.transport;
            let mut heard = |received: u64, _| progress(offset.saturating_add(received));
            let bytes = plan
                .list
                .download(transport, id, &mut heard)
                .map_err(about)?;
            let file = plan
                .file(id)
                .ok_or_else(|| about(UpdateError::Nothing("it is no longer listed".to_owned())))?;
            write_whole(&apps.join(file), &bytes).map_err(|e| about(disk(e)))?;
            let size = u64::try_from(bytes.len()).unwrap_or(u64::MAX);
            offset = offset.saturating_add(size);
        }
        fs::create_dir_all(&folder).map_err(disk)?;
        keep_list(&folder, &chosen.version, plan).map_err(disk)
    }
}
