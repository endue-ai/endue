//! Reading the room (ADR 0630): from what the computer tells (`desk_sys::attention`), the apps and
//! windows on screen (desk-computer) and the desk's own microphone levels, which signals hold now,
//! and what that means for Eris: may she speak first aloud (`voice`), may her HUD show (`hud`), may
//! her ear stay open for her name (`listen`, ADR 0631).
//! `scene` reads meetings, sharing bars and full-screen windows from the screen; `meter` tells a
//! voice from steady noise; `tracker` counts a signal only once it held for a moment and ends it
//! after a pause; `notes` tells when a moment the person asked her not to speak in comes again
//! (ADR 0632). `core_attention` runs it.

pub(crate) mod meter;
pub(crate) mod notes;
pub(crate) mod scene;
pub(crate) mod tracker;

use desk_bridge::AttentionSignal;

/// Every signal, in the order the state lists them.
pub(crate) const SIGNALS: [AttentionSignal; 9] = [
    AttentionSignal::Meeting,
    AttentionSignal::Sharing,
    AttentionSignal::Presenting,
    AttentionSignal::Speaking,
    AttentionSignal::Typing,
    AttentionSignal::Focus,
    AttentionSignal::Idle,
    AttentionSignal::Away,
    AttentionSignal::Asked,
];

/// The signals that hold her voice.
pub(crate) const HUSH: [AttentionSignal; 8] = [
    AttentionSignal::Meeting,
    AttentionSignal::Sharing,
    AttentionSignal::Presenting,
    AttentionSignal::Speaking,
    AttentionSignal::Typing,
    AttentionSignal::Focus,
    AttentionSignal::Away,
    AttentionSignal::Asked,
];

/// The desk setting (owner `desk`) that switches `signal` on or off.
pub(crate) fn switch_key(signal: AttentionSignal) -> &'static str {
    match signal {
        AttentionSignal::Meeting => "eris.attention.meeting",
        AttentionSignal::Sharing => "eris.attention.sharing",
        AttentionSignal::Presenting => "eris.attention.presenting",
        AttentionSignal::Speaking => "eris.attention.speaking",
        AttentionSignal::Typing => "eris.attention.typing",
        AttentionSignal::Focus => "eris.attention.focus",
        AttentionSignal::Idle => "eris.attention.idle",
        AttentionSignal::Away => "eris.attention.away",
        AttentionSignal::Asked => "eris.attention.asked",
    }
}

/// The desk setting that says what her HUD does while the screen is shared: `nothing` (hidden, the
/// default) or `hud` (it shows).
pub(crate) const WHILE_SHARING: &str = "eris.attention.while-sharing";
/// The desk setting for the away time, in minutes (ADR 0631): from 1 to 60, 5 when unset.
pub(crate) const AWAY_AFTER: &str = "eris.attention.away-after";
pub(crate) const AWAY_MINUTES: u64 = 5;
/// The desk's own do-not-disturb.
pub(crate) const DND: &str = "notify.dnd";
