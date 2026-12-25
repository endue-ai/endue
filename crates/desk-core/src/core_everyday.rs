//! A line that asks for one small act in everyday words is done with no model (ADR 0985): "새 탭 열어
//! 줘", "크롬에서 뒤로 가", "turn the wifi off". desk-spoken reads it, or the decision model picks the
//! catalogue's row for it. What the whole computer does is the person's own act, as a key they press
//! is; what is done by hand in another app is hers (core_hers.rs). Here is what the words alone do not
//! say: which app they reach, whether the act is there what it is called, and whether it did what it
//! was for. Where that is not sure, and where it came to nothing, the line is her brain's.

use std::thread;
use std::time::{Duration, Instant};

use desk_computer::apps::App;
use desk_computer::screen::WindowScope;
use desk_intent::{Pick, Reason, Values};
use desk_spoken::{Context, Lang, answers, everyday};
use serde_json::{Value, json};

use crate::computer::kept;
use crate::core_doing::{Doing, Ran, Went};
use crate::core_hers::{Act, Over};
use crate::core_quick_open::named_after_a_thing;
use crate::core_wish::Wish;
use crate::core_words::words_in;
use crate::eris_front::in_front;
use crate::handler::Core;
use crate::language::Language;
use crate::seen::kept_out::browser;
use crate::sync::lock;

/// The row that closes a window.
pub(crate) const CLOSE: &str = "computer.window.close";

/// How long what an act closes may take to be gone, and what it copies to be there, and how often
/// that is looked at.
const GONE: Duration = Duration::from_secs(2);
const COPIED: Duration = Duration::from_millis(500);
const AGAIN: Duration = Duration::from_millis(25);

/// What tells whether an act did what it was for, as it was before it.
enum Before {
    /// The windows the app showed, of which one goes.
    Windows(i32, Vec<u32>),
    /// The app, which goes.
    Running(i32),
    /// The clipboard's count, which moves with every copy.
    Copies(u64),
    /// Its answer says so.
    Nothing,
}

/// Whether `done` comes true before `within` has gone by.
pub(crate) fn soon(within: Duration, mut done: impl FnMut() -> bool) -> bool {
    let until = Instant::now() + within;
    while !done() {
        if Instant::now() >= until {
            return false;
        }
        thread::sleep(AGAIN);
    }
    true
}

impl Core {
    /// The small act that `line` asks for in its own words, `desk` being the language the desk speaks.
    pub(crate) fn small_wish(&self, line: &str, desk: Lang, context: &Context) -> Option<Wish> {
        let said = everyday(line, desk, context)?;
        // "사진 닫아" may be a picture that is open.
        let named = said.app.as_ref().filter(|_| !said.plainly);
        if named.is_some_and(|app| named_after_a_thing(&app.bundle)) {
            return None;
        }
        let row = self.quick.catalogue().row(said.act)?;
        let pick = Pick {
            key: row.key.clone(),
            command: row.command.clone(),
            args: row.fill(Values {
                app: said.app.as_ref().map(|app| app.name.as_str()),
                on: said.on,
                number: said.number,
                line,
                ..Values::default()
            }),
            said: row.said(said.lang.code()).to_owned(),
        };
        let windows = said.number.filter(|_| said.act == CLOSE);
        Some(Wish::Act {
            pick,
            lang: said.lang,
            windows,
        })
    }

    /// Whether the app that `pick` closes shows as many `windows` as are meant, where the line says that
    /// by its name alone ("크롬 닫아"): with more, the one in front may be meant, or all of them.
    pub(crate) fn just_as_many(&self, pick: &Pick, windows: Option<u32>) -> Result<(), Reason> {
        let Some((windows, app)) = windows.zip(pick.args.get("app").and_then(Value::as_str)) else {
            return Ok(());
        };
        let shown = |app: App| self.windows_shown(app.pid).len();
        let meant = self.reached(Some(app)).map(shown) == usize::try_from(windows).ok();
        meant.then_some(()).ok_or(Reason::Ambiguous)
    }

    /// Do `pick`, which `line` in `lang` asks for: what came of it, or why the line is her brain's.
    pub(crate) fn do_pick(
        &self,
        doing: &mut Doing<'_>,
        line: &str,
        pick: &Pick,
        lang: &str,
    ) -> Result<Went, Reason> {
        let Some(app) = self.may_do(line, pick)? else {
            return self.run_pick(doing, pick, lang);
        };
        let of = |app: &str| {
            let mut args = pick.args.clone();
            args.insert("app".to_owned(), json!(app));
            args
        };
        let act = Act {
            key: &pick.key,
            command: &pick.command,
            // Just the one that was looked at, whatever else goes by its name.
            args: of(&app.pid.to_string()),
        };
        let before = self.before(&pick.key, app.pid);
        let went = self.act_for(doing, act, |over| self.came(pick, lang, over, &before))?;
        let ran = Ran {
            command: pick.command.clone(),
            args: of(&app.name),
        };
        doing.keeps(ran, &went);
        Ok(went)
    }

    /// Whether `pick`, which `line` asks for, is one to do at once, or why it is her brain's; and the app
    /// it is done in, where it is hers.
    pub(crate) fn may_do(&self, line: &str, pick: &Pick) -> Result<Option<App>, Reason> {
        self.command(&pick.command)
            .ok_or(Reason::Missing("command"))?;
        let row = self.quick.catalogue().row(&pick.key);
        if !row.is_some_and(|row| row.hers) {
            self.means_here(pick)?;
            return Ok(None);
        }
        let named = pick.args.get("app").and_then(Value::as_str);
        let app = self.reached(named).ok_or(Reason::Missing("app"))?;
        self.means_there(pick, &app)?;
        if named.is_none() && self.answers_her(line) {
            return Err(Reason::Ambiguous);
        }
        Ok(Some(app))
    }

    /// Whether `line` may be the answer to what she asked last: "저장해 줘" to "변경한 내용을
    /// 저장할까요?".
    pub(crate) fn answers_her(&self, line: &str) -> bool {
        let asked = |last: &str| answers(line, last);
        lock(&self.conversations).said_last().is_some_and(asked)
    }

    /// Whether the person's own `pick` does what the line asks for with the app in front that is.
    fn means_here(&self, pick: &Pick) -> Result<(), Reason> {
        let computer = self.computer.computer();
        let front = || in_front(computer.as_ref().ok()?.as_ref());
        match pick.key.as_str() {
            // In a call it is the microphone that is muted.
            "system.mute" | "system.unmute"
                if front().is_some_and(|(app, _)| self.its(&app, "mute")) =>
            {
                Err(Reason::Ambiguous)
            }
            // The desk itself is no window to place, and its own are told of only with the line.
            key if key.starts_with("computer.place.")
                && !pick.args.contains_key("app")
                && front().is_some_and(|(_, behind)| behind) =>
            {
                Err(Reason::Missing("app"))
            }
            _ => Ok(()),
        }
    }

    /// Whether `pick` does in `app` what the line asks for.
    fn means_there(&self, pick: &Pick, app: &App) -> Result<(), Reason> {
        match (
            pick.key.as_str(),
            pick.args.get("verb").and_then(Value::as_str),
        ) {
            // A page has a "save" and a "select all" of its own.
            ("computer.save" | "computer.select-all", _) if browser(app) => Err(Reason::Ambiguous),
            // It cannot quit: she offers to close its windows.
            ("computer.quit", _) if kept(app) => Err(Reason::Ambiguous),
            // The chord most apps share for it may do something else in this one.
            (_, Some(verb)) if !browser(app) && !self.its(app, verb) => {
                Err(Reason::Missing("verb"))
            }
            _ => Ok(()),
        }
    }

    /// Whether the connector of `app` says how `verb` is done in it.
    fn its(&self, app: &App, verb: &str) -> bool {
        let known = self.verb_connectors();
        let own = |id: &String| known.as_ref().is_ok_and(|known| known.has(id, verb));
        app.bundle_id.as_ref().is_some_and(own)
    }

    /// The windows the app `pid` shows now.
    pub(crate) fn windows_shown(&self, pid: i32) -> Vec<u32> {
        let Ok(computer) = self.computer.computer() else {
            return Vec::new();
        };
        let windows = computer.windows(WindowScope::OnScreen).unwrap_or_default();
        let shown = windows.into_iter().filter(|w| w.pid == pid && w.layer == 0);
        shown
            .filter(|w| w.on_screen && w.alpha > 0.0)
            .map(|w| w.id)
            .collect()
    }

    fn is_running(&self, pid: i32) -> bool {
        let computer = self.computer.computer();
        let apps = computer.map(|computer| computer.apps().unwrap_or_default());
        apps.is_ok_and(|apps| apps.iter().any(|app| app.pid == pid))
    }

    fn copies(&self) -> Option<u64> {
        let state = self.clipboard().ok()?.state();
        state.ok().map(|state| state.count)
    }

    /// What is as it is before the act `key` in the app `pid`.
    fn before(&self, key: &str, pid: i32) -> Before {
        match key {
            CLOSE => Before::Windows(pid, self.windows_shown(pid)),
            "computer.quit" => Before::Running(pid),
            "computer.copy" | "computer.cut" => {
                self.copies().map_or(Before::Nothing, Before::Copies)
            }
            _ => Before::Nothing,
        }
    }

    /// What came of `pick`, which is `over`, in the words of `lang`.
    fn came(&self, pick: &Pick, lang: &str, over: &Over<'_>, before: &Before) -> Went {
        let gone = |windows: &[u32], pid: i32| {
            let shown = self.windows_shown(pid);
            windows.is_empty() || windows.iter().any(|id| !shown.contains(id))
        };
        let (id, went): (_, fn(String) -> Went) = match before {
            _ if over.refused => ("core.small.refused", Went::Refused),
            Before::Windows(pid, windows) if !soon(GONE, || gone(windows, *pid)) => {
                ("core.small.stillOpen", Went::Short)
            }
            Before::Running(pid) if !soon(GONE, || !self.is_running(*pid)) => {
                ("core.small.stillOpen", Went::Short)
            }
            Before::Copies(count) if !soon(COPIED, || self.copies() != Some(*count)) => {
                ("core.small.notCopied", Went::Short)
            }
            _ => match over.outcome() {
                Some("same") if pick.key.starts_with("computer.scroll.") => {
                    ("core.small.end", Went::Noted)
                }
                Some("same") => ("core.small.same", Went::Unsure),
                Some("unsure") => ("core.small.unsure", Went::Unsure),
                _ if over.answer["end"] == false => ("core.small.goesOn", Went::Noted),
                _ => return Went::Done(pick.said.clone()),
            },
        };
        went(words_in(Language::of(lang).unwrap_or_default(), id, &[]))
    }
}

#[cfg(test)]
mod tests {
    use desk_intent::Catalogue;
    use desk_spoken::{Amount, Command, Context, Dir, Lang, Parsed, WindowOp};
    use desk_spoken::{everyday, examples, parse, phrases};
    use serde_json::{Value, json};

    use crate::core_quick_grammar::row_of;

    /// Whether `command` does what the row `act` of the catalogue does.
    fn does(command: &Command, act: &str) -> bool {
        let row = Catalogue::builtin().row(act).cloned().expect(act);
        let has = |key: &str, value: Value| row.args.get(key) == Some(&value);
        match command {
            Command::Keys(chord) => has("keys", json!(chord)),
            // What plays has a verb of its own in the apps that play, and one key on the keyboard.
            Command::Verb(verb, _) if verb == "play" => act == "system.play-pause",
            Command::Verb(verb, _) => has("verb", json!(verb)) || act == format!("system.{verb}"),
            Command::Scroll(Dir::Down, Amount::End) => has("to", json!("bottom")),
            Command::Scroll(Dir::Up, Amount::End) => has("to", json!("top")),
            Command::Scroll(Dir::Down, _) => act == "computer.scroll.down",
            Command::Scroll(Dir::Up, _) => act == "computer.scroll.up",
            Command::Window(WindowOp::Close) => act == "computer.window.close",
            Command::Window(WindowOp::Minimize) => act == "computer.window.minimize",
            Command::QuitApp(_) => act == "computer.quit",
            _ => false,
        }
    }

    #[test]
    fn a_line_the_grammar_reads_too_asks_both_for_the_same() {
        let context = Context::default();
        let mut both = 0;
        for lang in Lang::ALL {
            let own = phrases(lang);
            for line in own.into_iter().chain(examples(lang).iter().copied()) {
                let said = everyday(line, lang, &context);
                let (Some(said), Parsed::Command(command)) = (said, parse(line, lang, &context))
                else {
                    continue;
                };
                let same = match row_of(&command) {
                    Some((key, _, on)) => (key, on) == (said.act, said.on),
                    None => does(&command, said.act),
                };
                assert!(same, "{lang:?}: {line} is {command:?} and {said:?}");
                both += 1;
            }
        }
        assert!(both > 150, "{both} lines are read by both");
    }
}
