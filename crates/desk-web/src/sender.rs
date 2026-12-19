//! Who a frame is: the shell's runtime on `desk-app://app/`, one app on its surface host of
//! `desk-app-surface` (#36), the palette, or nobody the desk knows. The CEF shell takes a
//! bridge call's caller from this, never from the call (#43). The palette's page loads from the
//! same `desk-app://app/` as the runtime. The browser process sets the window's identity ([`Role`],
//! #45), and the URL identifies the desk's own page within it. Those are the desk's system surfaces
//! ([`System`], #55, ADR 0160). The compositor's system parts have stable ids too ([`PARTS`]).

use crate::app_scheme::hosts::Host;

mod hud;
mod system;
pub use hud::{HUD_PAGE, is_hud_page};
pub use system::{Level, PARTS, System, SystemPart, part};

/// The runtime's caller id (desk-boot's `RUNTIME_CALLER`).
pub const RUNTIME: &str = "desk";
/// The palette window's fixed caller: one segment, so no installed app can have it.
pub const PALETTE: &str = "palette";

/// The commands of each window, as the Tauri shell's capabilities allowed them (its
/// `capabilities/*.json`, deleted with it when Stage 1 of #32 ended).
const MAIN_COMMANDS: &[&str] = &[
    "desk_ready",
    "desk_start",
    "eris_voice",
    // Eris heard and spoken through endue AI while signed in (ADR 0515); the token stays in the core.
    "eris_cloud_voice",
    "desk_relaunch",
    "desk_trace",
    "take_open_files",
    // The name the desk gives a file it opens: links followed, the home folder as `~` (#162).
    "real_path",
    "desk_crash",
    "take_last_crash",
    // Whether crash reports go to endue, and the crash card's answer (ADR 0826).
    "crash_upload",
    // desk.cli.install: put the packaged endue command on PATH (ADR 0446).
    "cli_install",
    "palette_reveal_main",
    "app:dialog|open",
    // The answer to a quit the person asked for: asking about unsaved changes, quit or stay (#163).
    "desk_quit",
    "desk_login", // what desk.login.start is: the shell registers the desk to match (#237)
    // A notice for the OS's notifications while endue is out of sight (#306).
    "desk_notice_post",
    // Compositor mode (#52, #81): the desk the runtime keeps; captures and counts for checks in
    // development builds. Input (#56): the keymap's entries and the page's focus; events fed to the
    // window's input and where input goes, for checks in development builds.
    "compositor_desk",
    "compositor_capture",
    "compositor_stats",
    "compositor_keys",
    "compositor_focus",
    "compositor_input",
    "compositor_input_state",
    // A method CEF calls panics on purpose, for a check in development builds (ADR 0429).
    "compositor_panic",
    // The window manager (#80): a press the page found starts a gesture, a window command; the
    // runtime's edits of its state and what desk.windows.list answers (#83).
    "compositor_grab",
    "compositor_wm",
    "compositor_edit",
    "compositor_snapshot",
    // The desk's window commands on a window out of the canvas move its OS window (ADR 0294).
    "app_window",
    // What Eris's HUD over other apps shows, and putting it back at the top (ADR 0604).
    "eris_hud",
    // Her threads that leave the desk, which the overlay over other apps draws on (ADR 0790).
    "eris_threads",
    // A desk.edit.* command: the Edit menu's command where the keys are (ADR 0296).
    "compositor_edit_command",
    // Accessibility (#57): the tree the platform adapter has, and a screen reader's request, for
    // checks in development builds.
    "compositor_a11y",
    // The window manager's clock held at a time a check chooses (#54, development builds).
    "compositor_clock",
    // The main window closed, minimized or brought back as a person does it, for checks of a desk
    // out of sight (#155, development builds).
    "compositor_window",
];
const PALETTE_COMMANDS: &[&str] = &[
    "palette_hide",
    "palette_reveal_main",
    "palette_prepare_main",
    "palette_present",
];
/// Which of the shell's windows a browser is, set by the browser process when it makes the browser.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Role {
    /// The desk itself: the runtime and its app frames.
    Main,
    /// Search endue over every app (`?view=palette`).
    Palette,
    /// The computer-use banner (ADR 0120): an app page without the bridge.
    Banner,
    /// Eris's HUD over other apps (ADR 0604): an app page without the bridge, with its commands.
    Hud,
}

/// The origin a frame belongs to, as the bridge sees it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Sender {
    /// The shell's own page: it hosts apps and may call for one it names.
    Runtime,
    /// The palette window's page: it calls as `palette`.
    Palette,
    /// An app's frame: it calls as itself, whatever it claims.
    App(String),
    /// Eris's HUD's page in its window: no bridge, only the HUD's commands.
    Hud,
    /// Anything else: no bridge.
    Unknown,
}

impl Sender {
    /// The sender of a frame at `url`, from the URL alone.
    pub fn of(url: &str) -> Self {
        if let Some(rest) = url.strip_prefix("desk-app://") {
            let host = rest.split(['/', '?', '#']).next().unwrap_or_default();
            return if host == "app" {
                Self::Runtime
            } else {
                Self::Unknown
            };
        }
        let host = url
            .strip_prefix("desk-app-surface://")
            .or_else(|| url.strip_prefix("http://desk-app-surface."))
            .map(|rest| rest.split(['/', '?', '#', ':']).next().unwrap_or_default());
        match Host::parse(host) {
            Some(Host::Surface { app, .. }) => Self::App(app),
            _ => Self::Unknown,
        }
    }

    /// The sender of a frame at `url` in a browser of `role`: the desk's own page in the palette
    /// is that window, never the runtime; app frames are themselves anywhere.
    pub fn in_role(role: Role, url: &str) -> Self {
        match (role, Self::of(url)) {
            (Role::Main, sender) => sender,
            (Role::Palette, Self::Runtime) => Self::Palette,
            (Role::Banner, Self::Runtime) => Self::Unknown,
            (Role::Hud, _) if hud::is_hud_page(url) => Self::Hud,
            (Role::Hud, Self::Runtime) => Self::Unknown,
            (_, sender) => sender,
        }
    }

    /// The caller a bridge call from this sender runs as, `named` being the caller the call names:
    /// the runtime may call for an app it hosts. The palette and apps use their own identities.
    pub fn caller(&self, named: Option<&str>) -> Option<String> {
        match self {
            Self::Runtime => Some(named.unwrap_or(RUNTIME).to_owned()),
            Self::Palette => Some(PALETTE.to_owned()),
            Self::App(id) => Some(id.clone()),
            Self::Hud | Self::Unknown => None,
        }
    }

    /// Whether this sender may use the shell's own command `cmd` (`desk_ready`, `palette_hide`, …).
    pub fn may(&self, cmd: &str) -> bool {
        let allowed = match self {
            Self::Runtime => MAIN_COMMANDS,
            Self::Palette => PALETTE_COMMANDS,
            Self::Hud => hud::HUD_COMMANDS,
            Self::App(_) | Self::Unknown => &[],
        };
        allowed.contains(&cmd)
    }
}

#[cfg(test)]
mod tests {
    use super::{Role, Sender};

    #[test]
    fn the_runtime_may_name_a_caller_and_an_app_never_can() {
        let runtime = Sender::of("desk-app://app/index.html");
        assert_eq!(runtime, Sender::Runtime);
        assert_eq!(runtime.caller(None).as_deref(), Some("desk"));
        assert_eq!(
            runtime.caller(Some("endue.notes")).as_deref(),
            Some("endue.notes")
        );
        assert!(runtime.may("desk_ready"));

        let app = Sender::of("desk-app-surface://main.endue-notes/endue.notes/ui/index.html");
        assert_eq!(app, Sender::App("endue.notes".to_owned()));
        assert_eq!(app.caller(Some("desk")).as_deref(), Some("endue.notes"));
        assert!(!app.may("desk_ready"));
        assert_eq!(
            Sender::of(
                "http://desk-app-surface.main.endue-notes.localhost/endue.notes/ui/index.html"
            ),
            Sender::App("endue.notes".to_owned())
        );
    }

    #[test]
    fn other_pages_get_no_bridge() {
        for url in [
            "https://example.com/",
            "desk-app://evil/index.html",
            "desk-app-surface://localhost/endue.palette/ui/index.html",
            "desk-app-surface://nope/x",
            "about:blank",
            "",
        ] {
            let sender = Sender::of(url);
            assert_eq!(sender, Sender::Unknown, "{url}");
            assert_eq!(sender.caller(Some("desk")), None, "{url}");
        }
    }

    #[test]
    fn the_palette_is_its_window_never_its_url() {
        // The main window's page is the runtime whatever view its URL asks for.
        let url = "desk-app://app/index.html?view=palette";
        assert_eq!(Sender::in_role(Role::Main, url), Sender::Runtime);
        // The palette window's page calls as `palette`, whatever caller it names.
        let palette = Sender::in_role(Role::Palette, url);
        assert_eq!(palette, Sender::Palette);
        assert_eq!(palette.caller(Some("desk")).as_deref(), Some("palette"));
        assert_eq!(palette.caller(None).as_deref(), Some("palette"));
        // The floating Eris's view is gone (ADR 0204): in the main window it is the runtime's page.
        let eris = Sender::in_role(Role::Main, "desk-app://app/index.html?view=eris");
        assert_eq!(eris, Sender::Runtime);
        // An app frame is itself in any window; other pages get nothing anywhere.
        let frame = "desk-app-surface://main.endue-notes/endue.notes/ui/index.html";
        for role in [Role::Main, Role::Palette, Role::Banner] {
            assert_eq!(
                Sender::in_role(role, frame),
                Sender::App("endue.notes".to_owned()),
                "{role:?}"
            );
            assert_eq!(
                Sender::in_role(role, "https://example.com/"),
                Sender::Unknown,
                "{role:?}"
            );
            assert_eq!(
                Sender::in_role(
                    role,
                    "desk-app-surface://localhost/_desk/palette/index.html"
                ),
                Sender::Unknown,
                "{role:?}"
            );
        }
        // The banner never has the desk's page; if it had, it would get no bridge.
        assert_eq!(
            Sender::in_role(Role::Banner, "desk-app://app/index.html"),
            Sender::Unknown
        );
    }

    #[test]
    fn each_window_has_the_commands_its_tauri_capability_had() {
        let runtime = Sender::Runtime;
        for cmd in [
            "desk_ready",
            "take_open_files",
            "real_path",
            "app:dialog|open",
            "palette_reveal_main",
            "desk_quit",
        ] {
            assert!(runtime.may(cmd), "{cmd}");
        }
        // Only the desk's page names files for its buffers.
        assert!(!Sender::App("endue.notes".into()).may("real_path"));
        // Only the desk's page answers a quit: an app cannot quit the desk or hold its quit.
        assert!(!Sender::App("endue.notes".into()).may("desk_quit"));
        assert!(!Sender::Palette.may("desk_quit"));
        assert!(!runtime.may("palette_hide"));
        assert!(!runtime.may("app:eris-window|drag"));
        // Compositor mode (#52, #81): the shell page publishes its desk; nobody else does.
        assert!(
            !runtime.may("compositor_layout"),
            "the frames' report is gone"
        );
        for cmd in [
            "eris_voice",
            "eris_cloud_voice",
            "compositor_desk",
            "compositor_capture",
            "compositor_stats",
            "compositor_keys",
            "compositor_focus",
            "compositor_input",
            "compositor_input_state",
            "compositor_panic",
            "compositor_grab",
            "compositor_wm",
            "app_window",
            "compositor_edit_command",
            "compositor_a11y",
            "compositor_clock",
            "compositor_window",
        ] {
            assert!(runtime.may(cmd), "{cmd}");
            assert!(!Sender::App("endue.notes".into()).may(cmd), "{cmd}");
            assert!(!Sender::Palette.may(cmd), "{cmd}");
        }
        let palette = Sender::Palette;
        for cmd in [
            "palette_hide",
            "palette_present",
            "palette_reveal_main",
            "palette_prepare_main",
        ] {
            assert!(palette.may(cmd), "{cmd}");
        }
        for cmd in [
            "desk_ready",
            "desk_relaunch",
            "app:dialog|open",
            "take_open_files",
            "cli_install",
        ] {
            assert!(!palette.may(cmd), "{cmd}");
        }
        // The floating Eris's commands went with her window (ADR 0204).
        for cmd in ["state", "dismiss", "expand", "drag", "reveal_main"] {
            let gone = format!("app:eris-window|{cmd}");
            for sender in [Sender::Runtime, Sender::Palette] {
                assert!(!sender.may(&gone), "{gone}");
            }
        }
        for sender in [Sender::App("endue.notes".to_owned()), Sender::Unknown] {
            assert!(!sender.may("desk_ready"));
            assert!(!sender.may("palette_hide"));
        }
    }
}
