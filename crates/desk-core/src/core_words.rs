//! What the core says to the person, in the desk's language (ADR 0250): the names of commands and
//! its own notices, whose words are in `messages/<language>.json`. What an agent or a program reads
//! stays in English: a command's description, an error, the log.

use std::sync::LazyLock;

use desk_bridge::CommandInfo;
use serde_json::{Map, Value};

use crate::apps::AppRegistry;
use crate::handler::Core;
use crate::language::Language;
use crate::messages::Catalogs;

static CATALOGS: LazyLock<Catalogs> = LazyLock::new(|| {
    Catalogs::read(source, |why| {
        eprintln!("desk: a catalog of the core's words does not read ({why})");
    })
});

fn source(language: Language) -> &'static str {
    match language {
        Language::En => include_str!("../messages/en.json"),
        Language::Ko => include_str!("../messages/ko.json"),
        Language::Ja => include_str!("../messages/ja.json"),
        Language::Zh => include_str!("../messages/zh.json"),
        Language::Fr => include_str!("../messages/fr.json"),
        Language::De => include_str!("../messages/de.json"),
    }
}

/// The message that names the core's command `id`: `desk.apple-mail.find` is
/// `core.commands.desk.appleMail.find`.
fn name_id(id: &str) -> String {
    let mut words = id.split('-');
    let mut name = format!("core.commands.{}", words.next().unwrap_or_default());
    for word in words {
        let mut letters = word.chars();
        name.extend(letters.next().map(|first| first.to_ascii_uppercase()));
        name.push_str(letters.as_str());
    }
    name
}

/// The name of the core's own command `info` in `language`; `None` for anyone else's command. The
/// core provides its own as `desk.work`, `desk.safari` and so on; the runtime's come from `desk`,
/// an app's from the app, each with a title in the desk's language already.
fn own_name(info: &CommandInfo, language: Language) -> Option<String> {
    if !info.provider.starts_with("desk.") {
        return None;
    }
    if let Some(shortcut) = crate::core_shortcuts::shortcut_of(info) {
        let id = "core.commands.desk.shortcuts.run";
        return Some(CATALOGS.filled(language, id, &[("name", shortcut)]));
    }
    let id = name_id(&info.id);
    let named = CATALOGS.of(Language::En).contains_key(&id);
    named.then(|| CATALOGS.text(language, &id))
}

/// Message `id` of the core's words in `language`: what she says to a line is in the line's.
pub(crate) fn words_in(language: Language, id: &str, params: &[(&str, &str)]) -> String {
    CATALOGS.filled(language, id, params)
}

/// What the person reads for `info` in `language`: the core's own command by its words, an app's
/// that goes by its manifest's English title by the app's catalog (a connector app has no page
/// that would name it), any other as its provider named it.
fn name_in(apps: &mut AppRegistry, info: &CommandInfo, language: Language) -> String {
    own_name(info, language)
        .or_else(|| apps.title(&info.provider, &info.id, &info.title, language))
        .unwrap_or_else(|| info.title.clone())
}

impl Core {
    /// The language the person reads what the core says in: the desk's.
    fn persons_language(&self) -> Language {
        self.eris_language().unwrap_or_default()
    }

    /// `commands` as the person's lists show them, each by its name in the desk's language.
    pub(crate) fn named(&self, mut commands: Vec<CommandInfo>) -> Vec<CommandInfo> {
        let language = self.persons_language();
        let mut apps = self.registry();
        for info in &mut commands {
            info.title = name_in(&mut apps, info, language);
        }
        commands
    }

    /// What the person reads for the command `info`, in the desk's language.
    pub(crate) fn name_of(&self, info: &CommandInfo) -> String {
        let language = self.persons_language();
        name_in(&mut self.registry(), info, language)
    }

    /// What the person reads for the command `id`: the id of one that is gone.
    pub(crate) fn name_of_id(&self, id: &str) -> String {
        self.command(id)
            .map_or_else(|| id.to_owned(), |info| self.name_of(&info))
    }

    /// What a step of a turn that runs `info` with `args` is called. Reading on in a long answer,
    /// which may be any command's, is just that.
    pub(crate) fn step_name(
        &self,
        info: &CommandInfo,
        args: Option<&Map<String, Value>>,
    ) -> String {
        if crate::work::reads_answer(info, args) {
            return CATALOGS.text(self.persons_language(), "core.answer.readOn");
        }
        self.name_of(info)
    }

    /// Message `id` of the core's words in the desk's language, `{name}` filled from `params`.
    pub(crate) fn said(&self, id: &str, params: &[(&str, &str)]) -> String {
        words_in(self.persons_language(), id, params)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_catalog_reads_and_says_every_word() {
        let english = CATALOGS.of(Language::En);
        assert!(!english.is_empty());
        for language in Language::ALL {
            assert!(
                CATALOGS.of(language).keys().eq(english.keys()),
                "{language:?} says other words than English"
            );
        }
    }

    fn info(id: &str, provider: &str, title: &str) -> CommandInfo {
        let info = serde_json::json!({ "id": id, "provider": provider, "title": title });
        serde_json::from_value(info).unwrap()
    }

    #[test]
    fn only_a_command_the_core_provides_goes_by_the_cores_words() {
        let own = |id: &str, provider: &str| own_name(&info(id, provider, "A title"), Language::Ko);
        let open = own("desk.work.open", "desk.work");
        assert_eq!(open.as_deref(), Some("작업 폴더: 폴더 열기"));
        // The same id from the runtime or an app, whose titles are their own.
        assert_eq!(own("desk.work.open", "desk"), None);
        assert_eq!(own("desk.work.open", "endue.notes"), None);
        assert_eq!(own("desk.work.dance", "desk.work"), None);
        // A shortcut's own name is never read as a placeholder; the message of one is no command.
        let run = |title| {
            own_name(
                &info("desk.shortcuts.run-1", "desk.shortcuts", title),
                Language::De,
            )
        };
        assert_eq!(
            run("Shortcut: {name}").as_deref(),
            Some("Kurzbefehl: {name}")
        );
        assert_eq!(run("Shortcut: ").as_deref(), Some("Kurzbefehl: "));
        assert_eq!(run("Something else"), None);
        // Any other command is none, whatever its title says.
        let titled = |id, provider| {
            let info = info(id, provider, "Shortcut: Home");
            own_name(&info, Language::En)
        };
        let list = titled("desk.shortcuts.list", "desk.shortcuts");
        assert_eq!(
            list.as_deref(),
            Some("Shortcuts: List the person's shortcuts")
        );
        assert_eq!(titled("desk.shortcuts.run-1", "desk.work"), None);
    }

    #[test]
    fn a_commands_message_is_its_id_in_camel_case() {
        for (id, message) in [
            ("desk.work.open", "core.commands.desk.work.open"),
            ("desk.apple-mail.find", "core.commands.desk.appleMail.find"),
            ("desk.a-b-c.d-e", "core.commands.desk.aBC.dE"),
            ("desk.odd-", "core.commands.desk.odd"),
            ("", "core.commands."),
        ] {
            assert_eq!(name_id(id), message);
        }
    }
}
