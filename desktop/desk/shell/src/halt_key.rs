//! The shortcut that stops everything (JV-10, ADR 0620): `Control+Alt+Escape` (⌃⌥⎋ on macOS)
//! unless `endue.eris.stop-all-shortcut` names another. The desk holds it whenever it runs, not
//! only while an agent acts as the computer's stop key; a press halts in the core directly, so it
//! works while the page is busy, and the runtime hears `brain.halted` and says what stopped.

use std::sync::Arc;

use desk_boot::report::Channel;
use desk_bridge::{BridgeEvent, BridgeRequest, BridgeResponse};
use desk_core::Core;
use serde_json::json;

use crate::host::Desk;
use crate::hotkeys::Action;
use crate::window::Shell;

/// The default: one hand on the left, away from Search Desk's and Eris's keys.
pub const DEFAULT: &str = "Control+Alt+Escape";
/// Whose setting it is, and its key: `endue.eris.stop-all-shortcut`.
const OWNER: &str = "endue.eris";
const KEY: &str = "stop-all-shortcut";

/// The shortcut in force: the setting's, else the default. A blank one does not count.
pub fn chosen(setting: Option<&str>) -> String {
    setting
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT)
        .to_owned()
}

/// Hold the shortcut and follow its setting. Call once the main window exists.
pub fn setup(shell: &mut Shell) {
    register(shell);
    if let Err(why) = watch(&shell.desk) {
        Channel::Shell
            .warn(format!(
                "stop everything: the setting is not followed ({why})"
            ))
            .say();
    }
}

/// A press: stop everything that acts for the person.
pub fn pressed(shell: &Shell) {
    let stopped = shell.desk.core.halt();
    Channel::Shell
        .info(format!(
            "stop everything: {} turns, {} routine runs, {} agent runs stopped",
            stopped.turns,
            stopped.routines.len(),
            stopped.agents.len()
        ))
        .say();
}

/// Hold the shortcut in force; say so when it cannot be had.
fn register(shell: &mut Shell) {
    let wanted = chosen(setting(&shell.desk.core).as_deref());
    if let Err(why) = shell.hotkeys.register(Action::StopAll, &wanted) {
        Channel::Shell
            .warn(format!(
                "stop everything: the shortcut {wanted} is unavailable ({why}); say \"stop everything\" or use Stop everything in Search Desk"
            ))
            .say();
    }
}

fn setting(core: &Core) -> Option<String> {
    let request = json!({ "id": 0, "method": "settings.get", "params": { "key": KEY } });
    let request: BridgeRequest = serde_json::from_value(request).ok()?;
    match core.handle(OWNER, request) {
        BridgeResponse::BridgeSuccess(answer) => {
            answer.result.get("value")?.as_str().map(str::to_owned)
        }
        BridgeResponse::BridgeFailure(_) => None,
    }
}

/// The setting changing while the desk runs.
fn watch(desk: &Arc<Desk>) -> std::io::Result<()> {
    let events = desk
        .core
        .events()
        .subscribe_to(|event| matches!(event, BridgeEvent::SettingsChanged(_)));
    let pump = desk.pump.clone();
    std::thread::Builder::new()
        .name("desk-stop-all-key".to_owned())
        .spawn(move || {
            for event in events {
                if let BridgeEvent::SettingsChanged(changed) = event
                    && changed.data.owner == OWNER
                    && changed.data.key == KEY
                {
                    pump.run(|shell, _| register(shell));
                }
            }
        })?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{DEFAULT, chosen};
    use crate::eris_window::shortcut;
    use crate::hotkeys::{PALETTE_DEFAULT, parse};

    #[test]
    fn the_setting_wins_and_a_blank_one_does_not_count() {
        assert_eq!(chosen(None), DEFAULT);
        assert_eq!(chosen(Some("  ")), DEFAULT);
        assert_eq!(chosen(Some(" Control+Shift+KeyQ ")), "Control+Shift+KeyQ");
    }

    #[test]
    fn the_default_parses_and_takes_no_other_default() {
        let stop = parse(DEFAULT).expect("the default is a shortcut");
        for other in [PALETTE_DEFAULT, shortcut::DEFAULT, "Escape"] {
            assert_ne!(stop.id(), parse(other).unwrap().id(), "{other}");
        }
    }
}
