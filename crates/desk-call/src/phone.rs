//! A call through the person's own iPhone, as this Mac makes it (ADR 0966): the number is opened as a
//! `tel:` link, which the system's own call app dials; the desk presses Call where it asks, puts her
//! microphone in place of the person's, reads on the screen how the call stands, and presses End.
//! macOS gives no app a way to place or end such a call, or to hear how it stands.

use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use desk_bridge::CallNeed;
use desk_computer::apps::AppOp;
use desk_computer::ax::{AxAction, Budget, ElementRef, Query};
use desk_computer::input::{Button, Mouse};
use desk_computer::screen::WindowScope;
use desk_computer::{Action, Computer, Control, Verdict};
use desk_sys::Error;
use desk_sys::audio::speaker::OutputDevice;

use crate::clock::Clock;
use crate::line::{Line, Look};
use crate::mic::Mic;
use crate::panel::{self, APPS, Panel, Press};

/// iPhone Mirroring holds the phone: a call made meanwhile ends at once.
const MIRROR: &str = "com.apple.ScreenContinuity";
/// The call app's menus down to its microphones.
const MENUS: Budget = Budget::new(8, 2_000);
/// How often Call is pressed before the person is asked to.
const PRESSES: u8 = 3;

/// How long the line waits for what the screen shows.
#[derive(Debug, Clone, Copy)]
pub struct Waits {
    /// Nothing of a call showed: it was never dialled.
    pub shows: Duration,
    /// Call was pressed and still stands there.
    pub again: Duration,
    /// A call that showed is not there any more.
    pub gone: Duration,
    /// Its clock stands still: it is over.
    pub still: Duration,
    /// The call was answered, and nothing listens to her microphone.
    pub mute: Duration,
    /// End was pressed: how often and how long it is looked whether the call went.
    pub ends: Duration,
}

impl Default for Waits {
    fn default() -> Self {
        Self {
            shows: Duration::from_secs(20),
            again: Duration::from_secs(3),
            gone: Duration::from_millis(2_500),
            still: Duration::from_secs(4),
            mute: Duration::from_secs(4),
            ends: Duration::from_millis(700),
        }
    }
}

/// Opens a `tel:` link, as a press on a number in a page does.
pub type Dial = Box<dyn Fn(&str) -> Result<(), Error> + Send + Sync>;

/// The person's iPhone as a [`Line`].
pub struct Phone {
    control: Control,
    mic: Arc<dyn Mic>,
    dial: Dial,
    waits: Waits,
    on: Mutex<Option<On>>,
}

/// The call that is on.
struct On {
    number: String,
    /// What her microphone is called.
    mic: String,
    /// Whether the call app was told to listen to it.
    chosen: bool,
    /// The windows that stood there before.
    before: Vec<u32>,
    dialled: Instant,
    clock: Clock,
    /// When a call showed last.
    seen: Option<Instant>,
    answered: Option<Instant>,
    pressed: Option<Instant>,
    presses: u8,
}

impl Phone {
    pub fn new(computer: Arc<dyn Computer>, mic: Arc<dyn Mic>, dial: Dial, waits: Waits) -> Self {
        Self {
            // The person said yes to this call, and nothing else is pressed here.
            control: Control::new(computer, |_: &Action| Verdict::Allow),
            mic,
            dial,
            waits,
            on: Mutex::default(),
        }
    }

    fn lock(&self) -> MutexGuard<'_, Option<On>> {
        self.on.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn computer(&self) -> &dyn Computer {
        self.control.computer().as_ref()
    }

    /// The running apps with one of these bundle ids.
    fn running(&self, ids: &[&str]) -> Vec<i32> {
        let apps = self.computer().apps().unwrap_or_default();
        let one = |id: Option<&str>| id.is_some_and(|id| ids.contains(&id));
        let found = apps.iter().filter(|app| one(app.bundle_id.as_deref()));
        found.map(|app| app.pid).collect()
    }

    fn press(&self, press: Press) -> bool {
        let action = match press {
            Press::Control(element) => Action::Perform {
                element,
                action: AxAction::Press,
            },
            Press::At(at) => Action::Mouse(Mouse::Click {
                at,
                button: Button::Left,
                count: 1,
            }),
        };
        self.control.act(action).is_ok()
    }

    /// Choose the microphone called `name` in the menus of the call apps; whether one has it.
    fn listen_to(&self, name: &str) -> bool {
        let query = Query {
            role: Some("menuitem".to_owned()),
            title: Some(name.to_owned()),
            exact: true,
            limit: 1,
        };
        let mut chosen = false;
        for pid in self.running(&APPS) {
            let app = ElementRef::app(pid);
            let items = self.computer().find(&app, &query, MENUS);
            for item in items.unwrap_or_default() {
                chosen |= self.press(Press::Control(item.named_reference(pid)));
            }
        }
        chosen
    }

    /// How the call of `on` stands, from what the screen shows.
    fn judge(&self, on: &mut On, panels: &[Panel]) -> Look {
        let now = Instant::now();
        let clocks: Vec<u64> = panels.iter().flat_map(Panel::clocks).collect();
        on.clock.see(&clocks, now);
        if on.clock.running(now, self.waits.still) {
            on.seen = Some(now);
            return self.answered(on, now);
        }
        if on.clock.ran() {
            return Look::Gone;
        }
        let about = || panels.iter().filter(|panel| panel.about(&on.number));
        if let Some(press) = about().find_map(|panel| panel.call(&on.number)) {
            on.seen = Some(now);
            let waits = on.pressed.is_some_and(|at| now - at < self.waits.again);
            if !waits && on.presses < PRESSES {
                on.presses += 1;
                on.pressed = Some(now);
                self.press(press);
            } else if !waits {
                return Look::Press;
            }
            return Look::Calling;
        }
        let shows = about().next().is_some();
        if shows {
            on.seen = Some(now);
            // It asks, and shows no button the desk can press.
            let asks = on.presses == 0 && about().all(|panel| panel.end().is_none());
            return if asks { Look::Press } else { Look::Calling };
        }
        match on.seen {
            Some(at) if now - at >= self.waits.gone => Look::Gone,
            None if now - on.dialled >= self.waits.shows => Look::Never,
            _ => Look::Calling,
        }
    }

    /// The other side is there: with her voice in the call, or without.
    fn answered(&self, on: &mut On, now: Instant) -> Look {
        let since = *on.answered.get_or_insert(now);
        match self.mic.taken() {
            Some(false) if now - since < self.waits.mute => {
                // The call app may show its microphones only once somebody answered.
                on.chosen = self.listen_to(&on.mic);
                Look::Calling
            }
            Some(false) => {
                self.mic.fails();
                Look::Mute
            }
            _ => Look::Talking {
                pid: self.mic.other_side(),
            },
        }
    }

    /// End the call: its button by name, then by its colour, then the call app itself.
    fn end(&self, on: &On) {
        for closely in [false, true] {
            let panels = panel::read(self.computer(), &on.before, closely);
            let about = panels.iter().filter(|panel| panel.about(&on.number));
            let Some(press) = about.chain(&panels).find_map(Panel::end) else {
                continue;
            };
            if self.press(press) && self.ended(on) {
                return;
            }
        }
        if on.seen.is_none() || self.ended(on) {
            return;
        }
        for pid in self.running(&APPS) {
            let _ = self.control.act(Action::App {
                pid,
                op: AppOp::Quit,
            });
        }
    }

    /// Whether no call shows any more, a moment after.
    fn ended(&self, on: &On) -> bool {
        thread::sleep(self.waits.ends);
        let panels = panel::read(self.computer(), &on.before, true);
        let mut about = panels.iter().filter(|panel| panel.about(&on.number));
        about.all(|panel| panel.end().is_none())
    }
}

impl Line for Phone {
    fn needs(&self) -> Vec<CallNeed> {
        let mut needs = Vec::new();
        let allowed = self.computer().permissions().ok();
        if !allowed.as_ref().is_some_and(|a| a.accessibility) {
            needs.push(CallNeed::Accessibility);
        }
        if !allowed.as_ref().is_some_and(|a| a.screen_recording) {
            needs.push(CallNeed::Screen);
        }
        if !self.mic.works() {
            needs.push(CallNeed::Voice);
        }
        needs
    }

    fn dial(&self, number: &str) -> Result<(), Error> {
        let windows = self.computer().windows(WindowScope::OnScreen)?;
        for pid in self.running(&[MIRROR]) {
            let _ = self.control.act(Action::App {
                pid,
                op: AppOp::Quit,
            });
        }
        let mic = self.mic.open()?;
        // Where the call app runs already, before anybody could be heard.
        let chosen = self.listen_to(&mic);
        *self.lock() = Some(On {
            number: number.to_owned(),
            mic,
            chosen,
            before: windows.iter().map(|window| window.id).collect(),
            dialled: Instant::now(),
            clock: Clock::default(),
            seen: None,
            answered: None,
            pressed: None,
            presses: 0,
        });
        (self.dial)(&format!("tel:{number}"))
    }

    fn look(&self) -> Look {
        let mut guard = self.lock();
        let Some(on) = guard.as_mut() else {
            return Look::Gone;
        };
        if !on.chosen {
            on.chosen = self.listen_to(&on.mic);
        }
        let panels = panel::read(self.computer(), &on.before, false);
        self.judge(on, &panels)
    }

    fn hang_up(&self) {
        let Some(on) = self.lock().take() else {
            return;
        };
        self.end(&on);
        // The person's next call is with their own microphone.
        if let Some(own) = self.mic.own() {
            self.listen_to(&own);
        }
        self.mic.close();
    }

    fn voice(&self) -> Arc<dyn OutputDevice> {
        self.mic.voice()
    }
}
