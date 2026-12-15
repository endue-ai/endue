//! A Word document's text: its paragraphs in order, a heading as `#` (one per level), a list item
//! as `- `, and a table's rows with their cells between `|`. Text boxes and fields' results are
//! read where they stand; deleted text is not.

use roxmltree::Node;

use super::Bounded;
use super::zipped::{Archive, parse};
use crate::Error;

const W: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const DOCUMENT: &str = "word/document.xml";

pub(super) fn text(archive: &Archive) -> Result<String, Error> {
    let xml = archive.needed(DOCUMENT)?;
    let doc = parse(archive.name(), DOCUMENT, &xml)?;
    let mut out = Bounded::default();
    if let Some(body) = doc.descendants().find(|n| n.has_tag_name((W, "body"))) {
        blocks(body, &mut out, &mut false);
    }
    Ok(out.into_text().trim_end().to_owned() + "\n")
}

/// Each paragraph and table under `node`; `blank` says the last line written was empty.
fn blocks(node: Node<'_, '_>, out: &mut Bounded, blank: &mut bool) {
    for block in node.children().filter(Node::is_element) {
        match block.tag_name().name() {
            "p" => {
                let line = paragraph(block);
                if line.is_empty() {
                    if !*blank {
                        out.push("\n");
                    }
                    *blank = true;
                } else {
                    out.push(&line);
                    out.push("\n");
                    *blank = false;
                }
            }
            "tbl" => {
                for row in block.children().filter(|n| n.has_tag_name((W, "tr"))) {
                    let cells: Vec<String> = row
                        .children()
                        .filter(|n| n.has_tag_name((W, "tc")))
                        .map(cell)
                        .collect();
                    out.push(&format!("| {} |\n", cells.join(" | ")));
                }
                *blank = false;
            }
            // A content control holds blocks of its own.
            "sdt" => {
                let content = block.children().find(|n| n.has_tag_name((W, "sdtContent")));
                if let Some(content) = content {
                    blocks(content, out, blank);
                }
            }
            _ => {}
        }
    }
}

/// One paragraph as a line: its runs' text after its heading or list mark.
fn paragraph(p: Node<'_, '_>) -> String {
    let props = p.children().find(|n| n.has_tag_name((W, "pPr")));
    let style = props
        .and_then(|pr| pr.children().find(|n| n.has_tag_name((W, "pStyle"))))
        .and_then(|s| s.attribute((W, "val")))
        .unwrap_or_default();
    let listed = props.is_some_and(|pr| pr.children().any(|n| n.has_tag_name((W, "numPr"))));
    let words = runs(p);
    if words.trim().is_empty() {
        return String::new();
    }
    match heading(style) {
        Some(level) => format!("{} {}", "#".repeat(level), words.trim()),
        None if listed => format!("- {}", words.trim()),
        None => words,
    }
}

/// The level of a heading style: `Title` 1, `Heading1` to `Heading9` their number.
fn heading(style: &str) -> Option<usize> {
    if style.eq_ignore_ascii_case("title") {
        return Some(1);
    }
    let level = style
        .strip_prefix("Heading")
        .or_else(|| style.strip_prefix("heading"))?;
    level.parse::<usize>().ok().filter(|n| (1..=9).contains(n))
}

/// The text of the runs under `node`: `t`, a tab as a tab, a break as a space within a line.
fn runs(node: Node<'_, '_>) -> String {
    let mut text = String::new();
    for n in node.descendants().filter(Node::is_element) {
        if n.tag_name().namespace() != Some(W) {
            continue;
        }
        match n.tag_name().name() {
            "t" => text.push_str(n.text().unwrap_or_default()),
            "tab" if n.parent().is_some_and(|p| p.has_tag_name((W, "r"))) => text.push('\t'),
            "br" | "cr" => text.push(' '),
            _ => {}
        }
    }
    text
}

/// A table cell's paragraphs on one line.
fn cell(tc: Node<'_, '_>) -> String {
    let lines: Vec<String> = tc
        .descendants()
        .filter(|n| n.has_tag_name((W, "p")))
        .map(|p| runs(p).trim().replace('|', "/"))
        .filter(|line| !line.is_empty())
        .collect();
    lines.join(" ")
}
