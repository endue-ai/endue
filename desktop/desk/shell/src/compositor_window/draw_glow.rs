//! A window Eris or an agent at work is at, lit from outside its frame as brightly as the page
//! says (ADR 0271), in whose colour it is (ADR 0775); and round the rim of one she uses, while the
//! page lets it run (`DeskReport::light_runs`), the light a lap in [`LAP_MS`] on the window
//! manager's clock (ADR 0760). The shell draws frame after frame while it runs, and none for it
//! once it stops (`CompositorWindow::tick`). A clock a check holds holds the light too. A window a
//! sweep picked has its ring (ADR 0565), in the window's group at the zoom it is drawn at, so a
//! zoom, a pan or a move takes it along in the same frame.
//!
//! [`LAP_MS`]: desk_compositor::LAP_MS

use std::time::{Duration, Instant};

use desk_compositor::convert::millis;
use desk_compositor::{Chrome, LitBy, Scene, SceneError, WindowChrome, light_at};
use desk_wm::HostWindow;

use super::hosted::Hosted;

/// Light window `w`, drawn as `made`, and ring it if picked, as the page's last report says.
pub(super) fn lit(
    scene: &mut Scene,
    chrome: &mut Chrome,
    made: &WindowChrome,
    w: &HostWindow,
    hosted: &Hosted,
) -> Result<(), SceneError> {
    let Some(report) = hosted.report() else {
        return Ok(());
    };
    if report.picks(&w.id) {
        chrome.picked(scene, made, desk_compositor::convert::single(w.zoom))?;
    }
    let (level, by) = report.glow_of(&w.id);
    chrome.glow(scene, made, level, by)?;
    // Her gold runs round her windows only: an agent's window keeps its glow (ADR 0775).
    if by == LitBy::Eris && report.light_runs() {
        // Before the clock's start, or not a number, is its start; past what a duration holds, the end.
        let since = hosted.ms(Instant::now()).max(0.0) / 1000.0;
        let since = Duration::try_from_secs_f64(since).unwrap_or(Duration::MAX);
        chrome.glow_light(scene, made, level, light_at(millis(since)))?;
    }
    Ok(())
}

#[cfg(test)]
#[path = "draw_picked_tests.rs"]
mod picked_tests;
