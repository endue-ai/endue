//! The command grammar: rules of literal words around at most one slot, read without a model.
//! A rule without a slot wins over one with a slot; among rules of a kind the first wins. Each
//! of the desk's six languages has its own file of rules, and they say the same commands.

mod de;
mod en;
mod fr;
mod ja;
mod ko;
mod zh;

use crate::soften::soften;
use crate::text::{after, before, distance, normalize, same, sounds, squeeze};
use crate::{AppRef, Command, Lang, keys, numbers};

/// An app the person can name: its bundle id and every name it answers to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct App {
    /// The bundle id.
    pub bundle: String,
    /// Its names, the one to show first: "Safari", "사파리".
    pub names: Vec<String>,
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

pub(crate) struct Rule {
    /// Literal words with at most one `{}`.
    pub pattern: &'static str,
    pub make: Make,
}

pub(crate) enum Make {
    /// No slot.
    Just(fn() -> Command),
    /// The slot names an app. Strict: the rule matches only a known app.
    App(fn(AppRef) -> Command, bool),
    /// The slot is a number.
    Number(fn(u32) -> Command),
    /// The slot is free words.
    Words(fn(String) -> Command),
}

pub(crate) fn rules(lang: Lang) -> &'static [Rule] {
    match lang {
        Lang::Ko => ko::RULES,
        Lang::En => en::RULES,
        Lang::Ja => ja::RULES,
        Lang::Zh => zh::RULES,
        Lang::Fr => fr::RULES,
        Lang::De => de::RULES,
    }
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
    if matches!(said, Parsed::Command(_)) {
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
    let rules = rules(lang);
    for rule in rules {
        if let Make::Just(make) = rule.make
            && same(&normalize(rule.pattern), &line)
        {
            return Parsed::Command(make());
        }
    }
    let mut choose = None;
    for rule in rules {
        let pattern = normalize(rule.pattern);
        let Some(slot) = slot(&pattern, &line) else {
            continue;
        };
        match rule.make {
            Make::Just(_) => {}
            Make::Number(make) => {
                if let Some(n) = numbers::number(slot, lang) {
                    return Parsed::Command(make(n));
                }
            }
            // Free words are kept as they were said: their case and punctuation are the person's.
            Make::Words(make) => {
                let words = self::slot(&pattern, said).unwrap_or(slot);
                return Parsed::Command(make(words.to_owned()));
            }
            Make::App(make, strict) => {
                if let Some(app) = find_app(slot, context) {
                    return Parsed::Command(make(app));
                }
                if !strict && choose.is_none() {
                    let near = near_apps(slot, context);
                    if !near.is_empty() {
                        choose = Some((slot.to_owned(), near));
                    }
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
/// no rule's literal start that goes on from it says something else ("停" may become "停止",
/// which is still stop). "Stop" may still become "stop everything": it stops at once all the
/// same, and the router hears the longer line when its final words come.
pub(crate) fn settled(line: &str, lang: Lang) -> Option<Command> {
    let line = squeeze(&normalize(line));
    let literal = |rule: &Rule| squeeze(&normalize(rule.pattern));
    let rules = rules(lang);
    let command = rules.iter().find_map(|rule| match rule.make {
        Make::Just(make) if literal(rule) == line => Some(make()),
        _ => None,
    })?;
    let goes_on = rules.iter().any(|rule| {
        let start = squeeze(&normalize(
            rule.pattern.split("{}").next().unwrap_or_default(),
        ));
        let other = !matches!(rule.make, Make::Just(make)
            if make() == command || (command == Command::Stop && make() == Command::StopAll));
        other && start.len() > line.len() && start.starts_with(&line)
    });
    (!goes_on).then_some(command)
}

/// Every phrase without a slot, for "what can I say".
pub fn phrases(lang: Lang) -> Vec<&'static str> {
    rules(lang)
        .iter()
        .filter(|rule| matches!(rule.make, Make::Just(_)))
        .map(|rule| rule.pattern)
        .collect()
}

fn slot<'a>(pattern: &str, line: &'a str) -> Option<&'a str> {
    let (start, end) = pattern.split_once("{}")?;
    let rest = after(line, start)?;
    let slot = before(rest, end)?;
    (!slot.is_empty()).then_some(slot)
}

fn find_app(said: &str, context: &Context) -> Option<AppRef> {
    context.apps.iter().find_map(|app| {
        let hit = app.names.iter().any(|name| same(&normalize(name), said));
        hit.then(|| app_ref(app))
    })
}

/// Up to three apps whose name is a slip of the tongue, or of the recogniser, away.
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

fn app_ref(app: &App) -> AppRef {
    AppRef {
        bundle: app.bundle.clone(),
        name: app
            .names
            .first()
            .cloned()
            .unwrap_or_else(|| app.bundle.clone()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_pattern_has_at_most_one_slot_and_fits_its_make() {
        for lang in Lang::ALL {
            for rule in rules(lang) {
                let slots = rule.pattern.matches("{}").count();
                let wants = usize::from(!matches!(rule.make, Make::Just(_)));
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
            for rule in rules(lang) {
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
            rules(lang)
                .iter()
                .filter_map(|rule| match rule.make {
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
    }
}
