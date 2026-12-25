//! What the chat asks of the desk.

use desk_bridge::MessengerLineData;

/// One entry of the permission log: that something came, never what it said.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Logged {
    pub allowed: bool,
    /// What came or was tried, in a word: `line`, `choice`, `pair`, `chat`.
    pub target: &'static str,
    /// Why it was refused.
    pub reason: Option<&'static str>,
}

/// The desk as the chat sees it.
pub trait Desk: Send + Sync {
    /// What the person sent, for the runtime.
    fn line(&self, line: MessengerLineData);
    /// The chat changed; `paired` when the person's chat was paired just now.
    fn changed(&self, paired: bool);
    fn log(&self, entry: Logged);
}
