//! attention.note, attention.notes and attention.forget (ADR 0632): timing notes. When the person
//! says she should not have spoken first then, the runtime names the moment she spoke at; the core
//! keeps the app that was in front and the signals that held then (from the last two minutes of
//! moments, `attention::notes`), newest first and at most 200, in its own store under the desk's
//! namespace, on this computer. Each reading hands the notes to the tracker, which holds her as
//! `asked` while a noted moment is here again. Only the runtime calls them.

use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use desk_bridge::{
    AttentionForgetParams, AttentionForgetResult, AttentionNote, AttentionNoteParams,
    AttentionNoteResult, AttentionNotesParams, AttentionNotesResult, ErrorCode,
};

use crate::attention::notes::{Moment, Moments};
use crate::handler::{Answer, Core, error, json};
use crate::time::{parse_rfc3339, rfc3339_millis};

use super::RUNTIME;

/// Where the notes are kept, in the desk's namespace of the core's store.
const KEY: &str = "eris.attention.notes";
/// How many notes are kept; the oldest go first.
const MOST: usize = 200;

/// The notes, read from the store once, and the moments a new note can name.
#[derive(Debug, Default)]
pub(crate) struct Notes {
    kept: Mutex<Option<Vec<AttentionNote>>>,
    moments: Mutex<Moments>,
}

impl Notes {
    /// Take the moment read at `now`.
    pub(crate) fn moment(&self, now: SystemTime, moment: Moment) {
        lock(&self.moments).take(now, moment);
    }
}

impl Core {
    /// The noted moments, for a reading.
    pub(crate) fn noted(&self) -> Vec<Moment> {
        let kept = self.kept_notes();
        let notes = kept.as_deref().unwrap_or_default();
        (notes.iter())
            .map(|note| Moment {
                app: note.app.clone(),
                signals: note.signals.clone(),
            })
            .collect()
    }

    pub(crate) fn attention_note(&self, caller: &str, params: AttentionNoteParams) -> Answer {
        refuse_others(caller)?;
        let said = parse_rfc3339(&params.said_at)
            .and_then(|secs| u64::try_from(secs).ok())
            .map(|secs| UNIX_EPOCH + Duration::from_secs(secs))
            .ok_or_else(|| {
                let why = format!("saidAt is not a time: {}", params.said_at);
                error(ErrorCode::InvalidParams, why)
            })?;
        // A desk that never read the room reads it now, so the note has a moment.
        drop(self.attention());
        let moment = lock(&self.attention.notes.moments).at(said).cloned();
        let moment = moment.unwrap_or(Moment {
            app: None,
            signals: Vec::new(),
        });
        let note = AttentionNote {
            at: rfc3339_millis(self.clock.now()),
            said_at: params.said_at,
            signals: moment.signals,
            app: moment.app,
            line: params.line,
        };
        let mut kept = self.kept_notes();
        let notes = kept.get_or_insert_with(Vec::new);
        notes.insert(0, note.clone());
        notes.truncate(MOST);
        self.keep_notes(notes)?;
        json(AttentionNoteResult { note })
    }

    pub(crate) fn attention_notes(&self, caller: &str, _params: AttentionNotesParams) -> Answer {
        refuse_others(caller)?;
        let notes = self.kept_notes().clone().unwrap_or_default();
        json(AttentionNotesResult { notes })
    }

    pub(crate) fn attention_forget(&self, caller: &str, _params: AttentionForgetParams) -> Answer {
        refuse_others(caller)?;
        let mut kept = self.kept_notes();
        let gone = kept.replace(Vec::new()).map_or(0, |notes| notes.len());
        self.keep_notes(&[])?;
        json(AttentionForgetResult {
            forgotten: u64::try_from(gone).unwrap_or(u64::MAX),
        })
    }

    /// The notes, read from the store the first time.
    fn kept_notes(&self) -> MutexGuard<'_, Option<Vec<AttentionNote>>> {
        let mut kept = lock(&self.attention.notes.kept);
        if kept.is_none() {
            let stored = self.stored(RUNTIME, KEY);
            let notes: Vec<AttentionNote> = stored
                .and_then(|value| serde_json::from_value(value).ok())
                .unwrap_or_default();
            *kept = Some(notes);
        }
        kept
    }

    fn keep_notes(&self, notes: &[AttentionNote]) -> Result<(), desk_bridge::BridgeError> {
        let value = serde_json::to_value(notes)
            .map_err(|e| error(ErrorCode::Internal, format!("the notes: {e}")))?;
        self.store_put(RUNTIME, KEY, value)
            .map_err(|message| error(ErrorCode::IoError, message))
    }
}

fn refuse_others(caller: &str) -> Result<(), desk_bridge::BridgeError> {
    if caller == RUNTIME {
        return Ok(());
    }
    let only = "only the desk itself keeps timing notes";
    Err(error(ErrorCode::Forbidden, only.to_owned()))
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}
