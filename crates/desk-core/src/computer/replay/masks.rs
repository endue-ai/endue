//! What a replay hides when it is shared (ADR 0831): the text of a window that holds an email
//! address or an amount, found from the window's Accessibility text, never from its pixels. An
//! amount is a number written with thousands separators (`12,400`), or a number beside a currency
//! sign or word (`₩3,410,000`, `$12`, `45,900원`, `1849000 KRW`).

use desk_computer::Rect;
use desk_computer::ax::Node;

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
                && local.chars().all(|c| c.is_alphanumeric() || "._%+-".contains(c))
                && domain.contains('.')
                && !domain.starts_with('.')
                && domain.chars().all(|c| c.is_alphanumeric() || ".-".contains(c))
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
            && bytes.get(i + 1..i + 4).is_some_and(|g| g.iter().all(u8::is_ascii_digit))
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
    use super::*;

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
        for text in ["12,400", "₩3,410,000", "$12", "45,900원", "1849000 KRW", "1.890.000"] {
            assert!(has_amount(text), "{text}");
        }
        for text in ["2026", "Q3", "page 12", "12:40", "v1.2.3", "1,23"] {
            assert!(!has_amount(text), "{text}");
        }
    }
}
