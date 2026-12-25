//! What kind of app an act goes to (ADR 0896), where a key means more there than it says: Return
//! runs a line in a terminal and sends one in a messenger, and a delete key in a file manager moves
//! a file to the Trash. Told by the app's id, which a program cannot change while it runs: a bundle
//! id on macOS, an executable's name on Windows, a desktop file's on Linux.

use desk_computer::apps::App;

/// The kinds that change what a key costs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Kind {
    Terminal,
    /// A code editor, which holds a terminal in one of its panes.
    Editor,
    Messenger,
    Mail,
    Files,
    Other,
}

/// Parts of an app's id, lower case, and its kind; the first that the id holds decides.
const KINDS: [(Kind, &[&str]); 5] = [
    (
        Kind::Editor,
        &[
            "vscode",
            "vscodium",
            "code.exe",
            "cursor",
            "todesktop.230313mzl4w4u92",
            "windsurf",
            "dev.zed",
            "zed.exe",
            "jetbrains",
            "idea64",
            "pycharm",
            "webstorm",
            "com.apple.dt.xcode",
            "sublimetext",
            "android.studio",
        ],
    ),
    (
        Kind::Terminal,
        &[
            "com.apple.terminal",
            "iterm",
            "warp",
            "ghostty",
            "kitty",
            "alacritty",
            "wezterm",
            "hyper",
            "tabby",
            "rio",
            "org.gnome.terminal",
            "org.gnome.console",
            "org.gnome.ptyxis",
            "konsole",
            "xterm",
            "cmd.exe",
            "powershell",
            "pwsh",
            "conhost",
            "windowsterminal",
            "wt.exe",
            "wsl",
            "putty",
            "mintty",
            "com.apple.scripteditor",
        ],
    ),
    (
        Kind::Messenger,
        &[
            "mobilesms",
            "kakaotalk",
            "slack",
            "tinyspeck",
            "discord",
            "telegram",
            "keepcoder",
            "whatsapp",
            "signal-desktop",
            "whispersystems",
            "jp.naver.line",
            "line.exe",
            "messenger",
            "facebook.archon",
            "xinwechat",
            "wechat",
            "tencent.qq",
            "teams",
            "msteams",
            "viber",
            "skype",
            "us.zoom",
            "zoom.exe",
            "lark",
            "feishu",
            "dingtalk",
            "mattermost",
            "beeper",
            "element.im",
        ],
    ),
    (
        Kind::Mail,
        &[
            "com.apple.mail",
            "outlook",
            "olk.exe",
            "thunderbird",
            "readdle.spark",
            "smartemail",
            "airmail",
            "mimestream",
            "superhuman",
            "org.gnome.geary",
            "evolution",
        ],
    ),
    (
        Kind::Files,
        &[
            "com.apple.finder",
            "explorer.exe",
            "org.gnome.nautilus",
            "dolphin",
            "nemo",
            "thunar",
            "pathfinder",
            "forklift",
        ],
    ),
];

/// The kind of `app`: `Other` without an id, or with one no list holds.
pub(super) fn kind(app: Option<&App>) -> Kind {
    let Some(id) = app.and_then(|app| app.bundle_id.as_deref()) else {
        return Kind::Other;
    };
    let id = id.to_lowercase();
    KINDS
        .iter()
        .find(|(_, parts)| parts.iter().any(|part| holds(&id, part)))
        .map_or(Kind::Other, |(kind, _)| *kind)
}

/// Whether `id` holds `part`: anywhere for a long part, as a whole piece of the id for a short
/// one, so `rio` is not in `scenario`.
fn holds(id: &str, part: &str) -> bool {
    if part.len() > 5 || part.contains('.') {
        return id.contains(part);
    }
    id.split(|c: char| !c.is_alphanumeric())
        .any(|piece| piece.starts_with(part) && piece.len() <= part.len() + 3)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn of(id: &str) -> Kind {
        kind(Some(&App {
            pid: 1,
            name: "An app".to_owned(),
            bundle_id: Some(id.to_owned()),
            path: None,
            active: true,
            hidden: false,
            regular: true,
        }))
    }

    #[test]
    fn an_apps_id_says_its_kind_on_every_system() {
        for (id, expected) in [
            ("com.apple.Terminal", Kind::Terminal),
            ("com.googlecode.iterm2", Kind::Terminal),
            ("dev.warp.Warp-Stable", Kind::Terminal),
            ("WindowsTerminal.exe", Kind::Terminal),
            ("org.kde.konsole", Kind::Terminal),
            ("com.microsoft.VSCode", Kind::Editor),
            ("com.jetbrains.intellij", Kind::Editor),
            ("com.kakao.KakaoTalkMac", Kind::Messenger),
            ("com.apple.MobileSMS", Kind::Messenger),
            ("com.tinyspeck.slackmacgap", Kind::Messenger),
            ("com.microsoft.teams2", Kind::Messenger),
            ("msteams.exe", Kind::Messenger),
            ("slack.exe", Kind::Messenger),
            ("com.apple.mail", Kind::Mail),
            ("com.microsoft.Outlook", Kind::Mail),
            ("com.apple.finder", Kind::Files),
            ("explorer.exe", Kind::Files),
            ("com.apple.Safari", Kind::Other),
            ("com.example.scenario", Kind::Other),
            ("", Kind::Other),
        ] {
            assert_eq!(of(id), expected, "{id}");
        }
        assert_eq!(kind(None), Kind::Other);
    }
}
