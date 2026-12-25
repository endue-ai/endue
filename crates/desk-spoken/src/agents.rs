//! What a person's agent may be called (ADR 1001): "마케팅 에이전트 열어 줘" and "open the marketing
//! agent" for one named "[Team] 마케팅 에이전트 🚀", "코덱스" for Codex. The less of its name is said, the
//! more else it may be: a tag in brackets is left out by anyone who says the name, and what is left without
//! the word for an agent may be a document, so it takes a line that says that an agent is meant.

use std::collections::HashSet;

use crate::apps::nicknamed;
use crate::called::bared;
use crate::text::{normalize, squeeze};
use crate::{App, Lang, sites};

/// Words a language puts around an agent's name.
struct Around {
    /// What says that an agent is meant, on either side of the name.
    agent: &'static [&'static str],
    /// Words that only join it to the line, before it and after it.
    before: &'static [&'static str],
    after: &'static [&'static str],
}

fn around(lang: Lang) -> Around {
    let (agent, before, after): (&[_], &[_], &[_]) = match lang {
        Lang::Ko => (
            &["에이전트"],
            &[],
            &["을", "를", "의", "창", "화면", "윈도우"],
        ),
        Lang::En => (&["agent"], &["the", "my", "up"], &["window", "s", "up"]),
        Lang::Ja => (
            &["エージェント"],
            &[],
            &["の", "ウィンドウ", "ウインドウ", "画面"],
        ),
        Lang::Zh => (&["智能体", "代理", "agent"], &["一下"], &["的", "窗口"]),
        Lang::Fr => (
            &["agent"],
            &[
                "l", "le", "la", "mon", "ma", "moi", "fenêtre", "de", "d", "du",
            ],
            &[],
        ),
        Lang::De => (
            &["agent", "agenten"],
            &[
                "den", "die", "das", "mir", "meinen", "fenster", "von", "vom",
            ],
            &["fenster"],
        ),
    };
    Around {
        agent,
        before,
        after,
    }
}

/// The names to look for when `name` was said of an agent, as said and then with one more word around it
/// gone each time; and whether one of those says that an agent is meant.
pub(crate) fn agent_called(name: &str, lang: Lang) -> (Vec<String>, bool) {
    let words = around(lang);
    let before = [words.agent, words.before].concat();
    let after = [words.agent, words.after].concat();
    let (names, gone) = bared(name, lang, &before, &after);
    let agent = gone.iter().any(|word| words.agent.contains(word));
    (names, agent)
}

/// A name without its case, spaces and punctuation.
fn plain(name: &str) -> String {
    squeeze(&normalize(name))
}

/// `name` with its signs as spaces: "🚀 a/b_c" is "a b c".
fn unsigned(name: &str) -> String {
    let letters = name.split(|c: char| !c.is_alphanumeric());
    let words: Vec<&str> = letters.filter(|word| !word.is_empty()).collect();
    words.join(" ")
}

/// `name` without what stands in brackets: a tag before it, an address after it.
fn untagged(name: &str) -> String {
    let mut depth = 0_usize;
    let mut kept = String::with_capacity(name.len());
    for c in name.chars() {
        match c {
            '(' | '[' | '{' | '<' | '（' | '［' | '【' => depth += 1,
            ')' | ']' | '}' | '>' | '）' | '］' | '】' => depth = depth.saturating_sub(1),
            _ if depth == 0 => kept.push(c),
            _ => {}
        }
        if depth > 0 && !kept.ends_with(' ') {
            kept.push(' ');
        }
    }
    kept
}

/// `name` without the word for an agent at its ends, in whichever language it stands there.
fn bare(name: &str) -> String {
    let less = |name: String, lang: Lang| {
        let words = around(lang).agent;
        let (mut names, _) = bared(&name, lang, words, words);
        names.pop().unwrap_or(name)
    };
    Lang::ALL.into_iter().fold(name.to_owned(), less)
}

/// How much of an agent's name a line has to say.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Said {
    /// All of it but its signs.
    Whole,
    /// Its tags may be left out.
    Tagless,
    /// The word for an agent too.
    Bare,
}

/// What the agent `name` goes by where a line says as much of it as `said`, its name first. What is
/// another's of `own` is left to that one. By its whole name, one that is named as a site is goes by none:
/// the page is meant.
fn ways(name: &str, said: Said, own: &HashSet<String>) -> Vec<String> {
    if said == Said::Whole && sites::names(name).next().is_some() {
        return Vec::new();
    }
    let signs = unsigned(name);
    let mut all = vec![name.to_owned(), signs.clone()];
    if said >= Said::Tagless {
        let tagless = unsigned(&untagged(name));
        let less = [bare(&signs), bare(&tagless)];
        all.push(tagless);
        all.extend(less.into_iter().filter(|_| said == Said::Bare));
    }
    let its = plain(name);
    let mut seen = HashSet::new();
    all.retain(|way| {
        let way = plain(way);
        let theirs = way.is_empty() || (way != its && own.contains(&way));
        !theirs && seen.insert(way)
    });
    all
}

/// The agents of these `names`, each by its name, as a line may call them: by what they are named, then
/// without their tags too, and then without the word for an agent.
pub fn agents_named(names: impl IntoIterator<Item = String>) -> [Vec<App>; 3] {
    let all: Vec<String> = names.into_iter().collect();
    let own: HashSet<String> = all.iter().map(|name| plain(name)).collect();
    [Said::Whole, Said::Tagless, Said::Bare].map(|said| {
        let called = |name: &String| App {
            bundle: name.clone(),
            names: ways(name, said, &own),
        };
        let mut agents: Vec<App> = all.iter().map(called).collect();
        nicknamed(agents.iter_mut().map(|agent| &mut agent.names));
        agents
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn named<const N: usize>(names: [&str; N]) -> [Vec<App>; 3] {
        agents_named(names.map(str::to_owned))
    }

    /// Which of `agents` go by `name`.
    fn by<'a>(agents: &'a [App], name: &str) -> Vec<&'a str> {
        let its = agents.iter().filter(|agent| agent.goes_by(name));
        its.map(|agent| agent.bundle.as_str()).collect()
    }

    #[test]
    fn the_words_around_an_agents_name_come_off_and_say_that_one_is_meant() {
        for (lang, said, name, agent) in [
            (Lang::Ko, "마케팅 에이전트", "마케팅", true),
            (Lang::Ko, "마케팅에이전트를", "마케팅", true),
            (Lang::Ko, "마케팅 에이전트의 창을", "마케팅", true),
            (Lang::Ko, "에이전트 마케팅", "마케팅", true),
            (Lang::Ko, "코덱스 창", "코덱스", false),
            (Lang::Ko, "코덱스", "코덱스", false),
            (Lang::En, "the marketing agent", "marketing", true),
            (Lang::En, "my marketing agent's window", "marketing", true),
            (Lang::En, "up Codex", "Codex", false),
            (Lang::Ja, "調査エージェントのウィンドウ", "調査", true),
            (Lang::Ja, "Codexの画面", "Codex", false),
            (Lang::Zh, "一下调研智能体的窗口", "调研", true),
            (Lang::Zh, "Codex窗口", "Codex", false),
            (Lang::Fr, "l’agent Recherche", "Recherche", true),
            (
                Lang::Fr,
                "la fenêtre de l'agent Recherche",
                "Recherche",
                true,
            ),
            (Lang::De, "den Recherche-Agenten", "Recherche", true),
            (Lang::De, "das Fenster von Codex", "Codex", false),
        ] {
            let (names, says) = agent_called(said, lang);
            assert_eq!(names[0], said, "as it was said first");
            let last = names.last().unwrap().trim_end_matches('-');
            assert_eq!((last, says), (name, agent), "{said}: {names:?}");
        }
    }

    #[test]
    fn a_word_for_an_agent_alone_is_what_was_said() {
        // It is the app of that name.
        for (lang, said) in [
            (Lang::Ko, "에이전트"),
            (Lang::En, "agent"),
            (Lang::En, "agents"),
            (Lang::Ja, "エージェント"),
            (Lang::Zh, "智能体"),
            (Lang::Ko, ""),
        ] {
            assert_eq!(agent_called(said, lang), (vec![said.to_owned()], false));
        }
        // The name of one is not cut where a language writes its words apart.
        assert!(!agent_called("Reagent", Lang::En).1);
    }

    #[test]
    fn an_agent_goes_by_as_much_of_its_name_as_is_said() {
        for (name, whole, tagless, bare) in [
            ("Codex", &["codex", "코덱스"][..], &[][..], &[][..]),
            (
                "Claude Code",
                &["클로드 코드", "claude code", "클로드코드"],
                &[],
                &[],
            ),
            (
                "[Team] 마케팅 에이전트 🚀",
                &["Team 마케팅 에이전트"],
                &["마케팅 에이전트"],
                &["마케팅", "Team 마케팅"],
            ),
            ("[Team] Codex", &["team codex"], &["코덱스"], &[]),
            ("🚀 Launch", &["launch"], &[], &[]),
            ("ops_bot/kr", &["ops bot kr"], &[], &[]),
            ("Research Agent", &["research agent"], &[], &["research"]),
            (
                "リサーチエージェント",
                &["リサーチ エージェント"],
                &[],
                &["リサーチ"],
            ),
            ("调研智能体", &["调研智能体"], &[], &["调研"]),
            ("Rechnungs-Agent", &["rechnungs agent"], &[], &["rechnungs"]),
            ("ada@example.com", &["ada example com"], &[], &[]),
            // Two of one name, as the desk lists them.
            ("Ada (ada-2)", &["ada ada 2"], &["ada"], &[]),
            ("에이전트", &["에이전트"], &[], &[]),
            // The page is meant, unless the line says that the agent is, or there is none.
            ("YouTube", &[], &["유튜브", "youtube"], &[]),
        ] {
            let lists = named([name]);
            for (at, said) in [whole, tagless, bare].into_iter().enumerate() {
                for said in said {
                    for (list, agents) in lists.iter().enumerate() {
                        let goes = by(agents, said) == [name];
                        assert_eq!(goes, list >= at, "{name}: {said} in {list}");
                    }
                }
            }
        }
    }

    #[test]
    fn what_another_agent_is_named_is_left_to_that_one() {
        let [whole, tagless, bare] = named(["마케팅", "마케팅 에이전트", "[B] 마케팅"]);
        for agents in [&whole, &tagless, &bare] {
            assert_eq!(by(agents, "마케팅"), ["마케팅"]);
            assert_eq!(by(agents, "마케팅 에이전트"), ["마케팅 에이전트"]);
        }
        // Where none is named so, all of them go by it.
        let [_, tagless, bare] = named(["Ada (a)", "Ada (b)", "ada agent"]);
        assert_eq!(by(&tagless, "Ada"), ["Ada (a)", "Ada (b)"]);
        assert_eq!(by(&bare, "Ada").len(), 3);
    }

    #[test]
    fn a_name_of_signs_alone_is_no_name_and_brackets_need_no_end() {
        let [whole, tagless, bare] = named(["🚀", "[마케팅]", "", "a [b"]);
        for agents in [&whole, &tagless, &bare] {
            for said in ["", " ", "?"] {
                assert!(by(agents, said).is_empty(), "{said}");
            }
            assert_eq!(by(agents, "🚀"), ["🚀"]);
            assert_eq!(by(agents, "마케팅"), ["[마케팅]"]);
            assert_eq!(by(agents, "a b"), ["a [b"]);
        }
        assert_eq!(by(&tagless, "a"), ["a [b"]);
        assert_eq!(named([]), [Vec::new(), Vec::new(), Vec::new()]);
    }
}
