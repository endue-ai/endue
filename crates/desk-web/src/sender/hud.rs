//! Eris's island over other apps (ADR 0604, ADR 0846): a small window of the shell showing her at
//! rest and what she heard and did while the person works elsewhere. Its page is on the shared app
//! host and gets no bridge to the core; in its own window it is [`super::Sender::Hud`], which may
//! only tell the shell it is ready, say its size, pick a choice, close, clear the marks that stay
//! (ADR 0787), open the desk from her (ADR 0832), take the keys for its field and give them back,
//! hand her the line typed in it, turn Listening on or off, and answer her question with a press
//! (ADR 0920). Nothing it may say moves its window.

/// The HUD's page: the one URL at which the HUD's window is the HUD.
pub const HUD_PAGE: &str = "desk-app-surface://localhost/endue.eris/ui/hud.html";

/// The shell's commands the HUD's page may use.
pub(super) const HUD_COMMANDS: &[&str] = &[
    "hud_ready",
    "hud_size",
    "hud_pick",
    "hud_close",
    "hud_unmark",
    "hud_open",
    "hud_type",
    "hud_say",
    "hud_listen",
    "hud_answer",
];

/// Whether `url` is the HUD's page, whatever its query and fragment.
pub fn is_hud_page(url: &str) -> bool {
    url.split(['?', '#']).next() == Some(HUD_PAGE)
}

#[cfg(test)]
mod tests {
    use super::super::{Role, Sender};
    use super::{HUD_COMMANDS, HUD_PAGE};

    #[test]
    fn only_the_hud_page_in_the_hud_window_is_the_hud() {
        assert_eq!(Sender::in_role(Role::Hud, HUD_PAGE), Sender::Hud);
        let opened = format!("{HUD_PAGE}?lang=ko#%7B%7D");
        assert_eq!(Sender::in_role(Role::Hud, &opened), Sender::Hud);
        for role in [Role::Main, Role::Palette, Role::Banner] {
            assert_ne!(Sender::in_role(role, HUD_PAGE), Sender::Hud, "{role:?}");
        }
        for url in [
            "desk-app://app/index.html",
            "desk-app://app/index.html?view=palette",
            "desk-app-surface://localhost/endue.eris/ui/index.html",
            "desk-app-surface://localhost/endue.computer/ui/banner.html",
            "desk-app-surface://localhost/endue.eris/ui/hud.html.evil",
            "https://example.com/endue.eris/ui/hud.html",
            "about:blank",
        ] {
            let sender = Sender::in_role(Role::Hud, url);
            assert_eq!(sender, Sender::Unknown, "{url}");
        }
    }

    #[test]
    fn the_hud_has_no_caller_and_only_its_own_commands() {
        let hud = Sender::Hud;
        assert_eq!(hud.caller(Some("desk")), None);
        assert_eq!(hud.caller(None), None);
        let others = [
            Sender::Runtime,
            Sender::Palette,
            Sender::App("endue.eris".to_owned()),
            Sender::Unknown,
        ];
        for cmd in HUD_COMMANDS {
            assert!(hud.may(cmd), "{cmd}");
            for other in &others {
                assert!(!other.may(cmd), "{other:?} {cmd}");
            }
        }
        for cmd in [
            "desk_ready",
            "eris_voice",
            "eris_hud",
            "palette_hide",
            "app_window",
            "desk_quit",
            "compositor_input",
        ] {
            assert!(!hud.may(cmd), "{cmd}");
        }
        // Clear on the marks that stay, a press on her, its field and Listening are its own.
        for own in [
            "hud_unmark",
            "hud_open",
            "hud_type",
            "hud_say",
            "hud_listen",
            "hud_answer",
        ] {
            assert!(hud.may(own), "{own}");
        }
        // Nothing moves the island (ADR 0846), and the way to talk to her opens no desk: the
        // commands that did are gone.
        for gone in ["hud_move", "hud_drop", "hud_reset", "hud_talk"] {
            assert!(!hud.may(gone), "{gone}");
        }
        // The runtime alone says what the HUD shows, and which of her threads leave the desk.
        assert!(Sender::Runtime.may("eris_hud"));
        assert!(!Sender::Palette.may("eris_hud"));
        assert!(Sender::Runtime.may("eris_threads"));
        for other in [
            Sender::Palette,
            Sender::Hud,
            Sender::App("endue.eris".to_owned()),
        ] {
            assert!(!other.may("eris_threads"), "{other:?}");
        }
    }
}
