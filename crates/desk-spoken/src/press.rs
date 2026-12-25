//! A line that only asks to press something: "저장 버튼 눌러 줘", "press Enter", "크롬에서 로그인
//! 눌러", "in Chrome, click Sign in" (ADR 0977). The grammar's own press is behind it, so what counts
//! in each language is one table; this says what is pressed, in which app, and whether the words can
//! mean anything but that one press, made now.

use crate::grammar::bare;
use crate::letters::languages;
use crate::soften::soften;
use crate::text::{glued, normalize, without_end, without_start};
use crate::within::{led, tailed, ways};
use crate::{AppRef, Command, Context, Lang, Parsed, chord, parse};

/// What a line asks to press.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Pressed {
    /// What reads this on the screen, as it was said.
    Control(String),
    /// A key or a chord, such as `cmd+s`.
    Keys(String),
}

/// A line that only asks for a press.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Press {
    /// What is pressed.
    pub what: Pressed,
    /// The app the line says it is in; none is the one in front.
    pub app: Option<AppRef>,
    /// Whether the words can mean only this press, made now. A line that may name a place, a time or
    /// a second thing to do ("저장하고 닫기 눌러") may be a name all the same: only what is called
    /// just that is meant.
    pub plain: bool,
    /// The language it was said in.
    pub lang: Lang,
}

/// The longest name read as words of one press, in characters; a longer one is a whole title.
const LONG: usize = 60;

/// What a language puts round a key's name, and what a name that is only a name does not hold. A `|`
/// stands between two ways to say it.
struct Words {
    /// Before and after the name of a key.
    key: [&'static str; 2],
    /// Keys whose names are read on buttons as well: alone, the button is meant.
    labels: &'static str,
    /// Words, or the ends of words, that say a place, a time, a condition or one more thing.
    more: &'static str,
}

const KO: Words = Words {
    key: ["", "을|를|키"],
    labels: "삭제|위쪽|아래쪽|왼쪽|오른쪽",
    more: "에서|있는|하고|르고|열고|닫고|켜고|끄고|쓰고|적고|넣고|말고|가고|오고|리고|우고|이고|추고|내고|\
           바꾸고|옮기고|잠그고|놓고|두고|찍고|틀고|나서|어서|아서|해서|가서|켜서|려서|이랑|랑|와|과|및|\
           으면|하면|되면|나면|르면|오면|리면|때|까지|마다|뒤에|후에|전에|다음에|나중에|이따|이따가|\
           있다가|잠시|내일|모레|시에|분|초|번|세번|네번|여러번|안|못",
};

const EN: Words = Words {
    key: ["the", "key"],
    labels: "delete|up|down|left|right",
    more: "in|on|at|and|then|or|but|not|instead|when|once|after|before|if|unless|until|while|\
           every|later|tomorrow|twice|times",
};

const JA: Words = Words {
    key: ["", ""],
    labels: "デリート",
    more: "で|の中|開いて|置いて|じて|して|って|れて|けて|げて|てから|たら|なら|とき|時に|後で|後に|まで|\
           ごと|ではなく|じゃなく|回",
};

const ZH: Words = Words {
    key: ["", ""],
    labels: "删除",
    more: "里的|中的|上的|然后|和|并且|或者|不是|的时候|之后|以后|完后|之前|如果|直到|每次|\
           每隔|两次|三次|多次",
};

const FR: Words = Words {
    key: ["la|touche", ""],
    labels: "delete|effacer|supprimer|haut|bas|gauche|droite",
    more: "dans|sur|et|puis|ou|pas|quand|après|avant|si|jusqu|chaque|à|fois",
};

const DE: Words = Words {
    key: ["die", "taste"],
    labels: "delete|löschen|oben|unten|links|rechts",
    more: "in|im|auf|und|dann|oder|nicht|sondern|wenn|sobald|falls|nach|bis|bevor|jede|jeden|\
           um|später|mal",
};

fn words(lang: Lang) -> &'static Words {
    match lang {
        Lang::Ko => &KO,
        Lang::En => &EN,
        Lang::Ja => &JA,
        Lang::Zh => &ZH,
        Lang::Fr => &FR,
        Lang::De => &DE,
    }
}

/// The press `line` asks for and nothing else, `desk` being the language the desk speaks: a line in
/// letters of another is read in that one. `context` lists the apps it may name.
pub fn press(line: &str, desk: Lang, context: &Context) -> Option<Press> {
    let langs = languages(line, desk).iter();
    langs
        .filter_map(|lang| press_in(line, *lang, context))
        .next()
}

fn press_in(line: &str, lang: Lang, context: &Context) -> Option<Press> {
    // "저장 눌러?" asks about it; "저장 좀 눌러 줄래?" asks for it.
    if line.trim_end().ends_with(['?', '？']) && soften(line, lang).is_none() {
        return None;
    }
    let (app, rest) = led(line, lang, context).unzip();
    let name = match parse(rest.unwrap_or(line), lang, &Context::default()) {
        Parsed::Command(Command::Press(name)) => name,
        Parsed::Command(Command::Keys(keys)) if keys.contains('+') => {
            let what = Pressed::Keys(keys);
            return Some(Press {
                what,
                app,
                plain: true,
                lang,
            });
        }
        _ => return None,
    };
    let inside = app
        .is_none()
        .then(|| led(&name, lang, context).or_else(|| tailed(&name, lang, context)))
        .flatten();
    let (app, name) = match inside {
        Some((app, name)) => (Some(app), bare(name.to_owned())),
        None => (app, name),
    };
    if normalize(&name).is_empty() {
        return None;
    }
    let (what, plain) = match keys_in(&name, lang) {
        Some(keys) => (Pressed::Keys(keys), true),
        None => {
            let plain = plain(&name, lang);
            (Pressed::Control(name), plain)
        }
    };
    Some(Press {
        what,
        app,
        plain,
        lang,
    })
}

/// The keys `name` is, unless it is read on buttons as well and not said to be a key.
fn keys_in(name: &str, lang: Lang) -> Option<String> {
    let [before, after] = words(lang).key;
    // "Cmd+S" is a chord as people write one.
    let whole = normalize(&name.replace('+', " "));
    let mut rest = whole.as_str();
    let mut said = false;
    for word in ways(before) {
        rest = without_start(rest, word, false).unwrap_or(rest);
    }
    for word in ways(after) {
        if let Some(left) = without_end(rest, word, glued(lang)).filter(|left| !left.is_empty()) {
            rest = left;
            said |= !matches!(word, "을" | "를");
        }
    }
    let keys = chord(rest, lang)?;
    let read = ways(words(lang).labels).any(|label| label == rest);
    (said || keys.contains('+') || !read).then_some(keys)
}

/// Whether `name` holds no word that says more than a name does.
fn plain(name: &str, lang: Lang) -> bool {
    let name = normalize(name);
    let said: Vec<&str> = name.split(' ').collect();
    let holds = |more: &str| match lang {
        Lang::Ko => said.iter().any(|word| ends(word, more)),
        Lang::Ja | Lang::Zh => name.contains(more),
        _ => (said.iter().enumerate()).any(|(at, word)| *word == more && !of_its_verb(&said, at)),
    };
    name.chars().count() <= LONG && !ways(words(lang).more).any(holds)
}

/// Whether the word at `at` belongs to the verb before it ("Sign in", "turn on") and names no place.
fn of_its_verb(said: &[&str], at: usize) -> bool {
    const VERBS: [&str; 10] = [
        "sign", "signed", "log", "logged", "check", "opt", "turn", "switch", "zoom", "add",
    ];
    matches!(said[at], "in" | "on") && at > 0 && VERBS.contains(&said[at - 1])
}

/// Whether the Korean `word` ends in `end` as a word that says more than a name does: "저장하고", "5분",
/// "약관과". One syllable is often a noun's own last one ("사과", "부분"), so it counts alone or after a
/// number, and "and" after a noun of two.
fn ends(word: &str, end: &str) -> bool {
    let Some(stem) = word.strip_suffix(end) else {
        return false;
    };
    stem.is_empty()
        || end.chars().count() > 1
        || stem.ends_with(|c: char| c.is_ascii_digit())
        || matches!(end, "와" | "과" | "랑") && stem.chars().count() > 1
}
