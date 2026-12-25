//! What stays the person's on the screen (ADR 0461, ADR 0896): the system's password and permission
//! dialogs, password managers and the keychain, and the panes of the system's settings that guard
//! the computer. An agent's act that reaches one is refused before anyone is asked; opening the
//! pane for the person is not. A spoken command is the person's own act and does not come here.

use desk_computer::apps::App;
use desk_computer::ax::{Budget, ElementRef, Node, normalize_role};
use desk_computer::screen::WindowScope;
use desk_computer::{Action, Computer};

use super::act::Reach;
use crate::eris_front::secret;

/// What shows the system's password, permission and "do you want to open it" dialogs, by id, lower
/// case: macOS's own agents, and Windows's prompt for an administrator.
const DIALOGS: [&str; 12] = [
    "com.apple.securityagent",
    "com.apple.usernotificationcenter",
    "com.apple.localauthentication.uiagent",
    "com.apple.localauthenticationremoteservice",
    "com.apple.authenticationservicesagent",
    "com.apple.coreservices.uiagent",
    "com.apple.accessibility.universalaccessauthwarn",
    "com.apple.keychain-circle-notification",
    "com.apple.security.keychaincirclenotification",
    "consent.exe",
    "credentialuibroker.exe",
    "polkit-gnome-authentication-agent-1",
];

/// The system's settings, by id, lower case.
const SETTINGS: [&str; 2] = ["com.apple.systempreferences", "systemsettings.exe"];

/// The panes that guard the computer, as macOS names them in each language, without spaces or
/// punctuation: privacy and security, users, the login password and Touch ID, passwords, software
/// updates, the firewall, profiles, what others reach over the network, what starts at login, and
/// erasing the whole computer.
const PANES: &[&str] = &[
    "privacysecurity",
    "securityprivacy",
    "개인정보보호및보안",
    "보안및개인정보보호",
    "プライバシーとセキュリティ",
    "セキュリティとプライバシー",
    "隐私与安全性",
    "安全性与隐私",
    "隱私權與安全性",
    "confidentialitéetsécurité",
    "sécuritéetconfidentialité",
    "datenschutzsicherheit",
    "sicherheitdatenschutz",
    "privacidadyseguridad",
    "privacyesicurezza",
    "privacidadeesegurança",
    "usersgroups",
    "사용자및그룹",
    "ユーザとグループ",
    "用户与群组",
    "使用者與群組",
    "utilisateursetgroupes",
    "benutzergruppen",
    "touchidpassword",
    "touchid및암호",
    "touchidとパスワード",
    "触控id与密码",
    "touchid与密码",
    "touchidetmotdepasse",
    "touchidpasswort",
    "loginpassword",
    "로그인암호",
    "ログインパスワード",
    "登录密码",
    "motdepassedouverturedesession",
    "anmeldepasswort",
    "passwords",
    "암호",
    "パスワード",
    "密码",
    "motsdepasse",
    "passwörter",
    "softwareupdate",
    "소프트웨어업데이트",
    "ソフトウェアアップデート",
    "软件更新",
    "軟體更新",
    "miseàjourdelogiciels",
    "miseàjourlogicielle",
    "firewall",
    "방화벽",
    "ファイアウォール",
    "防火墙",
    "coupefeu",
    "profiles",
    "프로파일",
    "devicemanagement",
    "sharing",
    "공유",
    "共有",
    "共享",
    "partage",
    "freigaben",
    "teilen",
    "loginitems",
    "loginitemsextensions",
    "로그인항목",
    "로그인항목및확장프로그램",
    "ログイン項目",
    "ログイン項目と機能拡張",
    "登录项",
    "登录项与扩展",
    "登入項目",
    "登入項目與延伸功能",
    "ouverture",
    "ouvertureetextensions",
    "anmeldeobjekte",
    "anmeldeobjekteerweiterungen",
    "transferorreset",
    "전송또는재설정",
    "転送またはリセット",
    "传输或还原",
    "transférerouréinitialiser",
    "übertragenzurücksetzen",
];

/// How far a look at the settings' sidebar goes.
const SIDEBAR: Budget = Budget::new(10, 700).bare();

const DIALOG: &str = "the system's password and permission dialogs are the person's to answer: \
     ask them to do it, and go on once they have";
const PASSWORDS: &str = "passwords and the keychain are the person's own: they do this part";
const PANE: &str = "this pane guards the computer, so only the person changes it: open it for them \
     and say what to press";
const UNREAD: &str = "the desk could not read which settings pane is open, and some are only the \
     person's to change: nothing was sent; try again";

/// An id as the lists hold it.
fn id(app: &App) -> String {
    app.bundle_id.as_deref().unwrap_or_default().to_lowercase()
}

fn is_dialog(app: &App) -> bool {
    DIALOGS.contains(&id(app).as_str())
}

/// Whether an act presses, types, drags or changes something in an app, as against opening,
/// hiding or placing it.
fn touches(action: &Action) -> bool {
    matches!(
        action,
        Action::Mouse(_)
            | Action::Gesture(_)
            | Action::Key(_)
            | Action::Text(_)
            | Action::Perform { .. }
            | Action::Set { .. }
    )
}

/// Why an agent's `actions` may not go to `apps` (the app reached and, for a drag, the one it ends
/// on), or `None` when they may.
pub(super) fn closed(
    computer: &dyn Computer,
    reach: &Reach,
    apps: [Option<&App>; 2],
    actions: &[Action],
) -> Option<&'static str> {
    let reached = || apps.into_iter().flatten();
    if reached().any(is_dialog) {
        return Some(DIALOG);
    }
    if !actions.iter().any(touches) {
        return None;
    }
    if reached().any(secret) {
        return Some(PASSWORDS);
    }
    // Keys go to a dialog that is up, whatever app is in front.
    if matches!(reach, Reach::Frontmost) && dialog_up(computer) {
        return Some(DIALOG);
    }
    let settings = reached().find(|app| SETTINGS.contains(&id(app).as_str()))?;
    match computer.tree(&ElementRef::app(settings.pid), SIDEBAR) {
        Ok(tree) => guards(&tree.root).then_some(PANE),
        Err(_) => Some(UNREAD),
    }
}

/// Whether a password or permission dialog of the system is on the screen.
fn dialog_up(computer: &dyn Computer) -> bool {
    let windows = computer.windows(WindowScope::OnScreen).unwrap_or_default();
    windows.iter().any(|w| {
        let id = w.bundle_id.as_deref().unwrap_or_default().to_lowercase();
        w.alpha > 0.0 && w.bounds.is_usable() && DIALOGS.contains(&id.as_str())
    })
}

/// A pane's name as `PANES` holds it.
fn bare(name: &str) -> String {
    name.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

fn names_pane(node: &Node) -> bool {
    let element = &node.element;
    [&element.title, &element.description, &element.value]
        .into_iter()
        .flatten()
        .any(|text| PANES.contains(&bare(text).as_str()))
}

/// Whether the settings show a pane that guards the computer: the window says so, or the row
/// chosen in its sidebar does (a page inside a pane has a title of its own).
fn guards(node: &Node) -> bool {
    let window = normalize_role(&node.element.role) == "window";
    if window && names_pane(node) {
        return true;
    }
    if node.element.selected == Some(true) {
        return node.flatten().into_iter().any(names_pane);
    }
    node.children.iter().any(guards)
}

#[cfg(test)]
mod tests {
    use desk_computer::ax::Element;
    use desk_computer::fake::FakeComputer;
    use desk_computer::screen::Window;
    use desk_computer::{Point, Rect, apps::AppOp, input::Mouse};

    use super::*;

    fn app(pid: i32, id: &str) -> App {
        App {
            pid,
            name: "An app".to_owned(),
            bundle_id: Some(id.to_owned()),
            path: None,
            active: true,
            hidden: false,
            regular: true,
        }
    }

    fn typing() -> Vec<Action> {
        vec![Action::Text("x".to_owned())]
    }

    fn pane(title: &str, chosen: &str) -> Node {
        let row = |name: &str| {
            let text = Node::new(Element::new("AXStaticText").value(name));
            Node::new(Element::new("AXRow").selected(name == chosen)).with(vec![text])
        };
        let sidebar = Node::new(Element::new("AXOutline")).with(vec![
            row("Wi-Fi"),
            row("일반"),
            row("개인정보 보호 및 보안"),
            row("Privacy & Security"),
        ]);
        Node::new(Element::new("AXApplication")).with(vec![
            Node::new(Element::new("AXWindow").title(title)).with(vec![sidebar]),
        ])
    }

    #[test]
    fn a_pane_that_guards_the_computer_is_told_by_its_title_or_the_row_chosen() {
        for (title, chosen, shut) in [
            ("Privacy & Security", "Wi-Fi", true),
            ("손쉬운 사용", "개인정보 보호 및 보안", true),
            ("Users & Groups", "", true),
            ("Sharing", "일반", true),
            ("공유", "일반", true),
            ("ログイン項目と機能拡張", "", true),
            ("Übertragen/Zurücksetzen", "", true),
            ("일반", "일반", false),
            ("Accessibility", "Wi-Fi", false),
            ("Displays", "", false),
        ] {
            let fake = FakeComputer::new().with_tree(9, pane(title, chosen));
            let settings = app(9, "com.apple.systempreferences");
            let found = closed(&fake, &Reach::Pid(9), [Some(&settings), None], &typing());
            assert_eq!(found.is_some(), shut, "{title}, {chosen}");
        }
    }

    #[test]
    fn opening_the_settings_is_free_and_one_that_cannot_be_read_is_shut() {
        let fake = FakeComputer::new();
        let settings = app(9, "com.apple.systempreferences");
        let apps = [Some(&settings), None];
        let open = [Action::App {
            pid: 9,
            op: AppOp::Activate,
        }];
        assert_eq!(closed(&fake, &Reach::Pid(9), apps, &open), None);
        let click = [Action::Mouse(Mouse::Move {
            to: Point::new(1.0, 1.0),
        })];
        let shut = closed(&fake, &Reach::Pid(9), apps, &click);
        assert_eq!(shut, Some(UNREAD));
    }

    #[test]
    fn dialogs_and_password_managers_are_the_persons() {
        let fake = FakeComputer::new();
        for id in [
            "com.apple.SecurityAgent",
            "com.apple.UserNotificationCenter",
        ] {
            let dialog = app(3, id);
            let quit = [Action::App {
                pid: 3,
                op: AppOp::Quit,
            }];
            let apps = [Some(&dialog), None];
            assert_eq!(closed(&fake, &Reach::Pid(3), apps, &quit), Some(DIALOG));
        }
        let vault = app(4, "com.1password.1password");
        let apps = [None, Some(&vault)];
        let shut = closed(&fake, &Reach::Pid(4), apps, &typing());
        assert_eq!(shut, Some(PASSWORDS), "a drag may end there too");
        let notes = app(5, "com.apple.Notes");
        let apps = [Some(&notes), None];
        assert_eq!(closed(&fake, &Reach::Frontmost, apps, &typing()), None);
    }

    #[test]
    fn keys_do_not_go_past_a_dialog_that_is_up() {
        let window = |alpha| Window {
            id: 1,
            pid: 3,
            app: "SecurityAgent".to_owned(),
            bundle_id: Some("com.apple.SecurityAgent".to_owned()),
            title: None,
            bounds: Rect::new(400.0, 200.0, 300.0, 200.0),
            layer: 8,
            on_screen: true,
            alpha,
        };
        let notes = app(5, "com.apple.Notes");
        let apps = [Some(&notes), None];
        for (alpha, shut) in [(1.0, Some(DIALOG)), (0.0, None)] {
            let fake = FakeComputer::new().with_windows(vec![window(alpha)]);
            assert_eq!(closed(&fake, &Reach::Frontmost, apps, &typing()), shut);
        }
    }
}
