//! The command grammar: rules of literal words around a slot or two, read without a model. A rule
//! without a slot wins over one with a slot; among rules of a kind the first wins. Each of the
//! desk's six languages has its own file of rules, and they say the same commands; what the mouse
//! does is said in one file for all of them (`pointer`), read before those.

mod de;
mod en;
mod fr;
mod ja;
mod ko;
mod pointer;
mod zh;

use std::sync::OnceLock;

use crate::soften::soften;
use crate::text::{after, before, distance, normalize, same, sounds, squeeze};
use crate::within::app_ref;
use crate::{AppRef, Command, Lang, Opening, Spot, keys, nicknamed, numbers};

/// An app the person can name: its bundle id and every name it answers to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct App {
    /// The bundle id.
    pub bundle: String,
    /// Its names, the one to show first: "Safari", "사파리".
    pub names: Vec<String>,
}

impl App {
    /// Whether `name` is one of its names, case, spaces and punctuation aside.
    pub fn goes_by(&self, name: &str) -> bool {
        let said = normalize(name);
        !said.is_empty() && self.names.iter().any(|name| same(&normalize(name), &said))
    }
}

/// What the grammar may look names up in. Empty, it knows no app.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Context {
    /// The apps on this computer.
    pub apps: Vec<App>,
    /// The person's own names (agents, people, projects, words they added or kept), most wanted
    /// first: a line that names one nearly is asked about (ADR 0696).
    pub names: Vec<String>,
    /// The person's own phrases said whole, such as their shortcuts': one said as is goes to Eris,
    /// one nearly said is asked about.
    pub phrases: Vec<String>,
    /// Everything is halted (JV-10): "계속해" then resumes it all instead of her answer (JV-02c).
    pub halted: bool,
}

/// What the grammar made of a line.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Parsed {
    /// A command.
    Command(Command),
    /// A command about an app no app is called: the word heard, and the closest apps.
    Choose(String, Vec<AppRef>),
    /// Nothing the grammar covers.
    Unknown,
}

#[derive(Clone, Copy)]
pub(crate) struct Rule {
    /// Literal words with a `{}` for each slot its make takes.
    pub pattern: &'static str,
    pub make: Make,
}

#[derive(Clone, Copy)]
pub(crate) enum Make {
    /// No slot.
    Just(fn() -> Command),
    /// The slot names an app to open: one that nearly has the name is offered.
    Open(Opening),
    /// The slot names an app; the rule matches only a known one.
    App(fn(AppRef) -> Command),
    /// The slot is a number.
    Number(fn(u32) -> Command),
    /// Both slots are numbers.
    Numbers(fn(u32, u32) -> Command),
    /// The slot is free words.
    Words(fn(String) -> Command),
}

/// The language's own rules.
fn own(lang: Lang) -> &'static [Rule] {
    match lang {
        Lang::Ko => ko::RULES,
        Lang::En => en::RULES,
        Lang::Ja => ja::RULES,
        Lang::Zh => zh::RULES,
        Lang::Fr => fr::RULES,
        Lang::De => de::RULES,
    }
}

/// Every rule of `lang`, in the order they are read, each after its words as a line's are compared.
fn rules(lang: Lang) -> &'static [(String, Rule)] {
    static RULES: OnceLock<[Vec<(String, Rule)>; 6]> = OnceLock::new();
    let read = |lang| {
        let all = pointer::rules(lang).into_iter().chain(own(lang).to_vec());
        all.map(|rule| (normalize(rule.pattern), rule)).collect()
    };
    let all = RULES.get_or_init(|| Lang::ALL.map(read));
    let at = Lang::ALL.iter().position(|known| *known == lang);
    at.map_or(&[], |at| &all[at])
}

/// A name or an address without the quotes and the full stop a recogniser put around it.
pub(crate) fn bare(said: String) -> String {
    said.trim_matches(|c: char| c.is_whitespace() || "\"'“”‘’.!?,«»„「」『』。！？，".contains(c))
        .to_owned()
}

/// Read a heard line. Punctuation, case and spacing do not matter, nor the request words a command
/// is wrapped in ("스크린샷 찍어 줘", "please lock the screen"): a line that is no command as said is
/// read again without them. Dictated words are never read that way: they are typed as said.
pub fn parse(line: &str, lang: Lang, context: &Context) -> Parsed {
    match parse_softly(line, lang, context) {
        // While everything is halted, "go on" lets it all go on again (JV-10, JV-02c).
        Parsed::Command(Command::GoOn) if context.halted => Parsed::Command(Command::ResumeAll),
        parsed => parsed,
    }
}

fn parse_softly(line: &str, lang: Lang, context: &Context) -> Parsed {
    let said = parse_as_said(line, lang, context);
    // A control's name takes the request words with it: "click Save please" names no "Save please".
    let named = matches!(
        said,
        Parsed::Command(Command::Press(_) | Command::Click(_, Spot::Named(_)))
    );
    if matches!(said, Parsed::Command(_)) && !named {
        return said;
    }
    let Some(soft) = soften(line, lang) else {
        return said;
    };
    match parse_as_said(&soft, lang, context) {
        Parsed::Command(Command::Type(_)) => said,
        Parsed::Command(command) => Parsed::Command(command),
        softer if said == Parsed::Unknown => softer,
        _ => said,
    }
}

fn parse_as_said(line: &str, lang: Lang, context: &Context) -> Parsed {
    let said = line.trim();
    let line = normalize(line);
    if line.is_empty() {
        return Parsed::Unknown;
    }
    for (pattern, rule) in rules(lang) {
        if let Make::Just(make) = rule.make
            && same(pattern, &line)
        {
            return Parsed::Command(make());
        }
    }
    let mut choose = None;
    for (pattern, rule) in rules(lang) {
        if let Make::Numbers(make) = rule.make {
            if let Some((a, b)) = numbers_in(pattern, &line, lang) {
                return Parsed::Command(make(a, b));
            }
            continue;
        }
        let Some(slot) = slot(pattern, &line) else {
            continue;
        };
        match rule.make {
            Make::Just(_) | Make::Numbers(_) => {}
            Make::Number(make) => {
                if let Some(n) = numbers::number(slot, lang) {
                    return Parsed::Command(make(n));
                }
            }
            // Free words are kept as they were said: their case and punctuation are the person's.
            Make::Words(make) => {
                let words = self::slot(pattern, said).unwrap_or(slot);
                return Parsed::Command(make(words.to_owned()));
            }
            Make::Open(_) => {
                if let Some(app) = find_app(slot, context) {
                    return Parsed::Command(Command::OpenApp(app));
                }
                let near = near_apps(slot, context);
                if choose.is_none() && !near.is_empty() {
                    choose = Some((slot.to_owned(), near));
                }
            }
            Make::App(make) => {
                if let Some(app) = find_app(slot, context) {
                    return Parsed::Command(make(app));
                }
            }
        }
    }
    if let Some(chord) = keys::chord(&line, lang) {
        return Parsed::Command(Command::Keys(chord));
    }
    choose.map_or(Parsed::Unknown, |(said, apps)| Parsed::Choose(said, apps))
}

/// Whether the line is a command no longer line can turn into another: it has no slot, and
/// no rule's literal start that begins with it says something else ("停" may become "停止",
/// which is still stop; "click" may become "click save"). "Stop" may still become "stop
/// everything": it stops at once all the same, and the router hears the longer line when its final
/// words come.
pub(crate) fn settled(line: &str, lang: Lang) -> Option<Command> {
    let line = squeeze(&normalize(line));
    let mut all = rules(lang).iter();
    let command = all.find_map(|(pattern, rule)| match rule.make {
        Make::Just(make) if squeeze(pattern) == line => Some(make()),
        _ => None,
    })?;
    let goes_on = rules(lang).iter().any(|(pattern, rule)| {
        let start = squeeze(pattern.split("{}").next().unwrap_or_default());
        let other = !matches!(rule.make, Make::Just(make)
            if make() == command || (command == Command::Stop && make() == Command::StopAll));
        other && start.starts_with(&line)
    });
    (!goes_on).then_some(command)
}

/// Every phrase without a slot, for "what can I say": the language's own, then the mouse's.
pub fn phrases(lang: Lang) -> Vec<&'static str> {
    let all = own(lang).iter().copied().chain(pointer::rules(lang));
    all.filter(|rule| matches!(rule.make, Make::Just(_)))
        .map(|rule| rule.pattern)
        .collect()
}

/// A line for each thing the mouse does on a number or a name, for "what can I say": no phrase
/// shows how the number is said.
pub fn examples(lang: Lang) -> &'static [&'static str] {
    pointer::examples(lang)
}

fn slot<'a>(pattern: &str, line: &'a str) -> Option<&'a str> {
    let (start, end) = pattern.split_once("{}")?;
    let rest = after(line, start)?;
    let slot = before(rest, end)?;
    (!slot.is_empty()).then_some(slot)
}

/// The two numbers a pattern with two slots finds in `line`: the words between them stand where
/// both sides read as numbers.
fn numbers_in(pattern: &str, line: &str, lang: Lang) -> Option<(u32, u32)> {
    let (start, rest) = pattern.split_once("{}")?;
    let (between, end) = rest.split_once("{}")?;
    let line = before(after(line, start)?, end)?;
    line.char_indices().skip(1).find_map(|(at, _)| {
        let (first, rest) = line.split_at(at);
        let second = after(rest, between)?;
        Some((
            numbers::number(first, lang)?,
            numbers::number(second, lang)?,
        ))
    })
}

/// What `line` asks to open, as it was said, and how it asks, whether or not an app goes by it. The
/// longest way to ask that fits is meant: "크롬 실행시켜" is no "크롬 실행시" to turn on.
pub(crate) fn opened(line: &str, lang: Lang) -> Option<(&str, Opening)> {
    let all = rules(lang).iter();
    let asked = all.filter_map(|(pattern, rule)| match rule.make {
        Make::Open(asks) => Some((slot(pattern, line)?, asks)),
        _ => None,
    });
    asked.min_by_key(|(said, _)| said.len())
}

/// The app that goes by `said`: one of its names, else what people call it besides (ADR 0989).
fn find_app(said: &str, context: &Context) -> Option<AppRef> {
    let by = |apps: &[App]| apps.iter().find(|app| app.goes_by(said)).map(app_ref);
    by(&context.apps).or_else(|| {
        let mut apps = context.apps.clone();
        nicknamed(apps.iter_mut().map(|app| &mut app.names));
        by(&apps)
    })
}

/// Up to three apps whose name is a slip of the tongue, or of the recogniser, away. What people call an
/// app besides is not among them: "키보드" is near "키노트", and no slip of it.
fn near_apps(said: &str, context: &Context) -> Vec<AppRef> {
    if said.split(' ').count() > 2 {
        return Vec::new();
    }
    let said = squeeze(said);
    let allowed = ((sounds(&said).len() + 1) / 3).max(1);
    let mut near: Vec<(usize, AppRef)> = context
        .apps
        .iter()
        .filter_map(|app| {
            let best = app
                .names
                .iter()
                .map(|name| distance(&squeeze(&normalize(name)), &said))
                .min()?;
            (best <= allowed).then(|| (best, app_ref(app)))
        })
        .collect();
    near.sort_by_key(|(far, _)| *far);
    near.into_iter().take(3).map(|(_, app)| app).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_pattern_has_the_slots_its_make_takes() {
        for lang in Lang::ALL {
            for (_, rule) in rules(lang) {
                let slots = rule.pattern.matches("{}").count();
                let wants = match rule.make {
                    Make::Just(_) => 0,
                    Make::Numbers(_) => 2,
                    Make::Open(_) | Make::App(_) | Make::Number(_) | Make::Words(_) => 1,
                };
                assert_eq!(slots, wants, "{}", rule.pattern);
                assert_eq!(
                    rule.pattern,
                    rule.pattern.to_lowercase(),
                    "{}",
                    rule.pattern
                );
                assert_eq!(rule.pattern, rule.pattern.trim(), "{}", rule.pattern);
            }
        }
    }

    #[test]
    fn no_two_rules_without_a_slot_say_the_same() {
        for lang in Lang::ALL {
            let mut seen = std::collections::HashSet::new();
            for (_, rule) in rules(lang) {
                if matches!(rule.make, Make::Just(_)) {
                    let said = squeeze(&normalize(rule.pattern));
                    assert!(seen.insert(said), "{lang:?}: {}", rule.pattern);
                }
            }
        }
    }

    #[test]
    fn every_language_says_the_same_commands() {
        let said = |lang| -> std::collections::BTreeSet<String> {
            let all = rules(lang).iter();
            all.filter_map(|(_, rule)| match rule.make {
                Make::Just(make) => Some(format!("{:?}", make())),
                _ => None,
            })
            .collect()
        };
        for lang in Lang::ALL {
            assert_eq!(said(lang), said(Lang::En), "{lang:?}");
        }
    }

    #[test]
    fn stop_is_settled_as_soon_as_it_is_heard() {
        assert_eq!(settled("멈춰", Lang::Ko), Some(Command::Stop));
        assert_eq!(settled("Stop.", Lang::En), Some(Command::Stop));
        assert_eq!(settled("停", Lang::Zh), Some(Command::Stop));
        assert_eq!(settled("stop", Lang::De), Some(Command::Stop));
        // No rule may begin with it ("halte die 3"): it would wait for the rest.
        for lang in Lang::ALL {
            for (_, rule) in rules(lang) {
                if matches!(rule.make, Make::Just(make) if make() == Command::Stop) {
                    let stops = settled(rule.pattern, lang);
                    assert_eq!(stops, Some(Command::Stop), "{lang:?}: {}", rule.pattern);
                }
            }
        }
    }

    #[test]
    fn a_click_that_may_go_on_to_a_name_waits_for_it() {
        for (lang, line) in [
            (Lang::En, "click"),
            (Lang::En, "Double-click"),
            (Lang::Zh, "双击"),
            (Lang::Fr, "clic droit"),
            (Lang::De, "Klick"),
            (Lang::En, "right"),
        ] {
            assert_eq!(settled(line, lang), None, "{lang:?}: {line}");
        }
        // In Korean and Japanese the name comes first: nothing can follow.
        let double = Command::Click(crate::Click::Double, crate::Spot::Here);
        assert_eq!(settled("더블 클릭", Lang::Ko), Some(double.clone()));
        assert_eq!(settled("ダブルクリック", Lang::Ja), Some(double));
    }
}
