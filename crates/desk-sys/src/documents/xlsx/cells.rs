//! One cell's value as text, and what a cell's place and style say: its column letters, and
//! whether its number format shows a date.

use roxmltree::Node;

use super::super::zipped::{Archive, parse};
use super::{MAIN, string_of};
use crate::Error;

/// Which of the workbook's cell formats show a date or a time, and the date system.
pub(super) struct Styles {
    dated: Vec<bool>,
    date1904: bool,
}

impl Styles {
    pub(super) fn read(archive: &Archive, date1904: bool) -> Result<Self, Error> {
        const PART: &str = "xl/styles.xml";
        let Some(xml) = archive.part(PART)? else {
            return Ok(Self {
                dated: Vec::new(),
                date1904,
            });
        };
        let doc = parse(archive.name(), PART, &xml)?;
        let custom: Vec<(u32, bool)> = doc
            .descendants()
            .filter(|n| n.has_tag_name((MAIN, "numFmt")))
            .filter_map(|n| {
                let id = n.attribute("numFmtId")?.parse().ok()?;
                Some((
                    id,
                    dated_code(n.attribute("formatCode").unwrap_or_default()),
                ))
            })
            .collect();
        let dated = doc
            .descendants()
            .find(|n| n.has_tag_name((MAIN, "cellXfs")))
            .map(|xfs| {
                xfs.children()
                    .filter(|n| n.has_tag_name((MAIN, "xf")))
                    .map(|xf| {
                        let id: u32 = xf
                            .attribute("numFmtId")
                            .and_then(|v| v.parse().ok())
                            .unwrap_or(0);
                        match custom.iter().find(|(c, _)| *c == id) {
                            Some((_, dated)) => *dated,
                            None => built_in_date(id),
                        }
                    })
                    .collect()
            })
            .unwrap_or_default();
        Ok(Self { dated, date1904 })
    }

    fn dated(&self, style: usize) -> bool {
        self.dated.get(style).copied().unwrap_or(false)
    }
}

/// Excel's own number formats that show a date or a time.
fn built_in_date(id: u32) -> bool {
    matches!(id, 14..=22 | 27..=36 | 45..=47 | 50..=58)
}

/// Whether a format code shows a date or a time: a `y`, `d`, `h` or `s` outside quotes, escapes
/// and brackets (a colour, a condition or an elapsed time).
fn dated_code(code: &str) -> bool {
    let mut shown = String::new();
    let mut chars = code.chars();
    while let Some(c) = chars.next() {
        match c {
            '"' => {
                for q in chars.by_ref() {
                    if q == '"' {
                        break;
                    }
                }
            }
            '\\' | '_' | '*' => {
                chars.next();
            }
            '[' => {
                for q in chars.by_ref() {
                    if q == ']' {
                        break;
                    }
                }
            }
            c => shown.push(c.to_ascii_lowercase()),
        }
    }
    shown != "general" && shown.chars().any(|c| matches!(c, 'y' | 'd' | 'h' | 's'))
}

/// What a cell `c` shows as data, empty for an empty cell. Tabs and line breaks become spaces.
pub(super) fn value(c: Node<'_, '_>, shared: &[String], styles: &Styles) -> String {
    let raw = c
        .children()
        .find(|n| n.has_tag_name((MAIN, "v")))
        .and_then(|v| v.text())
        .unwrap_or_default();
    let shown = match c.attribute("t").unwrap_or("n") {
        "s" => raw
            .trim()
            .parse::<usize>()
            .ok()
            .and_then(|i| shared.get(i))
            .cloned()
            .unwrap_or_default(),
        "inlineStr" => c
            .children()
            .find(|n| n.has_tag_name((MAIN, "is")))
            .map(string_of)
            .unwrap_or_default(),
        "b" => match raw.trim() {
            "1" => "TRUE".to_owned(),
            "0" => "FALSE".to_owned(),
            _ => String::new(),
        },
        "n" => {
            let style = c.attribute("s").and_then(|s| s.parse().ok()).unwrap_or(0);
            match raw.trim().parse::<f64>() {
                Ok(serial) if styles.dated(style) => date(serial, styles.date1904),
                _ => raw.trim().to_owned(),
            }
        }
        // "str" (a formula's text), "e" (an error such as #DIV/0!) and "d" (an ISO date).
        _ => raw.to_owned(),
    };
    shown.replace(['\t', '\n', '\r'], " ")
}

/// A date serial as an ISO date, with the time when it has one; a time alone as `HH:MM:SS`.
fn date(serial: f64, date1904: bool) -> String {
    if !serial.is_finite() || !(0.0..3_000_000.0).contains(&serial) {
        return serial.to_string();
    }
    // Whole seconds from the serial's start, rounded: the serial is checked finite and under
    // 3,000,000 days above, so an i64 holds them all.
    let whole = (serial * 86_400.0).round() as i64;
    let (days, seconds) = (whole / 86_400, whole % 86_400);
    let time = format!(
        "{:02}:{:02}:{:02}",
        seconds / 3600,
        seconds / 60 % 60,
        seconds % 60
    );
    if days == 0 && !date1904 {
        return time;
    }
    // Days from 1970-01-01: Excel's 1900 system counts 1900 as a leap year, so its serials from
    // 61 on are days since 1899-12-30; the 1904 system counts from 1904-01-01.
    let unix = if date1904 {
        days - 24_107
    } else if days >= 61 {
        days - 25_569
    } else {
        days - 25_568
    };
    let (y, m, d) = civil(unix);
    if seconds == 0 {
        format!("{y:04}-{m:02}-{d:02}")
    } else {
        format!("{y:04}-{m:02}-{d:02}T{time}")
    }
}

/// The year, month and day of a count of days from 1970-01-01 (Howard Hinnant's algorithm).
fn civil(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    (y, m, d)
}

/// A cell reference's column (1 for A) and row: `AB12` is (28, 12).
pub(super) fn place(reference: &str) -> Option<(u32, u32)> {
    let split = reference.find(|c: char| c.is_ascii_digit())?;
    let (letters, digits) = reference.split_at(split);
    if letters.is_empty() || letters.len() > 3 {
        return None;
    }
    let column = letters.bytes().try_fold(0u32, |n, b| {
        b.is_ascii_uppercase()
            .then(|| n * 26 + u32::from(b - b'A' + 1))
    })?;
    Some((column, digits.parse().ok()?))
}

/// A column's letters: 1 is A, 28 is AB.
pub(super) fn column_letters(mut column: u32) -> String {
    let mut letters = Vec::new();
    while column > 0 {
        let rest = (column - 1) % 26;
        letters.push(char::from(b'A' + u8::try_from(rest).unwrap_or(0)));
        column = (column - 1) / 26;
    }
    letters.iter().rev().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn places_and_letters_go_both_ways() {
        assert_eq!(place("A1"), Some((1, 1)));
        assert_eq!(place("AB12"), Some((28, 12)));
        assert_eq!(place("12"), None);
        assert_eq!(column_letters(1), "A");
        assert_eq!(column_letters(28), "AB");
        assert_eq!(column_letters(16_384), "XFD");
    }

    #[test]
    fn serials_are_iso_dates_in_both_systems() {
        assert_eq!(date(45_658.0, false), "2025-01-01");
        assert_eq!(date(45_658.5, false), "2025-01-01T12:00:00");
        assert_eq!(date(0.25, false), "06:00:00");
        assert_eq!(date(1.0, false), "1900-01-01");
        assert_eq!(
            date(60.0, false),
            "1900-03-01",
            "Excel's 29 February 1900 never was"
        );
        assert_eq!(date(61.0, false), "1900-03-01");
        assert_eq!(date(0.0, true), "1904-01-01");
    }

    #[test]
    fn a_format_shows_a_date_by_its_letters_outside_quotes() {
        assert!(dated_code("yyyy-mm-dd"));
        assert!(dated_code("[$-409]h:mm AM/PM"));
        assert!(!dated_code("0.00"));
        assert!(!dated_code("\"days\" 0"));
        assert!(!dated_code("General"));
        assert!(!dated_code("[Red]#,##0"));
        assert!(built_in_date(14) && !built_in_date(2));
    }
}
