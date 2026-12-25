//! call.* (ADR 0966): the telephone calls Eris makes for the person, through their iPhone. The core
//! makes none itself: the boot attaches the host that dials, hears how the call stands and carries her
//! voice into it (desk-call) with [`Core::set_calls`], and the core answers the runtime alone from it.
//! The host brings each step of a call through [`Core::call_changed`] and the end of each line of
//! hers through [`Core::call_said`].

use std::sync::{Arc, Mutex};

use desk_bridge::{
    BridgeError, BridgeEvent, CallChangedData, CallChangedEvent, CallCheckParams, CallCheckResult,
    CallEndParams, CallEndResult, CallHushParams, CallHushResult, CallNeed, CallRefused,
    CallSaidData, CallSaidEvent, CallSayParams, CallSayResult, CallStartParams, CallStartResult,
    ErrorCode,
};

use crate::core_audio::piece_of;
use crate::handler::{Answer, Core, error, json};
use crate::sync::lock;

/// The caller the runtime calls as: the only one call.* answers.
const RUNTIME: &str = "desk";

/// Why the host did not do what was asked.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CallsRefusal {
    /// The number is never called.
    Number(CallRefused),
    /// A call is on.
    Busy,
    /// Something a call takes is missing.
    Missing(Vec<CallNeed>),
    /// No such call, or it is over, or nobody answered it yet.
    Unknown,
    /// This computer failed at it.
    Failed(String),
}

/// A number as the host reads it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct CallNumberLook {
    /// As a person reads it, when it is a number at all.
    pub shown: Option<String>,
    /// Another country's.
    pub abroad: bool,
    pub refused: Option<CallRefused>,
}

/// What makes telephone calls.
pub trait CallsHost: Send + Sync {
    /// What a call would take that is missing here.
    fn needs(&self) -> Vec<CallNeed>;
    fn look(&self, number: &str, region: Option<&str>) -> CallNumberLook;
    /// Call `number`; the call's name. How it goes on follows as events.
    fn start(&self, number: &str, region: Option<&str>) -> Result<String, CallsRefusal>;
    /// Say a piece of `line` into `call`: mono samples at `sample_rate`.
    fn say(
        &self,
        call: &str,
        line: &str,
        samples: &[i16],
        sample_rate: u32,
        last: bool,
    ) -> Result<(), CallsRefusal>;
    /// End the line playing in `call`.
    fn hush(&self, call: &str);
    /// Hang up `call`.
    fn end(&self, call: &str);
}

/// The host, once the boot attached it.
#[derive(Default)]
pub(crate) struct Seat {
    host: Mutex<Option<Arc<dyn CallsHost>>>,
}

impl Core {
    /// Serve call.* from `host` (the boot's desk-call service).
    pub fn set_calls(&self, host: Arc<dyn CallsHost>) {
        *lock(&self.calls.host) = Some(host);
    }

    /// Tell the runtime how a call goes on.
    pub fn call_changed(&self, data: CallChangedData) {
        let event = BridgeEvent::CallChanged(CallChangedEvent {
            event: Default::default(),
            data,
        });
        self.events().publish_to(vec![RUNTIME.to_owned()], event);
    }

    /// Tell the runtime that a line of hers in a call ended.
    pub fn call_said(&self, data: CallSaidData) {
        let event = BridgeEvent::CallSaid(CallSaidEvent {
            event: Default::default(),
            data,
        });
        self.events().publish_to(vec![RUNTIME.to_owned()], event);
    }

    fn calls_host(&self, caller: &str) -> Result<Arc<dyn CallsHost>, BridgeError> {
        if caller != RUNTIME {
            let only = "only the desk itself makes telephone calls".to_owned();
            return Err(error(ErrorCode::PermissionDenied, only));
        }
        let host = lock(&self.calls.host).clone();
        host.ok_or_else(|| {
            let why = "this desk makes no telephone calls".to_owned();
            error(ErrorCode::Unsupported, why)
        })
    }

    pub(crate) fn call_check(&self, caller: &str, params: CallCheckParams) -> Answer {
        let host = self.calls_host(caller)?;
        let CallNumberLook {
            shown,
            abroad,
            refused,
        } = match &params.number {
            Some(number) => host.look(number, params.region.as_deref()),
            None => CallNumberLook::default(),
        };
        json(CallCheckResult {
            needs: host.needs(),
            shown,
            abroad: abroad.then_some(true),
            refused,
        })
    }

    pub(crate) fn call_start(&self, caller: &str, params: CallStartParams) -> Answer {
        let host = self.calls_host(caller)?;
        let call = host.start(&params.number, params.region.as_deref());
        json(CallStartResult {
            call: call.map_err(refused)?,
        })
    }

    pub(crate) fn call_say(&self, caller: &str, params: CallSayParams) -> Answer {
        let host = self.calls_host(caller)?;
        let (samples, rate) = piece_of(&params.pcm, params.sample_rate)?;
        host.say(&params.call, &params.line, &samples, rate, params.last)
            .map_err(refused)?;
        json(CallSayResult {})
    }

    pub(crate) fn call_hush(&self, caller: &str, params: CallHushParams) -> Answer {
        self.calls_host(caller)?.hush(&params.call);
        json(CallHushResult {})
    }

    pub(crate) fn call_end(&self, caller: &str, params: CallEndParams) -> Answer {
        self.calls_host(caller)?.end(&params.call);
        json(CallEndResult {})
    }
}

fn refused(why: CallsRefusal) -> BridgeError {
    use CallsRefusal as R;
    let (code, said) = match why {
        R::Number(why) => {
            let why = match why {
                CallRefused::Malformed => "this is no telephone number",
                CallRefused::Emergency => "Eris never calls an emergency number",
                CallRefused::Short => "Eris calls no service's short number",
                CallRefused::Premium => "Eris calls no number that charges for the call itself",
            };
            (ErrorCode::InvalidValue, why.to_owned())
        }
        R::Busy => (ErrorCode::AlreadyExists, "a call is on".to_owned()),
        R::Missing(needs) => {
            let needs: Vec<&str> = needs.iter().map(word).collect();
            let why = format!("a call cannot be made here yet: {}", needs.join(", "));
            (ErrorCode::Unsupported, why)
        }
        R::Unknown => (ErrorCode::NotFound, "no such call is on".to_owned()),
        R::Failed(why) => (ErrorCode::IoError, why),
    };
    error(code, said)
}

/// What is missing, as the spec names it.
fn word(need: &CallNeed) -> &'static str {
    match need {
        CallNeed::Unsupported => "unsupported",
        CallNeed::Phone => "phone",
        CallNeed::Accessibility => "accessibility",
        CallNeed::Screen => "screen",
        CallNeed::Voice => "voice",
    }
}
