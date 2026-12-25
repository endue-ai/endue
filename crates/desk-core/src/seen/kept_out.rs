//! What the desk never reads of the screen (ADR 0852), whatever the settings say: the desk itself,
//! password managers and keychains (the list "this" keeps out too, ADR 0615), banking apps (by
//! "bank" in their bundle id or name, in the desk's six languages, and a few finance apps that do
//! not say so), the apps the person lists (`eris.seen-skip`, and `eris.context-skip`), and private
//! browser windows: a title that says so, or a private-mode label in the browser's own toolbar,
//! outside the page. When a browser cannot tell, its window is read; the person can list it.

use desk_computer::apps::App;
use desk_computer::ax::{Node, Tree, normalize_role};
use serde_json::Value;

use crate::eris_front::{secret, skipped};

/// Bundle ids that start the desk's own apps and helpers.
const DESK: &str = "ai.endue.";

/// What names a bank in a bundle id or an app's name, lowercased.
const BANK_WORDS: &[&str] = &[
    "bank",
    "banque",
    "sparkasse",
    "뱅크",
    "뱅킹",
    "은행",
    "증권",
    "銀行",
    "银行",
    "証券",
    "证券",
    "wallet",
];

/// Finance apps whose bundle id and name do not say bank, lowercased.
const FINANCE: &[&str] = &["com.vivarepublica.cash", "com.moneymoney-app.retail"];

/// Browsers, by bundle id lowercased: only their windows can be private.
const BROWSERS: &[&str] = &[
    "com.apple.safari",
    "com.apple.safaritechnologypreview",
    "com.google.chrome",
    "com.google.chrome.canary",
    "com.microsoft.edgemac",
    "org.mozilla.firefox",
    "org.mozilla.firefoxdeveloperedition",
    "com.brave.browser",
    "company.thebrowser.browser",
    "com.operasoftware.opera",
    "com.vivaldi.vivaldi",
    "org.chromium.chromium",
    "com.naver.whale",
];

/// What a private window's title holds, lowercased.
const PRIVATE_TITLES: &[&str] = &[
    "private browsing",
    "private window",
    "inprivate",
    "incognito",
    "inkognito",
    "시크릿",
    "사생활 보호",
    "シークレット",
    "プライベートブラウズ",
    "无痕",
    "隐私浏览",
    "navigation privée",
    "privater modus",
];

/// What a private window's toolbar shows as a label of its own, lowercased.
const PRIVATE_LABELS: &[&str] = &[
    "private",
    "private browsing",
    "private window",
    "incognito",
    "inprivate",
    "시크릿",
    "시크릿 모드",
    "개인정보 보호 브라우징",
    "프라이빗",
    "プライベート",
    "プライベートブラウズ",
    "シークレット",
    "无痕",
    "无痕模式",
    "隐私浏览",
    "privé",
    "navigation privée",
    "privat",
    "privater modus",
    "inkognito",
];

/// Whether `app` is never read: the desk (`me`), or an app that is `private`.
pub(crate) fn left_out(app: &App, me: i32, lists: &[Option<&Value>]) -> bool {
    let bundle = app.bundle_id.as_deref().unwrap_or_default().to_lowercase();
    app.pid == me || bundle.starts_with(DESK) || private(app, lists)
}

/// Whether `app` is one the person keeps to themselves: a password manager, a bank, or one in
/// their `lists` (bundle ids or names, comma separated). No picture, tree or text of it is given to
/// anyone but the desk's own pages (ADR 0896).
pub(crate) fn private(app: &App, lists: &[Option<&Value>]) -> bool {
    secret(app) || bank(app) || lists.iter().any(|list| skipped(app, *list))
}

/// A bank or a finance app.
fn bank(app: &App) -> bool {
    let bundle = app.bundle_id.as_deref().unwrap_or_default().to_lowercase();
    let name = app.name.to_lowercase();
    FINANCE.contains(&bundle.as_str())
        || BANK_WORDS
            .iter()
            .any(|word| bundle.contains(word) || name.contains(word))
}

/// Whether `app` is a browser.
pub(crate) fn browser(app: &App) -> bool {
    app.bundle_id.as_deref().is_some_and(is_browser)
}

/// Whether the app of the bundle id `bundle` is a browser.
pub(crate) fn is_browser(bundle: &str) -> bool {
    BROWSERS.iter().any(|id| id.eq_ignore_ascii_case(bundle))
}

/// Whether a browser's window, titled `title` and read as `tree`, is a private one.
pub(crate) fn private_window(app: &App, title: Option<&str>, tree: &Tree) -> bool {
    if !browser(app) {
        return false;
    }
    let title = title.unwrap_or_default().to_lowercase();
    PRIVATE_TITLES.iter().any(|says| title.contains(says)) || toolbar_says(&tree.root)
}

/// Whether an element outside the page has a private-mode label of its own.
fn toolbar_says(node: &Node) -> bool {
    if normalize_role(&node.element.role) == "webarea" {
        return false;
    }
    let element = &node.element;
    let labelled = [&element.title, &element.description, &element.value]
        .into_iter()
        .flatten()
        .map(|text| text.trim().to_lowercase())
        .any(|text| PRIVATE_LABELS.contains(&text.as_str()));
    labelled || node.children.iter().any(toolbar_says)
}

#[cfg(test)]
mod tests {
    use desk_computer::ax::Element;

    use super::*;

    fn app(name: &str, bundle: &str) -> App {
        App {
            pid: 9,
            name: name.to_owned(),
            bundle_id: Some(bundle.to_owned()),
            path: None,
            active: true,
            hidden: false,
            regular: true,
        }
    }

    fn tree(root: Node) -> Tree {
        Tree {
            pid: 9,
            root,
            nodes: 1,
            truncated: false,
        }
    }

    #[test]
    fn banks_and_the_desk_are_left_out() {
        assert!(left_out(&app("KB스타뱅킹", "com.kbstar.kbbank"), 1, &[]));
        assert!(left_out(&app("토스", "com.vivarepublica.cash"), 1, &[]));
        assert!(left_out(&app("Sparkasse", "com.starfinanz.mobile"), 1, &[]));
        assert!(left_out(&app("endue", "ai.endue.desktop.helper"), 1, &[]));
        assert!(left_out(&app("Notes", "com.apple.Notes"), 9, &[]));
        assert!(!left_out(&app("Notes", "com.apple.Notes"), 1, &[]));
        let listed = Value::from("com.example.other, notes");
        assert!(left_out(
            &app("Notes", "com.apple.Notes"),
            1,
            &[None, Some(&listed)]
        ));
    }

    #[test]
    fn a_private_window_is_told_by_its_title_or_its_toolbar() {
        let chrome = app("Google Chrome", "com.google.Chrome");
        let plain = tree(Node::new(Element::new("AXWindow")));
        assert!(private_window(&chrome, Some("New Tab - Incognito"), &plain));
        assert!(!private_window(&chrome, Some("New Tab"), &plain));
        let toolbar = Node::new(Element::new("AXToolbar")).with(vec![Node::new(
            Element::new("AXButton").description("Incognito"),
        )]);
        let private = tree(Node::new(Element::new("AXWindow")).with(vec![toolbar]));
        assert!(private_window(&chrome, Some("New Tab"), &private));
        // A page that says "Private" is not a private window, nor is an app that is no browser.
        let page = Node::new(Element::new("AXWebArea")).with(vec![Node::new(
            Element::new("AXStaticText").value("Private"),
        )]);
        let public = tree(Node::new(Element::new("AXWindow")).with(vec![page]));
        assert!(!private_window(&chrome, Some("Docs"), &public));
        let notes = app("Notes", "com.apple.Notes");
        assert!(!private_window(&notes, Some("Incognito"), &private));
    }
}
