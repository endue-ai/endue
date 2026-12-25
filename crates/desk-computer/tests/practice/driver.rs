//! What the driver's checks share: the practice window, and the desk's control of the computer with
//! no core before it.

use desk_computer::{Action, Control, Done, Hands, Verdict};

use super::home;
use super::seen::Seen;
use super::window::Window;

pub type Check = super::run::Check<Practice>;

pub struct Practice {
    pub window: Window,
    pub control: Control,
}

impl Practice {
    pub fn start() -> Self {
        Self {
            window: Window::open(),
            control: Control::new(desk_computer::os(), |_: &Action| Verdict::Allow)
                .with_hands(Hands::default()),
        }
    }

    /// Ready for the next check after one that failed half-way.
    pub fn again(&self) {
        self.control.stop_flag().clear();
        self.window.quiet();
    }

    /// Fail unless all of `action` goes to the practice window.
    pub fn stays_home(&self, action: &Action) {
        if let Err(why) = home::stays(&self.window, self.control.computer().as_ref(), action) {
            panic!("not sent: {}: {why}", action.describe());
        }
    }

    pub fn act(&self, action: Action) -> Done {
        self.stays_home(&action);
        let what = action.describe();
        self.control
            .act(action)
            .unwrap_or_else(|e| panic!("{what}: {}", e.message))
    }

    /// Do `action` and answer what the window heard of it: `enough` lines at least, and no more
    /// once they are in.
    pub fn hears(&self, action: Action, enough: impl Fn(&[Seen]) -> bool) -> Vec<Seen> {
        self.act(action);
        self.window.heard(enough)
    }
}
