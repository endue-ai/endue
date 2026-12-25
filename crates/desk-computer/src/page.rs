//! The page an app shows, as text (ADR 0898): a browser's, whichever browser it is, or what an app
//! built on one (Notion, Slack, Teams) draws in its window. It is read from the accessibility tree:
//! all of the page and not only what is on the screen, with nothing run in it and nothing the other
//! app has to allow. A page that says which part is its main one is read there alone, so its menus
//! do not fill the answer. A field's own text is never in it (ADR 0896); a document written in the
//! page itself is.

use crate::ax::{Budget, Element, ElementRef, MAX_DEPTH, MAX_NODES, Node, Query, normalize_role};
use crate::{Computer, Error, not_found};

mod text;

use text::{Gap, Text};

/// How far a page is looked for in its window, past a browser's tabs and bars.
const FIND: Budget = Budget::new(24, 1_500).bare();
/// How many elements of a page are read: most pages have fewer than the first of these.
const READS: [u32; 2] = [1_500, MAX_NODES];
/// A main part that says less than this, in characters, is not what the page is for.
const MAIN: usize = 200;
/// What a page is: the second is Windows's.
const PAGES: [&str; 2] = ["webarea", "document"];
/// Roles that say nothing to read: a picture's words are often its icon's name.
const SILENT: [&str; 5] = [
    "image",
    "scrollbar",
    "splitter",
    "progressindicator",
    "incrementor",
];
/// Roles that go on in the line they stand in.
const INLINE: [&str; 9] = [
    "link",
    "button",
    "popupbutton",
    "menubutton",
    "checkbox",
    "radiobutton",
    "switch",
    "textfield",
    "combobox",
];
/// Roles that go by their name when nothing below them says it.
const NAMED: [&str; 11] = [
    "link",
    "button",
    "popupbutton",
    "menubutton",
    "checkbox",
    "radiobutton",
    "switch",
    "heading",
    "menuitem",
    "tab",
    "cell",
];

/// What a page says.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Page {
    /// Its own title, and that of the window it is in.
    pub title: Option<String>,
    pub window: Option<String>,
    /// Its words from the top down: a line for each block, ` | ` between a table's cells, `[x]` and
    /// `[ ]` before what is on or off.
    pub text: String,
    /// Whether there was more: past the most characters asked for, or than is read of one page.
    pub cut: bool,
}

/// What the page in the window `root`, or in the frontmost window of the app it names, says in at
/// most `most` characters. `not_found` when that window shows no page.
pub fn page(computer: &dyn Computer, root: &ElementRef, most: usize) -> Result<Page, Error> {
    let first = if root.path.is_empty() {
        let windows = Query::any().role("window").limit(1);
        computer
            .find(root, &windows, Budget::new(1, 64).bare())?
            .pop()
    } else {
        None
    };
    let window = match first {
        Some(first) => first,
        None => computer.tree(root, Budget::new(0, 1).bare())?.root.element,
    };
    let within = ElementRef::new(root.pid, window.path);
    let mut area = None;
    for role in PAGES {
        let query = Query::any().role(role).limit(1);
        area = computer.find(&within, &query, FIND)?.pop();
        if area.is_some() {
            break;
        }
    }
    let area = area.ok_or_else(|| not_found("no page is open in its window"))?;
    let told = |text: Option<String>| text.filter(|text| !text.trim().is_empty());
    let page = |page: Page| Page {
        title: told(area.title.clone()),
        window: told(window.title.clone()),
        ..page
    };
    let main = Query::any().role("landmarkmain").limit(1);
    let main = computer.find(&area.reference(root.pid), &main, FIND);
    if let Some(main) = main.unwrap_or_default().first() {
        let main = read(computer, &main.reference(root.pid), most)?;
        if main.cut || main.text.chars().count() >= MAIN {
            return Ok(page(main));
        }
    }
    read(computer, &area.reference(root.pid), most).map(page)
}

/// Everything at `at` and below it, read from its top down.
fn read(computer: &dyn Computer, at: &ElementRef, most: usize) -> Result<Page, Error> {
    let mut page = Page::default();
    for nodes in READS {
        let tree = computer.tree(at, Budget::new(MAX_DEPTH, nodes).in_order().bare())?;
        let mut writing = Writing(Text::new(most));
        writing.below(&tree.root);
        let full = writing.0.is_full();
        page = Page {
            text: writing.0.into_text(),
            cut: full || tree.truncated,
            ..Page::default()
        };
        if full || !tree.truncated {
            break;
        }
    }
    Ok(page)
}

/// A page being written down.
struct Writing(Text);

impl Writing {
    fn below(&mut self, node: &Node) {
        for child in &node.children {
            if self.0.is_full() {
                return;
            }
            self.node(child);
        }
    }

    fn node(&mut self, node: &Node) {
        let element = &node.element;
        let role = normalize_role(&element.role);
        let role = role.as_str();
        if SILENT.contains(&role) || element.is_secure() {
            return;
        }
        if role == "statictext" || role == "listmarker" {
            let words = [&element.value, &element.title, &element.description];
            if let Some(words) = words.into_iter().flatten().next() {
                self.0.say(words, element.frame);
            }
            if role == "listmarker" {
                self.0.gap(Gap::Space);
            }
            return;
        }
        let (before, after) = gaps(role, element);
        self.0.gap(before);
        if let Some(on) = element.checked() {
            self.0.say(on.mark(), None);
            self.0.gap(Gap::Space);
        }
        let said = self.0.pieces();
        self.below(node);
        if self.0.pieces() == said
            && NAMED.contains(&role)
            && let Some(name) = element.name()
        {
            self.0.name(name, element.frame);
        }
        self.0.gap(after);
    }
}

/// What stands before and after `element` in the text.
fn gaps(role: &str, element: &Element) -> (Gap, Gap) {
    // A bold word or a piece of code in a sentence is a group of its own on a Mac.
    let styled = element.subrole.as_deref();
    let styled = styled.is_some_and(|sub| normalize_role(sub).ends_with("stylegroup"));
    match role {
        "link" => (Gap::None, Gap::None),
        _ if styled => (Gap::None, Gap::None),
        _ if INLINE.contains(&role) => (Gap::Space, Gap::Space),
        "heading" => (Gap::Part, Gap::Line),
        "row" => (Gap::Row, Gap::Row),
        "cell" | "columnheader" | "rowheader" => (Gap::Cell, Gap::Cell),
        _ => (Gap::Line, Gap::Line),
    }
}
