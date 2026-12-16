//! The recogniser on this computer for systems without one of their own, Windows and Linux (ADR
//! 0492): whisper.cpp over the multilingual model the person said yes to. It runs as a helper
//! process, `eris-hearing`, that gets the audio on its stdin: no audio leaves the computer and none
//! is written to disk (ADR 0406).
//!
//! The model is desk-voice's to download, only after a yes (ADR 0457). Here it is only read, at
//! the point of use, from the folder desk-voice keeps it in: `choice.json` names the version the
//! person chose and whether they said yes, and `<version>/verified.json` lists the files that came
//! whole and passed their checksums. Without both, no language is supported and nothing starts.
//! The person's own words reach the helper as whisper's prompt (`super::prompt`, ADR 0696).

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::Duration;

use super::helper::{self, Slot};
use super::{Authorization, OnWords, Recogniser, Recognition, prompt};
use crate::{Error, ErrorCode};

/// The languages the multilingual model hears: the desk's six (ADR 0458).
pub const LANGS: [&str; 6] = ["en", "ko", "ja", "zh", "fr", "de"];
/// The helper's file beside the desk's executable.
pub const HELPER: &str = if cfg!(windows) {
    "eris-hearing.exe"
} else {
    "eris-hearing"
};
/// The model's folder in the desk's data folder, desk-voice's too.
pub const FOLDER: &str = "eris-hearing";
/// How long `finish` waits for the final words: the model reads the whole line again, which on a
/// laptop's processor takes about a third of the line's length.
pub const FINAL_WAIT: Duration = Duration::from_secs(6);
/// The words so far are read again after this much more audio.
const PARTIAL_EVERY: Duration = Duration::from_secs(2);
/// The words so far are read from the last this much audio; the model's own window.
const PARTIAL_SPAN: Duration = Duration::from_secs(30);
/// A line longer than this is heard to here.
const MAX_LINE: Duration = Duration::from_secs(120);

/// whisper.cpp over the approved model, run as `helper`.
pub struct Local {
    helper: PathBuf,
    root: PathBuf,
}

impl Local {
    /// The helper at `helper`, the model under `root` as desk-voice keeps it.
    pub fn new(helper: impl Into<PathBuf>, root: impl Into<PathBuf>) -> Self {
        Self {
            helper: helper.into(),
            root: root.into(),
        }
    }

    /// The helper beside the desk's executable and the model in the desk's data folder.
    pub fn installed() -> Self {
        let exe = std::env::current_exe().unwrap_or_default();
        let beside = exe.parent().map(Path::to_path_buf).unwrap_or_default();
        Self::new(beside.join(HELPER), data_dir().join(FOLDER))
    }

    /// The model file, when the person said yes to its version and it came whole and verified.
    pub fn model(&self) -> Option<PathBuf> {
        approved(&self.root)
    }

    fn ready(&self) -> Option<PathBuf> {
        self.helper.is_file().then(|| self.model()).flatten()
    }
}

/// The per-user data folder the desk keeps its files in, as the shell names it.
fn data_dir() -> PathBuf {
    let home = || {
        desk_env::HOME
            .get()
            .or_else(|| desk_env::USERPROFILE.get())
            .unwrap_or_else(std::env::temp_dir)
    };
    let base = if cfg!(windows) {
        desk_env::APPDATA
            .get()
            .unwrap_or_else(|| home().join("AppData").join("Roaming"))
    } else {
        desk_env::XDG_DATA_HOME
            .get()
            .unwrap_or_else(|| home().join(".local").join("share"))
    };
    base.join("ai.endue.desktop")
}

/// The approved model under `root`: a yes in `choice.json` to a version whose folder holds a
/// verified manifest and its first file, whole.
pub fn approved(root: &Path) -> Option<PathBuf> {
    let read = |path: PathBuf| -> Option<serde_json::Value> {
        serde_json::from_slice(&fs::read(path).ok()?).ok()
    };
    let choice = read(root.join("choice.json"))?;
    let version = choice["version"].as_str()?;
    let hex = version.len() == 40 && version.bytes().all(|b| b.is_ascii_hexdigit());
    if !hex || choice["local"].as_bool() != Some(true) {
        return None;
    }
    let dir = root.join(version);
    let verified = read(dir.join("verified.json"))?;
    if verified["revision"].as_str() != Some(version) {
        return None;
    }
    let file = verified["files"].get(0)?;
    let name = file["name"].as_str()?;
    if name.contains(['/', '\\']) || name.starts_with('.') {
        return None;
    }
    let path = dir.join(name);
    let whole =
        fs::metadata(&path).is_ok_and(|m| m.is_file() && Some(m.len()) == file["size"].as_u64());
    whole.then_some(path)
}

impl Recogniser for Local {
    fn supports(&self, lang: &str) -> bool {
        LANGS.contains(&lang) && self.ready().is_some()
    }

    /// Nothing to grant: the audio stays in the desk and its helper. The microphone's own grant
    /// was asked before.
    fn authorization(&self) -> Authorization {
        Authorization::Authorized
    }

    fn request_access(&self) -> Result<Authorization, Error> {
        Ok(Authorization::Authorized)
    }

    fn start(
        &self,
        lang: &str,
        sample_rate: u32,
        on_words: OnWords,
    ) -> Result<Box<dyn Recognition>, Error> {
        self.start_with(lang, sample_rate, &[], on_words)
    }

    fn start_with(
        &self,
        lang: &str,
        sample_rate: u32,
        words: &[String],
        on_words: OnWords,
    ) -> Result<Box<dyn Recognition>, Error> {
        let model = match self.ready() {
            Some(model) if LANGS.contains(&lang) => model,
            _ => {
                return Err(Error::new(
                    ErrorCode::Unsupported,
                    format!(
                        "no recogniser for {lang} on this computer: download Eris's hearing in \
                         Settings first"
                    ),
                ));
            }
        };
        if !(8_000..=48_000).contains(&sample_rate) {
            return Err(Error::new(
                ErrorCode::InvalidParams,
                format!("the recogniser takes 8 to 48 kHz, not {sample_rate} Hz"),
            ));
        }
        Ok(Box::new(Listening {
            run: Arc::new(Run {
                helper: self.helper.clone(),
                model,
                lang: lang.to_owned(),
                rate: sample_rate,
                prompt: prompt(words),
            }),
            samples: Vec::new(),
            since: 0,
            busy: Arc::new(AtomicBool::new(false)),
            words: Arc::new(Mutex::new(Words {
                text: String::new(),
                on_words: Some(on_words),
            })),
            partial: Arc::new(Slot::default()),
            last: Arc::new(Slot::default()),
        }))
    }
}

/// What every run of one recognition shares.
struct Run {
    helper: PathBuf,
    model: PathBuf,
    lang: String,
    rate: u32,
    /// The person's words, as the helper's prompt.
    prompt: Option<String>,
}

impl Run {
    fn hear(&self, samples: &[i16], slot: &Slot) -> std::io::Result<String> {
        let cmd = helper::command(
            &self.helper,
            &self.model,
            &self.lang,
            self.prompt.as_deref(),
        );
        helper::run(cmd, &self.lang, self.rate, samples, slot)
    }

    fn samples(&self, span: Duration) -> usize {
        // Past usize, which no span of audio in memory reaches, the most there are.
        usize::try_from(u128::from(self.rate) * span.as_millis() / 1000).unwrap_or(usize::MAX)
    }
}

/// The words so far, and who hears them until `finish`.
struct Words {
    text: String,
    on_words: Option<OnWords>,
}

struct Listening {
    run: Arc<Run>,
    samples: Vec<i16>,
    /// Samples since the words so far were last asked for.
    since: usize,
    busy: Arc<AtomicBool>,
    words: Arc<Mutex<Words>>,
    partial: Arc<Slot>,
    last: Arc<Slot>,
}

impl Recognition for Listening {
    fn feed(&mut self, samples: &[i16]) {
        let room = self
            .run
            .samples(MAX_LINE)
            .saturating_sub(self.samples.len());
        let taken = &samples[..samples.len().min(room)];
        self.samples.extend_from_slice(taken);
        self.since += taken.len();
        if self.since < self.run.samples(PARTIAL_EVERY) || self.busy.swap(true, Ordering::SeqCst) {
            return;
        }
        self.since = 0;
        let span = self.run.samples(PARTIAL_SPAN);
        let audio = self.samples[self.samples.len().saturating_sub(span)..].to_vec();
        let (run, busy, words, slot) = (
            Arc::clone(&self.run),
            Arc::clone(&self.busy),
            Arc::clone(&self.words),
            Arc::clone(&self.partial),
        );
        let started = thread::Builder::new().spawn(move || {
            if let Ok(text) = run.hear(&audio, &slot)
                && !text.is_empty()
            {
                let mut words = lock(&words);
                if words.text != text
                    && let Some(on_words) = words.on_words.as_mut()
                {
                    on_words(text.clone());
                    words.text = text;
                }
            }
            busy.store(false, Ordering::SeqCst);
        });
        if started.is_err() {
            self.busy.store(false, Ordering::SeqCst);
        }
    }

    fn finish(self: Box<Self>) -> String {
        // The words so far stop here: the final words come from the whole line.
        self.partial.close();
        let so_far = {
            let mut words = lock(&self.words);
            words.on_words = None;
            words.text.clone()
        };
        if self.samples.is_empty() {
            return so_far;
        }
        let (tx, rx) = mpsc::channel();
        let (run, slot, samples) = (
            Arc::clone(&self.run),
            Arc::clone(&self.last),
            self.samples.clone(),
        );
        let started = thread::Builder::new().spawn(move || {
            let _ = tx.send(run.hear(&samples, &slot));
        });
        let heard = started
            .ok()
            .and_then(|_| rx.recv_timeout(FINAL_WAIT).ok())
            .and_then(Result::ok);
        // Slower than the wait, it is ended; `Drop` closes it as well.
        match heard {
            Some(text) if !text.is_empty() => text,
            _ => so_far,
        }
    }
}

impl Drop for Listening {
    fn drop(&mut self) {
        self.partial.close();
        self.last.close();
        lock(&self.words).on_words = None;
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}
