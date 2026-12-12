//! phone.* (ADR 0645): the page a paired phone opens on the local network to talk and type to Eris.
//! The core keeps none of it: the boot attaches the host that serves the page (desk-phone) with
//! [`Core::set_phone`], and the core answers the runtime alone from it, as routines.* do. The host
//! tells the runtime of each change through [`Core::phone_changed`].

use std::sync::{Arc, Mutex};

use desk_bridge::{
    BridgeError, BridgeEvent, ErrorCode, PhoneChangedData, PhoneChangedEvent, PhonePairParams,
    PhonePairResult, PhonePairing, PhoneSetEnabledParams, PhoneSetEnabledResult, PhoneStatus,
    PhoneStatusParams, PhoneStatusResult, PhoneUnpairParams, PhoneUnpairResult,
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
}
