//! One call at a time, from dialling to hanging up (ADR 0966). A thread of its own looks at the line
//! while a call is on and tells the desk each state it reaches, once; a call nobody answers, or that
//! runs too long, is hung up here, whatever the runtime does. What she says goes to the line's voice
//! and nowhere else.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use desk_bridge::{CallChangedData, CallEnd, CallNeed, CallRefused, CallSaidData, CallState};
use desk_core::{CallNumberLook, CallsHost, CallsRefusal};
use desk_sys::audio::speaker::{Played, Speaker};

use crate::desk::Desk;
use crate::line::{Line, Look};
use crate::number;

/// How often the line is looked at, and how long each part of a call may last.
#[derive(Debug, Clone, Copy)]
pub struct Options {
    pub every: Duration,
    /// Nobody answers for this long.
    pub ringing: Duration,
    /// Nobody presses Call for this long.
    pub pressing: Duration,
    /// The longest call.
    pub longest: Duration,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            every: Duration::from_millis(400),
            ringing: Duration::from_secs(60),
            pressing: Duration::from_secs(60),
            longest: Duration::from_secs(15 * 60),
        }
    }
}

/// Makes the calls over a line.
pub struct Calls {
    shared: Arc<Shared>,
}

struct Shared {
    desk: Arc<dyn Desk>,
    line: Arc<dyn Line>,
    options: Options,
    on: Mutex<Option<On>>,
    calls: AtomicU64,
}

/// The call that is on.
struct On {
    id: String,
    answered: bool,
    speaker: Arc<Speaker>,
    /// Tells its thread to hang up.
    stop: Sender<()>,
}

impl Calls {
    pub fn new(desk: Arc<dyn Desk>, line: Arc<dyn Line>, options: Options) -> Arc<Self> {
        let shared = Shared {
            desk,
            line,
            options,
            on: Mutex::default(),
            calls: AtomicU64::new(0),
        };
        Arc::new(Self {
            shared: Arc::new(shared),
        })
    }
}

impl Drop for Calls {
    /// The desk goes: nobody would speak in the call any more.
    fn drop(&mut self) {
        if let Some(on) = self.shared.lock().as_ref() {
            let _ = on.stop.send(());
        }
    }
}

impl CallsHost for Calls {
    fn needs(&self) -> Vec<CallNeed> {
        self.shared.line.needs()
    }

    fn look(&self, number: &str, region: Option<&str>) -> CallNumberLook {
        number::look(number, region)
    }

    fn start(&self, number: &str, region: Option<&str>) -> Result<String, CallsRefusal> {
        let shared = &self.shared;
        let number = number::read(number, region).map_err(|why| {
            shared.desk.log(false, named(why));
            CallsRefusal::Number(why)
        })?;
        // Held over the dialling: two at once are one call and one refusal.
        let mut on = shared.lock();
        if on.is_some() {
            return Err(CallsRefusal::Busy);
        }
        let needs = shared.line.needs();
        if !needs.is_empty() {
            return Err(CallsRefusal::Missing(needs));
        }
        shared.line.dial(&number.dial).map_err(|e| {
            shared.line.hang_up();
            CallsRefusal::Failed(e.message)
        })?;
        let n = shared.calls.fetch_add(1, Ordering::Relaxed) + 1;
        let id = format!("call-{n}");
        let (stop, stopped) = mpsc::channel();
        let desk = Arc::clone(&shared.desk);
        let call = id.clone();
        let speaker = Speaker::new(
            shared.line.voice(),
            Box::new(move |line, played| {
                desk.said(CallSaidData {
                    call: call.clone(),
                    line: line.to_owned(),
                    hushed: played == Played::Hushed,
                });
            }),
        );
        let watched = Arc::clone(shared);
        let watching = id.clone();
        let thread = thread::Builder::new()
            .name("desk-call".to_owned())
            .spawn(move || watched.watch(&watching, &stopped));
        if let Err(e) = thread {
            shared.line.hang_up();
            return Err(CallsRefusal::Failed(format!("watching the call: {e}")));
        }
        *on = Some(On {
            id: id.clone(),
            answered: false,
            speaker: Arc::new(speaker),
            stop,
        });
        drop(on);
        shared.desk.log(true, "start");
        Ok(id)
    }

    fn say(
        &self,
        call: &str,
        line: &str,
        samples: &[i16],
        sample_rate: u32,
        last: bool,
    ) -> Result<(), CallsRefusal> {
        let speaker = self.shared.speaker(call).ok_or(CallsRefusal::Unknown)?;
        speaker
            .play(line, samples, sample_rate, last)
            .map_err(|e| CallsRefusal::Failed(e.message))
    }

    fn hush(&self, call: &str) {
        if let Some(speaker) = self.shared.speaker(call) {
            speaker.stop(true);
        }
    }

    fn end(&self, call: &str) {
        if let Some(on) = self.shared.lock().as_ref().filter(|on| on.id == call) {
            let _ = on.stop.send(());
        }
    }
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, Option<On>> {
        self.on.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Her voice in `call`, once somebody answered it.
    fn speaker(&self, call: &str) -> Option<Arc<Speaker>> {
        let on = self.lock();
        let on = on.as_ref().filter(|on| on.id == call && on.answered)?;
        Some(Arc::clone(&on.speaker))
    }

    /// Look at the line until the call is over.
    fn watch(&self, call: &str, stopped: &mpsc::Receiver<()>) {
        let mut told: Option<CallState> = None;
        let mut since = Instant::now();
        let reason = loop {
            let (state, pid, longest, over) = match self.line.look() {
                Look::Press => (
                    CallState::Press,
                    None,
                    self.options.pressing,
                    CallEnd::Unpressed,
                ),
                Look::Calling => (
                    CallState::Calling,
                    None,
                    self.options.ringing,
                    CallEnd::Unanswered,
                ),
                Look::Talking { pid } => {
                    (CallState::Talking, pid, self.options.longest, CallEnd::Long)
                }
                Look::Mute => break CallEnd::Voice,
                Look::Gone => break CallEnd::HungUp,
                Look::Never => break CallEnd::Failed,
            };
            if told != Some(state) {
                told = Some(state);
                since = Instant::now();
                if state == CallState::Talking
                    && let Some(on) = self.lock().as_mut()
                {
                    on.answered = true;
                }
                self.desk.changed(CallChangedData {
                    call: call.to_owned(),
                    state,
                    pid: pid.and_then(|pid| u64::try_from(pid).ok()),
                    reason: None,
                });
            }
            if since.elapsed() >= longest {
                break over;
            }
            match stopped.recv_timeout(self.options.every) {
                Err(RecvTimeoutError::Timeout) => {}
                Ok(()) | Err(RecvTimeoutError::Disconnected) => break CallEnd::Stopped,
            }
        };
        // Nothing she says goes into it from here on; then it is hung up, and only then another
        // call may be made.
        let on = self.lock().as_mut().map(|on| {
            on.answered = false;
            Arc::clone(&on.speaker)
        });
        if let Some(speaker) = on {
            speaker.stop(true);
        }
        self.line.hang_up();
        self.lock().take();
        self.desk.changed(CallChangedData {
            call: call.to_owned(),
            state: CallState::Ended,
            pid: None,
            reason: Some(reason),
        });
    }
}

/// Why a number was not called, for the log.
fn named(why: CallRefused) -> &'static str {
    match why {
        CallRefused::Malformed => "malformed number",
        CallRefused::Emergency => "emergency number",
        CallRefused::Short => "short number",
        CallRefused::Premium => "premium number",
    }
}
