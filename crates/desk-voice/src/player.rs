//! A warm helper has a private pipe. Revoking the choice or interrupting a turn kills the process,
//! including any audio queued at the device. Old process notifications cannot finish a newer turn.
//! A warm helper left with nothing to say for `IDLE` ends too: its weights are let go.
use crate::held;
use std::{
    io::{self, BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdout, Command, Stdio},
    sync::{Arc, Mutex, Weak},
    thread,
    time::Duration,
};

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
}
#[derive(Default)]
struct State {
    epoch: u64,
    /// Each use of the warm helper (a warm, a line, its end): its idle end waits for the last one.
    uses: u64,
    child: Option<Child>,
    model: Option<PathBuf>,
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

pub struct Player {
    helper: PathBuf,
    state: Arc<Mutex<State>>,
    end: Arc<End>,
    idle: Duration,
}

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
        Self {
            helper,
            state: Arc::default(),
            end: Arc::new(end),
            idle,
        }
    }

    /// Load already-approved weights while the user speaks. No text or audio is sent to the helper.
    pub fn warm(&self, dir: &Path) {
        let mut s = held(&self.state);
        if s.request.is_some() {
            return;
        }
        if s.child.is_none() || s.model.as_deref() != Some(dir) {
            s.retire();
            if self.local(&mut s, dir).is_err() {
                return;
            }
        }
        rest(&mut s, Arc::downgrade(&self.state), self.idle);
    }

    fn local(&self, s: &mut State, dir: &Path) -> io::Result<()> {
        let mut cmd = Command::new(&self.helper);
        cmd.arg(dir);
        self.spawn(s, cmd, true)?;
        s.model = Some(dir.into());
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
        if id.is_empty() || id.len() > 128 || text.trim().is_empty() || !SPOKEN.contains(&lang) {
            return Err(io::Error::other("invalid voice request"));
        }
        let model = model.filter(|_| has_local(lang));
        let mut s = held(&self.state);
        s.uses = s.uses.wrapping_add(1);
        let previous = s.request.take();
        if previous.is_some() || s.model.as_deref() != model {
            s.retire();
        }
        if let Some(old) = previous {
            (self.end)(old.id, true);
        }
        s.request = Some(Request {
            id: id.into(),
            text: text.into(),
            lang: lang.into(),
            audible: false,
        });
        if let Some(dir) = model {
            let result = (|| -> io::Result<()> {
                if s.child.is_none() {
                    self.local(&mut s, dir)?;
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
            (self.end)(old.id, true);
        }
        let cmd = crate::os_voice::player(path)?;
        self.spawn(&mut s, cmd, false)?;
        s.request = Some(Request {
            id: id.into(),
            text: String::new(),
            lang: String::new(),
            audible: false,
        });
        Ok(())
    }

    pub fn stop(&self, id: Option<&str>) {
        let mut s = held(&self.state);
        if id.is_some() && id != s.request.as_ref().map(|r| r.id.as_str()) {
            return;
        }
        s.retire();
        if let Some(req) = s.request.take() {
            (self.end)(req.id, true);
        }
    }

    fn system(&self, s: &mut State) -> io::Result<()> {
        let req = s
            .request
            .as_ref()
            .ok_or_else(|| io::Error::other("voice turn ended"))?;
        let text = req.text.clone();
        // The system's voice: `say`, System.Speech or espeak-ng, reading the text from stdin.
        let cmd = crate::os_voice::speaker(&req.lang)?;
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
        let helper = self.helper.clone();
        let end = self.end.clone();
        let idle = self.idle;
        let out = out.ok_or_else(|| io::Error::other("voice pipe closed"));
        let watched = out.and_then(|out| {
            thread::Builder::new().spawn(move || watch(weak, helper, end, idle, out, epoch, local))
        });
        // Without its watch, nothing would know when the program ends.
        watched.map(drop).inspect_err(|_| s.retire())
    }
}

/// The warm helper was used: unless it is used again within `idle`, its process ends then.
fn rest(s: &mut State, state: Weak<Mutex<State>>, idle: Duration) {
    s.uses = s.uses.wrapping_add(1);
    let after = s.uses;
    // Without its thread the helper stays warm, as it did before it could rest.
    let _ = thread::Builder::new()
        .name("eris-voice-idle".into())
        .spawn(move || {
            thread::sleep(idle);
            let Some(shared) = state.upgrade() else {
                return;
            };
            let mut s = held(&shared);
            if s.uses == after && s.request.is_none() && s.model.is_some() {
                s.retire();
            }
        });
}

fn watch(
    state: Weak<Mutex<State>>,
    helper: PathBuf,
    end: Arc<End>,
    idle: Duration,
    out: ChildStdout,
    epoch: u64,
    local: bool,
) {
    for line in BufReader::new(out).lines().map_while(Result::ok) {
        let Some(shared) = state.upgrade() else {
            return;
        };
        let mut s = held(&shared);
        if s.epoch != epoch {
            return;
        }
        match line.as_str() {
            "playing" if local => {
                if let Some(r) = s.request.as_mut() {
                    r.audible = true;
                }
            }
            "done" if local => {
                if let Some(r) = s.request.take() {
                    end(r.id, true);
                }
                rest(&mut s, Weak::clone(&state), idle);
            }
            _ => {}
        }
    }
    let Some(shared) = state.upgrade() else {
        return;
    };
    let player = Player {
        helper,
        state: shared,
        end,
        idle,
    };
    let mut s = held(&player.state);
    if s.epoch != epoch {
        return;
    }
    let success = s
        .child
        .take()
        .and_then(|mut c| c.wait().ok())
        .is_some_and(|status| status.success());
    s.model = None;
    if local && s.request.as_ref().is_some_and(|r| !r.audible) {
        if player.system(&mut s).is_ok() {
            return;
        }
        s.retire();
    }
    if let Some(r) = s.request.take() {
        (player.end)(r.id, r.audible || (!local && success));
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::{fs, os::unix::fs::PermissionsExt, sync::mpsc, time::Duration};
    /// No process starts here: the request is put in place, and nothing plays it.
    #[test]
    fn a_poisoned_lock_still_answers() {
        let (tx, rx) = mpsc::channel();
        let player = Player::new("no-helper".into(), move |id, ok| tx.send((id, ok)).unwrap());
        player.state.lock().unwrap().request = Some(Request {
            id: "now".into(),
            text: String::new(),
            lang: String::new(),
            audible: false,
        });

        crate::poison(&player.state);
        player.stop(Some("before"));
        assert!(rx.try_recv().is_err(), "a late stop ended another request");
        player.stop(None);
        assert_eq!(rx.try_recv(), Ok(("now".into(), true)));
    }
    #[test]
    fn every_language_of_the_desk_is_spoken_and_the_local_voice_only_where_it_has_it() {
        assert!(SPOKEN.iter().all(|lang| crate::system_voice::known(lang)));
        let local: Vec<_> = SPOKEN.into_iter().filter(|lang| has_local(lang)).collect();
        assert_eq!(local, ["en", "ko"]);
        let player = Player::new("no-helper".into(), |_, _| {});
        let refused = player.start(None, "id", "hola", "es", "aiden").unwrap_err();
        assert_eq!(refused.to_string(), "invalid voice request");
    }

    /// A helper that plays each line at once, but a line with `wait`, which it never finishes.
    fn helper(dir: &Path) -> PathBuf {
        let helper = dir.join("helper");
        fs::write(
            &helper,
            "#!/bin/sh
while read -r line; do
case \"$line\" in
*wait*) echo playing ;;
*) echo playing; echo done ;;
esac
done
",
        )
        .unwrap();
        fs::set_permissions(&helper, fs::Permissions::from_mode(0o700)).unwrap();
        helper
    }

    #[test]
    fn completed_turns_share_a_helper_and_late_stops_cannot_interrupt_the_next_request() {
        let dir = tempfile::tempdir().unwrap();
        let helper = helper(dir.path());
        let (tx, rx) = mpsc::channel();
        let player = Player::new(helper, move |id, ok| tx.send((id, ok)).unwrap());
        let start = |id, text| {
            player
                .start(Some(dir.path()), id, text, "ko", "aiden")
                .unwrap()
        };
        let ended = |id: &str| {
            assert_eq!(
                rx.recv_timeout(Duration::from_secs(5)).unwrap(),
                (id.into(), true)
            )
        };
        player.warm(dir.path());
        let warmed = player.state.lock().unwrap().child.as_ref().unwrap().id();
        start("first", "hello");
        ended("first");
        let pid = || player.state.lock().unwrap().child.as_ref().unwrap().id();
        let first_pid = pid();
        assert_eq!(first_pid, warmed);
        start("second", "wait");
        player.stop(Some("first"));
        assert_eq!(pid(), first_pid);
        start("third", "hello");
        ended("second");
        ended("third");
        assert_ne!(pid(), first_pid);
        player.stop(None);
        assert!(player.state.lock().unwrap().child.is_none());
    }

    #[test]
    fn a_warm_helper_with_nothing_to_say_ends_after_its_idle_time() {
        let dir = tempfile::tempdir().unwrap();
        let idle = Duration::from_secs(2);
        let (tx, rx) = mpsc::channel();
        let player = Player::idling(helper(dir.path()), idle, move |id, ok| {
            tx.send((id, ok)).unwrap()
        });
        let pid = || player.state.lock().unwrap().child.as_ref().map(Child::id);
        let gone = || {
            let until = std::time::Instant::now() + idle * 5;
            while pid().is_some() && std::time::Instant::now() < until {
                thread::sleep(Duration::from_millis(20));
            }
            pid().is_none()
        };
        let say = |id: &str| {
            player
                .start(Some(dir.path()), id, "hello", "ko", "aiden")
                .unwrap();
            assert_eq!(
                rx.recv_timeout(Duration::from_secs(5)).unwrap(),
                (id.into(), true)
            );
        };

        player.warm(dir.path());
        let warmed = pid().unwrap();
        assert!(gone(), "a warm helper nobody used stayed");

        say("first");
        let first = pid().unwrap();
        // A line within the idle time keeps the helper and begins its wait again.
        thread::sleep(idle / 4);
        say("second");
        assert_eq!(pid(), Some(first));
        assert!(gone(), "the helper stayed after its last line");

        // The next line starts it again.
        say("third");
        assert!(pid().is_some_and(|p| p != warmed && p != first));
        player.stop(None);
        assert_eq!(pid(), None);
    }

    #[test]
    fn a_line_under_way_keeps_its_helper_past_the_idle_time() {
        let dir = tempfile::tempdir().unwrap();
        let idle = Duration::from_millis(300);
        let player = Player::idling(helper(dir.path()), idle, |_, _| {});
        player.warm(dir.path());
        player
            .start(Some(dir.path()), "long", "wait", "ko", "aiden")
            .unwrap();
        thread::sleep(idle * 3);
        assert!(player.state.lock().unwrap().child.is_some());
        player.stop(None);
    }
}
