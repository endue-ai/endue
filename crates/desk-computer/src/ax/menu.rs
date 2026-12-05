//! A menu bar item by the titles down to it ("File", "Export…"), so a named path through an
//! app's menus runs without opening them. Pure over a tree read from the menu bar or its app.

use super::{Element, Node, normalize_role};

/// A title as a person says it: trimmed, lower case, without the trailing ellipsis.
fn said(title: &str) -> String {
    let title = title.trim();
    let title = title
        .strip_suffix('…')
        .or_else(|| title.strip_suffix("..."))
        .unwrap_or(title);
    title.trim().to_lowercase()
}

fn is_item(element: &Element) -> bool {
    matches!(
        normalize_role(&element.role).as_str(),
        "menubaritem" | "menuitem"
    )
}

/// The items directly offered below `node`: its menu-item children, looking through the
/// `AXMenu` and `AXMenuBar` containers between them.
fn items(node: &Node) -> Vec<&Node> {
    let mut found = Vec::new();
    for child in &node.children {
        if is_item(&child.element) {
            found.push(child);
        } else if matches!(
            normalize_role(&child.element.role).as_str(),
            "menu" | "menubar"
        ) {
            found.extend(items(child));
        }
    }
    found
}

/// The menu item `titles` lead to below `root` (an application, its menu bar, or a menu), or
/// `None` when a title is missing, the path is empty, or the item is disabled. Titles compare
/// without case and without a trailing ellipsis.
pub fn menu_item<'a, S: AsRef<str>>(root: &'a Node, titles: &[S]) -> Option<&'a Element> {
    let mut at = root;
    for title in titles {
        let wanted = said(title.as_ref());
        at = items(at).into_iter().find(|item| {
            item.element
                .title
                .as_deref()
                .is_some_and(|title| said(title) == wanted)
        })?;
    }
    (!titles.is_empty() && at.element.enabled).then_some(&at.element)
}
