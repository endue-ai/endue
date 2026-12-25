//! What a replay hides when it is shared (ADR 0831): the text of a window that holds an email
//! address or an amount, found from the window's Accessibility text, never from its pixels. An
//! amount is a number written with thousands separators (`12,400`), or a number beside a currency
//! sign or word (`₩3,410,000`, `$12`, `45,900원`, `1849000 KRW`).

use desk_computer::ax::{Budget, Element, ElementRef, Node, normalize_role};
use desk_computer::{Computer, Rect};

/// How far the read of what to hide goes into an app's windows, all of them together.
const READ: Budget = Budget::new(14, 1200).bare();
/// The windows and the menu bar of an app.
const WINDOWS: Budget = Budget::new(1, 64).bare();

/// The currency signs and words an amount may stand beside.
const CURRENCIES: [&str; 14] = [
    "₩", "$", "€", "£", "¥", "원", "円", "元", "krw", "usd", "eur", "jpy", "cny", "gbp",
];

/// Whether `text` holds an email address: a run of word characters, an `@`, and a domain with a dot.
pub(crate) fn has_email(text: &str) -> bool {
    text.split(|c: char| c.is_whitespace() || matches!(c, '<' | '>' | '(' | ')' | ',' | ';'))
        .any(|word| {
            let Some((local, domain)) = word.split_once('@') else {
                return false;
            };
            let domain = domain.trim_end_matches(['.', ':']);
            !local.is_empty()
                && local
                    .chars()
                    .all(|c| c.is_alphanumeric() || "._%+-".contains(c))
                && domain.contains('.')
                && !domain.starts_with('.')
                && domain
                    .chars()
                    .all(|c| c.is_alphanumeric() || ".-".contains(c))
        })
}

/// Whether `text` holds an amount: digits grouped with thousands separators, or digits beside a
/// currency sign or word.
pub(crate) fn has_amount(text: &str) -> bool {
    let lower = text.to_lowercase();
    let has_digit = lower.chars().any(|c| c.is_ascii_digit());
    if !has_digit {
        return false;
    }
    if CURRENCIES.iter().any(|c| lower.contains(c)) {
        return true;
    }
    grouped(&lower)
}

/// Whether `text` has a number grouped by thousands: `12,400`, `3.410.000`.
fn grouped(text: &str) -> bool {
    let bytes = text.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if !bytes[i].is_ascii_digit() {
            i += 1;
            continue;
        }
        let start = i;
        while i < bytes.len() && bytes[i].is_ascii_digit() {
            i += 1;
        }
        let lead = i - start;
        let mut groups = 0;
        while i < bytes.len()
            && matches!(bytes[i], b',' | b'.')
            && bytes
                .get(i + 1..i + 4)
                .is_some_and(|g| g.iter().all(u8::is_ascii_digit))
            && !bytes.get(i + 4).is_some_and(u8::is_ascii_digit)
        {
            groups += 1;
            i += 4;
        }
        if (1..=3).contains(&lead) && groups > 0 {
            return true;
        }
    }
    false
}

/// Where the words to hide are now in the app `pid`, in global points; none of what it does not tell.
/// Of its windows those that reach into the `picture`'s area are read, the ones that cover most of it
/// first, for the read goes only so far. Its menu bar holds none and is as long as a page.
pub(super) fn hidden(computer: &dyn Computer, pid: i32, picture: Option<Rect>) -> Vec<Rect> {
    let Ok(app) = computer.tree(&ElementRef::app(pid), WINDOWS) else {
        return Vec::new();
    };
    let covers = |e: &Element| match (e.frame, picture) {
        (Some(frame), Some(picture)) => frame.overlap(picture),
        _ => f64::INFINITY,
    };
    let children = app.root.children.iter().map(|node| &node.element);
    let mut windows: Vec<(f64, &Element)> = children
        .filter(|e| normalize_role(&e.role) != "menubar")
        .map(|e| (covers(e), e))
        .filter(|(covers, _)| *covers > 0.0)
        .collect();
    windows.sort_by(|(a, _), (b, _)| b.total_cmp(a));
    let mut found = Vec::new();
    let mut nodes = READ.nodes;
    for (_, window) in windows {
        let root = ElementRef::new(pid, window.path.clone());
        if nodes > 0
            && let Ok(tree) = computer.tree(&root, Budget { nodes, ..READ })
        {
            nodes = nodes.saturating_sub(tree.nodes);
            found.extend(sensitive(&tree.root));
        }
    }
    found
}

/// The frames of the elements under `node` whose words hold an email address or an amount, in
/// global points. An element whose own words match is taken whole and its children are not read.
pub(crate) fn sensitive(node: &Node) -> Vec<Rect> {
    let mut found = Vec::new();
    walk(node, &mut found);
    found
}

fn walk(node: &Node, found: &mut Vec<Rect>) {
    let element = &node.element;
    let words = [&element.value, &element.title, &element.description];
    let holds = words
        .iter()
        .filter_map(|w| w.as_deref())
        .any(|w| has_email(w) || has_amount(w));
    if holds && let Some(frame) = element.frame.filter(|f| f.width > 0.0 && f.height > 0.0) {
        found.push(frame);
        return;
    }
    for child in &node.children {
        walk(child, found);
    }
}

#[cfg(test)]
mod tests {
    use desk_computer::fake::{Call, FakeComputer};

    use super::*;

    const PICTURE: Rect = Rect {
        x: 0.0,
        y: 0.0,
        width: 400.0,
        height: 300.0,
    };

    /// Where the words of a window at `x` are.
    fn words(x: f64) -> Rect {
        Rect::new(x + 10.0, 40.0, 200.0, 20.0)
    }

    /// A window as large as the picture at `x`, showing `text`.
    fn window(x: f64, text: &str) -> Node {
        let line = Element::new("AXStaticText").value(text).frame(words(x));
        let at = Rect { x, ..PICTURE };
        Node::new(Element::new("AXWindow").frame(at)).with(vec![Node::new(line)])
    }

    fn app(children: Vec<Node>) -> FakeComputer {
        let root = Node::new(Element::new("AXApplication")).with(children);
        FakeComputer::new().with_tree(9, root)
    }

    /// The trees that were read, by where they begin.
    fn read(fake: &FakeComputer) -> Vec<Vec<u32>> {
        let trees = fake.calls().into_iter().filter_map(|call| match call {
            Call::Tree(root, _) => Some(root.path),
            _ => None,
        });
        trees.collect()
    }

    #[test]
    fn the_words_to_hide_are_read_of_the_windows_in_the_picture() {
        let item = Element::new("AXMenuBarItem").title("me@corp.example");
        let menu = Node::new(Element::new("AXMenuBar").frame(words(0.0)));
        let windows = || {
            vec![
                window(900.0, "₩1,000"),
                menu.clone().with(vec![Node::new(item.clone())]),
                window(380.0, "₩2,000"),
                window(0.0, "₩3,000"),
            ]
        };
        // The one that is most of the picture first; not the one beside it, nor the menu bar.
        let fake = app(windows());
        let found = hidden(&fake, 9, Some(PICTURE));
        assert_eq!(found, [words(0.0), words(380.0)]);
        assert_eq!(read(&fake), [vec![], vec![3], vec![2]]);
        // A picture of the whole display shows every window.
        let fake = app(windows());
        assert_eq!(hidden(&fake, 9, None).len(), 3);
        assert_eq!(read(&fake), [vec![], vec![0], vec![2], vec![3]]);
    }

    #[test]
    fn a_page_without_end_leaves_nothing_to_read_of_the_other_windows() {
        let line = || Node::new(Element::new("AXStaticText").value("줄"));
        let long = Node::new(Element::new("AXWindow").frame(PICTURE))
            .with(std::iter::repeat_with(line).take(2_000).collect());
        let fake = app(vec![window(380.0, "₩2,000"), long]);
        assert_eq!(hidden(&fake, 9, Some(PICTURE)), []);
        assert_eq!(read(&fake), [vec![], vec![1]]);
    }

    #[test]
    fn an_app_that_tells_nothing_has_nothing_to_hide() {
        assert_eq!(hidden(&FakeComputer::new(), 9, Some(PICTURE)), []);
        assert_eq!(hidden(&app(Vec::new()), 9, None), []);
    }

    #[test]
    fn emails_are_found_in_words() {
        assert!(has_email("minsu.kim@hanbit.example"));
        assert!(has_email("To: Kim <minsu@corp.example>"));
        assert!(!has_email("@channel please look"));
        assert!(!has_email("me@localhost"));
        assert!(!has_email("no address here"));
    }

    #[test]
    fn amounts_are_numbers_grouped_or_beside_a_currency() {
        for text in [
            "12,400",
            "₩3,410,000",
            "$12",
            "45,900원",
            "1849000 KRW",
            "1.890.000",
        ] {
            assert!(has_amount(text), "{text}");
        }
        for text in ["2026", "Q3", "page 12", "12:40", "v1.2.3", "1,23"] {
            assert!(!has_amount(text), "{text}");
        }
    }
}
