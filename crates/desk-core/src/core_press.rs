//! A line that only presses something runs without her brain (ADR 0977): "저장 눌러", "click Sign in
//! in Chrome". The grammar reads what is pressed and in which app, or the decision model picks the
//! catalogue's row for it; the computer app's `steps` finds the control by its name, asks the
//! decision model where nothing is called just that (`computer.choose`), and presses it, as an act of
//! hers (core_hers.rs).

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

use desk_intent::{OPEN, Pick, Reason, SITE, Way};
use desk_spoken::{Context, Lang, Press, Pressed, press};
use serde_json::{Map, Value, json};

use crate::core_doing::{Begun, Doing, Ran, Went};
use crate::core_hers::{Act, Over};
use crate::core_quick_open::Openable;
use crate::core_words::words_in;
use crate::eris_point::points;
use crate::handler::Core;
use crate::language::Language;
use crate::sync::lock;

/// The catalogue's row for a press, and the command that makes one, which is the computer app's.
const PRESS: &str = "computer.press";
const STEPS: &str = "endue.computer.steps";
/// The longest name a step takes, in characters.
const NAME: usize = 200;

/// What was done for the lines of the turns going on before her brain heard them, for the rest of
/// their turns.
#[derive(Default)]
pub(crate) struct Presses {
    begun: Mutex<HashMap<String, Begun>>,
    by_name: Mutex<HashSet<String>>,
}

impl Presses {
    /// What was done and tried for the line of turn `turn`.
    pub(crate) fn begun(&self, turn: &str) -> Option<Begun> {
        lock(&self.begun).get(turn).cloned()
    }

    /// Whether turn `turn` presses only what is called just that now, so that the decision model is
    /// not asked which control is meant.
    pub(crate) fn by_name(&self, turn: &str) -> bool {
        lock(&self.by_name).contains(turn)
    }

    pub(crate) fn keep(&self, turn: &str, begun: Begun) {
        lock(&self.begun).insert(turn.to_owned(), begun);
    }

    /// Turn `turn` ended.
    pub(crate) fn forget(&self, turn: &str) {
        lock(&self.begun).remove(turn);
        lock(&self.by_name).remove(turn);
    }
}

/// What a line asks to press, one thing or several.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Wanted {
    /// The app it is in, by the name it runs under or its id; none is the one in front.
    pub(crate) app: Option<String>,
    /// The steps of `endue.computer.steps` that press it, and what is opened before them.
    pub(crate) steps: Vec<Value>,
    pub(crate) lang: Lang,
    /// Whether only what is called just that is meant.
    by_name: bool,
}

impl Wanted {
    /// What the grammar read. Words that may ask for more than this one press ("저장하고 닫기 눌러")
    /// mean only what is called just that.
    pub(crate) fn read(said: &Press) -> Self {
        let step = match &said.what {
            Pressed::Control(name) => json!({ "press": name }),
            Pressed::Keys(keys) => json!({ "keys": keys }),
        };
        Self {
            app: said.app.as_ref().map(|app| app.name.clone()),
            steps: vec![step],
            lang: said.lang,
            by_name: !said.plain,
        }
    }

    /// What the decision model says `line`, in `lang`, asks for: the name the grammar read in it, if
    /// it did, else the whole line, says which control is meant.
    fn picked(pick: &Pick, line: &str, lang: &str, said: Option<&Press>) -> Self {
        let name = match said.map(|said| &said.what) {
            Some(Pressed::Control(name)) => name,
            _ => line,
        };
        let app = pick.args.get("app").and_then(Value::as_str);
        let its = said.map(|said| said.lang).or_else(|| Lang::from_code(lang));
        Self {
            app: app.map(str::to_owned),
            steps: vec![json!({ "press": name })],
            lang: its.unwrap_or(Lang::En),
            by_name: false,
        }
    }

    /// `what`, an app or the address of a page, is opened first, and gone on in.
    pub(crate) fn opening(mut self, what: &str) -> Self {
        self.steps.insert(0, json!({ "open": what }));
        self
    }

    fn opens(&self) -> bool {
        self.steps.iter().any(|step| step.get("open").is_some())
    }
}

impl Core {
    /// A line that asks for no one thing in its own words: what the decision model picks, or the press
    /// it may be. Answers why it is the brain's, if it is.
    pub(crate) fn ask_or_press(
        &self,
        doing: &mut Doing<'_>,
        (line, lang): (&str, &str),
        context: &Context,
        apps: &Openable<'_>,
    ) -> Result<Went, Reason> {
        let press = self.press_said(line, self.spoken_language(), context);
        match self.decided(doing.turn, line, lang, apps) {
            Way::Pick(pick) if pick.key == PRESS => {
                let wanted = Wanted::picked(&pick, line, lang, press.as_ref());
                self.press_for(doing, &wanted)
            }
            Way::Pick(pick) if pick.key == SITE => {
                let page = self.site_page((line, lang), apps)?;
                self.open_page(doing, &page, apps)
            }
            Way::Pick(pick) if pick.key == OPEN => self.open_told(doing, &pick, lang, apps),
            Way::Pick(pick) => {
                self.told_where((line, lang), &pick, apps)?;
                self.do_act(doing, (line, lang), &pick, apps)
            }
            // Words that may ask for more are pressed where something is called just that.
            Way::Brain(reason) => match press {
                Some(press) => self.press_for(doing, &Wanted::read(&press)).or(Err(reason)),
                None => Err(reason),
            },
        }
    }

    /// The press `line` asks for in the grammar's words, `desk` being the language the desk speaks. One
    /// that points ("이거 눌러") is none: her brain is told what the pointer was on (ADR 0617).
    pub(crate) fn press_said(&self, line: &str, desk: Lang, apps: &Context) -> Option<Press> {
        press(line, desk, apps).filter(|_| !points(line))
    }

    /// Press what is `wanted`: what came of it, or why the line is her brain's.
    pub(crate) fn press_for(&self, doing: &mut Doing<'_>, wanted: &Wanted) -> Result<Went, Reason> {
        let names = wanted
            .steps
            .iter()
            .filter_map(|step| step["press"].as_str());
        if names.into_iter().any(|name| name.chars().count() > NAME) {
            return Err(Reason::Missing("control"));
        }
        let app = wanted.app.as_deref();
        if !wanted.opens() {
            self.reached(app).ok_or(Reason::Missing("app"))?;
        }
        let mut args = Map::new();
        args.extend(app.map(|app| ("app".to_owned(), json!(app))));
        args.insert("steps".to_owned(), json!(wanted.steps));
        let ran = Ran {
            command: STEPS.to_owned(),
            args: args.clone(),
        };
        let act = Act {
            key: PRESS,
            command: STEPS,
            args,
        };
        let by_name = &self.quick.presses.by_name;
        if wanted.by_name {
            lock(by_name).insert(doing.turn.to_owned());
        }
        let went = self.act_for(doing, act, |over| pressed(language(wanted.lang), over));
        lock(by_name).remove(doing.turn);
        let went = went?;
        doing.keeps(ran, &went);
        Ok(went)
    }
}

pub(crate) fn language(lang: Lang) -> Language {
    Language::of(lang.code()).unwrap_or_default()
}

/// What she says of a press, or of several in one: on the control that was pressed last, where it has a
/// name, and what the desk saw after it.
fn pressed(language: Language, over: &Over<'_>) -> Went {
    let some = |of: &str| {
        let steps = over.answer[of].as_array();
        steps.is_some_and(|steps| !steps.is_empty())
    };
    let (id, went): (_, fn(String) -> Went) = match (over.name.is_some(), over.outcome()) {
        // She was let press some of them.
        _ if over.refused && some("done") => ("core.several.refused", Went::Refused),
        _ if over.refused => ("core.press.refused", Went::Refused),
        (true, Some("same")) => ("core.press.namedSame", Went::Unsure),
        (true, Some("unsure")) => ("core.press.namedUnsure", Went::Unsure),
        (false, Some("same")) => ("core.press.madeSame", Went::Unsure),
        (false, Some("unsure")) => ("core.press.madeUnsure", Went::Unsure),
        // One before the last.
        _ if some("doubted") => ("core.several.unsure", Went::Unsure),
        (true, _) => ("core.press.named", Went::Done),
        (false, _) => ("core.press.made", Went::Done),
    };
    let name = [("name", over.name.unwrap_or_default())];
    went(words_in(language, id, &name))
}
