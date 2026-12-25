//! system.access and system.accessOpen (#1317, ADR 0643): what this computer lets the desk use for
//! each assistant feature, and the page of the system's settings where the person changes it. Each
//! state is read from the source the core already holds (desk-sys's microphone, speech recogniser,
//! camera tracker, calendar and contacts; desk-computer's Accessibility and Screen Recording), and
//! reading never asks the system: the feature's own first use does. A need without its source is
//! `unsupported`. Opening a need the system never asked about asks for it instead, with the
//! system's own prompt (ADR 0644). Automation (Apple Events to Mail, Notes, Safari and other apps)
//! is read from the desk's app scripts (ADR 0765), `unknown` while those apps are closed; the shell
//! owns notifications, so they answer `unknown`, with their page. Reminders follows
//! Calendar's access, which desk-sys asks for both. Only the desk (its runtime) calls either. A page
//! that opened goes to the shell's guide too (`set_settings_guide`, ADR 0827), which docks the desk's
//! icon under the system's window for the person to drag into its list.

use std::sync::{Arc, Mutex};

use desk_bridge::{
    ErrorCode, SystemAccessNeed, SystemAccessOpenParams, SystemAccessOpenResult,
    SystemAccessParams, SystemAccessResult, SystemAccessState, SystemNeed,
};
use desk_sys::audio::Authorization;
use desk_sys::system::{Pane, Privacy};
use desk_sys::{calendar, contacts};

use crate::handler::{Answer, Core, error, json, sys_error};

/// The runtime: the only caller.
const DESK: &str = "desk";

/// What the shell shows beside a page of the system's settings that system.accessOpen opened (ADR
/// 0827): on macOS, the desk's icon to drag into the page's list, and what to turn on there.
pub trait SettingsGuide: Send + Sync {
    /// The page of `need` opened in front of the person. Returns at once: the shell shows it on
    /// its own thread.
    fn opened(&self, need: SystemNeed);
}

/// The shell's guide, once it has one.
#[derive(Default)]
pub(crate) struct GuideHost(Mutex<Option<Arc<dyn SettingsGuide>>>);

/// Every need, in the order the desk lists them.
const NEEDS: [SystemNeed; 10] = [
    SystemNeed::Microphone,
    SystemNeed::Speech,
    SystemNeed::Accessibility,
    SystemNeed::ScreenRecording,
    SystemNeed::Camera,
    SystemNeed::Calendar,
    SystemNeed::Reminders,
    SystemNeed::Contacts,
    SystemNeed::Automation,
    SystemNeed::Notifications,
];

fn desk_only(caller: &str) -> Result<(), desk_bridge::BridgeError> {
    if caller == DESK {
        return Ok(());
    }
    let why = "only the desk reads and opens what this computer lets it use".to_owned();
    Err(error(ErrorCode::PermissionDenied, why))
}

impl Core {
    /// Hand each page system.accessOpen opens to `guide` from now on (`None`: to nobody).
    pub fn set_settings_guide(&self, guide: Option<Arc<dyn SettingsGuide>>) {
        *self
            .settings_guide
            .0
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = guide;
    }

    pub(crate) fn system_access(&self, caller: &str, _params: SystemAccessParams) -> Answer {
        desk_only(caller)?;
        let needs = NEEDS.map(|need| SystemAccessNeed {
            need,
            state: self.access_of(need),
        });
        json(SystemAccessResult {
            needs: needs.to_vec(),
        })
    }

    pub(crate) fn system_access_open(
        &self,
        caller: &str,
        params: SystemAccessOpenParams,
    ) -> Answer {
        desk_only(caller)?;
        match self.access_of(params.need) {
            SystemAccessState::Unsupported => {
                return json(SystemAccessOpenResult {
                    opened: false,
                    asked: None,
                });
            }
            // The system lists an app on its page only once the app has asked (ADR 0644).
            SystemAccessState::NotAsked if self.ask_for(params.need)? => {
                return json(SystemAccessOpenResult {
                    opened: true,
                    asked: Some(true),
                });
            }
            _ => {}
        }
        let opened = match self
            .system()
            .open_pane(Pane::Privacy(privacy_of(params.need)))
        {
            Ok(()) => {
                let guide = (self.settings_guide.0.lock())
                    .unwrap_or_else(|e| e.into_inner())
                    .clone();
                if let Some(guide) = guide {
                    guide.opened(params.need);
                }
                true
            }
            Err(e) if e.code == ErrorCode::Unsupported => false,
            Err(e) => return Err(sys_error(e)),
        };
        json(SystemAccessOpenResult {
            opened,
            asked: None,
        })
    }

    /// Ask the source of `need` for it, with the system's own prompt: whether one was asked.
    fn ask_for(&self, need: SystemNeed) -> Result<bool, desk_bridge::BridgeError> {
        let asked = match need {
            SystemNeed::Microphone => self.ask_hearing(false),
            SystemNeed::Speech => self.ask_hearing(true),
            SystemNeed::Camera => self.ask_camera(),
            SystemNeed::Calendar | SystemNeed::Reminders => self
                .calendar
                .as_ref()
                .map(|source| source.request_access().map(drop)),
            SystemNeed::Contacts => self
                .contacts
                .as_ref()
                .map(|source| source.request_access().map(drop)),
            _ => None,
        };
        asked.transpose().map(|a| a.is_some()).map_err(sys_error)
    }

    /// The state of `need` on this computer, read without asking.
    fn access_of(&self, need: SystemNeed) -> SystemAccessState {
        use SystemAccessState as S;
        match need {
            SystemNeed::Microphone => self.hearing_access().0.map_or(S::Unsupported, of_audio),
            SystemNeed::Speech => self.hearing_access().1.map_or(S::Unsupported, of_audio),
            SystemNeed::Accessibility | SystemNeed::ScreenRecording => {
                let Ok(computer) = self.computer.computer() else {
                    return S::Unsupported;
                };
                let Ok(now) = computer.permissions() else {
                    return S::Unknown;
                };
                let granted = match need {
                    SystemNeed::Accessibility => now.accessibility,
                    _ => now.screen_recording,
                };
                if granted { S::Granted } else { S::Denied }
            }
            SystemNeed::Camera => self.camera_access().map_or(S::Unsupported, of_audio),
            SystemNeed::Calendar | SystemNeed::Reminders => self
                .calendar
                .as_ref()
                .map_or(S::Unsupported, |source| of_calendar(source.authorization())),
            SystemNeed::Contacts => self
                .contacts
                .as_ref()
                .map_or(S::Unsupported, |source| of_contacts(source.authorization())),
            SystemNeed::Automation if cfg!(target_os = "macos") => self.automation_access(),
            SystemNeed::Automation => S::Unsupported,
            SystemNeed::Notifications => S::Unknown,
        }
    }
}

fn privacy_of(need: SystemNeed) -> Privacy {
    match need {
        SystemNeed::Microphone => Privacy::Microphone,
        SystemNeed::Speech => Privacy::Speech,
        SystemNeed::Accessibility => Privacy::Accessibility,
        SystemNeed::ScreenRecording => Privacy::ScreenRecording,
        SystemNeed::Camera => Privacy::Camera,
        SystemNeed::Calendar => Privacy::Calendar,
        SystemNeed::Reminders => Privacy::Reminders,
        SystemNeed::Contacts => Privacy::Contacts,
        SystemNeed::Automation => Privacy::Automation,
        SystemNeed::Notifications => Privacy::Notifications,
    }
}

fn of_audio(access: Authorization) -> SystemAccessState {
    match access {
        Authorization::NotDetermined => SystemAccessState::NotAsked,
        Authorization::Restricted => SystemAccessState::Restricted,
        Authorization::Denied => SystemAccessState::Denied,
        Authorization::Authorized => SystemAccessState::Granted,
    }
}

fn of_calendar(access: calendar::Authorization) -> SystemAccessState {
    match access {
        calendar::Authorization::NotDetermined => SystemAccessState::NotAsked,
        // Adding events only: she cannot read the calendar, so the page is where to allow it.
        calendar::Authorization::Denied | calendar::Authorization::WriteOnly => {
            SystemAccessState::Denied
        }
        calendar::Authorization::Restricted => SystemAccessState::Restricted,
        calendar::Authorization::FullAccess => SystemAccessState::Granted,
    }
}

fn of_contacts(access: contacts::Authorization) -> SystemAccessState {
    match access {
        contacts::Authorization::NotDetermined => SystemAccessState::NotAsked,
        contacts::Authorization::Denied => SystemAccessState::Denied,
        contacts::Authorization::Restricted => SystemAccessState::Restricted,
        // The contacts the person picked: she reads those, so it counts as allowed.
        contacts::Authorization::Authorized | contacts::Authorization::Limited => {
            SystemAccessState::Granted
        }
    }
}
