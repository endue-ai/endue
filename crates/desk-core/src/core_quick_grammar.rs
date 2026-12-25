//! What the grammar makes of a line (ADR 0472): the command of desk-spoken's that maps to a row of the
//! catalogue, or the app that goes by the name a line only opens (ADR 0984, core_quick_open.rs).

use desk_intent::{Pick, Values};
use desk_spoken::{Command, Context, Lang, Parsed, SystemOp, WindowOp, languages, parse};

use crate::core_quick_open::Openable;
use crate::core_wish::Wish;
use crate::handler::Core;

/// The catalogue row a grammar command means, with its app and on or off; `None` for a command no
/// row does (brighter, a restart...), which goes on down the steps.
pub(crate) fn row_of(command: &Command) -> Option<(&'static str, Option<String>, Option<bool>)> {
    let row = |key| Some((key, None, None));
    match command {
        Command::System(op) => match op {
            SystemOp::VolumeUp => row("system.volume.up"),
            SystemOp::VolumeDown => row("system.volume.down"),
            SystemOp::Mute => row("system.mute"),
            SystemOp::DarkMode(true) => row("system.dark"),
            SystemOp::DarkMode(false) => row("system.light"),
            SystemOp::Lock => row("system.lock"),
            SystemOp::Screenshot => row("system.screenshot"),
            SystemOp::DoNotDisturb(on) => Some(("system.focus", None, Some(*on))),
            _ => None,
        },
        Command::SwitchApp(app) => Some(("computer.open", Some(app.name.clone()), None)),
        Command::Window(WindowOp::LeftHalf) => row("computer.place.left-half"),
        Command::Window(WindowOp::RightHalf) => row("computer.place.right-half"),
        Command::Window(WindowOp::Full) => row("computer.place.fill"),
        _ => None,
    }
}

impl Core {
    /// A command that maps to a row, or an app to open by its name; `desk` is the language the desk
    /// speaks.
    pub(crate) fn grammar_wish(
        &self,
        line: &str,
        desk: Lang,
        context: &Context,
        apps: &Openable<'_>,
    ) -> Option<Wish> {
        languages(line, desk).iter().find_map(|lang| {
            let wish = |pick| Wish::Act {
                pick,
                lang: *lang,
                windows: None,
            };
            let command = match parse(line, *lang, context) {
                Parsed::Command(command) if !matches!(command, Command::OpenApp(_)) => command,
                _ => return self.open_pick(line, *lang, apps).map(wish),
            };
            let (key, app, on) = row_of(&command)?;
            let row = self.quick.catalogue().row(key)?;
            Some(wish(Pick {
                key: row.key.clone(),
                command: row.command.clone(),
                args: row.fill(Values {
                    app: app.as_deref(),
                    on,
                    line,
                    ..Values::default()
                }),
                said: row.said(lang.code()).to_owned(),
            }))
        })
    }
}
