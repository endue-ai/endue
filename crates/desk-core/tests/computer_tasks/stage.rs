//! What the computer tasks are done on: a desk with Eris on the brain given, this computer's own
//! driver, the Computer app run from its own files, and for each task a practice window in front and
//! a conversation of its own. The desk is as it ships: Eris asks before she acts in an app, once for
//! each conversation.

use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::Duration;

use desk_brain::Brain;
use desk_computer::screen::WindowScope;
use desk_computer::{Action, Control, Verdict};
use desk_core::{BrainOptions, Core, Delivery, Roots};
use serde_json::{Value, json};

use super::app::{App, COMPUTER};
use super::counted::Counted;
use super::practice::window::Window;
use super::set::Places;
use super::support::{SayYes, call, grant};

/// Whether she is kept to the practice window: a Mac has one screen for her and the person, so what
/// a real brain does there reaches nothing else.
pub const KEPT: bool = cfg!(target_os = "macos");
/// Input newer than this is a person at work, whose hands she would have to borrow (ADR 0830).
const AT_WORK: Duration = Duration::from_secs(5);

pub struct Stage {
    pub core: Arc<Core>,
    pub brain: Arc<Counted>,
    pub app: App,
    pub deliveries: Receiver<Delivery>,
}

impl Stage {
    /// A desk whose home is `home`; `brain` answers until a task has its own.
    pub fn set(brain: Arc<dyn Brain>, home: &Path) -> Self {
        std::fs::create_dir_all(home).expect("the desk's home");
        let brain = Counted::new(brain);
        let options = BrainOptions {
            retry: Duration::from_millis(50),
            ..BrainOptions::default()
        };
        let roots = Roots {
            home: home.to_path_buf(),
        };
        let clipboard = desk_sys::clipboard::os().expect("this session has a clipboard");
        let core = Core::new(roots)
            .with_prompter(SayYes)
            .with_memory_dir(home.join("data/memory"))
            .with_computer(desk_computer::os())
            .with_computer_shots(home.join("shots"))
            .with_clipboard(clipboard)
            .with_brain(brain.clone(), options);
        let core = Arc::new(core);
        core.route_tools();
        for permission in ["brain:converse", "perm:manage", "app:manage"] {
            grant(&core, "desk", json!({ "permission": permission }));
        }
        let files = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/computer");
        assert!(core.install_app(&files, true).built_in);
        let enable = json!({ "app": COMPUTER, "enabled": true });
        person(&core, "app.setEnabled", "app:manage", enable);
        register(&core, &files);
        let deliveries = core.events().subscribe_addressed();
        let app = App::start(&core);
        nobody_at_work();
        Self {
            core,
            brain,
            app,
            deliveries,
        }
    }

    /// A new practice window and a new conversation, with the brain `make` gives for its places.
    pub fn new_task(&self, make: impl FnOnce(&Places) -> Arc<dyn Brain>) -> Window {
        let window = Window::open();
        self.brain.becomes(make(&places(&window)));
        self.person("brain.conversations.new", "brain:converse", json!({}));
        if KEPT {
            let only =
                json!({ "window": window.id, "scope": { "permission": "computer:control" } });
            call(&self.core, COMPUTER, "computer.only", only).expect("she is kept to the window");
        }
        window
    }

    /// The person, at the desk.
    pub fn person(&self, method: &str, permission: &str, params: Value) -> Value {
        person(&self.core, method, permission, params)
    }
}

/// The commands the app's manifest declares, as the desk registers them before it opens the app
/// (packages/runtime/src/app-commands.ts).
fn register(core: &Core, files: &Path) {
    let manifest = std::fs::read_to_string(files.join("app.json")).expect("app.json");
    let manifest: Value = serde_json::from_str(&manifest).expect("app.json reads");
    let declared = manifest["contributes"]["commands"].as_array();
    for command in declared.into_iter().flatten() {
        if command["runs"].is_null() {
            let one = json!({ "id": command["id"], "title": command["title"] });
            call(core, COMPUTER, "cmd.register", one)
                .unwrap_or_else(|e| panic!("{}: {}", command["id"], e.message));
        }
    }
}

fn person(core: &Core, method: &str, permission: &str, mut params: Value) -> Value {
    params["scope"] = json!({ "permission": permission });
    call(core, "desk", method, params).unwrap_or_else(|e| panic!("{method}: {}", e.message))
}

/// Wait until no hand but the desk's was on the pointer or the keys lately: a display that just
/// started counts as one.
fn nobody_at_work() {
    let hands = Control::new(desk_computer::os(), |_: &Action| Verdict::Allow);
    for _ in 0..200 {
        if hands.busy(AT_WORK) != Some(true) {
            return;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    println!("practice: someone is at work here: she will ask to borrow their hands");
}

/// Where the parts of `window` are on what a look pictures: the main display, or the one window she
/// is kept to.
fn places(window: &Window) -> Places {
    let computer = desk_computer::os();
    let shown = if KEPT {
        let windows = computer
            .windows(WindowScope::OnScreen)
            .expect("the windows");
        let one = windows.iter().find(|w| w.id == window.id);
        one.expect("the practice window is one of them").bounds
    } else {
        let displays = computer.displays().expect("the displays");
        let main = displays.iter().find(|display| display.main);
        main.expect("one is the main one").bounds
    };
    Places {
        window: window.origin,
        shown,
    }
}
