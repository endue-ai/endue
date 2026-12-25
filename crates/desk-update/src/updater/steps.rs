//! The updater's steps: check the channel index and choose, download and stage, apply. Each runs
//! while it holds the updater's one work slot.

use std::time::SystemTime;

use crate::carry::Plan;
use crate::error::UpdateError;
use crate::manifest::{self, Index, Listed};
use crate::official::Kept;
use crate::policy;
use crate::status::{Channel, Chosen, State};
use crate::time::rfc3339;
use crate::verify::verify;

use super::{Prefs, Updater, lock, newer};

impl Updater {
    pub(super) fn checking(&self, prefs: Prefs) {
        self.update(|s| {
            s.channel = prefs.channel;
            s.state = State::Checking;
            s.reason = None;
            s.failure = None;
        });
    }

    pub(super) fn check_step(&self, prefs: Prefs) {
        match self.read_index(prefs.channel) {
            Ok(index) => self.decide(&index, prefs),
            Err(why) => self.failed(None, why),
        }
    }

    fn read_index(&self, channel: Channel) -> Result<Index, UpdateError> {
        let base = self.inner.config.base.trim_end_matches('/');
        if let Some(api) = super::github::release_api(base) {
            return self.github_index(channel, base, api);
        }
        let url = format!("{base}/channels/{}/index.json", channel.name());
        let index = self.signed_index(&url, channel, channel.name())?;
        self.inner.stage.see(channel.name(), index.serial);
        Ok(index)
    }

    pub(super) fn signed_index(
        &self,
        url: &str,
        channel: Channel,
        serial_key: &str,
    ) -> Result<Index, UpdateError> {
        let signed = self.signed(url).map_err(|e| e.about("the channel index"))?;
        let index = manifest::index(&signed.bytes)?;
        if index.channel.name() != channel.name() {
            let named = index.channel.name();
            return Err(UpdateError::Manifest(format!(
                "the {} index says it is {named}'s",
                channel.name()
            )));
        }
        if index.serial == 0 {
            return Err(UpdateError::Manifest(format!(
                "{url} has no positive index serial"
            )));
        }
        if let Some(seen) = self.inner.stage.seen(serial_key)
            && index.serial < seen
        {
            let serial = index.serial;
            return Err(UpdateError::Manifest(format!(
                "the {} index is older than one already seen ({serial} < {seen})",
                channel.name()
            )));
        }
        Ok(index)
    }

    /// Choose from a checked index and act on the choice.
    fn decide(&self, index: &Index, prefs: Prefs) {
        let checked_at = Some(rfc3339(SystemTime::now()));
        let salt = &self.inner.salt;
        let bucket = |version: &str| policy::bucket(salt, version);
        let current = &self.inner.current;
        let targets = &self.inner.config.targets;
        let next = policy::choose(index, current, targets, bucket);
        let Some(listed) = next else {
            self.inner.stage.discard();
            self.update(|s| {
                *s = s.at(State::UpToDate, None, false);
                s.checked_at = checked_at;
            });
            return;
        };
        let staged = self.inner.stage.staged();
        if let Some(chosen) = &staged
            && chosen.version == listed.version
            && listed.targets.contains(&chosen.target)
        {
            self.prepare(chosen);
            self.update(|s| {
                *s = s.at(State::Staged, Some(chosen.clone()), true);
                s.checked_at = checked_at;
            });
            return;
        }
        if let Some(chosen) = staged
            && !index.releases.iter().any(|row| {
                row.version == chosen.version
                    && row.targets.contains(&chosen.target)
                    && policy::eligible(row, current, targets, bucket).is_some()
            })
        {
            self.inner.stage.discard();
        }
        match self.read_release(listed) {
            Ok(chosen) => {
                self.update(|s| {
                    *s = s.at(State::Available, Some(chosen.clone()), false);
                    s.checked_at = checked_at;
                });
                if prefs.auto {
                    self.download_step(chosen);
                }
            }
            Err(why) => self.failed(None, why),
        }
    }

    fn read_release(&self, listed: &Listed) -> Result<Chosen, UpdateError> {
        let base = &self.inner.config.base;
        let url = manifest::resolve(base, &listed.release);
        let kept = self
            .signed(&url)
            .map_err(|e| e.about(format!("the manifest of {}", listed.version)))?;
        let release = manifest::release(&kept.bytes)?;
        if release.version != listed.version {
            let (has, wants) = (&release.version, &listed.version);
            return Err(UpdateError::Manifest(format!(
                "the manifest is for {has}, the index lists {wants}"
            )));
        }
        if !policy::reachable(release.desk.min_from.as_deref(), &self.inner.current) {
            return Err(UpdateError::Version(format!(
                "{} requires a newer installed version",
                release.version
            )));
        }
        let target = policy::target(&release, &self.inner.config.targets).ok_or_else(|| {
            UpdateError::Version(format!("{} has no artifact for this desk", release.version))
        })?;
        let platform = &release.platforms[target];
        let artifact = &release.desk.artifacts[target];
        let artifact_url = manifest::resolve(base, &platform.url);
        // The list the apps a download carries are read from (ADR 0864): never fetched twice.
        *lock(&self.inner.list) = Some(kept);
        Ok(Chosen {
            version: release.version.clone(),
            commit: release
                .desk
                .commit
                .clone()
                .or_else(|| listed.commit.clone()),
            date: listed.date.clone().or_else(|| release.pub_date.clone()),
            notes: release.notes.clone(),
            target: target.to_owned(),
            file: manifest::file_name(&artifact_url),
            url: artifact_url,
            size: artifact.size,
            sha256: artifact.sha256.to_ascii_lowercase(),
            signature: platform.signature.clone(),
            release: url,
        })
    }

    /// The document at `url`, checked against its `.sig`, as read: where, its bytes, its signature.
    fn signed(&self, url: &str) -> Result<Kept, UpdateError> {
        let bytes = self.inner.transport.get(url)?;
        let signature = self.inner.transport.get(&format!("{url}.sig"))?;
        let signature = String::from_utf8(signature)
            .map_err(|_| UpdateError::Signature("the signature is not text".to_owned()))?;
        verify(&bytes, &signature, &self.inner.config.pubkey, None)?;
        Ok(Kept {
            url: url.to_owned(),
            bytes,
            signature,
        })
    }

    /// Download the artifact and the official apps the build carries; staged only once all are on
    /// disk and checked, else nothing of the build is left (ADR 0864).
    pub(super) fn download_step(&self, chosen: Chosen) {
        let plan = match self.carry_plan(&chosen) {
            Ok(plan) => plan,
            Err(why) => return self.failed(Some(chosen), why),
        };
        let total = chosen
            .size
            .saturating_add(plan.as_ref().map_or(0, Plan::bytes));
        self.update(|s| {
            *s = s.at(State::Downloading, Some(chosen.clone()), false);
            s.received = Some(0);
            s.total = Some(total);
        });
        let mut shown = 0;
        let mut progress = |received: u64| {
            let received = received.min(total);
            let percent = received.saturating_mul(100) / total.max(1);
            if percent > shown {
                shown = percent;
                self.update(|s| s.received = Some(received));
            }
        };
        let fetched = self
            .inner
            .transport
            .download(&chosen.url, &mut |received, _| progress(received));
        let kept = fetched.and_then(|bytes| {
            let pubkey = &self.inner.config.pubkey;
            verify(&bytes, &chosen.signature, pubkey, Some(&chosen.version))
                .map_err(|e| e.about("the update"))?;
            let stage = &self.inner.stage;
            // What an earlier attempt left of this build goes first.
            stage.drop_build(&chosen.version);
            let carried = match &plan {
                Some(plan) => self.carry(&chosen, plan, &mut progress),
                None => Ok(()),
            };
            carried
                .and_then(|()| stage.put(&chosen, &bytes))
                .inspect_err(|_| stage.drop_build(&chosen.version))
        });
        match kept {
            Ok(()) => {
                self.prepare(&chosen);
                self.update(|s| *s = s.at(State::Staged, Some(chosen), true));
            }
            Err(why) => self.failed(Some(chosen), why),
        }
    }

    pub(super) fn apply_step(&self, staged: Chosen) {
        if self.inner.stage.staged().as_ref() != Some(&staged) {
            let gone = "the chosen update is no longer staged".to_owned();
            return self.failed(None, UpdateError::Nothing(gone));
        }
        let pubkey = &self.inner.config.pubkey;
        let checked = self.inner.stage.read(&staged).and_then(|bytes| {
            verify(&bytes, &staged.signature, pubkey, Some(&staged.version))
                .map(|()| bytes)
                .map_err(|e| e.about("the staged update"))
        });
        let bytes = match checked {
            Ok(bytes) => bytes,
            Err(why) => {
                self.inner.stage.discard();
                return self.update(|s| *s = s.at(State::Failed, Some(staged), false).because(why));
            }
        };
        if let Err(why) = self.inner.installer.install(&staged, &bytes) {
            self.update(|s| *s = s.at(State::Failed, Some(staged), true).because(why));
        }
    }

    /// A step failed: back to a staged build when there is one, else `failed`.
    fn failed(&self, release: Option<Chosen>, why: UpdateError) {
        let current = &self.inner.current;
        match self.inner.stage.staged().filter(|c| newer(c, current)) {
            Some(staged) => self.update(|s| *s = s.at(State::Staged, Some(staged), true)),
            None => self.update(|s| *s = s.at(State::Failed, release, false).because(why)),
        }
    }

    fn prepare(&self, chosen: &Chosen) {
        let mut prepared = lock(&self.inner.prepared);
        if prepared.as_deref() != Some(chosen.version.as_str())
            && self.inner.installer.prepare(chosen).is_ok()
        {
            *prepared = Some(chosen.version.clone());
        }
    }
}
