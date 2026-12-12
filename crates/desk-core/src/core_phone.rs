//! phone.* (ADR 0645): the page a paired phone opens on the local network to talk and type to Eris.
//! The core keeps none of it: the boot attaches the host that serves the page (desk-phone) with
//! [`Core::set_phone`], and the core answers the runtime alone from it, as routines.* do. The host
//! tells the runtime of each change through [`Core::phone_changed`]. The runtime's questions, its
//! lines while the person is away and its verdicts on a phone's lines go to the host, and a phone's
//! line goes to the runtime through [`Core::phone_line`] (ADR 0646).

use std::sync::{Arc, Mutex};

use desk_bridge::{
    BridgeError, BridgeEvent, ErrorCode, PhoneAsk, PhoneAsksParams, PhoneAsksResult,
    PhoneChangedData, PhoneChangedEvent, PhoneLineData, PhoneLineEvent, PhoneLineTakenParams,
    PhoneLineTakenResult, PhonePairParams, PhonePairResult, PhonePairing, PhoneSetEnabledParams,
    PhoneSetEnabledResult, PhoneStatus, PhoneStatusParams, PhoneStatusResult, PhoneTellKind,
    PhoneTellParams, PhoneTellResult, PhoneUnpairParams, PhoneUnpairResult,
};

use crate::handler::{Answer, Core, error, json};
use crate::sync::lock;

/// The caller the runtime calls as: the only one phone.* answer.
const RUNTIME: &str = "desk";

/// Why a pairing could not begin.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PhoneRefusal {
    /// The page is off or failed to listen: a phone could not reach it.
    NotListening,
    /// Eight phones are paired already.
    Full,
}

/// What serves the phone page: its state, the switch, pairing and removing phones.
pub trait PhoneHost: Send + Sync {
    /// How the page stands now.
    fn status(&self) -> PhoneStatus;
    /// Switch it on (listen on the local network) or off; the state it is left in.
    fn set_enabled(&self, enabled: bool) -> PhoneStatus;
    /// Begin a pairing, replacing one that waits.
    fn pair(&self) -> Result<PhonePairing, PhoneRefusal>;
    /// Remove a paired phone or end the pairing with this id; `None` for any other id.
    fn unpair(&self, device_id: &str) -> Option<PhoneStatus>;
    /// Show these questions on every open page and every page that opens; how many show them now.
    fn asks(&self, _items: Vec<PhoneAsk>) -> u64 {
        0
    }
    /// Her line to every open page now; how many it reached.
    fn tell(&self, _text: &str, _kind: PhoneTellKind) -> u64 {
        0
    }
    /// The runtime's verdict on the phone's line `line_id`; false when no such line waits.
    fn line_taken(&self, _line_id: &str, _taken: bool, _reply: Option<String>) -> bool {
        false
    }
}

/// The host, once the boot attached it.
#[derive(Default)]
pub(crate) struct Seat {
    host: Mutex<Option<Arc<dyn PhoneHost>>>,
}

impl Core {
    /// Serve phone.* from `host` (the boot's desk-phone service).
    pub fn set_phone(&self, host: Arc<dyn PhoneHost>) {
        *lock(&self.phone.host) = Some(host);
    }

    /// Tell the runtime the page changed; `paired` names a phone that just paired.
    pub fn phone_changed(&self, paired: Option<String>) {
        self.events().publish_to(
            vec![RUNTIME.to_owned()],
            BridgeEvent::PhoneChanged(PhoneChangedEvent {
                event: Default::default(),
                data: PhoneChangedData { paired },
            }),
        );
    }

    /// A phone's line, offered to the runtime while questions wait: it answers with phone.lineTaken.
    pub fn phone_line(&self, device_id: &str, line_id: &str, text: &str) {
        self.events().publish_to(
            vec![RUNTIME.to_owned()],
            BridgeEvent::PhoneLine(PhoneLineEvent {
                event: Default::default(),
                data: PhoneLineData {
                    device_id: device_id.to_owned(),
                    line_id: line_id.to_owned(),
                    text: text.to_owned(),
                },
            }),
        );
    }

    fn phone_host(&self, caller: &str) -> Result<Arc<dyn PhoneHost>, BridgeError> {
        if caller != RUNTIME {
            let only = "only the desk itself manages the phone page".to_owned();
            return Err(error(ErrorCode::PermissionDenied, only));
        }
        let host = lock(&self.phone.host).clone();
        host.ok_or_else(|| {
            let why = "this desk cannot serve the phone page".to_owned();
            error(ErrorCode::Unsupported, why)
        })
    }

    pub(crate) fn phone_status(&self, caller: &str, _: PhoneStatusParams) -> Answer {
        let status = self.phone_host(caller)?.status();
        json(PhoneStatusResult { status })
    }

    pub(crate) fn phone_set_enabled(&self, caller: &str, params: PhoneSetEnabledParams) -> Answer {
        let status = self.phone_host(caller)?.set_enabled(params.enabled);
        json(PhoneSetEnabledResult { status })
    }

    pub(crate) fn phone_pair(&self, caller: &str, _: PhonePairParams) -> Answer {
        let pairing = self
            .phone_host(caller)?
            .pair()
            .map_err(|refused| match refused {
                PhoneRefusal::NotListening => error(
                    ErrorCode::InvalidValue,
                    "switch the phone page on before pairing a phone".to_owned(),
                ),
                PhoneRefusal::Full => error(
                    ErrorCode::AlreadyExists,
                    "eight phones are paired: remove one first".to_owned(),
                ),
            })?;
        json(PhonePairResult { pairing })
    }

    pub(crate) fn phone_unpair(&self, caller: &str, params: PhoneUnpairParams) -> Answer {
        let host = self.phone_host(caller)?;
        let status = host.unpair(&params.device_id).ok_or_else(|| {
            let why = format!("no phone or pairing {}", params.device_id);
            error(ErrorCode::NotFound, why)
        })?;
        json(PhoneUnpairResult { status })
    }

    pub(crate) fn phone_asks(&self, caller: &str, params: PhoneAsksParams) -> Answer {
        let open = self.phone_host(caller)?.asks(params.items);
        json(PhoneAsksResult { open })
    }

    pub(crate) fn phone_tell(&self, caller: &str, params: PhoneTellParams) -> Answer {
        let delivered = self.phone_host(caller)?.tell(&params.text, params.kind);
        json(PhoneTellResult { delivered })
    }

    pub(crate) fn phone_line_taken(&self, caller: &str, params: PhoneLineTakenParams) -> Answer {
        let host = self.phone_host(caller)?;
        if !host.line_taken(&params.line_id, params.taken, params.reply) {
            let why = format!("no phone line {} waits", params.line_id);
            return Err(error(ErrorCode::NotFound, why));
        }
        json(PhoneLineTakenResult {})
    }
}
