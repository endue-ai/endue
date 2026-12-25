//! What the person sees, for the brain (ADR 0109, ADR 0124). brain.say may carry the runtime's
//! snapshot of the desk (`BrainDesk`): the screen and every window with the panes each shows, the
//! desktops, the windows closed recently and what the person can do. The core words it once, as the
//! first part of the turn's message, and names each app's tools beside its window, so the brain
//! can tell which app a request is for ("this", "here", "the window on the left") and hand it to
//! that app's commands. The words stay within BUDGET characters: each part has its share and,
//! cut short, ends with a line that names the command listing the rest, so the same desk always
//! gives the same words (desk_context_parts.rs). The person's line follows as its own part.

use desk_brain::{ContentPart, PERSON_SAYS, UserMessage};
use desk_bridge::{BrainDesk, BrainDeskDesktop, BrainDeskWindow};

#[path = "desk_context_parts.rs"]
mod parts;
use parts::{
    AFAR, ANSWERS, Part, about, afar, answers, capabilities, closed, elsewhere, pane, place, placed,
};

use crate::prompt_text::quoted;

/// The most tool names said beside one app; desk-tools lists the rest.
const NAMES: usize = 12;
/// The most characters the desk's words take (ADR 0124): about 2,000 tokens, and past them
/// her answers on screen (ADR 0875) and that the person writes from afar (ADR 0960).
pub(crate) const BUDGET: usize = 8_192 + ANSWERS + AFAR;
/// The screen's share of it; desk_context_parts.rs has the other parts' (the first and the last
/// line take the rest).
const SCREEN: usize = 3_840;

/// What the person said, and the desk they saw as they said it.
#[derive(Clone, Copy)]
pub(crate) struct Line<'a> {
    pub text: &'a str,
    /// What was said before it, for a turn that runs beside one that holds the conversation's
    /// session (ADR 0727): the brain reads it first.
    pub primer: Option<&'a str>,
    /// The person's requests still going in other sessions, which this line may follow (ADR
    /// 0779): read wherever the line runs.
    pub going: Option<&'a str>,
    pub language: Option<crate::language::Language>,
    pub desk: Option<&'a BrainDesk>,
    /// What the person handed her with it (ED-12), read.
    pub attached: &'a [crate::attachments::Attached],
    /// Said aloud, its answer heard (ADR 0881).
    pub spoken: bool,
}

/// What came with a line: the desk the person saw, what they attached, whether the person said
/// it, and the language Eris answers in.
pub(crate) struct Said {
    pub desk: Option<BrainDesk>,
    pub attached: Vec<crate::attachments::Attached>,
    pub person: bool,
    /// The line as the person said or typed it, on the person's turn alone (ADR 0867).
    pub own: Option<String>,
    pub language: Option<crate::language::Language>,
    /// What was said before it, for when the turn has to run beside another (ADR 0727).
    pub primer: Option<String>,
    /// The person's requests still going, by turn, for the brain to follow one (ADR 0779).
    pub going: Option<String>,
    /// The turn it follows (ADR 0779).
    pub after: Option<String>,
    /// The person said it aloud and hears the answer (ADR 0881).
    pub spoken: bool,
    /// The conversation it was said in, whose folder the turn works in (ADR 0892).
    pub conversation: Option<String>,
}

/// A turn's message: the desk's words (`desk`, when there are any for the line), which end where the
/// person's begin (`PERSON_SAYS`), then the line, then what the person attached to it (`attached`,
/// ED-12).
pub(crate) fn message(text: &str, desk: Option<String>, attached: Vec<ContentPart>) -> UserMessage {
    let desk = desk.map(|words| match words.ends_with(PERSON_SAYS) {
        true => words,
        false => format!("{words}\n{PERSON_SAYS}"),
    });
    UserMessage {
        role: Default::default(),
        content: desk
            .into_iter()
            .chain([text.to_owned()])
            .map(ContentPart::text)
            .chain(attached)
            .collect(),
    }
}

/// The desktop in front, with its position from 1, when the snapshot names the desktops.
fn current(desk: &BrainDesk) -> Option<(usize, &BrainDeskDesktop)> {
    let list = desk.desktops.as_deref()?;
    let at = list.iter().position(|d| d.current == Some(true))?;
    Some((at + 1, &list[at]))
}

/// Whether the person sees a window now, or could from the drawer: not one on another desktop. A
/// window popped out into an OS window of its own is on screen whatever desktop is in front.
fn on_screen(window: &BrainDeskWindow, here: Option<&str>) -> bool {
    if window.out.is_some() {
        return true;
    }
    match (here, window.desktop.as_deref()) {
        (Some(here), Some(desktop)) => window.hidden == Some(true) || here == desktop,
        _ => true,
    }
}

/// The apps the desk shows, each once: the focused window's first, then the other windows' on
/// screen front to back, then those put away in the drawer, then those on the other desktops.
pub(crate) fn apps(desk: &BrainDesk) -> Vec<String> {
    let here = current(desk).map(|(_, d)| d.id.as_str());
    let windows = &desk.windows;
    let shown = |w: &&BrainDeskWindow| on_screen(w, here) && w.hidden != Some(true);
    let named = |w: &&BrainDeskWindow| {
        desk.about
            .as_ref()
            .is_some_and(|a| a.windows.contains(&w.id))
    };
    let focused = windows
        .iter()
        .filter(named)
        .chain(windows.iter().filter(|w| w.focused == Some(true)));
    let hidden = windows.iter().filter(|w| w.hidden == Some(true));
    let elsewhere = windows.iter().filter(|w| !on_screen(w, here));
    let mut out: Vec<String> = Vec::new();
    let all = focused.chain(windows.iter().filter(shown)).chain(hidden);
    for window in all.chain(elsewhere) {
        for app in window.panes.iter().filter_map(|p| p.app.as_deref()) {
            if !out.iter().any(|seen| seen == app) {
                out.push(app.to_owned());
            }
        }
    }
    out
}

/// The desk in words: the windows on screen, each where it is and with the tools of each app the
/// first time it appears; then the other desktops, the windows closed recently and what the person
/// can do. `tools_of` names an app's tools (none when not routed).
pub(crate) fn render(desk: &BrainDesk, tools_of: &dyn Fn(&str) -> Vec<String>) -> String {
    let mut out = String::from(
        "[The desk as the person sees it while saying the line below. Use it to tell which \
         app a request is for: \"this\", \"here\" or \"the window on the left\" mean a window \
         listed here, the focused one first. Hand the work to that app's tools.]\n",
    );
    out.push_str(&about(desk));
    out.push_str(&screen(desk, tools_of));
    out.push_str(&answers(desk));
    out.push_str(&elsewhere(desk));
    out.push_str(&closed(desk));
    out.push_str(&capabilities(desk.capabilities.as_ref()));
    out.push_str(&afar(desk));
    out.push_str(PERSON_SAYS);
    debug_assert!(
        out.chars().count() <= BUDGET,
        "the parts' shares fit the budget"
    );
    out
}

/// The desktop in front: one line per window and, the first time an app appears, its tools.
fn screen(desk: &BrainDesk, tools_of: &dyn Fn(&str) -> Vec<String>) -> String {
    let (sw, sh) = (desk.screen.w, desk.screen.h);
    let here = current(desk);
    let windows: Vec<&BrainDeskWindow> = (desk.windows.iter())
        .filter(|w| on_screen(w, here.map(|(_, d)| d.id.as_str())))
        .collect();
    let mut head = format!("Screen {sw}×{sh}");
    if let Some((at, d)) = here {
        let count = desk.desktops.as_ref().map_or(0, Vec::len);
        head.push_str(&format!(
            ", desktop {} ({at} of {count}) in front",
            quoted(&d.name)
        ));
    }
    head.push_str(&match windows.len() {
        0 => ", no windows open.".to_owned(),
        n => format!(", {n} window(s), front to back:"),
    });
    let mut part = Part::new(SCREEN, head);
    let mut said: Vec<String> = Vec::new();
    for window in windows {
        let on_desk = window.hidden != Some(true) && window.out.is_none();
        let place = on_desk.then(|| place(window, sw, sh));
        let mut lines = vec![format!("- {}", line(window, place))];
        let mut new: Vec<String> = Vec::new();
        for app in window.panes.iter().filter_map(|p| p.app.as_deref()) {
            if said.iter().chain(&new).any(|s| s == app) {
                continue;
            }
            new.push(app.to_owned());
            let names = tools_of(app);
            if names.is_empty() {
                continue;
            }
            let more = names.len().saturating_sub(NAMES);
            let mut listed = names.into_iter().take(NAMES).collect::<Vec<_>>().join(", ");
            if more > 0 {
                listed.push_str(&format!(" and {more} more (desk-tools)"));
            }
            lines.push(format!("  {app} tools: {listed}"));
        }
        if part.add(&lines) {
            said.extend(new);
        }
    }
    part.end("desk.windows.list")
}

/// One window: its panes, its state, and where it is (`place`, for one on screen).
fn line(window: &BrainDeskWindow, place: Option<&str>) -> String {
    let panes: Vec<String> = window.panes.iter().map(pane).collect();
    let mut text = format!("{}: {}", window.id, panes.join(" | "));
    let mut flags = Vec::new();
    if window.focused == Some(true) {
        flags.push("focused".to_owned());
    }
    flags.extend(placed(window));
    if window.pinned == Some(true) {
        flags.push("pinned".to_owned());
    }
    if window.hidden == Some(true) {
        flags.push("put away in the drawer".to_owned());
    }
    if window.out.is_some() {
        flags.push("popped out into its own OS window".to_owned());
    }
    if !flags.is_empty() {
        text.push_str(&format!(" ({})", flags.join(", ")));
    }
    if let Some(place) = place {
        text.push_str(&format!(", {place}"));
    }
    let (x, y, w, h) = (window.x, window.y, window.w, window.h);
    text.push_str(&format!(", at {x},{y} size {w}×{h}"));
    text
}

#[cfg(test)]
mod tests {
    use super::*;
    use desk_bridge::{BrainDeskPane, BrainDeskResponsiveness, BrainDeskSize};

    fn window(id: &str, rect: (i64, i64, u64, u64), app: Option<&str>) -> BrainDeskWindow {
        BrainDeskWindow {
            id: id.to_owned(),
            x: rect.0,
            y: rect.1,
            w: rect.2,
            h: rect.3,
            z: None,
            state: None,
            fill: None,
            floating: None,
            pinned: None,
            focused: None,
            hidden: None,
            desktop: None,
            out: None,
            panes: vec![BrainDeskPane {
                id: None,
                view: app.map_or("launcher".to_owned(), |p| format!("app:{p}")),
                app: app.map(str::to_owned),
                title: app.map(|p| p.trim_start_matches("endue.").to_owned()),
                focused: None,
                asleep: None,
                responsiveness: None,
            }],
        }
    }

    fn desk(windows: Vec<BrainDeskWindow>) -> BrainDesk {
        BrainDesk {
            screen: BrainDeskSize { w: 1440, h: 900 },
            windows,
            desktops: None,
            closed: None,
            capabilities: None,
            about: None,
            afar: None,
            answers: None,
        }
    }

    #[test]
    fn the_focused_app_comes_first_then_front_to_back_then_the_drawer() {
        let mut mail = window("mail", (0, 0, 400, 300), Some("endue.mail"));
        mail.hidden = Some(true);
        let notes = window("notes", (40, 60, 600, 400), Some("endue.notes"));
        let mut git = window("git", (720, 60, 680, 760), Some("endue.git"));
        git.focused = Some(true);
        let empty = window("window-1", (300, 300, 480, 320), None);
        let apps = apps(&desk(vec![mail, notes, empty, git]));
        assert_eq!(apps, ["endue.git", "endue.notes", "endue.mail"]);
    }

    #[test]
    fn each_window_says_where_it_is_and_each_app_its_tools_once() {
        let mut git = window("git", (720, 60, 680, 760), Some("endue.git"));
        git.focused = Some(true);
        git.panes[0].focused = Some(true);
        let mut notes = window("notes", (40, 60, 600, 400), Some("endue.notes"));
        notes.floating = Some(true);
        let again = window("git-2", (2000, 0, 300, 300), Some("endue.git"));
        let mut mail = window("mail", (200, 120, 560, 400), Some("endue.mail"));
        mail.hidden = Some(true);
        let tools = |app: &str| match app {
            "endue.git" => vec!["endue_git_state".to_owned(), "endue_git_diff".to_owned()],
            "endue.mail" => vec!["endue_mail_latest".to_owned()],
            _ => Vec::new(),
        };
        let text = render(&desk(vec![git, notes, again, mail]), &tools);
        let lines: Vec<&str> = text.lines().collect();
        assert!(lines[0].starts_with("[The desk as the person sees it"));
        assert_eq!(
            &lines[1..],
            [
                "Screen 1440×900, 4 window(s), front to back:",
                "- git: \"git\" (endue.git) [in use] (focused), right, at 720,60 size 680×760",
                "  endue.git tools: endue_git_state, endue_git_diff",
                "- notes: \"notes\" (endue.notes) (floating), top left, at 40,60 size 600×400",
                "- git-2: \"git\" (endue.git), off screen, at 2000,0 size 300×300",
                "- mail: \"mail\" (endue.mail) (put away in the drawer), at 200,120 size 560×400",
                "  endue.mail tools: endue_mail_latest",
                "[The person says:]",
            ]
        );
    }

    #[test]
    fn a_window_popped_out_is_on_screen_whatever_desktop_is_in_front() {
        let mut terminal = window("terminal", (100, 100, 500, 300), Some("endue.terminal"));
        terminal.desktop = Some("1".to_owned());
        terminal.out = serde_json::from_str(r#"{"x":1200,"y":400,"w":720,"h":450}"#).ok();
        let mut d = desk(vec![terminal]);
        let two = r#"[{"id":"1","name":"1"},{"id":"2","name":"2","current":true}]"#;
        d.desktops = serde_json::from_str(two).ok();
        let text = render(&d, &|_| Vec::new());
        let line =
            "- terminal: \"terminal\" (endue.terminal) (popped out into its own OS window), at";
        assert!(text.contains(line), "{text}");
        assert!(text.contains("- \"1\" (desktop 1): no windows"), "{text}");
        assert_eq!(apps(&d), ["endue.terminal"]);
    }

    #[test]
    fn an_empty_desk_says_so_and_a_long_tool_list_points_at_desk_tools() {
        let text = render(&desk(Vec::new()), &|_| Vec::new());
        assert!(text.contains("Screen 1440×900, no windows open.\n"));
        let many = |_: &str| (0..15).map(|n| format!("t{n}")).collect();
        let text = render(&desk(vec![window("a", (0, 0, 10, 10), Some("x.y"))]), &many);
        assert!(text.contains(
            "x.y tools: t0, t1, t2, t3, t4, t5, t6, t7, t8, t9, t10, t11 and 3 more (desk-tools)\n"
        ));
    }

    #[test]
    fn a_pane_whose_frame_stopped_answering_says_so_and_names_what_acts_on_it() {
        let mut notes = window("notes", (40, 60, 600, 400), Some("endue.notes"));
        notes.panes[0].responsiveness = Some(BrainDeskResponsiveness::Late);
        let mut git = window("git", (720, 60, 680, 760), Some("endue.git"));
        git.panes[0].responsiveness = Some(BrainDeskResponsiveness::Stopped);
        let text = render(&desk(vec![notes, git]), &|_| Vec::new());
        assert!(text.contains(
            "- notes: \"notes\" (endue.notes) [not responding: desk.frames.wait or desk.frames.stop], "
        ));
        assert!(text.contains("- git: \"git\" (endue.git) [stopped: desk.frames.reload], "));
    }

    #[test]
    fn a_launcher_pane_shows_its_view() {
        let text = render(
            &desk(vec![window("window-1", (500, 300, 480, 320), None)]),
            &|_| Vec::new(),
        );
        assert!(text.contains("- window-1: launcher, centre, at 500,300 size 480×320\n"));
    }

    #[test]
    fn a_window_on_another_desktop_comes_after_those_on_screen_and_says_no_place() {
        let mut git = window("git", (720, 60, 680, 760), Some("endue.git"));
        git.desktop = Some("2".to_owned());
        let mut notes = window("notes", (40, 60, 600, 400), Some("endue.notes"));
        notes.desktop = Some("1".to_owned());
        let mut desk = desk(vec![notes, git]);
        desk.desktops = Some(vec![
            BrainDeskDesktop {
                id: "1".to_owned(),
                name: "Mail".to_owned(),
                current: None,
                pan: None,
            },
            BrainDeskDesktop {
                id: "2".to_owned(),
                name: "Code".to_owned(),
                current: Some(true),
                pan: None,
            },
        ]);
        assert_eq!(apps(&desk), ["endue.git", "endue.notes"]);
        let text = render(&desk, &|_| Vec::new());
        assert!(text.contains("desktop \"Code\" (2 of 2) in front, 1 window(s), front to back:\n"));
        assert!(text.contains("- \"Mail\" (desktop 1): notes: \"notes\" (endue.notes), at 40,60 "));
    }

    #[test]
    fn a_window_says_how_it_is_placed_and_a_sleeping_pane_says_so() {
        use desk_bridge::{BrainDeskFill as Fill, BrainDeskWindowState as State};
        let mut mail = window("mail", (726, 0, 714, 900), Some("endue.mail"));
        (mail.state, mail.fill, mail.floating) =
            (Some(State::Snapped), Some(Fill::Left), Some(true));
        mail.panes[0].asleep = Some(true);
        let mut git = window("git", (0, 0, 1440, 900), Some("endue.git"));
        (git.state, git.fill, git.pinned) = (Some(State::Filled), Some(Fill::Full), Some(true));
        let mut notes = window("notes", (40, 60, 600, 400), Some("endue.notes"));
        notes.state = Some(State::Normal);
        let text = render(&desk(vec![git, mail, notes]), &|_| Vec::new());
        assert!(text.contains("- git: \"git\" (endue.git) (filling the screen, pinned), "));
        assert!(text.contains(
            "- mail: \"mail\" (endue.mail) [asleep until shown] (snapped to the left half), right, "
        ));
        assert!(text.contains("- notes: \"notes\" (endue.notes), top left, "));
    }
}
