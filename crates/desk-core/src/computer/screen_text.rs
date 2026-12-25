//! computer.screen.text and computer.apps.installed: what a picture and the running apps do not say.
//! The words on the screen are read on this computer by the system's own text recognition, from the
//! same picture anyone would get (`pictures`, ADR 0898), for an app that tells accessibility
//! nothing. An app is found by what the person calls it, running or not (ADR 0899).

use desk_bridge::{
    ComputerAppsInstalledParams, ComputerAppsInstalledResult, ComputerInstalledApp,
    ComputerScreenTextParams, ComputerScreenTextResult, ComputerTextLine,
};
use desk_computer::apps::named;

use super::looks::Saw;
use super::map;
use super::read::holds;
use crate::handler::{Answer, Core, json, sys_error};
use crate::perm::Target;

/// The most lines answered.
const LINES: usize = 500;
/// The apps answered without a limit.
const APPS: usize = 10;

impl Core {
    pub(crate) fn computer_screen_text(
        &self,
        caller: &str,
        params: ComputerScreenTextParams,
    ) -> Answer {
        let (computer, capture) = self.capture(caller, &params.scope, params.target.as_ref())?;
        let asker = self.looker(caller, params.invocation_id.as_deref())?;
        let shown = self.picture(caller, computer.as_ref(), &capture, &[])?;
        let mut lines = computer.read_text(&shown.shot).map_err(sys_error)?;
        let plain = || (capture, shown.plain.as_ref().unwrap_or(&shown.shot).clone());
        let saw = Saw {
            picture: asker.is_some().then(plain),
            ..Saw::default()
        };
        self.looked(asker.as_ref(), computer.as_ref(), saw);
        let truncated = lines.len() > LINES;
        lines.truncate(LINES);
        json(ComputerScreenTextResult {
            lines: lines
                .into_iter()
                .map(|line| ComputerTextLine {
                    text: line.text,
                    frame: map::rect(line.frame),
                    confidence: line.confidence.map(|sure| sure.clamp(0.0, 1.0)),
                })
                .collect(),
            bounds: map::rect(shown.shot.bounds),
            truncated,
            hidden: (!shown.hidden.is_empty()).then_some(shown.hidden),
        })
    }

    pub(crate) fn computer_installed(
        &self,
        caller: &str,
        params: ComputerAppsInstalledParams,
    ) -> Answer {
        let computer = self.seeing(caller, &params.scope, Target::None)?;
        let running = computer.apps().map_err(sys_error)?;
        let installed = self.apps_installed(computer.as_ref()).map_err(sys_error)?;
        let limit = params
            .limit
            .map_or(APPS, |n| usize::try_from(n).unwrap_or(APPS));
        json(ComputerAppsInstalledResult {
            apps: named(installed, params.name.as_deref())
                .into_iter()
                .filter(|app| holds(&params.scope, Some(&app.bundle_id)))
                .take(limit)
                .map(|app| ComputerInstalledApp {
                    name: app.name().to_owned(),
                    running: running.iter().any(|one| app.is(one)),
                    bundle_id: app.bundle_id,
                })
                .collect(),
        })
    }
}
