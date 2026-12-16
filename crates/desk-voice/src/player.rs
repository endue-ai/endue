//! A warm helper has a private pipe. Revoking the choice or interrupting a turn kills the process,
//! including any audio queued at the device. Old process notifications cannot finish a newer turn.
//! A warm helper left with nothing to say for `IDLE` ends too: its weights are let go. A line
//! asked for piped (`start_piped`, ADR 0759) sends its samples to the player's `pcm` instead of the
//! device: the local helper prints them as it makes them, the Mac's system voice renders a file.
use crate::held;
use crate::piped::{self, Pcm};
use std::{
    io::{self, Write},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
    },
    thread,
    time::Duration,
};
use watch::{rest, watch};

/// How long a warm local voice waits for its next line before its process ends. The helper holds
/// about 1.3 GB of the computer's memory while it waits (1.8 GB while it speaks), and loads again
/// in about a second; the microphone's opening warms it, so a spoken turn does not wait for it.
pub const IDLE: Duration = Duration::from_secs(180);

type End = dyn Fn(String, bool) + Send + Sync;

/// The desk's languages (ADR 0458): she speaks every one.
pub(crate) const SPOKEN: [&str; 6] = ["en", "ko", "ja", "zh", "fr", "de"];
/// The languages the local helper speaks; the rest go to the system's voice.
const LOCAL: [&str; 2] = ["ko", "en"];

/// Whether the local voice has `lang`.
pub(crate) fn has_local(lang: &str) -> bool {
    LOCAL.contains(&lang)
}
struct Request {
    id: String,
    text: String,
    lang: String,
    audible: bool,
    /// Its samples go to the player's `pcm`, not the device.
    pipe: bool,
    /// Where the system's voice renders a piped line.
    wav: Option<PathBuf>,
    /// Said in a woman's voice: the system's voice keeps to a woman's too (ADR 0772).
    woman: bool,
}

impl Request {
    fn new(id: &str, text: &str, lang: &str, pipe: bool) -> Self {
        Self {
            id: id.into(),
            text: text.into(),
            lang: lang.into(),
            audible: false,
            pipe,
            wav: None,
            woman: false,
        }
    }
}
#[derive(Default)]
struct State {
    epoch: u64,
    /// Each use of the warm helper (a warm, a line, its end): its idle end waits for the last one.
    uses: u64,
    child: Option<Child>,
    model: Option<PathBuf>,
    /// Whether the local helper running prints its samples (`--pipe`) instead of playing them.
    piped: bool,
    request: Option<Request>,
}

impl State {
    fn retire(&mut self) {
        self.epoch = self.epoch.wrapping_add(1);
        self.model = None;
        if let Some(mut child) = self.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}
impl Drop for State {
    fn drop(&mut self) {
        self.retire();
    }
}

/// What the player's processes and their watches share.
#[derive(Clone)]
struct Kit {
    helper: PathBuf,
    end: Arc<End>,
    idle: Duration,
    pcm: Option<Arc<Pcm>>,
    /// Where the system's voice renders this player's piped lines, one at a time.
    wav: PathBuf,
}

pub struct Player {
    kit: Kit,
    state: Arc<Mutex<State>>,
}

/// Players made in this process, so that each renders to a file of its own.
static PLAYERS: AtomicU64 = AtomicU64::new(0);

impl Player {
    pub fn new(helper: PathBuf, end: impl Fn(String, bool) + Send + Sync + 'static) -> Self {
        Self::idling(helper, IDLE, end)
    }

    /// A player whose warm helper ends after `idle` with nothing to say.
    pub fn idling(
        helper: PathBuf,
        idle: Duration,
        end: impl Fn(String, bool) + Send + Sync + 'static,
    ) -> Self {
        let n = PLAYERS.fetch_add(1, Ordering::Relaxed);
        let wav = std::env::temp_dir().join(format!("eris-voice-{}-{n}.wav", std::process::id()));
        Self {
            kit: Kit {
                helper,
                end: Arc::new(end),
                idle,
                pcm: None,
                wav,
            },
            state: Arc::default(),
        }
    }

    /// Where a piped line's samples go: its id, base64 of mono LINEAR16, and their rate. Without
    /// it, a piped line plays on the device as any other.
    pub fn with_pcm(mut self, pcm: impl Fn(&str, &str, u32) + Send + Sync + 'static) -> Self {
        self.kit.pcm = Some(Arc::new(pcm));
        self
    }

    /// Load already-approved weights while the user speaks. No text or audio is sent to the helper.
    pub fn warm(&self, dir: &Path) {
        self.warming(dir, false);
    }

    /// As `warm`, for lines asked for piped: the helper prints its samples.
    pub fn warm_piped(&self, dir: &Path) {
        self.warming(dir, true);
    }

    fn warming(&self, dir: &Path, pipe: bool) {
        let pipe = pipe && self.kit.pcm.is_some();
        let mut s = held(&self.state);
        if s.request.is_some() {
            return;
        }
        if s.child.is_none() || s.model.as_deref() != Some(dir) || s.piped != pipe {
            s.retire();
            if self.local(&mut s, dir, pipe).is_err() {
                return;
            }
        }
        rest(&mut s, Arc::downgrade(&self.state), self.kit.idle);
    }

    fn local(&self, s: &mut State, dir: &Path, pipe: bool) -> io::Result<()> {
        let mut cmd = Command::new(&self.kit.helper);
        cmd.arg(dir);
        if pipe {
            cmd.arg(piped::PIPE_ARG);
        }
        self.spawn(s, cmd, true)?;
        s.model = Some(dir.into());
        s.piped = pipe;
        Ok(())
    }

    /// Say `text` in `lang`, one of the desk's six: with the approved local model where its
    /// helper has the language, in `voice` (ADR 0618), with the system's voice otherwise (ADR 0493).
    pub fn start(
        &self,
        model: Option<&Path>,
        id: &str,
        text: &str,
        lang: &str,
        voice: &str,
    ) -> io::Result<()> {
        self.say(model, id, text, lang, voice, false)
    }

    /// As `start`, with the line's samples sent to `pcm` instead of the device (ADR 0759): the
    /// local helper's as it makes them, the Mac's system voice's once it rendered the line. The
    /// system voice elsewhere plays on the device.
    pub fn start_piped(
        &self,
        model: Option<&Path>,
        id: &str,
        text: &str,
        lang: &str,
        voice: &str,
    ) -> io::Result<()> {
        self.say(model, id, text, lang, voice, true)
    }

    fn say(
        &self,
        model: Option<&Path>,
        id: &str,
        text: &str,
        lang: &str,
        voice: &str,
        pipe: bool,
    ) -> io::Result<()> {
        if id.is_empty() || id.len() > 128 || text.trim().is_empty() || !SPOKEN.contains(&lang) {
            return Err(io::Error::other("invalid voice request"));
        }
        let pipe = pipe && self.kit.pcm.is_some();
        let model = model.filter(|_| has_local(lang));
        let mut s = held(&self.state);
        s.uses = s.uses.wrapping_add(1);
        let previous = s.request.take();
        if previous.is_some() || s.model.as_deref() != model || (model.is_some() && s.piped != pipe)
        {
            s.retire();
        }
        if let Some(old) = previous {
            (self.kit.end)(old.id, true);
        }
        s.request = Some(Request {
            woman: crate::voices::woman(voice),
            ..Request::new(id, text, lang, pipe)
        });
        if let Some(dir) = model {
            let result = (|| -> io::Result<()> {
                if s.child.is_none() {
                    self.local(&mut s, dir, pipe)?;
                }
                let input = s
                    .child
                    .as_mut()
                    .and_then(|c| c.stdin.as_mut())
                    .ok_or_else(|| io::Error::other("voice pipe closed"))?;
                serde_json::to_writer(
                    &mut *input,
                    &serde_json::json!({"text":text,"lang":lang,"voice":voice}),
                )?;
                input.write_all(b"\n")?;
                input.flush()
            })();
            if result.is_ok() {
                return Ok(());
            }
            s.retire();
        }
        if let Err(e) = self.system(&mut s) {
            s.retire();
            s.request.take();
            return Err(e);
        }
        Ok(())
    }

    /// A trusted packaged WAV shares interruption and completion with live speech.
    pub fn recording(&self, path: &Path, id: &str) -> io::Result<()> {
        let mut s = held(&self.state);
        s.retire();
        if let Some(old) = s.request.take() {
            (self.kit.end)(old.id, true);
        }
        let cmd = crate::os_voice::player(path)?;
        self.spawn(&mut s, cmd, false)?;
        s.request = Some(Request::new(id, "", "", false));
        Ok(())
    }

    pub fn stop(&self, id: Option<&str>) {
        let mut s = held(&self.state);
        if id.is_some() && id != s.request.as_ref().map(|r| r.id.as_str()) {
            return;
        }
        s.retire();
        if let Some(req) = s.request.take() {
            (self.kit.end)(req.id, true);
        }
    }

    fn system(&self, s: &mut State) -> io::Result<()> {
        let req = s
            .request
            .as_mut()
            .ok_or_else(|| io::Error::other("voice turn ended"))?;
        let text = req.text.clone();
        // A piped line renders to a file for the desk, where the system's voice can (ADR 0759).
        let render = req
            .pipe
            .then(|| crate::os_voice::renderer(&req.lang, req.woman, &self.kit.wav).ok())
            .flatten();
        req.wav = render.is_some().then(|| self.kit.wav.clone());
        // The system's voice: `say`, System.Speech or espeak-ng, reading the text from stdin.
        let cmd = match render {
            Some(cmd) => cmd,
            None => crate::os_voice::speaker(&req.lang, req.woman)?,
        };
        self.spawn(s, cmd, false)?;
        let mut input = s
            .child
            .as_mut()
            .and_then(|c| c.stdin.take())
            .ok_or_else(|| io::Error::other("system voice pipe closed"))?;
        input.write_all(text.as_bytes())
    }

    fn spawn(&self, s: &mut State, mut cmd: Command, local: bool) -> io::Result<()> {
        let mut child = cmd
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()?;
        let out = child.stdout.take();
        s.epoch = s.epoch.wrapping_add(1);
        s.child = Some(child);
        let epoch = s.epoch;
        let weak = Arc::downgrade(&self.state);
        let kit = self.kit.clone();
        let out = out.ok_or_else(|| io::Error::other("voice pipe closed"));
        let watched = out.and_then(|out| {
            thread::Builder::new().spawn(move || watch(weak, kit, out, epoch, local))
        });
        // Without its watch, nothing would know when the program ends.
        watched.map(drop).inspect_err(|_| s.retire())
    }
}

mod watch;

#[cfg(all(test, unix))]
mod tests;
