//! The core's seat at the computer (ADR 0123): the desk-computer driver the app injects, behind one
//! `Control` whose guard lets an act through only from inside the core's checks, the desk's one stop
//! flag, and where the screenshots of agents' acts are kept. `asked` turns the bridge's input calls
//! into acts and `act` is the pipeline every act takes: whose it is (`acting`), what it is aimed at
//! (`aim`), what stays the person's (`doors`), what it may cost (`risk`), whether it is `small`
//! (ADR 0974), its words (`act_words`), the card it waits on (`hold`), its run (`running`) and what it changed (`outcome`, of what the
//! app has `shown`); what is kept of it comes `after`, once it is answered (ADR 0979). `read` has the
//! see methods, `point` the ring that shows where something is
//! (ADR 0635), `runs` the
//! record on the runs board and the activity events, `verbs` a verb down its app's ladder
//! (`ladders`, shared with hands-free use), `volumes` the disks to eject and the Trash (ADR 0662),
//! `map` the bridge's shapes; `reach` where an act goes, `behind` working behind the person
//! (ADR 0830), `replay` the replays of agents' errands (ADR 0831). A task kept as steps (ADR 0851): `trail` writes an agent's
//! acts in a turn as steps, `watching` watches the person do a task once, `steps_run` does steps
//! again. `plan` holds several acts in one app asked once (ADR 0885), `kept` offers closing the
//! windows of an app a Mac keeps running when it is asked to quit, and `light` says where an act
//! shows on the screen (ADR 0925), `grip` where one on a window does, and which window takes the light
//! along (ADR 0970). `choose` asks which control a step means (ADR 0976). `phone` reads what the window
//! of the person's iPhone shows and keeps paying there the person's (ADR 0954).

mod act;
mod act_words;
mod acting;
mod after;
mod aim;
mod allowances;
mod app_kind;
mod around;
mod as_seen;
mod asked;
mod asker;
mod behind;
mod check;
mod choose;
mod control_words;
mod doors;
mod grip;
mod hold;
mod icons;
mod kept;
mod ladders;
mod light;
mod looks;
pub(crate) mod map;
mod only;
mod open;
mod outcome;
mod page;
mod page_words;
mod paste;
mod phone;
mod pictures;
mod plan;
mod plan_words;
mod point;
mod pointer;
mod reach;
mod read;
mod replay;
mod risk;
mod running;
mod runs;
mod scene;
mod screen_text;
mod shown;
mod small;
mod steps_run;
mod tally;
mod times;
mod trail;
mod tries;
mod usage;
mod verbs;
mod volumes;
mod watching;
mod windows;
mod words;

use std::cell::RefCell;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, RwLock};

use desk_bridge::{BridgeError, ErrorCode};
use desk_computer::apps::App;
use desk_computer::{
    Action, Computer, Control, Done, Guard, Hands, HandsState, Point, StopFlag, Verdict,
};

pub(crate) use act::{Act, Reach};
pub(crate) use allowances::AppApprovals;
pub(crate) use kept::kept;
pub use light::ComputerHand;
pub(crate) use page::{PAGE_READ, kept_answer};
pub(crate) use page_words::{PageSaid, page_act, page_resend};
pub(crate) use plan::Plans;
pub(crate) use risk::bridge as bridge_risk;
pub(crate) use runs::told;

use crate::handler::{error, sys_error};

thread_local! {
    /// The act the core cleared on this thread, which the guard lets through once.
    static CLEARED: RefCell<Option<Action>> = const { RefCell::new(None) };
}

/// The guard of the core's `Control`: nothing reaches the computer around the core's checks.
struct CoreGuard;

impl Guard for CoreGuard {
    fn check(&self, action: &Action) -> Verdict {
        if CLEARED.with(|cleared| cleared.borrow().as_ref() == Some(action)) {
            Verdict::Allow
        } else {
            Verdict::Refuse("only the desk's checks let an act through".to_owned())
        }
    }
}

/// The driver, the stop flag and the screenshots' folder.
#[derive(Default)]
pub(crate) struct Seat {
    control: RwLock<Option<Arc<Control>>>,
    shots: RwLock<Option<PathBuf>>,
    stop: StopFlag,
    taken: AtomicU64,
    /// The disks to eject and the Trash (`volumes`, ADR 0662).
    disks: volumes::Disks,
    /// The person's hands lent to an agent, and the runtime's last picture (ADR 0830).
    lend: behind::Lend,
    /// One writer at a time for the replays of agents' errands (ADR 0831), and what is still kept of
    /// the last acts (ADR 0979).
    replay_lock: replay::Lock,
    after: after::After,
    /// The steps agents' acts in recent turns came to, and the watch of the person (ADR 0851).
    trails: trail::Trails,
    watching: watching::Watching,
    /// What each request of an agent saw last (ADR 0897), its acts in vain (ADR 0899), and how
    /// long acts took and how they went in each app (ADR 0900).
    looks: looks::Looks,
    tries: tries::Tries,
    times: times::Times,
    tally: tally::Tally,
    /// The one window every agent is kept to (ADR 0900).
    only: only::Only,
    /// The window her light goes along with (ADR 0970).
    travel: grip::Travel,
    /// How sure the decision model has to be of the control a step means (ADR 0976).
    choosing: choose::Choosing,
}

impl Seat {
    pub(crate) fn serve(&self, computer: Arc<dyn Computer>) {
        // The person's hands win: an act's next input waits while they use the computer. Their pointer
        // stays theirs: a mouse act goes into its window (ADR 1015).
        let control = Control::new(computer, CoreGuard)
            .with_stop(self.stop.clone())
            .with_hands(Hands::default())
            .leaving_the_pointer();
        *self.control.write().unwrap_or_else(|e| e.into_inner()) = Some(Arc::new(control));
    }

    pub(crate) fn keep_shots(&self, dir: PathBuf) {
        *self.shots.write().unwrap_or_else(|e| e.into_inner()) = Some(dir);
    }

    /// The control, or `unsupported` when the desk has no driver.
    pub(crate) fn control(&self) -> Result<Arc<Control>, BridgeError> {
        let control = self.control.read().unwrap_or_else(|e| e.into_inner());
        control.clone().ok_or_else(|| {
            let none = "computer use is not available on this desk: it has no driver";
            error(ErrorCode::Unsupported, none.to_owned())
        })
    }

    /// The driver, for reads.
    pub(crate) fn computer(&self) -> Result<Arc<dyn Computer>, BridgeError> {
        Ok(Arc::clone(self.control()?.computer()))
    }

    pub(crate) fn shots(&self) -> Option<PathBuf> {
        self.shots.read().unwrap_or_else(|e| e.into_inner()).clone()
    }

    /// A number for the next screenshot's file, unique in this session.
    pub(crate) fn next_shot(&self) -> u64 {
        self.taken.fetch_add(1, Ordering::Relaxed) + 1
    }

    pub(crate) fn stop_flag(&self) -> &StopFlag {
        &self.stop
    }

    pub(crate) fn trails(&self) -> &trail::Trails {
        &self.trails
    }

    pub(crate) fn watching(&self) -> &watching::Watching {
        &self.watching
    }
}

/// Run `action` through `control`, cleared by the core: the guard lets exactly this one through.
/// `watch` hears when an event waits for the person's hands and when it goes on (ADR 0784).
pub(crate) fn run(
    control: &Control,
    action: Action,
    watch: &dyn Fn(HandsState) -> Result<(), desk_computer::Error>,
) -> Result<Done, BridgeError> {
    CLEARED.with(|cleared| *cleared.borrow_mut() = Some(action.clone()));
    let done = control.act_watching(action, watch);
    CLEARED.with(|cleared| cleared.borrow_mut().take());
    done.map_err(sys_error)
}

/// The frontmost app: the first active one.
pub(crate) fn frontmost(computer: &dyn Computer) -> Result<Option<App>, BridgeError> {
    let apps = computer.apps().map_err(sys_error)?;
    Ok(apps.into_iter().find(|app| app.active))
}

/// The running app with `pid`.
pub(crate) fn app_of(computer: &dyn Computer, pid: i32) -> Result<Option<App>, BridgeError> {
    let apps = computer.apps().map_err(sys_error)?;
    Ok(apps.into_iter().find(|app| app.pid == pid))
}

/// The app whose window a press at `point` reaches, if any window is there.
pub(crate) fn app_at(computer: &dyn Computer, point: Point) -> Result<Option<App>, BridgeError> {
    let Some(window) = computer.window_at(point).map_err(sys_error)? else {
        return Ok(None);
    };
    let running = app_of(computer, window.pid)?;
    Ok(Some(running.unwrap_or(App {
        pid: window.pid,
        name: window.app,
        bundle_id: window.bundle_id,
        path: None,
        active: false,
        hidden: false,
        regular: true,
    })))
}

/// How a card and the log name the app an act reaches: `Safari (com.apple.Safari)`.
pub(crate) fn label(app: Option<&App>) -> String {
    match app {
        Some(App {
            name,
            bundle_id: Some(id),
            ..
        }) => format!("{name} ({id})"),
        Some(app) => app.name.clone(),
        None => "the screen".to_owned(),
    }
}
