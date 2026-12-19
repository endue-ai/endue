//! A capture heard line by line, for live subtitles (ADR 0832): one recognition per line, so none
//! grows through an hour's call. A line ends once `PAUSE_MS` of its audio brought no new words, or
//! once it ran `LONGEST_MS`; its final words come on a thread of their own while the next line is
//! already heard, so no audio waits for them. A stretch with no words at all starts again quietly,
//! under the same number. Each line's words reach the caller as `audio.heard` with the line's
//! number; the last line's final words come when the capture ends, before `audio.ended`.

use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::thread::JoinHandle;

use desk_bridge::BridgeError;
use desk_sys::speech::{Recogniser, Recognition};

use super::words::Heard;
use crate::handler::sys_error;

/// A line ends once this much of its audio brought no new words.
pub(crate) const PAUSE_MS: u64 = 700;
/// A line ends once it ran this long, words or not.
pub(crate) const LONGEST_MS: u64 = 8000;
/// After a recognition could not start, how much audio passes before it is tried again.
const RETRY_MS: u64 = 1000;
/// No words yet in the line.
const NONE: u64 = u64::MAX;

pub(super) struct Lines {
    speech: Arc<dyn Recogniser>,
    lang: &'static str,
    sample_rate: u32,
    heard: Heard,
    line: u64,
    current: Option<Box<dyn Recognition>>,
    /// Milliseconds of audio fed to the current line.
    fed: Arc<AtomicU64>,
    /// When, in the line's audio, its words last changed; `NONE` before any.
    changed: Arc<AtomicU64>,
    /// Audio since a recognition last failed to start.
    waited: u64,
    /// The threads saying the final words of lines that ended.
    ending: Vec<JoinHandle<()>>,
}

impl Lines {
    /// Hear line by line in `lang`; the first line's recognition starts now.
    pub(super) fn start(
        speech: Arc<dyn Recogniser>,
        lang: &'static str,
        sample_rate: u32,
        heard: &Heard,
    ) -> Result<Box<dyn Recognition>, BridgeError> {
        let mut lines = Self {
            speech,
            lang,
            sample_rate,
            heard: heard.clone(),
            line: 0,
            current: None,
            fed: Arc::new(AtomicU64::new(0)),
            changed: Arc::new(AtomicU64::new(NONE)),
            waited: 0,
            ending: Vec::new(),
        };
        lines.current = Some(lines.begin().map_err(sys_error)?);
        Ok(Box::new(lines))
    }

    /// A recognition for the current line, from no audio and no words. Each has its own count,
    /// so the words a line that ended still reports do not reach the next one's.
    fn begin(&mut self) -> Result<Box<dyn Recognition>, desk_sys::Error> {
        self.fed = Arc::new(AtomicU64::new(0));
        self.changed = Arc::new(AtomicU64::new(NONE));
        let heard = self.heard.clone();
        let line = self.line;
        let (fed, changed) = (Arc::clone(&self.fed), Arc::clone(&self.changed));
        let on_words = Box::new(move |text: String| {
            changed.store(fed.load(Ordering::SeqCst), Ordering::SeqCst);
            heard.publish_line(text, false, Some(line));
        });
        self.speech
            .start_punctuated(self.lang, self.sample_rate, on_words)
    }

    /// End the line now and start the next; a line with no words starts again as it was.
    fn next(&mut self) {
        let ended = self.current.take();
        if self.changed.load(Ordering::SeqCst) != NONE
            && let Some(ended) = ended
        {
            let heard = self.heard.clone();
            let line = self.line;
            let saying = std::thread::Builder::new()
                .name("desk-line".to_owned())
                .spawn(move || heard.publish_line(ended.finish(), true, Some(line)));
            self.ending.retain(|thread| !thread.is_finished());
            // Without a thread the line's recognition is dropped, and its last words so far stand.
            if let Ok(thread) = saying {
                self.ending.push(thread);
            }
            self.line += 1;
        }
        self.restart();
    }

    fn restart(&mut self) {
        self.waited = 0;
        self.current = self.begin().ok();
    }

    fn ms(&self, samples: usize) -> u64 {
        let samples = u64::try_from(samples).unwrap_or(u64::MAX);
        samples.saturating_mul(1000) / u64::from(self.sample_rate.max(1))
    }
}

impl Recognition for Lines {
    fn feed(&mut self, samples: &[i16]) {
        let ms = self.ms(samples.len());
        let Some(current) = self.current.as_mut() else {
            self.waited += ms;
            if self.waited >= RETRY_MS {
                self.restart();
            }
            return;
        };
        current.feed(samples);
        let fed = self.fed.fetch_add(ms, Ordering::SeqCst) + ms;
        let changed = self.changed.load(Ordering::SeqCst);
        let paused = changed != NONE && fed.saturating_sub(changed) >= PAUSE_MS;
        if paused || fed >= LONGEST_MS {
            self.next();
        }
    }

    fn finish(mut self: Box<Self>) -> String {
        for thread in self.ending.drain(..) {
            let _ = thread.join();
        }
        let words = self.changed.load(Ordering::SeqCst) != NONE;
        let Some(last) = self.current.take() else {
            return String::new();
        };
        let text = last.finish();
        if words {
            self.heard.publish_line(text.clone(), true, Some(self.line));
        }
        text
    }
}
