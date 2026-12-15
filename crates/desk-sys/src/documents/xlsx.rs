//! An Excel workbook's text: each sheet under `# <name> (<range>)`, a line of its column letters,
//! then each row that holds anything, its number first and its cells tab separated. A cell shows
//! what Excel shows of it as data: shared and inline strings, numbers, `TRUE`/`FALSE`, a formula's
//! cached value, and a date (by its number format) as an ISO date.

mod cells;

use std::collections::{BTreeMap, HashMap};

use roxmltree::Node;

use super::Bounded;
use super::zipped::{Archive, parse};
use crate::Error;
use cells::{Styles, column_letters, place, value};

pub(super) const MAIN: &str = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const RELS: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE_RELS: &str = "http://schemas.openxmlformats.org/package/2006/relationships";
const WORKBOOK: &str = "xl/workbook.xml";
const WORKBOOK_RELS: &str = "xl/_rels/workbook.xml.rels";

pub(super) fn text(archive: &Archive) -> Result<String, Error> {
    let name = archive.name();
    let xml = archive.needed(WORKBOOK)?;
    let workbook = parse(name, WORKBOOK, &xml)?;
    let date1904 = workbook
        .descendants()
        .find(|n| n.has_tag_name((MAIN, "workbookPr")))
        .and_then(|n| n.attribute("date1904"))
        .is_some_and(|v| v == "1" || v == "true");
    let targets = relationships(archive)?;
    let shared = shared_strings(archive)?;
    let styles = Styles::read(archive, date1904)?;
    let mut out = Bounded::default();
    let sheets = workbook
        .descendants()
        .filter(|n| n.has_tag_name((MAIN, "sheet")));
    for sheet in sheets {
        let title = sheet.attribute("name").unwrap_or("Sheet");
        let Some(target) = sheet.attribute((RELS, "id")).and_then(|id| targets.get(id)) else {
            continue;
        };
        let Some(xml) = archive.part(target)? else {
            continue;
        };
        let doc = parse(name, target, &xml)?;
        write_sheet(&mut out, title, &doc, &shared, &styles);
    }
    Ok(out.into_text())
}

/// Each relationship id of the workbook and the part it names, under `xl/`.
fn relationships(archive: &Archive) -> Result<HashMap<String, String>, Error> {
    let xml = archive.needed(WORKBOOK_RELS)?;
    let doc = parse(archive.name(), WORKBOOK_RELS, &xml)?;
    let rels = doc
        .descendants()
        .filter(|n| n.has_tag_name((PACKAGE_RELS, "Relationship")))
        .filter_map(|n| {
            let target = n.attribute("Target")?;
            let part = match target.strip_prefix('/') {
                Some(absolute) => absolute.to_owned(),
                None => format!("xl/{target}"),
            };
            Some((n.attribute("Id")?.to_owned(), part))
        });
    Ok(rels.collect())
}

/// The workbook's shared strings, in order; a rich string's runs joined, phonetic hints left out.
fn shared_strings(archive: &Archive) -> Result<Vec<String>, Error> {
    const PART: &str = "xl/sharedStrings.xml";
    let Some(xml) = archive.part(PART)? else {
        return Ok(Vec::new());
    };
    let doc = parse(archive.name(), PART, &xml)?;
    let strings = doc
        .root_element()
        .children()
        .filter(|n| n.has_tag_name((MAIN, "si")))
        .map(string_of);
    Ok(strings.collect())
}

/// The text of a string item (`si` or `is`): its `t`s, not those of phonetic runs.
pub(super) fn string_of(item: Node<'_, '_>) -> String {
    item.descendants()
        .filter(|n| n.has_tag_name((MAIN, "t")))
        .filter(|t| !t.ancestors().any(|a| a.has_tag_name((MAIN, "rPh"))))
        .map(|t| t.text().unwrap_or_default())
        .collect()
}

/// One sheet's rows that hold anything, under its name, range and column letters.
fn write_sheet(
    out: &mut Bounded,
    title: &str,
    doc: &roxmltree::Document<'_>,
    shared: &[String],
    styles: &Styles,
) {
    let mut rows: BTreeMap<u32, BTreeMap<u32, String>> = BTreeMap::new();
    let mut next_row = 0;
    for row in doc.descendants().filter(|n| n.has_tag_name((MAIN, "row"))) {
        next_row = row
            .attribute("r")
            .and_then(|r| r.parse().ok())
            .unwrap_or(next_row + 1);
        let mut next_column = 0;
        for c in row.children().filter(|n| n.has_tag_name((MAIN, "c"))) {
            let (column, at_row) = c
                .attribute("r")
                .and_then(place)
                .unwrap_or((next_column + 1, next_row));
            next_column = column;
            let shown = value(c, shared, styles);
            if !shown.is_empty() {
                rows.entry(at_row).or_default().insert(column, shown);
            }
        }
    }
    let Some(first_row) = rows.keys().next().copied() else {
        out.push(&format!("# {title} (empty)\n\n"));
        return;
    };
    let last_row = rows.keys().next_back().copied().unwrap_or(first_row);
    let columns = rows.values().flat_map(|cells| cells.keys().copied());
    let (first, last) = columns.fold((u32::MAX, 0), |(lo, hi), c| (lo.min(c), hi.max(c)));
    out.push(&format!(
        "# {title} ({}{first_row}:{}{last_row})\n",
        column_letters(first),
        column_letters(last)
    ));
    let letters: Vec<String> = (first..=last).map(column_letters).collect();
    out.push(&format!("\t{}\n", letters.join("\t")));
    for (number, cells) in &rows {
        let line: Vec<&str> = (first..=last)
            .map(|c| cells.get(&c).map_or("", String::as_str))
            .collect();
        out.push(&format!("{number}\t{}\n", line.join("\t")));
    }
    out.push("\n");
}
