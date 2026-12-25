//! A core on this computer's own driver and clipboard, with Eris let to act without a card, and
//! the practice window in front.

use std::path::Path;
use std::sync::Arc;

use desk_bridge::BridgeError;
use desk_computer::input::{Button, Mouse};
use desk_computer::{Action, Computer};
use desk_core::Core;
use desk_sys::clipboard::Clipboard;
use serde_json::{Value, json};

use super::home;
use super::seen::{Seen, What};
use super::support::{NeverAsk, app_manage, call, grant, home, manage, roots};
use super::window::Window;

pub type Check = super::run::Check<Desk>;

const ERIS: &str = "agent:eris";
/// The Computer page, which alone keeps agents to a window.
const PAGE: &str = "endue.computer";

pub struct Desk {
    pub core: Arc<Core>,
    pub computer: Arc<dyn Computer>,
    pub window: Window,
    pub clipboard: Arc<dyn Clipboard>,
}

impl Desk {
    pub fn start() -> Self {
        let home = home("practice");
        let init = home.join("init.yaml");
        std::fs::write(&init, "").unwrap();
        let clipboard = desk_sys::clipboard::os().expect("this session has a clipboard");
        let computer = desk_computer::os();
        let core = Core::new(roots(&home))
            .with_prompter(NeverAsk)
            .with_init_file(init)
            .with_index_file(home.join("index.sqlite"))
            .with_computer(Arc::clone(&computer))
            .with_computer_shots(home.join("shots"))
            .with_clipboard(Arc::clone(&clipboard));
        // Its threads share it, as the app's do: what is kept of an act comes after it (ADR 0979).
        let core = Arc::new(core);
        core.start_connectors();
        grant(&core, "desk", manage());
        grant(&core, "desk", app_manage());
        let page = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/computer");
        assert!(core.install_app(&page, true).built_in);
        let enabled = json!({ "app": PAGE, "enabled": true, "scope": app_manage() });
        call(&core, "desk", "app.setEnabled", enabled).unwrap();
        for who in [ERIS, PAGE] {
            grant(&core, who, see());
            grant(&core, who, control());
        }
        let never = json!({ "key": "eris.approvals", "value": "never" });
        call(&core, "desk", "settings.set", never).unwrap();
        Self {
            core,
            computer,
            window: Window::open(),
            clipboard,
        }
    }

    /// Ready for the next check after one that failed half-way.
    pub fn again(&self) {
        let _ = self.page("computer.only", json!({}));
        let _ = self.page("computer.stop", json!({ "resume": true }));
        self.window.quiet();
    }

    /// Eris reads.
    pub fn see(&self, method: &str, mut params: Value) -> Result<Value, BridgeError> {
        params["scope"] = see();
        call(&self.core, ERIS, method, params)
    }

    /// Eris looks, at the whole main display unless `params` says otherwise.
    pub fn look(&self, params: Value) -> Result<Value, BridgeError> {
        self.see("computer.screenshot", params)
    }

    pub fn act(&self, method: &str, params: Value) -> Result<Value, BridgeError> {
        act(&self.core, method, params)
    }

    /// Eris clicks in the practice window, where nothing else may be hit.
    pub fn click(&self, at: (i16, i16)) -> Result<Value, BridgeError> {
        let at = self.window.on_screen(at);
        self.stays_home(&Action::Mouse(Mouse::Click {
            at,
            button: Button::Left,
            count: 1,
        }));
        self.act("computer.input.click", json!({ "x": at.x, "y": at.y }))
    }

    /// The practice window has the keyboard: another window of the checks' may have had it since.
    pub fn takes_keys(&self) {
        let keys = Action::Text(String::new());
        let has_them = || home::stays(&self.window, self.computer.as_ref(), &keys);
        if has_them().is_err() {
            let app = json!({ "pid": self.window.pid });
            self.act("computer.apps.activate", app).unwrap();
        }
        self.stays_home(&keys);
    }

    /// Fail unless all of `action` goes to the practice window.
    fn stays_home(&self, action: &Action) {
        if let Err(why) = home::stays(&self.window, self.computer.as_ref(), action) {
            panic!("not sent: {}: {why}", action.describe());
        }
    }

    /// The person, on the Computer page.
    pub fn page(&self, method: &str, mut params: Value) -> Result<Value, BridgeError> {
        params["scope"] = control();
        call(&self.core, PAGE, method, params)
    }
}

/// Eris acts.
pub fn act(core: &Core, method: &str, mut params: Value) -> Result<Value, BridgeError> {
    params["scope"] = control();
    call(core, ERIS, method, params)
}

pub fn see() -> Value {
    json!({ "permission": "computer:see" })
}

pub fn control() -> Value {
    json!({ "permission": "computer:control" })
}

/// Where the window was pressed and let go, in whole points.
pub fn pressed(heard: &[Seen]) -> Vec<(What, f64, f64)> {
    heard
        .iter()
        .filter(|s| matches!(s.what, What::Down | What::Up))
        .map(|s| (s.what, s.x.round(), s.y.round()))
        .collect()
}

/// Whether Eris was told that something shows: an app that tells nothing of what it draws leaves
/// her to look at it.
pub fn shows(done: &Value) -> bool {
    let note = done["note"].as_str().unwrap_or_default();
    done["outcome"] == "changed"
        || (done["outcome"] == "unsure" && note.contains("its picture changed: look at it"))
}

pub fn released(heard: &[Seen]) -> bool {
    heard.iter().any(|s| s.what == What::Up)
}
