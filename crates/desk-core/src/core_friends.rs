//! friends.* (ADR 0963): the Erises of the person's friends. The core keeps none of it: the boot
//! attaches the host that knows them and carries the messages over endue AI's relay (desk-friends)
//! with [`Core::set_friends`], and the core answers the runtime alone from it. The host brings what a
//! friend's Eris wrote through [`Core::friends_message`], what came of a message sent through
//! [`Core::friends_answered`], and each change of who is known through [`Core::friends_changed`].

use std::sync::{Arc, Mutex};

use desk_bridge::{
    BridgeError, BridgeEvent, ErrorCode, Friend, FriendMessage, FriendsAddParams, FriendsAddResult,
    FriendsAnswerParams, FriendsAnswerResult, FriendsAnsweredData, FriendsAnsweredEvent,
    FriendsChangedData, FriendsChangedEvent, FriendsMessageData, FriendsMessageEvent,
    FriendsRemoveParams, FriendsRemoveResult, FriendsReplyParams, FriendsReplyResult,
    FriendsSendParams, FriendsSendResult, FriendsStatus, FriendsStatusParams, FriendsStatusResult,
    FriendsTurnOffParams, FriendsTurnOffResult, FriendsTurnOnParams, FriendsTurnOnResult,
    FriendsUpdateParams, FriendsUpdateResult,
};

use crate::handler::{Answer, Core, error, json};
use crate::sync::lock;

/// The caller the runtime calls as: the only one friends.* answer.
const RUNTIME: &str = "desk";

/// Why the host did not do what was asked.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FriendsRefusal {
    /// No endue ID is signed in on this desk.
    SignedOut,
    /// The handle is another's, or another computer of the person's uses it now.
    Taken,
    /// It cannot be a handle, or is this Eris's own.
    Handle,
    /// Nobody has the handle.
    Nobody,
    /// It is not turned on, or the friend or the message is not known.
    Unknown,
    /// endue AI does not let this account use its relay.
    Refused,
    /// endue AI was not reached.
    Offline,
    /// No keychain keeps the token.
    NoKeychain,
}

/// What an incoming message is answered with.
#[derive(Debug, Clone, PartialEq)]
pub enum FriendsReply {
    Message(FriendMessage),
    /// The person is being asked: the answer comes later.
    Waiting,
    /// It is not taken.
    No,
}

/// What knows the person's friends and carries the messages.
pub trait FriendsHost: Send + Sync {
    fn status(&self) -> FriendsStatus;
    /// Begin, as `name`, with `handle` the first time.
    fn turn_on(&self, name: &str, handle: Option<&str>) -> Result<FriendsStatus, FriendsRefusal>;
    /// Stop; with `forget` nothing of it stays on this computer.
    fn turn_off(&self, forget: bool) -> FriendsStatus;
    /// Ask the Eris with `handle` to know this one.
    fn add(&self, handle: &str) -> Result<FriendsStatus, FriendsRefusal>;
    /// Accept or turn away the one who waits as `id`.
    fn answer(&self, id: &str, accept: bool) -> Result<FriendsStatus, FriendsRefusal>;
    /// Tell the friend `id` the person's free times, or nothing.
    fn free_times(&self, id: &str, told: bool) -> Result<FriendsStatus, FriendsRefusal>;
    fn remove(&self, id: &str) -> Result<FriendsStatus, FriendsRefusal>;
    /// Send the friend `to` a message; its number. What comes of it follows as an event.
    fn send(
        &self,
        to: &str,
        message: &FriendMessage,
        until: Option<&str>,
    ) -> Result<String, FriendsRefusal>;
    /// Answer the message `task` of a friend's.
    fn reply(&self, task: &str, reply: &FriendsReply) -> Result<(), FriendsRefusal>;
}

/// The host, once the boot attached it.
#[derive(Default)]
pub(crate) struct Seat {
    host: Mutex<Option<Arc<dyn FriendsHost>>>,
}

impl Core {
    /// Serve friends.* from `host` (the boot's desk-friends service).
    pub fn set_friends(&self, host: Arc<dyn FriendsHost>) {
        *lock(&self.friends.host) = Some(host);
    }

    fn to_the_runtime(&self, event: BridgeEvent) {
        self.events().publish_to(vec![RUNTIME.to_owned()], event);
    }

    /// Tell the runtime that who is known changed; `known` is the friend who is just now.
    pub fn friends_changed(&self, known: Option<String>) {
        self.to_the_runtime(BridgeEvent::FriendsChanged(FriendsChangedEvent {
            event: Default::default(),
            data: FriendsChangedData { known },
        }));
    }

    /// What `from`'s Eris wrote, as `task` to answer.
    pub fn friends_message(&self, task: String, from: Friend, message: FriendMessage) {
        self.to_the_runtime(BridgeEvent::FriendsMessage(FriendsMessageEvent {
            event: Default::default(),
            data: FriendsMessageData {
                task,
                from,
                message,
            },
        }));
    }

    /// What came of a message sent.
    pub fn friends_answered(&self, answered: FriendsAnsweredData) {
        self.to_the_runtime(BridgeEvent::FriendsAnswered(FriendsAnsweredEvent {
            event: Default::default(),
            data: answered,
        }));
    }

    fn friends_host(&self, caller: &str) -> Result<Arc<dyn FriendsHost>, BridgeError> {
        if caller != RUNTIME {
            let only = "only the desk itself reaches the person's friends".to_owned();
            return Err(error(ErrorCode::PermissionDenied, only));
        }
        let host = lock(&self.friends.host).clone();
        host.ok_or_else(|| {
            let why = "this desk cannot reach friends' Erises".to_owned();
            error(ErrorCode::Unsupported, why)
        })
    }

    pub(crate) fn friends_status(&self, caller: &str, _: FriendsStatusParams) -> Answer {
        let status = self.friends_host(caller)?.status();
        json(FriendsStatusResult { status })
    }

    pub(crate) fn friends_turn_on(&self, caller: &str, params: FriendsTurnOnParams) -> Answer {
        let host = self.friends_host(caller)?;
        let status = host.turn_on(&params.name, params.handle.as_deref());
        json(FriendsTurnOnResult {
            status: status.map_err(refused)?,
        })
    }

    pub(crate) fn friends_turn_off(&self, caller: &str, params: FriendsTurnOffParams) -> Answer {
        let host = self.friends_host(caller)?;
        let status = host.turn_off(params.forget.unwrap_or(false));
        json(FriendsTurnOffResult { status })
    }

    pub(crate) fn friends_add(&self, caller: &str, params: FriendsAddParams) -> Answer {
        let host = self.friends_host(caller)?;
        let status = host.add(&params.handle).map_err(refused)?;
        json(FriendsAddResult { status })
    }

    pub(crate) fn friends_answer(&self, caller: &str, params: FriendsAnswerParams) -> Answer {
        let host = self.friends_host(caller)?;
        let status = host.answer(&params.id, params.accept).map_err(refused)?;
        json(FriendsAnswerResult { status })
    }

    pub(crate) fn friends_update(&self, caller: &str, params: FriendsUpdateParams) -> Answer {
        let host = self.friends_host(caller)?;
        let status = match params.free_times {
            Some(told) => host.free_times(&params.id, told).map_err(refused)?,
            None => host.status(),
        };
        json(FriendsUpdateResult { status })
    }

    pub(crate) fn friends_remove(&self, caller: &str, params: FriendsRemoveParams) -> Answer {
        let host = self.friends_host(caller)?;
        let status = host.remove(&params.id).map_err(refused)?;
        json(FriendsRemoveResult { status })
    }

    pub(crate) fn friends_send(&self, caller: &str, params: FriendsSendParams) -> Answer {
        let host = self.friends_host(caller)?;
        let task = host.send(&params.to, &params.message, params.until.as_deref());
        json(FriendsSendResult {
            task: task.map_err(refused)?,
        })
    }

    pub(crate) fn friends_reply(&self, caller: &str, params: FriendsReplyParams) -> Answer {
        let host = self.friends_host(caller)?;
        let reply = match (params.message, params.waiting) {
            (Some(message), _) => FriendsReply::Message(message),
            (None, Some(true)) => FriendsReply::Waiting,
            (None, _) => FriendsReply::No,
        };
        host.reply(&params.task, &reply).map_err(refused)?;
        json(FriendsReplyResult {})
    }
}

fn refused(why: FriendsRefusal) -> BridgeError {
    use FriendsRefusal as R;
    let (code, said) = match why {
        R::SignedOut => (ErrorCode::SignedOut, "sign in with endue ID first"),
        R::Taken => (ErrorCode::AlreadyExists, "this handle is taken"),
        R::Handle => (
            ErrorCode::InvalidValue,
            "a handle is 1 to 32 letters, digits and hyphens, and a friend's is not your own",
        ),
        R::Nobody => (ErrorCode::NotFound, "nobody has this handle"),
        R::Unknown => (ErrorCode::InvalidValue, "no such friend or message"),
        R::Refused => (
            ErrorCode::PermissionDenied,
            "endue AI does not let this account use its relay",
        ),
        R::Offline => (ErrorCode::Offline, "endue AI was not reached"),
        R::NoKeychain => (
            ErrorCode::Unsupported,
            "this computer has no keychain to keep the token in",
        ),
    };
    error(code, said.to_owned())
}
