//! What the phone page needs of the desk, so the server is tested without a brain: say a line to
//! Eris as the person, stop her turn, what waits on the person, the desk's language, the
//! permission log, the runtime told of a change, a phone's line offered to the runtime first, and the
//! events of turns and of what waits.
//! [`crate::CoreDesk`] answers it from the core.

use std::sync::mpsc::Receiver;

use serde::Serialize;

/// One thing that waits on the person, as the page lists it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Waiting {
    /// `prompt:<promptId>`, `approval:<approvalId>` or `held:<heldId>`.
    pub id: String,
    /// `prompt` (an app asks for a permission), `approval` (an agent's call that cannot be taken
    /// back) or `held` (a routine's call held while the person was away).
    pub kind: &'static str,
    /// Who asks: the app, the agent or the routine.
    pub who: String,
    /// What it is about to do: the permission, the action or the command's title.
    pub what: String,
    /// What it touches, when it says.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
}

/// A step of one of Eris's turns, as the page shows it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TurnStep {
    pub turn: String,
    /// The brain.turn kind: `started`, `delta`, `completed`, `error`, `offline`, `online`, `tool`,
    /// `tool-result`, `waiting` and the others it may grow.
    pub kind: String,
    /// The text it carries: more of her answer, a sentence to show, a step's title.
    pub text: Option<String>,
}

/// What the desk tells the page's server.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum DeskEvent {
    /// A step of a turn: the server keeps those of the turns its phones started.
    Turn(TurnStep),
    /// What waits on the person may have changed.
    Waiting,
}

/// One entry for the permission log.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Logged {
    /// `phone:<deviceId>`, or `phone` when no paired phone is named.
    pub caller: String,
    /// `<METHOD> <path>`, short and in plain characters.
    pub target: String,
    pub allowed: bool,
    /// Why it was refused: `not-local`, `host`, `unpaired`, `sealed`, `replayed`, `clock`,
    /// `malformed`, `too-large`, `not-found`, `busy`; or `many`, on the last entry an hour has for
    /// requests that no paired phone sealed.
    pub reason: Option<&'static str>,
}

/// The desk, as the phone page reaches it.
pub trait Desk: Send + Sync {
    /// Say `text` to Eris as the person's own line; the turn's id.
    fn say(&self, text: &str) -> Result<String, String>;
    /// Stop a turn.
    fn stop(&self, turn: &str);
    /// What waits on the person now.
    fn waiting(&self) -> Vec<Waiting>;
    /// The desk's language code (`ko`, `en`, `ja`, `zh`, `fr`, `de`) when the person chose one;
    /// the page follows the phone's own otherwise.
    fn language(&self) -> Option<String>;
    /// Write one entry to the permission log.
    fn log(&self, entry: Logged);
    /// Tell the runtime the page changed; `paired` names a phone that just paired.
    fn changed(&self, paired: Option<String>);
    /// Offer a phone's line to the runtime first, while Eris's questions wait (ADR 0646): its
    /// verdict comes back through the host's `line_taken`.
    fn offer(&self, device: &str, line_id: &str, text: &str);
    /// A new receiver of the desk's events.
    fn subscribe(&self) -> Receiver<DeskEvent>;
}
