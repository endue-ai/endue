//! What the friends' host asks of the desk.

use desk_bridge::{Friend, FriendMessage, FriendsAnsweredData};

/// One entry of the permission log: that something came or was tried, never what it said.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Logged {
    pub allowed: bool,
    /// What came or was tried, in a word: `message`, `request`, `accept`, `remove`.
    pub target: &'static str,
    /// Whose Eris, by its handle.
    pub who: String,
    /// Why it was refused.
    pub reason: Option<&'static str>,
}

/// The desk as the host sees it.
pub trait Desk: Send + Sync {
    /// Who is known changed; `known` is the friend who is just now.
    fn changed(&self, known: Option<String>);
    /// What `from`'s Eris wrote, for the runtime to answer as `task`.
    fn message(&self, task: String, from: Friend, message: FriendMessage);
    /// What came of a message sent.
    fn answered(&self, answered: FriendsAnsweredData);
    fn log(&self, entry: Logged);
}
