//! The text a person reads in a window (ADR 0852), from its accessibility tree: each element's
//! title, description and, for elements that hold text, its value, one line each in reading order,
//! a line repeated in a row once. A secure field (a password box) and everything below it is never
//! read, nor the menu bar or a menu; numbers that read as a card's (13 to 19 digits that pass the
//! Luhn check) are kept as dots. At most `MOST` characters.

use desk_computer::ax::{Element, Node, Tree, normalize_role};

/// The most characters one moment keeps.
pub(crate) const MOST: usize = 16_000;

/// Roles whose value is text a person reads.
const TEXT: &[&str] = &[
    "statictext",
    "textfield",
    "textarea",
    "combobox",
    "heading",
    "cell",
    "searchfield",
];

/// Roles that are never read, nor anything below them.
const NEVER: &[&str] = &["securetextfield", "menubar", "menu", "menubaritem"];

/// The window's text, one element a line.
pub(crate) fn window_text(tree: &Tree) -> String {
    let mut lines: Vec<String> = Vec::new();
    let mut left = MOST;
    walk(&tree.root, &mut lines, &mut left);
    lines.join("\n")
}

fn never(element: &Element) -> bool {
    let role = normalize_role(&element.role);
    let sub = element.subrole.as_deref().map(normalize_role);
    NEVER.contains(&role.as_str()) || sub.as_deref() == Some("securetextfield")
}

fn walk(node: &Node, lines: &mut Vec<String>, left: &mut usize) {
    if *left == 0 || never(&node.element) {
        return;
    }
    let element = &node.element;
    let role = normalize_role(&element.role);
    let value = TEXT
        .contains(&role.as_str())
        .then_some(&element.value)
        .and_then(Option::as_ref);
    let mut said: Vec<&str> = Vec::new();
    for text in [element.title.as_ref(), element.description.as_ref(), value]
        .into_iter()
        .flatten()
    {
        let text = text.trim();
        if text.is_empty() || said.contains(&text) {
            continue;
        }
        said.push(text);
        let line = masked(&text.split_whitespace().collect::<Vec<_>>().join(" "));
        if lines.last() == Some(&line) {
            continue;
        }
        let line: String = line.chars().take(*left).collect();
        *left = left.saturating_sub(line.chars().count() + 1);
        lines.push(line);
    }
    for child in &node.children {
        walk(child, lines, left);
    }
}

/// `line` with every card-like number's digits as dots.
fn masked(line: &str) -> String {
    let chars: Vec<char> = line.chars().collect();
    let mut out = chars.clone();
    let mut at = 0;
    while at < chars.len() {
        let starts = chars[at].is_ascii_digit() && (at == 0 || !chars[at - 1].is_ascii_digit());
        if !starts {
            at += 1;
            continue;
        }
        let mut end = at;
        let mut digits: Vec<u32> = Vec::new();
        while let Some(&c) = chars.get(end) {
            if let Some(digit) = c.to_digit(10) {
                digits.push(digit);
                end += 1;
            } else if matches!(c, ' ' | '-') && chars.get(end + 1).is_some_and(char::is_ascii_digit)
            {
                end += 1;
            } else {
                break;
            }
        }
        if (13..=19).contains(&digits.len()) && luhn(&digits) {
            for c in &mut out[at..end] {
                if c.is_ascii_digit() {
                    *c = '•';
                }
            }
        }
        at = end.max(at + 1);
    }
    out.into_iter().collect()
}

/// The Luhn check a card number passes.
fn luhn(digits: &[u32]) -> bool {
    let sum: u32 = (digits.iter().rev().enumerate())
        .map(|(i, &d)| match (i % 2, d * 2) {
            (1, twice) if twice > 9 => twice - 9,
            (1, twice) => twice,
            _ => d,
        })
        .sum();
    sum.is_multiple_of(10)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tree(children: Vec<Node>) -> Tree {
        let root = Node::new(Element::new("AXWindow").title("Checkout")).with(children);
        Tree {
            pid: 9,
            root,
            nodes: 1,
            truncated: false,
        }
    }

    #[test]
    fn the_text_skips_secrets_and_the_menu_bar() {
        let text = window_text(&tree(vec![
            Node::new(Element::new("AXMenuBar"))
                .with(vec![Node::new(Element::new("AXMenuBarItem").title("File"))]),
            Node::new(Element::new("AXStaticText").value("Total  ₩89,000")),
            Node::new(
                Element::new("AXTextField")
                    .subrole("AXSecureTextField")
                    .value("hunter2"),
            ),
            Node::new(Element::new("AXSecureTextField").value("hunter3")),
            Node::new(
                Element::new("AXTextField")
                    .description("Card")
                    .value("4111 1111 1111 1111"),
            ),
            Node::new(Element::new("AXCheckBox").title("Save card").value("1")),
            Node::new(Element::new("AXStaticText").value("Total  ₩89,000")),
        ]));
        assert_eq!(
            text,
            "Checkout\nTotal ₩89,000\nCard\n•••• •••• •••• ••••\nSave card\nTotal ₩89,000"
        );
    }

    #[test]
    fn a_number_that_is_no_card_stays() {
        assert_eq!(
            masked("Order 1234567890123 shipped"),
            "Order 1234567890123 shipped"
        );
        assert_eq!(masked("4111-1111-1111-1111"), "••••-••••-••••-••••");
        assert_eq!(masked("Tel 010-1234-5678"), "Tel 010-1234-5678");
    }
}
