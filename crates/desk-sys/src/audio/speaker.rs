//! Her voice through the desk's own output (ADR 0610), so the echo canceller knows what she says.
//!
//! A line is played as pieces in order. A piece of another line ends the one playing (`Hushed`);
//! the line ends `Done` once its last piece has left the device. A piece of a line that ended is let
//! go: a voice that streams its pieces (ADR 0759) can still send one after a hush or a cut. The
//! device side (`OutputDevice`: cpal in the app, `fake_out` in tests) pulls mono samples at its own
//! rate on its own thread; what it pulls goes to the shared `Reference` at 16 kHz, silence included,
//! so a canceller's far end keeps pace with the speaker. The output opens with the first piece and closes after three quiet seconds.
//! Ends are reported on the speaker's own thread (`desk-voice-out`), never on the device's.

use std::any::Any;
use std::collections::VecDeque;
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::Duration;

use super::SAMPLE_RATES;
use super::echo::{ECHO_RATE, Reference};
use super::resample::Resampler;
use crate::{Error, ErrorCode};

/// How a line of hers ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Played {
    /// Its last piece played.
    Done,
    /// A hush or another line ended it.
    Hushed,
}

/// Called once per line with its id and how it ended (not for a line ended with `stop(false)`).
pub type OnPlayed = Box<dyn Fn(&str, Played) + Send + Sync>;
/// What the device calls on its own thread: fill the buffer with mono samples, -1.0..=1.0.
pub type Pull = Box<dyn FnMut(&mut [f32]) + Send>;

/// The desk's default output.
pub trait OutputDevice: Send + Sync {
    /// Open the output and start calling `pull` until the returned handle is dropped; answers the
    /// handle and the device's sample rate.
    fn open(&self, pull: Pull) -> Result<(Box<dyn Any + Send>, u32), Error>;
}

/// A quiet output closes after this long.
const IDLE: Duration = Duration::from_secs(3);
/// How many of the lines that ended are kept, so that their late pieces are let go.
const ENDED: usize = 16;

/// Plays her lines and keeps what it played for the cancellers.
pub struct Speaker {
    device: Arc<dyn OutputDevice>,
    shared: Arc<Shared>,
    on_played: Arc<OnPlayed>,
}

struct Shared {
    state: Mutex<State>,
    reference: Reference,
}

#[derive(Default)]
struct State {
    /// The output while open: its handle, its rate and the thread that reports and closes it.
    open: Option<Open>,
    line: Option<String>,
    /// The latest lines that ended, newest last.
    ended: VecDeque<String>,
    queue: VecDeque<f32>,
    last: bool,
    /// The pieces of the line playing, converted to the device's rate across piece boundaries.
    into_device: Option<(u32, Resampler)>,
    /// The device's samples converted to the reference's rate.
    into_reference: Option<Resampler>,
}

/// Held only to be dropped, in order: the handle first, so the device stops pulling, then the
/// sender, so the thread hears that the output closed.
struct Open {
    _handle: Box<dyn Any + Send>,
    rate: u32,
    _ends: Sender<String>,
}

impl Speaker {
    pub fn new(device: Arc<dyn OutputDevice>, on_played: OnPlayed) -> Self {
        Self {
            device,
            shared: Arc::new(Shared {
                state: Mutex::default(),
                reference: Reference::default(),
            }),
            on_played: Arc::new(on_played),
        }
    }

    /// What the output played, for echo cancellers.
    pub fn reference(&self) -> &Reference {
        &self.shared.reference
    }

    /// The line playing, if any.
    pub fn playing(&self) -> Option<String> {
        self.shared.lock().line.clone()
    }

    /// Queue a piece of `line`: mono LINEAR16 at `sample_rate` (8 to 48 kHz). A piece of another
    /// line ends the one playing as `Hushed`; with `last`, the line ends `Done` once it has played.
    pub fn play(
        &self,
        line: &str,
        samples: &[i16],
        sample_rate: u32,
        last: bool,
    ) -> Result<(), Error> {
        if line.is_empty() || !SAMPLE_RATES.contains(&sample_rate) {
            return Err(Error::new(
                ErrorCode::InvalidParams,
                "a piece of her voice names its line and is 8000 to 48000 Hz",
            ));
        }
        if self.shared.lock().ended.iter().any(|ended| ended == line) {
            return Ok(());
        }
        let rate = self.open()?;
        let mut state = self.shared.lock();
        let replaced = match state.line.as_deref() {
            Some(playing) if playing != line => state.line.take(),
            _ => None,
        };
        if let Some(old) = &replaced {
            state.end(old.clone());
        }
        if state.line.is_none() {
            state.line = Some(line.to_owned());
            state.queue.clear();
            state.into_device = None;
        }
        let input: Vec<f32> = samples.iter().map(|&s| f32::from(s) / 32768.0).collect();
        // Room for the samples at the new rate: a capacity, so a rate past a length is taken as 1.
        let rate_of = |n: u32| usize::try_from(n).unwrap_or(1).max(1);
        let mut out = Vec::with_capacity(input.len() * rate_of(rate) / rate_of(sample_rate) + 64);
        if sample_rate == rate {
            out.extend_from_slice(&input);
        } else {
            let fresh = !matches!(&state.into_device, Some((from, _)) if *from == sample_rate);
            if fresh {
                state.into_device = Some((sample_rate, Resampler::new(sample_rate, rate)));
            }
            if let Some((_, resampler)) = state.into_device.as_mut() {
                resampler.process(&input, &mut out);
                if last {
                    resampler.flush(&mut out);
                }
            }
        }
        state.queue.extend(out);
        state.last = last;
        drop(state);
        if let Some(old) = replaced {
            (self.on_played)(&old, Played::Hushed);
        }
        Ok(())
    }

    /// End the line playing at once; with `report`, it ends as `Hushed`. Answers the line it ended.
    pub fn stop(&self, report: bool) -> Option<String> {
        let mut state = self.shared.lock();
        let line = state.line.take();
        if let Some(line) = &line {
            state.end(line.clone());
        }
        state.queue.clear();
        state.last = false;
        state.into_device = None;
        drop(state);
        if let (Some(line), true) = (&line, report) {
            (self.on_played)(line, Played::Hushed);
        }
        line
    }

    /// The output's rate, opening it and its thread first when closed.
    fn open(&self) -> Result<u32, Error> {
        let mut state = self.shared.lock();
        if let Some(open) = &state.open {
            return Ok(open.rate);
        }
        let (ends, heard) = mpsc::channel::<String>();
        let shared = Arc::clone(&self.shared);
        let tell = ends.clone();
        let pull: Pull = Box::new(move |out| shared.pull(out, &tell));
        let (handle, rate) = self.device.open(pull)?;
        state.open = Some(Open {
            _handle: handle,
            rate,
            _ends: ends,
        });
        state.into_reference = (rate != ECHO_RATE).then(|| Resampler::new(rate, ECHO_RATE));
        drop(state);
        let shared = Arc::clone(&self.shared);
        let on_played = Arc::clone(&self.on_played);
        let watch = move || loop {
            match heard.recv_timeout(IDLE) {
                Ok(line) => on_played(&line, Played::Done),
                Err(RecvTimeoutError::Timeout) => {
                    let mut state = shared.lock();
                    if state.line.is_some() {
                        continue;
                    }
                    let closing = state.open.take();
                    drop(state);
                    // Dropped unlocked: closing the device waits for its last pull.
                    drop(closing);
                    return;
                }
                Err(RecvTimeoutError::Disconnected) => return,
            }
        };
        thread::Builder::new()
            .name("desk-voice-out".to_owned())
            .spawn(watch)
            .map_err(|e| Error::new(ErrorCode::IoError, format!("starting her voice: {e}")))?;
        Ok(rate)
    }
}

impl Drop for Speaker {
    fn drop(&mut self) {
        let closing = self.shared.lock().open.take();
        drop(closing);
    }
}

impl State {
    /// `line` ended: a piece of it that comes later is let go.
    fn end(&mut self, line: String) {
        if self.ended.len() == ENDED {
            self.ended.pop_front();
        }
        self.ended.push_back(line);
    }
}

impl Shared {
    /// The device's pull: the line's next samples, silence after, all of it to the reference.
    fn pull(&self, out: &mut [f32], ends: &Sender<String>) {
        let mut state = self.lock();
        for sample in out.iter_mut() {
            *sample = state.queue.pop_front().unwrap_or(0.0);
        }
        if state.queue.is_empty() && state.last {
            state.last = false;
            state.into_device = None;
            if let Some(line) = state.line.take() {
                state.end(line.clone());
                let _ = ends.send(line);
            }
        }
        let mut heard = Vec::with_capacity(out.len());
        match state.into_reference.as_mut() {
            Some(resampler) => resampler.process(out, &mut heard),
            None => heard.extend_from_slice(out),
        }
        drop(state);
        self.reference.write(&heard);
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }
}
