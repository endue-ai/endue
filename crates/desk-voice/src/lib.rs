//! Eris's device-local model installation and consent (ADR 0422).
mod model;
mod player;
mod system_voice;
pub use player::Player;

use model::Release;
use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    path::{Path, PathBuf},
    process::Command,
    sync::{Arc, Mutex, MutexGuard, PoisonError},
    thread,
    time::{Duration, Instant},
};

#[derive(Clone, Copy)]
pub struct Hardware {
    pub apple_silicon: bool,
    pub memory: u64,
}
impl Hardware {
    pub fn mac() -> Self {
        let read = |key| {
            Command::new("/usr/sbin/sysctl")
                .args(["-n", key])
                .output()
                .ok()
                .filter(|o| o.status.success())
                .and_then(|o| String::from_utf8(o.stdout).ok())
                .and_then(|s| s.trim().parse::<u64>().ok())
                .unwrap_or(0)
        };
        Self {
            apple_silicon: cfg!(target_arch = "aarch64") || read("hw.optional.arm64") == 1,
            memory: read("hw.memsize"),
        }
    }
    fn prefetch(self) -> bool {
        self.memory >= 16 * 1024 * 1024 * 1024
    }
    fn offer(self) -> bool {
        self.apple_silicon && self.prefetch()
    }
}

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Choice {
    version: String,
    local: bool,
    never_ask: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Phase {
    Idle,
    Downloading,
    Ready,
    Error,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub version: String,
    pub ask: bool,
    pub local: bool,
    pub never_ask: bool,
    phase: Phase,
}

struct State {
    release: Release,
    choice: Choice,
    phase: Phase,
    busy: bool,
    checked: Option<Instant>,
    last_attempt: Option<Instant>,
}

pub struct Voice {
    root: PathBuf,
    hardware: Hardware,
    state: Mutex<State>,
}

fn save(path: &Path, data: &impl Serialize) -> io::Result<()> {
    let dir = path
        .parent()
        .ok_or_else(|| io::Error::other("missing parent"))?;
    fs::create_dir_all(dir)?;
    let mut file = tempfile::NamedTempFile::new_in(dir)?;
    serde_json::to_writer(&mut file, data)?;
    file.as_file().sync_all()?;
    file.persist(path)?;
    Ok(())
}

/// Lock `state`, also after a panic while it was held: what a panic there leaves can be used, and
/// the person can still stop the voice or take it back.
fn held<T>(state: &Mutex<T>) -> MutexGuard<'_, T> {
    state.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Voice {
    pub fn open(root: PathBuf, hardware: Hardware) -> Arc<Self> {
        let read = |key| fs::read(root.join(key)).unwrap_or_default();
        let choice = serde_json::from_slice(&read("choice.json")).unwrap_or_default();
        let release = serde_json::from_slice::<Release>(&read("release.json"))
            .ok()
            .filter(Release::validate)
            .unwrap_or_else(Release::initial);
        let phase = if release.ready(&root) {
            Phase::Ready
        } else {
            Phase::Idle
        };
        Arc::new(Self {
            root,
            hardware,
            state: Mutex::new(State {
                release,
                choice,
                phase,
                busy: false,
                checked: None,
                last_attempt: None,
            }),
        })
    }

    pub fn status(&self) -> Status {
        let s = held(&self.state);
        let current = s.choice.version == s.release.revision;
        Status {
            version: s.release.revision.clone(),
            local: current && s.choice.local,
            ask: self.hardware.offer() && !current && !s.choice.never_ask,
            never_ask: s.choice.never_ask,
            phase: s.phase,
        }
    }

    /// Fail closed at the point of use, including between discovery of a new version and an answer.
    pub fn approved_model(&self) -> Option<PathBuf> {
        let s = held(&self.state);
        (s.choice.local && s.choice.version == s.release.revision && s.phase == Phase::Ready)
            .then(|| s.release.directory(&self.root))
    }

    /// Settings can explicitly select local on any Mac. Changing the global suppression flag
    /// alone neither grants a version nor revokes the currently selected voice.
    pub fn choose(
        &self,
        version: &str,
        local: Option<bool>,
        never_ask: Option<bool>,
    ) -> io::Result<()> {
        let mut s = held(&self.state);
        if version != s.release.revision {
            return Err(io::Error::other("voice model version changed"));
        }
        let mut choice = s.choice.clone();
        if let Some(local) = local {
            choice.local = local;
            choice.version = version.into();
        }
        if let Some(never) = never_ask {
            choice.never_ask = never;
        }
        save(&self.root.join("choice.json"), &choice)?;
        s.choice = choice;
        Ok(())
    }

    /// Check at startup and on spoken requests. The caller never waits for metadata or model bytes.
    pub fn prepare(self: &Arc<Self>, retry: bool) {
        let mut s = held(&self.state);
        if s.busy || !(self.hardware.prefetch() || s.choice.local) {
            return;
        }
        let check = s
            .checked
            .is_none_or(|t| t.elapsed() >= Duration::from_secs(86400));
        let fetch = s.phase != Phase::Ready
            && (retry
                || s.last_attempt
                    .is_none_or(|t| t.elapsed() >= Duration::from_secs(300)));
        if !check && !fetch {
            return;
        }
        s.busy = true;
        if check {
            s.checked = Some(Instant::now());
        }
        drop(s);
        let this = Arc::clone(self);
        let started = thread::Builder::new().spawn(move || this.maintain(check));
        if started.is_err() {
            // The next call tries again.
            let mut s = held(&self.state);
            s.busy = false;
            if check {
                s.checked = None;
            }
        }
    }

    fn maintain(&self, check: bool) {
        if check && let Ok(new) = Release::latest() {
            let mut s = held(&self.state);
            if new.files != s.release.files && save(&self.root.join("release.json"), &new).is_ok() {
                s.phase = if new.ready(&self.root) {
                    Phase::Ready
                } else {
                    Phase::Idle
                };
                s.release = new;
            }
        }
        let mut s = held(&self.state);
        let wanted =
            self.hardware.prefetch() || (s.choice.local && s.choice.version == s.release.revision);
        if !wanted || s.phase == Phase::Ready {
            s.busy = false;
            return;
        }
        let release = s.release.clone();
        s.phase = Phase::Downloading;
        s.last_attempt = Some(Instant::now());
        drop(s);
        let installed = release.install(&self.root).is_ok();
        let mut s = held(&self.state);
        s.phase = if installed {
            Phase::Ready
        } else {
            Phase::Error
        };
        s.busy = false;
    }
}

/// Poison `lock`, as a panic while it is held does.
#[cfg(test)]
fn poison<T>(lock: &Mutex<T>) {
    let hold = std::panic::AssertUnwindSafe(|| {
        let _held = lock.lock();
        panic!("a panic while the lock is held, on purpose");
    });
    assert!(std::panic::catch_unwind(hold).is_err());
    assert!(lock.is_poisoned());
}

#[cfg(test)]
mod tests {
    use super::*;
    const GIB: u64 = 1024 * 1024 * 1024;
    #[test]
    fn a_poisoned_lock_still_answers() {
        let dir = tempfile::tempdir().unwrap();
        let hardware = Hardware {
            apple_silicon: true,
            memory: 8 * GIB,
        };
        let voice = Voice::open(dir.path().into(), hardware);
        let rev = voice.status().version;
        voice.choose(&rev, Some(true), None).unwrap();
        voice.state.lock().unwrap().phase = Phase::Ready;
        let approved = voice.approved_model();
        assert!(approved.is_some());

        poison(&voice.state);
        assert!(voice.status().local);
        assert_eq!(voice.approved_model(), approved);
        // The person can still take the voice back. Then this hardware has nothing to fetch.
        voice.choose(&rev, Some(false), None).unwrap();
        assert_eq!(voice.approved_model(), None);
        voice.prepare(true);
        assert!(!voice.status().local);
    }
    #[test]
    fn download_and_prompt_have_distinct_hardware_gates() {
        for (arm, gb, download, ask) in [
            (true, 16, true, true),
            (true, 15, false, false),
            (false, 16, true, false),
            (false, 8, false, false),
        ] {
            let h = Hardware {
                apple_silicon: arm,
                memory: gb * GIB,
            };
            assert_eq!((h.prefetch(), h.offer()), (download, ask));
        }
    }
    #[test]
    fn manual_selection_works_on_smaller_and_intel_macs_and_requires_a_ready_model() {
        let dir = tempfile::tempdir().unwrap();
        for apple_silicon in [true, false] {
            let voice = Voice::open(
                dir.path().into(),
                Hardware {
                    apple_silicon,
                    memory: 8 * GIB,
                },
            );
            let rev = voice.status().version;
            assert!(!voice.status().ask);
            voice.choose(&rev, Some(true), Some(true)).unwrap();
            assert!(voice.approved_model().is_none());
            voice.state.lock().unwrap().phase = Phase::Ready;
            assert_eq!(voice.approved_model(), Some(dir.path().join(&rev)));
            voice.choose(&rev, Some(false), None).unwrap();
            assert!(voice.approved_model().is_none() && voice.status().never_ask);
        }
    }
    #[test]
    fn decisions_survive_restart_and_suppression_outlives_versions_and_manual_activation() {
        let dir = tempfile::tempdir().unwrap();
        let h = Hardware {
            apple_silicon: true,
            memory: 16 * GIB,
        };
        let restart = || Voice::open(dir.path().into(), h);
        let voice = restart();
        let rev = voice.status().version;
        assert!(voice.status().ask);
        voice.choose(&rev, Some(false), None).unwrap();
        assert!(!restart().status().ask);
        let voice = restart();
        voice.state.lock().unwrap().release.revision = "2".repeat(40);
        assert!(voice.status().ask);
        assert!(voice.choose(&rev, Some(true), None).is_err());
        let rev = voice.status().version;
        voice.choose(&rev, Some(false), Some(true)).unwrap();
        voice.choose(&rev, Some(true), None).unwrap();
        assert!(voice.status().local && voice.status().never_ask);
        assert!(voice.approved_model().is_none());
        voice.state.lock().unwrap().release.revision = "3".repeat(40);
        assert!(!voice.status().ask && !voice.status().local);
    }
}
