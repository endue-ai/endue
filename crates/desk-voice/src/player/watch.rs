//! What a voice process prints, watched on a thread of its own: `playing`, `done` and the pieces
//! of a piped line from the local helper (ADR 0759), and its end, which finishes the line.
use super::{Kit, Player, State};
use crate::{held, piped};
use std::{
    io::{BufRead, BufReader},
    process::ChildStdout,
    sync::{Mutex, Weak},
    thread,
    time::Duration,
};

/// The warm helper was used: unless it is used again within `idle`, its process ends then.
pub(super) fn rest(s: &mut State, state: Weak<Mutex<State>>, idle: Duration) {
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

pub(super) fn watch(
    state: Weak<Mutex<State>>,
    kit: Kit,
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
        // A piece of a piped line, as the local helper made it.
        if let Some(data) = piped::piece(&line).filter(|_| local) {
            if let (Some(r), Some(pcm)) = (s.request.as_mut().filter(|r| r.pipe), &kit.pcm) {
                r.audible = true;
                pcm(&r.id, data, piped::HELPER_RATE);
            }
            continue;
        }
        match line.as_str() {
            "playing" if local => {
                if let Some(r) = s.request.as_mut() {
                    r.audible = true;
                }
            }
            "done" if local => {
                if let Some(r) = s.request.take() {
                    (kit.end)(r.id, true);
                }
                rest(&mut s, Weak::clone(&state), kit.idle);
            }
            _ => {}
        }
    }
    let Some(shared) = state.upgrade() else {
        return;
    };
    let player = Player { kit, state: shared };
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
        let ok = match (r.wav.as_deref(), &player.kit.pcm) {
            // A piped line the system's voice rendered goes to the desk now, or the line failed.
            (Some(wav), Some(pcm)) => success && piped::send_rendered(wav, &r.id, pcm.as_ref()),
            _ => r.audible || (!local && success),
        };
        (player.kit.end)(r.id, ok);
    }
}
