//! Where an act of hers led, told with its answer (ADR 0996): the window its app shows by then and, in a
//! browser, the page. Without it she reads them next, which is one more answer of her brain. It is told of
//! an act that goes somewhere by its name (an app, a document or a page opened, an app brought forward, a
//! verb), the last one of an answer, in a turn on the person's own line, and under the rules for what a
//! line tells of the app in front (eris_front.rs). A page takes its time to come: it is waited for until
//! it is there and stands still, `MOST` at the most, and one that has not come by then is said not to have.

use std::thread;
use std::time::{Duration, Instant};

use desk_brain::{ToolCall, ToolDefinition};
use desk_bridge::BridgeRequest;
use desk_computer::Computer;
use desk_computer::apps::App;
use serde_json::{Map, Value, json};

use crate::computer::app_of;
use crate::conversation_tools::Led;
use crate::core_files_gesture::PERSON_TURN;
use crate::core_tools::tool_name;
use crate::eris_front::{TITLE, desk_pid, page, unescape};
use crate::handler::Core;
use crate::seen::kept_out::browser;

/// The computer app's commands that go somewhere by its name.
const OPEN: &str = "endue.computer.open";
const SWITCH: &str = "endue.computer.switch";
const DO: &str = "endue.computer.do";

/// How often the window is read, and for how long it has to show the same to stand still.
const AGAIN: Duration = Duration::from_millis(100);
/// The same for another page than the one asked for: one that led on may do so again.
const LED_ON: Duration = Duration::from_millis(400);
/// The same where the desk cannot tell whether anything is still to come: a browser that tells no page, or
/// has just started, and an app that shows no window.
const UNSURE: Duration = Duration::from_secs(1);
/// The longest it is waited for.
const MOST: Duration = Duration::from_millis(2500);

/// What the tools say of it after their own description, and an answer whose page has not come.
const TOOL_SAYS: &str = " shows in its answer is the window, and in a browser the page, that it led to: \
there is no need to read them back.";
const NOT_YET: &str = "the page has not come up yet: look again before you say it is there";

/// What an act goes to.
enum To {
    /// The page at an address, or the one that a browser finds for words.
    Page(String),
    /// The page before the one its browser shows, or the one after it.
    Another,
    /// An app or a document, whose window may be still to come.
    Window,
    /// What its app shows once it is done.
    Here,
}

/// An act about to run: what it goes to, and the address that each browser which runs shows before it.
struct Way {
    to: To,
    left: Vec<(i32, Option<String>)>,
}

/// What an app's window shows.
#[derive(Default, PartialEq)]
struct Shows {
    window: Option<String>,
    address: Option<String>,
}

impl Shows {
    /// None where the app does not answer.
    fn of(computer: &dyn Computer, pid: i32) -> Option<Self> {
        let front = computer.front(pid).ok()?;
        Some(Self {
            window: front.title,
            address: front.url,
        })
    }
}

impl Way {
    /// Whether it goes to a page, which only a browser shows.
    fn pages(&self) -> bool {
        matches!(self.to, To::Page(_) | To::Another)
    }

    /// The address that the browser `pid` showed before the act, where that is known.
    fn left_by(&self, pid: i32) -> Option<Option<&str>> {
        let left = self.left.iter().find(|(browser, _)| *browser == pid)?;
        Some(left.1.as_deref())
    }

    /// For how long the app `pid` has to show `shows` until nothing more is to come of the act; `MOST`
    /// where something surely is. `moved`: it showed something else than before the act by now.
    fn rests(&self, pid: i32, shows: &Shows, moved: bool) -> Duration {
        let address = shows.address.as_deref();
        let web = address.filter(|address| page(address).is_some());
        match (&self.to, self.left_by(pid), web) {
            (To::Here, ..) => Duration::ZERO,
            (To::Window, ..) if *shows == Shows::default() => UNSURE,
            (To::Window, ..) => AGAIN,
            (To::Page(asked), _, Some(address)) if same(address, asked) => AGAIN,
            (_, Some(left), Some(_)) if moved || left != web => LED_ON,
            // A browser that has just started may first show the pages it had open.
            (_, None, Some(_)) => UNSURE,
            // This one's pages cannot be read, now or before.
            (_, None | Some(None), None) if address.is_none() && shows.window.is_some() => UNSURE,
            _ => MOST,
        }
    }

    /// What the app `pid` shows once the act has come to rest, its time is up or its turn was `stopped`,
    /// and whether what it goes to has come by then, as far as the desk can tell.
    fn settled(
        &self,
        computer: &dyn Computer,
        pid: i32,
        stopped: &dyn Fn() -> bool,
    ) -> (Shows, bool) {
        let began = Instant::now();
        let (mut shows, mut since, mut moved) = (Shows::default(), began, false);
        loop {
            if let Some(now) = Shows::of(computer, pid)
                && now != shows
            {
                let left = self.left_by(pid);
                moved |= left.is_some_and(|left| left != now.address.as_deref());
                (shows, since) = (now, Instant::now());
            }
            let rests = self.rests(pid, &shows, moved);
            if began.elapsed() >= MOST || since.elapsed() >= rests || stopped() {
                return (shows, rests < MOST);
            }
            thread::sleep(AGAIN);
        }
    }
}

/// Whether two addresses are of one page, as people write them: without the scheme, `www.`, the slash
/// at the end or the place in the page.
fn same(one: &str, other: &str) -> bool {
    let bare = |address: &str| {
        let address = String::from_utf8_lossy(&unescape(address.trim())).to_lowercase();
        let rest = address
            .split_once("://")
            .map_or(address.as_str(), |(_, rest)| rest);
        let rest = rest.split('#').next().unwrap_or(rest);
        let rest = rest.strip_prefix("www.").unwrap_or(rest);
        rest.trim_end_matches('/').to_owned()
    };
    bare(one) == bare(other)
}

impl Core {
    /// Whether her brain is told where her acts led in the turn that this thread runs.
    fn tells_led(&self) -> bool {
        PERSON_TURN.get() && self.tells_context()
    }

    /// `tools` as a turn offers them: those that answer with where they led say so.
    pub(crate) fn with_leads(&self, mut tools: Vec<ToolDefinition>) -> Vec<ToolDefinition> {
        if self.tells_led() && self.computer.computer().is_ok() {
            let leads = [OPEN, SWITCH, DO].map(tool_name);
            let leads = |tool: &&mut ToolDefinition| leads.contains(&Some(tool.name.clone()));
            for tool in tools.iter_mut().filter(leads) {
                tool.description.push_str(TOOL_SAYS);
            }
        }
        tools
    }

    /// What tells with the answer of `call` in turn `turn` where it led; none for a call that goes nowhere
    /// by its name.
    pub(crate) fn leads_on<'c>(&'c self, turn: &'c str, call: &ToolCall) -> Option<Led<'c>> {
        if !self.tells_led() {
            return None;
        }
        let to = self.goes(call)?;
        let computer = self.computer.computer().ok()?;
        let mut way = Way {
            to,
            left: Vec::new(),
        };
        if way.pages() {
            way.left = self.browsers(computer.as_ref());
        }
        Some(Box::new(move |output| {
            self.led(turn, computer.as_ref(), &way, output)
        }))
    }

    /// What `call` goes to, if it goes anywhere by its name.
    fn goes(&self, call: &ToolCall) -> Option<To> {
        let Ok(BridgeRequest::CmdInvoke(invoke)) = self.tool_request(call) else {
            return None;
        };
        let args = invoke.params.args.unwrap_or_default();
        let said = |name: &str| Some(args.get(name)?.as_str()?.trim().to_owned());
        match invoke.params.id.as_str() {
            OPEN => Some(said("url").map_or(To::Window, To::Page)),
            SWITCH => Some(To::Here),
            DO => Some(match said("verb").as_deref() {
                Some("go") => To::Page(said("about").unwrap_or_default()),
                Some("back" | "forward") => To::Another,
                _ => To::Here,
            }),
            _ => None,
        }
    }

    /// The browsers that run, each with the address it shows, but one that does not answer: all are read
    /// at once.
    fn browsers(&self, computer: &dyn Computer) -> Vec<(i32, Option<String>)> {
        let mut apps = computer.apps().unwrap_or_default();
        apps.retain(|app| browser(app) && self.tells_of(computer, app));
        thread::scope(|scope| {
            let read = |app: App| Some((app.pid, Shows::of(computer, app.pid)?.address));
            let reads = apps.into_iter().map(|app| scope.spawn(move || read(app)));
            let reads: Vec<_> = reads.collect();
            let reads = reads.into_iter();
            reads.filter_map(|read| read.join().ok()?).collect()
        })
    }

    /// Tell in `output`, what an act in turn `turn` answered, where it led on its `way`.
    fn led(&self, turn: &str, computer: &dyn Computer, way: &Way, output: &mut Value) {
        let Value::Object(answer) = output else {
            return;
        };
        let app = self.led_app(computer, answer);
        let Some(app) = app.filter(|app| !way.pages() || browser(app)) else {
            return;
        };
        let stopped = || self.turn_stops.stopped(turn);
        let (shows, came) = way.settled(computer, app.pid, &stopped);
        let window = shows.window.map(|title| desk_text::line(&title, TITLE));
        let mut told = Map::new();
        if let Some(window) = window.filter(|title| !title.is_empty()) {
            told.insert("window".to_owned(), json!(window));
        }
        if let Some(page) = shows.address.as_deref().and_then(page) {
            told.insert("page".to_owned(), json!(page));
        }
        if !came {
            told.insert("note".to_owned(), json!(NOT_YET));
        }
        if !told.is_empty() {
            answer.insert("shows".to_owned(), Value::Object(told));
        }
    }

    /// The app that an act which came out reached, as its `answer` names it, where her brain may be told
    /// what it shows; never the desk itself.
    fn led_app(&self, computer: &dyn Computer, answer: &Map<String, Value>) -> Option<App> {
        if answer.get("done") == Some(&Value::Bool(false)) {
            return None;
        }
        let pid = answer.get("app")?.get("pid")?.as_i64()?;
        let pid = i32::try_from(pid).ok().filter(|pid| *pid != desk_pid())?;
        let app = app_of(computer, pid).ok()??;
        self.tells_of(computer, &app).then_some(app)
    }
}

#[cfg(test)]
#[path = "eris_led_tests.rs"]
mod tests;
