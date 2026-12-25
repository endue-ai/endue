//! Where the pointer is as the person begins a line heard by an echo capture (ADR 0617, ADR 0877).
//! A plain capture of the runtime marks it as it opens. An echo capture may open while she speaks:
//! her turn ear as she ends a line, a cut-in ear as she begins one (ADR 0610). So an echo capture
//! marks at the first words it hears while no line of hers plays; words over her voice may be what
//! is left of her own. Without the desk's own output, no line of hers plays through it.

use std::sync::{Arc, Mutex};

use super::lock;
use super::voice::Voice;

pub(super) struct FirstWords {
    voice: Option<Arc<Voice>>,
    mark: Box<dyn Fn() + Send + Sync>,
    /// The first words came: nothing more is marked.
    done: Mutex<bool>,
}

impl FirstWords {
    pub(super) fn new(voice: Option<Arc<Voice>>, mark: Box<dyn Fn() + Send + Sync>) -> Self {
        Self {
            voice,
            mark,
            done: Mutex::new(false),
        }
    }

    /// The capture's words so far.
    pub(super) fn heard(&self, text: &str) {
        let mut done = lock(&self.done);
        let hers = self
            .voice
            .as_ref()
            .is_some_and(|v| v.speaker.playing().is_some());
        if *done || text.trim().is_empty() || hers {
            return;
        }
        *done = true;
        drop(done);
        (self.mark)();
    }
}
