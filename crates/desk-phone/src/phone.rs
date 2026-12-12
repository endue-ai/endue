//! The phone page's host (ADR 0645): what the core answers phone.* from. It keeps the device file,
//! starts the listener when the page is switched on and stops it when switched off, begins and
//! ends pairings, removes phones, follows the desk's events for the open pages, and carries the
//! runtime's questions, lines and verdicts to them (ADR 0646).

use std::net::Ipv4Addr;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, Weak};
use std::thread;
use std::time::{Duration, SystemTime};

use desk_bridge::{PhoneAsk, PhoneDevice, PhonePairing, PhoneState, PhoneStatus, PhoneTellKind};
use desk_core::{PhoneHost, PhoneRefusal};

use crate::desk::{Desk, DeskEvent};
use crate::lan::local_address;
use crate::pairing::{PAIRING_WINDOW, Pending};
use crate::questions::Verdict;
use crate::server::Server;
use crate::shared::{Shared, lock};
use crate::store::{MAX_DEVICES, Store};

/// How long a phone's line waits for the runtime's verdict by default.
const VERDICT_WAIT: Duration = Duration::from_secs(2);

/// How the host is set up; the defaults are the desk's.
#[derive(Clone, Debug)]
pub struct Options {
    /// The device file; `None` keeps everything in memory.
    pub file: Option<PathBuf>,
    /// The address the QR code names; `None` finds this computer's on the local network.
    pub address: Option<Ipv4Addr>,
    /// Where the listener binds: every IPv4 interface, so the local network reaches it.
    pub bind: Ipv4Addr,
    /// The port to ask for, in place of the file's.
    pub port: Option<u16>,
    /// How long a pairing waits.
    pub pairing_window: Duration,
    /// How long a phone's line waits for the runtime's verdict while questions wait (ADR 0646).
    pub verdict_wait: Duration,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            file: None,
            address: None,
            bind: Ipv4Addr::UNSPECIFIED,
            port: None,
            pairing_window: PAIRING_WINDOW,
            verdict_wait: VERDICT_WAIT,
        }
    }
}

/// Listening, or why not.
enum Listening {
    Off,
    On { _listener: Server, base: String },
    Failed(String),
}

pub struct Phone {
    shared: Arc<Shared>,
    options: Options,
    listening: Mutex<Listening>,
}

impl Phone {
    /// The host over `desk`, listening at once when the file says the page is on.
    pub fn new(desk: Arc<dyn Desk>, options: Options) -> Arc<Self> {
        let store = Store::open(options.file.clone());
        let enabled = store.file.enabled;
        let shared = Arc::new(Shared::new(Arc::clone(&desk), store, options.verdict_wait));
        follow(&desk, Arc::downgrade(&shared));
        let phone = Arc::new(Self {
            shared,
            options,
            listening: Mutex::new(Listening::Off),
        });
        if enabled {
            phone.start();
        }
        phone
    }

    fn start(&self) {
        let mut listening = lock(&self.listening);
        if matches!(*listening, Listening::On { .. }) {
            return;
        }
        let Some(address) = self.options.address.or_else(local_address) else {
            let why = "This computer is on no local network, so a phone cannot reach it.";
            *listening = Listening::Failed(why.to_owned());
            return;
        };
        let asked = self
            .options
            .port
            .unwrap_or_else(|| lock(&self.shared.store).file.port);
        match Server::start(Arc::clone(&self.shared), self.options.bind, asked) {
            Ok(server) => {
                let port = server.port();
                if self.options.port.is_none() {
                    let mut store = lock(&self.shared.store);
                    if store.file.port != port {
                        store.file.port = port;
                        let _ = store.save();
                    }
                }
                let base = format!("http://{address}:{port}/");
                *listening = Listening::On {
                    _listener: server,
                    base,
                };
            }
            Err(why) => {
                let why = format!("The phone page could not listen on port {asked}: {why}.");
                *listening = Listening::Failed(why);
            }
        }
    }

    fn stop(&self) {
        *lock(&self.listening) = Listening::Off;
        *lock(&self.shared.pending) = None;
        self.shared.hub.end_all("off");
    }

    fn base(&self) -> Option<String> {
        match &*lock(&self.listening) {
            Listening::On { base, .. } => Some(base.clone()),
            _ => None,
        }
    }
}

impl PhoneHost for Phone {
    fn status(&self) -> PhoneStatus {
        let enabled = lock(&self.shared.store).file.enabled;
        let (state, url, problem) = match &*lock(&self.listening) {
            Listening::Off => (PhoneState::Off, None, None),
            Listening::On { base, .. } => (PhoneState::Listening, Some(base.clone()), None),
            Listening::Failed(why) => (PhoneState::Failed, None, Some(why.clone())),
        };
        let now = SystemTime::now();
        let devices = lock(&self.shared.store)
            .file
            .devices
            .iter()
            .map(|d| PhoneDevice {
                id: d.id.clone(),
                name: d.name.clone(),
                paired_at: d.paired_at.clone(),
                seen_at: self.shared.seen(&d.id).or_else(|| d.seen_at.clone()),
                open: self.shared.hub.is_open(&d.id),
            })
            .collect();
        let pairing = {
            let mut pending = lock(&self.shared.pending);
            if pending.as_ref().is_some_and(|p| p.expired(now)) {
                *pending = None;
            }
            pending.as_ref().map(Pending::answer)
        };
        PhoneStatus {
            enabled,
            state,
            url,
            problem,
            devices,
            pairing,
        }
    }

    fn set_enabled(&self, enabled: bool) -> PhoneStatus {
        {
            let mut store = lock(&self.shared.store);
            if store.file.enabled != enabled {
                store.file.enabled = enabled;
                // What the person switched holds for this run even if the disk refused it.
                let _ = store.save();
            }
        }
        if enabled {
            self.start();
        } else {
            self.stop();
        }
        self.shared.desk.changed(None);
        self.status()
    }

    fn pair(&self) -> Result<PhonePairing, PhoneRefusal> {
        let Some(base) = self.base() else {
            return Err(PhoneRefusal::NotListening);
        };
        if lock(&self.shared.store).file.devices.len() >= MAX_DEVICES {
            return Err(PhoneRefusal::Full);
        }
        let pending = Pending::new(&base, SystemTime::now(), self.options.pairing_window);
        let answer = pending.answer();
        *lock(&self.shared.pending) = Some(pending);
        Ok(answer)
    }

    fn unpair(&self, device_id: &str) -> Option<PhoneStatus> {
        let ended = {
            let mut pending = lock(&self.shared.pending);
            let waits = pending.as_ref().is_some_and(|p| p.device_id == device_id);
            if waits {
                *pending = None;
            }
            waits
        };
        if !ended {
            let mut store = lock(&self.shared.store);
            let before = store.file.devices.len();
            store.file.devices.retain(|d| d.id != device_id);
            if store.file.devices.len() == before {
                return None;
            }
            let _ = store.save();
            drop(store);
            self.shared.hub.end(device_id, "unpaired");
        }
        self.shared.desk.changed(None);
        Some(self.status())
    }

    fn asks(&self, items: Vec<PhoneAsk>) -> u64 {
        let frame = self.shared.questions.publish(items);
        self.shared.hub.broadcast(&frame)
    }

    fn tell(&self, text: &str, kind: PhoneTellKind) -> u64 {
        let frame = serde_json::json!({ "type": "said", "text": text, "kind": kind });
        self.shared.hub.broadcast(&frame)
    }

    fn line_taken(&self, line_id: &str, taken: bool, reply: Option<String>) -> bool {
        self.shared
            .questions
            .verdict(line_id, Verdict { taken, reply })
    }
}

/// Follow the desk's events for as long as the host lives: steps of the phones' turns, and what
/// waits, sent to the open pages when it changed.
fn follow(desk: &Arc<dyn Desk>, shared: Weak<Shared>) {
    let events = desk.subscribe();
    let _ = thread::Builder::new()
        .name("desk-phone-follow".to_owned())
        .spawn(move || {
            for event in events {
                let Some(shared) = shared.upgrade() else {
                    break;
                };
                match event {
                    DeskEvent::Turn(step) => shared.hub.step(step),
                    DeskEvent::Waiting => shared.hub.set_waiting(shared.desk.waiting()),
                }
            }
        });
}
