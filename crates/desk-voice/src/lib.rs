//! Eris's device-local model installation and consent (ADR 0422, ADR 0457): her voice, her
//! hearing on systems without a recogniser of their own (ADR 0492), and the speaker model of the
//! voice check (ADR 0613).
mod kind;
mod model;
mod os_voice;
mod piped;
mod player;
mod system_voice;
mod transfer;
pub mod voices;
pub use player::Player;

/// The speaker model's folder in the desk's data folder, where desk-speaker reads it (ADR 0613).
pub const SPEAKER_FOLDER: &str = "eris-speaker";

use kind::Kind;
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
use transfer::Transfer;

#[derive(Clone, Copy)]
pub struct Hardware {
    pub apple_silicon: bool,
    pub memory: u64,
}
impl Hardware {
    /// This Mac. Off macOS no hardware fits the local voice: its helper is a Mac's (ADR 0492).
    pub fn mac() -> Self {
        if cfg!(not(target_os = "macos")) {
            return Self {
                apple_silicon: false,
                memory: 0,
            };
        }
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
    fn offer(self) -> bool {
        self.apple_silicon && self.memory >= 16 * 1024 * 1024 * 1024
    }
}

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Choice {
    version: String,
    local: bool,
    never_ask: bool,
    /// Her voice, the person's pick (ADR 0618); unset, Aiden.
    #[serde(skip_serializing_if = "Option::is_none")]
    voice: Option<String>,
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
    /// The model's size in bytes, and how much of it is on this computer.
    size: u64,
    received: u64,
    /// Her voice and the voices the model offers, for Settings (ADR 0618); empty for the hearing.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub voice: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub voices: Vec<String>,
}

struct State {
    release: Release,
    choice: Choice,
    phase: Phase,
    busy: bool,
    checked: Option<Instant>,
    last_attempt: Option<Instant>,
    transfer: Arc<Transfer>,
    /// "Not now": the next run asks again.
    later: bool,
    closed: bool,
}

impl State {
    /// Only a yes to this version downloads it.
    fn wanted(&self) -> bool {
        !self.closed && self.choice.local && self.choice.version == self.release.revision
    }
}

pub struct Voice {
    root: PathBuf,
    kind: Kind,
    /// Whether the question is asked on this computer.
    offer: bool,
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
        Self::of(root, Kind::Voice, hardware.offer())
    }

    /// Her hearing where the system has no recogniser of its own, Windows and Linux: whisper.cpp's
    /// multilingual model, asked for, downloaded and chosen as her voice is (ADR 0492). The desk's
    /// recogniser reads it from `root` (`desk_sys::speech::local`).
    pub fn hearing(root: PathBuf) -> Arc<Self> {
        Self::of(root, Kind::Hearing, cfg!(not(target_os = "macos")))
    }

    /// The speaker model of the voice check (ADR 0613), on every system. It is never asked for
    /// at start: Settings asks when the person sets the check up, and downloads it after a yes.
    /// desk-speaker reads it from `root`.
    pub fn speaker(root: PathBuf) -> Arc<Self> {
        Self::of(root, Kind::Speaker, false)
    }

    fn of(root: PathBuf, kind: Kind, offer: bool) -> Arc<Self> {
        let read = |key| fs::read(root.join(key)).unwrap_or_default();
        let choice = serde_json::from_slice(&read("choice.json")).unwrap_or_default();
        let release = serde_json::from_slice::<Release>(&read("release.json"))
            .ok()
            .filter(|release| release.validate(kind))
            .unwrap_or_else(|| Release::initial(kind));
        let phase = if release.ready(&root) {
            Phase::Ready
        } else {
            Phase::Idle
        };
        Arc::new(Self {
            root,
            kind,
            offer,
            state: Mutex::new(State {
                release,
                choice,
                phase,
                busy: false,
                checked: None,
                last_attempt: None,
                transfer: Arc::default(),
                later: false,
                closed: false,
            }),
        })
    }

    pub fn status(&self) -> Status {
        let s = held(&self.state);
        let current = s.choice.version == s.release.revision;
        let (voice, voices) = self.offer_voices(s.choice.voice.as_deref());
        Status {
            version: s.release.revision.clone(),
            local: current && s.choice.local,
            ask: self.offer && !current && !s.choice.never_ask && !s.later,
            never_ask: s.choice.never_ask,
            phase: s.phase,
            size: s.release.size(),
            received: match s.phase {
                Phase::Ready => s.release.size(),
                _ => s.release.received(&self.root),
            },
            voice,
            voices,
        }
    }

    /// The person answers the question another time: it comes back in the next run.
    pub fn later(&self) {
        held(&self.state).later = true;
    }

    /// The desk ends, and a download with it.
    pub fn close(&self) {
        let mut s = held(&self.state);
        s.closed = true;
        s.transfer.stop();
    }

    /// Take the model off this computer: the yes to it, a download that runs, and its files, also
    /// those of a download cut short. The question stays answered: Settings downloads it again
    /// (ADR 0546).
    pub fn remove(&self) -> io::Result<()> {
        let version = held(&self.state).release.revision.clone();
        self.choose(&version, Some(false), None)?;
        // The installer writes under this lock; stopped, it lets go at once.
        let lock = fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .open(self.root.join("download.lock"))?;
        let until = Instant::now() + Duration::from_secs(5);
        loop {
            match lock.try_lock() {
                Ok(()) => break,
                Err(fs::TryLockError::WouldBlock) if Instant::now() < until => {
                    thread::sleep(Duration::from_millis(50));
                }
                Err(fs::TryLockError::WouldBlock) => {
                    return Err(io::Error::other("the model is still being written"));
                }
                Err(fs::TryLockError::Error(e)) => return Err(e),
            }
        }
        let mut s = held(&self.state);
        for dir in [s.release.directory(&self.root), s.release.stage(&self.root)] {
            match fs::remove_dir_all(dir) {
                Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
                _ => {}
            }
        }
        s.phase = Phase::Idle;
        Ok(())
    }

    /// Fail closed at the point of use, including between discovery of a new version and an answer.
    pub fn approved_model(&self) -> Option<PathBuf> {
        let s = held(&self.state);
        (s.choice.local && s.choice.version == s.release.revision && s.phase == Phase::Ready)
            .then(|| s.release.directory(&self.root))
    }

    /// Settings can explicitly select local on any Mac. Taking it back stops its download. Changing
    /// the global suppression flag alone neither grants a version nor revokes the selected voice.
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
        if !s.wanted() && s.phase == Phase::Downloading {
            s.phase = Phase::Idle;
            s.transfer.stop();
        }
        Ok(())
    }

    /// Download the version the person chose, and look for a newer one once a day after that. Asked
    /// for at a yes and on spoken replies. The caller never waits for metadata or model bytes.
    pub fn prepare(self: &Arc<Self>, retry: bool) {
        let mut s = held(&self.state);
        if s.busy || s.closed || !s.choice.local {
            return;
        }
        // A version just agreed to is downloaded before the desk looks for another.
        let check = s.phase != Phase::Idle
            && s.checked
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
        if fetch && s.wanted() {
            s.phase = Phase::Downloading;
        }
        drop(s);
        let this = Arc::clone(self);
        let started = thread::Builder::new().spawn(move || {
            this.maintain(check, |release, transfer| {
                release.install(&this.root, transfer, this.kind)
            });
        });
        if started.is_err() {
            // The next call tries again.
            let mut s = held(&self.state);
            s.busy = false;
            if fetch {
                s.phase = Phase::Idle;
            }
            if check {
                s.checked = None;
            }
        }
    }

    fn maintain(&self, check: bool, install: impl Fn(&Release, &Transfer) -> io::Result<()>) {
        if check && let Ok(new) = Release::latest(self.kind) {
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
        // Stopped, it looks again: the person may have chosen the voice once more meanwhile.
        loop {
            let mut s = held(&self.state);
            if !s.wanted() || s.phase == Phase::Ready {
                s.busy = false;
                return;
            }
            let release = s.release.clone();
            let transfer = Arc::new(Transfer::default());
            s.transfer = Arc::clone(&transfer);
            s.phase = Phase::Downloading;
            s.last_attempt = Some(Instant::now());
            drop(s);
            let installed = install(&release, &transfer).is_ok();
            let mut s = held(&self.state);
            s.phase = match (installed, transfer.stopped()) {
                (true, _) => Phase::Ready,
                (false, true) => Phase::Idle,
                (false, false) => Phase::Error,
            };
            if !transfer.stopped() {
                s.busy = false;
                return;
            }
        }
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
mod tests;
