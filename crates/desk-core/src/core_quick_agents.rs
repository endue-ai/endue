//! The person's agents, as a line may call them (ADR 1001): "마케팅 에이전트 열어 줘", "코덱스 열어 줘". The
//! desk's command that opens their windows names every one of them in what it takes, so nobody is asked
//! which there are. An agent may be named as an app, a site or a thing is. It is meant where the line says
//! that an agent is; by its whole name while the person is at the desk, before an app of the computer's;
//! and else where nothing more goes by the name. Two of one name are her brain's to ask about.

use desk_spoken::{App, Lang, Opening, Opens, agents_named, languages, opens};
use serde_json::Value;

use crate::core_quick_open::{Found, Openable, Several, named_after_a_thing, one};
use crate::core_wish::Wish;
use crate::handler::Core;

/// The command that opens the windows of agents: of every one, of so many, or of those it is told.
pub(crate) const OPEN_AGENTS: &str = "desk.windows.open-agents";

/// The agent of `agents`, by its name, that goes by the first of the names `said` may have for one which
/// any goes by.
fn first(agents: &[App], said: &Opens) -> Result<Option<String>, Several> {
    for name in &said.agents {
        if let Some(agent) = one(agents, name, said)? {
            return Ok(Some(agent.bundle.clone()));
        }
    }
    Ok(None)
}

/// Whether one of `apps` goes by one of those names too.
fn goes_by_one<'a>(mut apps: impl Iterator<Item = &'a App>, said: &Opens) -> bool {
    apps.any(|app| said.agents.iter().any(|name| app.goes_by(name)))
}

/// Whether `said` asks for a window: "켜 줘" and "실행해 줘" may be about the agent itself.
fn opened(said: &Opens) -> bool {
    matches!(said.asks, Opening::Opens | Opening::Either)
}

impl Core {
    /// The agents there are, each by its name, as a line may call them by more or less of it.
    pub(crate) fn agents_called(&self) -> [Vec<App>; 3] {
        let takes = self.command(OPEN_AGENTS).and_then(|its| its.args_schema);
        let listed = takes.as_ref().and_then(|takes| {
            let names = takes.get("properties")?.pointer("/agents/items/enum");
            names?.as_array()
        });
        let names = listed.into_iter().flatten().filter_map(Value::as_str);
        agents_named(names.map(str::to_owned))
    }

    /// The agent whose window `line` asks to open, where nothing else goes by the name; `desk` is the
    /// language the desk speaks.
    pub(crate) fn agent_wish(&self, line: &str, desk: Lang, apps: &Openable<'_>) -> Option<Wish> {
        languages(line, desk).iter().find_map(|lang| {
            let agent = apps.agent_left(&opens(line, *lang)?)?;
            Some(Wish::Act {
                pick: self.pick_of(Found::Agent(agent), *lang)?,
                lang: *lang,
                windows: None,
            })
        })
    }
}

impl Openable<'_> {
    /// The agent that `said` means whatever app of the computer's goes by the name.
    pub(crate) fn agent_meant(&self, said: &Opens) -> Result<Option<String>, Several> {
        if !opened(said) || said.agents.is_empty() {
            return Ok(None);
        }
        let [whole, _, bare] = self.agents();
        if said.agent {
            let agent = first(bare, said)?;
            if agent.is_some() {
                return Ok(agent);
            }
        }
        if self.windows.is_none() {
            return Ok(None);
        }
        let Some(agent) = first(whole, said)? else {
            return Ok(None);
        };
        let things = self.of_the_computers();
        let things = things.filter(|app| named_after_a_thing(&app.bundle));
        let theirs = goes_by_one(self.ours().iter().flatten().chain(things), said);
        Ok((!theirs).then_some(agent))
    }

    /// The agent that `said` means as no app goes by the name.
    fn agent_left(&self, said: &Opens) -> Option<String> {
        let [_, tagless, _] = self.agents();
        let agent = first(tagless, said).ok().flatten()?;
        let apps = self.ours().iter().flatten().chain(self.of_the_computers());
        (opened(said) && !goes_by_one(apps, said)).then_some(agent)
    }
}
