//! seen.* (ADR 0852): what was on screen. Once the person turns on the desk setting `eris.seen`,
//! a thread (`start_seen`) looks at the app in front every couple of seconds through the computer
//! driver and, when its window has settled and is due (`seen::pace`), reads that window's text over
//! accessibility (`seen::text`) and keeps it with its app, window, page and time in desk-memory's
//! store, on this computer, in a folder of its own (`with_seen_dir`). What `seen::kept_out` names is
//! never read, nor anything while a password field has the focus. What was last on screen more than
//! 7 days ago is deleted every hour, on or off. seen.status, seen.search and seen.forget answer the
//! desk alone; seen.show is `core_seen_show.rs`. Nothing here asks the person: the setting is theirs.

use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use desk_bridge::{
    BridgeError, ErrorCode, SeenAmount, SeenForgetParams, SeenForgetResult, SeenHit,
    SeenSearchParams, SeenSearchResult, SeenStatusParams, SeenStatusResult,
};
use desk_computer::Computer;
use desk_computer::apps::App;
use desk_computer::ax::{Budget, ElementRef};
use desk_computer::screen::{Window, WindowScope};
use desk_memory::MemoryError;
use desk_memory::seen::{Amount, Capture, DAYS, Hit, Seen, SeenQuery, cheapest};
use serde_json::Value;

use crate::eris_front::{TITLE, desk_pid, page};
use crate::handler::{Answer, Core, error, json};
use crate::seen::kept_out::{left_out, private_window};
use crate::seen::pace::{Key, Pace};
use crate::seen::text::window_text;
use crate::time::{parse_rfc3339, rfc3339_millis};

/// The caller seen.* answers: the runtime.
const RUNTIME: &str = "desk";
/// The switch (off unless it is true), and the apps the person keeps out.
const SWITCH: &str = "eris.seen";
pub(crate) const SKIP: &str = "eris.seen-skip";
/// The apps kept out of what Eris reads with a line (ADR 0615): kept out here too.
const CONTEXT_SKIP: &str = "eris.context-skip";
/// How far one read walks the window.
const BUDGET: Budget = Budget::new(30, 1_000).bare();
/// How often what is past the week is deleted.
const PRUNE_EVERY: Duration = Duration::from_secs(60 * 60);
/// The hits a search answers without a limit, and at most.
const SEARCH_DEFAULT: usize = 10;
const SEARCH_MOST: usize = 50;
/// The longest words around a hit a search answers.
const SNIPPET: usize = 200;

/// What `Core` keeps for seen.*: the store, when the desk has a folder for it, and the pace.
#[derive(Default)]
pub(crate) struct Seat {
    store: Option<Arc<Seen>>,
    inner: Mutex<Inner>,
}

#[derive(Default)]
struct Inner {
    pace: Pace,
    pruned: Option<SystemTime>,
}

impl Core {
    /// Keep what was on screen in `dir` (`<data>/seen` in the app), outside the memory folder so it
    /// is never synced. Without it seen.* answers `unsupported` and nothing is read.
    pub fn with_seen_dir(mut self, dir: PathBuf) -> Self {
        match Seen::open(&dir) {
            Ok(seen) => self.seen.store = Some(Arc::new(seen)),
            Err(why) => eprintln!("endue: nothing on screen can be kept ({why})"),
        }
        self
    }

    /// Look at the screen every `period` on a thread of its own, which ends with the core.
    pub fn start_seen(self: &Arc<Self>, period: Duration) {
        let core = Arc::downgrade(self);
        let spawned = std::thread::Builder::new()
            .name("desk-seen".to_owned())
            .spawn(move || {
                loop {
                    std::thread::sleep(period);
                    let Some(core) = core.upgrade() else { return };
                    core.tick_seen();
                }
            });
        drop(spawned);
    }

    /// Look at the screen now, by the core's clock.
    pub fn tick_seen(&self) {
        self.tick_seen_at(self.clock.now());
    }

    /// Look at the screen at `now`: delete what is past the week when an hour went by, and, while
    /// the switch is on, read the window in front when it is due and keep its text.
    pub fn tick_seen_at(&self, now: SystemTime) {
        let Some(store) = self.seen.store.clone() else {
            return;
        };
        let prune = {
            let mut inner = lock(&self.seen.inner);
            let due = (inner.pruned).is_none_or(|at| elapsed(at, now) >= PRUNE_EVERY);
            if due {
                inner.pruned = Some(now);
            }
            due
        };
        if prune && let Err(why) = store.prune(now) {
            eprintln!("endue: what was on screen past the week was not deleted ({why})");
        }
        if !self.seen_on() {
            lock(&self.seen.inner).pace = Pace::default();
            return;
        }
        let Ok(computer) = self.computer.computer() else {
            return;
        };
        let Some(capture) = self.look(computer.as_ref(), now) else {
            return;
        };
        if let Err(why) = store.keep(&capture, now) {
            eprintln!("endue: what was on screen was not kept ({why})");
        }
    }

    /// Whether the person turned it on.
    pub(crate) fn seen_on(&self) -> bool {
        matches!(
            self.setting_in_force(RUNTIME, SWITCH),
            Some(Value::Bool(true))
        )
    }

    /// The window in front, read when it is due; none when nothing may be read.
    fn look(&self, computer: &dyn Computer, now: SystemTime) -> Option<Capture> {
        let app = computer.front_app().ok().flatten()?;
        let skip = self.setting_in_force(RUNTIME, SKIP);
        let context = self.setting_in_force(RUNTIME, CONTEXT_SKIP);
        if left_out(&app, desk_pid(), &[skip.as_ref(), context.as_ref()]) {
            lock(&self.seen.inner).pace.away();
            return None;
        }
        let windows = computer.windows(WindowScope::OnScreen).ok()?;
        let window = (windows.iter())
            .find(|w| w.pid == app.pid && w.layer == 0 && w.on_screen && w.alpha > 0.0);
        let key = Key {
            pid: app.pid,
            window: window.map(|w| w.id),
            title: window.and_then(|w| w.title.clone()),
        };
        let input = computer.input_age().ok();
        {
            let mut inner = lock(&self.seen.inner);
            if !inner.pace.due(&key, now, input) {
                return None;
            }
            inner.pace.done(key, now);
        }
        read(computer, &app, window)
    }

    pub(crate) fn seen_status(&self, caller: &str, _params: SeenStatusParams) -> Answer {
        desk_only(caller)?;
        let status = self.seen_store()?.status(self.clock.now());
        let status = status.map_err(memory_error)?;
        json(SeenStatusResult {
            on: self.seen_on(),
            kept: status.kept,
            oldest: status.oldest.map(rfc3339_millis),
            newest: status.newest.map(rfc3339_millis),
            bytes: status.bytes,
            days: DAYS,
        })
    }

    pub(crate) fn seen_search(&self, caller: &str, params: SeenSearchParams) -> Answer {
        desk_only(caller)?;
        let store = self.seen_store()?;
        let limit = params.limit.map_or(SEARCH_DEFAULT, |n| {
            usize::try_from(n).unwrap_or(SEARCH_MOST)
        });
        let query = SeenQuery {
            words: params.words.unwrap_or_default(),
            since: time(params.since.as_deref())?,
            until: time(params.until.as_deref())?,
            app: params.app,
            limit: limit.clamp(1, SEARCH_MOST),
        };
        let hits = store.search(&query, self.clock.now());
        let hits = hits.map_err(memory_error)?;
        let priced: Vec<(u64, &Amount)> = (hits.iter())
            .filter_map(|hit| Some((hit.moment.id, hit.amount.as_ref()?)))
            .collect();
        json(SeenSearchResult {
            on: self.seen_on(),
            cheapest: cheapest(&priced),
            hits: hits.iter().map(seen_hit).collect(),
        })
    }

    pub(crate) fn seen_forget(&self, caller: &str, params: SeenForgetParams) -> Answer {
        desk_only(caller)?;
        let store = self.seen_store()?;
        let gone = match params {
            SeenForgetParams::SeenForgetRecent(recent) => {
                let minutes = Duration::from_secs(recent.minutes.saturating_mul(60));
                let since = self.clock.now().checked_sub(minutes);
                store.forget_since(since.unwrap_or(UNIX_EPOCH))
            }
            SeenForgetParams::SeenForgetAll(_) => store.forget_all(),
        };
        let gone = gone.map_err(memory_error)?;
        json(SeenForgetResult {
            forgotten: u64::try_from(gone).unwrap_or(u64::MAX),
        })
    }

    /// The store, or `unsupported` on a desk without a folder for it.
    pub(crate) fn seen_store(&self) -> Result<Arc<Seen>, BridgeError> {
        self.seen.store.clone().ok_or_else(|| {
            let none = "this desk keeps nothing of the screen: it has no folder for it";
            error(ErrorCode::Unsupported, none.to_owned())
        })
    }
}

/// The text of `app`'s window in front, with its title and page; none while a password field has
/// the focus, for a private window, or when the window shows no text.
fn read(computer: &dyn Computer, app: &App, window: Option<&Window>) -> Option<Capture> {
    let focus = computer.focused().ok()?;
    if focus.app.pid != app.pid {
        return None;
    }
    let focused = focus.window?;
    let front = computer.front(app.pid).unwrap_or_default();
    if front.secure {
        return None;
    }
    let root = ElementRef::new(app.pid, focused.path.clone()).expecting(&focused.role);
    let tree = computer.tree(&root, BUDGET).ok()?;
    let title = (focused.title.clone())
        .or(front.title)
        .or_else(|| window.and_then(|w| w.title.clone()));
    if private_window(app, title.as_deref(), &tree) {
        return None;
    }
    let text = window_text(&tree);
    if text.trim().is_empty() {
        return None;
    }
    let url = front.url.filter(|url| web(url)).map(|url| kept_page(&url));
    Some(Capture {
        app: app.name.clone(),
        bundle: app.bundle_id.clone(),
        pid: app.pid,
        window: window.map(|w| w.id),
        title,
        url,
        text,
    })
}

/// A page's address as it is kept (ADR 0852): without its query, its fragment or a sign-in in it,
/// which can hold a token, a search or a session.
pub(crate) fn kept_page(url: &str) -> String {
    let bare = url.trim().split(['?', '#']).next().unwrap_or_default();
    let Some((scheme, rest)) = bare.split_once("://") else {
        return bare.to_owned();
    };
    let (authority, path) = rest.find('/').map_or((rest, ""), |at| rest.split_at(at));
    let host = authority
        .rsplit_once('@')
        .map_or(authority, |(_, host)| host);
    format!("{scheme}://{host}{path}")
}

/// An http or https address.
pub(crate) fn web(url: &str) -> bool {
    let lower = url.trim_start().to_ascii_lowercase();
    lower.starts_with("https://") || lower.starts_with("http://")
}

/// A moment as seen.search answers it: its words as data, on one line each.
fn seen_hit(hit: &Hit) -> SeenHit {
    let moment = &hit.moment;
    SeenHit {
        id: moment.id,
        at: rfc3339_millis(moment.at),
        until: rfc3339_millis(moment.until),
        app: desk_text::line(&moment.app, TITLE),
        bundle_id: moment.bundle.clone(),
        window: moment.title.as_deref().map(|t| desk_text::line(t, TITLE)),
        page: moment.url.as_deref().and_then(page),
        words: hit.words.clone(),
        snippet: desk_text::line(&hit.snippet, SNIPPET),
        amount: hit.amount.as_ref().map(|amount| SeenAmount {
            text: amount.text.clone(),
            currency: amount.currency.to_owned(),
            value: amount.value,
        }),
    }
}

/// A time a search is bounded by; `invalid_params` when it does not read as RFC 3339.
fn time(text: Option<&str>) -> Result<Option<SystemTime>, BridgeError> {
    let Some(text) = text else {
        return Ok(None);
    };
    let secs = parse_rfc3339(text).and_then(|secs| u64::try_from(secs).ok());
    let at = secs.map(|secs| UNIX_EPOCH + Duration::from_secs(secs));
    at.map(Some).ok_or_else(|| {
        let why = format!("{text} is not a time (RFC 3339)");
        error(ErrorCode::InvalidParams, why)
    })
}

pub(crate) fn desk_only(caller: &str) -> Result<(), BridgeError> {
    if caller == RUNTIME {
        return Ok(());
    }
    let only = "only the desk itself reads what was on screen";
    Err(error(ErrorCode::Forbidden, only.to_owned()))
}

pub(crate) fn memory_error(failed: MemoryError) -> BridgeError {
    let code = match &failed {
        MemoryError::NotFound(_) => ErrorCode::NotFound,
        MemoryError::Invalid(_) => ErrorCode::InvalidParams,
        MemoryError::Io(_) => ErrorCode::IoError,
    };
    error(code, failed.to_string())
}

fn elapsed(since: SystemTime, now: SystemTime) -> Duration {
    now.duration_since(since).unwrap_or_default()
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[cfg(test)]
mod tests {
    use super::kept_page as kept;

    #[test]
    fn a_page_is_kept_without_its_query_fragment_or_sign_in() {
        assert_eq!(
            kept("https://shop.example/item/1?ref=mail#reviews"),
            "https://shop.example/item/1"
        );
        assert_eq!(
            kept("https://ada:secret@mail.example/inbox?token=x"),
            "https://mail.example/inbox"
        );
        assert_eq!(kept("http://a.example#access_token=x"), "http://a.example");
        assert_eq!(kept(" https://a.example/ "), "https://a.example/");
    }
}
